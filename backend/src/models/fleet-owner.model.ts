import { model, objectId, tenantFields } from "./shared/schema.js";
export const FleetOwner = model("FleetOwner", {
  ...tenantFields,
  ownerProfileId: { type: objectId, index: true },
  name: { type: String, required: true },
  phone: String,
  email: String,
  address: String,
  status: { type: String, default: "Active" },
  verificationStatus: {
    type: String,
    enum: ["Pending", "Verified", "Rejected"],
    default: "Verified",
  },
  loginRevision: { type: Number, default: 0 },
});
