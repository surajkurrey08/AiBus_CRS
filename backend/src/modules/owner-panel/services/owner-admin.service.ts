import mongoose from "mongoose";
import { reserveRegistration } from "./owner-connections.service.js";
import { ensureVerificationCaseForVehicle } from "./vehicle-doc-workflow.service.js";
import * as M from "../../../models/index.js";
import { hashPassword } from "../../auth/index.js";
import { fail, runTransaction, type Principal } from "../../../utils/core.js";
import {
  defaultOwnerPermissions,
  type OwnerPermission,
} from "../models/owner-profile.model.js";
import type { AuthorizedOwnerContext } from "../middleware/owner-context.middleware.js";
import { listOwnerBookings } from "./owner-bookings-trips.service.js";
import { getOwnerRevenueSummary } from "./owner-finance-reports.service.js";
import {
  findOwnerTrips,
  istEndUtc,
  istStartUtc,
  loadOwnerLookups,
  resolveVehicleObjectId,
} from "./owner-shared.service.js";
import { computeBookingFinancials } from "./owner-shared.service.js";

function literalRegex(value: string) {
  return new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}

function defaultSeatLayout(capacity: number) {
  const layout: { number: string; row: number; column: number }[] = [];
  layout.push({ number: "D", row: 0, column: 3 });
  for (let i = 1; i <= capacity; i += 1) {
    layout.push({
      number: String(i),
      row: Math.floor((i - 1) / 3),
      column: (i - 1) % 3,
    });
  }
  return layout;
}

export async function buildOwnerContextByProfileId(
  ownerProfileId: string,
): Promise<AuthorizedOwnerContext> {
  if (!mongoose.isValidObjectId(ownerProfileId)) {
    fail(404, "OWNER_NOT_FOUND", "Vehicle owner not found");
  }
  const profile: any = await M.OwnerProfile.findById(ownerProfileId).lean();
  if (!profile) fail(404, "OWNER_NOT_FOUND", "Vehicle owner not found");

  const [user, fleetOwners, assignments] = await Promise.all([
    M.User.findOne({ ownerProfileId: profile._id, role: "vehicle_owner" }).lean(),
    M.FleetOwner.find({
      $or: [
        { ownerProfileId: profile._id },
        ...(profile.legacyFleetOwnerIds?.length
          ? [{ _id: { $in: profile.legacyFleetOwnerIds } }]
          : []),
      ],
    }).lean(),
    M.VehicleAssignment.find({ ownerProfileId: profile._id })
      .sort({ startDate: -1 })
      .lean(),
  ]);

  const fleetOwnerIds = fleetOwners.map((f: any) => f._id);
  const directOr: any[] = [{ ownerProfileId: profile._id }];
  if (fleetOwnerIds.length) directOr.push({ ownerId: { $in: fleetOwnerIds } });

  const [cars, buses] = await Promise.all([
    M.Car.find({ $or: directOr }).select("_id operatorId").lean(),
    M.Bus.find({ $or: directOr }).select("_id operatorId").lean(),
  ]);

  const carIdMap = new Map<string, mongoose.Types.ObjectId>();
  const busIdMap = new Map<string, mongoose.Types.ObjectId>();
  const activeVehicleMap = new Map<string, mongoose.Types.ObjectId>();
  const historicalVehicleMap = new Map<string, mongoose.Types.ObjectId>();
  const operatorIdMap = new Map<string, mongoose.Types.ObjectId>();

  for (const fo of fleetOwners as any[]) {
    if (fo.operatorId) operatorIdMap.set(String(fo.operatorId), fo.operatorId);
  }
  for (const c of cars as any[]) {
    carIdMap.set(String(c._id), c._id);
    activeVehicleMap.set(String(c._id), c._id);
    historicalVehicleMap.set(String(c._id), c._id);
    if (c.operatorId) operatorIdMap.set(String(c.operatorId), c.operatorId);
  }
  for (const b of buses as any[]) {
    busIdMap.set(String(b._id), b._id);
    activeVehicleMap.set(String(b._id), b._id);
    historicalVehicleMap.set(String(b._id), b._id);
    if (b.operatorId) operatorIdMap.set(String(b.operatorId), b.operatorId);
  }
  for (const a of assignments as any[]) {
    historicalVehicleMap.set(String(a.vehicleId), a.vehicleId);
    if (a.status === "Active") activeVehicleMap.set(String(a.vehicleId), a.vehicleId);
    if (a.vehicleKind === "Bus") busIdMap.set(String(a.vehicleId), a.vehicleId);
    else carIdMap.set(String(a.vehicleId), a.vehicleId);
    if (a.operatorId) operatorIdMap.set(String(a.operatorId), a.operatorId);
  }

  return {
    userId: user ? String((user as any)._id) : "",
    user: user || { name: profile.name, email: profile.email },
    ownerProfileId: profile._id,
    profile,
    fleetOwnerIds,
    operatorIds: [...operatorIdMap.values()],
    carIds: [...carIdMap.values()],
    busIds: [...busIdMap.values()],
    activeVehicleIds: [...activeVehicleMap.values()],
    historicalVehicleIds: [...historicalVehicleMap.values()],
    assignments,
    permissions: new Set<string>([
      "bookings:view",
      "refunds:view",
      "finance:view",
      "settlements:view",
      "reports:export",
    ]),
  };
}

export async function listAdminOwners(query: {
  search?: string;
  status?: string;
  verificationStatus?: string;
  page: number;
  limit: number;
}) {
  const filter: Record<string, unknown> = {};
  if (query.status) filter.status = query.status;
  if (query.verificationStatus) filter.verificationStatus = query.verificationStatus;
  if (query.search?.trim()) {
    const rx = literalRegex(query.search.trim());
    filter.$or = [{ name: rx }, { email: rx }, { companyName: rx }, { phone: rx }];
  }

  const [total, profiles] = await Promise.all([
    M.OwnerProfile.countDocuments(filter),
    M.OwnerProfile.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
  ]);

  const profileIds = profiles.map((p: any) => p._id);
  const [assignments, users, settlements, pendingSubmissions] = await Promise.all([
    profileIds.length
      ? M.VehicleAssignment.find({
          ownerProfileId: { $in: profileIds },
          status: "Active",
        }).lean()
      : [],
    profileIds.length
      ? M.User.find({ ownerProfileId: { $in: profileIds }, role: "vehicle_owner" })
          .select("ownerProfileId email active")
          .lean()
      : [],
    profileIds.length
      ? M.OwnerSettlement.find({ ownerProfileId: { $in: profileIds } }).lean()
      : [],
    M.OwnerVehicleSubmission.countDocuments({ status: "Pending" }),
  ]);

  const assignMap = new Map<string, any[]>();
  for (const a of assignments as any[]) {
    const k = String(a.ownerProfileId);
    const list = assignMap.get(k) || [];
    list.push(a);
    assignMap.set(k, list);
  }
  const userByProfile = new Map<string, any>(
    users.map((u: any) => [String(u.ownerProfileId), u]),
  );
  const settlementByProfile = new Map<string, { paid: number; outstanding: number }>();
  for (const s of settlements as any[]) {
    const k = String(s.ownerProfileId);
    const cur = settlementByProfile.get(k) || { paid: 0, outstanding: 0 };
    cur.paid += Math.round(Number(s.paidPaise || 0));
    cur.outstanding += Math.round(Number(s.outstandingPaise || 0));
    settlementByProfile.set(k, cur);
  }

  return {
    pendingVehicleSubmissionsCount: pendingSubmissions,
    items: profiles.map((p: any) => {
      const k = String(p._id);
      const activeAssigns = assignMap.get(k) || [];
      const uniqueOps = new Set(activeAssigns.map((a) => String(a.operatorId)));
      const settle = settlementByProfile.get(k) || { paid: 0, outstanding: 0 };
      const u = userByProfile.get(k);
      return {
        id: k,
        name: p.name,
        email: p.email,
        loginEmail: u?.email || p.email,
        phone: p.phone || "",
        companyName: p.companyName || "",
        city: p.city || "",
        state: p.state || "",
        status: p.status,
        verificationStatus: p.verificationStatus,
        permissions: p.permissions || defaultOwnerPermissions,
        activeVehiclesCount: activeAssigns.length,
        activeOperatorsCount: uniqueOps.size,
        settledPaidPaise: settle.paid,
        pendingSettlementPaise: settle.outstanding,
        createdAt: p.createdAt,
      };
    }),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function getAdminOwnerDetail(ownerProfileId: string) {
  const ctx = await buildOwnerContextByProfileId(ownerProfileId);
  const [lookups, settlements, submissions, auditLogs] = await Promise.all([
    loadOwnerLookups(ctx),
    M.OwnerSettlement.find({ ownerProfileId: ctx.ownerProfileId })
      .sort({ createdAt: -1 })
      .lean(),
    M.OwnerVehicleSubmission.find({ ownerProfileId: ctx.ownerProfileId })
      .sort({ createdAt: -1 })
      .lean(),
    M.Audit.find({
      $or: [
        { resourceId: ownerProfileId },
        { "metadata.ownerProfileId": ownerProfileId },
      ],
    })
      .sort({ createdAt: -1 })
      .limit(40)
      .lean(),
  ]);

  const vehicles = [
    ...[...lookups.carMap.values()].map((c: any) => ({
      id: String(c._id),
      vehicleKind: "Car",
      registrationNumber: c.registrationNumber,
      vehicleName: c.vehicleName || `${c.make} ${c.model}`,
      category: c.vehicleCategory,
      seatingCapacity: c.bookablePassengerCapacity,
      operatorId: String(c.operatorId),
      operatorName: lookups.operatorMap.get(String(c.operatorId))?.company || "Operator",
      status: c.status,
    })),
    ...[...lookups.busMap.values()].map((b: any) => ({
      id: String(b._id),
      vehicleKind: "Bus",
      registrationNumber: b.registration,
      vehicleName: b.name,
      category: b.type,
      seatingCapacity: b.capacity,
      operatorId: String(b.operatorId),
      operatorName: lookups.operatorMap.get(String(b.operatorId))?.company || "Operator",
      status: b.status,
    })),
  ];

  return {
    profile: {
      id: String(ctx.ownerProfileId),
      name: ctx.profile.name,
      email: ctx.profile.email,
      phone: ctx.profile.phone || "",
      companyName: ctx.profile.companyName || "",
      address: ctx.profile.address || "",
      city: ctx.profile.city || "",
      state: ctx.profile.state || "",
      panNumber: ctx.profile.panNumber || "",
      gstNumber: ctx.profile.gstNumber || "",
      bankDetails: ctx.profile.bankDetails || null,
      status: ctx.profile.status,
      verificationStatus: ctx.profile.verificationStatus,
      verificationReason: ctx.profile.verificationReason || "",
      permissions: ctx.profile.permissions || defaultOwnerPermissions,
      createdAt: ctx.profile.createdAt,
    },
    vehicles,
    assignments: ctx.assignments.map((a: any) => ({
      id: String(a._id),
      vehicleId: String(a.vehicleId),
      vehicleKind: a.vehicleKind,
      vehicleRegistration: a.vehicleRegistration,
      operatorId: String(a.operatorId),
      operatorName: lookups.operatorMap.get(String(a.operatorId))?.company || "Operator",
      startDate: a.startDate,
      endDate: a.endDate,
      status: a.status,
      notes: a.notes || "",
    })),
    agreements: lookups.agreements.map((a: any) => ({
      id: String(a._id),
      operatorId: String(a.operatorId),
      operatorName: lookups.operatorMap.get(String(a.operatorId))?.company || "Operator",
      vehicleId: a.vehicleId ? String(a.vehicleId) : null,
      modelType: a.modelType,
      ownerShareBps: a.ownerShareBps,
      operatorCommissionBps: a.operatorCommissionBps,
      platformFeeBps: a.platformFeeBps,
      taxRateBps: a.taxRateBps,
      fixedRentalPaise: a.fixedRentalPaise,
      rentalPeriod: a.rentalPeriod,
      perTripPaise: a.perTripPaise,
      status: a.status,
      effectiveFrom: a.effectiveFrom,
      effectiveTo: a.effectiveTo,
    })),
    settlements: settlements.map((s: any) => ({
      id: String(s._id),
      settlementNumber: s.settlementNumber,
      operatorId: String(s.operatorId),
      operatorName: lookups.operatorMap.get(String(s.operatorId))?.company || "Operator",
      periodFrom: s.periodFrom,
      periodTo: s.periodTo,
      grossPaise: s.grossPaise,
      deductionsPaise: s.deductionsPaise,
      refundAdjustmentsPaise: s.refundAdjustmentsPaise,
      netPayablePaise: s.netPayablePaise,
      paidPaise: s.paidPaise,
      outstandingPaise: s.outstandingPaise,
      paymentMethod: s.paymentMethod,
      transactionReference: s.transactionReference || "",
      status: s.status,
    })),
    submissions: submissions.map((s: any) => ({
      id: String(s._id),
      action: s.action,
      status: s.status,
      payload: s.payload,
      reviewReason: s.reviewReason || "",
      createdAt: s.createdAt,
    })),
    auditLogs: auditLogs.map((l: any) => ({
      id: String(l._id),
      action: l.action,
      actorId: String(l.actorId || ""),
      metadata: l.metadata || {},
      createdAt: l.createdAt,
    })),
  };
}

export async function ensureOwnerAccountIndexes() {
  const userIndexes = await M.User.collection.indexes().catch(() => []);
  let syncUser = false;
  for (const idx of userIndexes as any[]) {
    const keys = idx?.key || {};
    const name = idx?.name;
    if (!name || name === "_id_") continue;

    const isOwnerLogin = Object.keys(keys).length === 1 && keys.ownerLoginId === 1;
    const isOpFleet =
      Object.keys(keys).length === 2 && keys.operatorId === 1 && keys.fleetOwnerId === 1;
    const hasOwnerLoginPartial =
      idx?.partialFilterExpression?.ownerLoginId?.$type === "string";
    const hasOpFleetPartial =
      idx?.partialFilterExpression?.role === "vehicle_owner" &&
      idx?.partialFilterExpression?.operatorId?.$type === "objectId" &&
      idx?.partialFilterExpression?.fleetOwnerId?.$type === "objectId";

    if (
      (isOwnerLogin && idx.unique && !hasOwnerLoginPartial) ||
      (isOpFleet && idx.unique && !hasOpFleetPartial)
    ) {
      await M.User.collection.dropIndex(name).catch(() => undefined);
      syncUser = true;
    }
  }
  if (syncUser) {
    await M.User.createIndexes();
  }

  const profileIndexes = await M.OwnerProfile.collection.indexes().catch(() => []);
  let syncProfile = false;
  for (const idx of profileIndexes as any[]) {
    const keys = idx?.key || {};
    const name = idx?.name;
    if (!name || name === "_id_") continue;
    const isStaleUniqueNonEmail =
      Boolean(idx.unique) &&
      !(Object.keys(keys).length === 1 && keys.email === 1);
    if (isStaleUniqueNonEmail) {
      await M.OwnerProfile.collection.dropIndex(name).catch(() => undefined);
      syncProfile = true;
    }
  }
  if (syncProfile) {
    await M.OwnerProfile.createIndexes();
  }
}

export async function createAdminOwner(
  admin: Principal,
  input: {
    name: string;
    email: string;
    password: string;
    phone?: string;
    companyName?: string;
    address?: string;
    city?: string;
    state?: string;
    verificationStatus: "Pending" | "Verified" | "Rejected";
    status: "Active" | "Inactive" | "Suspended";
    permissions?: OwnerPermission[];
    reason: string;
  },
  requestId: string,
) {
  await ensureOwnerAccountIndexes();

  const existingProfile = await M.OwnerProfile.exists({ email: input.email });
  if (existingProfile) {
    fail(409, "OWNER_EMAIL_EXISTS", "An owner profile with this email already exists");
  }
  const existingUser = await M.User.exists({ email: input.email });
  if (existingUser) {
    fail(409, "USER_EMAIL_EXISTS", "A user login with this email already exists");
  }

  const passwordHash = await hashPassword(input.password);
  const permissions = input.permissions?.length
    ? input.permissions
    : [...defaultOwnerPermissions];

  let createdProfileId: unknown;
  let createdUserId: unknown;
  const created = await runTransaction(
    async (session) => {
      const [profile] = await M.OwnerProfile.create(
        [
          {
            name: input.name,
            email: input.email,
            phone: input.phone || undefined,
            companyName: input.companyName || undefined,
            address: input.address || undefined,
            city: input.city || undefined,
            state: input.state || undefined,
            verificationStatus: input.verificationStatus,
            status: input.status,
            permissions,
            legacyFleetOwnerIds: [],
          },
        ],
        { session },
      );
      createdProfileId = profile._id;

      const [user] = await M.User.create(
        [
          {
            operatorId: null,
            ownerProfileId: profile._id,
            ownerPermissions: permissions,
            name: input.name,
            email: input.email,
            passwordHash,
            role: "vehicle_owner",
            active: input.status === "Active",
          },
        ],
        { session },
      );
      createdUserId = user._id;

      await M.Audit.create(
        [
          {
            actorId: admin.userId,
            action: "admin.owner.create",
            resource: "OwnerProfile",
            resourceId: String(profile._id),
            requestId,
            metadata: {
              email: input.email,
              reason: input.reason,
              ownerProfileId: String(profile._id),
            },
          },
        ],
        { session },
      );

      return {
        id: String(profile._id),
        userId: String(user._id),
        name: profile.name,
        email: profile.email,
        status: profile.status,
        verificationStatus: profile.verificationStatus,
      };
    },
    {
      onStandaloneRollback: async () => {
        if (createdUserId) await M.User.deleteOne({ _id: createdUserId });
        if (createdProfileId) await M.OwnerProfile.deleteOne({ _id: createdProfileId });
      },
    },
  );

  return created;
}

export async function updateAdminOwner(
  admin: Principal,
  ownerProfileId: string,
  input: {
    status?: "Active" | "Inactive" | "Suspended";
    verificationStatus?: "Pending" | "Verified" | "Rejected";
    verificationReason?: string;
    permissions?: OwnerPermission[];
    reason: string;
  },
  requestId: string,
) {
  if (!mongoose.isValidObjectId(ownerProfileId)) {
    fail(404, "OWNER_NOT_FOUND", "Vehicle owner not found");
  }
  const profile: any = await M.OwnerProfile.findById(ownerProfileId);
  if (!profile) fail(404, "OWNER_NOT_FOUND", "Vehicle owner not found");

  await runTransaction(async (session) => {
    const profilePatch: Record<string, unknown> = {};
    if (input.status) profilePatch.status = input.status;
    if (input.verificationStatus) {
      profilePatch.verificationStatus = input.verificationStatus;
    }
    if (input.verificationReason !== undefined) {
      profilePatch.verificationReason = input.verificationReason;
    }
    if (input.permissions) profilePatch.permissions = input.permissions;

    const incRev = input.status && input.status !== "Active" ? 1 : 0;
    await M.OwnerProfile.updateOne(
      { _id: profile._id },
      {
        $set: profilePatch,
        ...(incRev ? { $inc: { loginRevision: 1 } } : {}),
      },
      { session },
    );

    const userPatch: Record<string, unknown> = {};
    if (input.status) userPatch.active = input.status === "Active";
    if (input.permissions) userPatch.ownerPermissions = input.permissions;
    if (Object.keys(userPatch).length) {
      await M.User.updateMany(
        { ownerProfileId: profile._id, role: "vehicle_owner" },
        { $set: userPatch },
        { session },
      );
    }

    if (input.status) {
      await M.FleetOwner.updateMany(
        { ownerProfileId: profile._id },
        {
          $set: { status: input.status === "Active" ? "Active" : "Inactive" },
          ...(incRev ? { $inc: { loginRevision: 1 } } : {}),
        },
        { session },
      );
    }

    await M.Audit.create(
      [
        {
          actorId: admin.userId,
          action: "admin.owner.update",
          resource: "OwnerProfile",
          resourceId: String(profile._id),
          requestId,
          metadata: {
            ...input,
            ownerProfileId: String(profile._id),
          },
        },
      ],
      { session },
    );
  });

  return getAdminOwnerDetail(ownerProfileId);
}

export async function assignVehicleToOwner(
  admin: Principal,
  ownerProfileId: string,
  input: {
    vehicleId: string;
    vehicleKind: "Car" | "Bus";
    operatorId: string;
    startDate?: string;
    endDate?: string;
    agreementId?: string;
    notes?: string;
    reason: string;
    createVerificationCase?: boolean;
  },
  requestId: string,
) {
  const [profile, operator] = await Promise.all([
    M.OwnerProfile.findById(ownerProfileId).lean() as any,
    M.Operator.findById(input.operatorId).lean() as any,
  ]);
  if (!profile) fail(404, "OWNER_NOT_FOUND", "Vehicle owner not found");
  if (!operator) fail(404, "OPERATOR_NOT_FOUND", "Operator not found");

  const vehicleModel = input.vehicleKind === "Bus" ? M.Bus : M.Car;
  const vehicle: any = await vehicleModel.findById(input.vehicleId).lean();
  if (!vehicle) fail(404, "VEHICLE_NOT_FOUND", "Vehicle not found");

  if (vehicle.ownerProfileId) {
    if (String(vehicle.ownerProfileId) !== ownerProfileId) fail(409, "OWNERSHIP_REVIEW_REQUIRED", "Existing ownership must be reviewed separately; it cannot be overwritten by an assignment");
    const connection = await M.OwnerOperatorConnection.exists({ ownerProfileId, operatorId: input.operatorId, status: "Connected", vehicleIds: vehicle._id });
    if (!connection || String(vehicle.operatorId || "") !== input.operatorId) fail(403, "OWNER_SHARING_REQUIRED", "The owner must share this vehicle through an accepted operator connection");
  }
  const registration =
    vehicle.registrationNumber || vehicle.registration || "";
  const startDate = input.startDate ? istStartUtc(input.startDate) : new Date();
  const endDate = input.endDate ? istEndUtc(input.endDate) : null;

  const result = await runTransaction(async (session) => {
    let fleetOwner: any = await M.FleetOwner.findOne({
      operatorId: input.operatorId,
      ownerProfileId: profile._id,
    }).session(session ?? null);

    if (!fleetOwner) {
      [fleetOwner] = await M.FleetOwner.create(
        [
          {
            operatorId: input.operatorId,
            ownerProfileId: profile._id,
            name: profile.name,
            email: profile.email,
            phone: profile.phone,
            status: "Active",
          },
        ],
        { session },
      );
      await M.OwnerProfile.updateOne(
        { _id: profile._id },
        { $addToSet: { legacyFleetOwnerIds: fleetOwner._id } },
        { session },
      );
    }

    await M.VehicleAssignment.updateMany(
      { vehicleId: vehicle._id, status: "Active" },
      {
        $set: {
          status: "Ended",
          endDate: new Date(),
          endedBy: admin.userId,
        },
      },
      { session },
    );

    const [assignment] = await M.VehicleAssignment.create(
      [
        {
          ownerProfileId: profile._id,
          fleetOwnerId: fleetOwner._id,
          operatorId: operator._id,
          vehicleId: vehicle._id,
          vehicleKind: input.vehicleKind,
          vehicleRegistration: registration,
          startDate,
          endDate,
          status: "Active",
          agreementId: input.agreementId || undefined,
          notes: input.notes,
          assignedBy: admin.userId,
        },
      ],
      { session },
    );

    await vehicleModel.updateOne(
      { _id: vehicle._id },
      {
        $set: {
          ownerProfileId: profile._id,
          ownerId: fleetOwner._id,
          operatorId: operator._id,
        },
      },
      { session },
    );

    if (input.createVerificationCase) {
      await ensureVerificationCaseForVehicle(
        {
          vehicle: { ...vehicle, ownerProfileId: profile._id, operatorId: operator._id },
          vehicleKind: input.vehicleKind,
          operatorId: operator._id,
          ownerProfileId: profile._id,
          assignmentId: assignment._id,
          actorId: admin.userId,
          actorRole: admin.role,
          requestId,
        },
        session,
      );
    }

    await M.OwnerNotification.create(
      [
        {
          ownerProfileId: profile._id,
          operatorId: operator._id,
          category: "assignment",
          title: `Vehicle ${registration} assigned`,
          message: `Vehicle ${registration} is assigned to operator ${operator.company}.`,
        },
      ],
      { session },
    );

    await M.Audit.create(
      [
        {
          actorId: admin.userId,
          operatorId: operator._id,
          action: "admin.owner.vehicle.assign",
          resource: "VehicleAssignment",
          resourceId: String(assignment._id),
          requestId,
          metadata: {
            ownerProfileId: String(profile._id),
            vehicleId: String(vehicle._id),
            operatorId: String(operator._id),
            reason: input.reason,
          },
        },
      ],
      { session },
    );

    return {
      id: String(assignment._id),
      vehicleId: String(vehicle._id),
      operatorId: String(operator._id),
      status: assignment.status,
    };
  });

  return result;
}

export async function endVehicleAssignment(
  admin: Principal,
  assignmentId: string,
  reason: string,
  requestId: string,
) {
  if (!mongoose.isValidObjectId(assignmentId)) {
    fail(404, "ASSIGNMENT_NOT_FOUND", "Assignment not found");
  }
  const assignment: any = await M.VehicleAssignment.findById(assignmentId);
  if (!assignment) fail(404, "ASSIGNMENT_NOT_FOUND", "Assignment not found");

  if (assignment.connectionId) fail(409, "USE_CONNECTION_DISCONNECT", "End this assignment through the owner connection disconnection workflow");
  await M.VehicleAssignment.updateOne(
    { _id: assignment._id },
    {
      $set: {
        status: "Ended",
        endDate: new Date(),
        endedBy: admin.userId,
      },
    },
  );
  await M.Audit.create({
    actorId: admin.userId,
    operatorId: assignment.operatorId,
    action: "admin.owner.assignment.end",
    resource: "VehicleAssignment",
    resourceId: String(assignment._id),
    requestId,
    metadata: {
      ownerProfileId: String(assignment.ownerProfileId),
      vehicleId: String(assignment.vehicleId),
      reason,
    },
  });
  return { id: String(assignment._id), status: "Ended" };
}

export async function createOwnerAgreement(
  admin: Principal,
  ownerProfileId: string,
  input: {
    operatorId: string;
    vehicleId?: string | null;
    modelType: "FIXED_RENTAL" | "REVENUE_SHARE" | "PER_TRIP" | "COMMISSION";
    ownerShareBps: number;
    operatorCommissionBps: number;
    platformFeeBps: number;
    taxRateBps: number;
    fixedRentalPaise: number;
    rentalPeriod: "DAILY" | "MONTHLY" | "PER_ASSIGNMENT";
    perTripPaise: number;
    effectiveFrom?: string;
    effectiveTo?: string | null;
    status: "Active" | "Inactive";
    notes?: string;
    reason: string;
  },
  requestId: string,
) {
  const [profile, operator] = await Promise.all([
    M.OwnerProfile.exists({ _id: ownerProfileId }),
    M.Operator.exists({ _id: input.operatorId }),
  ]);
  if (!profile) fail(404, "OWNER_NOT_FOUND", "Vehicle owner not found");
  if (!operator) fail(404, "OPERATOR_NOT_FOUND", "Operator not found");

  if (input.status === "Active") {
    await M.OwnerCommercialAgreement.updateMany(
      {
        ownerProfileId,
        operatorId: input.operatorId,
        vehicleId: input.vehicleId || null,
        status: "Active",
      },
      { $set: { status: "Inactive", effectiveTo: new Date() } },
    );
  }

  const created: any = await M.OwnerCommercialAgreement.create({
    ownerProfileId,
    operatorId: input.operatorId,
    vehicleId: input.vehicleId || null,
    modelType: input.modelType,
    ownerShareBps: input.ownerShareBps,
    operatorCommissionBps: input.operatorCommissionBps,
    platformFeeBps: input.platformFeeBps,
    taxRateBps: input.taxRateBps,
    fixedRentalPaise: input.fixedRentalPaise,
    rentalPeriod: input.rentalPeriod,
    perTripPaise: input.perTripPaise,
    effectiveFrom: input.effectiveFrom ? istStartUtc(input.effectiveFrom) : new Date(),
    effectiveTo: input.effectiveTo ? istEndUtc(input.effectiveTo) : null,
    status: input.status,
    notes: input.notes,
    createdBy: admin.userId,
    approvedBy: admin.userId,
  });

  await M.Audit.create({
    actorId: admin.userId,
    operatorId: input.operatorId,
    action: "admin.owner.agreement.save",
    resource: "OwnerCommercialAgreement",
    resourceId: String(created._id),
    requestId,
    metadata: {
      ownerProfileId,
      modelType: input.modelType,
      reason: input.reason,
    },
  });

  return { id: String(created._id), status: created.status };
}

export async function createAdminSettlement(
  admin: Principal,
  ownerProfileId: string,
  input: {
    operatorId: string;
    periodFrom: string;
    periodTo: string;
    vehicleIds?: string[];
    paidPaise: number;
    paymentMethod: "BANK_TRANSFER" | "UPI" | "CHEQUE" | "CASH" | "ADJUSTMENT" | "PENDING";
    transactionReference?: string;
    status: "Pending" | "Processing" | "Partially Paid" | "Paid" | "Failed" | "Disputed";
    notes?: string;
    reason: string;
  },
  requestId: string,
) {
  const ctx = await buildOwnerContextByProfileId(ownerProfileId);
  const [lookups, trips] = await Promise.all([
    loadOwnerLookups(ctx),
    findOwnerTrips(ctx, { operatorId: new mongoose.Types.ObjectId(input.operatorId) }),
  ]);

  const tripMap = new Map<string, any>(trips.map((t: any) => [String(t._id), t]));
  const tripIds = trips.map((t: any) => t._id);
  const bookings: any[] = tripIds.length
    ? await M.Booking.find({
        tripId: { $in: tripIds },
        createdAt: {
          $gte: istStartUtc(input.periodFrom),
          $lte: istEndUtc(input.periodTo),
        },
      }).lean()
    : [];

  let grossPaise = 0;
  let deductionsPaise = 0;
  let refundAdjustmentsPaise = 0;
  let netPayablePaise = 0;

  for (const b of bookings) {
    const trip = tripMap.get(String(b.tripId));
    if (!trip) continue;
    const vId = resolveVehicleObjectId(trip);
    if (input.vehicleIds?.length && (!vId || !input.vehicleIds.includes(vId))) {
      continue;
    }
    const fin = computeBookingFinancials(
      b,
      trip,
      lookups.agreements,
      lookups.refundByBookingId,
    );
    grossPaise += fin.grossPaise + fin.retainedCancellationPaise;
    deductionsPaise +=
      fin.agentCommissionPaise +
      fin.operatorCommissionPaise +
      fin.apiPartnerCommissionPaise +
      fin.platformChargesPaise +
      fin.taxPaise;
    refundAdjustmentsPaise += fin.refundAmountPaise;
    netPayablePaise += fin.ownerPayablePaise;
  }

  // Include PER_TRIP and FIXED_RENTAL active agreements if bookings didn't accrue them directly
  const matchingAgreement: any = lookups.agreements.find(
    (a: any) => a.status === "Active" && String(a.operatorId) === input.operatorId,
  );
  if (matchingAgreement?.modelType === "PER_TRIP") {
    const completedTripsCount = trips.filter(
      (t: any) =>
        t.status !== "Cancelled" &&
        t.journeyDate >= input.periodFrom &&
        t.journeyDate <= input.periodTo,
    ).length;
    netPayablePaise +=
      completedTripsCount * Math.round(Number(matchingAgreement.perTripPaise || 0));
  } else if (matchingAgreement?.modelType === "FIXED_RENTAL") {
    netPayablePaise += Math.round(Number(matchingAgreement.fixedRentalPaise || 0));
  }

  const paidPaise = Math.min(Math.round(input.paidPaise), Math.max(0, netPayablePaise));
  const outstandingPaise = Math.max(0, netPayablePaise - paidPaise);
  const effectiveStatus =
    input.status === "Paid" && outstandingPaise === 0
      ? "Paid"
      : paidPaise > 0 && outstandingPaise > 0 && input.status === "Pending"
        ? "Partially Paid"
        : input.status;

  const settlementNumber = `OWN-${input.periodFrom.replace(/-/g, "")}-${Math.random()
    .toString(36)
    .slice(2, 7)
    .toUpperCase()}`;

  const created: any = await runTransaction(async (session) => {
    const [doc] = await M.OwnerSettlement.create(
      [
        {
          settlementNumber,
          ownerProfileId,
          operatorId: input.operatorId,
          agreementId: matchingAgreement?._id,
          periodFrom: input.periodFrom,
          periodTo: input.periodTo,
          vehicleIds: input.vehicleIds || [],
          grossPaise,
          deductionsPaise,
          refundAdjustmentsPaise,
          netPayablePaise,
          paidPaise,
          outstandingPaise,
          paymentMethod: input.paymentMethod,
          transactionReference: input.transactionReference,
          settledAt: effectiveStatus === "Paid" ? new Date() : null,
          status: effectiveStatus,
          preparedBy: admin.userId,
          approvedBy: admin.userId,
          notes: input.notes,
        },
      ],
      { session },
    );

    await M.OwnerNotification.create(
      [
        {
          ownerProfileId,
          operatorId: input.operatorId,
          category: "settlement",
          title: `Settlement ${settlementNumber} (${effectiveStatus})`,
          message: `Settlement period ${input.periodFrom} to ${input.periodTo} created.`,
        },
      ],
      { session },
    );

    await M.Audit.create(
      [
        {
          actorId: admin.userId,
          operatorId: input.operatorId,
          action: "admin.owner.settlement.create",
          resource: "OwnerSettlement",
          resourceId: String(doc._id),
          requestId,
          metadata: {
            ownerProfileId,
            settlementNumber,
            netPayablePaise,
            paidPaise,
            reason: input.reason,
          },
        },
      ],
      { session },
    );

    return doc;
  });

  return {
    id: String(created._id),
    settlementNumber: created.settlementNumber,
    netPayablePaise: created.netPayablePaise,
    paidPaise: created.paidPaise,
    outstandingPaise: created.outstandingPaise,
    status: created.status,
  };
}

export async function updateAdminSettlement(
  admin: Principal,
  settlementId: string,
  input: {
    status?: "Pending" | "Processing" | "Partially Paid" | "Paid" | "Failed" | "Disputed";
    paidPaise?: number;
    paymentMethod?: "BANK_TRANSFER" | "UPI" | "CHEQUE" | "CASH" | "ADJUSTMENT" | "PENDING";
    transactionReference?: string;
    notes?: string;
    reason: string;
  },
  requestId: string,
) {
  const doc: any = await M.OwnerSettlement.findById(settlementId);
  if (!doc) fail(404, "SETTLEMENT_NOT_FOUND", "Settlement not found");

  const nextPaid =
    input.paidPaise !== undefined ? Math.round(input.paidPaise) : doc.paidPaise;
  const outstandingPaise = Math.max(0, doc.netPayablePaise - nextPaid);
  const nextStatus =
    input.status ||
    (outstandingPaise === 0 ? "Paid" : nextPaid > 0 ? "Partially Paid" : doc.status);

  await M.OwnerSettlement.updateOne(
    { _id: doc._id },
    {
      $set: {
        paidPaise: nextPaid,
        outstandingPaise,
        status: nextStatus,
        ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
        ...(input.transactionReference !== undefined
          ? { transactionReference: input.transactionReference }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        settledAt: nextStatus === "Paid" ? new Date() : doc.settledAt,
      },
    },
  );

  await M.Audit.create({
    actorId: admin.userId,
    operatorId: doc.operatorId,
    action: "admin.owner.settlement.update",
    resource: "OwnerSettlement",
    resourceId: String(doc._id),
    requestId,
    metadata: {
      ownerProfileId: String(doc.ownerProfileId),
      nextStatus,
      nextPaid,
      reason: input.reason,
    },
  });

  return {
    id: String(doc._id),
    status: nextStatus,
    paidPaise: nextPaid,
    outstandingPaise,
  };
}

export async function listAdminVehicleSubmissions(status = "Pending") {
  const filter = status === "All" ? {} : { status };
  const items = await M.OwnerVehicleSubmission.find(filter)
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  const profileIds = [...new Set(items.map((i: any) => i.ownerProfileId))];
  const profiles = await M.OwnerProfile.find({ _id: { $in: profileIds } })
    .select("name email")
    .lean();
  const pMap = new Map(profiles.map((p: any) => [String(p._id), p]));

  return items.map((s: any) => {
    const owner: any = pMap.get(String(s.ownerProfileId));
    return {
      id: String(s._id),
      ownerProfileId: String(s.ownerProfileId),
      ownerName: owner?.name || "Owner",
      ownerEmail: owner?.email || "",
      operatorId: s.operatorId ? String(s.operatorId) : null,
      vehicleId: s.vehicleId ? String(s.vehicleId) : null,
      action: s.action,
      payload: s.payload,
      ownershipConfirmation: s.ownershipConfirmation || "NotRequired",
      status: s.status,
      reviewReason: s.reviewReason || "",
      createdAt: s.createdAt,
    };
  });
}

export async function reviewAdminVehicleSubmission(
  admin: Pick<Principal, "userId">,
  submissionId: string,
  input: {
    decision: "Approved" | "Rejected";
    operatorId?: string;
    reviewReason: string;
  },
  requestId: string,
  automatic = false,
) {
  const submission: any = await M.OwnerVehicleSubmission.findById(submissionId);
  if (!submission) fail(404, "SUBMISSION_NOT_FOUND", "Vehicle submission not found");
  if (submission.status !== "Pending") {
    fail(409, "ALREADY_REVIEWED", "Submission has already been reviewed");
  }

  const profile: any = await M.OwnerProfile.findById(submission.ownerProfileId).lean();
  if (!profile) fail(404, "OWNER_NOT_FOUND", "Vehicle owner profile not found");

  const payload = submission.payload || {};
  if (submission.ownershipConfirmation === "Pending") fail(409, "OWNER_CONFIRMATION_REQUIRED", "Owner must confirm ownership before administrator review");
  if (input.operatorId) fail(400, "OWNER_SHARING_REQUIRED", "Approve ownership first. The owner selects the operating operator separately.");

  const result = await runTransaction(async (session) => {
    const lockedSubmission = await M.OwnerVehicleSubmission.updateOne({ _id: submission._id, status: "Pending", ownershipConfirmation: { $ne: "Pending" } }, { $set: { status: input.decision } }, { session });
    if (!lockedSubmission.matchedCount) fail(409, "ALREADY_REVIEWED", "Submission has already been reviewed or needs owner confirmation");
    let createdOrUpdatedVehicleId = submission.vehicleId ? String(submission.vehicleId) : null;

    if (input.decision === "Approved") {
      if (submission.action === "CREATE") {
        const cap = Number(payload.seatingCapacity || 4);
        const vehicleId = new mongoose.Types.ObjectId();
        await reserveRegistration(payload.registrationNumber, vehicleId, "Car", session);
        const [car] = await M.Car.create(
          [
            {
              _id: vehicleId,
              operatorId: null,
              ownerId: null,
              ownerProfileId: profile._id,
              registration: payload.registrationNumber,
              registrationNumber: payload.registrationNumber,
              vehicleName:
                payload.vehicleName || `${payload.make || ""} ${payload.model || ""}`.trim(),
              make: payload.make || "Custom",
              model: payload.model || payload.vehicleCategory || "Vehicle",
              modelName: payload.model || payload.vehicleCategory || "Vehicle",
              year: Number(payload.year || new Date().getFullYear()),
              vehicleCategory: payload.vehicleCategory || "Sedan",
              category: payload.vehicleCategory || "Sedan",
              bookablePassengerCapacity: cap,
              totalPhysicalSeats: cap + 1,
              driverSeatsCount: 1,
              fuelType: payload.fuelType || "Diesel",
              images: payload.images,
              panoramaUrl: payload.panoramaUrl,
              registrationDate: payload.registrationDate
                ? istStartUtc(payload.registrationDate)
                : undefined,
              assignedDriverName: payload.assignedDriverName,
              assignedDriverPhone: payload.assignedDriverPhone,
              status: payload.status || "Active",
              approvalStatus: "Approved",
              color: payload.color || "",
              seatLayout: defaultSeatLayout(cap),
            },
          ],
          { session },
        );
        createdOrUpdatedVehicleId = String(car._id);

      } else if (submission.action === "UPDATE" && submission.vehicleId) {
        const patch: Record<string, unknown> = {
          approvalStatus: "Approved",
        };
        if (payload.vehicleName) patch.vehicleName = payload.vehicleName;
        if (payload.fuelType) patch.fuelType = payload.fuelType;
        if (payload.images) patch.images = payload.images;
        if (payload.panoramaUrl !== undefined) patch.panoramaUrl = payload.panoramaUrl;
        if (payload.assignedDriverName !== undefined) {
          patch.assignedDriverName = payload.assignedDriverName;
        }
        if (payload.assignedDriverPhone !== undefined) {
          patch.assignedDriverPhone = payload.assignedDriverPhone;
        }
        if (payload.status) patch.status = payload.status;
        if (payload.color !== undefined) patch.color = payload.color;

        const isCar = await M.Car.exists({ _id: submission.vehicleId, ownerProfileId: profile._id }).session(session ?? null);
        if (payload.images) {
          const current: any = await (isCar ? M.Car : M.Bus).findOne({ _id: submission.vehicleId, ownerProfileId: profile._id }).select("images").session(session ?? null).lean();
          const uploaded = (current?.images || []).filter((name: string) => /^[a-f\d-]{36}\.(jpg|png|webp)$/.test(name));
          patch.images = [...new Set([...uploaded, ...payload.images])];
          if ((patch.images as string[]).length > 8) fail(409, "PHOTO_LIMIT", "Existing uploaded photos plus new photos exceed the eight-photo limit");
        }
        if (!isCar) { if (patch.vehicleName) { patch.name = patch.vehicleName; delete patch.vehicleName; } delete patch.color; }
        const vehicleUpdate = await (isCar ? M.Car : M.Bus).updateOne(
          { _id: submission.vehicleId, ownerProfileId: profile._id },
          { $set: patch, $inc: { schedulingRevision: 1 } },
          { session },
        );
        if (!vehicleUpdate.matchedCount) fail(409, "VEHICLE_OWNERSHIP_CHANGED", "Vehicle ownership changed; review the submission again");
      }
    }

    await M.OwnerVehicleSubmission.updateOne(
      { _id: submission._id },
      {
        $set: {
          status: input.decision,
          ...(!automatic ? { reviewedBy: admin.userId } : {}),
          reviewedAt: new Date(),
          reviewReason: input.reviewReason,
          ...(createdOrUpdatedVehicleId ? { vehicleId: createdOrUpdatedVehicleId } : {}),
        },
      },
      { session },
    );

    await M.OwnerNotification.create(
      [
        {
          ownerProfileId: profile._id,
          category: "vehicle",
          title: `Vehicle submission ${input.decision.toLowerCase()}`,
          message: `Submission for ${payload.registrationNumber || "vehicle"} was ${input.decision.toLowerCase()}: ${input.reviewReason}`,
        },
      ],
      { session },
    );

    await M.Audit.create(
      [
        {
          actorId: admin.userId,
          action: automatic ? "owner.vehicle.automatically.saved" : "admin.owner.vehicle.submission.review",
          resource: "OwnerVehicleSubmission",
          resourceId: String(submission._id),
          requestId,
          metadata: {
            ownerProfileId: String(profile._id),
            decision: input.decision,
            reviewReason: input.reviewReason,
          },
        },
      ],
      { session },
    );

    return {
      id: String(submission._id),
      status: input.decision,
      vehicleId: createdOrUpdatedVehicleId,
    };
  });

  return result;
}

export async function getAdminOwnerBookingsAndRevenue(
  ownerProfileId: string,
  from?: string,
  to?: string,
) {
  const ctx = await buildOwnerContextByProfileId(ownerProfileId);
  const [bookings, revenue] = await Promise.all([
    listOwnerBookings(ctx, {
      category: "all",
      bookingFrom: from,
      bookingTo: to,
      search: "",
      page: 1,
      limit: 50,
    }),
    getOwnerRevenueSummary(ctx, { from, to }),
  ]);
  return { bookings, revenue };
}
