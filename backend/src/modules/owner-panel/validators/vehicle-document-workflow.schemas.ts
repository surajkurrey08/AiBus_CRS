import { z } from "zod";
import { dateOnly, id } from "../../../validators/common.schemas.js";
import { vehicleDocumentTypes } from "../models/owner-fleet.model.js";
import { verificationCaseOverallStatuses } from "../models/vehicle-document-workflow.model.js";

export const documentSubmissionItemSchema = z
  .object({
    documentId: id.optional(),
    documentType: z.enum(vehicleDocumentTypes),
    customTypeName: z.string().trim().max(100).optional(),
    documentNumber: z.string().trim().max(100).optional(),
    issuingAuthority: z.string().trim().max(120).optional(),
    issueDate: dateOnly.nullable().optional(),
    expiryDate: dateOnly.nullable().optional(),
    attachmentId: id.nullable().optional(),
    backAttachmentId: id.nullable().optional(),
    additionalAttachmentIds: z.array(id).max(10).default([]),
    notes: z.string().trim().max(500).optional(),
    saveAsDraft: z.boolean().default(false),
    uploadSource: z
      .enum([
        "OWNER_DIRECT",
        "ADMIN_ASSISTED_WHATSAPP",
        "ADMIN_ASSISTED_OFFLINE",
        "ADMIN_ASSISTED_EMAIL",
      ])
      .optional(),
  })
  .strict();

export const submitDocumentCaseSchema = z
  .object({
    documentIds: z.array(id).max(30).optional(),
    remarks: z.string().trim().max(500).optional(),
  })
  .strict();

export const requestAdminAssistanceSchema = z
  .object({
    channel: z.enum(["WhatsApp", "Email", "Offline", "Call"]).default("WhatsApp"),
    notes: z.string().trim().max(600).optional(),
    senderPhone: z.string().trim().max(24).optional(),
  })
  .strict();

export const adminCaseAssignSchema = z
  .object({
    assignedAdminUserId: id.nullable(),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

export const adminAssistanceStatusSchema = z
  .object({
    status: z.enum([
      "Requested",
      "In Progress",
      "Documents Received",
      "Uploaded by Admin",
      "Sent for Verification",
      "Completed",
      "Cancelled",
    ]),
    receivedReferenceNumber: z.string().trim().max(120).optional(),
    senderPhone: z.string().trim().max(24).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const adminDocumentVerifyDecisionSchema = z
  .object({
    decision: z.enum(["Approved", "Rejected", "Correction Required", "Not Applicable"]),
    reason: z.string().trim().min(3).max(500).optional(),
    remarks: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.decision === "Approved" ||
      v.decision === "Not Applicable" ||
      Boolean((v.reason || v.remarks || "").trim().length >= 3),
    "Provide a clear reason when rejecting or requesting correction",
  );

export const adminRequirementRuleSchema = z
  .object({
    code: z.string().trim().min(2).max(60).regex(/^[a-z0-9_-]+$/i),
    documentType: z.enum(vehicleDocumentTypes),
    customTypeName: z.string().trim().max(100).optional(),
    mandatory: z.boolean().default(true),
    applicableCategories: z.array(z.string().trim().min(1).max(60)).min(1).default(["ALL"]),
    applicableStates: z.array(z.string().trim().min(1).max(60)).min(1).default(["ALL"]),
    applicablePermitTypes: z.array(z.string().trim().min(1).max(60)).min(1).default(["ALL"]),
    expiryRequired: z.boolean().default(true),
    requiresFrontAndBack: z.boolean().default(false),
    allowMultipleAttachments: z.boolean().default(false),
    verificationInstructions: z.string().trim().max(500).optional(),
    displayOrder: z.coerce.number().int().min(1).max(999).default(10),
    active: z.boolean().default(true),
  })
  .strict();

export const adminDocumentQueueQuerySchema = z
  .object({
    tab: z
      .enum([
        "all",
        "documents_pending",
        "assistance_requested",
        "assigned_to_me",
        "documents_received",
        "pending_verification",
        "correction_required",
        "approved",
        "rejected",
        "expiring_soon",
        "expired",
      ])
      .default("all"),
    search: z.string().trim().max(120).optional(),
    operatorId: id.optional(),
    ownerProfileId: id.optional(),
    vehicleCategory: z.string().trim().max(60).optional(),
    submissionMode: z.enum(["NOT_STARTED", "OWNER_DIRECT", "ADMIN_ASSISTED"]).optional(),
    overallStatus: z.enum(verificationCaseOverallStatuses).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export const assignOwnerToVehicleSchema = z
  .object({
    mode: z.enum(["existing", "new"]),
    ownerProfileId: id.optional(),
    ownerName: z.string().trim().min(2).max(120).optional(),
    ownerMobile: z.string().trim().min(8).max(20).optional(),
    ownerEmail: z.string().trim().email().max(254).optional(),
    operatingState: z.string().trim().max(60).optional(),
    permitType: z.string().trim().max(60).optional(),
  })
  .strict();
