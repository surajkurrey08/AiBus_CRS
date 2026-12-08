import { ensureSafetyHold } from "./owner-emergency-lifecycle.service.js";
import { durableEmergency, atomicEmergency } from "./owner-workflow.service.js";
import { queueEmergencyNotification } from "./owner-notification-outbox.service.js";
import * as M from "../../../models/index.js";
import type { Config } from "../../../config/env.js";
import { fail } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { requireAuthorizedVehicle } from "./owner-attachment.service.js";
import {
  createEmergencyIncident,
  validateEmergencyVehicleLinks,
} from "./owner-emergency-core.service.js";
import { loadOwnerLookups } from "./owner-shared.service.js";

export async function listAccidents(
  ctx: AuthorizedOwnerContext,
  vehicleId?: string,
) {
  requireOwnerPermission(ctx, "emergency:view");
  if (!ctx.ownerProfileId) return { items: [] };
  const filter: Record<string, unknown> = {
    ownerProfileId: ctx.ownerProfileId,
  };
  if (vehicleId) {
    requireAuthorizedVehicle(ctx, vehicleId);
    filter.vehicleId = vehicleId;
  }
  const [lookups, rows] = await Promise.all([
    loadOwnerLookups(ctx),
    M.AccidentRecord.find(filter).sort({ accidentAt: -1 }).lean(),
  ]);
  return {
    items: (rows as any[]).map((a) => ({
      ...a,
      id: String(a._id),
      vehicleRegistration:
        lookups.carMap.get(String(a.vehicleId))?.registrationNumber ||
        lookups.busMap.get(String(a.vehicleId))?.registration ||
        "Vehicle",
    })),
  };
}

async function applyCreateAccidentRecord(
  ctx: AuthorizedOwnerContext,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "emergency:manage");
  if (!ctx.ownerProfileId)
    return fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);
  await validateEmergencyVehicleLinks(ctx, input);

  let incidentId = input.incidentId;
  if (!incidentId) {
    const inc = await createEmergencyIncident(
      ctx,
      {
        vehicleId: input.vehicleId,
        tripId: input.tripId || null,
        driverId: input.driverId || null,
        incidentType: "Vehicle Accident",
        severity: input.severity || "Critical",
        description: input.description,
        manualAddress: input.location,
        photoAttachmentIds: input.photoAttachmentIds || [],
        assistanceRequired: {
          mechanic: true,
          towing: true,
          replacement: true,
          medicalOrPolice: true,
        },
      },
      { role: "vehicle_owner", id: ctx.userId },
      requestId,
    );
    incidentId = inc.id;
  }

  const { severity: _severity, ...accidentInput } = input;
  const created: any = await M.AccidentRecord.create({
    ...accidentInput,
    ownerProfileId: ctx.ownerProfileId,
    incidentId,
    accidentAt: new Date(),
  });

  const incident: any = await M.EmergencyIncident.findById(incidentId).lean();
  await ensureSafetyHold(incident, ctx.userId, String(created._id));

  return {
    id: String(created._id),
    ...created.toObject(),
    officialEmergencyNotice:
      "CRS records accidents for coordination only. If anyone is injured, contact Police (112) and Ambulance (108) directly.",
  };
}

export async function listInsuranceClaims(
  ctx: AuthorizedOwnerContext,
  vehicleId?: string,
) {
  requireOwnerPermission(ctx, "claims:manage");
  if (!ctx.ownerProfileId) return { items: [] };
  const filter: Record<string, unknown> = {
    ownerProfileId: ctx.ownerProfileId,
  };
  if (vehicleId) {
    requireAuthorizedVehicle(ctx, vehicleId);
    filter.vehicleId = vehicleId;
  }
  const [lookups, rows] = await Promise.all([
    loadOwnerLookups(ctx),
    M.InsuranceClaim.find(filter).sort({ submissionDate: -1 }).lean(),
  ]);
  return {
    items: (rows as any[]).map((c) => ({
      ...c,
      id: String(c._id),
      vehicleRegistration:
        lookups.carMap.get(String(c.vehicleId))?.registrationNumber ||
        lookups.busMap.get(String(c.vehicleId))?.registration ||
        "Vehicle",
    })),
  };
}

async function applyCreateInsuranceClaim(
  ctx: AuthorizedOwnerContext,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "claims:manage");
  if (!ctx.ownerProfileId)
    return fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);
  await validateEmergencyVehicleLinks(ctx, input);

  const policy: any = await M.VehicleInsurancePolicy.findOne({
    _id: input.policyId,
    ownerProfileId: ctx.ownerProfileId,
    vehicleId: input.vehicleId,
  }).lean();
  if (!policy)
    return fail(
      404,
      "POLICY_NOT_FOUND",
      "Insurance policy not found for this vehicle",
    );

  const dup = await M.InsuranceClaim.exists({
    ownerProfileId: ctx.ownerProfileId,
    claimReferenceNumber: input.claimReferenceNumber,
  });
  if (dup)
    fail(
      409,
      "CLAIM_REF_EXISTS",
      "A claim with this reference number already exists",
    );

  const created: any = await M.InsuranceClaim.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
    insuranceCompany: policy.insuranceCompany,
    policyNumber: policy.policyNumber,
    manualTrackingOnly: true,
    status: "Submitted",
  });

  await M.Audit.create({
    actorId: ctx.userId,
    action: "owner.insurance.claim.create",
    resource: "InsuranceClaim",
    resourceId: String(created._id),
    requestId,
    metadata: {
      ownerProfileId: String(ctx.ownerProfileId),
      claimReferenceNumber: created.claimReferenceNumber,
    },
  });

  return { id: String(created._id), ...created.toObject() };
}

async function applyUpdateInsuranceClaim(
  ctx: AuthorizedOwnerContext,
  claimId: string,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "claims:manage");
  const doc: any = await M.InsuranceClaim.findOne({
    _id: claimId,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (!doc) return fail(404, "CLAIM_NOT_FOUND", "Insurance claim not found");

  const prevStatus = doc.status;
  await validateEmergencyVehicleLinks(ctx, {
    ...input,
    vehicleId: String(doc.vehicleId),
  });
  Object.assign(doc, input);
  await doc.save();

  if (prevStatus !== doc.status) {
    await M.OwnerNotification.create({
      ownerProfileId: doc.ownerProfileId,
      category: "system",
      title: `Insurance Claim ${doc.claimReferenceNumber}: ${doc.status}`,
      message: `Claim status updated from ${prevStatus} to ${doc.status}${doc.settlementAmountPaise ? ` (Settled: ₹${(doc.settlementAmountPaise / 100).toFixed(2)})` : ""}.`,
    });
  }

  await M.Audit.create({
    actorId: ctx.userId,
    action: "owner.insurance.claim.update",
    resource: "InsuranceClaim",
    resourceId: String(doc._id),
    requestId,
    metadata: {
      ownerProfileId: String(ctx.ownerProfileId),
      fromStatus: prevStatus,
      toStatus: doc.status,
      settlementAmountPaise: doc.settlementAmountPaise,
    },
  });

  // Note: Received insurance recoveries are kept strictly in InsuranceClaim records
  // and NEVER inserted as fake ticket revenue or subtracted blindly from maintenance expenses.
  return { id: String(doc._id), ...doc.toObject() };
}

export async function getEscalationSettings(ctx: AuthorizedOwnerContext) {
  requireOwnerPermission(ctx, "emergency:view");
  if (!ctx.ownerProfileId) {
    return {
      acknowledgeWithinMinutes: 15,
      escalateToAdmin: true,
      channels: { inApp: true, email: true, sms: false, whatsapp: false },
      active: true,
    };
  }
  return M.EmergencyEscalationConfig.findOneAndUpdate(
    { ownerProfileId: ctx.ownerProfileId },
    { $setOnInsert: { ownerProfileId: ctx.ownerProfileId } },
    { upsert: true, new: true },
  ).lean();
}

export async function updateEscalationSettings(
  ctx: AuthorizedOwnerContext,
  input: any,
) {
  requireOwnerPermission(ctx, "emergency:manage");
  if (!ctx.ownerProfileId)
    return fail(400, "PROFILE_REQUIRED", "Owner profile required");
  return M.EmergencyEscalationConfig.findOneAndUpdate(
    { ownerProfileId: ctx.ownerProfileId },
    { $set: input },
    { upsert: true, new: true },
  ).lean();
}

export async function runEmergencyEscalationSweep(
  _config?: Config,
  ownerProfileId?: string,
) {
  const { reliableEscalationSweep } =
    await import("./owner-escalation-reliable.service.js");
  return reliableEscalationSweep(ownerProfileId);
}

export async function createAccidentRecord(
  ...args: Parameters<typeof applyCreateAccidentRecord>
) {
  const input: any = args[1];
  return durableEmergency(
    args[0],
    "createAccidentRecord",
    args.slice(1),
    input?.idempotencyKey || (args[0] as any).emergencyOperationKey,
    async () => {
      const cleanArgs = [...args] as Parameters<
        typeof applyCreateAccidentRecord
      >;
      if (input && typeof input === "object") {
        const { idempotencyKey: _key, ...clean } = input;
        (cleanArgs as any)[1] = clean;
      }
      return applyCreateAccidentRecord(...cleanArgs);
    },
  );
}

export async function createInsuranceClaim(
  ...args: Parameters<typeof applyCreateInsuranceClaim>
) {
  const input: any = args[1];
  return durableEmergency(
    args[0],
    "createInsuranceClaim",
    args.slice(1),
    input?.idempotencyKey || (args[0] as any).emergencyOperationKey,
    async () => {
      const cleanArgs = [...args] as Parameters<
        typeof applyCreateInsuranceClaim
      >;
      if (input && typeof input === "object") {
        const { idempotencyKey: _key, ...clean } = input;
        (cleanArgs as any)[1] = clean;
      }
      return applyCreateInsuranceClaim(...cleanArgs);
    },
  );
}

export async function updateInsuranceClaim(
  ...args: Parameters<typeof applyUpdateInsuranceClaim>
) {
  const input: any = args[2];
  return durableEmergency(
    args[0],
    "updateInsuranceClaim",
    args.slice(1),
    input?.idempotencyKey || (args[0] as any).emergencyOperationKey,
    async () => {
      const cleanArgs = [...args] as Parameters<
        typeof applyUpdateInsuranceClaim
      >;
      if (input && typeof input === "object") {
        const { idempotencyKey: _key, ...clean } = input;
        (cleanArgs as any)[2] = clean;
      }
      return applyUpdateInsuranceClaim(...cleanArgs);
    },
  );
}
