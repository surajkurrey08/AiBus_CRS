import { z } from "zod";
import { dateOnly, id } from "../../../validators/common.schemas.js";
import {
  emergencyCategories,
  emergencyStatuses,
  insuranceClaimStatuses,
  mechanicAssistanceStatuses,
  serviceProviderCategories,
  towingStatuses,
  trackingSources,
} from "../models/owner-phase3.model.js";

export const registerTrackingDeviceSchema = z
  .object({
    vehicleId: id,
    providerType: z.enum(trackingSources),
    providerName: z.string().trim().max(80).optional(),
    deviceId: z.string().trim().min(3).max(80),
    freshnessThresholdSeconds: z.coerce.number().int().min(15).max(3600).default(120),
    locationRetentionDays: z.coerce.number().int().min(1).max(365).default(30),
  })
  .strict();

export const gpsIngestEventSchema = z
  .object({
    deviceId: z.string().trim().min(3).max(80),
    latitude: z.coerce.number().min(-90).max(90),
    longitude: z.coerce.number().min(-180).max(180),
    speedKmh: z.coerce.number().min(0).max(300).default(0),
    heading: z.coerce.number().min(0).max(360).default(0),
    accuracyMeters: z.coerce.number().min(0).max(10000).default(10),
    deviceTimestamp: z.string().datetime(),
    ignitionOn: z.boolean().nullable().optional(),
    batteryPercent: z.coerce.number().min(0).max(100).nullable().optional(),
    tripId: id.optional(),
    driverId: id.optional(),
    locationSource: z.enum(trackingSources).default("GPS Hardware"),
  })
  .strict();

export const createSosIncidentSchema = z
  .object({
    vehicleId: id,
    tripId: id.nullable().optional(),
    driverId: id.nullable().optional(),
    incidentType: z.enum(emergencyCategories),
    severity: z.enum(["Low", "Medium", "High", "Critical"]),
    description: z.string().trim().min(4).max(1000),
    latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
    longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
    accuracyMeters: z.coerce.number().min(0).nullable().optional(),
    manualAddress: z.string().trim().max(240).optional(),
    passengerCount: z.coerce.number().int().min(0).max(150).default(0),
    passengersRequiringAssistance: z.coerce.number().int().min(0).max(150).default(0),
    photoAttachmentIds: z.array(id).max(8).default([]),
    assistanceRequired: z
      .object({
        mechanic: z.boolean().default(false),
        towing: z.boolean().default(false),
        replacement: z.boolean().default(false),
        medicalOrPolice: z.boolean().default(false),
      })
      .strict()
      .optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  })
  .strict();

export const updateIncidentStatusSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    status: z.enum(emergencyStatuses),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const createBreakdownSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    incidentId: id.optional(),
    vehicleId: id,
    tripId: id.nullable().optional(),
    driverId: id.nullable().optional(),
    location: z.string().trim().min(3).max(240),
    category: z.enum(emergencyCategories).default("Mechanical Breakdown"),
    problemDescription: z.string().trim().min(4).max(800),
    mobilityStatus: z
      .enum(["Driveable", "Immobilized", "Towing Required"])
      .default("Immobilized"),
    passengerCount: z.coerce.number().int().min(0).max(150).default(0),
    mechanicRequired: z.boolean().default(true),
    towingRequired: z.boolean().default(false),
    replacementRequired: z.boolean().default(false),
    expectedRepairDurationMinutes: z.coerce.number().int().min(0).default(60),
    repairCostPaise: z.coerce.number().int().min(0).default(0),
    paidBy: z.enum(["Owner", "Operator"]).default("Owner"),
    photoAttachmentIds: z.array(id).max(8).default([]),
    invoiceAttachmentId: id.nullable().optional(),
    severity: z.enum(["Low", "Medium", "High", "Critical"]).default("High"),
  })
  .strict();

export const updateBreakdownSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    resolutionStatus: z
      .enum(["Open", "In Progress", "Resolved", "Closed", "Cancelled"])
      .optional(),
    repairDetails: z.string().trim().max(500).optional(),
    repairCostPaise: z.coerce.number().int().min(0).optional(),
    actualRepairDurationMinutes: z.coerce.number().int().min(0).optional(),
    paidBy: z.enum(["Owner", "Operator"]).optional(),
    invoiceAttachmentId: id.nullable().optional(),
  })
  .strict();

export const createServiceProviderSchema = z
  .object({
    businessName: z.string().trim().min(2).max(140),
    category: z.enum(serviceProviderCategories),
    contactPerson: z.string().trim().max(100).optional(),
    contactNumber: z.string().trim().min(5).max(24),
    alternateContact: z.string().trim().max(24).optional(),
    address: z.string().trim().min(3).max(240),
    city: z.string().trim().min(2).max(80),
    state: z.string().trim().max(80).optional(),
    serviceAreas: z.array(z.string().trim().max(60)).max(20).default([]),
    latitude: z.coerce.number().min(-90).max(90),
    longitude: z.coerce.number().min(-180).max(180),
    operatingHours: z.string().trim().max(80).default("24x7"),
    supportedVehicleCategories: z.array(z.string().trim().max(60)).max(20).default([]),
    capabilities: z.array(z.string().trim().max(60)).max(20).default([]),
    availabilityStatus: z
      .enum(["Unconfirmed", "Available", "Busy", "Unavailable"])
      .default("Unconfirmed"),
    baseChargePaise: z.coerce.number().int().min(0).default(0),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const createMechanicAssistanceSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    incidentId: id,
    providerId: id.nullable().optional(),
    mechanicName: z.string().trim().min(2).max(120),
    mechanicPhone: z.string().trim().max(24).optional(),
    diagnosis: z.string().trim().max(400).optional(),
    labourPaise: z.coerce.number().int().min(0).default(0),
    sparePartsPaise: z.coerce.number().int().min(0).default(0),
    paidBy: z.enum(["Owner", "Operator"]).default("Owner"),
  })
  .strict();

export const updateMechanicAssistanceSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    status: z.enum(mechanicAssistanceStatuses).optional(),
    confirmedByProvider: z.boolean().optional(),
    confirmationNotes: z.string().trim().max(240).optional(),
    diagnosis: z.string().trim().max(400).optional(),
    repairProgress: z.string().trim().max(400).optional(),
    labourPaise: z.coerce.number().int().min(0).optional(),
    sparePartsPaise: z.coerce.number().int().min(0).optional(),
    finalCostPaise: z.coerce.number().int().min(0).optional(),
    paidBy: z.enum(["Owner", "Operator"]).optional(),
    invoiceAttachmentId: id.nullable().optional(),
    completionNotes: z.string().trim().max(400).optional(),
  })
  .strict();

export const createTowingRequestSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    incidentId: id,
    providerId: id.nullable().optional(),
    towingProviderName: z.string().trim().min(2).max(140),
    towingPhone: z.string().trim().max(24).optional(),
    pickupLocation: z.string().trim().min(3).max(240),
    destinationGarage: z.string().trim().min(3).max(240),
    towingRequirements: z.string().trim().max(240).optional(),
    estimatedPaise: z.coerce.number().int().min(0).default(0),
    paidBy: z.enum(["Owner", "Operator"]).default("Owner"),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const updateTowingRequestSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    status: z.enum(towingStatuses).optional(),
    confirmedByProvider: z.boolean().optional(),
    finalPaise: z.coerce.number().int().min(0).optional(),
    paidBy: z.enum(["Owner", "Operator"]).optional(),
    invoiceAttachmentId: id.nullable().optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const createReplacementRequestSchema = z
  .object({
    reservationStartsAt: z.string().datetime().optional(),
    reservationEndsAt: z.string().datetime().optional(),
    incidentId: id,
    originalTripId: id.nullable().optional(),
    transferLocation: z.string().trim().min(3).max(240),
    passengerCount: z.coerce.number().int().min(0).max(150).default(0),
    requiredCapacity: z.coerce.number().int().min(1).max(150),
    additionalCostPaise: z.coerce.number().int().min(0).default(0),
    paidBy: z.enum(["Owner", "Operator"]).default("Owner"),
    allocationPlanNotes: z.string().trim().max(400).optional(),
    idempotencyKey: z.string().trim().max(120).optional(),
  })
  .strict();

export const approveReplacementSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    replacementVehicleId: id,
    assignedDriverId: id.nullable().optional(),
    ownerApproved: z.boolean().default(true),
    operatorApproved: z.boolean().default(false),
    additionalCostPaise: z.coerce.number().int().min(0).optional(),
    allocationPlanNotes: z.string().trim().max(400).optional(),
  })
  .strict();

export const createAccidentSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    incidentId: id.optional(),
    vehicleId: id,
    tripId: id.nullable().optional(),
    driverId: id.nullable().optional(),
    location: z.string().trim().min(3).max(240),
    description: z.string().trim().min(4).max(1000),
    vehicleDamageDescription: z.string().trim().max(600).optional(),
    emergencyServicesContacted: z.boolean().default(false),
    policeReportRef: z.string().trim().max(100).optional(),
    photoAttachmentIds: z.array(id).max(10).default([]),
    witnessDetails: z.string().trim().max(400).optional(),
    insurancePolicyId: id.nullable().optional(),
    repairEstimatePaise: z.coerce.number().int().min(0).default(0),
    severity: z.enum(["Low", "Medium", "High", "Critical"]).default("Critical"),
  })
  .strict();

export const createInsuranceClaimSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    vehicleId: id,
    policyId: id,
    incidentId: id.nullable().optional(),
    accidentId: id.nullable().optional(),
    claimReferenceNumber: z.string().trim().min(3).max(80),
    claimType: z
      .enum(["Accident Damage", "Theft", "Third-Party Liability", "Natural Calamity", "Other"])
      .default("Accident Damage"),
    submissionDate: dateOnly,
    claimAmountPaise: z.coerce.number().int().min(0),
    repairEstimatePaise: z.coerce.number().int().min(0).default(0),
    surveyorName: z.string().trim().max(100).optional(),
    surveyorContact: z.string().trim().max(24).optional(),
    documentAttachmentIds: z.array(id).max(10).default([]),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

export const updateInsuranceClaimSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    status: z.enum(insuranceClaimStatuses).optional(),
    approvedAmountPaise: z.coerce.number().int().min(0).optional(),
    rejectedAmountPaise: z.coerce.number().int().min(0).optional(),
    settlementAmountPaise: z.coerce.number().int().min(0).optional(),
    settlementDate: dateOnly.nullable().optional(),
    surveyorName: z.string().trim().max(100).optional(),
    surveyorContact: z.string().trim().max(24).optional(),
    finalInvoiceAttachmentId: id.nullable().optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

export const escalationConfigSchema = z
  .object({
    acknowledgeWithinMinutes: z.coerce.number().int().min(1).max(1440).default(15),
    severities: z.array(z.enum(["Low", "Medium", "High", "Critical"])).min(1).default(["High", "Critical"]),
    assistanceTimeoutMinutes: z.number().int().min(1).max(1440).default(30),
    replacementDelayMinutes: z.number().int().min(1).max(1440).default(60),
    unresolvedCriticalMinutes: z.number().int().min(1).max(1440).default(120),
    notificationMaxAttempts: z.number().int().min(1).max(10).default(5),
    notificationRetryBaseMs: z.number().int().min(1000).max(3600000).default(30000),
    escalateToAdmin: z.boolean().default(true),
    channels: z
      .object({
        inApp: z.boolean(),
        email: z.boolean(),
        sms: z.boolean(),
        whatsapp: z.boolean(),
      })
      .strict(),
    active: z.boolean().default(true),
  })
  .strict();

export const emergencyReportQuerySchema = z
  .object({
    reportType: z
      .enum([
        "location-history",
        "emergency-incidents",
        "sos-history",
        "vehicle-breakdown",
        "mechanic-assistance",
        "towing-assistance",
        "replacement-vehicles",
        "passenger-transfers",
        "accident-history",
        "insurance-claims",
        "vehicle-downtime",
        "emergency-expenses",
        "response-times",
        "resolution-times",
        "provider-performance",
      ])
      .default("emergency-incidents"),
    preset: z
      .enum(["today", "yesterday", "last7", "thisMonth", "lastMonth", "custom"])
      .default("thisMonth"),
    from: dateOnly.optional(),
    to: dateOnly.optional(),
    vehicleId: id.optional(),
    operatorId: id.optional(),
    incidentType: z.string().optional(),
    severity: z.string().optional(),
    status: z.string().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
