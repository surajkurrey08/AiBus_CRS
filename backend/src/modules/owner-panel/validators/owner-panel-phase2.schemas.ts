import { z } from "zod";
import { dateOnly, id } from "../../../validators/common.schemas.js";
import {
  insuranceTypes,
  maintenanceCategories,
  maintenanceStatuses,
  vehicleDocumentTypes,
} from "../models/owner-fleet.model.js";
import {
  driverAvailabilityStatuses,
  fuelTypes,
  inspectionResults,
  ownerStaffRoles,
} from "../models/owner-operations.model.js";
import {
  expenseCategories,
  reminderEventTypes,
} from "../models/owner-finance-compliance.model.js";

export const createMaintenanceSchema = z
  .object({
    vehicleId: id,
    category: z.enum(maintenanceCategories),
    customCategory: z.string().trim().max(80).optional(),
    problemDescription: z.string().trim().min(3).max(500),
    serviceDate: dateOnly,
    odometerKm: z.coerce.number().min(0).default(0),
    nextServiceDate: dateOnly.nullable().optional(),
    nextServiceOdometerKm: z.coerce.number().min(0).nullable().optional(),
    garageName: z.string().trim().max(120).optional(),
    mechanicName: z.string().trim().max(100).optional(),
    mechanicPhone: z.string().trim().max(24).optional(),
    sparePartsUsed: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(100),
          quantity: z.coerce.number().min(0).default(1),
          costPaise: z.coerce.number().int().min(0).default(0),
        }),
      )
      .max(30)
      .default([]),
    sparePartsCostPaise: z.coerce.number().int().min(0).default(0),
    labourCostPaise: z.coerce.number().int().min(0).default(0),
    taxAmountPaise: z.coerce.number().int().min(0).default(0),
    paidBy: z.enum(["Owner", "Operator"]).default("Owner"),
    invoiceNumber: z.string().trim().max(80).optional(),
    invoiceAttachmentId: id.nullable().optional(),
    beforePhotoIds: z.array(id).max(6).default([]),
    afterPhotoIds: z.array(id).max(6).default([]),
    expectedCompletionDate: dateOnly.nullable().optional(),
    actualCompletionDate: dateOnly.nullable().optional(),
    downtimeHours: z.coerce.number().min(0).max(5000).default(0),
    makesVehicleUnavailable: z.boolean().default(false),
    status: z.enum(maintenanceStatuses).default("Scheduled"),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

export const updateMaintenanceSchema = createMaintenanceSchema.partial().strict();

export const maintenanceScheduleSchema = z
  .object({
    vehicleId: id,
    category: z.enum(maintenanceCategories),
    title: z.string().trim().min(2).max(140),
    intervalDays: z.coerce.number().int().min(1).nullable().optional(),
    intervalKm: z.coerce.number().int().min(100).nullable().optional(),
    lastServiceDate: dateOnly.nullable().optional(),
    lastServiceOdometerKm: z.coerce.number().min(0).default(0),
    nextDueDate: dateOnly.nullable().optional(),
    nextDueOdometerKm: z.coerce.number().min(0).nullable().optional(),
    active: z.boolean().default(true),
    notes: z.string().trim().max(240).optional(),
  })
  .strict()
  .refine(
    (v) => Boolean(v.intervalDays || v.intervalKm || v.nextDueDate || v.nextDueOdometerKm),
    "Configure at least a date or odometer service interval",
  );

export const vehicleDocumentCreateSchema = z
  .object({
    documentType: z.enum(vehicleDocumentTypes),
    customTypeName: z.string().trim().max(100).optional(),
    requiredForVehicle: z.boolean().default(true),
    applicableState: z.string().trim().max(60).optional(),
    permitScope: z.string().trim().max(60).optional(),
    documentNumber: z.string().trim().max(100).optional(),
    issuingAuthority: z.string().trim().max(120).optional(),
    issueDate: dateOnly.nullable().optional(),
    expiryDate: dateOnly.nullable().optional(),
    renewalDate: dateOnly.nullable().optional(),
    attachmentId: id.nullable().optional(),
    notApplicable: z.boolean().default(false),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

export const renewVehicleDocumentSchema = z
  .object({
    documentNumber: z.string().trim().max(100).optional(),
    issuingAuthority: z.string().trim().max(120).optional(),
    issueDate: dateOnly.nullable().optional(),
    expiryDate: dateOnly.nullable().optional(),
    renewalDate: dateOnly.nullable().optional(),
    attachmentId: id.nullable().optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

export const insurancePolicySchema = z
  .object({
    vehicleId: id,
    insuranceCompany: z.string().trim().min(2).max(120),
    policyNumber: z.string().trim().min(3).max(80),
    insuranceType: z.enum(insuranceTypes),
    customCoverageType: z.string().trim().max(80).optional(),
    startDate: dateOnly,
    expiryDate: dateOnly,
    premiumPaise: z.coerce.number().int().min(0),
    taxAmountPaise: z.coerce.number().int().min(0).default(0),
    idvPaise: z.coerce.number().int().min(0).default(0),
    coverageSummary: z.string().trim().max(400).optional(),
    agentName: z.string().trim().max(100).optional(),
    agentContact: z.string().trim().max(24).optional(),
    helpline: z.string().trim().max(40).optional(),
    policyAttachmentId: id.nullable().optional(),
    paymentReceiptAttachmentId: id.nullable().optional(),
    paidBy: z.enum(["Owner", "Operator"]).default("Owner"),
    previousPolicyId: id.nullable().optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .strict()
  .refine((v) => v.startDate <= v.expiryDate, "Start date must precede expiry date");

export const driverProfileSchema = z
  .object({
    role: z.enum(ownerStaffRoles).default("Driver"),
    customRole: z.string().trim().max(80).optional(),
    fullName: z.string().trim().min(2).max(120),
    photoAttachmentId: id.nullable().optional(),
    contactNumber: z.string().trim().min(6).max(24),
    address: z.string().trim().max(240).optional(),
    emergencyContact: z.string().trim().max(100).optional(),
    licenceNumber: z.string().trim().max(40).optional(),
    licenceCategory: z.string().trim().max(40).optional(),
    licenceIssueDate: dateOnly.nullable().optional(),
    licenceExpiryDate: dateOnly.nullable().optional(),
    licenceAttachmentId: id.nullable().optional(),
    badgeNumber: z.string().trim().max(40).optional(),
    badgeExpiryDate: dateOnly.nullable().optional(),
    experienceYears: z.coerce.number().min(0).max(70).default(0),
    joiningDate: dateOnly.nullable().optional(),
    salaryType: z.enum(["Monthly", "Daily", "Per Trip", "Fixed"]).default("Monthly"),
    salaryAmountPaise: z.coerce.number().int().min(0).default(0),
    employmentStatus: z
      .enum(["Active", "On Leave", "Suspended", "Terminated"])
      .default("Active"),
    availabilityStatus: z.enum(driverAvailabilityStatuses).default("Available"),
  })
  .strict();

export const driverAssignmentSchema = z
  .object({
    driverId: id,
    vehicleId: id,
    operatorId: id.nullable().optional(),
    startDate: dateOnly,
    endDate: dateOnly.nullable().optional(),
    dutyShift: z.string().trim().max(60).optional(),
    status: z.enum(["Scheduled", "Active", "Completed", "Cancelled"]).default("Active"),
    notes: z.string().trim().max(240).optional(),
  })
  .strict()
  .refine((v) => !v.endDate || v.startDate <= v.endDate, "End date must follow start date");

export const staffAttendanceSchema = z
  .object({
    staffId: id,
    vehicleId: id.nullable().optional(),
    attendanceDate: dateOnly,
    status: z.enum(["Present", "Absent", "Half Day", "On Leave", "Off Duty"]),
    shiftHours: z.coerce.number().min(0).max(24).default(8),
    leaveType: z.string().trim().max(60).optional(),
    notes: z.string().trim().max(240).optional(),
  })
  .strict();

export const staffSalarySchema = z
  .object({
    staffId: id,
    vehicleId: id.nullable().optional(),
    salaryMonth: z.string().regex(/^\d{4}-\d{2}$/),
    baseAmountPaise: z.coerce.number().int().min(0),
    allowancesPaise: z.coerce.number().int().min(0).default(0),
    deductionsPaise: z.coerce.number().int().min(0).default(0),
    paidPaise: z.coerce.number().int().min(0).default(0),
    paymentMethod: z.string().trim().max(40).default("BANK_TRANSFER"),
    referenceNumber: z.string().trim().max(100).optional(),
    paidBy: z.enum(["Owner", "Operator"]).default("Owner"),
    notes: z.string().trim().max(240).optional(),
  })
  .strict();

export const fuelRecordSchema = z
  .object({
    vehicleId: id,
    driverId: id.nullable().optional(),
    tripId: id.nullable().optional(),
    stationName: z.string().trim().max(120).optional(),
    entryDateIst: dateOnly.optional(),
    fuelType: z.enum(fuelTypes),
    quantity: z.coerce.number().positive(),
    unit: z.enum(["L", "kg", "kWh", "units"]).default("L"),
    unitPricePaise: z.coerce.number().int().min(0),
    totalCostPaise: z.coerce.number().int().min(0).optional(),
    odometerKm: z.coerce.number().min(0),
    fullTank: z.boolean().default(true),
    paymentMethod: z
      .enum(["Cash", "Card", "UPI", "Fleet Card", "Fuel Credit", "Other"])
      .default("UPI"),
    paidBy: z.enum(["Owner", "Operator"]).default("Owner"),
    receiptNumber: z.string().trim().max(80).optional(),
    receiptAttachmentId: id.nullable().optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const tyreRecordSchema = z
  .object({
    vehicleId: id,
    brand: z.string().trim().min(1).max(80),
    size: z.string().trim().min(1).max(40),
    serialNumber: z.string().trim().min(1).max(80),
    installationPosition: z.string().trim().min(1).max(60),
    installationDate: dateOnly,
    installationOdometerKm: z.coerce.number().min(0).default(0),
    purchaseCostPaise: z.coerce.number().int().min(0).default(0),
    warrantyExpiryDate: dateOnly.nullable().optional(),
    lastInspectionDate: dateOnly.nullable().optional(),
    condition: z
      .enum(["Unknown", "Good", "Wear Monitor", "Replace Soon", "Replaced"])
      .default("Unknown"),
    replacementDate: dateOnly.nullable().optional(),
    replacementReason: z.string().trim().max(200).optional(),
    paidBy: z.enum(["Owner", "Operator"]).default("Owner"),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const batteryRecordSchema = z
  .object({
    vehicleId: id,
    batteryType: z
      .enum(["Lead-Acid", "AGM", "EV High-Voltage", "Auxiliary", "Other"])
      .default("Lead-Acid"),
    brand: z.string().trim().min(1).max(80),
    serialNumber: z.string().trim().min(1).max(80),
    installationDate: dateOnly,
    purchaseCostPaise: z.coerce.number().int().min(0).default(0),
    warrantyExpiryDate: dateOnly.nullable().optional(),
    lastInspectionDate: dateOnly.nullable().optional(),
    condition: z
      .enum(["Unknown", "Good", "Weak", "Critical", "Replaced"])
      .default("Unknown"),
    paidBy: z.enum(["Owner", "Operator"]).default("Owner"),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const safetyInspectionSchema = z
  .object({
    vehicleId: id,
    inspectorId: id.nullable().optional(),
    inspectorName: z.string().trim().max(100).optional(),
    inspectionType: z.enum(["Daily", "Pre-Trip", "Periodic"]).default("Pre-Trip"),
    inspectionDateIst: dateOnly.optional(),
    checklistResults: z
      .array(
        z.object({
          category: z.string().trim().min(1).max(80),
          result: z.enum(inspectionResults),
          remarks: z.string().trim().max(200).optional(),
        }),
      )
      .min(1)
      .max(40),
    overallResult: z.enum(inspectionResults),
    photoAttachmentIds: z.array(id).max(8).default([]),
    defectsIdentified: z.string().trim().max(500).optional(),
    severity: z.enum(["None", "Low", "Medium", "High", "Critical"]).default("None"),
    correctiveAction: z.string().trim().max(400).optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

export const vehicleExpenseSchema = z
  .object({
    vehicleId: id.nullable().optional(),
    operatorId: id.nullable().optional(),
    category: z.enum(expenseCategories),
    expenseType: z.enum(["Operating", "Financing", "Capital"]).default("Operating"),
    expenseDate: dateOnly,
    amountPaise: z.coerce.number().int().min(0),
    taxAmountPaise: z.coerce.number().int().min(0).default(0),
    paidBy: z.enum(["Owner", "Operator"]).default("Owner"),
    vendorDetails: z.string().trim().max(140).optional(),
    paymentMethod: z
      .enum(["Cash", "UPI", "Bank Transfer", "Card", "FASTag", "Other"])
      .default("Bank Transfer"),
    invoiceNumber: z.string().trim().max(80).optional(),
    invoiceAttachmentId: id.nullable().optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const challanSchema = z
  .object({
    vehicleId: id,
    challanNumber: z.string().trim().min(2).max(80),
    violationDate: dateOnly,
    violationDescription: z.string().trim().min(2).max(300),
    location: z.string().trim().max(140).optional(),
    fineAmountPaise: z.coerce.number().int().min(0),
    dueDate: dateOnly.nullable().optional(),
    paymentStatus: z.enum(["Unpaid", "Paid", "Disputed", "Waived"]).default("Unpaid"),
    paidBy: z.enum(["Owner", "Operator"]).default("Owner"),
    receiptAttachmentId: id.nullable().optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const tollRecordSchema = z
  .object({
    vehicleId: id,
    fastagProvider: z.string().trim().max(80).optional(),
    maskedTagId: z.string().trim().max(40).optional(),
    tollPlaza: z.string().trim().min(2).max(140),
    transactionDate: dateOnly,
    tollAmountPaise: z.coerce.number().int().min(0),
    paidBy: z.enum(["Owner", "Operator"]).default("Owner"),
    receiptAttachmentId: id.nullable().optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const reminderConfigSchema = z
  .object({
    leadDays: z.array(z.coerce.number().int().min(0).max(365)).min(1).max(15),
    channels: z
      .object({
        inApp: z.boolean(),
        email: z.boolean(),
        sms: z.boolean(),
        whatsapp: z.boolean(),
      })
      .strict(),
    timezone: z.string().trim().max(60).default("Asia/Kolkata"),
    enabledEvents: z.array(z.enum(reminderEventTypes)).min(1),
    active: z.boolean().default(true),
  })
  .strict();

export const fleetReportQuerySchema = z
  .object({
    reportType: z
      .enum([
        "fleet-overview",
        "maintenance-history",
        "upcoming-service",
        "document-compliance",
        "document-expiry",
        "insurance-renewal",
        "driver-attendance",
        "driver-salary",
        "driver-licence-expiry",
        "fuel-consumption",
        "vehicle-mileage",
        "tyre-battery",
        "safety-inspection",
        "vehicle-expense",
        "vehicle-profitability",
        "challan-toll",
      ])
      .default("fleet-overview"),
    from: dateOnly.optional(),
    to: dateOnly.optional(),
    vehicleId: id.optional(),
    search: z.string().trim().max(100).default(""),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
