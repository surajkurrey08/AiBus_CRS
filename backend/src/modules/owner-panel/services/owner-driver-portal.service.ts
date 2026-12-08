import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import jwt from "jsonwebtoken";
import * as M from "../../../models/index.js";
import type { Config } from "../../../config/env.js";
import { fail } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { persistValidatedLocationEvent } from "./owner-tracking.service.js";
import { istToday } from "./owner-shared.service.js";

function hashPin(pin: string, salt = randomBytes(16).toString("hex")): string {
  const digest = scryptSync(pin, salt, 32).toString("hex");
  return `scrypt:${salt}:${digest}`;
}

function verifyPin(pin: string, stored: string | null | undefined): boolean {
  if (!stored || !stored.includes(":")) return false;
  const parts = stored.split(":");
  const [salt, expectedHex] = parts[0] === "scrypt" ? parts.slice(1) : parts;
  const actualBuf =
    parts[0] === "scrypt"
      ? scryptSync(pin, salt, 32)
      : createHash("sha256").update(`${salt}:${pin}`).digest();
  const expectedBuf = Buffer.from(expectedHex, "hex");
  return (
    actualBuf.length === expectedBuf.length &&
    timingSafeEqual(actualBuf, expectedBuf)
  );
}

export interface DriverAuthContext {
  driverId: string;
  ownerProfileId: string;
  assignedVehicleId: string | null;
  driver: any;
}

export async function configureDriverPortalPin(
  ctx: AuthorizedOwnerContext,
  driverId: string,
  input: { enabled: boolean; pin: string },
) {
  requireOwnerPermission(ctx, "drivers:manage");
  if (!ctx.ownerProfileId)
    return fail(400, "PROFILE_REQUIRED", "Owner profile required");
  const driver: any = await M.OwnerDriverProfile.findOne({
    _id: driverId,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (!driver) fail(404, "DRIVER_NOT_FOUND", "Driver not found");

  driver.portalEnabled = input.enabled;
  driver.portalPinHash = hashPin(input.pin);
  driver.portalShiftActive = false;
  await driver.save();
  return { id: String(driver._id), portalEnabled: driver.portalEnabled };
}

export async function loginDriverPortal(
  config: Config,
  input: { contactOrLicence: string; pin: string },
) {
  const key = input.contactOrLicence.trim();
  const driver: any = await M.OwnerDriverProfile.findOne({
    portalEnabled: true,
    employmentStatus: "Active",
    $or: [{ contactNumber: key }, { licenceNumber: key.toUpperCase() }],
  }).lean();

  if (!driver || !verifyPin(input.pin, driver.portalPinHash)) {
    fail(
      401,
      "INVALID_CREDENTIALS",
      "Invalid driver credentials or portal access disabled",
    );
  }

  const token = jwt.sign(
    {
      typ: "owner_driver_portal",
      driverId: String(driver._id),
      ownerProfileId: String(driver.ownerProfileId),
      pinVersion: createHash("sha256").update(driver.portalPinHash).digest("hex"),
    },
    config.JWT_SECRET,
    { expiresIn: "12h" },
  );

  return {
    accessToken: token,
    driver: {
      id: String(driver._id),
      fullName: driver.fullName,
      role: driver.role,
      ownerProfileId: String(driver.ownerProfileId),
      assignedVehicleId: driver.assignedVehicleId
        ? String(driver.assignedVehicleId)
        : null,
      portalShiftActive: Boolean(driver.portalShiftActive),
    },
  };
}

export async function authenticateDriverToken(
  config: Config,
  bearer: string | undefined,
): Promise<DriverAuthContext> {
  if (!bearer?.startsWith("Bearer ")) {
    return fail(401, "UNAUTHORIZED", "Driver authentication required");
  }
  let payload: any;
  try {
    payload = jwt.verify(bearer.slice(7), config.JWT_SECRET);
  } catch {
    return fail(401, "INVALID_TOKEN", "Driver session expired");
  }
  if (payload?.typ !== "owner_driver_portal" || !payload.driverId) {
    return fail(403, "FORBIDDEN", "Driver portal token required");
  }
  const driver: any = await M.OwnerDriverProfile.findOne({
    _id: payload.driverId,
    ownerProfileId: payload.ownerProfileId,
    portalEnabled: true,
    employmentStatus: "Active",
  }).lean();
  if (!driver)
    return fail(403, "DRIVER_INACTIVE", "Driver account is inactive");
  if (payload.pinVersion !== createHash("sha256").update(driver.portalPinHash || "").digest("hex")) return fail(401, "SESSION_REVOKED", "Driver credentials changed; sign in again");

  const owner = await M.OwnerProfile.findOne({
    _id: driver.ownerProfileId,
    status: "Active",
    verificationStatus: "Verified",
  }).lean();
  if (!owner) return fail(403, "OWNER_INACTIVE", "Owner account is inactive");
  if (driver.assignedVehicleId) {
    const assigned = await M.VehicleAssignment.exists({
      ownerProfileId: driver.ownerProfileId,
      vehicleId: driver.assignedVehicleId,
      status: "Active",
    });
    if (!assigned)
      return fail(
        403,
        "VEHICLE_FORBIDDEN",
        "Driver vehicle assignment is no longer active",
      );
  }

  return {
    driverId: String(driver._id),
    ownerProfileId: String(driver.ownerProfileId),
    assignedVehicleId: driver.assignedVehicleId
      ? String(driver.assignedVehicleId)
      : null,
    driver,
  };
}

export async function getDriverPortalOverview(dCtx: DriverAuthContext) {
  const [ownerProfile, car, bus, activeTrips, incidents] = await Promise.all([
    M.OwnerProfile.findById(dCtx.ownerProfileId)
      .select("name phone email companyName")
      .lean() as any,
    dCtx.assignedVehicleId
      ? (M.Car.findById(dCtx.assignedVehicleId).lean() as any)
      : null,
    dCtx.assignedVehicleId
      ? (M.Bus.findById(dCtx.assignedVehicleId).lean() as any)
      : null,
    dCtx.assignedVehicleId
      ? M.Trip.find({
          $or: [
            { carId: dCtx.assignedVehicleId },
            { busId: dCtx.assignedVehicleId },
          ],
          journeyDate: { $gte: istToday() },
          status: { $in: ["Scheduled", "Boarding", "On Road"] },
        })
          .sort({ departureAt: 1 })
          .limit(5)
          .lean()
      : [],
    M.EmergencyIncident.find({
      ownerProfileId: dCtx.ownerProfileId,
      ...(dCtx.assignedVehicleId
        ? { vehicleId: dCtx.assignedVehicleId }
        : { driverId: dCtx.driverId }),
      status: { $nin: ["Closed", "Cancelled"] },
    })
      .sort({ reportedAt: -1 })
      .limit(15)
      .lean(),
  ]);

  const opId =
    dCtx.driver.assignedOperatorId || car?.operatorId || bus?.operatorId;
  const incidentIds = incidents.map((i: any) => i._id);
  const workflowHistory = await M.EmergencyActivityLog.find({ ownerProfileId: dCtx.ownerProfileId, incidentId: { $in: incidentIds } }).select("incidentId action notes createdAt fromStatus toStatus").sort({createdAt:-1}).limit(50).lean();
  const reservations = await M.EmergencyReservation.find({ ownerProfileId: dCtx.ownerProfileId, incidentId: { $in: incidentIds } }).select("incidentId vehicleId capacity status releaseReason expiresAt").lean();
  const operator: any = opId
    ? await M.Operator.findById(opId).select("company phone email").lean()
    : null;

  return {
    driver: {
      id: dCtx.driverId,
      fullName: dCtx.driver.fullName,
      role: dCtx.driver.role,
      availabilityStatus: dCtx.driver.availabilityStatus,
      portalShiftActive: Boolean(dCtx.driver.portalShiftActive),
      portalShiftTripId: dCtx.driver.portalShiftTripId
        ? String(dCtx.driver.portalShiftTripId)
        : null,
    },
    workflowHistory,
    reservations,
    assignedVehicle: car
      ? {
          id: String(car._id),
          registrationNumber: car.registrationNumber,
          name: `${car.make} ${car.model}`,
          category: car.vehicleCategory,
          status: car.status,
        }
      : bus
        ? {
            id: String(bus._id),
            registrationNumber: bus.registration,
            name: bus.name,
            category: bus.type,
            status: bus.status,
          }
        : null,
    activeTrips: (activeTrips as any[]).map((t) => ({
      id: String(t._id),
      routeName: t.routeName,
      journeyDate: t.journeyDate,
      departureAt: t.departureAt,
      status: t.status,
    })),
    incidents: (incidents as any[]).map((i) => ({
      id: String(i._id),
      sosReference: i.sosReference,
      incidentType: i.incidentType,
      severity: i.severity,
      status: i.status,
      description: i.description,
      reportedAt: i.reportedAt,
    })),
    contacts: {
      owner: ownerProfile
        ? {
            name: ownerProfile.name,
            phone: ownerProfile.phone || "",
            email: ownerProfile.email,
          }
        : null,
      operator: operator
        ? {
            company: operator.company,
            phone: operator.phone || "",
            email: operator.email,
          }
        : null,
      officialEmergencyNote:
        "For immediate life-threatening emergencies call Police/Emergency 112, Ambulance 108, or Fire 101 directly. Browser location sharing works only while your trip window is active.",
    },
  };
}

export async function toggleDriverTripShift(
  dCtx: DriverAuthContext,
  action: "start" | "end",
  tripId?: string | null,
) {
  if (!dCtx.assignedVehicleId) {
    fail(400, "NO_ASSIGNED_VEHICLE", "No vehicle assigned to this driver");
  }
  const active = action === "start";
  if (active && tripId) {
    const trip = await M.Trip.exists({
      _id: tripId,
      $or: [
        { carId: dCtx.assignedVehicleId },
        { busId: dCtx.assignedVehicleId },
      ],
      status: { $in: ["Scheduled", "Boarding", "On Road"] },
    });
    if (!trip)
      return fail(
        403,
        "TRIP_FORBIDDEN",
        "Trip is not active for the assigned vehicle",
      );
  }
  await M.OwnerDriverProfile.updateOne(
    { _id: dCtx.driverId },
    {
      $set: {
        portalShiftActive: active,
        portalShiftTripId: active ? tripId || null : null,
        availabilityStatus: active ? "On Trip" : "Assigned",
      },
    },
  );
  return { portalShiftActive: active, tripId: active ? tripId || null : null };
}

export async function submitDriverLocationUpdate(
  dCtx: DriverAuthContext,
  input: {
    latitude: number;
    longitude: number;
    speedKmh?: number;
    heading?: number;
    accuracyMeters?: number;
  },
) {
  if (!dCtx.driver.portalShiftActive) {
    fail(
      403,
      "ACTIVE_SHIFT_REQUIRED",
      "Location sharing is strictly limited to active trip/work windows. Start your trip first.",
    );
  }
  if (!dCtx.assignedVehicleId) {
    fail(
      403,
      "NO_ASSIGNED_VEHICLE",
      "You are not assigned to any authorized vehicle",
    );
  }

  // Ensure a Driver Mobile tracking device binding exists for this vehicle cleanly
  let device: any = await M.VehicleTrackingDevice.findOne({
    vehicleId: dCtx.assignedVehicleId,
  }).lean();
  if (!device) {
    device = await M.VehicleTrackingDevice.create({
      ownerProfileId: dCtx.ownerProfileId,
      vehicleId: dCtx.assignedVehicleId,
      providerType: "Driver Mobile",
      providerName: "Driver Browser Geolocation",
      deviceId: `drv-mobile-${dCtx.assignedVehicleId}`,
      secretHash: createHash("sha256").update(randomBytes(16)).digest("hex"),
      freshnessThresholdSeconds: 180,
      locationRetentionDays: 30,
      status: "Active",
    });
  }

  return persistValidatedLocationEvent(device, {
    latitude: input.latitude,
    longitude: input.longitude,
    speedKmh: input.speedKmh ?? 0,
    heading: input.heading ?? 0,
    accuracyMeters: input.accuracyMeters ?? 25,
    deviceTimestamp: new Date().toISOString(),
    tripId: dCtx.driver.portalShiftTripId
      ? String(dCtx.driver.portalShiftTripId)
      : null,
    driverId: dCtx.driverId,
    locationSource: "Driver Mobile",
  });
}
