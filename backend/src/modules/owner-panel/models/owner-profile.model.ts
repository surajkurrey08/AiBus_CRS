import { Schema } from "mongoose";
import { model, objectId } from "../../../models/shared/schema.js";

export const ownerPermissionsList = [
  "dashboard:view", "vehicles:view", "team:view", "team:manage", "services:view", "services:request", "assignments:request", "tutorials:view", "support:view", "feedback:view", "feedback:manage",
  "bookings:view",
  "bookings:modify",
  "bookings:cancel",
  "refunds:view",
  "refunds:request",
  "vehicles:submit",
  "vehicles:edit",
  "finance:view",
  "settlements:view",
  "reports:export",
  "counter:book",
  "maintenance:view",
  "maintenance:manage",
  "documents:view",
  "documents:manage",
  "drivers:manage",
  "fuel:manage",
  "inspections:manage",
  "expenses:manage",
  "tracking:view",
  "tracking:manage",
  "emergency:view",
  "emergency:manage",
  "providers:manage",
  "replacements:manage",
  "claims:manage",
] as const;

export type OwnerPermission = (typeof ownerPermissionsList)[number];

export const defaultOwnerPermissions: OwnerPermission[] = [
  "dashboard:view", "vehicles:view", "team:view", "team:manage", "services:view", "services:request", "assignments:request", "tutorials:view", "support:view", "feedback:view", "feedback:manage",
  "bookings:view",
  "refunds:view",
  "vehicles:submit",
  "vehicles:edit",
  "finance:view",
  "settlements:view",
  "reports:export",
  "maintenance:view",
  "maintenance:manage",
  "documents:view",
  "documents:manage",
  "drivers:manage",
  "fuel:manage",
  "inspections:manage",
  "expenses:manage",
  "tracking:view",
  "tracking:manage",
  "emergency:view",
  "emergency:manage",
  "providers:manage",
  "replacements:manage",
  "claims:manage",
];

const bankDetailsSchema = new Schema(
  {
    accountHolderName: String,
    bankName: String,
    accountNumberMasked: String,
    ifscCode: String,
    upiId: String,
  },
  { _id: false, strict: "throw", versionKey: false },
);

const preferencesSchema = new Schema(
  {
    emailNotifications: { type: Boolean, default: true },
    bookingAlerts: { type: Boolean, default: true },
    settlementAlerts: { type: Boolean, default: true },
    defaultDateRange: {
      type: String,
      enum: ["today", "yesterday", "last7", "thisMonth", "lastMonth"],
      default: "thisMonth",
    },
  },
  { _id: false, strict: "throw", versionKey: false },
);

export const OwnerProfile = model(
  "OwnerProfile",
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    companyName: { type: String, trim: true },
    address: { type: String, trim: true },
    city: { type: String, trim: true },
    state: { type: String, trim: true },
    panNumber: { type: String, trim: true },
    gstNumber: { type: String, trim: true },
    bankDetails: { type: bankDetailsSchema, default: undefined },
    status: {
      type: String,
      enum: ["Active", "Inactive", "Suspended"],
      default: "Active",
    },
    verificationStatus: {
      type: String,
      enum: ["Pending", "Verified", "Rejected"],
      default: "Verified",
    },
    verificationReason: String,
    permissions: {
      type: [String],
      enum: ownerPermissionsList,
      default: () => [...defaultOwnerPermissions],
    },
    preferences: { type: preferencesSchema, default: () => ({}) },
    legacyFleetOwnerIds: [{ type: objectId }],
    connectionRevision: { type: Number, default: 0 },
    loginRevision: { type: Number, default: 0 },
  },
  [
    { keys: { status: 1, verificationStatus: 1 } },
    { keys: { legacyFleetOwnerIds: 1 } },
  ],
);
