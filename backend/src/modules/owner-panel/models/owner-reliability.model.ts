import { Schema } from "mongoose";
import { model, objectId } from "../../../models/shared/schema.js";

export const EmergencyOperation = model(
  "EmergencyOperation",
  {
    ownerProfileId: { type: objectId, required: true },
    actorId: { type: String, required: true },
    key: { type: String, required: true },
    kind: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    result: Schema.Types.Mixed,
    state: {
      type: String,
      enum: [
        "Pending",
        "Processing",
        "Completed",
        "Retry Scheduled",
        "Manual Intervention",
      ],
      default: "Pending",
    },
    checkpoint: { type: String, default: "Accepted" },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: () => new Date() },
    leaseToken: String,
    leaseUntil: Date,
    lastError: String,
    history: { type: [Schema.Types.Mixed], default: [] },
  },
  [
    { keys: { ownerProfileId: 1, kind: 1, key: 1 }, options: { unique: true } },
    { keys: { state: 1, nextAttemptAt: 1, leaseUntil: 1 } },
  ],
);

export const EmergencyReservation = model(
  "EmergencyReservation",
  {
    ownerProfileId: { type: objectId, required: true },
    incidentId: { type: objectId, required: true },
    replacementRequestId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    driverId: { type: objectId, default: null },
    activeDriverId: objectId,
    activeVehicleId: objectId,
    capacity: { type: Number, required: true, min: 1 },
    startsAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    status: {
      type: String,
      enum: [
        "Pending",
        "Reserved",
        "Confirmed",
        "Converted to Trip Assignment",
        "Released",
        "Expired",
        "Cancelled",
      ],
      default: "Reserved",
    },
    releasedAt: Date,
    releaseReason: String,
    tripId: objectId,
    history: { type: [Schema.Types.Mixed], default: [] },
  },
  [
    {
      keys: { activeVehicleId: 1 },
      options: {
        unique: true,
        partialFilterExpression: { activeVehicleId: { $type: "objectId" } },
      },
    },
    {
      keys: { activeDriverId: 1 },
      options: {
        unique: true,
        partialFilterExpression: { activeDriverId: { $type: "objectId" } },
      },
    },
    { keys: { replacementRequestId: 1, status: 1 } },
    { keys: { status: 1, expiresAt: 1 } },
  ],
);

export const EmergencyPassengerAllocation = model(
  "EmergencyPassengerAllocation",
  {
    ownerProfileId: { type: objectId, required: true },
    incidentId: { type: objectId, required: true },
    tripId: { type: objectId, required: true },
    bookingId: { type: objectId, required: true },
    passengerIndex: { type: Number, required: true, min: 0 },
    passengerKey: { type: String, required: true },
    replacementRequestId: { type: objectId, required: true },
    reservationId: { type: objectId, default: null },
    vehicleId: { type: objectId, default: null },
    seat: { type: String, required: true },
    activeSeatKey: String,
    status: {
      type: String,
      enum: [
        "Allocated",
        "Transferring",
        "Transferred",
        "Journey Resumed",
        "Alternative Arrangement",
        "Alternative Completed",
        "Cancelled",
      ],
      default: "Allocated",
    },
    transferredAt: Date,
    journeyResumedAt: Date,
    history: { type: [Schema.Types.Mixed], default: [] },
  },
  [
    { keys: { incidentId: 1, passengerKey: 1 }, options: { unique: true } },
    {
      keys: { reservationId: 1, activeSeatKey: 1 },
      options: {
        unique: true,
        partialFilterExpression: { activeSeatKey: { $type: "string" } },
      },
    },
  ],
);

export const AccidentSafetyClearance = model(
  "AccidentSafetyClearance",
  {
    ownerProfileId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    incidentId: { type: objectId, required: true },
    accidentId: objectId,
    holdInspectionId: objectId,
    reason: { type: String, required: true },
    status: {
      type: String,
      enum: [
        "Safety Hold",
        "Inspection Pending",
        "Inspection In Progress",
        "Repairs Required",
        "Reinspection Required",
        "Awaiting Approval",
        "Cleared for Service",
        "Clearance Rejected",
      ],
      default: "Safety Hold",
    },
    inspectionId: objectId,
    repairId: objectId,
    inspectorIdentity: String,
    inspectedAt: Date,
    findings: String,
    documents: { type: [objectId], default: [] },
    approvalAuthority: String,
    approvedAt: Date,
    decision: String,
    notes: String,
    history: { type: [Schema.Types.Mixed], default: [] },
  },
  [
    { keys: { incidentId: 1 }, options: { unique: true } },
    { keys: { ownerProfileId: 1, vehicleId: 1, status: 1 } },
  ],
);

export const EmergencyNotificationDelivery = model(
  "EmergencyNotificationDelivery",
  {
    ownerProfileId: { type: objectId, required: true },
    incidentId: objectId,
    operatorId: objectId,
    recipientRole: {
      type: String,
      enum: ["owner", "operator", "admin"],
      required: true,
    },
    eventKey: { type: String, required: true },
    channel: {
      type: String,
      enum: ["inApp", "email", "sms", "whatsapp", "push"],
      required: true,
    },
    title: { type: String, required: true },
    message: { type: String, required: true },
    status: {
      type: String,
      enum: [
        "Pending",
        "Queued",
        "Processing",
        "Sent",
        "Delivered",
        "Failed",
        "Retry Scheduled",
        "Skipped",
        "Permanently Failed",
      ],
      default: "Pending",
    },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    retryBaseMs: { type: Number, default: 30000 },
    nextAttemptAt: { type: Date, default: () => new Date() },
    leaseToken: String,
    leaseUntil: Date,
    providerMessageId: String,
    sentAt: Date,
    deliveredAt: Date,
    failureReason: String,
    history: { type: [Schema.Types.Mixed], default: [] },
  },
  [
    {
      keys: { eventKey: 1, channel: 1, recipientRole: 1 },
      options: { unique: true },
    },
    { keys: { status: 1, nextAttemptAt: 1, leaseUntil: 1 } },
    { keys: { ownerProfileId: 1, createdAt: -1 } },
  ],
);

export const EmergencyEscalationEvent = model(
  "EmergencyEscalationEvent",
  {
    ownerProfileId: { type: objectId, required: true },
    incidentId: { type: objectId, required: true },
    reason: { type: String, required: true },
    escalatedAt: { type: Date, default: () => new Date() },
  },
  [{ keys: { incidentId: 1, reason: 1 }, options: { unique: true } }],
);
