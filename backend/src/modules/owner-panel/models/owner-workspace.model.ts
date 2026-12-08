import { Schema } from "mongoose";
import { model, objectId } from "../../../models/shared/schema.js";

export const OwnerTutorial = model("OwnerTutorial", {
  title: { type: String, required: true },
  category: { type: String, enum: ["Campaigns", "Reports", "Notifications", "Fleet", "Team"], required: true },
  description: String,
  videoUrl: String,
  published: { type: Boolean, default: false },
  createdBy: objectId,
});
export const OwnerStatementEntry = model("OwnerStatementEntry", {
  ownerProfileId: { type: objectId, required: true, index: true },
  operatorId: objectId,
  category: { type: String, enum: ["invoice", "campaign", "commission", "gst-eco", "gst-tds"], required: true },
  reference: { type: String, required: true },
  periodFrom: { type: String, required: true }, periodTo: { type: String, required: true },
  invoiceDate: { type: String, required: true }, paymentDate: String, transactionReference: String,
  bookedSeats: { type: Number, default: 0 }, cancelledSeats: { type: Number, default: 0 },
  amountPaise: { type: Number, required: true }, featuredDeductionPaise: { type: Number, default: 0 },
  sponsorshipDeductionPaise: { type: Number, default: 0 }, otherDeductionPaise: { type: Number, default: 0 },
  source: { type: String, required: true }, notes: String,
  published: { type: Boolean, default: false }, createdBy: objectId,
}, [{ keys: { ownerProfileId: 1, category: 1, reference: 1 }, options: { unique: true } }]);
export const OwnerOperationRequest = model("OwnerOperationRequest", {
  ownerProfileId: { type: objectId, required: true }, operatorId: { type: objectId, required: true },
  requestedBy: { type: objectId, required: true },
  kind: { type: String, enum: ["CACHE_REFRESH", "ASSIGNMENT"], required: true },
  payloadHash: { type: String, required: true },
  payload: { type: Schema.Types.Mixed, required: true },
  status: { type: String, enum: ["Pending", "Applied", "Rejected"], default: "Pending" },
  idempotencyKey: { type: String, required: true },
  reviewedBy: objectId, reviewedAt: Date, reviewReason: String,
}, [
  { keys: { ownerProfileId: 1, idempotencyKey: 1 }, options: { unique: true } },
  { keys: { operatorId: 1, status: 1, createdAt: -1 } },
]);
export const OwnerServiceCache = model("OwnerServiceCache", {
  ownerProfileId: { type: objectId, required: true }, operatorId: { type: objectId, required: true },
  routeId: { type: objectId, required: true }, from: String, to: String,
  refreshedAt: Date, refreshedBy: objectId, requestId: objectId,
  days: { type: Schema.Types.Mixed },
}, [{ keys: { ownerProfileId: 1, operatorId: 1, routeId: 1 }, options: { unique: true } }]);
export const OwnerFeedback = model("OwnerFeedback", {
  ownerProfileId: { type: objectId, required: true, index: true },
  vehicleId: objectId, tripId: objectId,
  rating: { type: Number, min: 1, max: 5, required: true },
  passengerName: String, message: { type: String, required: true }, source: { type: String, required: true },
  response: String, respondedBy: objectId, respondedAt: Date, createdBy: objectId,
});
