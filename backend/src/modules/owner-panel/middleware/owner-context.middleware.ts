import { effectiveOwnerPermissions } from "../services/owner-team-permissions.js";
import type { Request } from "express";
import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import type { OwnerPermission } from "../models/owner-profile.model.js";

export interface AuthorizedOwnerContext {
  userId: string;
  user: any;
  ownerProfileId: mongoose.Types.ObjectId | null;
  profile: any | null;
  fleetOwnerIds: mongoose.Types.ObjectId[];
  operatorIds: mongoose.Types.ObjectId[];
  carIds: mongoose.Types.ObjectId[];
  busIds: mongoose.Types.ObjectId[];
  activeVehicleIds: mongoose.Types.ObjectId[];
  historicalVehicleIds: mongoose.Types.ObjectId[];
  assignments: any[];
  permissions: Set<string>;
}

/**
 * Resolves the authoritative Vehicle Owner context strictly from the
 * authenticated user record — never trusting client-supplied ownerId or operatorId.
 * Supports both independent platform-level owners (OwnerProfile across operators)
 * and legacy operator-scoped FleetOwner logins.
 */
async function resolveOwnerContextUncached(
  req: Request,
): Promise<AuthorizedOwnerContext> {
  if (!req.auth || req.auth.role !== "vehicle_owner") {
    fail(403, "FORBIDDEN", "Vehicle owner access required");
  }

  const user: any = await M.User.findOne({
    _id: req.auth.userId,
    role: "vehicle_owner",
    active: true,
  }).lean();

  if (!user) {
    fail(403, "OWNER_INACTIVE", "Vehicle owner account is inactive");
  }

  let profile: any = user.ownerProfileId
    ? await M.OwnerProfile.findById(user.ownerProfileId).lean()
    : null;

  if (!profile && user.fleetOwnerId) {
    profile = await M.OwnerProfile.findOne({
      legacyFleetOwnerIds: user.fleetOwnerId,
    }).lean();
  }

  if (profile) {
    if (
      profile.status !== "Active" ||
      profile.verificationStatus !== "Verified"
    ) {
      fail(
        403,
        "OWNER_INACTIVE",
        "Vehicle owner profile is pending verification or inactive",
      );
    }
  } else if (!user.fleetOwnerId || !user.operatorId) {
    fail(403, "OWNER_INACTIVE", "Vehicle owner profile is unavailable");
  }

  const fleetOwnerFilter: any = profile
    ? {
        $or: [
          { ownerProfileId: profile._id },
          ...(profile.legacyFleetOwnerIds?.length
            ? [{ _id: { $in: profile.legacyFleetOwnerIds } }]
            : []),
          ...(user.fleetOwnerId ? [{ _id: user.fleetOwnerId }] : []),
        ],
      }
    : { _id: user.fleetOwnerId, operatorId: user.operatorId, status: "Active" };

  const fleetOwners = await M.FleetOwner.find(fleetOwnerFilter).lean();
  if (!profile && !fleetOwners.length) {
    fail(403, "OWNER_INACTIVE", "Vehicle owner access is unavailable");
  }

  const fleetOwnerIds = fleetOwners.map((fo: any) => fo._id);
  if (
    user.fleetOwnerId &&
    !fleetOwnerIds.some((id: any) => String(id) === String(user.fleetOwnerId))
  ) {
    fleetOwnerIds.push(user.fleetOwnerId);
  }

  const assignmentOr: any[] = [];
  if (profile) assignmentOr.push({ ownerProfileId: profile._id });
  if (fleetOwnerIds.length) {
    assignmentOr.push({ fleetOwnerId: { $in: fleetOwnerIds } });
  }

  const assignments: any[] = assignmentOr.length
    ? await M.VehicleAssignment.find({ $or: assignmentOr })
        .sort({ startDate: -1 })
        .lean()
    : [];

  const directOwnerOr: any[] = [];
  if (profile) directOwnerOr.push({ ownerProfileId: profile._id });
  if (fleetOwnerIds.length) directOwnerOr.push({ ownerId: { $in: fleetOwnerIds } });

  const [directCars, directBuses] = directOwnerOr.length
    ? await Promise.all([
        M.Car.find({ $or: directOwnerOr }).select("_id operatorId").lean(),
        M.Bus.find({ $or: directOwnerOr }).select("_id operatorId").lean(),
      ])
    : [[], []];

  const carIdMap = new Map<string, mongoose.Types.ObjectId>();
  const busIdMap = new Map<string, mongoose.Types.ObjectId>();
  const activeVehicleMap = new Map<string, mongoose.Types.ObjectId>();
  const historicalVehicleMap = new Map<string, mongoose.Types.ObjectId>();
  const operatorIdMap = new Map<string, mongoose.Types.ObjectId>();

  if (user.operatorId) {
    operatorIdMap.set(String(user.operatorId), user.operatorId);
  }
  for (const fo of fleetOwners as any[]) {
    if (fo.operatorId) operatorIdMap.set(String(fo.operatorId), fo.operatorId);
  }
  for (const c of directCars as any[]) {
    carIdMap.set(String(c._id), c._id);
    activeVehicleMap.set(String(c._id), c._id);
    historicalVehicleMap.set(String(c._id), c._id);
    if (c.operatorId) operatorIdMap.set(String(c.operatorId), c.operatorId);
  }
  for (const b of directBuses as any[]) {
    busIdMap.set(String(b._id), b._id);
    activeVehicleMap.set(String(b._id), b._id);
    historicalVehicleMap.set(String(b._id), b._id);
    if (b.operatorId) operatorIdMap.set(String(b.operatorId), b.operatorId);
  }
  for (const a of assignments) {
    historicalVehicleMap.set(String(a.vehicleId), a.vehicleId);
    if (a.status === "Active") {
      activeVehicleMap.set(String(a.vehicleId), a.vehicleId);
    }
    if (a.vehicleKind === "Bus") busIdMap.set(String(a.vehicleId), a.vehicleId);
    else carIdMap.set(String(a.vehicleId), a.vehicleId);
    if (a.operatorId) operatorIdMap.set(String(a.operatorId), a.operatorId);
  }

  const perms = new Set(effectiveOwnerPermissions(user, profile));
  if (user.ownerTeamRole === "Read Only Viewer" && ["GET", "HEAD"].includes(req.method)) {
    for (const permission of M.defaultOwnerPermissions) if (!["counter:book", "bookings:modify", "bookings:cancel", "refunds:request", "team:manage"].includes(permission)) perms.add(permission);
  }

  return {
    userId: String(user._id),
    user,
    ownerProfileId: profile?._id ?? null,
    profile,
    fleetOwnerIds,
    operatorIds: [...operatorIdMap.values()],
    carIds: [...carIdMap.values()],
    busIds: [...busIdMap.values()],
    activeVehicleIds: [...activeVehicleMap.values()],
    historicalVehicleIds: [...historicalVehicleMap.values()],
    assignments,
    permissions: perms,
  };
}

export function requireOwnerPermission(
  ctx: AuthorizedOwnerContext,
  permission: OwnerPermission,
) {
  if (!ctx.permissions.has(permission)) {
    fail(
      403,
      "OWNER_PERMISSION_DENIED",
      `Permission '${permission}' is required. Contact your administrator.`,
    );
  }
}

/**
 * MongoDB trip filter restricted strictly to trips operated for vehicles
 * and historical/active ownership records belonging to this owner.
 */
export function ownerTripMatch(ctx: AuthorizedOwnerContext): Record<string, unknown> {
  const conditions: Record<string, unknown>[] = [];
  if (ctx.ownerProfileId) conditions.push({ ownerProfileId: ctx.ownerProfileId });
  if (ctx.fleetOwnerIds.length) conditions.push({ ownerProfileId: null, fleetOwnerId: { $in: ctx.fleetOwnerIds } });
  // Before snapshots existed, constrain the fallback to recorded ownership windows.
  for (const a of ctx.assignments) conditions.push({
    ownerProfileId: null, fleetOwnerId: null,
    operatorId: a.operatorId,
    [a.vehicleKind === "Bus" ? "busId" : "carId"]: a.vehicleId,
    departureAt: { $gte: a.startDate, ...(a.endDate ? { $lte: a.endDate } : {}) },
  });
  return conditions.length ? { $or: conditions } : { _id: { $in: [] } };
}

const contextCache = new WeakMap<Request, Promise<AuthorizedOwnerContext>>();
export function resolveOwnerContext(req: Request): Promise<AuthorizedOwnerContext> {
  let context = contextCache.get(req);
  if (!context) { context = resolveOwnerContextUncached(req); contextCache.set(req, context); }
  return context;
}
