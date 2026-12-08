import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID, createHash } from "node:crypto";
import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import type { AuthorizedOwnerContext } from "../middleware/owner-context.middleware.js";
import { buildOwnerContextByProfileId } from "./owner-admin.service.js";
import { identityFor } from "../../../services/agent.service.js";
import { requireEmergencyIntegrityIndexes } from "./owner-emergency-integrity.service.js";

// Mongoose 8 propagates the transaction session to every query in this scope.
// Deployments without replica sets fail closed; no non-transactional fallback.
mongoose.set("transactionAsyncLocalStorage", true);
const scope = new AsyncLocalStorage<boolean>();
let failureInjector: ((point: string, kind: string) => void) | undefined;
export function setEmergencyFailureInjector(injector?: typeof failureInjector) {
  if (process.env.NODE_ENV !== "test")
    throw new Error("Failure injection is test-only");
  failureInjector = injector;
}
export function emergencyCheckpoint(point: string, kind: string) {
  failureInjector?.(point, kind);
}

export async function atomicEmergency<T>(work: () => Promise<T>): Promise<T> {
  if (scope.getStore()) return work();
  await requireEmergencyIntegrityIndexes();
  return scope.run(true, () => mongoose.connection.transaction(work));
}

export async function durableEmergency(
  ctx: AuthorizedOwnerContext,
  kind: string,
  args: any[],
  key: string | undefined,
  work: () => Promise<any>,
) {
  if (scope.getStore()) return work();
  if (!ctx.ownerProfileId)
    return fail(400, "PROFILE_REQUIRED", "Owner profile required");
  await requireEmergencyIntegrityIndexes();
  const operationKey =
    key || (ctx as any).emergencyOperationKey || randomUUID();
  const payload = JSON.parse(JSON.stringify(args));
  let op: any;
  try {
    op = await M.EmergencyOperation.findOneAndUpdate(
      { ownerProfileId: ctx.ownerProfileId, kind, key: operationKey },
      { $setOnInsert: { actorId: ctx.userId, payload } },
      { upsert: true, new: true },
    ).lean();
  } catch (error: any) {
    if (error.code !== 11000) throw error;
    op = await M.EmergencyOperation.findOne({
      ownerProfileId: ctx.ownerProfileId,
      kind,
      key: operationKey,
    }).lean();
  }
  // Stable mutation identity prevents one key from being reused for a different action.
  const identityLength =
    kind === "createEmergencyIncident"
      ? 2
      : kind === "transitionIncidentStatus"
        ? 3
        : [
              "createBreakdown",
              "createAccidentRecord",
              "createInsuranceClaim",
            ].includes(kind)
          ? 1
          : kind === "updateInsuranceClaim"
            ? 2
            : undefined;
  const hash = (v: any) =>
    createHash("sha256")
      .update(JSON.stringify(identityLength ? v.slice(0, identityLength) : v))
      .digest("hex");
  if (hash(op.payload) !== hash(payload))
    return fail(
      409,
      "IDEMPOTENCY_CONFLICT",
      "Key was used for a different request",
    );
  if (op.state === "Completed")
    return kind === "createEmergencyIncident"
      ? { ...op.result, duplicatePrevented: true }
      : op.result;
  if (op.state === "Manual Intervention")
    return fail(
      409,
      "MANUAL_INTERVENTION",
      "Review the failed operation before retrying",
    );
  const token = randomUUID();
  const claimed: any = await M.EmergencyOperation.findOneAndUpdate(
    {
      _id: op._id,
      state: { $ne: "Completed" },
      $or: [{ leaseUntil: null }, { leaseUntil: { $lte: new Date() } }],
    },
    {
      $set: {
        state: "Processing",
        checkpoint: "Transaction Pending",
        leaseToken: token,
        leaseUntil: new Date(Date.now() + 120000),
      },
      $inc: { attempts: 1 },
    },
    { new: true },
  ).lean();
  if (!claimed)
    return fail(
      409,
      "OPERATION_IN_PROGRESS",
      "Retry with the same key after the current operation finishes",
    );
  try {
    const result = await atomicEmergency(async () => {
      const current = await M.EmergencyOperation.findOne({
        _id: op._id,
        leaseToken: token,
        leaseUntil: { $gt: new Date() },
      });
      if (!current) return fail(409, "LEASE_LOST", "Operation lease expired");
      emergencyCheckpoint("beforeWork", kind);
      const result = await work();
      if (
        !["replacementLifecycle", "safetyClearanceLifecycle"].includes(kind)
      ) {
        const incidentId =
          result?.incidentId ||
          (result?._id && kind === "createEmergencyIncident" && result._id) ||
          (kind === "transitionIncidentStatus" && args[0]);
        if (incidentId) {
          const incident: any =
            await M.EmergencyIncident.findById(incidentId).lean();
          if (incident) {
            const { queueEmergencyNotification } =
              await import("./owner-notification-outbox.service.js");
            await queueEmergencyNotification(
              incident,
              `operation:${op._id}`,
              "Emergency workflow update",
              `${kind}: ${incident.sosReference}`,
            );
          }
        }
      }
      emergencyCheckpoint("afterWrites", kind);
      const update = await M.EmergencyOperation.updateOne(
        { _id: op._id, leaseToken: token, leaseUntil: { $gt: new Date() } },
        {
          $set: {
            state: "Completed",
            result: JSON.parse(JSON.stringify(result)),
            checkpoint: "Committed",
          },
          $unset: { leaseToken: 1, leaseUntil: 1, lastError: 1 },
          $push: { history: { at: new Date(), state: "Completed" } },
        },
      );
      if (!update.modifiedCount)
        return fail(409, "LEASE_LOST", "Operation ownership changed");
      return result;
    });
    emergencyCheckpoint("afterCommit", kind);
    return result;
  } catch (error: any) {
    const permanent =
      error.code === 11000 ||
      claimed.attempts >= 5 ||
      (error.status >= 400 && error.status < 500);
    await M.EmergencyOperation.updateOne(
      { _id: op._id, leaseToken: token, state: "Processing" },
      {
        $set: {
          state: permanent ? "Manual Intervention" : "Retry Scheduled",
          checkpoint: "Transaction Rolled Back",
          lastError: String(error.code || error.message).slice(0, 200),
          nextAttemptAt: new Date(
            Date.now() + 30000 * 2 ** Math.min(claimed.attempts, 8),
          ),
        },
        $unset: { leaseToken: 1, leaseUntil: 1 },
        $push: {
          history: {
            at: new Date(),
            state: permanent ? "Manual Intervention" : "Retry Scheduled",
          },
        },
      },
    );
    if (error.code === 11000)
      return fail(409, "ALLOCATION_CONFLICT", "Resource is already allocated");
    throw error;
  }
}

export async function recoverEmergencyOperations() {
  const rows: any[] = await M.EmergencyOperation.find({
    state: { $in: ["Pending", "Retry Scheduled", "Processing"] },
    nextAttemptAt: { $lte: new Date() },
    $or: [{ leaseUntil: null }, { leaseUntil: { $lte: new Date() } }],
  })
    .limit(50)
    .lean();
  const core = await import("./owner-emergency-core.service.js");
  const assistance = await import("./owner-assistance-replacement.service.js");
  const accident = await import("./owner-accidents-claims.service.js");
  const lifecycle = await import("./owner-emergency-lifecycle.service.js");
  const handlers: Record<string, Function> = {
    ...core,
    ...assistance,
    ...accident,
    ...lifecycle,
  };
  let recovered = 0;
  for (const row of rows) {
    let invoked = false;
    try {
      if (row.checkpoint === "Committed" && row.result) {
        await M.EmergencyOperation.updateOne(
          { _id: row._id, checkpoint: "Committed" },
          {
            $set: { state: "Completed" },
            $unset: { leaseToken: 1, leaseUntil: 1 },
          },
        );
        recovered++;
        continue;
      }
      const ctx = await buildOwnerContextByProfileId(
        String(row.ownerProfileId),
      );
      const actor = await M.User.findOne({
        _id: row.actorId,
        active: true,
      }).lean();
      if (!actor || ctx.profile.status !== "Active")
        throw new Error("Actor authorization revoked");
      const identity = await identityFor(actor);
      let permissions = new Set(
        (actor as any).ownerPermissions || ctx.profile.permissions || [],
      );
      if (actor.role !== "vehicle_owner") {
        const authority: string[] = identity.permissions;
        if (
          actor.role === "super_admin" ||
          authority.includes("platform:verification:write")
        )
          permissions = new Set([
            ...permissions,
            "inspections:manage",
            "emergency:manage",
            "replacements:manage",
          ]);
        else {
          if (!authority.includes("fleet:write"))
            throw new Error("Coordinator authority revoked");
          const reqId = row.payload[0];
          const resource: any =
            row.kind === "transitionIncidentStatus"
              ? await M.EmergencyIncident.findById(reqId).lean()
              : await M.ReplacementVehicleRequest.findById(reqId).lean();
          if (
            !resource ||
            String(resource.originalOperatorId || resource.operatorId) !==
              String(actor.operatorId)
          )
            throw new Error("Coordinator scope revoked");
          permissions = new Set(["replacements:manage", "emergency:manage"]);
        }
      }
      const handler = handlers[row.kind];
      if (!handler) throw new Error("Unknown operation kind");
      invoked = true;
      await handler(
        {
          ...ctx,
          userId: row.actorId,
          user: { ...actor, ...identity },
          permissions,
          emergencyOperationKey: row.key,
        },
        ...row.payload,
      );
      recovered++;
    } catch (error: any) {
      if (!invoked)
        await M.EmergencyOperation.updateOne(
          { _id: row._id, state: { $ne: "Completed" } },
          {
            $set: {
              state: "Manual Intervention",
              lastError: String(error.message).slice(0, 200),
            },
            $push: {
              history: {
                at: new Date(),
                state: "Manual Intervention",
                reason: "Current authorization or handler unavailable",
              },
            },
          },
        );
    }
  }
  return { examined: rows.length, recovered };
}
