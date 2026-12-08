import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail, type Principal } from "../../../utils/core.js";
import type { AuthorizedOwnerContext } from "../middleware/owner-context.middleware.js";
import { assertVehicleDocumentAndSafetyForScheduling } from "./vehicle-doc-compliance.service.js";

export const ownerPluginPermissions = [
  "vehicles:view",
  "photos:manage",
  "documents:submit",
  "vehicles:submit",
  "trips:manage",
  "bookings:manage",
  "reports:view",
] as const;
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export async function requireUniqueIndex(
  model: mongoose.Model<any>,
  keys: string[],
) {
  const indexes = await model.collection.indexes().catch(() => []);
  if (
    !indexes.some(
      (index) =>
        index.unique && Object.keys(index.key).join(",") === keys.join(","),
    )
  )
    fail(
      503,
      "OWNER_CONNECTION_INDEXES_REQUIRED",
      "Deploy the owner connection indexes with npm run indexes -w backend before accepting connections or vehicles",
    );
}
export const normalizeRegistration = (value: string) =>
  value.toUpperCase().replace(/[\s-]/g, "");
const profileId = (ctx: AuthorizedOwnerContext) => {
  if (!ctx.ownerProfileId)
    fail(
      409,
      "OWNER_MIGRATION_REQUIRED",
      "Ask your administrator to migrate your owner account first",
    );
  return ctx.ownerProfileId!;
};
export function operatorManager(auth: Principal) {
  if (
    auth.role !== "operator_admin" ||
    !auth.operatorId ||
    !auth.permissions.includes("fleet:write")
  )
    fail(
      403,
      "FORBIDDEN",
      "Operator administrator with fleet permission required",
    );
  return auth.operatorId!;
}

export async function reserveRegistration(
  registration: string,
  vehicleId: mongoose.Types.ObjectId,
  kind: "Car" | "Bus",
  session?: mongoose.ClientSession,
) {
  await requireUniqueIndex(M.VehicleRegistration, ["registration"]);
  const reg = normalizeRegistration(registration);
  if (!/^[A-Z0-9]{4,24}$/.test(reg))
    fail(
      400,
      "INVALID_REGISTRATION",
      "Use a vehicle registration with 4–24 letters or numbers",
    );
  for (const model of [M.Car, M.Bus]) {
    if (
      await model
        .exists({ registration: reg, _id: { $ne: vehicleId } })
        .session(session ?? null)
    )
      fail(
        409,
        "DUPLICATE_REGISTRATION",
        "This registration already belongs to a vehicle. Ask the administrator to review ownership.",
      );
  }
  const existing: any = await M.VehicleRegistration.findOne({
    registration: reg,
  }).session(session ?? null);
  if (existing && String(existing.vehicleId) !== String(vehicleId))
    fail(409, "DUPLICATE_REGISTRATION", "Vehicle registration already exists");
  if (!existing)
    await M.VehicleRegistration.create(
      [{ registration: reg, vehicleId, vehicleKind: kind }],
      { session },
    );
}

async function audit(
  actorId: string,
  connection: any,
  action: string,
  session: mongoose.ClientSession,
  requestId?: string,
  metadata?: Record<string, unknown>,
) {
  await M.Audit.create(
    [
      {
        actorId,
        operatorId: connection.operatorId,
        action,
        resource: "OwnerOperatorConnection",
        resourceId: String(connection._id),
        requestId,
        metadata,
      },
    ],
    { session },
  );
}
export async function eligibleParties(
  connection: any,
  session?: mongoose.ClientSession,
) {
  const owner = await M.OwnerProfile.findOne({
    _id: connection.ownerProfileId,
    status: "Active",
    verificationStatus: "Verified",
  })
    .session(session ?? null)
    .lean();
  const operator = await M.Operator.findOne({
    _id: connection.operatorId,
    status: "approved",
  })
    .session(session ?? null)
    .lean();
  if (!owner || !operator)
    fail(
      409,
      "PARTY_INACTIVE",
      "Owner must be verified and operator must be approved and active",
    );
  // Serialize against administrative suspension, request changes and concurrent acceptance.
  await M.OwnerProfile.updateOne(
    { _id: owner!._id },
    { $inc: { connectionRevision: 1 } },
    { session },
  );
  await M.Operator.updateOne(
    { _id: operator!._id },
    { $inc: { salesRevision: 1 } },
    { session },
  );
  return owner as any;
}

async function selectedVehicles(
  owner: mongoose.Types.ObjectId,
  ids: string[],
  session?: mongoose.ClientSession,
) {
  const vehicles: any[] = [];
  for (const id of [...new Set(ids)]) {
    const car: any = await M.Car.findOne({ _id: id, ownerProfileId: owner })
      .session(session || null)
      .lean();
    const bus: any = car
      ? null
      : await M.Bus.findOne({ _id: id, ownerProfileId: owner })
          .session(session || null)
          .lean();
    const vehicle = car || bus;
    if (!vehicle)
      fail(
        404,
        "VEHICLE_NOT_FOUND",
        "Select only vehicles belonging to this owner",
      );
    if (vehicle.approvalStatus === "Rejected")
      fail(
        409,
        "VEHICLE_NOT_APPROVED",
        "Vehicle has a recorded ownership rejection and cannot be shared",
      );
    vehicles.push({ ...vehicle, kind: car ? "Car" : "Bus" });
  }
  return vehicles;
}

export async function assignSelected(
  connection: any,
  ids: string[],
  actorId: string,
  session: mongoose.ClientSession,
) {
  await requireUniqueIndex(M.VehicleAssignment, ["vehicleId"]);
  const profile: any = await eligibleParties(connection, session);
  const vehicles = await selectedVehicles(
    connection.ownerProfileId,
    ids,
    session,
  );
  let fleetOwner: any = await M.FleetOwner.findOne({
    ownerProfileId: profile._id,
    operatorId: connection.operatorId,
  }).session(session);
  if (!fleetOwner)
    [fleetOwner] = await M.FleetOwner.create(
      [
        {
          ownerProfileId: profile._id,
          operatorId: connection.operatorId,
          name: profile.name,
          email: profile.email,
          phone: profile.phone,
          status: "Active",
        },
      ],
      { session },
    );
  else
    await M.FleetOwner.updateOne(
      { _id: fleetOwner._id },
      { $set: { status: "Active" } },
      { session },
    );
  await M.OwnerProfile.updateOne(
    { _id: profile._id },
    { $addToSet: { legacyFleetOwnerIds: fleetOwner._id } },
    { session },
  );
  for (const vehicle of vehicles) {
    const model = vehicle.kind === "Bus" ? M.Bus : M.Car;
    // The same vehicle write is used by trip creation and assignment/disconnection.
    await model.updateOne(
      { _id: vehicle._id },
      { $inc: { schedulingRevision: 1 } },
      { session },
    );
    const active: any = await M.VehicleAssignment.findOne({
      vehicleId: vehicle._id,
      status: "Active",
    }).session(session);
    if (active && String(active.ownerProfileId) !== String(profile._id))
      fail(
        409,
        "OWNERSHIP_CONFLICT",
        "Existing assignment ownership requires administrator review",
      );
    if (active && String(active.operatorId) !== String(connection.operatorId))
      fail(
        409,
        "VEHICLE_ALREADY_ASSIGNED",
        "End the current operator assignment before sharing this vehicle",
      );
    if (
      vehicle.operatorId &&
      String(vehicle.operatorId) !== String(connection.operatorId)
    )
      fail(
        409,
        "VEHICLE_ALREADY_ASSIGNED",
        "This vehicle is already managed by another operator",
      );
    if (
      await M.EmergencyReservation.exists({
        activeVehicleId: vehicle._id,
      }).session(session)
    )
      fail(
        409,
        "VEHICLE_RESERVED",
        "Vehicle has an active emergency reservation",
      );
    if (!active)
      await M.VehicleAssignment.create(
        [
          {
            ownerProfileId: profile._id,
            fleetOwnerId: fleetOwner._id,
            operatorId: connection.operatorId,
            vehicleId: vehicle._id,
            vehicleKind: vehicle.kind,
            vehicleRegistration: vehicle.registration,
            assignedBy: actorId,
            startDate: new Date(),
            status: "Active",
            connectionId: connection._id,
          },
        ],
        { session },
      );
    else
      await M.VehicleAssignment.updateOne(
        { _id: active._id },
        { $set: { connectionId: connection._id } },
        { session },
      );
    await model.updateOne(
      { _id: vehicle._id, ownerProfileId: profile._id },
      {
        $set: {
          operatorId: connection.operatorId,
          ownerId: fleetOwner._id,
          ownerConnectionId: connection._id,
        },
      },
      { session },
    );
  }
}

export function publicConnection(row: any) {
  return {
    id: String(row._id),
    revision: row.revision || 0,
    ownerProfileId: String(row.ownerProfileId),
    operatorId: String(row.operatorId),
    status:
      ["Pending", "AwaitingOwnerApproval"].includes(row.status) &&
      row.expiresAt <= new Date()
        ? "Expired"
        : row.status,
    vehicleIds: (row.vehicleIds || []).map(String),
    message: row.message || "",
    accessEnabled: row.accessEnabled !== false && !row.revokedAt,
    connectionPermissions: row.connectionPermissions || ownerPluginPermissions,
    lastActivityAt: row.lastActivityAt,
    revokedAt: row.revokedAt,
    expiresAt: row.expiresAt,
    connectedAt: row.connectedAt,
    updatedAt: row.updatedAt,
  };
}

export async function ownerConnectionOverview(
  ctx: AuthorizedOwnerContext,
  search = "",
) {
  const owner = profileId(ctx);
  const rows: any[] = await M.OwnerOperatorConnection.find({
    ownerProfileId: owner,
  })
    .sort({ updatedAt: -1 })
    .lean();
  const operators: any[] = await M.Operator.find({
    status: "approved",
    ...(search
      ? {
          company: new RegExp(
            search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
            "i",
          ),
        }
      : {}),
  })
    .select("company address")
    .sort({ company: 1 })
    .limit(200)
    .lean();
  const known: any[] = await M.Operator.find({
    _id: { $in: rows.map((r) => r.operatorId) },
  })
    .select("company address email phone status")
    .lean();
  const names = new Map(known.map((o) => [String(o._id), o.company]));
  const assignments: any[] = await M.VehicleAssignment.find({
    ownerProfileId: owner,
    status: "Active",
  }).lean();
  const assignmentByVehicle = new Map(
    assignments.map((a) => [String(a.vehicleId), a]),
  );
  const cars: any[] = await M.Car.find({ ownerProfileId: owner })
    .select("registration vehicleName operatorId approvalStatus")
    .lean();
  const buses: any[] = await M.Bus.find({ ownerProfileId: owner })
    .select("registration name operatorId approvalStatus")
    .lean();
  const confirmations: any[] = await M.OwnerVehicleSubmission.find({
    ownerProfileId: owner,
    ownershipConfirmation: "Pending",
    status: "Pending",
  })
    .sort({ createdAt: -1 })
    .lean();
  return {
    operators: operators.map((o) => ({
      id: String(o._id),
      name: o.company,
      address: o.address || "",
    })),
    connections: rows.map((r) => ({
      ...publicConnection(r),
      operatorName: names.get(String(r.operatorId)) || "Operator",
      operator: (() => { const op = known.find(o => String(o._id) === String(r.operatorId)); return op ? { company: op.company, email: op.email, phone: op.phone, address: op.address, status: op.status } : undefined; })(),
    })),
    vehicles: [...cars, ...buses].map((v) => ({
      id: String(v._id),
      registration: v.registration,
      name: v.vehicleName || v.name || "Vehicle",
      operatorId: v.operatorId ? String(v.operatorId) : null,
      approvalStatus: v.approvalStatus,
      connectionId: assignmentByVehicle
        .get(String(v._id))
        ?.connectionId?.toString(),
      releasePending: Boolean(
        assignmentByVehicle.get(String(v._id))?.releaseRequestedAt,
      ),
    })),
    confirmations: confirmations.map((s) => ({
      id: String(s._id),
      operatorId: String(s.operatorId),
      operatorName: names.get(String(s.operatorId)) || "Operator",
      payload: s.payload,
    })),
  };
}

export async function requestOwnerConnection(
  ctx: AuthorizedOwnerContext,
  input: { operatorId: string; vehicleIds: string[]; message: string },
  requestId?: string,
) {
  await requireUniqueIndex(M.OwnerOperatorConnection, [
    "ownerProfileId",
    "operatorId",
  ]);
  const owner = profileId(ctx);
  const token = randomBytes(32).toString("hex");
  return mongoose.connection.transaction(async (session) => {
    await eligibleParties(
      { ownerProfileId: owner, operatorId: input.operatorId },
      session,
    );
    await selectedVehicles(owner, input.vehicleIds, session);
    let row: any = await M.OwnerOperatorConnection.findOne({
      ownerProfileId: owner,
      operatorId: input.operatorId,
    }).session(session);
    if (
      row &&
      ([
        "Connected",
        "Disconnecting",
        "Suspended",
      ].includes(row.status) ||
        (["Pending", "AwaitingOwnerApproval"].includes(row.status) && row.expiresAt > new Date()))
    )
      fail(
        409,
        "CONNECTION_EXISTS",
        "A connection or pending request already exists for this operator",
      );
    const patch = {
      status: "Pending",
      accessEnabled: true,
      revokedAt: null,
      connectionPermissions: [...ownerPluginPermissions],
      vehicleIds: input.vehicleIds,
      message: input.message,
      tokenHash: hash(token),
      expiresAt: new Date(Date.now() + 7 * 86400000),
      connectedAt: null,
      disconnectedAt: null,
    };
    if (row)
      row = await M.OwnerOperatorConnection.findOneAndUpdate(
        { _id: row._id },
        { $set: patch, $inc: { revision: 1 } },
        { new: true, session },
      );
    else
      [row] = await M.OwnerOperatorConnection.create(
        [{ ownerProfileId: owner, operatorId: input.operatorId, ...patch }],
        { session },
      );
    await M.Notification.create(
      [
        {
          operatorId: input.operatorId,
          title: "Owner connection request",
          message: `${ctx.profile?.name || ctx.user.name} wants to operate ${input.vehicleIds.length} shared vehicles with you. Open Owners → Connection requests to review and accept.`,
        },
      ],
      { session },
    );
    await audit(
      ctx.userId,
      row,
      "owner.connection.request",
      session,
      requestId,
    );
    return { connection: publicConnection(row), token };
  });
}

export async function regenerateConnectionLink(
  ctx: AuthorizedOwnerContext,
  connectionId: string,
  requestId?: string,
) {
  const token = randomBytes(32).toString("hex");
  return mongoose.connection.transaction(async (session) => {
    const row: any = await M.OwnerOperatorConnection.findOneAndUpdate(
      {
        _id: connectionId,
        ownerProfileId: profileId(ctx),
        status: { $in: ["Pending", "Expired"] },
      },
      {
        $set: {
          status: "Pending",
          tokenHash: hash(token),
          expiresAt: new Date(Date.now() + 7 * 86400000),
        },
        $inc: { revision: 1 },
      },
      { new: true, session },
    );
    if (!row)
      fail(
        409,
        "LINK_UNAVAILABLE",
        "Only a pending or expired request can generate a link",
      );
    await eligibleParties(row, session);
    await audit(
      ctx.userId,
      row,
      "owner.connection.link.regenerate",
      session,
      requestId,
    );
    return { connection: publicConnection(row), token };
  });
}

export async function operatorConnections(auth: Principal) {
  const operatorId = operatorManager(auth);
  const rows: any[] = await M.OwnerOperatorConnection.find({ operatorId })
    .sort({ updatedAt: -1 })
    .limit(200)
    .lean();
  const profiles: any[] = await M.OwnerProfile.find({
    _id: { $in: rows.map((r) => r.ownerProfileId) },
  })
    .select("name companyName email phone status verificationStatus")
    .lean();
  const byId = new Map(profiles.map((p) => [String(p._id), p]));
  const result = [];
  for (const row of rows) {
    const owner: any = byId.get(String(row.ownerProfileId));
    const vehicles: any[] = [
      ...(await M.Car.find({
        _id: { $in: row.vehicleIds },
        ownerProfileId: row.ownerProfileId,
      }).lean()),
      ...(await M.Bus.find({
        _id: { $in: row.vehicleIds },
        ownerProfileId: row.ownerProfileId,
      }).lean()),
    ];
    result.push({
      ...publicConnection(row),
      owner: owner
        ? {
            name: owner.name,
            companyName: owner.companyName,
            email: row.status === "AwaitingOwnerApproval" ? "" : owner.email,
            phone: row.status === "AwaitingOwnerApproval" ? "" : owner.phone,
            status: owner.status,
            verificationStatus: owner.verificationStatus,
          }
        : null,
      vehicles: vehicles.map((v) => ({
        id: String(v._id),
        registration: v.registration,
        name: v.vehicleName || v.name || `${v.make} ${v.model}`,
        capacity: v.bookablePassengerCapacity || v.capacity,
        approvalStatus: v.approvalStatus,
      })),
    });
  }
  return result;
}

export async function previewConnectionToken(auth: Principal, token: string) {
  const operatorId = operatorManager(auth);
  const row: any = await M.OwnerOperatorConnection.findOne({
    operatorId,
    tokenHash: hash(token),
    status: "Pending",
    expiresAt: { $gt: new Date() },
  }).lean();
  if (!row)
    fail(
      404,
      "INVALID_CONNECTION_LINK",
      "Link is expired, revoked, already used, or intended for another operator",
    );
  const rows = await operatorConnections(auth);
  return rows.find((r) => r.id === String(row._id));
}

export async function decideConnection(
  auth: Principal,
  connectionId: string,
  decision: "Connected" | "Rejected",
  expectedRevision: number,
  requestId?: string,
) {
  const operatorId = operatorManager(auth);
  return mongoose.connection.transaction(async (session) => {
    const row: any = await M.OwnerOperatorConnection.findOneAndUpdate(
      {
        _id: connectionId,
        operatorId,
        revision: expectedRevision,
        status: "Pending",
        expiresAt: { $gt: new Date() },
      },
      {
        $set: {
          status: decision,
          tokenHash: null,
          ...(decision === "Connected" ? { connectedAt: new Date() } : {}),
        },
        $inc: { revision: 1 },
      },
      { session, new: true },
    );
    if (!row)
      fail(
        409,
        "REQUEST_UNAVAILABLE",
        "Connection request is no longer pending",
      );
    await eligibleParties(row, session);
    if (decision === "Connected")
      await assignSelected(
        row,
        row.vehicleIds.map(String),
        auth.userId,
        session,
      );
    await M.OwnerNotification.create(
      [
        {
          ownerProfileId: row.ownerProfileId,
          operatorId,
          category: "assignment",
          title: `Operator connection ${decision.toLowerCase()}`,
          message:
            decision === "Connected"
              ? "Operator accepted your request. Selected vehicles are now shared."
              : "Operator rejected your request.",
        },
      ],
      { session },
    );
    await audit(
      auth.userId,
      row,
      `operator.connection.${decision.toLowerCase()}`,
      session,
      requestId,
    );
    return publicConnection(row);
  });
}

export async function shareConnectionVehicles(
  ctx: AuthorizedOwnerContext,
  connectionId: string,
  ids: string[],
  requestId?: string,
) {
  return mongoose.connection.transaction(async (session) => {
    const row: any = await M.OwnerOperatorConnection.findOneAndUpdate(
      {
        _id: connectionId,
        ownerProfileId: profileId(ctx),
        status: "Connected",
      },
      { $inc: { revision: 1 } },
      { new: true, session },
    );
    if (!row)
      fail(409, "NOT_CONNECTED", "An active accepted connection is required");
    await assignSelected(row, ids, ctx.userId, session);
    await M.OwnerOperatorConnection.updateOne(
      { _id: row._id },
      { $addToSet: { vehicleIds: { $each: ids } } },
      { session },
    );
    await M.Notification.create(
      [
        {
          operatorId: row.operatorId,
          title: "Owner shared vehicles",
          message: `${ctx.profile?.name || ctx.user.name} shared additional vehicles. Open Owners to review.`,
        },
      ],
      { session },
    );
    await audit(
      ctx.userId,
      row,
      "owner.connection.vehicles.share",
      session,
      requestId,
    );
    return { shared: ids.length };
  });
}

export async function closeConnection(
  ctx: AuthorizedOwnerContext,
  connectionId: string,
  requestId?: string,
  revoke = false,
) {
  return mongoose.connection.transaction(async (session) => {
    const row: any = await M.OwnerOperatorConnection.findOneAndUpdate(
      {
        _id: connectionId,
        ownerProfileId: profileId(ctx),
        status: {
          $in: [
            "Pending",
            "AwaitingOwnerApproval",
            "Expired",
            "Connected",
            "Disconnecting",
            "Suspended",
          ],
        },
      },
      { $inc: { revision: 1 } },
      { session, new: true },
    );
    if (!row)
      fail(
        409,
        "REQUEST_UNAVAILABLE",
        "Connection cannot be closed in its current state",
      );
    const assignments: any[] = await M.VehicleAssignment.find({
      connectionId: row._id,
      status: "Active",
    })
      .session(session)
      .lean();
    for (const a of assignments)
      await (a.vehicleKind === "Bus" ? M.Bus : M.Car).updateOne(
        { _id: a.vehicleId },
        { $inc: { schedulingRevision: 1 } },
        { session },
      );
    const busy =
      assignments.length > 0 &&
      Boolean(
        await M.Trip.exists({
          $or: [
            { carId: { $in: assignments.map((a) => a.vehicleId) } },
            { busId: { $in: assignments.map((a) => a.vehicleId) } },
          ],
          status: { $nin: ["Cancelled", "Completed", "Arrived"] },
        }).session(session),
      );
    const reserved =
      assignments.length > 0 &&
      Boolean(
        await M.EmergencyReservation.exists({
          activeVehicleId: { $in: assignments.map((a) => a.vehicleId) },
        }).session(session),
      );
    const status = ["Pending", "AwaitingOwnerApproval", "Expired"].includes(
      row.status,
    )
      ? "Withdrawn"
      : busy || reserved
        ? "Disconnecting"
        : "Disconnected";
    if (status === "Disconnected") {
      for (const a of assignments)
        await (a.vehicleKind === "Bus" ? M.Bus : M.Car).updateOne(
          { _id: a.vehicleId, ownerConnectionId: row._id },
          {
            $set: { operatorId: null, ownerId: null, ownerConnectionId: null },
          },
          { session },
        );
      await M.VehicleAssignment.updateMany(
        { connectionId: row._id, status: "Active" },
        { $set: { status: "Ended", endDate: new Date(), endedBy: ctx.userId } },
        { session },
      );
    }
    await M.OwnerOperatorConnection.updateOne(
      { _id: row._id },
      {
        $set: {
          status,
          tokenHash: null,
          ...(revoke ? { accessEnabled: false, revokedAt: new Date() } : {}),
          ...(status === "Disconnected" ? { disconnectedAt: new Date() } : {}),
        },
      },
      { session },
    );
    await M.Notification.create(
      [
        {
          operatorId: row.operatorId,
          title: `Owner connection ${status.toLowerCase()}`,
          message:
            status === "Disconnecting"
              ? "New trips are blocked. Complete or resolve existing trips and emergency reservations before final disconnection."
              : "Owner connection closed. Historical bookings and settlements are preserved.",
        },
      ],
      { session },
    );
    await audit(
      ctx.userId,
      row,
      revoke ? "owner.api.revoke" : `owner.connection.${status.toLowerCase()}`,
      session,
      requestId,
    );
    return { status, pendingTrips: busy, emergencyReservation: reserved };
  });
}

export async function releaseConnectionVehicle(
  ctx: AuthorizedOwnerContext,
  connectionId: string,
  vehicleId: string,
  requestId?: string,
) {
  return mongoose.connection.transaction(async (session) => {
    const row: any = await M.OwnerOperatorConnection.findOneAndUpdate(
      {
        _id: connectionId,
        ownerProfileId: profileId(ctx),
        status: { $in: ["Connected", "Disconnecting", "Suspended"] },
      },
      { $inc: { revision: 1 } },
      { session, new: true },
    );
    if (!row)
      fail(409, "CONNECTION_UNAVAILABLE", "An accepted connection is required");
    const assignment: any = await M.VehicleAssignment.findOne({
      connectionId: row._id,
      vehicleId,
      ownerProfileId: ctx.ownerProfileId,
      status: "Active",
    }).session(session);
    if (!assignment)
      fail(
        404,
        "ASSIGNMENT_NOT_FOUND",
        "Vehicle is not assigned through this connection",
      );
    const model = assignment.vehicleKind === "Bus" ? M.Bus : M.Car;
    await model.updateOne(
      { _id: vehicleId, ownerConnectionId: row._id },
      { $inc: { schedulingRevision: 1 } },
      { session },
    );
    const busy = await M.Trip.exists({
      $or: [{ carId: vehicleId }, { busId: vehicleId }],
      status: { $nin: ["Cancelled", "Completed", "Arrived"] },
    }).session(session);
    const reserved = await M.EmergencyReservation.exists({
      activeVehicleId: vehicleId,
    }).session(session);
    await M.VehicleAssignment.updateOne(
      { _id: assignment._id },
      {
        $set: {
          releaseRequestedAt: new Date(),
          ...(!busy && !reserved
            ? { status: "Ended", endDate: new Date(), endedBy: ctx.userId }
            : {}),
        },
      },
      { session },
    );
    if (!busy && !reserved) {
      await model.updateOne(
        { _id: vehicleId, ownerConnectionId: row._id },
        { $set: { operatorId: null, ownerId: null, ownerConnectionId: null } },
        { session },
      );
      await M.OwnerOperatorConnection.updateOne(
        { _id: row._id },
        { $pull: { vehicleIds: assignment.vehicleId } },
        { session },
      );
    }
    await M.Notification.create(
      [
        {
          operatorId: row.operatorId,
          title: "Owner vehicle release",
          message: `${assignment.vehicleRegistration}: ${busy || reserved ? "new trips blocked; resolve existing trips/reservations before release" : "vehicle released; historical records preserved"}.`,
        },
      ],
      { session },
    );
    await audit(
      ctx.userId,
      row,
      "owner.connection.vehicle.release",
      session,
      requestId,
    );
    return {
      status: busy || reserved ? "ReleasePending" : "Released",
      vehicleId,
    };
  });
}

export async function assertOwnerVehicleScheduling(
  vehicle: any,
  operatorId: string,
  session: mongoose.ClientSession,
  tripWindow?: { departureAt: Date; arrivalAt: Date },
) {
  if (vehicle.approvalStatus === "Rejected")
    fail(
      409,
      "VEHICLE_NOT_APPROVED",
      "Vehicle has a recorded ownership rejection and cannot be scheduled",
    );
  await assertVehicleDocumentAndSafetyForScheduling(vehicle, session, tripWindow);
  if (!vehicle.ownerConnectionId) return; // Legacy records remain usable until reviewed migration.
  const connection = await M.OwnerOperatorConnection.findOneAndUpdate(
    {
      _id: vehicle.ownerConnectionId,
      operatorId,
      ownerProfileId: vehicle.ownerProfileId,
      status: "Connected",
      accessEnabled: { $ne: false },
      revokedAt: null,
      $or: [
        { connectionPermissions: { $exists: false } },
        { connectionPermissions: "trips:manage" },
      ],
    },
    { $inc: { revision: 1 }, $set: { lastActivityAt: new Date() } },
    { session, new: true },
  );
  if (!connection)
    fail(
      409,
      "OWNER_CONNECTION_INACTIVE",
      "Owner connection does not allow new trips",
    );
  await eligibleParties(connection, session);
  const assignment = await M.VehicleAssignment.exists({
    connectionId: connection!._id,
    vehicleId: vehicle._id,
    status: "Active",
    releaseRequestedAt: null,
    startDate: { $lte: tripWindow?.departureAt || new Date() },
    $or: [
      { endDate: null },
      { endDate: { $gte: tripWindow?.arrivalAt || new Date() } },
    ],
  }).session(session);
  if (!assignment)
    fail(409, "OWNER_ASSIGNMENT_INACTIVE", "Vehicle assignment is not active");
}

export async function adminConnectionStatus(
  actor: Principal,
  connectionId: string,
  status: "Connected" | "Suspended",
  reason: string,
  requestId?: string,
) {
  return mongoose.connection.transaction(async (session) => {
    const row: any = await M.OwnerOperatorConnection.findOneAndUpdate(
      {
        _id: connectionId,
        status: status === "Suspended" ? "Connected" : "Suspended",
      },
      { $set: { status }, $inc: { revision: 1 } },
      { new: true, session },
    );
    if (!row)
      fail(
        409,
        "CONNECTION_UNAVAILABLE",
        "Only an accepted connection can be suspended or resumed",
      );
    if (status === "Connected") await eligibleParties(row, session);
    await M.OwnerNotification.create(
      [
        {
          ownerProfileId: row.ownerProfileId,
          operatorId: row.operatorId,
          category: "assignment",
          title: `Connection ${status === "Suspended" ? "suspended" : "resumed"} by Admin`,
          message: reason,
        },
      ],
      { session },
    );
    await M.Notification.create(
      [
        {
          operatorId: row.operatorId,
          title: "Owner connection status changed",
          message: `${status}: ${reason}`,
        },
      ],
      { session },
    );
    await audit(
      actor.userId,
      row,
      `admin.owner.connection.${status.toLowerCase()}`,
      session,
      requestId,
      { reason },
    );
    return publicConnection(row);
  });
}
