import { model, objectId } from "../../../models/shared/schema.js";

export const OwnerOperatorConnection = model(
  "OwnerOperatorConnection",
  {
    ownerProfileId: { type: objectId, required: true },
    operatorId: { type: objectId, required: true },
    status: {
      type: String,
      enum: [
        "Pending",
        "Connected",
        "Rejected",
        "Withdrawn",
        "Expired",
        "Disconnecting",
        "Disconnected",
        "Suspended",
        "AwaitingOwnerApproval",
      ],
      required: true,
    },
    vehicleIds: [{ type: objectId }],
    message: { type: String, maxlength: 500 },
    tokenHash: { type: String, select: false },
    expiresAt: Date,
    connectedAt: Date,
    disconnectedAt: Date,
    accessEnabled: { type: Boolean, default: true },
    revokedAt: Date,
    connectionPermissions: { type: [String], default: undefined },
    lastActivityAt: Date,
    revision: { type: Number, default: 0 },
  },
  [
    { keys: { ownerProfileId: 1, operatorId: 1 }, options: { unique: true } },
    { keys: { operatorId: 1, status: 1, updatedAt: -1 } },
  ],
);

export const OwnerConnectionInvitation = model("OwnerConnectionInvitation", {
  ownerProfileId: { type: objectId, required: true, unique: true },
  tokenHash: { type: String, required: true, select: false },
  expiresAt: { type: Date, required: true },
  active: { type: Boolean, default: true },
  revision: { type: Number, default: 0 },
});

// Shared across submission and operator creation paths; one normalized registration.
export const VehicleRegistration = model("VehicleRegistration", {
  registration: { type: String, required: true, unique: true },
  vehicleId: { type: objectId, required: true },
  vehicleKind: { type: String, enum: ["Car", "Bus"], required: true },
});
