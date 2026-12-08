import { Schema } from "mongoose";
import { model, objectId } from "../../../models/shared/schema.js";

export const ownerStaffRoles = [
  "Driver",
  "Assistant Driver",
  "Conductor",
  "Cleaner",
  "Fleet Manager",
  "Mechanic",
  "Accountant",
  "Other",
] as const;

export const driverAvailabilityStatuses = [
  "Available",
  "Assigned",
  "On Trip",
  "On Leave",
  "Inactive",
] as const;

export const OwnerDriverProfile = model(
  "OwnerDriverProfile",
  {
    ownerProfileId: { type: objectId, required: true },
    crewMemberId: { type: objectId, default: null },
    role: { type: String, enum: ownerStaffRoles, default: "Driver" },
    customRole: { type: String, trim: true },
    fullName: { type: String, required: true, trim: true },
    photoAttachmentId: { type: objectId, default: null },
    contactNumber: { type: String, required: true, trim: true },
    address: { type: String, trim: true },
    emergencyContact: { type: String, trim: true },
    licenceNumber: { type: String, trim: true, uppercase: true },
    licenceCategory: { type: String, trim: true },
    licenceIssueDate: { type: String, default: null },
    licenceExpiryDate: { type: String, default: null },
    licenceAttachmentId: { type: objectId, default: null },
    badgeNumber: { type: String, trim: true },
    badgeExpiryDate: { type: String, default: null },
    experienceYears: { type: Number, min: 0, default: 0 },
    joiningDate: { type: String, default: null },
    salaryType: { type: String, enum: ["Monthly", "Daily", "Per Trip", "Fixed"], default: "Monthly" },
    salaryAmountPaise: { type: Number, min: 0, default: 0 },
    assignedVehicleId: { type: objectId, default: null },
    assignmentRevision: { type: Number, default: 0 },
    assignedOperatorId: { type: objectId, default: null },
    employmentStatus: {
      type: String,
      enum: ["Active", "On Leave", "Suspended", "Terminated"],
      default: "Active",
    },
    availabilityStatus: {
      type: String,
      enum: driverAvailabilityStatuses,
      default: "Available",
    },
    verificationStatus: {
      type: String,
      enum: ["Pending", "Verified", "Rejected"],
      default: "Pending",
    },
    verificationNotes: { type: String, trim: true },
    verifiedBy: { type: objectId, default: null },
    portalEnabled: { type: Boolean, default: false },
    portalPinHash: { type: String, default: null },
    portalShiftActive: { type: Boolean, default: false },
    portalShiftTripId: { type: objectId, default: null },
  },
  [
    { keys: { ownerProfileId: 1, availabilityStatus: 1 } },
    {
      keys: { ownerProfileId: 1, licenceNumber: 1 },
      options: {
        name: "uniq_owner_driver_licence",
        unique: true,
        partialFilterExpression: { licenceNumber: { $type: "string" } },
      },
    },
    { keys: { ownerProfileId: 1, contactNumber: 1 } },
  ],
);

export const OwnerDriverAssignment = model(
  "OwnerDriverAssignment",
  {
    tripId: objectId,
    ownerProfileId: { type: objectId, required: true },
    driverId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    operatorId: { type: objectId, default: null },
    startDate: { type: String, required: true },
    endDate: { type: String, default: null },
    dutyShift: { type: String, trim: true },
    status: {
      type: String,
      enum: ["Scheduled", "Active", "Completed", "Cancelled"],
      default: "Active",
    },
    notes: { type: String, trim: true },
    createdBy: { type: objectId },
  },
  [
    { keys: { ownerProfileId: 1, driverId: 1, status: 1 } },
    { keys: { ownerProfileId: 1, vehicleId: 1, startDate: 1 } },
  ],
);

export const OwnerStaffAttendance = model(
  "OwnerStaffAttendance",
  {
    ownerProfileId: { type: objectId, required: true },
    staffId: { type: objectId, required: true },
    vehicleId: { type: objectId, default: null },
    attendanceDate: { type: String, required: true },
    status: {
      type: String,
      enum: ["Present", "Absent", "Half Day", "On Leave", "Off Duty"],
      required: true,
    },
    shiftHours: { type: Number, min: 0, max: 24, default: 8 },
    leaveType: { type: String, trim: true },
    notes: { type: String, trim: true },
  },
  [
    {
      keys: { ownerProfileId: 1, staffId: 1, attendanceDate: 1 },
      options: { name: "uniq_staff_attendance_day", unique: true },
    },
  ],
);

export const OwnerStaffSalaryRecord = model(
  "OwnerStaffSalaryRecord",
  {
    ownerProfileId: { type: objectId, required: true },
    staffId: { type: objectId, required: true },
    vehicleId: { type: objectId, default: null },
    salaryMonth: { type: String, required: true },
    baseAmountPaise: { type: Number, min: 0, required: true },
    allowancesPaise: { type: Number, min: 0, default: 0 },
    deductionsPaise: { type: Number, min: 0, default: 0 },
    netPayablePaise: { type: Number, min: 0, required: true },
    paidPaise: { type: Number, min: 0, default: 0 },
    paymentStatus: {
      type: String,
      enum: ["Pending", "Partially Paid", "Paid"],
      default: "Pending",
    },
    paidAt: { type: Date, default: null },
    paymentMethod: { type: String, default: "BANK_TRANSFER" },
    referenceNumber: { type: String, trim: true },
    paidBy: { type: String, enum: ["Owner", "Operator"], default: "Owner" },
    notes: { type: String, trim: true },
  },
  [
    { keys: { ownerProfileId: 1, salaryMonth: -1 } },
    { keys: { ownerProfileId: 1, staffId: 1, salaryMonth: 1 } },
  ],
);

export const fuelTypes = [
  "Diesel",
  "Petrol",
  "CNG",
  "LPG",
  "Electric Charging",
  "Hybrid",
  "Other",
] as const;

export const VehicleFuelRecord = model(
  "VehicleFuelRecord",
  {
    ownerProfileId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    driverId: { type: objectId, default: null },
    tripId: { type: objectId, default: null },
    stationName: { type: String, trim: true },
    entryAt: { type: Date, required: true },
    entryDateIst: { type: String, required: true },
    fuelType: { type: String, enum: fuelTypes, required: true },
    quantity: { type: Number, required: true, min: 0.01 },
    unit: { type: String, enum: ["L", "kg", "kWh", "units"], default: "L" },
    unitPricePaise: { type: Number, required: true, min: 0 },
    totalCostPaise: { type: Number, required: true, min: 0 },
    odometerKm: { type: Number, required: true, min: 0 },
    fullTank: { type: Boolean, default: true },
    paymentMethod: {
      type: String,
      enum: ["Cash", "Card", "UPI", "Fleet Card", "Fuel Credit", "Other"],
      default: "UPI",
    },
    paidBy: { type: String, enum: ["Owner", "Operator"], default: "Owner" },
    receiptNumber: { type: String, trim: true },
    receiptAttachmentId: { type: objectId, default: null },
    anomalyFlagged: { type: Boolean, default: false },
    anomalyReason: { type: String, trim: true },
    enteredBy: { type: objectId },
    notes: { type: String, trim: true },
  },
  [
    { keys: { ownerProfileId: 1, vehicleId: 1, entryAt: -1 } },
    { keys: { ownerProfileId: 1, entryDateIst: -1 } },
  ],
);

export const VehicleTyreRecord = model(
  "VehicleTyreRecord",
  {
    ownerProfileId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    brand: { type: String, required: true, trim: true },
    size: { type: String, required: true, trim: true },
    serialNumber: { type: String, required: true, trim: true },
    installationPosition: { type: String, required: true, trim: true },
    installationDate: { type: String, required: true },
    installationOdometerKm: { type: Number, min: 0, default: 0 },
    purchaseCostPaise: { type: Number, min: 0, default: 0 },
    warrantyExpiryDate: { type: String, default: null },
    lastInspectionDate: { type: String, default: null },
    condition: {
      type: String,
      enum: ["Unknown", "Good", "Wear Monitor", "Replace Soon", "Replaced"],
      default: "Unknown",
    },
    replacementDate: { type: String, default: null },
    replacementReason: { type: String, trim: true },
    paidBy: { type: String, enum: ["Owner", "Operator"], default: "Owner" },
    notes: { type: String, trim: true },
  },
  [{ keys: { ownerProfileId: 1, vehicleId: 1, condition: 1 } }],
);

const batteryReplacementSchema = new Schema(
  {
    replacedDate: String,
    previousSerialNumber: String,
    reason: String,
  },
  { _id: false, strict: "throw", versionKey: false },
);

export const VehicleBatteryRecord = model(
  "VehicleBatteryRecord",
  {
    ownerProfileId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    batteryType: { type: String, enum: ["Lead-Acid", "AGM", "EV High-Voltage", "Auxiliary", "Other"], default: "Lead-Acid" },
    brand: { type: String, required: true, trim: true },
    serialNumber: { type: String, required: true, trim: true },
    installationDate: { type: String, required: true },
    purchaseCostPaise: { type: Number, min: 0, default: 0 },
    warrantyExpiryDate: { type: String, default: null },
    lastInspectionDate: { type: String, default: null },
    condition: {
      type: String,
      enum: ["Unknown", "Good", "Weak", "Critical", "Replaced"],
      default: "Unknown",
    },
    replacementHistory: { type: [batteryReplacementSchema], default: [] },
    paidBy: { type: String, enum: ["Owner", "Operator"], default: "Owner" },
    notes: { type: String, trim: true },
  },
  [{ keys: { ownerProfileId: 1, vehicleId: 1, warrantyExpiryDate: 1 } }],
);

export const inspectionResults = [
  "Passed",
  "Failed",
  "Attention Required",
  "Not Applicable",
] as const;

const checklistItemSchema = new Schema(
  {
    category: { type: String, required: true, trim: true },
    result: { type: String, enum: inspectionResults, required: true },
    remarks: { type: String, trim: true },
  },
  { _id: false, strict: "throw", versionKey: false },
);

export const VehicleSafetyInspection = model(
  "VehicleSafetyInspection",
  {
    ownerProfileId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    inspectorId: { type: objectId, default: null },
    inspectorName: { type: String, trim: true },
    inspectionType: { type: String, enum: ["Daily", "Pre-Trip", "Periodic"], default: "Pre-Trip" },
    inspectedAt: { type: Date, default: () => new Date() },
    inspectionDateIst: { type: String, required: true },
    checklistResults: { type: [checklistItemSchema], required: true },
    overallResult: { type: String, enum: inspectionResults, required: true },
    photoAttachmentIds: { type: [objectId], default: [] },
    defectsIdentified: { type: String, trim: true },
    severity: {
      type: String,
      enum: ["None", "Low", "Medium", "High", "Critical"],
      default: "None",
    },
    correctiveAction: { type: String, trim: true },
    dispatchBlocked: { type: Boolean, default: false },
    approvalStatus: {
      type: String,
      enum: ["Approved", "Pending Review", "Dispatch Restricted", "Resolved"],
      default: "Approved",
    },
    notes: { type: String, trim: true },
  },
  [
    { keys: { ownerProfileId: 1, vehicleId: 1, inspectedAt: -1 } },
    { keys: { ownerProfileId: 1, dispatchBlocked: 1 } },
  ],
);
