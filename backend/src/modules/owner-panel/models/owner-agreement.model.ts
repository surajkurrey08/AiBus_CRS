import { model, objectId } from "../../../models/shared/schema.js";

export const OwnerCommercialAgreement = model(
  "OwnerCommercialAgreement",
  {
    ownerProfileId: { type: objectId, required: true, index: true },
    operatorId: { type: objectId, required: true, index: true },
    vehicleId: { type: objectId, default: null, index: true },
    modelType: {
      type: String,
      enum: ["FIXED_RENTAL", "REVENUE_SHARE", "PER_TRIP", "COMMISSION"],
      required: true,
    },
    ownerShareBps: { type: Number, min: 0, max: 10000, default: 0 },
    operatorCommissionBps: { type: Number, min: 0, max: 10000, default: 0 },
    platformFeeBps: { type: Number, min: 0, max: 10000, default: 0 },
    taxRateBps: { type: Number, min: 0, max: 10000, default: 0 },
    fixedRentalPaise: { type: Number, min: 0, default: 0 },
    rentalPeriod: {
      type: String,
      enum: ["DAILY", "MONTHLY", "PER_ASSIGNMENT"],
      default: "MONTHLY",
    },
    perTripPaise: { type: Number, min: 0, default: 0 },
    effectiveFrom: { type: Date, required: true, default: () => new Date() },
    effectiveTo: { type: Date, default: null },
    status: {
      type: String,
      enum: ["Active", "Inactive"],
      default: "Active",
    },
    notes: String,
    createdBy: { type: objectId },
    approvedBy: { type: objectId },
  },
  [
    { keys: { ownerProfileId: 1, operatorId: 1, status: 1, effectiveFrom: -1 } },
    { keys: { vehicleId: 1, status: 1 } },
  ],
);
