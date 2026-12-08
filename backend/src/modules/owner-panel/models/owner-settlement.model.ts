import { model, objectId } from "../../../models/shared/schema.js";

export const OwnerSettlement = model(
  "OwnerSettlement",
  {
    settlementNumber: { type: String, required: true, unique: true },
    ownerProfileId: { type: objectId, required: true, index: true },
    operatorId: { type: objectId, required: true, index: true },
    agreementId: { type: objectId },
    periodFrom: { type: String, required: true },
    periodTo: { type: String, required: true },
    vehicleIds: [{ type: objectId }],
    grossPaise: { type: Number, required: true, min: 0 },
    deductionsPaise: { type: Number, default: 0, min: 0 },
    refundAdjustmentsPaise: { type: Number, default: 0, min: 0 },
    netPayablePaise: { type: Number, required: true },
    paidPaise: { type: Number, default: 0, min: 0 },
    outstandingPaise: { type: Number, required: true },
    paymentMethod: {
      type: String,
      enum: ["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "ADJUSTMENT", "PENDING"],
      default: "PENDING",
    },
    transactionReference: { type: String, trim: true },
    settledAt: { type: Date, default: null },
    status: {
      type: String,
      enum: [
        "Pending",
        "Processing",
        "Partially Paid",
        "Paid",
        "Failed",
        "Disputed",
      ],
      default: "Pending",
    },
    preparedBy: { type: objectId },
    approvedBy: { type: objectId },
    idempotencyKey: { type: String },
    notes: String,
  },
  [
    { keys: { ownerProfileId: 1, periodFrom: -1 } },
    { keys: { operatorId: 1, status: 1, createdAt: -1 } },
    {
      keys: { ownerProfileId: 1, idempotencyKey: 1 },
      options: {
        unique: true,
        partialFilterExpression: { idempotencyKey: { $type: "string" } },
      },
    },
  ],
);
