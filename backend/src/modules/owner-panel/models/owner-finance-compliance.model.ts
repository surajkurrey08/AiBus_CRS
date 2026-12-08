import { model, objectId } from "../../../models/shared/schema.js";

export const expenseCategories = [
  "Fuel",
  "Maintenance",
  "Repairs",
  "Spare Parts",
  "Tyres",
  "Battery",
  "Driver Salary",
  "Staff Salary",
  "Insurance",
  "RTO Charges",
  "Road Tax",
  "Permit Fees",
  "Toll Charges",
  "FASTag",
  "Parking",
  "Vehicle EMI",
  "Loan Interest",
  "Cleaning",
  "Traffic Challan",
  "Emergency Mechanic Charges",
  "Towing Charges",
  "Emergency Fuel",
  "Accident Repair",
  "Replacement Vehicle Cost",
  "Passenger Accommodation",
  "Passenger Assistance",
  "Emergency Transport",
  "Other Authorized Expenses",
  "Other Expenses",
] as const;

export const VehicleExpense = model(
  "VehicleExpense",
  {
    ownerProfileId: { type: objectId, required: true },
    vehicleId: { type: objectId, default: null },
    operatorId: { type: objectId, default: null },
    incidentId: { type: objectId, default: null },
    category: { type: String, enum: expenseCategories, required: true },
    expenseType: {
      type: String,
      enum: ["Operating", "Financing", "Capital"],
      default: "Operating",
    },
    expenseDate: { type: String, required: true },
    amountPaise: { type: Number, required: true, min: 0 },
    taxAmountPaise: { type: Number, default: 0, min: 0 },
    paidBy: { type: String, enum: ["Owner", "Operator"], default: "Owner" },
    vendorDetails: { type: String, trim: true },
    paymentMethod: {
      type: String,
      enum: ["Cash", "UPI", "Bank Transfer", "Card", "FASTag", "Other"],
      default: "Bank Transfer",
    },
    invoiceNumber: { type: String, trim: true },
    invoiceAttachmentId: { type: objectId, default: null },
    approvalStatus: {
      type: String,
      enum: ["Approved", "Pending", "Rejected"],
      default: "Approved",
    },
    sourceModule: { type: String, default: "Manual" },
    sourceRecordId: { type: String, default: null },
    paymentStatus: { type: String, enum: ["Paid", "Pending"], default: "Paid" },
    notes: { type: String, trim: true },
    createdBy: { type: objectId },
    updatedBy: { type: objectId },
  },
  [
    { keys: { ownerProfileId: 1, expenseDate: -1 } },
    { keys: { ownerProfileId: 1, vehicleId: 1, category: 1 } },
    {
      keys: { ownerProfileId: 1, sourceModule: 1, sourceRecordId: 1 },
      options: {
        name: "uniq_expense_source_record",
        unique: true,
        partialFilterExpression: { sourceRecordId: { $type: "string" } },
      },
    },
  ],
);

export const VehicleChallan = model(
  "VehicleChallan",
  {
    ownerProfileId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    challanNumber: { type: String, required: true, trim: true },
    violationDate: { type: String, required: true },
    violationDescription: { type: String, required: true, trim: true },
    location: { type: String, trim: true },
    fineAmountPaise: { type: Number, required: true, min: 0 },
    dueDate: { type: String, default: null },
    paymentStatus: {
      type: String,
      enum: ["Unpaid", "Paid", "Disputed", "Waived"],
      default: "Unpaid",
    },
    paidBy: { type: String, enum: ["Owner", "Operator"], default: "Owner" },
    receiptAttachmentId: { type: objectId, default: null },
    notes: { type: String, trim: true },
  },
  [
    { keys: { ownerProfileId: 1, vehicleId: 1, violationDate: -1 } },
    {
      keys: { ownerProfileId: 1, challanNumber: 1 },
      options: { name: "uniq_owner_challan_number", unique: true },
    },
  ],
);

export const VehicleTollRecord = model(
  "VehicleTollRecord",
  {
    ownerProfileId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    fastagProvider: { type: String, trim: true },
    maskedTagId: { type: String, trim: true },
    tollPlaza: { type: String, required: true, trim: true },
    transactionDate: { type: String, required: true },
    tollAmountPaise: { type: Number, required: true, min: 0 },
    paidBy: { type: String, enum: ["Owner", "Operator"], default: "Owner" },
    receiptAttachmentId: { type: objectId, default: null },
    notes: { type: String, trim: true },
  },
  [{ keys: { ownerProfileId: 1, vehicleId: 1, transactionDate: -1 } }],
);

export const reminderEventTypes = [
  "Insurance Expiry",
  "PUC Expiry",
  "Fitness Certificate Expiry",
  "Permit Expiry",
  "Road Tax Due",
  "Driving Licence Expiry",
  "Driver Badge Expiry",
  "Upcoming Vehicle Service",
  "Odometer Service Due",
  "Tyre Inspection Due",
  "Battery Warranty Expiry",
  "Challan Payment Due",
  "Pending Safety Issues",
] as const;

export const OwnerReminderConfig = model(
  "OwnerReminderConfig",
  {
    ownerProfileId: { type: objectId, required: true },
    leadDays: { type: [Number], default: () => [30, 15, 7, 3, 1, 0] },
    channels: {
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      sms: { type: Boolean, default: false },
      whatsapp: { type: Boolean, default: false },
    },
    timezone: { type: String, default: "Asia/Kolkata" },
    enabledEvents: { type: [String], default: () => [...reminderEventTypes] },
    active: { type: Boolean, default: true },
  },
  [{ keys: { ownerProfileId: 1 }, options: { name: "uniq_owner_reminder_cfg", unique: true } }],
);

export const OwnerReminderLog = model(
  "OwnerReminderLog",
  {
    ownerProfileId: { type: objectId, required: true },
    eventType: { type: String, enum: reminderEventTypes, required: true },
    entityType: { type: String, required: true },
    entityId: { type: String, required: true },
    vehicleId: { type: objectId, default: null },
    dueDate: { type: String, default: null },
    offsetDays: { type: Number, required: true },
    channel: { type: String, enum: ["inApp", "email", "sms", "whatsapp"], required: true },
    dedupeKey: { type: String, required: true },
    deliveryStatus: {
      type: String,
      enum: ["Pending", "Delivered", "Failed", "Skipped"],
      default: "Pending",
    },
    attemptCount: { type: Number, default: 1 },
    errorMessage: { type: String, trim: true },
    deliveredAt: { type: Date, default: null },
    nextRetryAt: { type: Date, default: null },
  },
  [
    { keys: { ownerProfileId: 1, createdAt: -1 } },
    { keys: { dedupeKey: 1 }, options: { name: "uniq_owner_reminder_dedupe", unique: true } },
    { keys: { deliveryStatus: 1, nextRetryAt: 1 } },
  ],
);

export const OwnerPrivateAttachment = model(
  "OwnerPrivateAttachment",
  {
    ownerProfileId: { type: objectId, required: true },
    vehicleId: { type: objectId, default: null },
    module: { type: String, required: true },
    storageKey: { type: String, required: true, unique: true },
    originalName: { type: String, required: true, trim: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true, min: 1 },
    uploadedBy: { type: objectId, required: true },
    scanReview: {
      suggestedDocumentNumber: String,
      suggestedExpiryDate: String,
      requiresConfirmation: Boolean,
      status: String,
    },
  },
  [{ keys: { ownerProfileId: 1, module: 1, createdAt: -1 } }],
);
