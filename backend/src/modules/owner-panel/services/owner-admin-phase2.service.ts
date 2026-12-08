import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail, type Principal } from "../../../utils/core.js";
import { buildOwnerContextByProfileId } from "./owner-admin.service.js";
import { computeDocumentStatus } from "./owner-compliance.service.js";
import { getOwnerFleetOverview } from "./owner-fleet-overview.service.js";
import { listVehicleExpenses } from "./owner-expenses-profitability.service.js";
import { updateReminderSettings } from "./owner-reminders.service.js";
import { addDaysIst, istToday } from "./owner-shared.service.js";

export async function getAdminOwnerFleetSummary(ownerProfileId: string) {
  const ctx = await buildOwnerContextByProfileId(ownerProfileId);
  const fullCtx = {
    ...ctx,
    permissions: new Set<string>([
      ...ctx.permissions,
      "maintenance:view",
      "documents:view",
      "drivers:manage",
      "fuel:manage",
      "finance:view",
    ]),
  };
  const [fleetOverview, docs, ins, maintenance, drivers, inspections, reminderCfg] =
    await Promise.all([
      getOwnerFleetOverview(fullCtx, { preset: "thisMonth" }),
      M.OwnerVehicleDocument.find({ ownerProfileId }).sort({ expiryDate: 1 }).lean(),
      M.VehicleInsurancePolicy.find({ ownerProfileId }).sort({ expiryDate: -1 }).lean(),
      M.VehicleMaintenanceRecord.find({ ownerProfileId })
        .sort({ serviceDate: -1 })
        .limit(30)
        .lean(),
      M.OwnerDriverProfile.find({ ownerProfileId }).sort({ createdAt: -1 }).lean(),
      M.VehicleSafetyInspection.find({ ownerProfileId })
        .sort({ inspectedAt: -1 })
        .limit(20)
        .lean(),
      M.OwnerReminderConfig.findOne({ ownerProfileId }).lean(),
    ]);

  return {
    fleetOverview,
    documents: (docs as any[]).map((d) => ({
      ...d,
      id: String(d._id),
      computedStatus: computeDocumentStatus(d),
    })),
    insurance: (ins as any[]).map((i) => ({ ...i, id: String(i._id) })),
    maintenance: (maintenance as any[]).map((m) => ({ ...m, id: String(m._id) })),
    drivers: (drivers as any[]).map((drv) => ({ ...drv, id: String(drv._id) })),
    safetyInspections: (inspections as any[]).map((insp) => ({
      ...insp,
      id: String(insp._id),
    })),
    reminderConfig: reminderCfg,
  };
}

export async function verifyAdminOwnerDocument(
  admin: Principal,
  documentId: string,
  input: { decision: "Verified" | "Rejected"; reason: string },
  requestId?: string,
) {
  const doc: any = await M.OwnerVehicleDocument.findById(documentId);
  if (!doc) fail(404, "DOCUMENT_NOT_FOUND", "Vehicle document not found");

  doc.verificationStatus = input.decision;
  doc.verifiedBy = admin.userId;
  doc.verificationDate = new Date();
  doc.rejectionReason = input.decision === "Rejected" ? input.reason : undefined;
  doc.status = computeDocumentStatus({
    requiredForVehicle: doc.requiredForVehicle,
    documentNumber: doc.documentNumber,
    attachmentId: doc.attachmentId,
    verificationStatus: input.decision,
    expiryDate: doc.expiryDate,
  });
  await doc.save();

  await M.OwnerNotification.create({
    ownerProfileId: doc.ownerProfileId,
    category: "vehicle",
    title: `${doc.documentType} ${input.decision.toLowerCase()}`,
    message: `Admin marked ${doc.documentType} as ${input.decision}: ${input.reason}`,
  });

  await M.Audit.create({
    actorId: admin.userId,
    action: `admin.owner.document.${input.decision.toLowerCase()}`,
    resource: "OwnerVehicleDocument",
    resourceId: String(doc._id),
    requestId,
    metadata: {
      ownerProfileId: String(doc.ownerProfileId),
      documentType: doc.documentType,
      reason: input.reason,
    },
  });

  return { id: String(doc._id), verificationStatus: doc.verificationStatus, status: doc.status };
}

export async function verifyAdminOwnerDriver(
  admin: Principal,
  driverId: string,
  input: { decision: "Verified" | "Rejected"; reason: string },
  requestId?: string,
) {
  const drv: any = await M.OwnerDriverProfile.findById(driverId);
  if (!drv) fail(404, "DRIVER_NOT_FOUND", "Driver profile not found");

  drv.verificationStatus = input.decision;
  drv.verificationNotes = input.reason;
  drv.verifiedBy = admin.userId;
  await drv.save();

  await M.OwnerNotification.create({
    ownerProfileId: drv.ownerProfileId,
    category: "system",
    title: `Staff verification ${input.decision.toLowerCase()}: ${drv.fullName}`,
    message: `${drv.fullName} (${drv.role}) marked ${input.decision}: ${input.reason}`,
  });

  await M.Audit.create({
    actorId: admin.userId,
    action: `admin.owner.driver.${input.decision.toLowerCase()}`,
    resource: "OwnerDriverProfile",
    resourceId: String(drv._id),
    requestId,
    metadata: { ownerProfileId: String(drv.ownerProfileId), reason: input.reason },
  });

  return { id: String(drv._id), verificationStatus: drv.verificationStatus };
}

export async function getAdminOwnerExpensesData(ownerProfileId: string) {
  const ctx = await buildOwnerContextByProfileId(ownerProfileId);
  return listVehicleExpenses(
    { ...ctx, permissions: new Set([...ctx.permissions, "finance:view"]) },
    { page: 1, limit: 100 },
  );
}

export async function updateAdminOwnerReminders(
  admin: Principal,
  ownerProfileId: string,
  input: any,
  requestId?: string,
) {
  const ctx = await buildOwnerContextByProfileId(ownerProfileId);
  const updated = await updateReminderSettings(ctx, input);
  await M.Audit.create({
    actorId: admin.userId,
    action: "admin.owner.reminders.update",
    resource: "OwnerReminderConfig",
    resourceId: String(ownerProfileId),
    requestId,
    metadata: { ownerProfileId, leadDays: input.leadDays },
  });
  return updated;
}

/**
 * Provides Operators with operational fleet readiness ONLY (availability, maintenance,
 * safety status, document compliance counts, upcoming services, and assigned driver
 * availability). Confidential owner finances, bank accounts, salaries, and private
 * document files/numbers are intentionally excluded.
 */
export async function getOperatorFleetComplianceStatus(operatorId: string) {
  const opObjId = new mongoose.Types.ObjectId(operatorId);
  const [cars, buses] = await Promise.all([
    M.Car.find({ operatorId: opObjId })
      .select("registrationNumber make model vehicleCategory status ownerProfileId assignedDriverName")
      .lean(),
    M.Bus.find({ operatorId: opObjId })
      .select("registration name type status ownerProfileId")
      .lean(),
  ]);

  const vehicleIds = [...cars.map((c: any) => c._id), ...buses.map((b: any) => b._id)];
  if (!vehicleIds.length) return { vehicles: [] };

  const today = istToday();
  const soon30 = addDaysIst(today, 30);

  const [maintRows, schedRows, docRows, insRows, inspRows, accRows, driverAssigns, docCases, assistRows] =
    await Promise.all([
      M.VehicleMaintenanceRecord.find({
        vehicleId: { $in: vehicleIds },
        status: { $in: ["Scheduled", "Pending", "In Progress", "Waiting for Spare Parts"] },
      })
        .select("vehicleId category status makesVehicleUnavailable expectedCompletionDate")
        .lean(),
      M.VehicleMaintenanceSchedule.find({
        vehicleId: { $in: vehicleIds },
        active: true,
        nextDueDate: { $lte: soon30 },
      })
        .select("vehicleId title nextDueDate")
        .lean(),
      M.OwnerVehicleDocument.find({ vehicleId: { $in: vehicleIds } })
        .select("vehicleId requiredForVehicle documentNumber attachmentId verificationStatus expiryDate status isDraft reviewAction")
        .lean(),
      M.VehicleInsurancePolicy.find({
        vehicleId: { $in: vehicleIds },
        status: { $ne: "Superseded" },
      })
        .select("vehicleId expiryDate")
        .sort({ expiryDate: -1 })
        .lean(),
      M.VehicleSafetyInspection.find({ vehicleId: { $in: vehicleIds } })
        .select("vehicleId overallResult severity dispatchBlocked approvalStatus inspectionDateIst")
        .sort({ inspectedAt: -1 })
        .lean(),
      M.AccidentSafetyClearance.find({
        vehicleId: { $in: vehicleIds },
        status: { $ne: "Cleared for Service" },
      })
        .select("vehicleId status")
        .lean(),
      M.OwnerDriverAssignment.find({
        vehicleId: { $in: vehicleIds },
        status: "Active",
      })
        .select("vehicleId driverId")
        .lean(),
      M.VehicleDocumentVerificationCase.find({
        vehicleId: { $in: vehicleIds },
      }).lean(),
      M.VehicleDocumentAssistanceRequest.find({
        vehicleId: { $in: vehicleIds },
      })
        .sort({ createdAt: -1 })
        .lean(),
    ]);

  const ownerProfIds = [
    ...new Set(
      [...cars, ...buses]
        .map((v: any) => v.ownerProfileId)
        .filter(Boolean)
        .map(String),
    ),
  ];
  const drvIds = [...new Set(driverAssigns.map((a: any) => a.driverId))];
  const [drivers, ownerProfiles] = await Promise.all([
    drvIds.length
      ? M.OwnerDriverProfile.find({ _id: { $in: drvIds } })
          .select("fullName role availabilityStatus")
          .lean()
      : Promise.resolve([]),
    ownerProfIds.length
      ? M.OwnerProfile.find({ _id: { $in: ownerProfIds } })
          .select("name phone")
          .lean()
      : Promise.resolve([]),
  ]);
  const drvMap = new Map(drivers.map((d: any) => [String(d._id), d]));
  const ownerProfMap = new Map((ownerProfiles as any[]).map((o) => [String(o._id), o]));
  const caseMap = new Map((docCases as any[]).map((c) => [String(c.vehicleId), c]));
  const assistMap = new Map<string, any>();
  for (const a of assistRows as any[]) {
    const k = String(a.vehicleId);
    if (!assistMap.has(k)) assistMap.set(k, a);
  }

  const vehicles = [
    ...cars.map((c: any) => ({
      id: String(c._id),
      kind: "Car",
      registration: c.registrationNumber,
      name: `${c.make} ${c.model}`,
      category: c.vehicleCategory,
      vehicleStatus: c.status,
      ownerProfileId: c.ownerProfileId ? String(c.ownerProfileId) : null,
      fallbackDriverName: c.assignedDriverName || null,
    })),
    ...buses.map((b: any) => ({
      id: String(b._id),
      kind: "Bus",
      registration: b.registration,
      name: b.name,
      category: b.type,
      vehicleStatus: b.status,
      ownerProfileId: b.ownerProfileId ? String(b.ownerProfileId) : null,
      fallbackDriverName: null,
    })),
  ].map((v) => {
    const activeMaint = (maintRows as any[]).filter((m) => String(m.vehicleId) === v.id);
    const serviceAlerts = (schedRows as any[]).filter((s) => String(s.vehicleId) === v.id);
    const docs = (docRows as any[]).filter((d) => String(d.vehicleId) === v.id);
    const latestIns = (insRows as any[]).find((i) => String(i.vehicleId) === v.id);
    const latestInsp = (inspRows as any[]).find((i) => String(i.vehicleId) === v.id);
    const activeAccHold = (accRows as any[]).some((a) => String(a.vehicleId) === v.id);
    const activeDrvAssign = (driverAssigns as any[]).find((a) => String(a.vehicleId) === v.id);
    const drv: any = activeDrvAssign ? drvMap.get(String(activeDrvAssign.driverId)) : null;
    const vCase: any = caseMap.get(v.id) || null;
    const latestAssist: any = assistMap.get(v.id) || null;
    const ownerProf: any = v.ownerProfileId ? ownerProfMap.get(v.ownerProfileId) : null;

    let validDocs = 0;
    let expiringDocs = 0;
    let expiredDocs = 0;
    for (const d of docs) {
      const st = computeDocumentStatus(d);
      if (st === "Valid") validDocs += 1;
      else if (st === "Expiring Soon") expiringDocs += 1;
      else if (st === "Expired") expiredDocs += 1;
    }

    const insStatus = !latestIns
      ? "Not Recorded"
      : latestIns.expiryDate < today
        ? "Expired"
        : latestIns.expiryDate <= soon30
          ? "Expiring Soon"
          : "Valid";

    const docBlocked = vCase ? !vCase.complianceApproved : docs.some((d) => d.requiredForVehicle !== false && !["Valid", "Expiring Soon", "Not Applicable"].includes(computeDocumentStatus(d)));
    const inspBlocked = Boolean(latestInsp?.dispatchBlocked && latestInsp?.approvalStatus !== "Resolved");
    const maintBlocked = activeMaint.some((m) => m.makesVehicleUnavailable);
    const operationalReady =
      ["Active", "Available"].includes(v.vehicleStatus) &&
      !inspBlocked &&
      !activeAccHold &&
      !maintBlocked;

    return {
      vehicleId: v.id,
      kind: v.kind,
      registration: v.registration,
      vehicleName: v.name,
      category: v.category,
      vehicleStatus: v.vehicleStatus,
      owner: ownerProf
        ? {
            id: String(ownerProf._id),
            name: ownerProf.name,
            referenceCode: vCase?.ownerReferenceCode || `OWN-${String(ownerProf._id).slice(-5).toUpperCase()}`,
          }
        : null,
      availableForTrip: operationalReady && !docBlocked,
      operationalReady,
      documentsApproved: !docBlocked,
      verificationCaseId: vCase ? String(vCase._id) : null,
      requestCode: vCase?.requestCode || null,
      overallDocumentStatus: vCase?.overallStatus || (docs.length ? (docBlocked ? "Documents Pending" : "Documents Approved") : "No Verification Case"),
      documentReadiness: vCase?.documentReadiness || (docBlocked ? "Documents Incomplete" : "Documents Approved"),
      assistanceStatus: latestAssist?.status || null,
      blockingReasons: [
        ...(vCase?.blockingReasons || []),
        ...(inspBlocked ? ["Safety inspection dispatch block active"] : []),
        ...(activeAccHold ? ["Accident safety clearance required"] : []),
        ...(maintBlocked ? ["Vehicle unavailable for maintenance"] : []),
      ],
      activeMaintenanceCount: activeMaint.length,
      maintenanceStatus: activeMaint[0]?.status || "None",
      upcomingServiceAlerts: serviceAlerts.map((s) => ({
        title: s.title,
        nextDueDate: s.nextDueDate,
      })),
      safetyInspectionStatus: latestInsp?.overallResult || "Not Inspected",
      dispatchBlocked: Boolean(latestInsp?.dispatchBlocked) || activeAccHold,
      documentCompliance: {
        validCount: validDocs,
        expiringSoonCount: expiringDocs,
        expiredCount: expiredDocs,
        insuranceStatus: insStatus,
        counts: vCase?.counts || null,
      },
      assignedDriver: drv
        ? {
            name: drv.fullName,
            role: drv.role,
            availabilityStatus: drv.availabilityStatus,
          }
        : v.fallbackDriverName
          ? { name: v.fallbackDriverName, role: "Driver", availabilityStatus: "Assigned" }
          : null,
    };
  });

  return { vehicles };
}
