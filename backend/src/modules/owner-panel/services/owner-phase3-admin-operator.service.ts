import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail, type Principal } from "../../../utils/core.js";
import { buildOwnerContextByProfileId } from "./owner-admin.service.js";
import {
  approveReplacementVehicle,
  createServiceProvider,
  findReplacementCandidates,
} from "./owner-assistance-replacement.service.js";
import { transitionIncidentStatus } from "./owner-emergency-core.service.js";
import { updateEscalationSettings } from "./owner-accidents-claims.service.js";

export async function getAdminPlatformEmergencyOverview() {
  const [
    incidents,
    breakdowns,
    accidents,
    mechanics,
    towing,
    replacements,
    claims,
    providers,
    escalationConfigs,
  ] = await Promise.all([
    M.EmergencyIncident.find({}).sort({ reportedAt: -1 }).limit(100).lean(),
    M.BreakdownRecord.find({}).sort({ breakdownAt: -1 }).limit(50).lean(),
    M.AccidentRecord.find({}).sort({ accidentAt: -1 }).limit(50).lean(),
    M.MechanicAssistance.find({}).sort({ assignedAt: -1 }).limit(50).lean(),
    M.TowingRequest.find({}).sort({ assignedAt: -1 }).limit(50).lean(),
    M.ReplacementVehicleRequest.find({}).sort({ createdAt: -1 }).limit(50).lean(),
    M.InsuranceClaim.find({}).sort({ submissionDate: -1 }).limit(50).lean(),
    M.ServiceProvider.find({}).sort({ createdAt: -1 }).limit(100).lean(),
    M.EmergencyEscalationConfig.find({}).lean(),
  ]);

  return {
    summary: {
      activeIncidentsCount: (incidents as any[]).filter(
        (i) => !["Resolved", "Closed", "Cancelled"].includes(i.status),
      ).length,
      criticalSosCount: (incidents as any[]).filter(
        (i) =>
          i.severity === "Critical" &&
          !["Resolved", "Closed", "Cancelled"].includes(i.status),
      ).length,
      openBreakdownsCount: (breakdowns as any[]).filter((b) =>
        ["Open", "In Progress"].includes(b.resolutionStatus),
      ).length,
      accidentsCount: accidents.length,
      pendingMechanicsCount: (mechanics as any[]).filter((m) =>
        ["Requested", "Awaiting Confirmation"].includes(m.status),
      ).length,
      activeTowingCount: (towing as any[]).filter(
        (t) => !["Completed", "Cancelled"].includes(t.status),
      ).length,
      pendingReplacementsCount: (replacements as any[]).filter(
        (r) => r.approvalStatus === "Pending",
      ).length,
      claimsCount: claims.length,
    },
    incidents: (incidents as any[]).map((i) => ({ ...i, id: String(i._id) })),
    providers: (providers as any[]).map((p) => ({ ...p, id: String(p._id) })),
    replacements: (replacements as any[]).map((r) => ({ ...r, id: String(r._id) })),
    claims: (claims as any[]).map((c) => ({ ...c, id: String(c._id) })),
    escalationConfigs,
  };
}

export async function adminCreateVerifiedProvider(admin: Principal, input: any) {
  const dummyCtx: any = {
    userId: admin.userId,
    ownerProfileId: null,
    permissions: new Set(["providers:manage"]),
  };
  const created = await createServiceProvider(dummyCtx, input, true);
  await M.Audit.create({
    actorId: admin.userId,
    action: "admin.emergency.provider.create",
    resource: "ServiceProvider",
    resourceId: created.id,
    metadata: { businessName: input.businessName, category: input.category },
  });
  return created;
}

export async function adminUpdateOwnerEscalation(
  admin: Principal,
  ownerProfileId: string,
  input: any,
) {
  const ctx = await buildOwnerContextByProfileId(ownerProfileId);
  const updated = await updateEscalationSettings(ctx, input);
  await M.Audit.create({
    actorId: admin.userId,
    action: "admin.emergency.escalation.update",
    resource: "EmergencyEscalationConfig",
    resourceId: ownerProfileId,
    metadata: { ownerProfileId, ...input },
  });
  return updated;
}

/**
 * Operator Emergency Coordination view scoped STRICTLY to incidents for vehicles
 * and trips under this operator. Excludes private owner bank, revenue, and claim docs.
 */
export async function listOperatorEmergencyIncidents(operatorId: string) {
  const opObjId = new mongoose.Types.ObjectId(operatorId);
  const [incidents, replacements, transfers, providers] = await Promise.all([
    M.EmergencyIncident.find({ operatorId: opObjId })
      .select(
        "sosReference vehicleId tripId incidentType severity description reportedAt reportedDateIst manualAddress passengerCount status acknowledgedAt resolvedAt assistanceRequired",
      )
      .sort({ reportedAt: -1 })
      .limit(80)
      .lean(),
    M.ReplacementVehicleRequest.find({
      $or: [{ originalOperatorId: opObjId }, { replacementOperatorId: opObjId }],
    })
      .select(
        "incidentId originalVehicleId replacementVehicleId originalTripId passengerCount requiredCapacity transferLocation ownerApproved operatorApproved approvalStatus transferStatus",
      )
      .sort({ createdAt: -1 })
      .limit(40)
      .lean(),
    M.PassengerTransferRecord.find({})
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
    M.ServiceProvider.find({ ownerProfileId: null, verificationStatus: "Verified" })
      .select("businessName category contactNumber city availabilityStatus")
      .lean(),
  ]);

  const vIds = [...new Set((incidents as any[]).map((i) => i.vehicleId))];
  const [cars, buses] = vIds.length
    ? await Promise.all([
        M.Car.find({ _id: { $in: vIds } }).select("registrationNumber make model").lean(),
        M.Bus.find({ _id: { $in: vIds } }).select("registration name").lean(),
      ])
    : [[], []];
  const regMap = new Map<string, string>([
    ...(cars as any[]).map((c): [string, string] => [String(c._id), c.registrationNumber]),
    ...(buses as any[]).map((b): [string, string] => [String(b._id), b.registration]),
  ]);

  const incIdSet = new Set((incidents as any[]).map((i) => String(i._id)));

  return {
    incidents: (incidents as any[]).map((i) => ({
      ...i,
      id: String(i._id),
      vehicleRegistration: regMap.get(String(i.vehicleId)) || "Vehicle",
    })),
    replacements: (replacements as any[]).map((r) => ({ ...r, id: String(r._id) })),
    transfers: (transfers as any[]).filter((t) => incIdSet.has(String(t.incidentId))),
    verifiedProviders: (providers as any[]).map((p) => ({ ...p, id: String(p._id) })),
  };
}

export async function operatorUpdateIncidentStatus(
  operatorId: string,
  operatorUserId: string,
  incidentId: string,
  input: { status: string; notes?: string },
  requestId?: string,
) {
  const inc: any = await M.EmergencyIncident.findOne({
    _id: incidentId,
    operatorId: new mongoose.Types.ObjectId(operatorId),
  }).lean();
  if (!inc) return fail(404, "INCIDENT_NOT_FOUND", "Incident not found for this operator");

  const ownerCtx = await buildOwnerContextByProfileId(String(inc.ownerProfileId));
  return transitionIncidentStatus(
    ownerCtx,
    incidentId,
    input,
    { role: "operator", id: operatorUserId },
    requestId,
  );
}

export async function operatorReplacementCandidates(
  operatorId: string,
  replacementId: string,
) {
  const reqDoc: any = await M.ReplacementVehicleRequest.findOne({
    _id: replacementId,
    originalOperatorId: new mongoose.Types.ObjectId(operatorId),
  }).lean();
  if (!reqDoc) return fail(404, "NOT_FOUND", "Replacement request not found for this operator");
  const ownerCtx = await buildOwnerContextByProfileId(String(reqDoc.ownerProfileId));
  return findReplacementCandidates(
    { ...ownerCtx, permissions: new Set([...ownerCtx.permissions, "replacements:manage"]) },
    replacementId,
  );
}

export async function operatorApproveReplacement(
  operatorId: string,
  replacementId: string,
  input: { replacementVehicleId: string; assignedDriverId?: string | null; allocationPlanNotes?: string },
  actorId?: string,
) {
  const reqDoc: any = await M.ReplacementVehicleRequest.findOne({
    _id: replacementId,
    originalOperatorId: new mongoose.Types.ObjectId(operatorId),
  }).lean();
  if (!reqDoc) return fail(404, "NOT_FOUND", "Replacement request not found for this operator");
  const ownerCtx = await buildOwnerContextByProfileId(String(reqDoc.ownerProfileId));
  return approveReplacementVehicle(
    { ...ownerCtx, userId: actorId || ownerCtx.userId, permissions: new Set([...ownerCtx.permissions, "replacements:manage"]) },
    replacementId,
    {
      ...input,
      ownerApproved: Boolean(reqDoc.ownerApproved) && String(reqDoc.replacementVehicleId) === input.replacementVehicleId,
      operatorApproved: true,
    },
  );
}
