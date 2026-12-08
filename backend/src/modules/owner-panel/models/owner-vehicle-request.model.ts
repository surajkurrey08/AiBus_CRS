import { Schema } from "mongoose";
import { model, objectId } from "../../../models/shared/schema.js";

export const OwnerVehicleSubmission = model(
  "OwnerVehicleSubmission",
  {
    ownerProfileId: { type: objectId, required: true, index: true },
    operatorId: { type: objectId, index: true },
    vehicleId: { type: objectId, default: null },
    submittedBy: { type: objectId },
    ownershipConfirmation: { type: String, enum: ["NotRequired", "Pending", "Confirmed", "Rejected"], default: "NotRequired" },
    action: { type: String, enum: ["CREATE", "UPDATE"], required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ["Pending", "Approved", "Rejected"],
      default: "Pending",
    },
    reviewedBy: { type: objectId },
    reviewedAt: { type: Date },
    reviewReason: String,
  },
  [{ keys: { ownerProfileId: 1, status: 1, createdAt: -1 } }],
);

export const OwnerNotification = model(
  "OwnerNotification",
  {
    ownerProfileId: { type: objectId, required: true, index: true },
    operatorId: { type: objectId },
    category: {
      type: String,
      enum: ["booking", "settlement", "vehicle", "assignment", "system"],
      default: "system",
    },
    title: { type: String, required: true },
    message: { type: String, required: true },
    readAt: { type: Date, default: null },
  },
  [{ keys: { ownerProfileId: 1, createdAt: -1 } }],
);

export const OwnerSupportTicket = model(
  "OwnerSupportTicket",
  {
    ownerProfileId: { type: objectId, required: true, index: true },
    subject: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: ["Vehicle", "Bookings", "Settlements", "Account", "Other"],
      default: "Other",
    },
    message: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ["Open", "In Review", "Resolved"],
      default: "Open",
    },
  },
  [{ keys: { ownerProfileId: 1, createdAt: -1 } }],
);
