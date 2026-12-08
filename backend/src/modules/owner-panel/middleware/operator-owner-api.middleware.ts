import type { RequestHandler } from "express";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import { ownerPluginPermissions } from "../services/owner-connections.service.js";

/** Session-based plugin access also applies to native operator URLs. */
export const operatorOwnerApiGate: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth?.operatorId || req.path.startsWith("/owner-connections"))
      return next();
    const operatorId = req.auth.operatorId;
    const connections: any[] = await M.OwnerOperatorConnection.find({
      operatorId,
    }).lean();
    if (!connections.length) return next();
    const byConnection = new Map(connections.map((c) => [String(c._id), c]));
    const activeProfiles: any[] = await M.OwnerProfile.find({
      _id: { $in: connections.map((c) => c.ownerProfileId) },
      status: "Active",
      verificationStatus: "Verified",
    })
      .select("_id")
      .lean();
    const activeOwnerIds = new Set(activeProfiles.map((p) => String(p._id)));
    const write = !["GET", "HEAD"].includes(req.method);
    let permission: string = write ? "trips:manage" : "vehicles:view";
    if (/bookings|holds|seats|counter/.test(req.path))
      permission = write ? "bookings:manage" : "vehicles:view";
    else if (/report|finance|analytics|settlement|dashboard|summary|statistics/.test(req.path))
      permission = "reports:view";
    else if (/document/.test(req.path)) permission = "documents:submit";
    else if (
      /photos|images/.test(req.path) ||
      (write &&
        req.body &&
        Object.keys(req.body).some((k) =>
          ["images", "panoramaUrl", "photos"].includes(k),
        ))
    )
      permission = "photos:manage";
    // Direct fleet editing is not granted by photo/document submission or scheduling access.
    else if (write && /^\/(cars|buses|bus-master)\//.test(req.path))
      permission = /layout|status/.test(req.path)
        ? "trips:manage"
        : "vehicles:edit";
    const allowed = (c: any) =>
      c?.status === "Connected" &&
      c.accessEnabled !== false &&
      !c.revokedAt &&
      activeOwnerIds.has(String(c.ownerProfileId)) &&
      (c.connectionPermissions || ownerPluginPermissions).includes(permission);
    const vehicles: any[] = [
      ...(await M.Car.find({
        operatorId,
        ownerConnectionId: { $in: connections.map((c) => c._id) },
      })
        .select("_id ownerConnectionId")
        .lean()),
      ...(await M.Bus.find({
        operatorId,
        ownerConnectionId: { $in: connections.map((c) => c._id) },
      })
        .select("_id ownerConnectionId")
        .lean()),
    ];
    const vehicleMap = new Map(
      vehicles.map((v) => [
        String(v._id),
        byConnection.get(String(v.ownerConnectionId)),
      ]),
    );
    const blocked = new Set(
      vehicles
        .filter((v) => !allowed(byConnection.get(String(v.ownerConnectionId))))
        .map((v) => String(v._id)),
    );
    const ids = new Set<string>();
    const scan = (value: unknown, depth = 0) => {
      if (depth > 8 || ids.size > 500) return;
      if (typeof value === "string") {
        for (const id of value.match(/[a-f0-9]{24}/gi) || [])
          ids.add(id.toLowerCase());
      } else if (Array.isArray(value)) value.forEach((v) => scan(v, depth + 1));
      else if (value && typeof value === "object")
        Object.values(value).forEach((v) => scan(v, depth + 1));
    };
    scan(req.path);
    scan(req.body);
    scan(req.query);
    const bookings: any[] = ids.size
      ? await M.Booking.find({ operatorId, _id: { $in: [...ids] } })
          .select("tripId")
          .lean()
      : [];
    const holds: any[] = ids.size
      ? await M.Hold.find({ operatorId, _id: { $in: [...ids] } })
          .select("tripId")
          .lean()
      : [];
    const trips: any[] = ids.size
      ? await M.Trip.find({
          operatorId,
          _id: {
            $in: [
              ...ids,
              ...bookings.map((b) => String(b.tripId)),
              ...holds.map((h) => String(h.tripId)),
            ],
          },
        })
          .select("_id carId busId status")
          .lean()
      : [];
    const touched = new Set<string>();
    for (const id of ids) if (vehicleMap.has(id)) touched.add(id);
    for (const trip of trips)
      for (const id of [trip.carId, trip.busId].filter(Boolean).map(String))
        if (vehicleMap.has(id)) touched.add(id);
    for (const id of touched)
      if (blocked.has(id))
        fail(
          403,
          "OWNER_API_ACCESS_DENIED",
          "Owner permission or an enabled connection is required for this vehicle",
        );
    if (
      write &&
      touched.size &&
      permission === "photos:manage" &&
      /^\/(cars|buses|bus-master)\//.test(req.path) &&
      Object.keys(req.body || {}).some(
        (key) =>
          !["images", "photos", "panoramaUrl", "expectedVersion"].includes(key),
      )
    )
      fail(
        403,
        "OWNER_VEHICLE_EDIT_DENIED",
        "Photo access cannot be used to edit other owner vehicle fields",
      );
    if (permission === "reports:view" && blocked.size > 0)
      fail(
        403,
        "OWNER_REPORT_SCOPE_REQUIRED",
        "Aggregate reports include restricted owner records. Ask owners to grant report access or use owner-approved statements.",
      );
    // Do not expose disabled fleet records through general list responses.
    if (!write && blocked.size) {
      const blockedTrips: any[] = await M.Trip.find({
        operatorId,
        $or: [
          { carId: { $in: [...blocked] } },
          { busId: { $in: [...blocked] } },
        ],
      })
        .select("_id")
        .lean();
      const blockedTripIds = new Set(blockedTrips.map((t) => String(t._id)));
      const json = res.json.bind(res);
      const filter = (value: any): any => {
        if (Array.isArray(value))
          return value.map(filter).filter((v) => v !== undefined);
        if (!value || typeof value !== "object") return value;
        if (
          value instanceof Date ||
          typeof value.toHexString === "function" ||
          Buffer.isBuffer(value)
        )
          return value;
        if (
          [value._id, value.id, value.carId, value.busId, value.vehicleId].some(
            (v) => v && blocked.has(String(v)),
          ) ||
          [value._id, value.id, value.tripId].some(
            (v) => v && blockedTripIds.has(String(v)),
          )
        )
          return undefined;
        return Object.fromEntries(
          Object.entries(value).map(([key, val]) => [key, filter(val)]),
        );
      };
      res.json = ((body: any) => {
        const filtered = filter(body);
        if (filtered?.meta) {
          delete filtered.meta.total;
          delete filtered.meta.pages;
        }
        return json(filtered);
      }) as typeof res.json;
    }
    if (touched.size)
      await M.OwnerOperatorConnection.updateMany(
        {
          _id: {
            $in: [...touched]
              .map((id) => vehicleMap.get(id)?._id)
              .filter(Boolean),
          },
        },
        { $set: { lastActivityAt: new Date() } },
      );
    next();
  } catch (error) {
    next(error);
  }
};
