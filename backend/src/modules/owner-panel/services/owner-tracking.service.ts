import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { requireAuthorizedVehicle } from "./owner-attachment.service.js";
import {
  addDaysIst,
  istToday,
  loadOwnerLookups,
  findOwnerTrips,
  resolveVehicleObjectId,
} from "./owner-shared.service.js";

function sha256Hex(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function computeTrackingStatus(
  device: any,
  latest: any,
  nowMs = Date.now(),
) {
  if (
    !device ||
    device.providerType === "Not Connected" ||
    device.status !== "Active"
  ) {
    return {
      trackingStatus: "Not Connected",
      movementState: "Unknown",
      ageSeconds: null,
    };
  }
  if (!latest) {
    return {
      trackingStatus: "Location Unavailable",
      movementState: "Unknown",
      ageSeconds: null,
    };
  }
  const threshold = Number(device.freshnessThresholdSeconds || 120);
  const deviceMs = new Date(latest.deviceAt).getTime();
  const recvMs = new Date(latest.receivedAt).getTime();
  const ageSeconds = Math.max(
    0,
    Math.round((nowMs - Math.min(deviceMs, recvMs)) / 1000),
  );

  // Stale telemetry is never shown as Live
  let trackingStatus: "Live" | "Delayed" | "Offline" = "Offline";
  if (ageSeconds <= threshold) trackingStatus = "Live";
  else if (ageSeconds <= threshold * 5) trackingStatus = "Delayed";

  const movementState = Number(latest.speedKmh || 0) > 2 ? "Moving" : "Stopped";
  return { trackingStatus, movementState, ageSeconds };
}

export async function registerTrackingDevice(
  ctx: AuthorizedOwnerContext,
  input: {
    vehicleId: string;
    providerType: "GPS Hardware" | "Driver Mobile" | "Third-Party API";
    providerName?: string;
    deviceId: string;
    freshnessThresholdSeconds: number;
    locationRetentionDays: number;
  },
  requestId?: string,
) {
  requireOwnerPermission(ctx, "tracking:manage");
  if (!ctx.ownerProfileId)
    return fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);
  if (!ctx.activeVehicleIds.some((id) => String(id) === input.vehicleId))
    return fail(
      403,
      "VEHICLE_FORBIDDEN",
      "An active vehicle assignment is required",
    );

  const rawSecret = `trk_${randomBytes(24).toString("hex")}`;
  const secretHash = sha256Hex(rawSecret);

  const existingByDevice: any = await M.VehicleTrackingDevice.findOne({
    deviceId: input.deviceId,
  }).lean();
  if (
    existingByDevice &&
    String(existingByDevice.vehicleId) !== input.vehicleId
  ) {
    fail(
      409,
      "DEVICE_ID_IN_USE",
      "This device ID is already bound to another vehicle",
    );
  }

  const doc: any = await M.VehicleTrackingDevice.findOneAndUpdate(
    { vehicleId: input.vehicleId },
    {
      $set: {
        ownerProfileId: ctx.ownerProfileId,
        operatorId:
          (await M.Car.findById(input.vehicleId).select("operatorId").lean())
            ?.operatorId ||
          (await M.Bus.findById(input.vehicleId).select("operatorId").lean())
            ?.operatorId,
        providerType: input.providerType,
        providerName: input.providerName || input.providerType,
        deviceId: input.deviceId,
        secretHash,
        freshnessThresholdSeconds: input.freshnessThresholdSeconds,
        locationRetentionDays: input.locationRetentionDays,
        status: "Active",
      },
    },
    { upsert: true, new: true },
  );
  await M.VehicleLatestLocation.deleteMany({
    vehicleId: input.vehicleId,
    ownerProfileId: { $ne: ctx.ownerProfileId },
  });

  await M.Audit.create({
    actorId: ctx.userId,
    action: "owner.tracking.device.register",
    resource: "VehicleTrackingDevice",
    resourceId: String(doc._id),
    requestId,
    metadata: {
      ownerProfileId: String(ctx.ownerProfileId),
      vehicleId: input.vehicleId,
      deviceId: input.deviceId,
      providerType: input.providerType,
    },
  });

  return {
    id: String(doc._id),
    vehicleId: String(doc.vehicleId),
    deviceId: doc.deviceId,
    providerType: doc.providerType,
    deviceSecret: rawSecret,
    freshnessThresholdSeconds: doc.freshnessThresholdSeconds,
    locationRetentionDays: doc.locationRetentionDays,
  };
}

export async function ingestGpsDeviceLocation(
  input: {
    deviceId: string;
    latitude: number;
    longitude: number;
    speedKmh: number;
    heading: number;
    accuracyMeters: number;
    deviceTimestamp: string;
    ignitionOn?: boolean | null;
    batteryPercent?: number | null;
    tripId?: string;
    driverId?: string;
    locationSource: "GPS Hardware" | "Driver Mobile" | "Third-Party API";
  },
  deviceSecret: string,
) {
  if (!deviceSecret)
    fail(401, "DEVICE_AUTH_REQUIRED", "Device key header required");
  const device: any = await M.VehicleTrackingDevice.findOne({
    deviceId: input.deviceId,
    status: "Active",
  }).lean();
  if (!device) {
    fail(
      401,
      "UNAUTHORIZED_DEVICE",
      "GPS device is not registered or inactive",
    );
  }
  const assigned = await M.VehicleAssignment.exists({
    ownerProfileId: device.ownerProfileId,
    vehicleId: device.vehicleId,
    status: "Active",
  });
  if (!assigned)
    return fail(
      401,
      "UNAUTHORIZED_DEVICE",
      "Device vehicle assignment is no longer active",
    );
  if (
    !(await M.OwnerProfile.exists({
      _id: device.ownerProfileId,
      status: "Active",
      verificationStatus: "Verified",
    }))
  )
    return fail(401, "UNAUTHORIZED_DEVICE", "Owner account is inactive");

  const providedHash = Buffer.from(sha256Hex(deviceSecret), "hex");
  const storedHash = Buffer.from(String(device.secretHash), "hex");
  if (
    providedHash.length !== storedHash.length ||
    !timingSafeEqual(providedHash, storedHash)
  ) {
    fail(401, "UNAUTHORIZED_DEVICE", "Invalid GPS device key");
  }

  if (
    input.tripId &&
    !(await M.Trip.exists({
      _id: input.tripId,
      $or: [{ carId: device.vehicleId }, { busId: device.vehicleId }],
    }))
  )
    return fail(
      400,
      "INVALID_TRIP",
      "GPS trip is not associated with the registered vehicle",
    );
  if (
    input.driverId &&
    !(await M.OwnerDriverProfile.exists({
      _id: input.driverId,
      ownerProfileId: device.ownerProfileId,
      assignedVehicleId: device.vehicleId,
    }))
  )
    return fail(
      400,
      "INVALID_DRIVER",
      "GPS driver is not assigned to this vehicle",
    );
  return persistValidatedLocationEvent(device, {
    ...input,
    locationSource: device.providerType,
  });
}

export async function persistValidatedLocationEvent(
  device: any,
  input: {
    latitude: number;
    longitude: number;
    speedKmh?: number;
    heading?: number;
    accuracyMeters?: number;
    deviceTimestamp: string;
    ignitionOn?: boolean | null;
    batteryPercent?: number | null;
    tripId?: string | null;
    driverId?: string | null;
    locationSource: "GPS Hardware" | "Driver Mobile" | "Third-Party API";
  },
) {
  const deviceAt = new Date(input.deviceTimestamp);
  const now = new Date();
  if (
    Number.isNaN(deviceAt.getTime()) ||
    deviceAt.getTime() > now.getTime() + 10 * 60_000
  ) {
    fail(
      400,
      "INVALID_TIMESTAMP",
      "GPS timestamp is invalid or too far in the future",
    );
  }

  const lat = Number(input.latitude);
  const lng = Number(input.longitude);
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    fail(400, "INVALID_COORDINATES", "Latitude/longitude out of bounds");
  }

  const dedupeKey = `${device.deviceId}:${deviceAt.toISOString()}:${lat.toFixed(6)}:${lng.toFixed(6)}`;
  const existing = await M.VehicleLocationEvent.exists({ dedupeKey });
  if (existing) {
    return {
      accepted: true,
      duplicate: true,
      vehicleId: String(device.vehicleId),
    };
  }

  const retentionDays = Number(device.locationRetentionDays || 30);
  const expiresAt = new Date(now.getTime() + retentionDays * 86_400_000);

  try {
    await M.VehicleLocationEvent.create({
      ownerProfileId: device.ownerProfileId,
      operatorId: device.operatorId || undefined,
      vehicleId: device.vehicleId,
      deviceId: device.deviceId,
      driverId: input.driverId || null,
      tripId: input.tripId || null,
      latitude: lat,
      longitude: lng,
      speedKmh: input.speedKmh ?? 0,
      heading: input.heading ?? 0,
      accuracyMeters: input.accuracyMeters ?? 10,
      deviceAt,
      receivedAt: now,
      ignitionOn: input.ignitionOn ?? null,
      batteryPercent: input.batteryPercent ?? null,
      locationSource: input.locationSource,
      dedupeKey,
      expiresAt,
    });
  } catch (error: any) {
    if (error.code === 11000)
      return {
        accepted: true,
        duplicate: true,
        vehicleId: String(device.vehicleId),
      };
    throw error;
  }

  await M.VehicleTrackingDevice.updateOne(
    { _id: device._id },
    { $set: { lastSeenAt: now } },
  );

  const currentLatest: any = await M.VehicleLatestLocation.findOne({
    vehicleId: device.vehicleId,
  }).lean();
  const next = {
    ownerProfileId: device.ownerProfileId,
    vehicleId: device.vehicleId,
    deviceId: device.deviceId,
    driverId: input.driverId
      ? new mongoose.Types.ObjectId(input.driverId)
      : null,
    tripId: input.tripId ? new mongoose.Types.ObjectId(input.tripId) : null,
    latitude: lat,
    longitude: lng,
    speedKmh: input.speedKmh ?? 0,
    heading: input.heading ?? 0,
    accuracyMeters: input.accuracyMeters ?? 10,
    deviceAt,
    receivedAt: now,
    expiresAt,
    ignitionOn: input.ignitionOn ?? null,
    batteryPercent: input.batteryPercent ?? null,
    locationSource: input.locationSource,
  };
  const update = () =>
    M.VehicleLatestLocation.updateOne(
      { vehicleId: device.vehicleId },
      [
        {
          $replaceWith: {
            $cond: [
              {
                $or: [
                  { $eq: [{ $type: "$deviceAt" }, "missing"] },
                  { $lte: ["$deviceAt", deviceAt] },
                ],
              },
              { $mergeObjects: ["$$ROOT", { $literal: next }] },
              "$$ROOT",
            ],
          },
        },
      ],
      { upsert: true },
    );
  try {
    await update();
  } catch (error: any) {
    if (error.code !== 11000) throw error;
    await update();
  }

  return {
    accepted: true,
    duplicate: false,
    outOfOrderIgnoredLatest: Boolean(
      currentLatest &&
      new Date(currentLatest.deviceAt).getTime() > deviceAt.getTime(),
    ),
    vehicleId: String(device.vehicleId),
  };
}

export async function listTrackedVehicles(
  ctx: AuthorizedOwnerContext,
  filters: {
    vehicleId?: string;
    category?: string;
    operatorId?: string;
    trackingStatus?: string;
    emergencyStatus?: string;
    vehicleStatus?: string;
  } = {},
) {
  requireOwnerPermission(ctx, "tracking:view");
  const today = istToday();
  const [lookups, devices, latestList, activeIncidents, trips, drivers] =
    await Promise.all([
      loadOwnerLookups(ctx),
      ctx.ownerProfileId
        ? M.VehicleTrackingDevice.find({
            ownerProfileId: ctx.ownerProfileId,
          }).lean()
        : [],
      ctx.ownerProfileId
        ? M.VehicleLatestLocation.find({
            ownerProfileId: ctx.ownerProfileId,
          }).lean()
        : [],
      ctx.ownerProfileId
        ? M.EmergencyIncident.find({
            ownerProfileId: ctx.ownerProfileId,
            status: { $nin: ["Resolved", "Closed", "Cancelled"] },
          }).lean()
        : [],
      findOwnerTrips(ctx, { journeyDate: { $gte: addDaysIst(today, -1) } }),
      ctx.ownerProfileId
        ? M.OwnerDriverProfile.find({
            ownerProfileId: ctx.ownerProfileId,
          }).lean()
        : [],
    ]);

  const devMap = new Map(
    (devices as any[]).map((d) => [String(d.vehicleId), d]),
  );
  const locMap = new Map(
    (latestList as any[])
      .filter((l) => !l.expiresAt || new Date(l.expiresAt) > new Date())
      .map((l) => [String(l.vehicleId), l]),
  );
  const incMap = new Map(
    (activeIncidents as any[]).map((i) => [String(i.vehicleId), i]),
  );
  const drvMap = new Map((drivers as any[]).map((d) => [String(d._id), d]));
  const activeTripByVehicle = new Map<string, any>();
  for (const t of trips as any[]) {
    const vid = resolveVehicleObjectId(t);
    if (vid && ["Scheduled", "Boarding", "On Road"].includes(t.status)) {
      activeTripByVehicle.set(vid, t);
    }
  }

  const allVehicles = [
    ...[...lookups.carMap.values()].map((c: any) => ({
      vehicleId: String(c._id),
      registration: c.registrationNumber || c.registration,
      vehicleName: c.vehicleName || `${c.make} ${c.model}`,
      category: c.vehicleCategory,
      operatorId: String(c.operatorId),
      vehicleStatus: c.status || "Active",
      fallbackDriverName: c.assignedDriverName || null,
    })),
    ...[...lookups.busMap.values()].map((b: any) => ({
      vehicleId: String(b._id),
      registration: b.registration,
      vehicleName: b.name,
      category: b.type,
      operatorId: String(b.operatorId),
      vehicleStatus: b.status || "Active",
      fallbackDriverName: null,
    })),
  ];

  const rows = allVehicles
    .filter((v) =>
      ctx.activeVehicleIds.some((id) => String(id) === v.vehicleId),
    )
    .map((v) => {
      const dev = devMap.get(v.vehicleId);
      const lat = locMap.get(v.vehicleId);
      const inc = incMap.get(v.vehicleId);
      const trip = activeTripByVehicle.get(v.vehicleId);
      const driver = lat?.driverId ? drvMap.get(String(lat.driverId)) : null;
      const op = lookups.operatorMap.get(v.operatorId);
      const conn = computeTrackingStatus(dev, lat);

      let markerColor: "green" | "blue" | "orange" | "red" | "grey" = "grey";
      if (inc || v.vehicleStatus === "Breakdown") markerColor = "red";
      else if (
        conn.trackingStatus === "Live" &&
        conn.movementState === "Moving"
      )
        markerColor = "green";
      else if (
        v.vehicleStatus === "Under Maintenance" ||
        v.vehicleStatus === "Maintenance" ||
        conn.trackingStatus === "Delayed"
      )
        markerColor = "orange";
      else if (
        ["Active", "Available"].includes(v.vehicleStatus) &&
        conn.trackingStatus === "Live"
      )
        markerColor = "blue";

      return {
        ...v,
        operatorName: op?.company || "Operator",
        driverName: driver?.fullName || v.fallbackDriverName || "—",
        activeTrip: trip
          ? {
              id: String(trip._id),
              routeName: trip.routeName,
              status: trip.status,
            }
          : null,
        deviceConnected: Boolean(
          dev &&
          dev.providerType !== "Not Connected" &&
          dev.status === "Active",
        ),
        providerType: dev?.providerType || "Not Connected",
        trackingStatus: conn.trackingStatus,
        movementState: conn.movementState,
        ageSeconds: conn.ageSeconds,
        markerColor,
        emergencyStatus: inc ? inc.status : "None",
        activeIncidentId: inc ? String(inc._id) : null,
        activeSosReference: inc?.sosReference || null,
        driver: driver
          ? { id: String(driver._id), name: driver.fullName }
          : null,
        activeEmergency: inc
          ? {
              id: String(inc._id),
              sosReference: inc.sosReference,
              status: inc.status,
              severity: inc.severity,
            }
          : null,
        lastUpdatedAt: lat?.receivedAt || null,
        secondsSinceUpdate: conn.ageSeconds,
        location: lat
          ? {
              latitude: lat.latitude,
              longitude: lat.longitude,
              speedKmh: lat.speedKmh,
              heading: lat.heading,
              accuracyMeters: lat.accuracyMeters,
              deviceAt: lat.deviceAt,
              receivedAt: lat.receivedAt,
              ignitionOn: lat.ignitionOn,
              batteryPercent: lat.batteryPercent,
              locationSource: lat.locationSource,
            }
          : null,
      };
    })
    .filter((r) => {
      if (filters.vehicleId && r.vehicleId !== filters.vehicleId) return false;
      if (filters.category && r.category !== filters.category) return false;
      if (filters.operatorId && r.operatorId !== filters.operatorId)
        return false;
      if (filters.trackingStatus && r.trackingStatus !== filters.trackingStatus)
        return false;
      if (filters.vehicleStatus && r.vehicleStatus !== filters.vehicleStatus)
        return false;
      if (filters.emergencyStatus === "Active" && r.emergencyStatus === "None")
        return false;
      if (filters.emergencyStatus === "None" && r.emergencyStatus !== "None")
        return false;
      return true;
    });

  return {
    vehicles: rows,
    summary: {
      total: rows.length,
      live: rows.filter((r) => r.trackingStatus === "Live").length,
      delayed: rows.filter((r) => r.trackingStatus === "Delayed").length,
      offline: rows.filter((r) => r.trackingStatus === "Offline").length,
      notConnected: rows.filter((r) => r.trackingStatus === "Not Connected")
        .length,
    },
  };
}

export async function getVehicleLocationDetail(
  ctx: AuthorizedOwnerContext,
  vehicleId: string,
) {
  requireOwnerPermission(ctx, "tracking:view");
  requireAuthorizedVehicle(ctx, vehicleId);
  const data = await listTrackedVehicles(ctx, { vehicleId });
  if (!data.vehicles.length) fail(404, "NOT_FOUND", "Vehicle not found");
  return data.vehicles[0];
}

export async function getVehicleLocationHistory(
  ctx: AuthorizedOwnerContext,
  vehicleId: string,
  query: { from?: string; to?: string; limit?: number },
) {
  requireOwnerPermission(ctx, "tracking:view");
  requireAuthorizedVehicle(ctx, vehicleId);
  const filter: Record<string, unknown> = {
    ownerProfileId: ctx.ownerProfileId,
    vehicleId: new mongoose.Types.ObjectId(vehicleId),
  };
  if (query.from || query.to) {
    const da: Record<string, Date> = {};
    if (query.from) da.$gte = new Date(`${query.from}T00:00:00+05:30`);
    if (query.to) da.$lte = new Date(`${query.to}T23:59:59+05:30`);
    filter.deviceAt = da;
  }
  const events = await M.VehicleLocationEvent.find(filter)
    .sort({ deviceAt: -1 })
    .limit(Math.min(500, Number(query.limit || 150)))
    .lean();
  return {
    events: (events as any[]).map((e) => ({ ...e, id: String(e._id) })),
  };
}
