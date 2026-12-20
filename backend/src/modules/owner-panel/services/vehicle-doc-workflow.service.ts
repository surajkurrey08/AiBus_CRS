import { scanDocumentExpiry } from "./document-expiry-scan.service.js";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileTypeFromBuffer } from "file-type";
import mongoose from "mongoose";
import type { Config } from "../../../config/env.js";
import * as M from "../../../models/index.js";
import { hashPassword } from "../../../modules/auth/index.js";
import { fail, literalRegex, runTransaction, type Principal } from "../../../utils/core.js";
import type { AuthorizedOwnerContext } from "../middleware/owner-context.middleware.js";
import {
  requireAuthorizedVehicle,
} from "./owner-attachment.service.js";
import { addDaysIst, istToday } from "./owner-shared.service.js";
import { listApplicableRequirementsForVehicle } from "./vehicle-doc-requirements.service.js";
import { ensureOwnerAccountIndexes } from "./owner-admin.service.js";
import {
  evaluateEffectiveDocumentState,
  isApprovedWithoutFile,
  evaluateVehicleDocumentCompliance,
  recomputeVerificationCase,
} from "./vehicle-doc-compliance.service.js";

const ALLOWED_MIME = new Map<string, string>([
  ["application/pdf", "pdf"],
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
]);

function normalizeReg(val: string) {
  return String(val || "").toUpperCase().replace(/[\s-]/g, "");
}

function normalizePhone(val?: string | null) {
  return String(val || "").replace(/[^\d+]/g, "").trim();
}

async function nextSequenceCode(
  key: "doc_request" | "owner_ref",
  prefix: string,
  session?: mongoose.ClientSession,
) {
  const row: any = await M.VehicleDocumentWorkflowSequence.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, session: session || undefined },
  ).lean();
  const num = Number(row?.seq || 1);
  return `${prefix}-${String(num).padStart(6, "0")}`;
}

export async function getDocumentWorkflowSettings(config?: Config) {
  const settings: any = await M.PlatformSettings.findOne({ key: "platform" })
    .select("displayName supportEmail documentWorkflow")
    .lean();
  const wf = settings?.documentWorkflow || {};
  const whatsappNumber =
    (wf.officialWhatsAppNumber || "").trim() ||
    (config?.ADMIN_ASSISTANCE_WHATSAPP || "").trim() ||
    "+91 99999 00000";
  const cleanDigits = whatsappNumber.replace(/[^\d]/g, "");
  return {
    officialWhatsAppNumber: whatsappNumber,
    whatsappDigits: cleanDigits,
    whatsappDisplayName: wf.whatsappDisplayName || "TripCRS Admin Desk",
    enforceMakerChecker: wf.enforceMakerChecker !== false,
    expiringWarningDays: Number(wf.expiringWarningDays) || 30,
  };
}

export function buildWhatsappAssistancePayload(params: {
  vehicleRegistration: string;
  requestCode: string;
  ownerReferenceCode?: string;
  whatsappDigits: string;
  whatsappNumberDisplay: string;
}) {
  const lines = [
    "Hello TripCRS Team,",
    "",
    "I need assistance uploading documents for my vehicle.",
    "",
    `Vehicle Number: ${params.vehicleRegistration}`,
    `Document Request ID: ${params.requestCode}`,
    ...(params.ownerReferenceCode
      ? [`Owner Reference: ${params.ownerReferenceCode}`]
      : []),
    "",
    "Please assist me with document submission and verification.",
    "",
    "Thank you.",
  ];
  const prefillMessage = lines.join("\n");
  const waUrl = params.whatsappDigits
    ? `https://wa.me/${params.whatsappDigits}?text=${encodeURIComponent(prefillMessage)}`
    : null;
  return {
    whatsappNumber: params.whatsappNumberDisplay,
    prefillMessage,
    whatsappUrl: waUrl,
  };
}

export async function recordDocActivity(
  params: {
    verificationCaseId: any;
    vehicleId: any;
    documentId?: any;
    versionNumber?: number;
    actorId?: any;
    actorRole: string;
    actorName?: string;
    action: string;
    uploadSource?: any;
    remarks?: string;
    metadata?: Record<string, unknown>;
    requestId?: string;
  },
  session?: mongoose.ClientSession,
) {
  await M.VehicleDocumentVerificationActivity.create(
    [
      {
        verificationCaseId: params.verificationCaseId,
        vehicleId: params.vehicleId,
        documentId: params.documentId || null,
        versionNumber: params.versionNumber ?? null,
        actorId: params.actorId || null,
        actorRole: params.actorRole,
        actorName: params.actorName,
        action: params.action,
        uploadSource: params.uploadSource || "SYSTEM",
        remarks: params.remarks,
        metadata: params.metadata,
        requestId: params.requestId,
      },
    ],
    { session: session || undefined },
  );
}

/**
 * Resolves or safely registers an OwnerProfile + User (vehicle_owner) + FleetOwner
 * inside a transaction when Operator adds or assigns a vehicle to an owner.
 * Prevents duplicate owner identities across mobile & email.
 */
export async function resolveOrRegisterOwnerForOperatorVehicle(
  operatorId: string,
  assignmentInput: {
    mode: "existing" | "new" | "none";
    ownerProfileId?: string;
    fleetOwnerId?: string;
    ownerName?: string;
    ownerMobile?: string;
    ownerEmail?: string;
  },
  session?: mongoose.ClientSession,
) {
  if (!assignmentInput || assignmentInput.mode === "none") {
    return null;
  }

  let profile: any = null;
  let fleetOwner: any = null;

  if (assignmentInput.mode === "existing") {
    if (assignmentInput.ownerProfileId) {
      profile = await M.OwnerProfile.findById(assignmentInput.ownerProfileId).session(session ?? null);
    } else if (assignmentInput.fleetOwnerId) {
      fleetOwner = await M.FleetOwner.findOne({
        _id: assignmentInput.fleetOwnerId,
        operatorId,
      }).session(session ?? null);
      if (fleetOwner?.ownerProfileId) {
        profile = await M.OwnerProfile.findById(fleetOwner.ownerProfileId).session(session ?? null);
      }
    } else if (assignmentInput.ownerMobile || assignmentInput.ownerEmail) {
      const ors: any[] = [];
      if (assignmentInput.ownerMobile) ors.push({ phone: normalizePhone(assignmentInput.ownerMobile) });
      if (assignmentInput.ownerEmail) ors.push({ email: assignmentInput.ownerEmail.toLowerCase().trim() });
      if (ors.length) profile = await M.OwnerProfile.findOne({ $or: ors }).session(session ?? null);
    }
    if (!profile && !fleetOwner) {
      fail(404, "OWNER_NOT_FOUND", "Selected existing vehicle owner was not found");
    }
    if (!profile && fleetOwner) {
      // Promote legacy FleetOwner if needed
      const email = (
        fleetOwner.email ||
        `owner-${String(fleetOwner._id).slice(-6)}@owner.tripcrs.local`
      ).toLowerCase();
      profile = await M.OwnerProfile.findOne({ email }).session(session ?? null);
      if (!profile) {
        [profile] = await M.OwnerProfile.create(
          [
            {
              name: fleetOwner.name,
              email,
              phone: fleetOwner.phone,
              status: "Active",
              verificationStatus: "Verified",
              legacyFleetOwnerIds: [fleetOwner._id],
            },
          ],
          { session },
        );
      }
      fleetOwner.ownerProfileId = profile._id;
      await fleetOwner.save({ session });
    }
  } else if (assignmentInput.mode === "new") {
    await ensureOwnerAccountIndexes();
    const ownerName = (assignmentInput.ownerName || "").trim();
    const ownerMobile = normalizePhone(assignmentInput.ownerMobile);
    const ownerEmailRaw = (assignmentInput.ownerEmail || "").trim().toLowerCase();
    if (ownerName.length < 2 || ownerMobile.length < 8) {
      fail(
        400,
        "OWNER_DETAILS_REQUIRED",
        "Owner name and valid mobile number are required to register a new owner",
      );
    }
    const emailToUse = ownerEmailRaw || `owner.${ownerMobile.replace(/[^\d]/g, "")}@owner.tripcrs.local`;

    // Prevent duplicate owner identities by phone OR email
    const dupPhoneProfile = await M.OwnerProfile.findOne({ phone: ownerMobile }).session(session ?? null).lean();
    if (dupPhoneProfile) {
      fail(
        409,
        "DUPLICATE_OWNER_IDENTITY",
        `An owner profile already exists for mobile ${ownerMobile}. Select Existing Owner instead.`,
      );
    }
    const dupEmailProfile = await M.OwnerProfile.findOne({ email: emailToUse }).session(session ?? null).lean();
    if (dupEmailProfile) {
      fail(
        409,
        "DUPLICATE_OWNER_IDENTITY",
        `An owner profile already exists for email ${emailToUse}. Select Existing Owner instead.`,
      );
    }
    const dupUser = await M.User.findOne({ email: emailToUse }).session(session ?? null).lean();
    if (dupUser) {
      fail(
        409,
        "DUPLICATE_OWNER_EMAIL",
        `A portal login account already exists for email ${emailToUse}.`,
      );
    }

    [profile] = await M.OwnerProfile.create(
      [
        {
          name: ownerName,
          email: emailToUse,
          phone: ownerMobile,
          status: "Active",
          verificationStatus: "Verified",
          legacyFleetOwnerIds: [],
        },
      ],
      { session },
    );

    const passwordHash = await hashPassword(randomUUID());
    await M.User.create(
      [
        {
          operatorId: null,
          ownerProfileId: profile._id,
          name: ownerName,
          email: emailToUse,
          phone: ownerMobile,
          passwordHash,
          role: "vehicle_owner",
          ownerPermissions: [...M.defaultOwnerPermissions],
          active: true,
        },
      ],
      { session },
    );
  }

  if (!profile) return null;

  if (!fleetOwner) {
    fleetOwner = await M.FleetOwner.findOne({
      operatorId,
      ownerProfileId: profile._id,
    }).session(session ?? null);
  }
  if (!fleetOwner) {
    [fleetOwner] = await M.FleetOwner.create(
      [
        {
          operatorId,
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

  return { profile, fleetOwner };
}

export async function ensureVerificationCaseForVehicle(
  params: {
    vehicle: any;
    vehicleKind: "Car" | "Bus";
    operatorId?: any;
    ownerProfileId?: any;
    assignmentId?: any;
    actorId?: any;
    actorRole?: string;
    actorName?: string;
    requestId?: string;
    sendInitialNotification?: boolean;
  },
  session?: mongoose.ClientSession,
) {
  const { vehicle, vehicleKind } = params;
  const vId = vehicle._id;
  const reg = normalizeReg(vehicle.registrationNumber || vehicle.registration || "");
  const category = vehicle.vehicleCategory || vehicle.category || vehicle.type || "Other";

  let vCase: any = await M.VehicleDocumentVerificationCase.findOne({
    vehicleId: vId,
  }).session(session || null);

  let createdNew = false;
  if (!vCase) {
    const requestCode = await nextSequenceCode("doc_request", "DOC", session);
    const ownerRefSuffix = params.ownerProfileId
      ? String(params.ownerProfileId).slice(-5).toUpperCase()
      : "UNASS";
    const ownerReferenceCode = `OWN-${ownerRefSuffix}`;
    [vCase] = await M.VehicleDocumentVerificationCase.create(
      [
        {
          requestCode,
          ownerReferenceCode,
          vehicleId: vId,
          vehicleKind,
          vehicleRegistration: reg,
          vehicleCategory: category,
          operatingState: vehicle.operatingState || "ALL",
          permitType: vehicle.permitType || "Commercial",
          operatorId: params.operatorId ?? vehicle.operatorId ?? null,
          ownerProfileId: params.ownerProfileId ?? vehicle.ownerProfileId ?? null,
          assignmentId: params.assignmentId ?? null,
          submissionMode: "NOT_STARTED",
          overallStatus: "Documents Pending",
          documentReadiness: "Documents Incomplete",
          complianceApproved: false,
          lastActivityAt: new Date(),
        },
      ],
      { session: session || undefined },
    );
    createdNew = true;
  } else {
    let dirty = false;
    if (params.operatorId && String(vCase.operatorId || "") !== String(params.operatorId)) {
      vCase.operatorId = params.operatorId;
      dirty = true;
    }
    if (params.ownerProfileId && String(vCase.ownerProfileId || "") !== String(params.ownerProfileId)) {
      vCase.ownerProfileId = params.ownerProfileId;
      vCase.ownerReferenceCode = `OWN-${String(params.ownerProfileId).slice(-5).toUpperCase()}`;
      dirty = true;
    }
    if (params.assignmentId && String(vCase.assignmentId || "") !== String(params.assignmentId)) {
      vCase.assignmentId = params.assignmentId;
      dirty = true;
    }
    if (dirty) await vCase.save({ session: session || undefined });
  }

  const effectiveOwnerId = vCase.ownerProfileId;
  if (effectiveOwnerId) {
    // Backfill ownerProfileId on any legacy checklist docs
    await M.OwnerVehicleDocument.updateMany(
      { vehicleId: vId, verificationCaseId: null },
      { $set: { verificationCaseId: vCase._id, ownerProfileId: effectiveOwnerId } },
      { session: session || undefined },
    );
  }

  const requirements = await listApplicableRequirementsForVehicle(
    {
      vehicleCategory: category,
      fuelType: vehicle.fuelType,
      operatingState: vehicle.operatingState || "ALL",
      permitType: vehicle.permitType || "Commercial",
    },
    session,
  );

  const existingDocs = await M.OwnerVehicleDocument.find({ vehicleId: vId })
    .session(session || null)
    .lean();
  const byType = new Map<string, any>();
  for (const d of existingDocs as any[]) {
    byType.set(String(d.documentType), d);
  }

  for (const reqRule of requirements) {
    if (!effectiveOwnerId) break;
    const found = byType.get(reqRule.documentType);
    if (!found) {
      await M.OwnerVehicleDocument.create(
        [
          {
            ownerProfileId: effectiveOwnerId,
            vehicleId: vId,
            verificationCaseId: vCase._id,
            requirementId: reqRule._id,
            documentType: reqRule.documentType,
            customTypeName: reqRule.customTypeName,
            requiredForVehicle: reqRule.mandatory,
            applicableState: vehicle.operatingState || "ALL",
            permitScope: vehicle.permitType || "Commercial",
            verificationStatus: "Pending",
            reviewAction: "Pending",
            status: "Missing",
            versionNumber: 1,
          },
        ],
        { session: session || undefined },
      );
    } else if (!found.verificationCaseId || !found.requirementId) {
      await M.OwnerVehicleDocument.updateOne(
        { _id: found._id },
        {
          $set: {
            verificationCaseId: vCase._id,
            requirementId: reqRule._id,
            requiredForVehicle: reqRule.mandatory,
          },
        },
        { session: session || undefined },
      );
    }
  }

  if (createdNew) {
    await recordDocActivity(
      {
        verificationCaseId: vCase._id,
        vehicleId: vId,
        actorId: params.actorId || null,
        actorRole: params.actorRole || "operator_admin",
        actorName: params.actorName,
        action: "CASE_CREATED",
        remarks: `Document verification case ${vCase.requestCode} created for ${reg}`,
        requestId: params.requestId,
      },
      session,
    );

    if (params.sendInitialNotification !== false && effectiveOwnerId) {
      await M.OwnerNotification.create(
        [
          {
            ownerProfileId: effectiveOwnerId,
            operatorId: vCase.operatorId || undefined,
            category: "vehicle",
            title: `Document submission requested (${reg})`,
            message: `Vehicle ${reg} (${category}) has been assigned and requires mandatory document submission (${vCase.requestCode}). Upload documents directly or request WhatsApp Admin assistance.`,
          },
        ],
        { session: session || undefined },
      );
    }
  }

  const recomputed = await recomputeVerificationCase(vId, session, {
    notifyOnStatusChange: false,
  });
  return recomputed || vCase.toObject();
}

async function hydrateCaseDetail(vCase: any, config?: Config) {
  const [car, bus, owner, operator, docs, versions, assistanceRows, activities, rules, wfSettings] =
    await Promise.all([
      vCase.vehicleKind === "Car"
        ? M.Car.findById(vCase.vehicleId).lean()
        : Promise.resolve(null),
      vCase.vehicleKind === "Bus"
        ? M.Bus.findById(vCase.vehicleId).lean()
        : Promise.resolve(null),
      vCase.ownerProfileId
        ? M.OwnerProfile.findById(vCase.ownerProfileId)
            .select("name email phone companyName city state verificationStatus status")
            .lean()
        : Promise.resolve(null),
      vCase.operatorId
        ? M.Operator.findById(vCase.operatorId)
            .select("company email status")
            .lean()
        : Promise.resolve(null),
      M.OwnerVehicleDocument.find({ vehicleId: vCase.vehicleId })
        .sort({ createdAt: 1 })
        .lean(),
      M.OwnerVehicleDocumentVersion.find({ vehicleId: vCase.vehicleId })
        .sort({ versionNumber: -1 })
        .lean(),
      M.VehicleDocumentAssistanceRequest.find({ verificationCaseId: vCase._id })
        .sort({ createdAt: -1 })
        .lean(),
      M.VehicleDocumentVerificationActivity.find({ verificationCaseId: vCase._id })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      M.VehicleDocumentRequirement.find({}).sort({ displayOrder: 1 }).lean(),
      getDocumentWorkflowSettings(config),
    ]);

  const ruleMap = new Map((rules as any[]).map((r) => [String(r._id), r]));
  const ruleByType = new Map((rules as any[]).map((r) => [r.documentType, r]));
  const versionsByDoc = new Map<string, any[]>();
  const attIds: any[] = [];
  for (const d of docs as any[]) {
    if (d.attachmentId) attIds.push(d.attachmentId);
    if (d.backAttachmentId) attIds.push(d.backAttachmentId);
    if (Array.isArray(d.additionalAttachmentIds)) attIds.push(...d.additionalAttachmentIds);
  }
  for (const v of versions as any[]) {
    const k = String(v.documentId);
    const list = versionsByDoc.get(k) || [];
    list.push({ ...v, id: String(v._id) });
    versionsByDoc.set(k, list);
    if (v.attachmentId) attIds.push(v.attachmentId);
    if (v.backAttachmentId) attIds.push(v.backAttachmentId);
  }

  const attachments = attIds.length
    ? await M.OwnerPrivateAttachment.find({ _id: { $in: attIds } })
        .select("originalName mimeType sizeBytes uploadedBy createdAt scanReview")
        .lean()
    : [];
  const attMap = new Map((attachments as any[]).map((a) => [String(a._id), { ...a, id: String(a._id) }]));

  const uploaderIds = [
    ...new Set(
      (docs as any[])
        .flatMap((d) => [d.uploadedByUserId, d.verifiedBy])
        .filter(Boolean)
        .map(String),
    ),
  ];
  const users = uploaderIds.length
    ? await M.User.find({ _id: { $in: uploaderIds } }).select("name role").lean()
    : [];
  const userMap = new Map((users as any[]).map((u) => [String(u._id), u]));

  const today = istToday();
  const checklist = (docs as any[]).map((doc) => {
    const docVersions = versionsByDoc.get(String(doc._id)) || [];
    const ev = evaluateEffectiveDocumentState(
      doc,
      docVersions,
      today,
      wfSettings.expiringWarningDays,
    );
    const reqRule =
      (doc.requirementId ? ruleMap.get(String(doc.requirementId)) : null) ||
      ruleByType.get(doc.documentType) ||
      null;
    const uploader: any = doc.uploadedByUserId ? userMap.get(String(doc.uploadedByUserId)) : null;
    const verifier: any = doc.verifiedBy ? userMap.get(String(doc.verifiedBy)) : null;

    return {
      ...doc,
      id: String(doc._id),
      verificationCaseId: doc.verificationCaseId ? String(doc.verificationCaseId) : String(vCase._id),
      effectiveState: ev.effectiveState,
      approvedWithoutFile: isApprovedWithoutFile(doc),
      hasActiveApprovedFallback: ev.hasActiveApprovedFallback,
      effectiveExpiryDate: ev.effectiveExpiryDate,
      expiryRequired: reqRule ? Boolean(reqRule.expiryRequired) : true,
      requiresFrontAndBack: reqRule ? Boolean(reqRule.requiresFrontAndBack) : false,
      allowMultipleAttachments: reqRule ? Boolean(reqRule.allowMultipleAttachments) : false,
      verificationInstructions: reqRule?.verificationInstructions || "",
      attachment: doc.attachmentId ? attMap.get(String(doc.attachmentId)) || null : null,
      backAttachment: doc.backAttachmentId ? attMap.get(String(doc.backAttachmentId)) || null : null,
      additionalAttachments: (doc.additionalAttachmentIds || [])
        .map((idVal: any) => attMap.get(String(idVal)))
        .filter(Boolean),
      uploadedByName: uploader?.name || null,
      verifiedByName: verifier?.name || null,
      versions: docVersions,
    };
  });

  const whatsapp = buildWhatsappAssistancePayload({
    vehicleRegistration: vCase.vehicleRegistration,
    requestCode: vCase.requestCode,
    ownerReferenceCode: vCase.ownerReferenceCode,
    whatsappDigits: wfSettings.whatsappDigits,
    whatsappNumberDisplay: wfSettings.officialWhatsAppNumber,
  });

  const vehicleObj: any = car || bus || {};
  return {
    ...vCase,
    id: String(vCase._id),
    vehicleId: String(vCase.vehicleId),
    ownerProfileId: vCase.ownerProfileId ? String(vCase.ownerProfileId) : null,
    operatorId: vCase.operatorId ? String(vCase.operatorId) : null,
    assignedAdminUserId: vCase.assignedAdminUserId ? String(vCase.assignedAdminUserId) : null,
    vehicle: {
      id: String(vCase.vehicleId),
      kind: vCase.vehicleKind,
      registration: vCase.vehicleRegistration,
      make: vehicleObj.make || "",
      model: vehicleObj.model || vehicleObj.name || "",
      category: vCase.vehicleCategory,
      year: vehicleObj.year || null,
      fuelType: vehicleObj.fuelType || null,
      capacity: vehicleObj.bookablePassengerCapacity || vehicleObj.capacity || null,
      status: vehicleObj.status || "Active",
    },
    owner: owner ? { ...owner, id: String((owner as any)._id) } : null,
    operator: operator ? { ...operator, id: String((operator as any)._id) } : null,
    checklist,
    assistanceRequests: (assistanceRows as any[]).map((a) => ({
      ...a,
      id: String(a._id),
      verificationCaseId: String(a.verificationCaseId),
    })),
    latestAssistance: assistanceRows[0]
      ? { ...(assistanceRows[0] as any), id: String((assistanceRows[0] as any)._id) }
      : null,
    timeline: (activities as any[]).map((act) => ({
      ...act,
      id: String(act._id),
    })),
    whatsapp,
    workflowSettings: {
      enforceMakerChecker: wfSettings.enforceMakerChecker,
      officialWhatsAppNumber: wfSettings.officialWhatsAppNumber,
      whatsappDisplayName: wfSettings.whatsappDisplayName,
    },
  };
}

// =========================================================================
// OWNER PORTAL SERVICE METHODS
// =========================================================================

async function findOwnerCaseOrFail(
  ctx: AuthorizedOwnerContext,
  caseIdOrVehicleId: string,
) {
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  if (!mongoose.isValidObjectId(caseIdOrVehicleId)) {
    fail(400, "INVALID_CASE_ID", "Invalid verification request id");
  }
  const objId = new mongoose.Types.ObjectId(caseIdOrVehicleId);
  let vCase: any = await M.VehicleDocumentVerificationCase.findOne({
    ownerProfileId: ctx.ownerProfileId,
    $or: [{ _id: objId }, { vehicleId: objId }],
  });
  if (!vCase) {
    // Check if the owner owns a vehicle without a verification case yet and auto-create safely
    const allowed = ctx.historicalVehicleIds.some((id) => String(id) === String(objId));
    if (allowed) {
      const car = await M.Car.findById(objId).lean();
      const bus = !car ? await M.Bus.findById(objId).lean() : null;
      const veh = car || bus;
      if (veh) {
        vCase = await ensureVerificationCaseForVehicle({
          vehicle: veh,
          vehicleKind: car ? "Car" : "Bus",
          ownerProfileId: ctx.ownerProfileId,
          actorId: ctx.userId,
          actorRole: "vehicle_owner",
          sendInitialNotification: false,
        });
      }
    }
  }
  if (!vCase) {
    fail(404, "DOCUMENT_REQUEST_NOT_FOUND", "Vehicle document request not found");
  }
  return vCase;
}

export async function listOwnerDocumentRequests(
  ctx: AuthorizedOwnerContext,
  config?: Config,
) {
  if (!ctx.ownerProfileId) {
    return { items: [], summary: { total: 0, pending: 0, approved: 0, rejected: 0, assistanceRequested: 0 } };
  }

  // Ensure every vehicle owned by this owner has a canonical case visible on Vehicle Document Requests
  const [cars, buses] = await Promise.all([
    M.Car.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
    M.Bus.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
  ]);
  const existingCases: any[] = await M.VehicleDocumentVerificationCase.find({
    ownerProfileId: ctx.ownerProfileId,
  }).lean();
  const casedVehicleIds = new Set(existingCases.map((c) => String(c.vehicleId)));

  for (const car of cars as any[]) {
    if (!casedVehicleIds.has(String(car._id))) {
      await ensureVerificationCaseForVehicle({
        vehicle: car,
        vehicleKind: "Car",
        ownerProfileId: ctx.ownerProfileId,
        actorId: ctx.userId,
        actorRole: "vehicle_owner",
        sendInitialNotification: false,
      });
    }
  }
  for (const bus of buses as any[]) {
    if (!casedVehicleIds.has(String(bus._id))) {
      await ensureVerificationCaseForVehicle({
        vehicle: bus,
        vehicleKind: "Bus",
        ownerProfileId: ctx.ownerProfileId,
        actorId: ctx.userId,
        actorRole: "vehicle_owner",
        sendInitialNotification: false,
      });
    }
  }

  const allCases = await M.VehicleDocumentVerificationCase.find({
    ownerProfileId: ctx.ownerProfileId,
  })
    .sort({ lastActivityAt: -1, createdAt: -1 })
    .lean();

  const items = await Promise.all(
    (allCases as any[]).map((c) => hydrateCaseDetail(c, config)),
  );

  const summary = {
    total: items.length,
    pending: items.filter((i) =>
      ["Documents Pending", "Pending Verification", "Correction Required"].includes(i.overallStatus),
    ).length,
    approved: items.filter((i) =>
      ["Documents Approved", "Documents Expiring Soon"].includes(i.overallStatus),
    ).length,
    rejected: items.filter((i) => ["Documents Rejected", "Documents Expired"].includes(i.overallStatus)).length,
    assistanceRequested: items.filter((i) =>
      ["Assistance Requested", "Documents Received"].includes(i.overallStatus),
    ).length,
  };

  return { items, summary };
}

export async function getOwnerDocumentRequestDetail(
  ctx: AuthorizedOwnerContext,
  caseIdOrVehicleId: string,
  config?: Config,
) {
  const vCase = await findOwnerCaseOrFail(ctx, caseIdOrVehicleId);
  return hydrateCaseDetail(
    typeof vCase.toObject === "function" ? vCase.toObject() : vCase,
    config,
  );
}

async function applyChecklistDocumentUpload(params: {
  vCase: any;
  input: {
    documentId?: string;
    documentType: (typeof M.vehicleDocumentTypes)[number];
    customTypeName?: string;
    documentNumber?: string;
    issuingAuthority?: string;
    issueDate?: string | null;
    expiryDate?: string | null;
    attachmentId?: string | null;
    backAttachmentId?: string | null;
    additionalAttachmentIds?: string[];
    notes?: string;
    saveAsDraft?: boolean;
  };
  uploadSource: (typeof M.documentUploadSources)[number];
  actorId: string;
  actorRole: string;
  actorName?: string;
  requestId?: string;
}) {
  const { vCase, input } = params;
  return runTransaction(async (session) => {
    let doc: any = input.documentId
      ? await M.OwnerVehicleDocument.findOne({
          _id: input.documentId,
          vehicleId: vCase.vehicleId,
        }).session(session ?? null)
      : await M.OwnerVehicleDocument.findOne({
          vehicleId: vCase.vehicleId,
          documentType: input.documentType,
        }).session(session ?? null);

    const now = new Date();
    const isDraft = Boolean(input.saveAsDraft);
    const hasPayload = Boolean(
      input.attachmentId || input.backAttachmentId || input.documentNumber,
    );
    if (!hasPayload && !isDraft) {
      fail(
        400,
        "DOCUMENT_FILE_OR_NUMBER_REQUIRED",
        "Attach a PDF/image file or provide the document number before uploading",
      );
    }

    if (!doc) {
      [doc] = await M.OwnerVehicleDocument.create(
        [
          {
            ownerProfileId: vCase.ownerProfileId,
            vehicleId: vCase.vehicleId,
            verificationCaseId: vCase._id,
            documentType: input.documentType,
            customTypeName: input.customTypeName,
            requiredForVehicle: true,
            documentNumber: input.documentNumber,
            issuingAuthority: input.issuingAuthority,
            issueDate: input.issueDate ?? null,
            expiryDate: input.expiryDate ?? null,
            attachmentId: input.attachmentId ?? null,
            backAttachmentId: input.backAttachmentId ?? null,
            additionalAttachmentIds: input.additionalAttachmentIds || [],
            uploadSource: params.uploadSource,
            uploadedByUserId: params.actorId,
            uploadedByRole: params.actorRole,
            uploadedAt: now,
            submittedAt: isDraft ? null : now,
            isDraft,
            verificationStatus: "Pending",
            reviewAction: "Pending",
            status: "Pending Verification",
            versionNumber: 1,
            notes: input.notes,
          },
        ],
        { session },
      );
    } else {
      // Snapshot existing version if previously had content
      if (doc.attachmentId || doc.documentNumber || doc.backAttachmentId) {
        await M.OwnerVehicleDocumentVersion.create(
          [
            {
              ownerProfileId: doc.ownerProfileId,
              documentId: doc._id,
              vehicleId: doc.vehicleId,
              verificationCaseId: vCase._id,
              versionNumber: doc.versionNumber || 1,
              documentType: doc.documentType,
              documentNumber: doc.documentNumber,
              issuingAuthority: doc.issuingAuthority,
              issueDate: doc.issueDate,
              expiryDate: doc.expiryDate,
              renewalDate: doc.renewalDate,
              attachmentId: doc.attachmentId,
              backAttachmentId: doc.backAttachmentId,
              additionalAttachmentIds: doc.additionalAttachmentIds || [],
              uploadSource: doc.uploadSource || "OWNER_DIRECT",
              uploadedByUserId: doc.uploadedByUserId || null,
              uploadedByRole: doc.uploadedByRole || null,
              uploadedAt: doc.uploadedAt || null,
              submittedAt: doc.submittedAt || null,
              verificationStatus: doc.verificationStatus,
              reviewAction: doc.reviewAction,
              verifiedBy: doc.verifiedBy || null,
              verificationDate: doc.verificationDate || null,
              rejectionReason: doc.rejectionReason,
              notes: doc.notes,
              replacedBy: params.actorId,
            },
          ],
          { session },
        );
        doc.versionNumber = (doc.versionNumber || 1) + 1;
      }

      if (input.customTypeName !== undefined) doc.customTypeName = input.customTypeName;
      if (input.documentNumber !== undefined) doc.documentNumber = input.documentNumber;
      if (input.issuingAuthority !== undefined) doc.issuingAuthority = input.issuingAuthority;
      if (input.issueDate !== undefined) doc.issueDate = input.issueDate;
      if (input.expiryDate !== undefined) doc.expiryDate = input.expiryDate;
      if (input.attachmentId !== undefined) doc.attachmentId = input.attachmentId;
      if (input.backAttachmentId !== undefined) doc.backAttachmentId = input.backAttachmentId;
      if (input.additionalAttachmentIds !== undefined) {
        doc.additionalAttachmentIds = input.additionalAttachmentIds;
      }
      if (input.notes !== undefined) doc.notes = input.notes;

      doc.verificationCaseId = vCase._id;
      doc.uploadSource = params.uploadSource;
      doc.uploadedByUserId = params.actorId;
      doc.uploadedByRole = params.actorRole;
      doc.uploadedAt = now;
      doc.isDraft = isDraft;
      if (!isDraft) doc.submittedAt = now;
      // CRITICAL: Document upload alone NEVER auto-approves!
      doc.approvedWithoutFile = false;
      doc.verificationStatus = "Pending";
      doc.reviewAction = "Pending";
      doc.verifiedBy = null;
      doc.verificationDate = null;
      doc.rejectionReason = undefined;
      doc.correctionNotes = undefined;
      doc.status = "Pending Verification";
      await doc.save({ session });
    }

    if (params.uploadSource.startsWith("ADMIN_ASSISTED")) {
      await M.VehicleDocumentVerificationCase.updateOne(
        { _id: vCase._id },
        {
          $set: {
            submissionMode: "ADMIN_ASSISTED",
            ...(isDraft ? {} : { submittedAt: now }),
          },
        },
        { session },
      );
      await M.VehicleDocumentAssistanceRequest.updateMany(
        { verificationCaseId: vCase._id, status: { $in: ["Requested", "In Progress", "Documents Received"] } },
        { $set: { status: isDraft ? "Uploaded by Admin" : "Sent for Verification" } },
        { session },
      );
    } else if (!isDraft) {
      await M.VehicleDocumentVerificationCase.updateOne(
        { _id: vCase._id, submissionMode: "NOT_STARTED" },
        { $set: { submissionMode: "OWNER_DIRECT", submittedAt: now } },
        { session },
      );
    }

    await recordDocActivity(
      {
        verificationCaseId: vCase._id,
        vehicleId: vCase.vehicleId,
        documentId: doc._id,
        versionNumber: doc.versionNumber,
        actorId: params.actorId,
        actorRole: params.actorRole,
        actorName: params.actorName,
        action: isDraft
          ? "DOC_DRAFT_SAVED"
          : params.uploadSource.startsWith("ADMIN_ASSISTED")
            ? "ADMIN_UPLOADED_ON_BEHALF"
            : "DOC_UPLOADED",
        uploadSource: params.uploadSource,
        remarks: `${doc.documentType} v${doc.versionNumber} ${isDraft ? "saved as draft" : "uploaded for verification"}`,
        requestId: params.requestId,
      },
      session,
    );

    if (params.uploadSource.startsWith("ADMIN_ASSISTED") && vCase.ownerProfileId) {
      await M.OwnerNotification.create(
        [
          {
            ownerProfileId: vCase.ownerProfileId,
            operatorId: vCase.operatorId || undefined,
            category: "vehicle",
            title: `Admin uploaded ${doc.documentType} (${vCase.vehicleRegistration})`,
            message: `TripCRS team uploaded ${doc.documentType} on your behalf for ${vCase.vehicleRegistration} (${vCase.requestCode}). Verification is pending.`,
          },
        ],
        { session },
      );
    }

    const updatedCase = await recomputeVerificationCase(vCase.vehicleId, session, {
      notifyOnStatusChange: false,
    });
    return { document: { ...doc.toObject(), id: String(doc._id) }, verificationCase: updatedCase };
  });
}

export async function upsertOwnerChecklistDocument(
  ctx: AuthorizedOwnerContext,
  caseIdOrVehicleId: string,
  input: any,
  requestId?: string,
) {
  const vCase = await findOwnerCaseOrFail(ctx, caseIdOrVehicleId);
  if (input.attachmentId) {
    const att = await M.OwnerPrivateAttachment.exists({
      _id: input.attachmentId,
      ownerProfileId: ctx.ownerProfileId,
    });
    if (!att) fail(403, "ATTACHMENT_FORBIDDEN", "Selected attachment does not belong to this owner");
  }
  return applyChecklistDocumentUpload({
    vCase,
    input,
    uploadSource: "OWNER_DIRECT",
    actorId: ctx.userId,
    actorRole: "vehicle_owner",
    actorName: ctx.user?.name || "Owner",
    requestId,
  });
}

export async function submitOwnerDocumentRequest(
  ctx: AuthorizedOwnerContext,
  caseIdOrVehicleId: string,
  input: { documentIds?: string[]; remarks?: string },
  requestId?: string,
) {
  const vCase = await findOwnerCaseOrFail(ctx, caseIdOrVehicleId);
  return runTransaction(async (session) => {
    const now = new Date();
    const docFilter: any = {
      vehicleId: vCase.vehicleId,
      $or: [
        { attachmentId: { $ne: null } },
        { backAttachmentId: { $ne: null } },
        { documentNumber: { $nin: [null, ""] } },
      ],
    };
    if (input.documentIds?.length) {
      docFilter._id = { $in: input.documentIds };
    }
    const matchingDocs = await M.OwnerVehicleDocument.find(docFilter).session(session ?? null);
    if (!matchingDocs.length) {
      fail(
        400,
        "NO_DOCUMENTS_TO_SUBMIT",
        "Upload or attach at least one document before submitting for Admin approval",
      );
    }
    for (const d of matchingDocs as any[]) {
      if (d.verificationStatus !== "Verified" && d.reviewAction !== "Approved") {
        d.isDraft = false;
        d.submittedAt = now;
        d.approvedWithoutFile = false;
        d.verificationStatus = "Pending";
        d.reviewAction = "Pending";
        d.status = "Pending Verification";
        await d.save({ session });
      }
    }

    await M.VehicleDocumentVerificationCase.updateOne(
      { _id: vCase._id },
      {
        $set: {
          submittedAt: now,
          ...(vCase.submissionMode === "NOT_STARTED" ? { submissionMode: "OWNER_DIRECT" } : {}),
        },
      },
      { session },
    );

    await recordDocActivity(
      {
        verificationCaseId: vCase._id,
        vehicleId: vCase.vehicleId,
        actorId: ctx.userId,
        actorRole: "vehicle_owner",
        actorName: ctx.user?.name,
        action: "DOC_SUBMITTED_FOR_VERIFICATION",
        uploadSource: "OWNER_DIRECT",
        remarks:
          input.remarks ||
          `Owner submitted ${matchingDocs.length} document(s) for Admin verification`,
        requestId,
      },
      session,
    );

    return recomputeVerificationCase(vCase.vehicleId, session, {
      notifyOnStatusChange: false,
    });
  });
}

export async function requestAdminAssistanceForCase(
  params: {
    actorId: string;
    actorRole: string;
    actorName?: string;
    ownerProfileId?: string | null;
    operatorId?: string | null;
    caseIdOrVehicleId: string;
    channel: "WhatsApp" | "Email" | "Offline" | "Call";
    notes?: string;
    senderPhone?: string;
    requestId?: string;
    config?: Config;
  },
) {
  if (!mongoose.isValidObjectId(params.caseIdOrVehicleId)) {
    fail(400, "INVALID_CASE_ID", "Invalid verification request id");
  }
  const objId = new mongoose.Types.ObjectId(params.caseIdOrVehicleId);
  const query: any = { $or: [{ _id: objId }, { vehicleId: objId }] };
  if (params.ownerProfileId) query.ownerProfileId = params.ownerProfileId;
  if (params.operatorId) query.operatorId = params.operatorId;

  let vCase: any = await M.VehicleDocumentVerificationCase.findOne(query);
  if (!vCase) {
    // Auto-ensure case if authorized vehicle exists
    const vehFilter: any = { _id: objId };
    if (params.ownerProfileId) vehFilter.ownerProfileId = params.ownerProfileId;
    if (params.operatorId) vehFilter.operatorId = params.operatorId;
    const car = await M.Car.findOne(vehFilter).lean();
    const bus = !car ? await M.Bus.findOne(vehFilter).lean() : null;
    const veh: any = car || bus;
    if (!veh) fail(404, "DOCUMENT_REQUEST_NOT_FOUND", "Vehicle document request not found");
    vCase = await ensureVerificationCaseForVehicle({
      vehicle: veh,
      vehicleKind: car ? "Car" : "Bus",
      operatorId: veh.operatorId,
      ownerProfileId: veh.ownerProfileId,
      actorId: params.actorId,
      actorRole: params.actorRole,
      actorName: params.actorName,
      sendInitialNotification: false,
    });
  }

  const wf = await getDocumentWorkflowSettings(params.config);
  const whatsapp = buildWhatsappAssistancePayload({
    vehicleRegistration: vCase.vehicleRegistration,
    requestCode: vCase.requestCode,
    ownerReferenceCode: vCase.ownerReferenceCode,
    whatsappDigits: wf.whatsappDigits,
    whatsappNumberDisplay: wf.officialWhatsAppNumber,
  });

  return runTransaction(async (session) => {
    const existingActive: any = await M.VehicleDocumentAssistanceRequest.findOne({
      verificationCaseId: vCase._id,
      status: { $in: ["Requested", "In Progress", "Documents Received", "Uploaded by Admin"] },
    }).session(session ?? null);

    let assistanceDoc: any;
    if (existingActive) {
      if (params.notes) existingActive.notes = params.notes;
      if (params.senderPhone) existingActive.senderPhone = params.senderPhone;
      existingActive.whatsappMessagePrefill = whatsapp.prefillMessage;
      await existingActive.save({ session });
      assistanceDoc = existingActive;
    } else {
      [assistanceDoc] = await M.VehicleDocumentAssistanceRequest.create(
        [
          {
            verificationCaseId: vCase._id,
            vehicleId: vCase.vehicleId,
            ownerProfileId: vCase.ownerProfileId,
            operatorId: vCase.operatorId,
            initiatedByUserId: params.actorId,
            initiatedByRole: params.actorRole,
            channel: params.channel || "WhatsApp",
            status: "Requested",
            senderPhone: params.senderPhone,
            whatsappMessagePrefill: whatsapp.prefillMessage,
            notes: params.notes,
          },
        ],
        { session },
      );
    }

    await M.VehicleDocumentVerificationCase.updateOne(
      { _id: vCase._id },
      { $set: { submissionMode: "ADMIN_ASSISTED" } },
      { session },
    );

    await recordDocActivity(
      {
        verificationCaseId: vCase._id,
        vehicleId: vCase.vehicleId,
        actorId: params.actorId,
        actorRole: params.actorRole,
        actorName: params.actorName,
        action: "ASSISTANCE_REQUESTED",
        remarks:
          params.notes ||
          `Admin ${params.channel} document assistance requested (${vCase.requestCode})`,
        metadata: { channel: params.channel },
        requestId: params.requestId,
      },
      session,
    );

    if (vCase.ownerProfileId) {
      await M.OwnerNotification.create(
        [
          {
            ownerProfileId: vCase.ownerProfileId,
            operatorId: vCase.operatorId || undefined,
            category: "vehicle",
            title: `Admin WhatsApp assistance requested (${vCase.vehicleRegistration})`,
            message: `Assistance case ${vCase.requestCode} created. Send vehicle documents to ${wf.officialWhatsAppNumber} with reference ${vCase.requestCode}.`,
          },
        ],
        { session },
      );
    }

    const updatedCase = await recomputeVerificationCase(vCase.vehicleId, session, {
      notifyOnStatusChange: false,
    });

    return {
      assistanceRequest: { ...assistanceDoc.toObject(), id: String(assistanceDoc._id) },
      verificationCase: updatedCase,
      whatsapp,
    };
  });
}

// =========================================================================
// OPERATOR PANEL SERVICE METHODS (STRICTLY SANITIZED)
// =========================================================================

export async function searchOperatorOwnerDirectory(search?: string) {
  const filter: any = { status: "Active" };
  if (search?.trim()) {
    const rx = literalRegex(search.trim());
    filter.$or = [{ name: rx }, { email: rx }, { phone: rx }, { companyName: rx }];
  }
  const profiles = await M.OwnerProfile.find(filter)
    .select("name email phone companyName verificationStatus status")
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  return (profiles as any[]).map((p) => ({
    id: String(p._id),
    name: p.name,
    email: p.email,
    phone: p.phone || "",
    companyName: p.companyName || "",
    verificationStatus: p.verificationStatus,
    referenceCode: `OWN-${String(p._id).slice(-5).toUpperCase()}`,
  }));
}

export async function assignOwnerToExistingOperatorVehicle(
  operatorId: string,
  vehicleId: string,
  input: {
    mode: "existing" | "new";
    ownerProfileId?: string;
    ownerName?: string;
    ownerMobile?: string;
    ownerEmail?: string;
    operatingState?: string;
    permitType?: string;
  },
  actor: Principal,
  requestId?: string,
) {
  return runTransaction(async (session) => {
    const car: any = await M.Car.findOne({ _id: vehicleId, operatorId }).session(session ?? null);
    const bus: any = !car ? await M.Bus.findOne({ _id: vehicleId, operatorId }).session(session ?? null) : null;
    const veh = car || bus;
    if (!veh) fail(404, "VEHICLE_NOT_FOUND", "Vehicle not found for operator");

    const resolved = await resolveOrRegisterOwnerForOperatorVehicle(
      operatorId,
      input,
      session,
    );
    if (!resolved) {
      return fail(400, "OWNER_REQUIRED", "Select or register a vehicle owner");
    }
    const ownerResolved = resolved;

    const existingActive: any = await M.VehicleAssignment.findOne({
      vehicleId: veh._id,
      status: "Active",
    }).session(session ?? null);
    if (
      existingActive &&
      String(existingActive.ownerProfileId) !== String(ownerResolved.profile._id)
    ) {
      fail(
        409,
        "OWNERSHIP_CONFLICT",
        "Vehicle already has a different active owner assignment",
      );
    }

    let assignment = existingActive;
    if (!assignment) {
      [assignment] = await M.VehicleAssignment.create(
        [
          {
            ownerProfileId: ownerResolved.profile._id,
            fleetOwnerId: ownerResolved.fleetOwner._id,
            operatorId,
            vehicleId: veh._id,
            vehicleKind: car ? "Car" : "Bus",
            vehicleRegistration: veh.registrationNumber || veh.registration,
            startDate: new Date(),
            status: "Active",
            assignedBy: actor.userId,
          },
        ],
        { session },
      );
    }

    veh.ownerProfileId = ownerResolved.profile._id;
    veh.ownerId = ownerResolved.fleetOwner._id;
    if (input.operatingState) veh.operatingState = input.operatingState;
    if (input.permitType) veh.permitType = input.permitType;
    veh.schedulingRevision = (veh.schedulingRevision || 0) + 1;
    await veh.save({ session });

    const vCase = await ensureVerificationCaseForVehicle(
      {
        vehicle: veh.toObject(),
        vehicleKind: car ? "Car" : "Bus",
        operatorId,
        ownerProfileId: ownerResolved.profile._id,
        assignmentId: assignment._id,
        actorId: actor.userId,
        actorRole: actor.role,
        requestId,
      },
      session,
    );

    return {
      vehicleId: String(veh._id),
      ownerProfileId: String(ownerResolved.profile._id),
      ownerName: ownerResolved.profile.name,
      assignmentId: String(assignment._id),
      verificationCase: vCase,
    };
  });
}

export async function getOperatorVehicleDocumentStatus(
  operatorId: string,
  vehicleId: string,
  config?: Config,
) {
  if (!mongoose.isValidObjectId(vehicleId)) fail(400, "INVALID_VEHICLE_ID", "Invalid vehicle id");
  const car: any = await M.Car.findOne({ _id: vehicleId, operatorId }).lean();
  const bus: any = !car ? await M.Bus.findOne({ _id: vehicleId, operatorId }).lean() : null;
  const veh = car || bus;
  if (!veh) fail(404, "VEHICLE_NOT_FOUND", "Vehicle not found");

  const [vCase, owner, docs, complianceEval, activities, assistance] = await Promise.all([
    M.VehicleDocumentVerificationCase.findOne({ vehicleId: veh._id }).lean() as Promise<any>,
    veh.ownerProfileId
      ? M.OwnerProfile.findById(veh.ownerProfileId).select("name phone email").lean() as Promise<any>
      : Promise.resolve(null),
    M.OwnerVehicleDocument.find({ vehicleId: veh._id })
      .select("documentType customTypeName requiredForVehicle verificationStatus reviewAction status expiryDate rejectionReason correctionNotes versionNumber uploadSource isDraft approvedWithoutFile verifiedBy verificationDate attachmentId backAttachmentId")
      .lean() as Promise<any[]>,
    evaluateVehicleDocumentCompliance(veh._id),
    M.VehicleDocumentVerificationActivity.find({ vehicleId: veh._id })
      .sort({ createdAt: -1 })
      .limit(40)
      .select("action actorRole actorName remarks uploadSource createdAt")
      .lean(),
    M.VehicleDocumentAssistanceRequest.findOne({ vehicleId: veh._id })
      .sort({ createdAt: -1 })
      .lean() as Promise<any>,
  ]);

  const wf = await getDocumentWorkflowSettings(config);
  const maskedPhone = owner?.phone
    ? `${owner.phone.slice(0, 2)}****${owner.phone.slice(-3)}`
    : null;

  return {
    vehicleId: String(veh._id),
    registration: veh.registrationNumber || veh.registration,
    vehicleName: car ? `${car.make} ${car.model}` : bus.name,
    category: car?.vehicleCategory || bus?.type,
    hasVerificationCase: Boolean(vCase),
    verificationCaseId: vCase ? String(vCase._id) : null,
    requestCode: vCase?.requestCode || null,
    overallStatus: complianceEval.overallStatus,
    documentReadiness: complianceEval.documentReadiness,
    eligibleForScheduling: complianceEval.eligibleForScheduling,
    blockingReasons: complianceEval.blockingReasons,
    counts: vCase?.counts || null,
    submissionMode: vCase?.submissionMode || "NOT_STARTED",
    assistanceStatus: assistance?.status || null,
    owner: owner
      ? {
          id: String(owner._id),
          name: owner.name,
          maskedPhone,
          referenceCode: vCase?.ownerReferenceCode || `OWN-${String(owner._id).slice(-5).toUpperCase()}`,
        }
      : null,
    // Strictly sanitized checklist (no personal identity scans/numbers or bank details)
    checklistSummary: docs.map((d) => ({
      id: String(d._id),
      documentType: d.documentType,
      customTypeName: d.customTypeName || null,
      mandatory: d.requiredForVehicle !== false,
      status: d.status,
      verificationStatus: d.verificationStatus,
      expiryDate: d.expiryDate || null,
      versionNumber: d.versionNumber || 1,
      uploadSource: d.uploadSource || "OWNER_DIRECT",
      rejectionReason: d.rejectionReason || d.correctionNotes || null,
    })),
    whatsapp: vCase
      ? buildWhatsappAssistancePayload({
          vehicleRegistration: vCase.vehicleRegistration,
          requestCode: vCase.requestCode,
          ownerReferenceCode: vCase.ownerReferenceCode,
          whatsappDigits: wf.whatsappDigits,
          whatsappNumberDisplay: wf.officialWhatsAppNumber,
        })
      : null,
    approvalHistory: activities,
  };
}

export async function operatorNotifyOwnerToUploadDocuments(
  operatorId: string,
  actor: Principal,
  vehicleId: string,
  notes?: string,
  requestId?: string,
) {
  const car: any = await M.Car.findOne({ _id: vehicleId, operatorId }).lean();
  const bus: any = !car ? await M.Bus.findOne({ _id: vehicleId, operatorId }).lean() : null;
  const veh = car || bus;
  if (!veh) fail(404, "VEHICLE_NOT_FOUND", "Vehicle not found");
  if (!veh.ownerProfileId) {
    fail(409, "OWNER_NOT_ASSIGNED", "Assign a vehicle owner before requesting owner documents");
  }

  const vCase = await ensureVerificationCaseForVehicle({
    vehicle: veh,
    vehicleKind: car ? "Car" : "Bus",
    operatorId,
    ownerProfileId: veh.ownerProfileId,
    actorId: actor.userId,
    actorRole: actor.role,
    requestId,
    sendInitialNotification: false,
  });

  await M.OwnerNotification.create({
    ownerProfileId: veh.ownerProfileId,
    operatorId,
    category: "vehicle",
    title: `Operator requested document upload (${vCase.vehicleRegistration})`,
    message:
      notes?.trim() ||
      `Your operator requested you to upload/complete mandatory compliance documents for ${vCase.vehicleRegistration} (${vCase.requestCode}) so trips can be scheduled.`,
  });

  await recordDocActivity({
    verificationCaseId: vCase._id,
    vehicleId: veh._id,
    actorId: actor.userId,
    actorRole: actor.role,
    action: "OPERATOR_REQUESTED_OWNER_UPLOAD",
    remarks: notes?.trim() || "Operator sent document upload reminder to owner",
    requestId,
  });

  return { ok: true, requestCode: vCase.requestCode, verificationCaseId: String(vCase._id) };
}

// =========================================================================
// ADMIN CENTRALIZED VERIFICATION & ASSISTANCE METHODS
// =========================================================================

export async function getAdminDocumentQueueDashboard(
  adminUserId: string,
  query: {
    tab?: string;
    search?: string;
    operatorId?: string;
    ownerProfileId?: string;
    vehicleCategory?: string;
    submissionMode?: string;
    overallStatus?: string;
    page?: number;
    limit?: number;
  },
  config?: Config,
) {
  const filter: Record<string, unknown> = {};
  if (query.operatorId) filter.operatorId = new mongoose.Types.ObjectId(query.operatorId);
  if (query.ownerProfileId) filter.ownerProfileId = new mongoose.Types.ObjectId(query.ownerProfileId);
  if (query.vehicleCategory) filter.vehicleCategory = query.vehicleCategory;
  if (query.submissionMode) filter.submissionMode = query.submissionMode;
  if (query.overallStatus) filter.overallStatus = query.overallStatus;

  const tab = query.tab || "all";
  if (tab === "documents_pending") filter.overallStatus = "Documents Pending";
  else if (tab === "assistance_requested") filter.overallStatus = "Assistance Requested";
  else if (tab === "assigned_to_me") filter.assignedAdminUserId = new mongoose.Types.ObjectId(adminUserId);
  else if (tab === "documents_received") filter.overallStatus = "Documents Received";
  else if (tab === "pending_verification") filter.overallStatus = "Pending Verification";
  else if (tab === "correction_required") filter.overallStatus = "Correction Required";
  else if (tab === "approved") filter.overallStatus = { $in: ["Documents Approved", "Documents Expiring Soon"] };
  else if (tab === "rejected") filter.overallStatus = "Documents Rejected";
  else if (tab === "expiring_soon") filter["counts.expiringSoon"] = { $gt: 0 };
  else if (tab === "expired") filter.overallStatus = "Documents Expired";

  if (query.search?.trim()) {
    const s = query.search.trim();
    const rx = literalRegex(s);
    const [matchingOwners, matchingOperators] = await Promise.all([
      M.OwnerProfile.find({ $or: [{ name: rx }, { email: rx }, { phone: rx }] })
        .select("_id")
        .lean(),
      M.Operator.find({ $or: [{ company: rx }, { email: rx }] })
        .select("_id")
        .lean(),
    ]);
    const orList: any[] = [
      { vehicleRegistration: rx },
      { requestCode: rx },
      { ownerReferenceCode: rx },
    ];
    if (matchingOwners.length) {
      orList.push({ ownerProfileId: { $in: matchingOwners.map((o: any) => o._id) } });
    }
    if (matchingOperators.length) {
      orList.push({ operatorId: { $in: matchingOperators.map((o: any) => o._id) } });
    }
    filter.$or = orList;
  }

  const page = query.page || 1;
  const limit = query.limit || 25;

  const [rows, total, allForKpis, wfSettings] = await Promise.all([
    M.VehicleDocumentVerificationCase.find(filter)
      .sort({ lastActivityAt: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    M.VehicleDocumentVerificationCase.countDocuments(filter),
    M.VehicleDocumentVerificationCase.find({})
      .select("overallStatus submissionMode counts assignedAdminUserId")
      .lean(),
    getDocumentWorkflowSettings(config),
  ]);

  const ownerIds = [...new Set((rows as any[]).map((r) => r.ownerProfileId).filter(Boolean))];
  const operatorIds = [...new Set((rows as any[]).map((r) => r.operatorId).filter(Boolean))];
  const caseIds = (rows as any[]).map((r) => r._id);

  const [owners, operators, latestAssistances] = await Promise.all([
    ownerIds.length
      ? M.OwnerProfile.find({ _id: { $in: ownerIds } }).select("name phone email").lean()
      : Promise.resolve([]),
    operatorIds.length
      ? M.Operator.find({ _id: { $in: operatorIds } }).select("company email").lean()
      : Promise.resolve([]),
    caseIds.length
      ? M.VehicleDocumentAssistanceRequest.find({ verificationCaseId: { $in: caseIds } })
          .sort({ createdAt: -1 })
          .lean()
      : Promise.resolve([]),
  ]);

  const ownerMap = new Map((owners as any[]).map((o) => [String(o._id), o]));
  const opMap = new Map((operators as any[]).map((o) => [String(o._id), o]));
  const assistMap = new Map<string, any>();
  for (const a of latestAssistances as any[]) {
    const k = String(a.verificationCaseId);
    if (!assistMap.has(k)) assistMap.set(k, a);
  }

  const kpiList = allForKpis as any[];
  const kpis = {
    totalVehicleRequests: kpiList.length,
    documentsPending: kpiList.filter((c) => c.overallStatus === "Documents Pending").length,
    assistanceRequested: kpiList.filter((c) => c.overallStatus === "Assistance Requested").length,
    whatsappDocsReceived: kpiList.filter((c) => c.overallStatus === "Documents Received").length,
    pendingVerification: kpiList.filter((c) => c.overallStatus === "Pending Verification").length,
    correctionRequired: kpiList.filter((c) => c.overallStatus === "Correction Required").length,
    approvedVehicles: kpiList.filter((c) =>
      ["Documents Approved", "Documents Expiring Soon"].includes(c.overallStatus),
    ).length,
    rejectedVehicles: kpiList.filter((c) => c.overallStatus === "Documents Rejected").length,
    expiringOrExpiredVehicles: kpiList.filter(
      (c) => c.overallStatus === "Documents Expired" || (c.counts?.expiringSoon || 0) > 0,
    ).length,
    assignedToMe: kpiList.filter(
      (c) => c.assignedAdminUserId && String(c.assignedAdminUserId) === adminUserId,
    ).length,
  };

  const items = (rows as any[]).map((c) => {
    const o = c.ownerProfileId ? ownerMap.get(String(c.ownerProfileId)) : null;
    const op = c.operatorId ? opMap.get(String(c.operatorId)) : null;
    const assist = assistMap.get(String(c._id));
    return {
      ...c,
      id: String(c._id),
      vehicleId: String(c.vehicleId),
      ownerProfileId: c.ownerProfileId ? String(c.ownerProfileId) : null,
      operatorId: c.operatorId ? String(c.operatorId) : null,
      assignedAdminUserId: c.assignedAdminUserId ? String(c.assignedAdminUserId) : null,
      ownerName: o?.name || "Unassigned Owner",
      ownerPhone: o?.phone || "",
      ownerEmail: o?.email || "",
      operatorName: op?.company || "Unassigned Operator",
      assistanceStatus: assist?.status || null,
      assistanceChannel: assist?.channel || null,
    };
  });

  return {
    items,
    kpis,
    pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
    workflowSettings: wfSettings,
  };
}

export async function getAdminDocumentRequestDetail(caseId: string, config?: Config) {
  if (!mongoose.isValidObjectId(caseId)) fail(400, "INVALID_CASE_ID", "Invalid case id");
  const vCase: any = await M.VehicleDocumentVerificationCase.findById(caseId).lean();
  if (!vCase) fail(404, "DOCUMENT_REQUEST_NOT_FOUND", "Verification case not found");
  return hydrateCaseDetail(vCase, config);
}

export async function assignAdminDocumentCase(
  admin: Principal,
  caseId: string,
  input: { assignedAdminUserId: string | null; notes?: string },
  requestId?: string,
) {
  const vCase: any = await M.VehicleDocumentVerificationCase.findById(caseId);
  if (!vCase) fail(404, "DOCUMENT_REQUEST_NOT_FOUND", "Verification case not found");

  let assigneeName = "";
  if (input.assignedAdminUserId) {
    const user: any = await M.User.findOne({
      _id: input.assignedAdminUserId,
      role: "super_admin",
      active: true,
    })
      .select("name")
      .lean();
    if (!user) fail(404, "ADMIN_USER_NOT_FOUND", "Admin team member not found");
    assigneeName = user.name;
  }

  vCase.assignedAdminUserId = input.assignedAdminUserId || null;
  vCase.assignedAdminName = assigneeName;
  vCase.assignedAt = input.assignedAdminUserId ? new Date() : null;
  vCase.lastActivityAt = new Date();
  await vCase.save();

  await M.VehicleDocumentAssistanceRequest.updateMany(
    { verificationCaseId: vCase._id, status: { $in: ["Requested", "In Progress"] } },
    { $set: { assignedAdminUserId: input.assignedAdminUserId || null } },
  );

  await recordDocActivity({
    verificationCaseId: vCase._id,
    vehicleId: vCase.vehicleId,
    actorId: admin.userId,
    actorRole: admin.role,
    action: "ADMIN_CASE_ASSIGNED",
    remarks: input.assignedAdminUserId
      ? `Case assigned to ${assigneeName}${input.notes ? `: ${input.notes}` : ""}`
      : "Case unassigned",
    requestId,
  });

  return vCase.toObject();
}

export async function updateAdminAssistanceStatus(
  admin: Principal,
  caseId: string,
  input: {
    status: (typeof M.assistanceStatuses)[number];
    receivedReferenceNumber?: string;
    senderPhone?: string;
    notes?: string;
  },
  requestId?: string,
) {
  const vCase: any = await M.VehicleDocumentVerificationCase.findById(caseId);
  if (!vCase) fail(404, "DOCUMENT_REQUEST_NOT_FOUND", "Verification case not found");

  return runTransaction(async (session) => {
    let assist: any = await M.VehicleDocumentAssistanceRequest.findOne({
      verificationCaseId: vCase._id,
    })
      .sort({ createdAt: -1 })
      .session(session ?? null);

    if (!assist) {
      [assist] = await M.VehicleDocumentAssistanceRequest.create(
        [
          {
            verificationCaseId: vCase._id,
            vehicleId: vCase.vehicleId,
            ownerProfileId: vCase.ownerProfileId,
            operatorId: vCase.operatorId,
            initiatedByUserId: admin.userId,
            initiatedByRole: "super_admin",
            channel: "WhatsApp",
            status: input.status,
          },
        ],
        { session },
      );
    }

    assist.status = input.status;
    if (input.status === "Documents Received" && !assist.receivedAt) {
      assist.receivedAt = new Date();
    }
    if (input.receivedReferenceNumber !== undefined) {
      assist.receivedReferenceNumber = input.receivedReferenceNumber;
    }
    if (input.senderPhone !== undefined) assist.senderPhone = input.senderPhone;
    if (input.notes !== undefined) assist.notes = input.notes;
    if (input.status === "Completed") assist.completedAt = new Date();
    await assist.save({ session });

    await M.VehicleDocumentVerificationCase.updateOne(
      { _id: vCase._id },
      { $set: { submissionMode: "ADMIN_ASSISTED" } },
      { session },
    );

    await recordDocActivity(
      {
        verificationCaseId: vCase._id,
        vehicleId: vCase.vehicleId,
        actorId: admin.userId,
        actorRole: admin.role,
        action:
          input.status === "Documents Received"
            ? "WHATSAPP_DOCS_RECEIVED"
            : "ASSISTANCE_STATUS_UPDATED",
        remarks: `Assistance marked as ${input.status}${input.notes ? `: ${input.notes}` : ""}`,
        metadata: {
          receivedReferenceNumber: input.receivedReferenceNumber,
          senderPhone: input.senderPhone,
        },
        requestId,
      },
      session,
    );

    const updatedCase = await recomputeVerificationCase(vCase.vehicleId, session, {
      notifyOnStatusChange: false,
    });
    return { assistanceRequest: assist.toObject(), verificationCase: updatedCase };
  });
}

export async function adminUploadDocumentOnBehalf(
  admin: Principal,
  caseId: string,
  input: any,
  requestId?: string,
) {
  const vCase: any = await M.VehicleDocumentVerificationCase.findById(caseId).lean();
  if (!vCase) fail(404, "DOCUMENT_REQUEST_NOT_FOUND", "Verification case not found");

  const actor: any = await M.User.findById(admin.userId).select("name").lean();
  const source = input.uploadSource || "ADMIN_ASSISTED_WHATSAPP";

  return applyChecklistDocumentUpload({
    vCase,
    input,
    uploadSource: source,
    actorId: admin.userId,
    actorRole: admin.role,
    actorName: actor?.name || "Admin Executive",
    requestId,
  });
}

export async function adminVerifyDocumentDecision(
  admin: Principal,
  documentId: string,
  input: {
    decision: "Approved" | "Rejected" | "Correction Required" | "Not Applicable";
    reason?: string;
    remarks?: string;
  },
  requestId?: string,
) {
  const wf = await getDocumentWorkflowSettings();
  return runTransaction(async (session) => {
    const doc: any = await M.OwnerVehicleDocument.findById(documentId).session(session ?? null);
    if (!doc) fail(404, "DOCUMENT_NOT_FOUND", "Vehicle document not found");

    // Maker-Checker Rule: verifier cannot be the same user who uploaded this document version!
    if (
      wf.enforceMakerChecker &&
      input.decision === "Approved" &&
      doc.uploadedByUserId &&
      String(doc.uploadedByUserId) === String(admin.userId)
    ) {
      fail(
        403,
        "MAKER_CHECKER_VIOLATION",
        "Separation of duties requires a different Verification Officer to approve a document uploaded by you",
      );
    }

    const actor: any = await M.User.findById(admin.userId).select("name").session(session ?? null).lean();
    const now = new Date();
    const reasonText = (input.reason || input.remarks || "").trim();

    const approvedWithoutFile = input.decision === "Approved" && !doc.attachmentId && !doc.backAttachmentId;
    if (approvedWithoutFile && reasonText.length < 3) {
      fail(400, "APPROVAL_REASON_REQUIRED", "Enter a reason to approve without an uploaded file");
    }

    doc.approvedWithoutFile = approvedWithoutFile;
    if (input.decision === "Approved") {
      doc.verificationStatus = "Verified";
      doc.reviewAction = "Approved";
      doc.rejectionReason = undefined;
      doc.correctionNotes = undefined;
      doc.status = doc.expiryDate && doc.expiryDate < istToday()
        ? "Expired"
        : doc.expiryDate && doc.expiryDate <= addDaysIst(istToday(), wf.expiringWarningDays)
          ? "Expiring Soon"
          : "Valid";
    } else if (input.decision === "Rejected") {
      doc.verificationStatus = "Rejected";
      doc.reviewAction = "Rejected";
      doc.rejectionReason = reasonText || "Rejected by Admin Verification Officer";
      doc.status = "Rejected";
    } else if (input.decision === "Correction Required") {
      doc.verificationStatus = "Correction Required";
      doc.reviewAction = "Correction Required";
      doc.correctionNotes = reasonText || "Clarification or clearer scan required";
      doc.rejectionReason = doc.correctionNotes;
      doc.status = "Correction Required";
    } else if (input.decision === "Not Applicable") {
      doc.requiredForVehicle = false;
      doc.verificationStatus = "Not Applicable";
      doc.reviewAction = "Not Applicable";
      doc.status = "Not Applicable";
    }

    doc.isDraft = false;
    doc.verifiedBy = admin.userId;
    doc.verificationDate = now;
    await doc.save({ session });

    // Record verification action in case timeline
    const vCase: any = await M.VehicleDocumentVerificationCase.findOne({
      vehicleId: doc.vehicleId,
    }).session(session ?? null);

    if (vCase) {
      await recordDocActivity(
        {
          verificationCaseId: vCase._id,
          vehicleId: doc.vehicleId,
          documentId: doc._id,
          versionNumber: doc.versionNumber,
          actorId: admin.userId,
          actorRole: admin.role,
          actorName: actor?.name || "Verification Officer",
          action:
            input.decision === "Approved"
              ? "DOC_APPROVED"
              : input.decision === "Rejected"
                ? "DOC_REJECTED"
                : input.decision === "Correction Required"
                  ? "DOC_CORRECTION_REQUESTED"
                  : "DOC_MARKED_NA",
          remarks: `${doc.documentType} v${doc.versionNumber || 1}: ${input.decision}${reasonText ? ` — ${reasonText}` : ""}`,
          metadata: {
            uploadedByUserId: doc.uploadedByUserId ? String(doc.uploadedByUserId) : null,
            verifiedByUserId: admin.userId,
            uploadSource: doc.uploadSource,
            approvedWithoutFile,
          },
          requestId,
        },
        session,
      );
    }

    const updatedCase = await recomputeVerificationCase(doc.vehicleId, session, {
      notifyOnStatusChange: true,
    });

    if (updatedCase?.complianceApproved && vCase) {
      await M.VehicleDocumentAssistanceRequest.updateMany(
        { verificationCaseId: vCase._id, status: { $ne: "Completed" } },
        { $set: { status: "Completed", completedAt: now } },
        { session },
      );
    }

    await M.Audit.create(
      [
        {
          actorId: admin.userId,
          action: `admin.vehicle_doc.${input.decision.toLowerCase().replace(/\s+/g, "_")}`,
          resource: "OwnerVehicleDocument",
          resourceId: String(doc._id),
          requestId,
          metadata: {
            vehicleId: String(doc.vehicleId),
            documentType: doc.documentType,
            decision: input.decision,
            approvedWithoutFile,
            reason: reasonText,
          },
        },
      ],
      { session },
    );

    return {
      document: { ...doc.toObject(), id: String(doc._id) },
      verificationCase: updatedCase,
    };
  });
}

// =========================================================================
// ADMIN SECURE ATTACHMENT VAULT ACCESS (PDF, JPG, JPEG, PNG)
// =========================================================================

export async function saveAdminVehicleDocumentAttachment(
  config: Config,
  admin: Principal,
  file: { buffer: Buffer; originalname?: string; size?: number } | undefined,
  opts: { caseId: string; requestId?: string },
) {
  const vCase: any = await M.VehicleDocumentVerificationCase.findById(opts.caseId).lean();
  if (!vCase) fail(404, "DOCUMENT_REQUEST_NOT_FOUND", "Verification case not found");
  if (!file || !file.buffer?.length) {
    return fail(400, "FILE_REQUIRED", "Select a PDF, JPG, JPEG, or PNG file");
  }
  if (file.buffer.length > 8 * 1024 * 1024) {
    return fail(400, "FILE_TOO_LARGE", "Attachment must not exceed 8 MB");
  }

  const detected = await fileTypeFromBuffer(file.buffer);
  const ext = detected ? ALLOWED_MIME.get(detected.mime) : undefined;
  if (!detected || !ext) {
    return fail(
      400,
      "INVALID_FILE_TYPE",
      "Only valid PDF, JPG, JPEG, and PNG files are allowed",
    );
  }

  const folderKey = vCase.ownerProfileId ? String(vCase.ownerProfileId) : `case-${vCase._id}`;
  const storageKey = `${randomUUID()}.${ext}`;
  const dir = join(config.UPLOAD_DIR, "owner-panel", folderKey);
  await mkdir(dir, { recursive: true });
  const diskPath = join(dir, storageKey);
  await writeFile(diskPath, file.buffer, { flag: "wx" });

  try {
    const scanReview = await scanDocumentExpiry(config, file.buffer, detected.mime);
    const doc: any = await M.OwnerPrivateAttachment.create({
      ownerProfileId: vCase.ownerProfileId || vCase._id,
      vehicleId: vCase.vehicleId,
      module: "documents",
      storageKey,
      originalName: (file.originalname || storageKey).slice(0, 160),
      mimeType: detected.mime,
      sizeBytes: file.buffer.length,
      uploadedBy: admin.userId,
      scanReview,
    });
    return {
      id: String(doc._id),
      originalName: doc.originalName,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      expiryScan: scanReview,
    };
  } catch (err) {
    await unlink(diskPath).catch(() => {});
    throw err;
  }
}

export async function readAdminVehicleDocumentAttachment(
  config: Config,
  admin: Principal,
  attachmentId: string,
  requestId?: string,
) {
  const att: any = await M.OwnerPrivateAttachment.findById(attachmentId).lean();
  if (!att) fail(404, "ATTACHMENT_NOT_FOUND", "Attachment not found");
  const diskPath = join(
    config.UPLOAD_DIR,
    "owner-panel",
    String(att.ownerProfileId),
    att.storageKey,
  );
  const buffer = await readFile(diskPath).catch(() =>
    fail(404, "FILE_MISSING", "Stored attachment file is missing"),
  );
  await M.Audit.create({
    actorId: admin.userId,
    action: "admin.vehicle_doc.attachment.view",
    resource: "OwnerPrivateAttachment",
    resourceId: String(att._id),
    requestId,
  });
  return {
    buffer,
    mimeType: att.mimeType,
    filename: att.originalName || att.storageKey,
  };
}

// =========================================================================
// LEGACY VEHICLE DOCUMENT BACKFILL (DRY-RUN & APPLY)
// =========================================================================

export async function backfillLegacyVehicleDocumentCases(options: { apply: boolean }) {
  const [cars, buses, existingCases] = await Promise.all([
    M.Car.find({}).lean(),
    M.Bus.find({}).lean(),
    M.VehicleDocumentVerificationCase.find({}).select("vehicleId").lean(),
  ]);
  const casedIds = new Set((existingCases as any[]).map((c) => String(c.vehicleId)));
  const targets = [
    ...(cars as any[]).map((v) => ({ vehicle: v, kind: "Car" as const })),
    ...(buses as any[]).map((v) => ({ vehicle: v, kind: "Bus" as const })),
  ].filter((t) => !casedIds.has(String(t.vehicle._id)));

  const summary = {
    mode: options.apply ? "apply" : "dry-run",
    scannedVehicles: cars.length + buses.length,
    missingCaseCount: targets.length,
    createdCases: 0,
    cases: [] as { vehicleId: string; registration: string; kind: string; ownerProfileId: string | null }[],
  };

  for (const t of targets) {
    const reg = normalizeReg(t.vehicle.registrationNumber || t.vehicle.registration || "");
    summary.cases.push({
      vehicleId: String(t.vehicle._id),
      registration: reg,
      kind: t.kind,
      ownerProfileId: t.vehicle.ownerProfileId ? String(t.vehicle.ownerProfileId) : null,
    });
    if (options.apply) {
      await ensureVerificationCaseForVehicle({
        vehicle: t.vehicle,
        vehicleKind: t.kind,
        operatorId: t.vehicle.operatorId,
        ownerProfileId: t.vehicle.ownerProfileId,
        actorRole: "system",
        actorName: "Legacy Backfill Migration",
        sendInitialNotification: false,
      });
      summary.createdCases += 1;
    }
  }

  return summary;
}
