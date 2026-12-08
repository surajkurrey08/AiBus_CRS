import { reserveEmergencyVehicle } from "./owner-emergency-lifecycle.service.js";
import { durableEmergency, atomicEmergency } from "./owner-workflow.service.js";
import { queueEmergencyNotification } from "./owner-notification-outbox.service.js";
import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { computeDocumentStatus } from "./owner-compliance.service.js";
import { validateEmergencyVehicleLinks } from "./owner-emergency-core.service.js";
import { istToday, loadOwnerLookups } from "./owner-shared.service.js";

function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return (
    Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100
  );
}

async function assistanceLinks(
  ctx: AuthorizedOwnerContext,
  input: any,
  vehicleId: any,
) {
  await validateEmergencyVehicleLinks(ctx, {
    ...input,
    vehicleId: String(vehicleId),
  });
  if (
    input.providerId &&
    !(await M.ServiceProvider.exists({
      _id: input.providerId,
      $or: [
        { ownerProfileId: ctx.ownerProfileId },
        { ownerProfileId: null, verificationStatus: "Verified" },
      ],
    }))
  )
    return fail(
      404,
      "PROVIDER_NOT_FOUND",
      "Provider is not authorized for this owner",
    );
}
function progression(
  previous: string,
  next: string | undefined,
  steps: string[],
) {
  if (!next || next === previous) return;
  if (
    ["Completed", "Cancelled", "Declined"].includes(previous) ||
    (!["Cancelled", "Declined"].includes(next) &&
      steps.indexOf(next) < steps.indexOf(previous))
  )
    return fail(
      409,
      "INVALID_TRANSITION",
      "Assistance cannot move backwards or reopen a terminal job",
    );
}

export async function listServiceProviders(
  ctx: AuthorizedOwnerContext,
  query: {
    category?: string;
    city?: string;
    lat?: number;
    lng?: number;
    maxKm?: number;
  } = {},
) {
  if (!ctx.permissions.has("providers:manage"))
    requireOwnerPermission(ctx, "emergency:view");
  const filter: Record<string, unknown> = {
    $or: [
      ...(ctx.ownerProfileId ? [{ ownerProfileId: ctx.ownerProfileId }] : []),
      { ownerProfileId: null, verificationStatus: "Verified" },
    ],
  };
  if (query.category) filter.category = query.category;
  if (query.city) filter.city = new RegExp(query.city.trim(), "i");

  const rows: any[] = await M.ServiceProvider.find(filter)
    .sort({ createdAt: -1 })
    .lean();
  const hasOrigin =
    typeof query.lat === "number" && typeof query.lng === "number";

  const items = rows
    .map((p) => {
      const coords = p.location?.coordinates || [0, 0];
      const pLng = Number(coords[0]);
      const pLat = Number(coords[1]);
      const straightLineKm = hasOrigin
        ? haversineKm(query.lat!, query.lng!, pLat, pLng)
        : null;
      return {
        ...p,
        id: String(p._id),
        latitude: pLat,
        longitude: pLng,
        straightLineKm,
        distanceNote:
          straightLineKm !== null
            ? "Straight-line estimate (not road distance)"
            : null,
      };
    })
    .filter((p) =>
      hasOrigin && query.maxKm && p.straightLineKm !== null
        ? p.straightLineKm <= query.maxKm
        : true,
    );

  if (hasOrigin) {
    items.sort(
      (a, b) => (a.straightLineKm ?? 99999) - (b.straightLineKm ?? 99999),
    );
  }

  return { items };
}

export async function createServiceProvider(
  ctx: AuthorizedOwnerContext,
  input: any,
  isAdminVerified = false,
) {
  requireOwnerPermission(ctx, "providers:manage");
  const created: any = await M.ServiceProvider.create({
    ownerProfileId: isAdminVerified ? null : ctx.ownerProfileId,
    businessName: input.businessName,
    category: input.category,
    contactPerson: input.contactPerson,
    contactNumber: input.contactNumber,
    alternateContact: input.alternateContact,
    address: input.address,
    city: input.city,
    state: input.state,
    serviceAreas: input.serviceAreas,
    location: { type: "Point", coordinates: [input.longitude, input.latitude] },
    operatingHours: input.operatingHours,
    supportedVehicleCategories: input.supportedVehicleCategories,
    capabilities: input.capabilities,
    verificationStatus: isAdminVerified ? "Verified" : "Pending",
    availabilityStatus: input.availabilityStatus || "Unconfirmed",
    baseChargePaise: input.baseChargePaise || 0,
    notes: input.notes,
  });
  return { id: String(created._id), ...created.toObject() };
}

export async function listMechanicAssistance(ctx: AuthorizedOwnerContext) {
  requireOwnerPermission(ctx, "emergency:view");
  if (!ctx.ownerProfileId) return { items: [] };
  const [lookups, rows] = await Promise.all([
    loadOwnerLookups(ctx),
    M.MechanicAssistance.find({ ownerProfileId: ctx.ownerProfileId })
      .sort({ assignedAt: -1 })
      .lean(),
  ]);
  return {
    items: (rows as any[]).map((r) => ({
      ...r,
      id: String(r._id),
      vehicleRegistration:
        lookups.carMap.get(String(r.vehicleId))?.registrationNumber ||
        lookups.busMap.get(String(r.vehicleId))?.registration ||
        "Vehicle",
    })),
  };
}

async function applyCreateMechanicAssistance(
  ctx: AuthorizedOwnerContext,
  input: any,
) {
  requireOwnerPermission(ctx, "emergency:manage");
  const inc: any = await M.EmergencyIncident.findOne({
    _id: input.incidentId,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (!inc) return fail(404, "INCIDENT_NOT_FOUND", "Incident not found");
  if (["Resolved", "Closed", "Cancelled"].includes(inc.status))
    return fail(
      409,
      "INCIDENT_CLOSED",
      "Reopen coordination through a new incident before assigning assistance",
    );

  await assistanceLinks(ctx, input, inc.vehicleId);
  const created: any = await M.MechanicAssistance.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
    vehicleId: inc.vehicleId,
    confirmedByProvider: false,
    status: "Awaiting Confirmation",
  });

  if (["Reported", "Acknowledged"].includes(inc.status)) {
    inc.status = "Assistance Assigned";
    await inc.save();
  }

  await M.EmergencyActivityLog.create({
    ownerProfileId: ctx.ownerProfileId!,
    incidentId: inc._id,
    actorRole: "vehicle_owner",
    actorId: ctx.userId,
    action: "mechanic.requested",
    notes: `Mechanic assistance requested: ${input.mechanicName} (awaiting confirmation)`,
  });

  return { id: String(created._id), ...created.toObject() };
}

async function applyUpdateMechanicAssistance(
  ctx: AuthorizedOwnerContext,
  assistanceId: string,
  input: any,
) {
  requireOwnerPermission(ctx, "emergency:manage");
  const doc: any = await M.MechanicAssistance.findOne({
    _id: assistanceId,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (!doc)
    return fail(404, "NOT_FOUND", "Mechanic assistance record not found");

  if (
    input.status &&
    !["Requested", "Awaiting Confirmation", "Declined", "Cancelled"].includes(
      input.status,
    ) &&
    !input.confirmedByProvider &&
    !doc.confirmedByProvider
  ) {
    fail(
      409,
      "CONFIRMATION_REQUIRED",
      "Provider or coordinator confirmation is required to progress assistance",
    );
  }

  await assistanceLinks(ctx, input, doc.vehicleId);
  progression(doc.status, input.status, [
    "Requested",
    "Awaiting Confirmation",
    "Accepted",
    "En Route",
    "Arrived",
    "Work In Progress",
    "Completed",
  ]);
  Object.assign(doc, input);
  if (input.status === "Arrived" && !doc.actualArrivalAt)
    doc.actualArrivalAt = new Date();
  if (
    input.status === "Completed" &&
    input.finalCostPaise === undefined &&
    !doc.finalCostPaise
  ) {
    doc.finalCostPaise =
      Math.round(Number(doc.labourPaise || 0)) +
      Math.round(Number(doc.sparePartsPaise || 0));
  }
  await doc.save();

  if (
    doc.status === "Completed" &&
    (doc.finalCostPaise > 0 || input.finalCostPaise === 0)
  ) {
    await M.VehicleExpense.updateOne(
      {
        ownerProfileId: doc.ownerProfileId,
        sourceModule: "MechanicAssistance",
        sourceRecordId: String(doc._id),
      },
      {
        $set: {
          vehicleId: doc.vehicleId,
          incidentId: doc.incidentId,
          category: "Emergency Mechanic Charges",
          expenseType: "Operating",
          expenseDate: istToday(),
          amountPaise: doc.finalCostPaise,
          paidBy: doc.paidBy || "Owner",
          vendorDetails: doc.mechanicName,
          invoiceAttachmentId: doc.invoiceAttachmentId || null,
          approvalStatus: "Approved",
          notes: doc.completionNotes || `Mechanic job by ${doc.mechanicName}`,
          updatedBy: ctx.userId,
        },
        $setOnInsert: { createdBy: ctx.userId },
      },
      { upsert: true },
    );
  }

  return { id: String(doc._id), ...doc.toObject() };
}

export async function listTowingRequests(ctx: AuthorizedOwnerContext) {
  requireOwnerPermission(ctx, "emergency:view");
  if (!ctx.ownerProfileId) return { items: [] };
  const [lookups, rows] = await Promise.all([
    loadOwnerLookups(ctx),
    M.TowingRequest.find({ ownerProfileId: ctx.ownerProfileId })
      .sort({ assignedAt: -1 })
      .lean(),
  ]);
  return {
    items: (rows as any[]).map((r) => ({
      ...r,
      id: String(r._id),
      vehicleRegistration:
        lookups.carMap.get(String(r.vehicleId))?.registrationNumber ||
        lookups.busMap.get(String(r.vehicleId))?.registration ||
        "Vehicle",
    })),
  };
}

async function applyCreateTowingRequest(
  ctx: AuthorizedOwnerContext,
  input: any,
) {
  requireOwnerPermission(ctx, "emergency:manage");
  const inc: any = await M.EmergencyIncident.findOne({
    _id: input.incidentId,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (!inc) return fail(404, "INCIDENT_NOT_FOUND", "Incident not found");

  await assistanceLinks(ctx, input, inc.vehicleId);
  const created: any = await M.TowingRequest.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
    vehicleId: inc.vehicleId,
    confirmedByProvider: false,
    status: "Requested",
  });

  await M.EmergencyActivityLog.create({
    ownerProfileId: ctx.ownerProfileId!,
    incidentId: inc._id,
    actorRole: "vehicle_owner",
    actorId: ctx.userId,
    action: "towing.requested",
    notes: `Towing requested (${input.towingProviderName}) to ${input.destinationGarage}`,
  });

  return { id: String(created._id), ...created.toObject() };
}

async function applyUpdateTowingRequest(
  ctx: AuthorizedOwnerContext,
  towingId: string,
  input: any,
) {
  requireOwnerPermission(ctx, "emergency:manage");
  const doc: any = await M.TowingRequest.findOne({
    _id: towingId,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (!doc) return fail(404, "NOT_FOUND", "Towing request not found");

  if (
    input.status &&
    !["Requested", "Assigned", "Cancelled"].includes(input.status) &&
    !input.confirmedByProvider &&
    !doc.confirmedByProvider
  ) {
    fail(
      409,
      "CONFIRMATION_REQUIRED",
      "Provider or coordinator confirmation is required to progress towing",
    );
  }

  await assistanceLinks(ctx, input, doc.vehicleId);
  progression(doc.status, input.status, [
    "Requested",
    "Assigned",
    "Accepted",
    "En Route",
    "Arrived",
    "Vehicle Picked Up",
    "Delivered to Garage",
    "Completed",
  ]);
  if (
    input.status === "Completed" &&
    input.finalPaise === undefined &&
    !doc.finalPaise
  )
    return fail(
      400,
      "FINAL_COST_REQUIRED",
      "Confirm the actual towing cost, including zero, before completion",
    );
  Object.assign(doc, input);
  if (input.status === "Arrived" && !doc.actualArrivalAt)
    doc.actualArrivalAt = new Date();
  if (input.status === "Vehicle Picked Up" && !doc.pickupAt)
    doc.pickupAt = new Date();
  if (input.status === "Delivered to Garage" && !doc.dropoffAt)
    doc.dropoffAt = new Date();
  await doc.save();

  const amt = doc.finalPaise;
  if (doc.status === "Completed" && (amt > 0 || input.finalPaise === 0)) {
    await M.VehicleExpense.updateOne(
      {
        ownerProfileId: doc.ownerProfileId,
        sourceModule: "TowingRequest",
        sourceRecordId: String(doc._id),
      },
      {
        $set: {
          vehicleId: doc.vehicleId,
          incidentId: doc.incidentId,
          category: "Towing Charges",
          expenseType: "Operating",
          expenseDate: istToday(),
          amountPaise: amt,
          paidBy: doc.paidBy || "Owner",
          vendorDetails: doc.towingProviderName,
          invoiceAttachmentId: doc.invoiceAttachmentId || null,
          approvalStatus: "Approved",
          notes: `Towing ${doc.pickupLocation} -> ${doc.destinationGarage}`,
          updatedBy: ctx.userId,
        },
        $setOnInsert: { createdBy: ctx.userId },
      },
      { upsert: true },
    );
  }

  return { id: String(doc._id), ...doc.toObject() };
}

export async function listReplacements(ctx: AuthorizedOwnerContext) {
  requireOwnerPermission(ctx, "replacements:manage");
  if (!ctx.ownerProfileId) return { items: [], transfers: [] };
  const [lookups, items, transfers] = await Promise.all([
    loadOwnerLookups(ctx),
    M.ReplacementVehicleRequest.find({ ownerProfileId: ctx.ownerProfileId })
      .sort({ createdAt: -1 })
      .lean(),
    M.PassengerTransferRecord.find({ ownerProfileId: ctx.ownerProfileId })
      .sort({ createdAt: -1 })
      .lean(),
  ]);
  const regOf = (vid: any) =>
    vid
      ? lookups.carMap.get(String(vid))?.registrationNumber ||
        lookups.busMap.get(String(vid))?.registration ||
        "Vehicle"
      : null;

  return {
    items: (items as any[]).map((r) => ({
      ...r,
      id: String(r._id),
      originalRegistration: regOf(r.originalVehicleId),
      replacementRegistration: regOf(r.replacementVehicleId),
    })),
    transfers: (transfers as any[]).map((t) => ({ ...t, id: String(t._id) })),
  };
}

async function applyCreateReplacementRequest(
  ctx: AuthorizedOwnerContext,
  input: any,
) {
  requireOwnerPermission(ctx, "replacements:manage");
  const inc: any = await M.EmergencyIncident.findOne({
    _id: input.incidentId,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (!inc) return fail(404, "INCIDENT_NOT_FOUND", "Incident not found");

  if (input.idempotencyKey) {
    const dup: any = await M.ReplacementVehicleRequest.findOne({
      ownerProfileId: ctx.ownerProfileId,
      idempotencyKey: input.idempotencyKey,
    }).lean();
    if (dup) return { id: String(dup._id), ...dup };
  }
  if (["Resolved", "Closed", "Cancelled"].includes(inc.status))
    return fail(
      409,
      "INCIDENT_CLOSED",
      "Cannot request replacement for a closed incident",
    );

  const tripId = input.originalTripId || inc.tripId || null;
  const trip: any = tripId
    ? await M.Trip.findOne({
        _id: tripId,
        operatorId: inc.operatorId,
        $or: [{ carId: inc.vehicleId }, { busId: inc.vehicleId }],
      }).lean()
    : null;
  if (tripId && !trip)
    return fail(
      404,
      "TRIP_NOT_FOUND",
      "Trip does not belong to the incident vehicle",
    );
  const bookings: any[] = tripId
    ? await M.Booking.find({ tripId, status: "Confirmed" })
        .select("passengers")
        .lean()
    : [];
  const bookedPassengers = bookings.reduce(
    (sum, b) => sum + b.passengers.length,
    0,
  );
  const passengerCount = Math.max(
    input.passengerCount || 0,
    inc.passengerCount || 0,
    bookedPassengers,
  );
  const start = input.reservationStartsAt
    ? new Date(input.reservationStartsAt)
    : new Date();
  const end = input.reservationEndsAt
    ? new Date(input.reservationEndsAt)
    : new Date(
        Math.max(
          Date.now() + 4 * 3600000,
          trip?.arrivalAt ? new Date(trip.arrivalAt).getTime() : 0,
        ),
      );
  if (
    !Number.isFinite(+start) ||
    !Number.isFinite(+end) ||
    end <= start ||
    end <= new Date()
  )
    return fail(
      400,
      "INVALID_RESERVATION_WINDOW",
      "Reservation end must follow its start and be in the future",
    );

  const created: any = await M.ReplacementVehicleRequest.create({
    ownerProfileId: ctx.ownerProfileId,
    incidentId: inc._id,
    originalVehicleId: inc.vehicleId,
    originalTripId: tripId,
    originalOperatorId: inc.operatorId || null,
    passengerCount,
    requiredCapacity: input.requiredCapacity,
    reservationStartsAt: start,
    reservationEndsAt: end,
    transferLocation: input.transferLocation,
    additionalCostPaise: input.additionalCostPaise || 0,
    paidBy: input.paidBy || "Owner",
    allocationPlanNotes: input.allocationPlanNotes,
    idempotencyKey: input.idempotencyKey || null,
    transferStatus: "Requested",
    approvalStatus: "Pending",
  });

  inc.status = "Replacement Required";
  await inc.save();

  return { id: String(created._id), ...created.toObject() };
}

export async function findReplacementCandidates(
  ctx: AuthorizedOwnerContext,
  replacementId: string,
) {
  requireOwnerPermission(ctx, "replacements:manage");
  const reqDoc: any = await M.ReplacementVehicleRequest.findOne({
    _id: replacementId,
    ownerProfileId: ctx.ownerProfileId,
  }).lean();
  if (!reqDoc) return fail(404, "NOT_FOUND", "Replacement request not found");

  const [lookups, inspBlocked, docs, vCases, openMaint, drivers, activeTrips] =
    await Promise.all([
      loadOwnerLookups(ctx),
      M.VehicleSafetyInspection.find({
        ownerProfileId: ctx.ownerProfileId,
        dispatchBlocked: true,
      })
        .select("vehicleId")
        .lean(),
      M.OwnerVehicleDocument.find({
        ownerProfileId: ctx.ownerProfileId,
      }).lean(),
      M.VehicleDocumentVerificationCase.find({
        ownerProfileId: ctx.ownerProfileId,
        complianceApproved: false,
      })
        .select("vehicleId")
        .lean(),
      M.VehicleMaintenanceRecord.find({
        ownerProfileId: ctx.ownerProfileId,
        makesVehicleUnavailable: true,
        status: {
          $in: [
            "Scheduled",
            "Pending",
            "In Progress",
            "Waiting for Spare Parts",
          ],
        },
      })
        .select("vehicleId")
        .lean(),
      M.OwnerDriverProfile.find({
        ownerProfileId: ctx.ownerProfileId,
        availabilityStatus: { $in: ["Available", "Assigned"] },
        employmentStatus: "Active",
      }).lean(),
      M.Trip.find({
        $or: [
          { carId: { $in: ctx.activeVehicleIds } },
          { busId: { $in: ctx.activeVehicleIds } },
        ],
        departureAt: {
          $lt: reqDoc.reservationEndsAt || new Date(Date.now() + 4 * 3600000),
        },
        arrivalAt: { $gt: reqDoc.reservationStartsAt || new Date() },
        status: { $in: ["Scheduled", "Boarding", "On Road"] },
      })
        .select("carId busId")
        .lean(),
    ]);

  const blockedSet = new Set([
    ...inspBlocked.map((i: any) => String(i.vehicleId)),
    ...openMaint.map((m: any) => String(m.vehicleId)),
    ...vCases.map((vc: any) => String(vc.vehicleId)),
  ]);
  for (const d of docs as any[]) {
    if (
      d.requiredForVehicle !== false &&
      !["Valid", "Expiring Soon", "Not Applicable"].includes(
        computeDocumentStatus(d),
      )
    )
      blockedSet.add(String(d.vehicleId));
  }
  const busyTripVehicles = new Set(
    activeTrips
      .map((t: any) => String(t.carId || t.busId || ""))
      .filter(Boolean),
  );

  const candidates = [
    ...[...lookups.carMap.values()].map((c: any) => ({
      vehicleId: String(c._id),
      registration: c.registrationNumber,
      category: c.vehicleCategory,
      capacity: c.bookablePassengerCapacity,
      operatorId: String(c.operatorId),
      status: c.status,
    })),
    ...[...lookups.busMap.values()].map((b: any) => ({
      vehicleId: String(b._id),
      registration: b.registration,
      category: b.type,
      capacity: b.capacity,
      operatorId: String(b.operatorId),
      status: b.status,
    })),
  ]
    .filter((v) => v.vehicleId !== String(reqDoc.originalVehicleId))
    .map((v) => {
      const reasons: string[] = [];
      if (String(reqDoc.originalOperatorId) !== v.operatorId)
        reasons.push(
          "Cross-operator replacement requires a separate coordination agreement",
        );
      if (!ctx.activeVehicleIds.some((id) => String(id) === v.vehicleId))
        reasons.push("Vehicle is no longer assigned to this owner");
      if (!["Active", "Available"].includes(v.status))
        reasons.push(`Status is ${v.status}`);
      if (blockedSet.has(v.vehicleId))
        reasons.push("Safety hold / maintenance / expired compliance document");
      if (busyTripVehicles.has(v.vehicleId))
        reasons.push("Trip overlaps the replacement service window");
      if (v.capacity < reqDoc.requiredCapacity)
        reasons.push(
          `Capacity ${v.capacity} < required ${reqDoc.requiredCapacity}`,
        );
      return {
        ...v,
        eligible: reasons.length === 0,
        ineligibilityReasons: reasons,
      };
    });

  return {
    request: { ...reqDoc, id: String(reqDoc._id) },
    candidates,
    availableDrivers: (drivers as any[]).map((d) => ({
      id: String(d._id),
      fullName: d.fullName,
      availabilityStatus: d.availabilityStatus,
    })),
  };
}

async function applyApproveReplacementVehicle(
  ctx: AuthorizedOwnerContext,
  replacementId: string,
  input: {
    replacementVehicleId: string;
    assignedDriverId?: string | null;
    ownerApproved: boolean;
    operatorApproved: boolean;
    additionalCostPaise?: number;
    allocationPlanNotes?: string;
  },
) {
  requireOwnerPermission(ctx, "replacements:manage");
  const candidateCheck = await findReplacementCandidates(ctx, replacementId);
  const chosen = candidateCheck.candidates.find(
    (c) => c.vehicleId === input.replacementVehicleId,
  );
  if (!chosen)
    return fail(404, "VEHICLE_NOT_FOUND", "Candidate vehicle not found");
  if (!chosen.eligible) {
    fail(
      409,
      "REPLACEMENT_INELIGIBLE",
      `Selected replacement vehicle is ineligible: ${chosen.ineligibilityReasons.join("; ")}`,
    );
  }
  if (
    input.assignedDriverId &&
    !candidateCheck.availableDrivers.some(
      (d) => d.id === input.assignedDriverId,
    )
  ) {
    return fail(
      409,
      "DRIVER_INELIGIBLE",
      "Driver is not available for this owner",
    );
  }

  const res = await atomicEmergency(async () => {
    const reqDoc: any = await M.ReplacementVehicleRequest.findOne({
      _id: replacementId,
      ownerProfileId: ctx.ownerProfileId,
    });
    if (!reqDoc) return fail(404, "NOT_FOUND", "Replacement request not found");

    // Atomic reservation conflict check
    const alreadyReserved = await M.ReplacementVehicleRequest.exists({
      replacementVehicleId: input.replacementVehicleId,
      _id: { $ne: reqDoc._id },
      transferStatus: { $in: ["Reserved", "Transfer In Progress"] },
    });
    if (alreadyReserved) {
      fail(
        409,
        "VEHICLE_ALREADY_RESERVED",
        "Replacement vehicle is already reserved for another incident",
      );
    }

    const sameVehicle =
      String(reqDoc.replacementVehicleId) === chosen.vehicleId;
    if (
      [
        "Transfer In Progress",
        "Transferred",
        "Journey Resumed",
        "Cancelled",
      ].includes(reqDoc.transferStatus)
    )
      return fail(409, "INVALID_TRANSITION", "Replacement selection is closed");
    reqDoc.replacementVehicleId = chosen.vehicleId;
    reqDoc.replacementOperatorId = chosen.operatorId;
    reqDoc.availableCapacity = chosen.capacity;
    reqDoc.assignedDriverId =
      input.assignedDriverId === undefined && sameVehicle
        ? reqDoc.assignedDriverId
        : input.assignedDriverId || null;
    reqDoc.ownerApproved =
      input.ownerApproved || (sameVehicle && reqDoc.ownerApproved);
    reqDoc.operatorApproved =
      input.operatorApproved || (sameVehicle && reqDoc.operatorApproved);
    if (input.additionalCostPaise !== undefined) {
      reqDoc.additionalCostPaise = input.additionalCostPaise;
    }
    if (input.allocationPlanNotes)
      reqDoc.allocationPlanNotes = input.allocationPlanNotes;
    reqDoc.approvalStatus =
      reqDoc.ownerApproved && reqDoc.operatorApproved ? "Approved" : "Pending";
    reqDoc.transferStatus = "Reserved";
    reqDoc.transferAt = new Date();
    await reqDoc.save({});
    const reservation = await reserveEmergencyVehicle(
      ctx,
      reqDoc,
      chosen.capacity,
    );
    if (reqDoc.approvalStatus === "Approved") {
      reservation.status = "Confirmed";
      await reservation.save();
    }

    // Preserve ALL existing booking PNR / payment records — create a passenger transfer plan record cleanly!
    if (reqDoc.originalTripId && reqDoc.approvalStatus === "Approved") {
      const bookings: any[] = await M.Booking.find({
        tripId: reqDoc.originalTripId,
        status: "Confirmed",
      })
        .select("pnr reference passengers")

        .lean();

      const bookingRefs = bookings.map((b) => b.pnr || b.reference);
      const paxTotal = bookings.reduce(
        (acc, b) =>
          acc + (Array.isArray(b.passengers) ? b.passengers.length : 1),
        0,
      );

      await M.PassengerTransferRecord.updateOne(
        { replacementRequestId: reqDoc._id },
        {
          $set: {
            ownerProfileId: ctx.ownerProfileId,
            replacementRequestId: reqDoc._id,
            tripId: reqDoc.originalTripId,
            affectedPassengerCount: paxTotal || reqDoc.passengerCount,
            bookingReferences: bookingRefs,
            transferStatus: "Replacement Arranged",
            assistanceRequired:
              input.allocationPlanNotes || `Transfer to ${chosen.registration}`,
          },
        },
        { upsert: true },
      );

      // Update incident to Passenger Transfer In Progress
      await M.EmergencyIncident.updateOne(
        { _id: reqDoc.incidentId },
        { $set: { status: "Passenger Transfer In Progress" } },
        {},
      );
    }

    if (reqDoc.additionalCostPaise > 0) {
      await M.VehicleExpense.updateOne(
        {
          ownerProfileId: reqDoc.ownerProfileId,
          sourceModule: "ReplacementVehicle",
          sourceRecordId: String(reqDoc._id),
        },
        {
          $set: {
            vehicleId: reqDoc.originalVehicleId,
            incidentId: reqDoc.incidentId,
            category: "Replacement Vehicle Cost",
            expenseType: "Operating",
            expenseDate: istToday(),
            amountPaise: reqDoc.additionalCostPaise,
            paidBy: reqDoc.paidBy || "Owner",
            approvalStatus: "Approved",
            notes: `Replacement vehicle ${chosen.registration}`,
            updatedBy: ctx.userId,
          },
          $setOnInsert: { createdBy: ctx.userId },
        },
        { upsert: true },
      );
    }

    return {
      id: String(reqDoc._id),
      replacementVehicleId: String(reqDoc.replacementVehicleId),
      transferStatus: reqDoc.transferStatus,
      approvalStatus: reqDoc.approvalStatus,
    };
  });

  return res;
}

export async function createMechanicAssistance(
  ...args: Parameters<typeof applyCreateMechanicAssistance>
) {
  const input: any = args[1];
  return durableEmergency(
    args[0],
    "createMechanicAssistance",
    args.slice(1),
    input?.idempotencyKey ||
      (args[0] as any).emergencyOperationKey ||
      `mechanic:${input.incidentId}:${input.providerId || input.mechanicName}`,
    async () => {
      const cleanArgs = [...args] as Parameters<
        typeof applyCreateMechanicAssistance
      >;
      if (input && typeof input === "object") {
        const { idempotencyKey: _key, ...clean } = input;
        (cleanArgs as any)[1] = clean;
      }
      return applyCreateMechanicAssistance(...cleanArgs);
    },
  );
}

export async function updateMechanicAssistance(
  ...args: Parameters<typeof applyUpdateMechanicAssistance>
) {
  const input: any = args[2];
  return durableEmergency(
    args[0],
    "updateMechanicAssistance",
    args.slice(1),
    input?.idempotencyKey || (args[0] as any).emergencyOperationKey,
    async () => {
      const cleanArgs = [...args] as Parameters<
        typeof applyUpdateMechanicAssistance
      >;
      if (input && typeof input === "object") {
        const { idempotencyKey: _key, ...clean } = input;
        (cleanArgs as any)[2] = clean;
      }
      return applyUpdateMechanicAssistance(...cleanArgs);
    },
  );
}

export async function createTowingRequest(
  ...args: Parameters<typeof applyCreateTowingRequest>
) {
  const input: any = args[1];
  return durableEmergency(
    args[0],
    "createTowingRequest",
    args.slice(1),
    input?.idempotencyKey ||
      (args[0] as any).emergencyOperationKey ||
      `towing:${input.incidentId}:${input.providerId || input.towingProviderName}`,
    async () => {
      const cleanArgs = [...args] as Parameters<
        typeof applyCreateTowingRequest
      >;
      if (input && typeof input === "object") {
        const { idempotencyKey: _key, ...clean } = input;
        (cleanArgs as any)[1] = clean;
      }
      return applyCreateTowingRequest(...cleanArgs);
    },
  );
}

export async function updateTowingRequest(
  ...args: Parameters<typeof applyUpdateTowingRequest>
) {
  const input: any = args[2];
  return durableEmergency(
    args[0],
    "updateTowingRequest",
    args.slice(1),
    input?.idempotencyKey || (args[0] as any).emergencyOperationKey,
    async () => {
      const cleanArgs = [...args] as Parameters<
        typeof applyUpdateTowingRequest
      >;
      if (input && typeof input === "object") {
        const { idempotencyKey: _key, ...clean } = input;
        (cleanArgs as any)[2] = clean;
      }
      return applyUpdateTowingRequest(...cleanArgs);
    },
  );
}

export async function createReplacementRequest(
  ...args: Parameters<typeof applyCreateReplacementRequest>
) {
  const input: any = args[1];
  return durableEmergency(
    args[0],
    "createReplacementRequest",
    args.slice(1),
    input?.idempotencyKey || (args[0] as any).emergencyOperationKey,
    async () => {
      const cleanArgs = [...args] as Parameters<
        typeof applyCreateReplacementRequest
      >;

      return applyCreateReplacementRequest(...cleanArgs);
    },
  );
}

export async function approveReplacementVehicle(
  ...args: Parameters<typeof applyApproveReplacementVehicle>
) {
  const input: any = args[2];
  return durableEmergency(
    args[0],
    "approveReplacementVehicle",
    args.slice(1),
    input?.idempotencyKey || (args[0] as any).emergencyOperationKey,
    async () => {
      const cleanArgs = [...args] as Parameters<
        typeof applyApproveReplacementVehicle
      >;
      if (input && typeof input === "object") {
        const { idempotencyKey: _key, ...clean } = input;
        (cleanArgs as any)[2] = clean;
      }
      return applyApproveReplacementVehicle(...cleanArgs);
    },
  );
}
