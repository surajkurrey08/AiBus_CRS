import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail, runTransaction } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { requireAuthorizedVehicle } from "./owner-attachment.service.js";
import { addDaysIst, istToday, loadOwnerLookups } from "./owner-shared.service.js";
import { recomputeVerificationCase } from "./vehicle-doc-compliance.service.js";

export function computeDocumentStatus(doc: {
  requiredForVehicle?: boolean;
  status?: string;
  documentNumber?: string;
  attachmentId?: unknown;
  verificationStatus?: string;
  expiryDate?: string | null;
}) {
  if (doc.status === "Not Applicable" || doc.requiredForVehicle === false) {
    return "Not Applicable";
  }
  if (!doc.documentNumber && !doc.attachmentId) {
    return "Missing";
  }
  if (doc.verificationStatus === "Rejected") return "Rejected";
  const today = istToday();
  if (doc.expiryDate) {
    if (doc.expiryDate < today) return "Expired";
    if (doc.expiryDate <= addDaysIst(today, 30)) return "Expiring Soon";
  }
  if (doc.verificationStatus === "Pending") return "Pending Verification";
  return "Valid";
}

export async function listVehicleDocuments(
  ctx: AuthorizedOwnerContext,
  vehicleId?: string,
) {
  requireOwnerPermission(ctx, "documents:view");
  if (!ctx.ownerProfileId) {
    return { summary: { valid: 0, expiringSoon: 0, expired: 0, missing: 0, pending: 0 }, items: [] };
  }
  const filter: Record<string, unknown> = { ownerProfileId: ctx.ownerProfileId };
  if (vehicleId) {
    requireAuthorizedVehicle(ctx, vehicleId);
    filter.vehicleId = new mongoose.Types.ObjectId(vehicleId);
  }
  const [lookups, docs, versions] = await Promise.all([
    loadOwnerLookups(ctx),
    M.OwnerVehicleDocument.find(filter).sort({ expiryDate: 1, createdAt: -1 }).lean(),
    M.OwnerVehicleDocumentVersion.find(filter).sort({ versionNumber: -1 }).lean(),
  ]);

  const versionsByDoc = new Map<string, any[]>();
  for (const v of versions as any[]) {
    const k = String(v.documentId);
    const list = versionsByDoc.get(k) || [];
    list.push({ ...v, id: String(v._id) });
    versionsByDoc.set(k, list);
  }

  const summary = { valid: 0, expiringSoon: 0, expired: 0, missing: 0, pending: 0 };
  const items = (docs as any[]).map((d) => {
    const computedStatus = computeDocumentStatus(d);
    if (computedStatus === "Valid") summary.valid += 1;
    else if (computedStatus === "Expiring Soon") summary.expiringSoon += 1;
    else if (computedStatus === "Expired") summary.expired += 1;
    else if (computedStatus === "Missing") summary.missing += 1;
    else if (computedStatus === "Pending Verification") summary.pending += 1;

    const car = lookups.carMap.get(String(d.vehicleId));
    const bus = lookups.busMap.get(String(d.vehicleId));
    const reg = car?.registrationNumber || bus?.registration || "Vehicle";

    return {
      ...d,
      id: String(d._id),
      vehicleId: String(d.vehicleId),
      vehicleRegistration: reg,
      computedStatus,
      versions: versionsByDoc.get(String(d._id)) || [],
    };
  });

  return { summary, items };
}

export async function createVehicleDocument(
  ctx: AuthorizedOwnerContext,
  vehicleId: string,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "documents:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, vehicleId);

  const computedStatus = input.notApplicable
    ? "Not Applicable"
    : computeDocumentStatus({
        requiredForVehicle: input.requiredForVehicle,
        documentNumber: input.documentNumber,
        attachmentId: input.attachmentId,
        verificationStatus: "Pending",
        expiryDate: input.expiryDate,
      });

  const existingMissing: any = await M.OwnerVehicleDocument.findOne({
    ownerProfileId: ctx.ownerProfileId,
    vehicleId,
    documentType: input.documentType,
    status: "Missing",
  });

  let doc: any;
  if (existingMissing) {
    existingMissing.customTypeName = input.customTypeName;
    existingMissing.requiredForVehicle = input.notApplicable ? false : input.requiredForVehicle;
    existingMissing.applicableState = input.applicableState;
    existingMissing.permitScope = input.permitScope;
    existingMissing.documentNumber = input.documentNumber;
    existingMissing.issuingAuthority = input.issuingAuthority;
    existingMissing.issueDate = input.issueDate ?? null;
    existingMissing.expiryDate = input.expiryDate ?? null;
    existingMissing.renewalDate = input.renewalDate ?? null;
    existingMissing.attachmentId = input.attachmentId ?? null;
    existingMissing.verificationStatus = "Pending";
    existingMissing.reviewAction = "Pending";
    existingMissing.status = computedStatus;
    existingMissing.uploadSource = "OWNER_DIRECT";
    existingMissing.uploadedByUserId = ctx.userId;
    existingMissing.uploadedByRole = "vehicle_owner";
    existingMissing.uploadedAt = new Date();
    existingMissing.notes = input.notes;
    await existingMissing.save();
    doc = existingMissing;
  } else {
    doc = await M.OwnerVehicleDocument.create({
      ownerProfileId: ctx.ownerProfileId,
      vehicleId,
      documentType: input.documentType,
      customTypeName: input.customTypeName,
      requiredForVehicle: input.notApplicable ? false : input.requiredForVehicle,
      applicableState: input.applicableState,
      permitScope: input.permitScope,
      documentNumber: input.documentNumber,
      issuingAuthority: input.issuingAuthority,
      issueDate: input.issueDate ?? null,
      expiryDate: input.expiryDate ?? null,
      renewalDate: input.renewalDate ?? null,
      attachmentId: input.attachmentId ?? null,
      verificationStatus: "Pending",
      status: computedStatus,
      versionNumber: 1,
      uploadSource: "OWNER_DIRECT",
      uploadedByUserId: ctx.userId,
      uploadedByRole: "vehicle_owner",
      uploadedAt: new Date(),
      notes: input.notes,
    });
  }

  await recomputeVerificationCase(vehicleId, undefined, { notifyOnStatusChange: false });

  await M.Audit.create({
    actorId: ctx.userId,
    action: "owner.document.create",
    resource: "OwnerVehicleDocument",
    resourceId: String(doc._id),
    requestId,
    metadata: {
      ownerProfileId: String(ctx.ownerProfileId),
      vehicleId,
      documentType: input.documentType,
    },
  });

  return { id: String(doc._id), ...doc.toObject(), computedStatus };
}

export async function renewVehicleDocument(
  ctx: AuthorizedOwnerContext,
  documentId: string,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "documents:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  const doc: any = await M.OwnerVehicleDocument.findOne({
    _id: documentId,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (!doc) fail(404, "DOCUMENT_NOT_FOUND", "Vehicle document not found");

  await runTransaction(async (session) => {
    await M.OwnerVehicleDocumentVersion.create(
      [
        {
          ownerProfileId: doc.ownerProfileId,
          documentId: doc._id,
          vehicleId: doc.vehicleId,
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
          notes: doc.notes,
          replacedBy: ctx.userId,
        },
      ],
      { session },
    );

    const nextNumber = input.documentNumber ?? doc.documentNumber;
    const nextExpiry = input.expiryDate !== undefined ? input.expiryDate : doc.expiryDate;
    const nextAttachment = input.attachmentId !== undefined ? input.attachmentId : doc.attachmentId;

    doc.documentNumber = nextNumber;
    if (input.issuingAuthority !== undefined) doc.issuingAuthority = input.issuingAuthority;
    if (input.issueDate !== undefined) doc.issueDate = input.issueDate;
    doc.expiryDate = nextExpiry;
    doc.renewalDate = input.renewalDate || istToday();
    doc.attachmentId = nextAttachment;
    if (input.notes !== undefined) doc.notes = input.notes;
    doc.uploadSource = "OWNER_DIRECT";
    doc.uploadedByUserId = ctx.userId;
    doc.uploadedByRole = "vehicle_owner";
    doc.uploadedAt = new Date();
    doc.submittedAt = new Date();
    doc.isDraft = false;
    doc.verificationStatus = "Pending";
    doc.reviewAction = "Pending";
    doc.versionNumber = (doc.versionNumber || 1) + 1;
    doc.status = computeDocumentStatus({
      requiredForVehicle: doc.requiredForVehicle,
      documentNumber: nextNumber,
      attachmentId: nextAttachment,
      verificationStatus: "Pending",
      expiryDate: nextExpiry,
    });
    await doc.save({ session });
    await recomputeVerificationCase(doc.vehicleId, session, { notifyOnStatusChange: false });

    await M.Audit.create(
      [
        {
          actorId: ctx.userId,
          action: "owner.document.renew",
          resource: "OwnerVehicleDocument",
          resourceId: String(doc._id),
          requestId,
          metadata: {
            ownerProfileId: String(ctx.ownerProfileId),
            versionNumber: doc.versionNumber,
          },
        },
      ],
      { session },
    );
  });

  return { id: String(doc._id), ...doc.toObject() };
}

export async function listInsurancePolicies(
  ctx: AuthorizedOwnerContext,
  vehicleId?: string,
) {
  requireOwnerPermission(ctx, "documents:view");
  if (!ctx.ownerProfileId) return { items: [] };
  const filter: Record<string, unknown> = { ownerProfileId: ctx.ownerProfileId };
  if (vehicleId) {
    requireAuthorizedVehicle(ctx, vehicleId);
    filter.vehicleId = new mongoose.Types.ObjectId(vehicleId);
  }
  const [lookups, policies] = await Promise.all([
    loadOwnerLookups(ctx),
    M.VehicleInsurancePolicy.find(filter).sort({ expiryDate: -1 }).lean(),
  ]);
  const today = istToday();
  const soon = addDaysIst(today, 30);

  return {
    items: (policies as any[]).map((p) => {
      const car = lookups.carMap.get(String(p.vehicleId));
      const bus = lookups.busMap.get(String(p.vehicleId));
      const computedStatus =
        p.status === "Superseded"
          ? "Superseded"
          : p.expiryDate < today
            ? "Expired"
            : p.expiryDate <= soon
              ? "Expiring Soon"
              : "Active";
      return {
        ...p,
        id: String(p._id),
        vehicleId: String(p.vehicleId),
        vehicleRegistration: car?.registrationNumber || bus?.registration || "Vehicle",
        computedStatus,
      };
    }),
  };
}

export async function createInsurancePolicy(
  ctx: AuthorizedOwnerContext,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "documents:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);

  const today = istToday();
  const soon = addDaysIst(today, 30);
  const status =
    input.expiryDate < today
      ? "Expired"
      : input.expiryDate <= soon
        ? "Expiring Soon"
        : "Active";

  const created: any = await M.VehicleInsurancePolicy.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
    status,
  });

  if (input.previousPolicyId) {
    await M.VehicleInsurancePolicy.updateOne(
      { _id: input.previousPolicyId, ownerProfileId: ctx.ownerProfileId },
      { $set: { status: "Superseded" } },
    );
  }

  const totalPaise =
    Math.round(Number(input.premiumPaise || 0)) + Math.round(Number(input.taxAmountPaise || 0));
  if (totalPaise > 0) {
    await M.VehicleExpense.updateOne(
      {
        ownerProfileId: ctx.ownerProfileId,
        sourceModule: "Insurance",
        sourceRecordId: String(created._id),
      },
      {
        $set: {
          vehicleId: created.vehicleId,
          category: "Insurance",
          expenseType: "Operating",
          expenseDate: created.startDate,
          amountPaise: totalPaise,
          taxAmountPaise: created.taxAmountPaise || 0,
          paidBy: created.paidBy || "Owner",
          vendorDetails: created.insuranceCompany,
          invoiceNumber: created.policyNumber,
          invoiceAttachmentId: created.paymentReceiptAttachmentId || created.policyAttachmentId || null,
          approvalStatus: "Approved",
          notes: `${created.insuranceType} policy ${created.policyNumber}`,
          updatedBy: ctx.userId,
        },
        $setOnInsert: { createdBy: ctx.userId },
      },
      { upsert: true },
    );
  }

  await M.Audit.create({
    actorId: ctx.userId,
    action: "owner.insurance.create",
    resource: "VehicleInsurancePolicy",
    resourceId: String(created._id),
    requestId,
    metadata: { ownerProfileId: String(ctx.ownerProfileId), vehicleId: input.vehicleId },
  });

  return { id: String(created._id), ...created.toObject() };
}

export async function listChallans(ctx: AuthorizedOwnerContext, vehicleId?: string) {
  requireOwnerPermission(ctx, "expenses:manage");
  if (!ctx.ownerProfileId) return { items: [] };
  const filter: Record<string, unknown> = { ownerProfileId: ctx.ownerProfileId };
  if (vehicleId) {
    requireAuthorizedVehicle(ctx, vehicleId);
    filter.vehicleId = new mongoose.Types.ObjectId(vehicleId);
  }
  const [lookups, rows] = await Promise.all([
    loadOwnerLookups(ctx),
    M.VehicleChallan.find(filter).sort({ violationDate: -1 }).lean(),
  ]);
  return {
    items: (rows as any[]).map((c) => {
      const car = lookups.carMap.get(String(c.vehicleId));
      const bus = lookups.busMap.get(String(c.vehicleId));
      return {
        ...c,
        id: String(c._id),
        vehicleId: String(c.vehicleId),
        vehicleRegistration: car?.registrationNumber || bus?.registration || "Vehicle",
      };
    }),
  };
}

export async function createOrUpdateChallan(
  ctx: AuthorizedOwnerContext,
  input: any,
  challanId?: string,
) {
  requireOwnerPermission(ctx, "expenses:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  if (input.vehicleId) requireAuthorizedVehicle(ctx, input.vehicleId);

  let doc: any;
  if (challanId) {
    doc = await M.VehicleChallan.findOneAndUpdate(
      { _id: challanId, ownerProfileId: ctx.ownerProfileId },
      { $set: input },
      { new: true },
    );
    if (!doc) fail(404, "NOT_FOUND", "Challan not found");
  } else {
    doc = await M.VehicleChallan.create({
      ...input,
      ownerProfileId: ctx.ownerProfileId,
    });
  }

  if (doc.paymentStatus === "Paid" && doc.fineAmountPaise > 0) {
    await M.VehicleExpense.updateOne(
      {
        ownerProfileId: ctx.ownerProfileId,
        sourceModule: "Challan",
        sourceRecordId: String(doc._id),
      },
      {
        $set: {
          vehicleId: doc.vehicleId,
          category: "Traffic Challan",
          expenseType: "Operating",
          expenseDate: doc.violationDate,
          amountPaise: doc.fineAmountPaise,
          paidBy: doc.paidBy || "Owner",
          invoiceNumber: doc.challanNumber,
          invoiceAttachmentId: doc.receiptAttachmentId || null,
          approvalStatus: "Approved",
          notes: doc.violationDescription,
          updatedBy: ctx.userId,
        },
        $setOnInsert: { createdBy: ctx.userId },
      },
      { upsert: true },
    );
  }
  return { id: String(doc._id), ...doc.toObject() };
}

export async function listTolls(ctx: AuthorizedOwnerContext, vehicleId?: string) {
  requireOwnerPermission(ctx, "expenses:manage");
  if (!ctx.ownerProfileId) return { items: [] };
  const filter: Record<string, unknown> = { ownerProfileId: ctx.ownerProfileId };
  if (vehicleId) {
    requireAuthorizedVehicle(ctx, vehicleId);
    filter.vehicleId = new mongoose.Types.ObjectId(vehicleId);
  }
  const [lookups, rows] = await Promise.all([
    loadOwnerLookups(ctx),
    M.VehicleTollRecord.find(filter).sort({ transactionDate: -1 }).lean(),
  ]);
  return {
    items: (rows as any[]).map((t) => {
      const car = lookups.carMap.get(String(t.vehicleId));
      const bus = lookups.busMap.get(String(t.vehicleId));
      return {
        ...t,
        id: String(t._id),
        vehicleId: String(t.vehicleId),
        vehicleRegistration: car?.registrationNumber || bus?.registration || "Vehicle",
      };
    }),
  };
}

export async function createTollRecord(ctx: AuthorizedOwnerContext, input: any) {
  requireOwnerPermission(ctx, "expenses:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);

  const doc: any = await M.VehicleTollRecord.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (doc.tollAmountPaise > 0) {
    await M.VehicleExpense.updateOne(
      {
        ownerProfileId: ctx.ownerProfileId,
        sourceModule: "Toll",
        sourceRecordId: String(doc._id),
      },
      {
        $set: {
          vehicleId: doc.vehicleId,
          category: doc.fastagProvider ? "FASTag" : "Toll Charges",
          expenseType: "Operating",
          expenseDate: doc.transactionDate,
          amountPaise: doc.tollAmountPaise,
          paidBy: doc.paidBy || "Owner",
          vendorDetails: doc.fastagProvider || doc.tollPlaza,
          paymentMethod: "FASTag",
          invoiceAttachmentId: doc.receiptAttachmentId || null,
          approvalStatus: "Approved",
          notes: `Toll Plaza: ${doc.tollPlaza}`,
          updatedBy: ctx.userId,
        },
        $setOnInsert: { createdBy: ctx.userId },
      },
      { upsert: true },
    );
  }
  return { id: String(doc._id), ...doc.toObject() };
}
