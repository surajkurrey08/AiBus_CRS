import { Schema } from "mongoose";
import { model, objectId } from "../../../models/shared/schema.js";
import { vehicleDocumentTypes, documentUploadSources } from "./owner-fleet.model.js";

export const verificationCaseOverallStatuses = [
  "Documents Pending",
  "Pending Verification",
  "Assistance Requested",
  "Documents Received",
  "Correction Required",
  "Documents Approved",
  "Documents Rejected",
  "Documents Expired",
  "Documents Expiring Soon",
] as const;

export const documentReadinessStates = [
  "Documents Incomplete",
  "Verification Pending",
  "Documents Rejected",
  "Documents Expired",
  "Documents Approved",
] as const;

export const assistanceStatuses = [
  "Requested",
  "In Progress",
  "Documents Received",
  "Uploaded by Admin",
  "Sent for Verification",
  "Completed",
  "Cancelled",
] as const;

export const VehicleDocumentWorkflowSequence = model(
  "VehicleDocumentWorkflowSequence",
  {
    key: { type: String, required: true, unique: true },
    seq: { type: Number, default: 0, min: 0 },
  },
);

export const VehicleDocumentRequirement = model(
  "VehicleDocumentRequirement",
  {
    code: { type: String, required: true, unique: true, trim: true, lowercase: true },
    documentType: { type: String, enum: vehicleDocumentTypes, required: true },
    customTypeName: { type: String, trim: true },
    mandatory: { type: Boolean, default: true },
    applicableCategories: { type: [String], default: ["ALL"] },
    applicableStates: { type: [String], default: ["ALL"] },
    applicablePermitTypes: { type: [String], default: ["ALL"] },
    expiryRequired: { type: Boolean, default: true },
    requiresFrontAndBack: { type: Boolean, default: false },
    allowMultipleAttachments: { type: Boolean, default: false },
    verificationInstructions: { type: String, trim: true },
    displayOrder: { type: Number, default: 10 },
    active: { type: Boolean, default: true },
    updatedBy: { type: objectId, default: null },
  },
  [{ keys: { active: 1, displayOrder: 1 } }],
);

const caseCountsSchema = new Schema(
  {
    required: { type: Number, default: 0 },
    uploaded: { type: Number, default: 0 },
    missing: { type: Number, default: 0 },
    pendingApproval: { type: Number, default: 0 },
    approved: { type: Number, default: 0 },
    rejected: { type: Number, default: 0 },
    correctionRequired: { type: Number, default: 0 },
    expiringSoon: { type: Number, default: 0 },
    expired: { type: Number, default: 0 },
  },
  { _id: false, strict: "throw", versionKey: false },
);

export const VehicleDocumentVerificationCase = model(
  "VehicleDocumentVerificationCase",
  {
    requestCode: { type: String, required: true, unique: true, trim: true },
    ownerReferenceCode: { type: String, trim: true, default: "" },
    vehicleId: { type: objectId, required: true, unique: true },
    vehicleKind: { type: String, enum: ["Car", "Bus"], default: "Car" },
    vehicleRegistration: { type: String, required: true, trim: true, uppercase: true },
    vehicleCategory: { type: String, trim: true, default: "Other" },
    operatingState: { type: String, trim: true, default: "ALL" },
    permitType: { type: String, trim: true, default: "Commercial" },
    operatorId: { type: objectId, default: null, index: true },
    ownerProfileId: { type: objectId, default: null, index: true },
    assignmentId: { type: objectId, default: null },
    submissionMode: {
      type: String,
      enum: ["NOT_STARTED", "OWNER_DIRECT", "ADMIN_ASSISTED"],
      default: "NOT_STARTED",
    },
    overallStatus: {
      type: String,
      enum: verificationCaseOverallStatuses,
      default: "Documents Pending",
      index: true,
    },
    documentReadiness: {
      type: String,
      enum: documentReadinessStates,
      default: "Documents Incomplete",
    },
    complianceApproved: { type: Boolean, default: false, index: true },
    assignedAdminUserId: { type: objectId, default: null, index: true },
    assignedAdminName: { type: String, trim: true },
    assignedAt: { type: Date, default: null },
    submittedAt: { type: Date, default: null },
    approvedAt: { type: Date, default: null },
    approvedByUserId: { type: objectId, default: null },
    rejectedAt: { type: Date, default: null },
    lastActivityAt: { type: Date, default: () => new Date() },
    lastNotificationStatusHash: { type: String, trim: true },
    counts: { type: caseCountsSchema, default: () => ({}) },
    blockingReasons: { type: [String], default: [] },
    revision: { type: Number, default: 0 },
  },
  [
    { keys: { overallStatus: 1, lastActivityAt: -1 } },
    { keys: { ownerProfileId: 1, overallStatus: 1 } },
    { keys: { operatorId: 1, overallStatus: 1 } },
    { keys: { assignedAdminUserId: 1, overallStatus: 1 } },
  ],
);

export const VehicleDocumentAssistanceRequest = model(
  "VehicleDocumentAssistanceRequest",
  {
    verificationCaseId: { type: objectId, required: true, index: true },
    vehicleId: { type: objectId, required: true, index: true },
    ownerProfileId: { type: objectId, default: null },
    operatorId: { type: objectId, default: null },
    initiatedByUserId: { type: objectId, required: true },
    initiatedByRole: { type: String, required: true, trim: true },
    channel: {
      type: String,
      enum: ["WhatsApp", "Email", "Offline", "Call"],
      default: "WhatsApp",
    },
    status: {
      type: String,
      enum: assistanceStatuses,
      default: "Requested",
      index: true,
    },
    assignedAdminUserId: { type: objectId, default: null },
    receivedAt: { type: Date, default: null },
    receivedReferenceNumber: { type: String, trim: true },
    senderPhone: { type: String, trim: true },
    whatsappMessagePrefill: { type: String, trim: true },
    notes: { type: String, trim: true },
    completedAt: { type: Date, default: null },
  },
  [{ keys: { verificationCaseId: 1, createdAt: -1 } }],
);

export const VehicleDocumentVerificationActivity = model(
  "VehicleDocumentVerificationActivity",
  {
    verificationCaseId: { type: objectId, required: true, index: true },
    vehicleId: { type: objectId, required: true, index: true },
    documentId: { type: objectId, default: null },
    versionNumber: { type: Number, default: null },
    actorId: { type: objectId, default: null },
    actorRole: { type: String, required: true, trim: true },
    actorName: { type: String, trim: true },
    action: { type: String, required: true, trim: true },
    uploadSource: { type: String, enum: [...documentUploadSources, "SYSTEM"], default: "SYSTEM" },
    remarks: { type: String, trim: true },
    metadata: { type: Schema.Types.Mixed, default: undefined },
    requestId: { type: String, trim: true },
  },
  [
    { keys: { verificationCaseId: 1, createdAt: -1 } },
    { keys: { vehicleId: 1, createdAt: -1 } },
  ],
);

export const AdminDocumentExpiryReminder = model("AdminDocumentExpiryReminder", { key: { type: String, required: true, unique: true }, ownerProfileId: objectId, vehicleId: objectId, documentId: objectId, ownerName: String, registration: String, documentType: String, expiryDate: String, daysRemaining: Number }, [{ keys: { expiryDate: 1 } }]);
