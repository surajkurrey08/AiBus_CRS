import { model, objectId } from "../../../models/shared/schema.js";

export const VehicleAssignment = model(
  "VehicleAssignment",
  {
    connectionId: { type: objectId, index: true },
    ownerProfileId: { type: objectId, required: true, index: true },
    fleetOwnerId: { type: objectId, index: true },
    operatorId: { type: objectId, required: true, index: true },
    vehicleId: { type: objectId, required: true },
    vehicleKind: { type: String, enum: ["Car", "Bus"], default: "Car" },
    vehicleRegistration: { type: String, trim: true },
    startDate: { type: Date, required: true, default: () => new Date() },
    endDate: { type: Date, default: null },
    status: {
      type: String,
      enum: ["Active", "Inactive", "Ended"],
      default: "Active",
    },
    agreementId: { type: objectId },
    notes: String,
    assignedBy: { type: objectId },
    endedBy: { type: objectId },
    releaseRequestedAt: { type: Date, default: null },
  },
  [
    { keys: { ownerProfileId: 1, status: 1, startDate: -1 } },
    { keys: { operatorId: 1, status: 1, startDate: -1 } },
    {
      keys: { vehicleId: 1 },
      options: {
        name: "uniq_active_vehicle_assignment",
        unique: true,
        partialFilterExpression: { status: "Active" },
      },
    },
  ],
);
