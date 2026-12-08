import { z } from "zod";
import { dateOnly, id } from "../../../validators/common.schemas.js";
import { ownerPassword } from "../../../validators/account-input.schemas.js";
import { ownerPermissionsList } from "../models/owner-profile.model.js";

export const ownerDashboardQuerySchema = z
  .object({
    preset: z
      .enum(["today", "yesterday", "last7", "thisMonth", "lastMonth", "custom"])
      .default("thisMonth"),
    from: dateOnly.optional(),
    to: dateOnly.optional(),
    vehicleId: id.optional(),
    operatorId: id.optional(),
  })
  .strict()
  .refine((v) => !v.from || !v.to || v.from <= v.to, "Start date must precede end date");

export const ownerVehicleCategories = [
  "Sedan",
  "Hatchback",
  "SUV",
  "MUV",
  "Luxury Car",
  "Tempo Traveller",
  "Mini Bus",
  "Seater Bus",
  "Sleeper Bus",
  "AC Bus",
  "Non-AC Bus",
  "Electric Vehicle",
  "Other",
  "4-Passenger Sedan",
  "7-Passenger MUV",
  "4-Passenger Hatchback",
  "6-Passenger SUV",
  "Custom Car",
  "Bus",
] as const;

export const ownerVehicleStatuses = [
  "Active",
  "Inactive",
  "Available",
  "Assigned",
  "On Trip",
  "Under Maintenance",
  "Breakdown",
] as const;

export const ownerVehiclesQuerySchema = z
  .object({
    search: z.string().trim().max(100).default(""),
    category: z.string().trim().max(60).optional(),
    status: z.string().trim().max(40).optional(),
    operatorId: id.optional(),
    sortBy: z.enum(["registration", "category", "capacity", "status", "createdAt"]).default("createdAt"),
    sortDir: z.enum(["asc", "desc"]).default("desc"),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export const ownerVehicleSubmissionSchema = z
  .object({
    action: z.enum(["CREATE", "UPDATE"]).default("CREATE"),
    vehicleId: id.optional(),
    operatorId: id.optional(),
    registrationNumber: z.string().trim().min(4).max(24),
    vehicleName: z.string().trim().min(1).max(120).optional(),
    make: z.string().trim().min(1).max(80),
    model: z.string().trim().min(1).max(80),
    vehicleCategory: z.enum(ownerVehicleCategories),
    year: z.coerce.number().int().min(1980).max(2040).default(() => new Date().getFullYear()),
    seatingCapacity: z.coerce.number().int().min(1).max(100),
    fuelType: z.enum(["Petrol", "Diesel", "CNG", "Electric", "Hybrid", "Other"]).default("Diesel"),
    panoramaUrl: z.string().url().max(1000).refine(v => new URL(v).protocol === "https:", "Use an HTTPS panorama URL").nullable().optional(),
    images: z.array(z.string().trim().url().max(500)).max(8).optional(),
    registrationDate: dateOnly.optional(),
    assignedDriverName: z.string().trim().max(100).optional(),
    assignedDriverPhone: z.string().trim().max(20).optional(),
    status: z.enum(ownerVehicleStatuses).default("Active"),
    color: z.string().trim().max(40).optional(),
  })
  .strict();

export const ownerBookingsQuerySchema = z
  .object({
    category: z
      .enum(["all", "today", "upcoming", "confirmed", "completed", "cancelled", "refunds", "history"])
      .default("all"),
    bookingFrom: dateOnly.optional(),
    bookingTo: dateOnly.optional(),
    journeyFrom: dateOnly.optional(),
    journeyTo: dateOnly.optional(),
    vehicleId: id.optional(),
    vehicleCategory: z.string().trim().max(60).optional(),
    operatorId: id.optional(),
    routeId: id.optional(),
    source: z.enum(["operator", "agent", "customer", "external"]).optional(),
    status: z.string().trim().max(40).optional(),
    paymentStatus: z.string().trim().max(40).optional(),
    search: z.string().trim().max(100).default(""),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export const ownerTripsQuerySchema = z
  .object({
    from: dateOnly.optional(),
    to: dateOnly.optional(),
    vehicleId: id.optional(),
    operatorId: id.optional(),
    status: z.string().trim().max(40).optional(),
    search: z.string().trim().max(100).default(""),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export const ownerFinanceQuerySchema = z
  .object({
    from: dateOnly.optional(),
    to: dateOnly.optional(),
    vehicleId: id.optional(),
    operatorId: id.optional(),
    routeId: id.optional(),
    source: z.enum(["operator", "agent", "customer", "external"]).optional(),
  })
  .strict();

export const ownerSettlementsQuerySchema = z
  .object({
    status: z.enum(["Pending", "Processing", "Partially Paid", "Paid", "Failed", "Disputed"]).optional(),
    operatorId: id.optional(),
    from: dateOnly.optional(),
    to: dateOnly.optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export const ownerReportsQuerySchema = z
  .object({
    reportType: z
      .enum([
        "daily-booking",
        "monthly-booking",
        "historical-booking",
        "vehicle-sales",
        "operator-revenue",
        "route-revenue",
        "cancellation",
        "refund",
        "payment",
        "settlement",
        "occupancy",
      ])
      .default("daily-booking"),
    from: dateOnly.optional(),
    to: dateOnly.optional(),
    month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
    vehicleId: id.optional(),
    operatorId: id.optional(),
    search: z.string().trim().max(100).default(""),
    sortDir: z.enum(["asc", "desc"]).default("desc"),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export const ownerReportExportQuerySchema = ownerReportsQuerySchema.extend({
  format: z.enum(["xlsx", "csv", "pdf"]).default("xlsx"),
});

export const ownerProfileUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().max(24).optional(),
    companyName: z.string().trim().max(120).optional(),
    address: z.string().trim().max(240).optional(),
    city: z.string().trim().max(80).optional(),
    state: z.string().trim().max(80).optional(),
    panNumber: z.string().trim().max(20).optional(),
    gstNumber: z.string().trim().max(20).optional(),
    bankDetails: z
      .object({
        accountHolderName: z.string().trim().max(120).optional(),
        bankName: z.string().trim().max(120).optional(),
        accountNumberMasked: z.string().trim().max(32).optional(),
        ifscCode: z.string().trim().max(20).optional(),
        upiId: z.string().trim().max(100).optional(),
      })
      .strict()
      .optional(),
    preferences: z
      .object({
        emailNotifications: z.boolean().optional(),
        bookingAlerts: z.boolean().optional(),
        settlementAlerts: z.boolean().optional(),
        defaultDateRange: z
          .enum(["today", "yesterday", "last7", "thisMonth", "lastMonth"])
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const ownerSupportTicketSchema = z
  .object({
    subject: z.string().trim().min(3).max(140),
    category: z.enum(["Vehicle", "Bookings", "Settlements", "Account", "Other"]).default("Other"),
    message: z.string().trim().min(5).max(2000),
  })
  .strict();

export const adminCreateOwnerSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
    password: ownerPassword,
    phone: z.string().trim().max(24).optional(),
    companyName: z.string().trim().max(120).optional(),
    address: z.string().trim().max(240).optional(),
    city: z.string().trim().max(80).optional(),
    state: z.string().trim().max(80).optional(),
    verificationStatus: z.enum(["Pending", "Verified", "Rejected"]).default("Verified"),
    status: z.enum(["Active", "Inactive", "Suspended"]).default("Active"),
    permissions: z.array(z.enum(ownerPermissionsList)).optional(),
    reason: z.string().trim().min(3).max(240),
    adminPassword: z.string().min(1).max(128).optional(),
  })
  .strict();

export const adminUpdateOwnerSchema = z
  .object({
    status: z.enum(["Active", "Inactive", "Suspended"]).optional(),
    verificationStatus: z.enum(["Pending", "Verified", "Rejected"]).optional(),
    verificationReason: z.string().trim().max(240).optional(),
    permissions: z.array(z.enum(ownerPermissionsList)).optional(),
    reason: z.string().trim().min(3).max(240),
  })
  .strict();

export const adminAssignVehicleSchema = z
  .object({
    vehicleId: id,
    vehicleKind: z.enum(["Car", "Bus"]).default("Car"),
    operatorId: id,
    startDate: dateOnly.optional(),
    endDate: dateOnly.optional(),
    agreementId: id.optional(),
    notes: z.string().trim().max(240).optional(),
    reason: z.string().trim().min(3).max(240),
  })
  .strict();

export const adminAgreementSchema = z
  .object({
    operatorId: id,
    vehicleId: id.nullable().optional(),
    modelType: z.enum(["FIXED_RENTAL", "REVENUE_SHARE", "PER_TRIP", "COMMISSION"]),
    ownerShareBps: z.coerce.number().int().min(0).max(10000).default(0),
    operatorCommissionBps: z.coerce.number().int().min(0).max(10000).default(0),
    platformFeeBps: z.coerce.number().int().min(0).max(10000).default(0),
    taxRateBps: z.coerce.number().int().min(0).max(10000).default(0),
    fixedRentalPaise: z.coerce.number().int().min(0).default(0),
    rentalPeriod: z.enum(["DAILY", "MONTHLY", "PER_ASSIGNMENT"]).default("MONTHLY"),
    perTripPaise: z.coerce.number().int().min(0).default(0),
    effectiveFrom: dateOnly.optional(),
    effectiveTo: dateOnly.nullable().optional(),
    status: z.enum(["Active", "Inactive"]).default("Active"),
    notes: z.string().trim().max(240).optional(),
    reason: z.string().trim().min(3).max(240),
  })
  .strict();

export const adminCreateSettlementSchema = z
  .object({
    operatorId: id,
    periodFrom: dateOnly,
    periodTo: dateOnly,
    vehicleIds: z.array(id).optional(),
    paidPaise: z.coerce.number().int().min(0).default(0),
    paymentMethod: z.enum(["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "ADJUSTMENT", "PENDING"]).default("PENDING"),
    transactionReference: z.string().trim().max(120).optional(),
    status: z.enum(["Pending", "Processing", "Partially Paid", "Paid", "Failed", "Disputed"]).default("Pending"),
    notes: z.string().trim().max(240).optional(),
    reason: z.string().trim().min(3).max(240),
  })
  .strict();

export const adminUpdateSettlementSchema = z
  .object({
    status: z.enum(["Pending", "Processing", "Partially Paid", "Paid", "Failed", "Disputed"]).optional(),
    paidPaise: z.coerce.number().int().min(0).optional(),
    paymentMethod: z.enum(["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "ADJUSTMENT", "PENDING"]).optional(),
    transactionReference: z.string().trim().max(120).optional(),
    notes: z.string().trim().max(240).optional(),
    reason: z.string().trim().min(3).max(240),
  })
  .strict();
