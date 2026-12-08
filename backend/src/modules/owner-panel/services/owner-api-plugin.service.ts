import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail, type Principal } from "../../../utils/core.js";
import type { AuthorizedOwnerContext } from "../middleware/owner-context.middleware.js";
import {
  assignSelected,
  closeConnection,
  eligibleParties,
  operatorManager,
  ownerPluginPermissions,
  publicConnection,
  requireUniqueIndex,
} from "./owner-connections.service.js";

const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
function primaryOwner(ctx: AuthorizedOwnerContext) {
  if (ctx.user.ownerTeamRole)
    fail(
      403,
      "PRIMARY_OWNER_REQUIRED",
      "Only the primary owner can authorize API connections",
    );
  if (!ctx.ownerProfileId) fail(409, "OWNER_MIGRATION_REQUIRED", "Your owner account needs Admin setup before API connections can be enabled");
  return ctx.ownerProfileId!;
}
async function record(
  actorId: string,
  row: any,
  action: string,
  session: mongoose.ClientSession,
  requestId?: string,
) {
  await M.Audit.create(
    [
      {
        actorId,
        operatorId: row.operatorId,
        action,
        resourceId: String(row._id),
        requestId,
        metadata: {
          ownerProfileId: String(row.ownerProfileId),
          accessEnabled: row.accessEnabled,
          permissions: row.connectionPermissions,
          vehicleIds: row.vehicleIds?.map(String),
        },
      },
    ],
    { session },
  );
}

export async function rotateOwnerInvitation(
  ctx: AuthorizedOwnerContext,
  requestId?: string,
) {
  const ownerProfileId = primaryOwner(ctx);
  await requireUniqueIndex(M.OwnerConnectionInvitation, ["ownerProfileId"]);
  const token = randomBytes(32).toString("hex");
  return mongoose.connection.transaction(async (session) => {
    const row = await M.OwnerConnectionInvitation.findOneAndUpdate(
      { ownerProfileId },
      {
        $set: {
          tokenHash: hash(token),
          expiresAt: new Date(Date.now() + 7 * 86400000),
          active: true,
        },
        $inc: { revision: 1 },
      },
      { upsert: true, new: true, session },
    );
    await M.Audit.create(
      [
        {
          actorId: ctx.userId,
          action: "owner.api.invitation.rotate",
          resourceId: String(row!._id),
          requestId,
        },
      ],
      { session },
    );
    return { token, expiresAt: row!.expiresAt };
  });
}

export async function deactivateOwnerInvitation(
  ctx: AuthorizedOwnerContext,
  requestId?: string,
) {
  const ownerProfileId = primaryOwner(ctx);
  return mongoose.connection.transaction(async (session) => {
    const row = await M.OwnerConnectionInvitation.findOneAndUpdate(
      { ownerProfileId },
      { $set: { active: false }, $inc: { revision: 1 } },
      { new: true, session },
    );
    if (row)
      await M.Audit.create(
        [
          {
            actorId: ctx.userId,
            action: "owner.api.invitation.expire",
            resourceId: String(row._id),
            requestId,
          },
        ],
        { session },
      );
    return { active: false };
  });
}

export async function previewOwnerInvitation(auth: Principal, token: string) {
  const operatorId = operatorManager(auth);
  const operator = await M.Operator.exists({
    _id: operatorId,
    status: "approved",
  });
  if (!operator)
    fail(
      403,
      "OPERATOR_NOT_APPROVED",
      "Only approved operators can request owner access",
    );
  const invitation: any = await M.OwnerConnectionInvitation.findOne({
    tokenHash: hash(token),
    active: true,
    expiresAt: { $gt: new Date() },
  }).lean();
  const owner: any =
    invitation &&
    (await M.OwnerProfile.findOne({
      _id: invitation.ownerProfileId,
      status: "Active",
      verificationStatus: "Verified",
    })
      .select("name companyName")
      .lean());
  if (!owner)
    fail(
      404,
      "INVALID_OWNER_INVITATION",
      "Invitation is expired or unavailable",
    );
  return {
    name: owner.name,
    companyName: owner.companyName || "",
    expiresAt: invitation.expiresAt,
  };
}

export async function requestOwnerPlugin(
  auth: Principal,
  token: string,
  message: string,
  requestId?: string,
) {
  const operatorId = operatorManager(auth);
  await requireUniqueIndex(M.OwnerOperatorConnection, [
    "ownerProfileId",
    "operatorId",
  ]);
  await previewOwnerInvitation(auth, token);
  return mongoose.connection.transaction(async (session) => {
    const invitation: any = await M.OwnerConnectionInvitation.findOneAndUpdate(
      { tokenHash: hash(token), active: true, expiresAt: { $gt: new Date() } },
      { $inc: { revision: 1 } },
      { new: true, session },
    );
    if (!invitation)
      fail(
        409,
        "INVITATION_CHANGED",
        "Invitation changed; request a new invitation",
      );
    await eligibleParties(
      { ownerProfileId: invitation.ownerProfileId, operatorId },
      session,
    );
    let row: any = await M.OwnerOperatorConnection.findOne({
      ownerProfileId: invitation.ownerProfileId,
      operatorId,
    }).session(session);
    if (
      row &&
      [
        "Connected",
        "Disconnecting",
        "Suspended",
      ].includes(row.status)
    )
      fail(
        409,
        "CONNECTION_EXISTS",
        "A connection or approval request already exists",
      );
    if (row && ["Pending", "AwaitingOwnerApproval"].includes(row.status) && row.expiresAt > new Date())
      fail(
        409,
        "CONNECTION_EXISTS",
        "Review the existing owner invitation first",
      );
    const patch = {
      status: "AwaitingOwnerApproval",
      accessEnabled: false,
      revokedAt: null,
      vehicleIds: [],
      connectionPermissions: [],
      message,
      tokenHash: null,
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
        [{ ownerProfileId: invitation.ownerProfileId, operatorId, ...patch }],
        { session },
      );
    const operator: any = await M.Operator.findById(operatorId)
      .select("company")
      .session(session)
      .lean();
    await M.OwnerNotification.create(
      [
        {
          ownerProfileId: invitation.ownerProfileId,
          operatorId,
          category: "assignment",
          title: "Owner API access request",
          message: `${operator?.company || "Operator"} requested access. Select vehicles and permissions in Owner API Connections to approve or reject.`,
        },
      ],
      { session },
    );
    await record(
      auth.userId,
      row,
      "operator.owner.api.request",
      session,
      requestId,
    );
    return publicConnection(row);
  });
}

export async function decideOwnerPlugin(
  ctx: AuthorizedOwnerContext,
  connectionId: string,
  input: {
    decision: "Approve" | "Reject";
    expectedRevision: number;
    vehicleIds: string[];
    permissions: string[];
  },
  requestId?: string,
) {
  const ownerProfileId = primaryOwner(ctx);
  return mongoose.connection.transaction(async (session) => {
    const row: any = await M.OwnerOperatorConnection.findOneAndUpdate(
      {
        _id: connectionId,
        ownerProfileId,
        status: "AwaitingOwnerApproval",
        revision: input.expectedRevision,
        expiresAt: { $gt: new Date() },
      },
      {
        $set: {
          status: input.decision === "Approve" ? "Connected" : "Rejected",
          accessEnabled: input.decision === "Approve",
          vehicleIds: input.decision === "Approve" ? input.vehicleIds : [],
          connectionPermissions:
            input.decision === "Approve" ? input.permissions : [],
          connectedAt: input.decision === "Approve" ? new Date() : null,
        },
        $inc: { revision: 1 },
      },
      { new: true, session },
    );
    if (!row)
      fail(
        409,
        "APPROVAL_CHANGED",
        "Request has expired or changed; refresh before deciding",
      );
    await eligibleParties(row, session);
    if (input.decision === "Approve")
      await assignSelected(row, input.vehicleIds, ctx.userId, session);
    await M.Notification.create(
      [
        {
          operatorId: row.operatorId,
          title: `Owner API request ${input.decision === "Approve" ? "approved" : "rejected"}`,
          message:
            "The owner reviewed your access request. Open Owner API Plugin for details.",
        },
      ],
      { session },
    );
    await record(
      ctx.userId,
      row,
      `owner.api.${input.decision.toLowerCase()}`,
      session,
      requestId,
    );
    return publicConnection(row);
  });
}

export async function updateOwnerPlugin(
  ctx: AuthorizedOwnerContext,
  connectionId: string,
  input: {
    expectedRevision: number;
    accessEnabled?: boolean;
    permissions?: string[];
  },
  requestId?: string,
) {
  const ownerProfileId = primaryOwner(ctx);
  return mongoose.connection.transaction(async (session) => {
    const row: any = await M.OwnerOperatorConnection.findOneAndUpdate(
      {
        _id: connectionId,
        ownerProfileId,
        status: "Connected",
        revokedAt: null,
        revision: input.expectedRevision,
      },
      {
        $set: {
          ...(input.accessEnabled !== undefined
            ? { accessEnabled: input.accessEnabled }
            : {}),
          ...(input.permissions
            ? { connectionPermissions: input.permissions }
            : {}),
        },
        $inc: { revision: 1 },
      },
      { new: true, session },
    );
    if (!row)
      fail(
        409,
        "CONNECTION_CHANGED",
        "Only a current active connection can be updated; refresh first",
      );
    if (row.accessEnabled) await eligibleParties(row, session);
    await M.Car.updateMany(
      { ownerConnectionId: row._id },
      { $inc: { schedulingRevision: 1 } },
      { session },
    );
    await M.Bus.updateMany(
      { ownerConnectionId: row._id },
      { $inc: { schedulingRevision: 1 } },
      { session },
    );
    await M.Notification.create(
      [
        {
          operatorId: row.operatorId,
          title: "Owner API access updated",
          message: row.accessEnabled
            ? "Owner enabled access or updated permissions. Refresh Owner API Plugin."
            : "Owner disabled access. New scheduling and normal changes are blocked; existing records are preserved.",
        },
      ],
      { session },
    );
    await record(
      ctx.userId,
      row,
      "owner.api.access.update",
      session,
      requestId,
    );
    return publicConnection(row);
  });
}

export async function revokeOwnerPlugin(
  ctx: AuthorizedOwnerContext,
  connectionId: string,
  requestId?: string,
) {
  primaryOwner(ctx);
  // Existing disconnection workflow retains active assignments until outstanding trips finish.
  return closeConnection(ctx, connectionId, requestId, true);
}

export async function assertPluginPermission(
  connectionId: unknown,
  operatorId: string,
  permission: string,
  session?: mongoose.ClientSession,
) {
  const row: any = await M.OwnerOperatorConnection.findOneAndUpdate(
    {
      _id: connectionId,
      operatorId,
      status: "Connected",
      accessEnabled: { $ne: false },
      revokedAt: null,
      $or: [
        { connectionPermissions: { $exists: false } },
        { connectionPermissions: permission },
      ],
    },
    { $set: { lastActivityAt: new Date() }, $inc: { revision: 1 } },
    { new: true, session },
  );
  if (!row)
    fail(
      403,
      "OWNER_API_ACCESS_DENIED",
      "Owner connection is disabled or does not grant this permission",
    );
  return row;
}

export { ownerPluginPermissions };

export async function completeRestrictedOwnerTrip(
  auth: Principal,
  connectionId: string,
  tripId: string,
  reason: string,
  requestId?: string,
) {
  const operatorId = operatorManager(auth);
  if (!auth.permissions.includes("routes:write"))
    fail(403, "FORBIDDEN", "Trip management permission required");
  return mongoose.connection.transaction(async (session) => {
    const connection: any = await M.OwnerOperatorConnection.findOneAndUpdate(
      {
        _id: connectionId,
        operatorId,
        status: { $in: ["Connected", "Suspended", "Disconnecting"] },
      },
      { $inc: { revision: 1 } },
      { new: true, session },
    );
    if (
      !connection ||
      (connection.status === "Connected" &&
        connection.accessEnabled !== false &&
        !connection.revokedAt)
    )
      fail(
        409,
        "RESTRICTED_CONNECTION_REQUIRED",
        "Use normal trip controls for an enabled connection",
      );
    const trip: any = await M.Trip.findOne({ _id: tripId, operatorId }).session(
      session,
    );
    if (!trip) fail(404, "NOT_FOUND", "Trip not found");
    const vehicleId = trip.carId || trip.busId;
    const assignment = await M.VehicleAssignment.exists({
      connectionId,
      vehicleId,
      status: "Active",
    }).session(session);
    if (
      !assignment ||
      !["On Road", "Arrived", "Completed"].includes(trip.status) ||
      trip.departureAt > new Date()
    )
      fail(
        409,
        "TRIP_COMPLETION_RESTRICTED",
        "Only an already running or arrived assigned trip can be completed",
      );
    if (trip.status === "Completed") return { id: tripId, status: "Completed" };
    await M.Trip.updateOne(
      { _id: tripId, __v: trip.__v },
      { $set: { status: "Completed", bookingOpen: false }, $inc: { __v: 1 } },
      { session },
    );
    await M.Outbox.create(
      [{ operatorId, event: "trip.status.updated", resourceId: tripId }],
      { session },
    );
    await M.Audit.create(
      [
        {
          actorId: auth.userId,
          operatorId,
          action: "owner.api.restricted.trip.complete",
          resourceId: tripId,
          requestId,
          metadata: { connectionId, reason },
        },
      ],
      { session },
    );
    await M.OwnerNotification.create(
      [
        {
          ownerProfileId: connection.ownerProfileId,
          operatorId,
          category: "assignment",
          title: "Existing trip completed",
          message: `Your operator completed a running trip using restricted completion access. Reason: ${reason}`,
        },
      ],
      { session },
    );
    return { id: tripId, status: "Completed" };
  });
}
