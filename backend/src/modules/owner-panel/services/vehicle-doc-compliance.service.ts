import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import { addDaysIst, istToday } from "./owner-shared.service.js";
import { queueEmergencyNotification } from "./owner-notification-outbox.service.js";

function toIstDateString(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export type EffectiveDocState =
  | "Not Applicable"
  | "Missing"
  | "Draft"
  | "Rejected"
  | "Correction Required"
  | "Expired"
  | "Expiring Soon"
  | "Pending Verification"
  | "Valid";

export function isApprovedWithoutFile(doc: any): boolean {
  return Boolean(
    !doc.attachmentId &&
    !doc.backAttachmentId &&
    !doc.isDraft &&
    doc.verificationStatus === "Verified" &&
    doc.reviewAction === "Approved" &&
    (doc.approvedWithoutFile || (doc.verifiedBy && doc.verificationDate))
  );
}

export function evaluateEffectiveDocumentState(
  doc: any,
  versions: any[] = [],
  referenceDateIst = istToday(),
  expiringWindowDays = 30,
  tripEndDateIst?: string,
): {
  effectiveState: EffectiveDocState;
  hasActiveApprovedFallback: boolean;
  effectiveExpiryDate: string | null;
  expiresBeforeTripEnd: boolean;
} {
  if (
    doc.requiredForVehicle === false ||
    doc.status === "Not Applicable" ||
    doc.verificationStatus === "Not Applicable" ||
    doc.reviewAction === "Not Applicable"
  ) {
    return {
      effectiveState: "Not Applicable",
      hasActiveApprovedFallback: false,
      effectiveExpiryDate: doc.expiryDate ?? null,
      expiresBeforeTripEnd: false,
    };
  }

  const hasContent = Boolean(
    doc.attachmentId || doc.backAttachmentId || doc.documentNumber ||
    isApprovedWithoutFile(doc),
  );
  if (!hasContent) {
    return {
      effectiveState: "Missing",
      hasActiveApprovedFallback: false,
      effectiveExpiryDate: doc.expiryDate ?? null,
      expiresBeforeTripEnd: false,
    };
  }

  if (doc.isDraft) {
    // Check if an older verified version is still active while a draft renewal exists
    const activeFallback = versions.find(
      (v) =>
        (v.verificationStatus === "Verified" || v.reviewAction === "Approved") &&
        (!v.expiryDate || v.expiryDate >= referenceDateIst),
    );
    if (activeFallback) {
      const expiresBeforeTrip = Boolean(
        tripEndDateIst &&
          activeFallback.expiryDate &&
          activeFallback.expiryDate < tripEndDateIst,
      );
      return {
        effectiveState:
          activeFallback.expiryDate &&
          activeFallback.expiryDate <= addDaysIst(referenceDateIst, expiringWindowDays)
            ? "Expiring Soon"
            : "Valid",
        hasActiveApprovedFallback: true,
        effectiveExpiryDate: activeFallback.expiryDate ?? null,
        expiresBeforeTripEnd: expiresBeforeTrip,
      };
    }
    return {
      effectiveState: "Draft",
      hasActiveApprovedFallback: false,
      effectiveExpiryDate: doc.expiryDate ?? null,
      expiresBeforeTripEnd: false,
    };
  }

  if (doc.verificationStatus === "Rejected" || doc.reviewAction === "Rejected") {
    return {
      effectiveState: "Rejected",
      hasActiveApprovedFallback: false,
      effectiveExpiryDate: doc.expiryDate ?? null,
      expiresBeforeTripEnd: false,
    };
  }

  if (
    doc.verificationStatus === "Correction Required" ||
    doc.reviewAction === "Correction Required"
  ) {
    return {
      effectiveState: "Correction Required",
      hasActiveApprovedFallback: false,
      effectiveExpiryDate: doc.expiryDate ?? null,
      expiresBeforeTripEnd: false,
    };
  }

  const verified =
    doc.verificationStatus === "Verified" || doc.reviewAction === "Approved";

  if (verified) {
    if (doc.expiryDate && doc.expiryDate < referenceDateIst) {
      return {
        effectiveState: "Expired",
        hasActiveApprovedFallback: false,
        effectiveExpiryDate: doc.expiryDate,
        expiresBeforeTripEnd: true,
      };
    }
    const expiresBeforeTrip = Boolean(
      tripEndDateIst && doc.expiryDate && doc.expiryDate < tripEndDateIst,
    );
    if (
      doc.expiryDate &&
      doc.expiryDate <= addDaysIst(referenceDateIst, expiringWindowDays)
    ) {
      return {
        effectiveState: "Expiring Soon",
        hasActiveApprovedFallback: false,
        effectiveExpiryDate: doc.expiryDate,
        expiresBeforeTripEnd: expiresBeforeTrip,
      };
    }
    return {
      effectiveState: "Valid",
      hasActiveApprovedFallback: false,
      effectiveExpiryDate: doc.expiryDate ?? null,
      expiresBeforeTripEnd: expiresBeforeTrip,
    };
  }

  // Pending verification — check if renewing an already-Verified non-expired prior version!
  const activeFallback = versions.find(
    (v) =>
      (v.verificationStatus === "Verified" || v.reviewAction === "Approved") &&
      (!v.expiryDate || v.expiryDate >= referenceDateIst),
  );
  if (activeFallback) {
    const expiresBeforeTrip = Boolean(
      tripEndDateIst &&
        activeFallback.expiryDate &&
        activeFallback.expiryDate < tripEndDateIst,
    );
    return {
      effectiveState:
        activeFallback.expiryDate &&
        activeFallback.expiryDate <= addDaysIst(referenceDateIst, expiringWindowDays)
          ? "Expiring Soon"
          : "Valid",
      hasActiveApprovedFallback: true,
      effectiveExpiryDate: activeFallback.expiryDate ?? null,
      expiresBeforeTripEnd: expiresBeforeTrip,
    };
  }

  return {
    effectiveState: "Pending Verification",
    hasActiveApprovedFallback: false,
    effectiveExpiryDate: doc.expiryDate ?? null,
    expiresBeforeTripEnd: false,
  };
}

export async function recomputeVerificationCase(
  vehicleId: string | mongoose.Types.ObjectId,
  session?: mongoose.ClientSession,
  options: { notifyOnStatusChange?: boolean } = {},
) {
  const vId = new mongoose.Types.ObjectId(String(vehicleId));
  const vCase: any = await M.VehicleDocumentVerificationCase.findOne({
    vehicleId: vId,
  }).session(session || null);
  if (!vCase) return null;

  const [docs, versions, activeAssistance, settings] = await Promise.all([
    M.OwnerVehicleDocument.find({ vehicleId: vId }).session(session || null).lean(),
    M.OwnerVehicleDocumentVersion.find({ vehicleId: vId })
      .sort({ versionNumber: -1 })
      .session(session || null)
      .lean(),
    M.VehicleDocumentAssistanceRequest.findOne({
      verificationCaseId: vCase._id,
      status: { $in: ["Requested", "In Progress", "Documents Received", "Uploaded by Admin", "Sent for Verification"] },
    })
      .sort({ createdAt: -1 })
      .session(session || null)
      .lean(),
    M.PlatformSettings.findOne({ key: "platform" })
      .select("documentWorkflow")
      .session(session || null)
      .lean(),
  ]);

  const expiringDays =
    Number((settings as any)?.documentWorkflow?.expiringWarningDays) || 30;
  const today = istToday();

  const versionsByDoc = new Map<string, any[]>();
  for (const v of versions as any[]) {
    const k = String(v.documentId);
    const arr = versionsByDoc.get(k) || [];
    arr.push(v);
    versionsByDoc.set(k, arr);
  }

  const counts = {
    required: 0,
    uploaded: 0,
    missing: 0,
    pendingApproval: 0,
    approved: 0,
    rejected: 0,
    correctionRequired: 0,
    expiringSoon: 0,
    expired: 0,
  };
  const blockingReasons: string[] = [];

  for (const doc of docs as any[]) {
    if (doc.requiredForVehicle === false || doc.status === "Not Applicable" || doc.verificationStatus === "Not Applicable") {
      continue;
    }
    counts.required += 1;
    const ev = evaluateEffectiveDocumentState(
      doc,
      versionsByDoc.get(String(doc._id)) || [],
      today,
      expiringDays,
    );

    if (ev.effectiveState !== "Missing" && ev.effectiveState !== "Draft") {
      counts.uploaded += 1;
    }

    if (ev.effectiveState === "Missing" || ev.effectiveState === "Draft") {
      counts.missing += 1;
      blockingReasons.push(
        ev.effectiveState === "Draft"
          ? `${doc.documentType} is saved as draft and not yet submitted`
          : `${doc.documentType} is missing`,
      );
    } else if (ev.effectiveState === "Rejected") {
      counts.rejected += 1;
      blockingReasons.push(
        `${doc.documentType} was rejected${doc.rejectionReason ? `: ${doc.rejectionReason}` : ""}`,
      );
    } else if (ev.effectiveState === "Correction Required") {
      counts.correctionRequired += 1;
      blockingReasons.push(
        `${doc.documentType} requires correction${doc.correctionNotes || doc.rejectionReason ? `: ${doc.correctionNotes || doc.rejectionReason}` : ""}`,
      );
    } else if (ev.effectiveState === "Expired") {
      counts.expired += 1;
      blockingReasons.push(
        `${doc.documentType} expired${doc.expiryDate ? ` on ${doc.expiryDate}` : ""}`,
      );
    } else if (ev.effectiveState === "Pending Verification") {
      counts.pendingApproval += 1;
      blockingReasons.push(`${doc.documentType} is pending Admin verification`);
    } else if (ev.effectiveState === "Expiring Soon") {
      counts.approved += 1;
      counts.expiringSoon += 1;
    } else if (ev.effectiveState === "Valid") {
      counts.approved += 1;
    }
  }

  let overallStatus: (typeof M.verificationCaseOverallStatuses)[number] = "Documents Pending";
  let documentReadiness: (typeof M.documentReadinessStates)[number] = "Documents Incomplete";
  let complianceApproved = false;

  if (counts.expired > 0) {
    overallStatus = "Documents Expired";
    documentReadiness = "Documents Expired";
  } else if (counts.rejected > 0) {
    overallStatus = "Documents Rejected";
    documentReadiness = "Documents Rejected";
  } else if (counts.correctionRequired > 0) {
    overallStatus = "Correction Required";
    documentReadiness = "Documents Incomplete";
  } else if (counts.required > 0 && counts.approved === counts.required) {
    overallStatus = counts.expiringSoon > 0 ? "Documents Expiring Soon" : "Documents Approved";
    documentReadiness = "Documents Approved";
    complianceApproved = true;
  } else if (counts.pendingApproval > 0 && counts.missing === 0) {
    overallStatus = "Pending Verification";
    documentReadiness = "Verification Pending";
  } else if (activeAssistance && (activeAssistance as any).status === "Documents Received") {
    overallStatus = "Documents Received";
    documentReadiness = "Documents Incomplete";
  } else if (activeAssistance && ["Requested", "In Progress", "Uploaded by Admin"].includes((activeAssistance as any).status)) {
    overallStatus = "Assistance Requested";
    documentReadiness = "Documents Incomplete";
  } else if (counts.pendingApproval > 0) {
    overallStatus = "Pending Verification";
    documentReadiness = "Verification Pending";
  } else {
    overallStatus = "Documents Pending";
    documentReadiness = "Documents Incomplete";
  }

  const prevStatus = vCase.overallStatus;
  const prevApproved = vCase.complianceApproved;

  vCase.counts = counts;
  vCase.blockingReasons = blockingReasons;
  vCase.overallStatus = overallStatus;
  vCase.documentReadiness = documentReadiness;
  vCase.complianceApproved = complianceApproved;
  vCase.lastActivityAt = new Date();
  if (complianceApproved && !vCase.approvedAt) {
    vCase.approvedAt = new Date();
  }
  if (!complianceApproved && overallStatus === "Documents Rejected") {
    vCase.rejectedAt = new Date();
  }
  vCase.revision = (vCase.revision || 0) + 1;

  const statusHash = `${overallStatus}:${counts.approved}/${counts.required}:${counts.rejected}:${counts.expired}`;
  const statusChanged = prevStatus !== overallStatus || prevApproved !== complianceApproved;
  const shouldNotify =
    options.notifyOnStatusChange !== false &&
    statusChanged &&
    vCase.lastNotificationStatusHash !== statusHash;

  if (shouldNotify) {
    vCase.lastNotificationStatusHash = statusHash;
  }
  await vCase.save({ session: session || undefined });

  if (shouldNotify && complianceApproved && !prevApproved) {
    await dispatchComplianceDecisionNotifications(vCase, "approved", session);
  } else if (shouldNotify && overallStatus === "Documents Rejected") {
    await dispatchComplianceDecisionNotifications(vCase, "rejected", session);
  } else if (shouldNotify && overallStatus === "Correction Required") {
    await dispatchComplianceDecisionNotifications(vCase, "correction", session);
  }

  return vCase.toObject();
}

async function dispatchComplianceDecisionNotifications(
  vCase: any,
  outcome: "approved" | "rejected" | "correction",
  session?: mongoose.ClientSession,
) {
  const reg = vCase.vehicleRegistration || "Vehicle";
  const reqCode = vCase.requestCode || "";
  if (outcome === "approved") {
    if (vCase.ownerProfileId) {
      await M.OwnerNotification.create(
        [
          {
            ownerProfileId: vCase.ownerProfileId,
            operatorId: vCase.operatorId || undefined,
            category: "vehicle",
            title: `Vehicle documents approved (${reg})`,
            message: `All mandatory compliance documents for ${reg} (${reqCode}) are verified and approved. The vehicle is now document-ready for trip scheduling.`,
          },
        ],
        { session: session || undefined },
      );
      if (!session) {
        const owner: any = await M.OwnerProfile.findById(vCase.ownerProfileId).lean();
        if (owner?.email) {
          await queueEmergencyNotification(
            {
              _id: vCase._id,
              ownerProfileId: vCase.ownerProfileId,
              operatorId: vCase.operatorId || null,
            },
            `doc-case:${vCase._id}:approved:${vCase.revision}`,
            `Documents Approved — ${reg} (${reqCode})`,
            `Your mandatory vehicle compliance documents for ${reg} (${reqCode}) have been verified and approved by TripCRS Admin.`,
            { inApp: false, email: true, sms: true, whatsapp: true, push: false },
          ).catch(() => {});
        }
      }
    }
    if (vCase.operatorId) {
      await M.Notification.create(
        [
          {
            operatorId: vCase.operatorId,
            title: `Owner documents approved for ${reg}`,
            message: `All mandatory documents for ${reg} (${reqCode}) have been verified by Admin. You can now schedule trips once safety checks clear.`,
          },
        ],
        { session: session || undefined },
      );
      if (!session) {
        const op: any = await M.Operator.findById(vCase.operatorId).lean();
        if (op?.email && vCase.ownerProfileId) {
          await queueEmergencyNotification(
            {
              _id: vCase._id,
              ownerProfileId: vCase.ownerProfileId,
              operatorId: vCase.operatorId,
            },
            `doc-case:${vCase._id}:op-approved:${vCase.revision}`,
            `Vehicle Ready (Docs Approved) — ${reg}`,
            `Owner vehicle ${reg} (${reqCode}) has passed Admin document verification and is unlocked for scheduling.`,
            { inApp: false, email: true, sms: true, whatsapp: true, push: false },
          ).catch(() => {});
        }
      }
    }
  } else if (vCase.ownerProfileId) {
    const label = outcome === "rejected" ? "rejected" : "marked for correction";
    await M.OwnerNotification.create(
      [
        {
          ownerProfileId: vCase.ownerProfileId,
          operatorId: vCase.operatorId || undefined,
          category: "vehicle",
          title: `Document action required (${reg})`,
          message: `Documents for ${reg} (${reqCode}) were ${label}. Review remarks in Vehicle Document Requests and re-upload corrected documents.`,
        },
      ],
      { session: session || undefined },
    );
  }
}

export async function evaluateVehicleDocumentCompliance(
  vehicleId: string | mongoose.Types.ObjectId,
  options: { tripWindow?: { departureAt: Date; arrivalAt: Date }; session?: mongoose.ClientSession } = {},
) {
  const vId = new mongoose.Types.ObjectId(String(vehicleId));
  const session = options.session || null;
  const [vCase, docs, versions, inspHold, accHold, maintHold] = await Promise.all([
    M.VehicleDocumentVerificationCase.findOne({ vehicleId: vId }).session(session).lean() as Promise<any>,
    M.OwnerVehicleDocument.find({ vehicleId: vId }).session(session).lean() as Promise<any[]>,
    M.OwnerVehicleDocumentVersion.find({ vehicleId: vId }).sort({ versionNumber: -1 }).session(session).lean() as Promise<any[]>,
    M.VehicleSafetyInspection.exists({ vehicleId: vId, dispatchBlocked: true, approvalStatus: { $ne: "Resolved" } }).session(session),
    M.AccidentSafetyClearance.exists({ vehicleId: vId, status: { $ne: "Cleared for Service" } }).session(session),
    M.VehicleMaintenanceRecord.exists({ vehicleId: vId, makesVehicleUnavailable: true, status: { $nin: ["Completed", "Cancelled"] } }).session(session),
  ]);

  const today = istToday();
  const tripEndIst = options.tripWindow?.arrivalAt
    ? toIstDateString(options.tripWindow.arrivalAt)
    : undefined;

  const versionsByDoc = new Map<string, any[]>();
  for (const v of versions) {
    const k = String(v.documentId);
    const arr = versionsByDoc.get(k) || [];
    arr.push(v);
    versionsByDoc.set(k, arr);
  }

  let expiredDuringTrip = false;
  let hasExpired = false;
  let hasRejected = false;
  let hasPending = false;
  const docBlockingReasons: string[] = [];

  for (const doc of docs) {
    if (doc.requiredForVehicle === false || doc.status === "Not Applicable" || doc.verificationStatus === "Not Applicable") {
      continue;
    }
    const ev = evaluateEffectiveDocumentState(
      doc,
      versionsByDoc.get(String(doc._id)) || [],
      today,
      30,
      tripEndIst,
    );
    if (ev.effectiveState === "Expired") {
      hasExpired = true;
      docBlockingReasons.push(`${doc.documentType} is expired`);
    } else if (ev.expiresBeforeTripEnd) {
      expiredDuringTrip = true;
      docBlockingReasons.push(
        `${doc.documentType} expires (${ev.effectiveExpiryDate}) before trip arrival (${tripEndIst})`,
      );
    } else if (ev.effectiveState === "Rejected") {
      hasRejected = true;
      docBlockingReasons.push(`${doc.documentType} was rejected`);
    } else if (
      ev.effectiveState === "Missing" ||
      ev.effectiveState === "Draft" ||
      ev.effectiveState === "Correction Required" ||
      ev.effectiveState === "Pending Verification"
    ) {
      hasPending = true;
      docBlockingReasons.push(`${doc.documentType} (${ev.effectiveState})`);
    }
  }

  const operationalBlockingReasons: string[] = [];
  if (accHold) operationalBlockingReasons.push("Accident safety clearance required");
  if (inspHold) operationalBlockingReasons.push("Safety inspection dispatch block active");
  if (maintHold) operationalBlockingReasons.push("Vehicle unavailable due to maintenance");

  const hasVerificationCase = Boolean(vCase);
  const documentsCompliant = hasVerificationCase
    ? Boolean(vCase.complianceApproved) && !hasExpired && !expiredDuringTrip && !hasRejected && !hasPending
    : docs.length === 0 || (!hasExpired && !expiredDuringTrip && !hasRejected && !hasPending);

  return {
    hasVerificationCase,
    overallStatus: vCase?.overallStatus || (docs.length ? (hasExpired ? "Documents Expired" : hasRejected ? "Documents Rejected" : hasPending ? "Documents Pending" : "Documents Approved") : "No Verification Case"),
    documentReadiness: vCase?.documentReadiness || (documentsCompliant ? "Documents Approved" : "Documents Incomplete"),
    documentsCompliant,
    operationalReady: operationalBlockingReasons.length === 0,
    eligibleForScheduling: documentsCompliant && operationalBlockingReasons.length === 0,
    hasExpired: hasExpired || expiredDuringTrip,
    hasRejected,
    hasPending,
    blockingReasons: [...docBlockingReasons, ...operationalBlockingReasons],
    docBlockingReasons,
    operationalBlockingReasons,
  };
}

export async function assertVehicleDocumentAndSafetyForScheduling(
  vehicle: any,
  session: mongoose.ClientSession,
  tripWindow?: { departureAt: Date; arrivalAt: Date },
) {
  if (
    !["Active", "Available"].includes(vehicle.status || "Active")
  ) {
    fail(
      409,
      "VEHICLE_NOT_READY_FOR_DISPATCH",
      "Vehicle status is not active/available for trip dispatch",
    );
  }

  if (
    await M.AccidentSafetyClearance.exists({
      vehicleId: vehicle._id,
      status: { $ne: "Cleared for Service" },
    }).session(session)
  ) {
    fail(
      409,
      "VEHICLE_SAFETY_HOLD",
      "Vehicle requires administrator-approved accident safety clearance",
    );
  }
  if (
    await M.VehicleSafetyInspection.exists({
      vehicleId: vehicle._id,
      dispatchBlocked: true,
      approvalStatus: { $ne: "Resolved" },
    }).session(session)
  ) {
    fail(
      409,
      "VEHICLE_SAFETY_HOLD",
      "Resolve the vehicle dispatch restriction first",
    );
  }
  if (
    await M.VehicleMaintenanceRecord.exists({
      vehicleId: vehicle._id,
      makesVehicleUnavailable: true,
      status: { $nin: ["Completed", "Cancelled"] },
    }).session(session)
  ) {
    fail(409, "VEHICLE_MAINTENANCE", "Vehicle is unavailable for maintenance");
  }

  const evaluation = await evaluateVehicleDocumentCompliance(vehicle._id, {
    tripWindow,
    session,
  });

  if (!evaluation.documentsCompliant) {
    if (evaluation.hasExpired) {
      fail(
        409,
        "VEHICLE_DOCUMENTS_EXPIRED",
        `Vehicle documents expired or expire before trip completion: ${evaluation.docBlockingReasons.join("; ")}`,
      );
    }
    if (evaluation.hasRejected) {
      fail(
        409,
        "VEHICLE_DOCUMENTS_REJECTED",
        `Vehicle documents rejected: ${evaluation.docBlockingReasons.join("; ")}`,
      );
    }
    if (evaluation.hasPending) {
      fail(
        409,
        "VEHICLE_DOCUMENTS_PENDING",
        `Required vehicle documents need submission or Admin verification: ${evaluation.docBlockingReasons.join("; ")}`,
      );
    }
    fail(
      409,
      "VEHICLE_COMPLIANCE_NOT_APPROVED",
      "Vehicle document compliance approval is required before scheduling trips",
    );
  }
}
