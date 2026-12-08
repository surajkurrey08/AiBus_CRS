import { Schema } from "mongoose";
import { model, objectId } from "../../../models/shared/schema.js";

export const trackingSources = [
  "GPS Hardware",
  "Driver Mobile",
  "Third-Party API",
] as const;

export const VehicleTrackingDevice = model(
  "VehicleTrackingDevice",
  {
    ownerProfileId: { type: objectId, required: true },
    operatorId: objectId,
    vehicleId: { type: objectId, required: true },
    providerType: {
      type: String,
      enum: ["Not Connected", ...trackingSources],
      default: "Not Connected",
    },
    providerName: { type: String, trim: true },
    deviceId: { type: String, required: true, trim: true },
    secretHash: { type: String, required: true },
    freshnessThresholdSeconds: {
      type: Number,
      min: 15,
      max: 3600,
      default: 120,
    },
    locationRetentionDays: { type: Number, min: 1, max: 365, default: 30 },
    status: { type: String, enum: ["Active", "Inactive"], default: "Active" },
    lastSeenAt: { type: Date, default: null },
  },
  [
    {
      keys: { deviceId: 1 },
      options: { name: "uniq_tracking_device_id", unique: true },
    },
    {
      keys: { vehicleId: 1 },
      options: { name: "uniq_tracking_vehicle_active", unique: true },
    },
    { keys: { ownerProfileId: 1, status: 1 } },
  ],
);

export const VehicleLocationEvent = model(
  "VehicleLocationEvent",
  {
    ownerProfileId: { type: objectId, required: true },
    operatorId: objectId,
    vehicleId: { type: objectId, required: true },
    deviceId: { type: String, required: true },
    driverId: { type: objectId, default: null },
    tripId: { type: objectId, default: null },
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    speedKmh: { type: Number, min: 0, max: 300, default: 0 },
    heading: { type: Number, min: 0, max: 360, default: 0 },
    accuracyMeters: { type: Number, min: 0, default: 10 },
    deviceAt: { type: Date, required: true },
    receivedAt: { type: Date, default: () => new Date() },
    ignitionOn: { type: Boolean, default: null },
    batteryPercent: { type: Number, min: 0, max: 100, default: null },
    locationSource: {
      type: String,
      enum: trackingSources,
      default: "GPS Hardware",
    },
    dedupeKey: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  [
    {
      keys: { dedupeKey: 1 },
      options: { name: "uniq_loc_event_dedupe", unique: true },
    },
    { keys: { ownerProfileId: 1, vehicleId: 1, deviceAt: -1 } },
    {
      keys: { expiresAt: 1 },
      options: { name: "ttl_location_events", expireAfterSeconds: 0 },
    },
  ],
);

export const VehicleLatestLocation = model(
  "VehicleLatestLocation",
  {
    ownerProfileId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    deviceId: { type: String, required: true },
    driverId: { type: objectId, default: null },
    tripId: { type: objectId, default: null },
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    speedKmh: { type: Number, min: 0, default: 0 },
    heading: { type: Number, min: 0, default: 0 },
    accuracyMeters: { type: Number, min: 0, default: 10 },
    deviceAt: { type: Date, required: true },
    receivedAt: { type: Date, required: true },
    expiresAt: Date,
    ignitionOn: { type: Boolean, default: null },
    batteryPercent: { type: Number, min: 0, max: 100, default: null },
    locationSource: {
      type: String,
      enum: trackingSources,
      default: "GPS Hardware",
    },
  },
  [
    {
      keys: { vehicleId: 1 },
      options: { name: "uniq_latest_loc_vehicle", unique: true },
    },
    { keys: { ownerProfileId: 1, deviceAt: -1 } },
    { keys: { expiresAt: 1 }, options: { expireAfterSeconds: 0 } },
  ],
);

export const emergencyCategories = [
  "Mechanical Breakdown",
  "Engine Failure",
  "Tyre Puncture",
  "Battery Failure",
  "Fuel Shortage",
  "Brake Issue",
  "Electrical Failure",
  "Vehicle Accident",
  "Medical Emergency",
  "Fire Emergency",
  "Passenger Safety Issue",
  "Driver Emergency",
  "Vehicle Stuck",
  "Other Emergency",
] as const;

export const emergencyStatuses = [
  "Reported",
  "Acknowledged",
  "Assistance Assigned",
  "Assistance En Route",
  "Assistance Arrived",
  "Repair In Progress",
  "Replacement Required",
  "Passenger Transfer In Progress",
  "Resolved",
  "Closed",
  "Cancelled",
] as const;

export const EmergencyIncident = model(
  "EmergencyIncident",
  {
    sosReference: { type: String, required: true },
    ownerProfileId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    operatorId: { type: objectId, default: null },
    driverId: { type: objectId, default: null },
    tripId: { type: objectId, default: null },
    incidentType: { type: String, enum: emergencyCategories, required: true },
    severity: {
      type: String,
      enum: ["Low", "Medium", "High", "Critical"],
      required: true,
    },
    description: { type: String, required: true, trim: true },
    reportedAt: { type: Date, default: () => new Date() },
    reportedDateIst: { type: String, required: true },
    latitude: { type: Number, min: -90, max: 90, default: null },
    longitude: { type: Number, min: -180, max: 180, default: null },
    accuracyMeters: { type: Number, min: 0, default: null },
    manualAddress: { type: String, trim: true },
    passengerCount: { type: Number, min: 0, default: 0 },
    passengersRequiringAssistance: { type: Number, min: 0, default: 0 },
    photoAttachmentIds: { type: [objectId], default: [] },
    reportedByRole: {
      type: String,
      enum: ["driver", "vehicle_owner", "operator", "admin"],
      required: true,
    },
    reportedById: { type: String, required: true },
    assignedCoordinatorId: { type: objectId, default: null },
    assistanceRequired: {
      mechanic: { type: Boolean, default: false },
      towing: { type: Boolean, default: false },
      replacement: { type: Boolean, default: false },
      medicalOrPolice: { type: Boolean, default: false },
    },
    status: { type: String, enum: emergencyStatuses, default: "Reported" },
    acknowledgedAt: { type: Date, default: null },
    resolvedAt: { type: Date, default: null },
    responseSeconds: { type: Number, min: 0, default: null },
    resolutionSeconds: { type: Number, min: 0, default: null },
    resolutionNotes: { type: String, trim: true },
    totalRecordedCostPaise: { type: Number, min: 0, default: 0 },
    escalatedAt: { type: Date, default: null },
    idempotencyKey: { type: String, default: null },
  },
  [
    {
      keys: { sosReference: 1 },
      options: { name: "uniq_sos_ref", unique: true },
    },
    { keys: { ownerProfileId: 1, status: 1, reportedAt: -1 } },
    { keys: { operatorId: 1, status: 1, reportedAt: -1 } },
    {
      keys: { ownerProfileId: 1, idempotencyKey: 1 },
      options: {
        name: "uniq_sos_idem",
        unique: true,
        partialFilterExpression: { idempotencyKey: { $type: "string" } },
      },
    },
  ],
);

export const EmergencyActivityLog = model(
  "EmergencyActivityLog",
  {
    ownerProfileId: { type: objectId, required: true },
    incidentId: { type: objectId, required: true },
    actorRole: { type: String, required: true },
    actorId: { type: String, required: true },
    action: { type: String, required: true },
    fromStatus: { type: String, default: null },
    toStatus: { type: String, default: null },
    notes: { type: String, trim: true },
  },
  [{ keys: { incidentId: 1, createdAt: 1 } }],
);

export const BreakdownRecord = model(
  "BreakdownRecord",
  {
    ownerProfileId: { type: objectId, required: true },
    incidentId: { type: objectId, required: true },
    sosReference: { type: String, required: true },
    vehicleId: { type: objectId, required: true },
    operatorId: { type: objectId, default: null },
    driverId: { type: objectId, default: null },
    tripId: { type: objectId, default: null },
    location: { type: String, required: true, trim: true },
    breakdownAt: { type: Date, default: () => new Date() },
    category: { type: String, enum: emergencyCategories, required: true },
    problemDescription: { type: String, required: true, trim: true },
    mobilityStatus: {
      type: String,
      enum: ["Driveable", "Immobilized", "Towing Required"],
      default: "Immobilized",
    },
    passengerCount: { type: Number, min: 0, default: 0 },
    mechanicRequired: { type: Boolean, default: true },
    towingRequired: { type: Boolean, default: false },
    replacementRequired: { type: Boolean, default: false },
    expectedRepairDurationMinutes: { type: Number, min: 0, default: 60 },
    actualRepairDurationMinutes: { type: Number, min: 0, default: null },
    repairDetails: { type: String, trim: true },
    sparePartsUsed: {
      type: [
        new Schema(
          {
            name: String,
            quantity: { type: Number, default: 1 },
            costPaise: { type: Number, default: 0 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    repairCostPaise: { type: Number, min: 0, default: 0 },
    paidBy: { type: String, enum: ["Owner", "Operator"], default: "Owner" },
    photoAttachmentIds: { type: [objectId], default: [] },
    invoiceAttachmentId: { type: objectId, default: null },
    maintenanceRecordId: { type: objectId, default: null },
    resolutionStatus: {
      type: String,
      enum: ["Open", "In Progress", "Resolved", "Closed", "Cancelled"],
      default: "Open",
    },
  },
  [
    { keys: { ownerProfileId: 1, breakdownAt: -1 } },
    {
      keys: { incidentId: 1 },
      options: { name: "uniq_breakdown_incident", unique: true },
    },
  ],
);

export const serviceProviderCategories = [
  "Mechanic",
  "Garage",
  "Automobile Workshop",
  "Tyre Repair Shop",
  "Battery Assistance",
  "Fuel Assistance",
  "Towing Service",
  "Roadside Assistance",
  "Authorized Service Centre",
  "Ambulance Contact",
  "Hospital",
  "Police Assistance Contact",
  "Insurance Assistance",
] as const;

export const ServiceProvider = model(
  "ServiceProvider",
  {
    ownerProfileId: { type: objectId, default: null }, // null = platform-verified directory
    businessName: { type: String, required: true, trim: true },
    category: { type: String, enum: serviceProviderCategories, required: true },
    contactPerson: { type: String, trim: true },
    contactNumber: { type: String, required: true, trim: true },
    alternateContact: { type: String, trim: true },
    address: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, trim: true },
    serviceAreas: { type: [String], default: [] },
    location: {
      type: {
        type: String,
        enum: ["Point"],
        default: "Point",
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        required: true,
      },
    },
    operatingHours: { type: String, trim: true, default: "24x7" },
    supportedVehicleCategories: { type: [String], default: [] },
    capabilities: { type: [String], default: [] },
    verificationStatus: {
      type: String,
      enum: ["Pending", "Verified", "Rejected"],
      default: "Pending",
    },
    availabilityStatus: {
      type: String,
      enum: ["Unconfirmed", "Available", "Busy", "Unavailable"],
      default: "Unconfirmed",
    },
    baseChargePaise: { type: Number, min: 0, default: 0 },
    notes: { type: String, trim: true },
  },
  [
    { keys: { location: "2dsphere" as any } },
    { keys: { ownerProfileId: 1, category: 1 } },
  ],
);

export const mechanicAssistanceStatuses = [
  "Requested",
  "Awaiting Confirmation",
  "Accepted",
  "Declined",
  "En Route",
  "Arrived",
  "Work In Progress",
  "Completed",
  "Cancelled",
] as const;

export const MechanicAssistance = model(
  "MechanicAssistance",
  {
    ownerProfileId: { type: objectId, required: true },
    incidentId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    providerId: { type: objectId, default: null },
    mechanicName: { type: String, required: true, trim: true },
    mechanicPhone: { type: String, trim: true },
    assignedAt: { type: Date, default: () => new Date() },
    confirmedByProvider: { type: Boolean, default: false },
    confirmationNotes: { type: String, trim: true },
    estimatedArrivalAt: { type: Date, default: null },
    actualArrivalAt: { type: Date, default: null },
    diagnosis: { type: String, trim: true },
    repairProgress: { type: String, trim: true },
    labourPaise: { type: Number, min: 0, default: 0 },
    sparePartsPaise: { type: Number, min: 0, default: 0 },
    finalCostPaise: { type: Number, min: 0, default: 0 },
    paidBy: { type: String, enum: ["Owner", "Operator"], default: "Owner" },
    invoiceAttachmentId: { type: objectId, default: null },
    completionNotes: { type: String, trim: true },
    status: {
      type: String,
      enum: mechanicAssistanceStatuses,
      default: "Requested",
    },
  },
  [{ keys: { ownerProfileId: 1, incidentId: 1, createdAt: -1 } }],
);

export const towingStatuses = [
  "Requested",
  "Assigned",
  "Accepted",
  "En Route",
  "Arrived",
  "Vehicle Picked Up",
  "Delivered to Garage",
  "Completed",
  "Cancelled",
] as const;

export const TowingRequest = model(
  "TowingRequest",
  {
    ownerProfileId: { type: objectId, required: true },
    incidentId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    providerId: { type: objectId, default: null },
    towingProviderName: { type: String, required: true, trim: true },
    towingPhone: { type: String, trim: true },
    pickupLocation: { type: String, required: true, trim: true },
    destinationGarage: { type: String, required: true, trim: true },
    vehicleCategory: { type: String, trim: true },
    towingRequirements: { type: String, trim: true },
    assignedAt: { type: Date, default: () => new Date() },
    confirmedByProvider: { type: Boolean, default: false },
    estimatedArrivalAt: { type: Date, default: null },
    actualArrivalAt: { type: Date, default: null },
    pickupAt: { type: Date, default: null },
    dropoffAt: { type: Date, default: null },
    estimatedPaise: { type: Number, min: 0, default: 0 },
    finalPaise: { type: Number, min: 0, default: 0 },
    paidBy: { type: String, enum: ["Owner", "Operator"], default: "Owner" },
    invoiceAttachmentId: { type: objectId, default: null },
    notes: { type: String, trim: true },
    status: { type: String, enum: towingStatuses, default: "Requested" },
  },
  [{ keys: { ownerProfileId: 1, incidentId: 1, createdAt: -1 } }],
);

export const ReplacementVehicleRequest = model(
  "ReplacementVehicleRequest",
  {
    ownerProfileId: { type: objectId, required: true },
    incidentId: { type: objectId, required: true },
    originalVehicleId: { type: objectId, required: true },
    replacementVehicleId: { type: objectId, default: null },
    originalTripId: { type: objectId, default: null },
    replacementTripRef: { type: String, trim: true },
    originalOperatorId: { type: objectId, default: null },
    replacementOperatorId: { type: objectId, default: null },
    passengerCount: { type: Number, min: 0, default: 0 },
    requiredCapacity: { type: Number, min: 1, required: true },
    reservationStartsAt: Date,
    reservationEndsAt: Date,
    availableCapacity: { type: Number, min: 0, default: 0 },
    transferLocation: { type: String, required: true, trim: true },
    assignedDriverId: { type: objectId, default: null },
    transferAt: { type: Date, default: null },
    additionalCostPaise: { type: Number, min: 0, default: 0 },
    paidBy: { type: String, enum: ["Owner", "Operator"], default: "Owner" },
    ownerApproved: { type: Boolean, default: false },
    operatorApproved: { type: Boolean, default: false },
    approvalStatus: {
      type: String,
      enum: ["Pending", "Approved", "Rejected"],
      default: "Pending",
    },
    transferStatus: {
      type: String,
      enum: [
        "Requested",
        "Reserved",
        "Transfer In Progress",
        "Transferred",
        "Journey Resumed",
        "Cancelled",
      ],
      default: "Requested",
    },
    allocationPlanNotes: { type: String, trim: true },
    idempotencyKey: { type: String, default: null },
  },
  [
    { keys: { ownerProfileId: 1, incidentId: 1 } },
    {
      keys: { replacementVehicleId: 1 },
      options: {
        name: "uniq_active_replacement_vehicle",
        unique: true,
        partialFilterExpression: {
          replacementVehicleId: { $type: "objectId" },
          transferStatus: { $in: ["Reserved", "Transfer In Progress"] },
        },
      },
    },
    {
      keys: { ownerProfileId: 1, idempotencyKey: 1 },
      options: {
        name: "uniq_replacement_idem",
        unique: true,
        partialFilterExpression: { idempotencyKey: { $type: "string" } },
      },
    },
  ],
);

export const PassengerTransferRecord = model(
  "PassengerTransferRecord",
  {
    ownerProfileId: { type: objectId, required: true },
    incidentId: { type: objectId, required: true },
    replacementRequestId: { type: objectId, required: true },
    tripId: { type: objectId, required: true },
    affectedPassengerCount: { type: Number, min: 0, required: true },
    bookingReferences: { type: [String], default: [] },
    boardingStatus: { type: String, default: "Awaiting Transfer" },
    transferStatus: {
      type: String,
      enum: [
        "Awaiting Assistance",
        "Replacement Arranged",
        "Transfer In Progress",
        "Transferred",
        "Journey Resumed",
        "Alternative Arrangement Required",
      ],
      default: "Replacement Arranged",
    },
    assistanceRequired: { type: String, trim: true },
    communicationStatus: {
      type: String,
      enum: ["Not Configured", "Pending", "Sent", "Failed"],
      default: "Not Configured",
    },
  },
  [{ keys: { incidentId: 1, tripId: 1 } }],
);

export const AccidentRecord = model(
  "AccidentRecord",
  {
    ownerProfileId: { type: objectId, required: true },
    incidentId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    driverId: { type: objectId, default: null },
    tripId: { type: objectId, default: null },
    accidentAt: { type: Date, default: () => new Date() },
    location: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    vehicleDamageDescription: { type: String, trim: true },
    passengerAssistanceStatus: { type: String, default: "Awaiting Assessment" },
    driverAssistanceStatus: { type: String, default: "Safe" },
    emergencyServicesContacted: { type: Boolean, default: false },
    policeReportRef: { type: String, trim: true },
    photoAttachmentIds: { type: [objectId], default: [] },
    witnessDetails: { type: String, trim: true },
    insurancePolicyId: { type: objectId, default: null },
    repairEstimatePaise: { type: Number, min: 0, default: 0 },
    towingRequestId: { type: objectId, default: null },
    replacementRequestId: { type: objectId, default: null },
    status: {
      type: String,
      enum: [
        "Reported",
        "Under Investigation",
        "Repair Scheduled",
        "Resolved",
        "Closed",
      ],
      default: "Reported",
    },
    resolutionNotes: { type: String, trim: true },
  },
  [
    { keys: { ownerProfileId: 1, accidentAt: -1 } },
    {
      keys: { incidentId: 1 },
      options: { name: "uniq_accident_incident", unique: true },
    },
  ],
);

export const insuranceClaimStatuses = [
  "Draft",
  "Submitted",
  "Acknowledged",
  "Survey Pending",
  "Under Review",
  "Documents Required",
  "Approved",
  "Partially Approved",
  "Rejected",
  "Settled",
  "Closed",
] as const;

export const InsuranceClaim = model(
  "InsuranceClaim",
  {
    ownerProfileId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    policyId: { type: objectId, required: true },
    incidentId: { type: objectId, default: null },
    accidentId: { type: objectId, default: null },
    insuranceCompany: { type: String, required: true, trim: true },
    policyNumber: { type: String, required: true, trim: true },
    claimReferenceNumber: { type: String, required: true, trim: true },
    claimType: {
      type: String,
      enum: [
        "Accident Damage",
        "Theft",
        "Third-Party Liability",
        "Natural Calamity",
        "Other",
      ],
      default: "Accident Damage",
    },
    submissionDate: { type: String, required: true },
    claimAmountPaise: { type: Number, min: 0, required: true },
    approvedAmountPaise: { type: Number, min: 0, default: 0 },
    rejectedAmountPaise: { type: Number, min: 0, default: 0 },
    settlementAmountPaise: { type: Number, min: 0, default: 0 },
    surveyorName: { type: String, trim: true },
    surveyorContact: { type: String, trim: true },
    documentAttachmentIds: { type: [objectId], default: [] },
    repairEstimatePaise: { type: Number, min: 0, default: 0 },
    finalInvoiceAttachmentId: { type: objectId, default: null },
    status: { type: String, enum: insuranceClaimStatuses, default: "Draft" },
    settlementDate: { type: String, default: null },
    manualTrackingOnly: { type: Boolean, default: true },
    notes: { type: String, trim: true },
  },
  [
    { keys: { ownerProfileId: 1, vehicleId: 1, submissionDate: -1 } },
    {
      keys: { ownerProfileId: 1, claimReferenceNumber: 1 },
      options: { name: "uniq_claim_ref_owner", unique: true },
    },
  ],
);

export const VehicleDowntimeRecord = model(
  "VehicleDowntimeRecord",
  {
    ownerProfileId: { type: objectId, required: true },
    vehicleId: { type: objectId, required: true },
    incidentId: { type: objectId, required: true },
    breakdownStartAt: { type: Date, required: true },
    repairStartAt: { type: Date, default: null },
    repairCompletedAt: { type: Date, default: null },
    recoveryAt: { type: Date, default: null },
    totalDowntimeMinutes: { type: Number, min: 0, default: 0 },
    unavailableDays: { type: Number, min: 0, default: 0 },
    tripsAffectedCount: { type: Number, min: 0, default: 0 },
    recordedRevenueImpactPaise: { type: Number, min: 0, default: 0 },
    maintenanceCompleted: { type: Boolean, default: false },
  },
  [
    { keys: { ownerProfileId: 1, vehicleId: 1, breakdownStartAt: -1 } },
    {
      keys: { incidentId: 1 },
      options: { name: "uniq_downtime_incident", unique: true },
    },
  ],
);

export const EmergencyEscalationConfig = model(
  "EmergencyEscalationConfig",
  {
    ownerProfileId: { type: objectId, required: true },
    acknowledgeWithinMinutes: { type: Number, min: 1, max: 1440, default: 15 },
    severities: { type: [String], default: ["High", "Critical"] },
    assistanceTimeoutMinutes: { type: Number, min: 1, default: 30 },
    replacementDelayMinutes: { type: Number, min: 1, default: 60 },
    unresolvedCriticalMinutes: { type: Number, min: 1, default: 120 },
    notificationMaxAttempts: { type: Number, min: 1, max: 10, default: 5 },
    notificationRetryBaseMs: { type: Number, min: 1000, max: 3600000, default: 30000 },
    escalateToAdmin: { type: Boolean, default: true },
    channels: {
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      sms: { type: Boolean, default: false },
      whatsapp: { type: Boolean, default: false },
    },
    active: { type: Boolean, default: true },
  },
  [
    {
      keys: { ownerProfileId: 1 },
      options: { name: "uniq_escalation_cfg_owner", unique: true },
    },
  ],
);
