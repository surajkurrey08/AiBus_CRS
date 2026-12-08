import { ensureSafetyHold } from "./owner-emergency-lifecycle.service.js";
import { durableEmergency, atomicEmergency } from "./owner-workflow.service.js";
import { queueEmergencyNotification } from "./owner-notification-outbox.service.js";
import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { requireAuthorizedVehicle } from "./owner-attachment.service.js";
import { computeDocumentStatus } from "./owner-compliance.service.js";
import { listTrackedVehicles } from "./owner-tracking.service.js";
import {
  addDaysIst,
  istToday,
  loadOwnerLookups,
  resolveDatePreset,
  toIstDateString,
} from "./owner-shared.service.js";

const ALLOWED_TRANSITIONS: Record<string, readonly string[]> = {
  Reported: ["Acknowledged", "Assistance Assigned", "Cancelled"],
  Acknowledged: [
    "Assistance Assigned",
    "Repair In Progress",
    "Replacement Required",
    "Resolved",
    "Cancelled",
  ],
  "Assistance Assigned": [
    "Assistance En Route",
    "Assistance Arrived",
    "Repair In Progress",
    "Replacement Required",
    "Resolved",
    "Cancelled",
  ],
  "Assistance En Route": [
    "Assistance Arrived",
    "Repair In Progress",
    "Replacement Required",
    "Cancelled",
  ],
  "Assistance Arrived": [
    "Repair In Progress",
    "Replacement Required",
    "Resolved",
    "Cancelled",
  ],
  "Repair In Progress": ["Replacement Required", "Resolved", "Closed"],
  "Replacement Required": [
    "Passenger Transfer In Progress",
    "Repair In Progress",
    "Resolved",
    "Closed",
  ],
  "Passenger Transfer In Progress": ["Resolved", "Closed"],
  Resolved: ["Closed"],
  Closed: [],
  Cancelled: [],
};

export async function validateEmergencyVehicleLinks(
  ctx: AuthorizedOwnerContext,
  input: any,
) {
  for (const [field, model] of [
    ["incidentId", M.EmergencyIncident],
    ["accidentId", M.AccidentRecord],
    ["policyId", M.VehicleInsurancePolicy],
    ["insurancePolicyId", M.VehicleInsurancePolicy],
  ] as const) {
    if (
      input[field] &&
      !(await model.exists({
        _id: input[field],
        ownerProfileId: ctx.ownerProfileId,
        vehicleId: input.vehicleId,
      }))
    ) {
      return fail(
        404,
        "LINK_NOT_FOUND",
        `Linked ${field} was not found for this vehicle`,
      );
    }
  }
  if (
    input.tripId &&
    !(await M.Trip.exists({
      _id: input.tripId,
      $or: [{ carId: input.vehicleId }, { busId: input.vehicleId }],
    }))
  )
    return fail(404, "TRIP_NOT_FOUND", "Trip was not found for this vehicle");
  if (
    input.driverId &&
    !(await M.OwnerDriverProfile.exists({
      _id: input.driverId,
      ownerProfileId: ctx.ownerProfileId,
      assignedVehicleId: input.vehicleId,
    }))
  )
    return fail(
      404,
      "DRIVER_NOT_FOUND",
      "Driver was not found for this vehicle",
    );
  const attachmentIds = [
    ...new Set([
      ...(input.photoAttachmentIds || []),
      ...(input.documentAttachmentIds || []),
      ...(input.invoiceAttachmentId ? [input.invoiceAttachmentId] : []),
      ...(input.finalInvoiceAttachmentId
        ? [input.finalInvoiceAttachmentId]
        : []),
    ]),
  ];
  if (
    attachmentIds.length &&
    (await M.OwnerPrivateAttachment.countDocuments({
      _id: { $in: attachmentIds },
      ownerProfileId: ctx.ownerProfileId,
      $or: [{ vehicleId: input.vehicleId }, { vehicleId: null }],
    })) !== attachmentIds.length
  )
    return fail(
      404,
      "ATTACHMENT_NOT_FOUND",
      "Attachment was not found for this vehicle",
    );
}

export async function evaluateVehicleReadinessAndUpdateStatus(
  vehicleId: string,
  ownerProfileId: mongoose.Types.ObjectId,
) {
  const today = istToday();
  const [openIncidents, criticalInspections, docs, openMaint] =
    await Promise.all([
      M.EmergencyIncident.countDocuments({
        ownerProfileId,
        vehicleId,
        status: { $nin: ["Resolved", "Closed", "Cancelled"] },
      }),
      M.VehicleSafetyInspection.countDocuments({
        ownerProfileId,
        vehicleId,
        dispatchBlocked: true,
      }),
      M.OwnerVehicleDocument.find({ ownerProfileId, vehicleId }).lean(),
      M.VehicleMaintenanceRecord.countDocuments({
        ownerProfileId,
        vehicleId,
        makesVehicleUnavailable: true,
        status: {
          $in: [
            "Scheduled",
            "Pending",
            "In Progress",
            "Waiting for Spare Parts",
          ],
        },
      }),
    ]);

  const expiredDocCount = (docs as any[]).filter(
    (d) => computeDocumentStatus(d) === "Expired",
  ).length;

  let targetStatus: "Active" | "Breakdown" | "Under Maintenance" = "Active";
  if (openIncidents > 0) targetStatus = "Breakdown";
  else if (criticalInspections > 0 || openMaint > 0 || expiredDocCount > 0)
    targetStatus = "Under Maintenance";

  await Promise.all([
    M.Car.updateOne({ _id: vehicleId }, { $set: { status: targetStatus } }),
    M.Bus.updateOne({ _id: vehicleId }, { $set: { status: targetStatus } }),
  ]);

  return {
    readyForDispatch:
      openIncidents === 0 &&
      criticalInspections === 0 &&
      openMaint === 0 &&
      expiredDocCount === 0,
    targetStatus,
    blockers: {
      openIncidents,
      criticalInspections,
      openMaint,
      expiredDocCount,
    },
    checkedAt: today,
  };
}

export async function getEmergencyControlCentreDashboard(
  ctx: AuthorizedOwnerContext,
  query: { preset?: string; from?: string; to?: string },
) {
  requireOwnerPermission(ctx, "emergency:view");
  const range = resolveDatePreset(
    query.preset || "thisMonth",
    query.from,
    query.to,
  );
  const today = istToday();

  if (!ctx.ownerProfileId) {
    return {
      period: range,
      kpis: {
        totalRunningVehicles: 0,
        vehiclesWithActiveTracking: 0,
        offlineVehicles: 0,
        activeEmergencyRequests: 0,
        openBreakdownCases: 0,
        openAccidentCases: 0,
        vehiclesAwaitingAssistance: 0,
        assignedMechanics: 0,
        activeTowingRequests: 0,
        replacementVehiclesRequired: 0,
        passengersAffected: 0,
        resolvedIncidentsToday: 0,
        averageResponseMinutes: null,
        averageResolutionMinutes: null,
        monthlyEmergencyExpensesPaise: 0,
      },
      vehicleLocations: [],
      highPriorityAlerts: [],
      recentSosRequests: [],
      pendingAssistanceRequests: [],
      replacementAvailability: [],
      recentAccidents: [],
      emergencyDirectory: [],
      activeTimeline: [],
    };
  }

  const [
    trackedRes,
    incidents,
    breakdowns,
    accidents,
    mechanics,
    towing,
    replacements,
    providers,
    expenses,
    activities,
  ] = await Promise.all([
    ctx.permissions.has("tracking:view")
      ? listTrackedVehicles(ctx, {})
      : Promise.resolve({ vehicles: [] }),
    M.EmergencyIncident.find({ ownerProfileId: ctx.ownerProfileId })
      .sort({ reportedAt: -1 })
      .lean(),
    M.BreakdownRecord.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
    M.AccidentRecord.find({ ownerProfileId: ctx.ownerProfileId })
      .sort({ accidentAt: -1 })
      .lean(),
    M.MechanicAssistance.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
    M.TowingRequest.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
    M.ReplacementVehicleRequest.find({
      ownerProfileId: ctx.ownerProfileId,
    }).lean(),
    M.ServiceProvider.find({
      $or: [
        { ownerProfileId: ctx.ownerProfileId },
        { ownerProfileId: null, verificationStatus: "Verified" },
      ],
    })
      .limit(30)
      .lean(),
    M.VehicleExpense.find({
      ownerProfileId: ctx.ownerProfileId,
      expenseDate: { $gte: range.from, $lte: range.to },
      incidentId: { $ne: null },
    }).lean(),
    M.EmergencyActivityLog.find({ ownerProfileId: ctx.ownerProfileId })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean(),
  ]);

  const vehicles = trackedRes.vehicles;
  const openStatuses = new Set([
    "Reported",
    "Acknowledged",
    "Assistance Assigned",
    "Assistance En Route",
    "Assistance Arrived",
    "Repair In Progress",
    "Replacement Required",
    "Passenger Transfer In Progress",
  ]);

  const activeIncidents = (incidents as any[]).filter((i) =>
    openStatuses.has(i.status),
  );
  const resolvedToday = (incidents as any[]).filter(
    (i) => i.resolvedAt && toIstDateString(i.resolvedAt) === today,
  );

  const respTimes = (incidents as any[])
    .map((i) => i.responseSeconds)
    .filter((v): v is number => typeof v === "number" && v >= 0);
  const resTimes = (incidents as any[])
    .map((i) => i.resolutionSeconds)
    .filter((v): v is number => typeof v === "number" && v >= 0);

  const regMap = new Map(vehicles.map((v) => [v.vehicleId, v.registration]));

  return {
    period: range,
    kpis: {
      totalRunningVehicles: vehicles.filter(
        (v) =>
          v.activeTrip?.status === "On Road" || v.movementState === "Moving",
      ).length,
      vehiclesWithActiveTracking: vehicles.filter(
        (v) => v.trackingStatus === "Live",
      ).length,
      offlineVehicles: vehicles.filter((v) =>
        ["Offline", "Location Unavailable", "Not Connected"].includes(
          v.trackingStatus,
        ),
      ).length,
      activeEmergencyRequests: activeIncidents.length,
      openBreakdownCases: (breakdowns as any[]).filter((b) =>
        ["Open", "In Progress"].includes(b.resolutionStatus),
      ).length,
      openAccidentCases: (accidents as any[]).filter((a) =>
        ["Reported", "Under Investigation", "Repair Scheduled"].includes(
          a.status,
        ),
      ).length,
      vehiclesAwaitingAssistance: activeIncidents.filter((i) =>
        ["Reported", "Acknowledged"].includes(i.status),
      ).length,
      assignedMechanics: (mechanics as any[]).filter(
        (m) => !["Completed", "Cancelled", "Declined"].includes(m.status),
      ).length,
      activeTowingRequests: (towing as any[]).filter(
        (t) => !["Completed", "Cancelled"].includes(t.status),
      ).length,
      replacementVehiclesRequired: (replacements as any[]).filter(
        (r) =>
          !["Transferred", "Journey Resumed", "Cancelled"].includes(
            r.transferStatus,
          ),
      ).length,
      passengersAffected: activeIncidents.reduce(
        (acc, i) => acc + Number(i.passengerCount || 0),
        0,
      ),
      resolvedIncidentsToday: resolvedToday.length,
      averageResponseMinutes: respTimes.length
        ? Math.round(
            (respTimes.reduce((a, b) => a + b, 0) / respTimes.length / 60) * 10,
          ) / 10
        : null,
      averageResolutionMinutes: resTimes.length
        ? Math.round(
            (resTimes.reduce((a, b) => a + b, 0) / resTimes.length / 60) * 10,
          ) / 10
        : null,
      monthlyEmergencyExpensesPaise: (expenses as any[]).reduce(
        (acc, e) => acc + Math.round(Number(e.amountPaise || 0)),
        0,
      ),
    },
    vehicleLocations: vehicles,
    highPriorityAlerts: activeIncidents
      .filter((i) => ["Critical", "High"].includes(i.severity))
      .slice(0, 10)
      .map((i) => ({
        id: String(i._id),
        sosReference: i.sosReference,
        vehicleRegistration: regMap.get(String(i.vehicleId)) || "Vehicle",
        incidentType: i.incidentType,
        severity: i.severity,
        status: i.status,
        reportedAt: i.reportedAt,
      })),
    recentSosRequests: (incidents as any[]).slice(0, 12).map((i) => ({
      ...i,
      id: String(i._id),
      vehicleRegistration: regMap.get(String(i.vehicleId)) || "Vehicle",
    })),
    pendingAssistanceRequests: [
      ...(mechanics as any[])
        .filter((m) => !["Completed", "Cancelled"].includes(m.status))
        .map((m) => ({
          kind: "Mechanic",
          id: String(m._id),
          status: m.status,
          name: m.mechanicName,
        })),
      ...(towing as any[])
        .filter((t) => !["Completed", "Cancelled"].includes(t.status))
        .map((t) => ({
          kind: "Towing",
          id: String(t._id),
          status: t.status,
          name: t.towingProviderName,
        })),
    ],
    replacementAvailability: vehicles.filter(
      (v) =>
        ["Active", "Available"].includes(v.vehicleStatus) &&
        v.emergencyStatus === "None",
    ),
    recentAccidents: (accidents as any[]).slice(0, 8).map((a) => ({
      ...a,
      id: String(a._id),
      vehicleRegistration: regMap.get(String(a.vehicleId)) || "Vehicle",
    })),
    emergencyDirectory: (providers as any[]).map((p) => ({
      ...p,
      id: String(p._id),
    })),
    activeTimeline: (activities as any[]).map((a) => ({
      ...a,
      id: String(a._id),
    })),
  };
}

async function applyCreateEmergencyIncident(
  ctx: AuthorizedOwnerContext,
  input: any,
  actor: {
    role: "driver" | "vehicle_owner" | "operator" | "admin";
    id: string;
  },
  requestId?: string,
) {
  if (actor.role === "vehicle_owner")
    requireOwnerPermission(ctx, "emergency:manage");
  if (!ctx.ownerProfileId)
    return fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);
  await validateEmergencyVehicleLinks(ctx, input);

  if (input.idempotencyKey) {
    const dup: any = await M.EmergencyIncident.findOne({
      ownerProfileId: ctx.ownerProfileId,
      idempotencyKey: input.idempotencyKey,
    }).lean();
    if (dup) {
      return { id: String(dup._id), ...dup, duplicatePrevented: true };
    }
  }

  const lookups = await loadOwnerLookups(ctx);
  const car = lookups.carMap.get(input.vehicleId);
  const bus = lookups.busMap.get(input.vehicleId);
  const operatorId = car?.operatorId || bus?.operatorId || null;
  const reg = car?.registrationNumber || bus?.registration || "Vehicle";

  const sosReference = `SOS-${istToday().replace(/-/g, "")}-${Math.random()
    .toString(36)
    .slice(2, 6)
    .toUpperCase()}`;

  const created: any = await M.EmergencyIncident.create({
    ...input,
    sosReference,
    ownerProfileId: ctx.ownerProfileId,
    operatorId,
    reportedAt: new Date(),
    reportedDateIst: istToday(),
    reportedByRole: actor.role,
    reportedById: actor.id,
    status: "Reported",
  });
  await M.EmergencyEscalationConfig.updateOne(
    { ownerProfileId: ctx.ownerProfileId },
    { $setOnInsert: { ownerProfileId: ctx.ownerProfileId } },
    { upsert: true },
  );

  await M.EmergencyActivityLog.create({
    ownerProfileId: ctx.ownerProfileId,
    incidentId: created._id,
    actorRole: actor.role,
    actorId: actor.id,
    action: "incident.reported",
    toStatus: "Reported",
    notes:
      `${input.incidentType} (${input.severity}): ${input.description}`.slice(
        0,
        280,
      ),
  });

  // Start downtime tracking cleanly
  await M.VehicleDowntimeRecord.create({
    ownerProfileId: ctx.ownerProfileId,
    vehicleId: created.vehicleId,
    incidentId: created._id,
    breakdownStartAt: created.reportedAt,
    tripsAffectedCount: input.tripId ? 1 : 0,
  });

  if (
    created.severity === "Critical" ||
    created.incidentType === "Vehicle Accident"
  )
    await ensureSafetyHold(created, actor.id);
  // Update vehicle status safely without cancelling passenger bookings!
  await evaluateVehicleReadinessAndUpdateStatus(
    input.vehicleId,
    ctx.ownerProfileId,
  );

  await M.OwnerNotification.create({
    ownerProfileId: ctx.ownerProfileId,
    operatorId: operatorId || undefined,
    category: "vehicle",
    title: `SOS ${sosReference} (${input.severity}): ${reg}`,
    message: `${input.incidentType} reported by ${actor.role}. ${input.description}`,
  });

  if (operatorId) {
    const now = new Date();
    await M.OperationalIssue.updateOne(
      {
        operatorId,
        key: `owner-sos:${input.vehicleId}:${String(created._id)}`,
      },
      {
        $set: {
          code: "OWNER_EMERGENCY_SOS",
          resourceId: input.vehicleId,
          tripId: input.tripId || undefined,
          category: "Inventory",
          status: "Open",
          lastSeenAt: now,
        },
        $setOnInsert: { firstSeenAt: now },
      },
      { upsert: true },
    );
  }

  await M.Audit.create({
    actorId: actor.id,
    operatorId: operatorId || undefined,
    action: "owner.emergency.sos.create",
    resource: "EmergencyIncident",
    resourceId: String(created._id),
    requestId,
    metadata: {
      ownerProfileId: String(ctx.ownerProfileId),
      vehicleId: input.vehicleId,
      sosReference,
      severity: input.severity,
    },
  });

  const lifeThreatening = [
    "Vehicle Accident",
    "Medical Emergency",
    "Fire Emergency",
  ].includes(input.incidentType);

  return {
    id: String(created._id),
    ...created.toObject(),
    officialEmergencyWarning: lifeThreatening
      ? "Contact Police (112), Ambulance (108), or Fire (101) immediately. CRS does not automatically dispatch public emergency services."
      : null,
  };
}

export async function listEmergencyIncidents(
  ctx: AuthorizedOwnerContext,
  query: {
    status?: string;
    severity?: string;
    vehicleId?: string;
    from?: string;
    to?: string;
  } = {},
) {
  requireOwnerPermission(ctx, "emergency:view");
  if (!ctx.ownerProfileId) return { items: [] };
  const filter: Record<string, unknown> = {
    ownerProfileId: ctx.ownerProfileId,
  };
  if (query.status) filter.status = query.status;
  if (query.severity) filter.severity = query.severity;
  if (query.vehicleId) {
    requireAuthorizedVehicle(ctx, query.vehicleId);
    filter.vehicleId = new mongoose.Types.ObjectId(query.vehicleId);
  }
  if (query.from || query.to) {
    const rd: Record<string, string> = {};
    if (query.from) rd.$gte = query.from;
    if (query.to) rd.$lte = query.to;
    filter.reportedDateIst = rd;
  }
  const [lookups, rows] = await Promise.all([
    loadOwnerLookups(ctx),
    M.EmergencyIncident.find(filter).sort({ reportedAt: -1 }).lean(),
  ]);
  return {
    items: (rows as any[]).map((i) => {
      const car = lookups.carMap.get(String(i.vehicleId));
      const bus = lookups.busMap.get(String(i.vehicleId));
      return {
        ...i,
        id: String(i._id),
        vehicleId: String(i.vehicleId),
        vehicleRegistration:
          car?.registrationNumber || bus?.registration || "Vehicle",
      };
    }),
  };
}

export async function getEmergencyIncidentDetail(
  ctx: AuthorizedOwnerContext,
  incidentId: string,
) {
  requireOwnerPermission(ctx, "emergency:view");
  const inc: any = await M.EmergencyIncident.findOne({
    _id: incidentId,
    ownerProfileId: ctx.ownerProfileId,
  }).lean();
  if (!inc) fail(404, "INCIDENT_NOT_FOUND", "Emergency incident not found");

  const [
    timeline,
    breakdowns,
    mechanics,
    towing,
    replacements,
    accidents,
    expenses,
  ] = await Promise.all([
    M.EmergencyActivityLog.find({ incidentId: inc._id })
      .sort({ createdAt: 1 })
      .lean(),
    M.BreakdownRecord.find({ incidentId: inc._id }).lean(),
    M.MechanicAssistance.find({ incidentId: inc._id }).lean(),
    M.TowingRequest.find({ incidentId: inc._id }).lean(),
    M.ReplacementVehicleRequest.find({ incidentId: inc._id }).lean(),
    M.AccidentRecord.find({ incidentId: inc._id }).lean(),
    M.VehicleExpense.find({ incidentId: inc._id }).lean(),
  ]);

  return {
    incident: { ...inc, id: String(inc._id) },
    timeline,
    breakdowns,
    mechanics,
    towing,
    replacements,
    accidents,
    expenses,
  };
}

async function applyTransitionIncidentStatus(
  ctx: AuthorizedOwnerContext,
  incidentId: string,
  input: { status: string; notes?: string },
  actor: { role: string; id: string },
  requestId?: string,
) {
  if (actor.role === "vehicle_owner")
    requireOwnerPermission(ctx, "emergency:manage");
  const inc: any = await M.EmergencyIncident.findOne({
    _id: incidentId,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (!inc) fail(404, "INCIDENT_NOT_FOUND", "Emergency incident not found");

  const allowed = ALLOWED_TRANSITIONS[inc.status] || [];
  if (!allowed.includes(input.status)) {
    fail(
      409,
      "INVALID_STATUS_TRANSITION",
      `Cannot transition incident from '${inc.status}' to '${input.status}'`,
    );
  }

  const prevStatus = inc.status;
  if (["Resolved", "Closed", "Cancelled"].includes(input.status)) {
    const active = await M.EmergencyReservation.exists({
      incidentId: inc._id,
      activeVehicleId: { $exists: true },
    });
    if (!active && ["Resolved", "Closed"].includes(input.status) && inc.tripId && await M.ReplacementVehicleRequest.exists({ incidentId: inc._id })) {
      const bookings: any[] = await M.Booking.find({ tripId: inc.tripId, status: "Confirmed" }).select("passengers").lean();
      for (const booking of bookings) for (let passengerIndex = 0; passengerIndex < booking.passengers.length; passengerIndex++) {
        if (!await M.EmergencyPassengerAllocation.exists({ incidentId: inc._id, passengerKey: `${booking._id}:${passengerIndex}`, status: { $in: ["Journey Resumed", "Alternative Completed"] } })) return fail(409, "PASSENGERS_AWAITING_ASSISTANCE", "Record journey continuation or confirmed alternative arrangements for every affected booked passenger");
      }
    }
    if (active && input.status !== "Cancelled")
      return fail(
        409,
        "ACTIVE_REPLACEMENT",
        "Complete the replacement journey and release reservations before resolving the incident",
      );
    if (input.status === "Cancelled") {
      const { releaseEmergencyReservation } =
        await import("./owner-emergency-lifecycle.service.js");
      const reservations: any[] = await M.EmergencyReservation.find({
        incidentId: inc._id,
        activeVehicleId: { $exists: true },
      });
      for (const reservation of reservations)
        await releaseEmergencyReservation(
          ctx,
          reservation,
          "Cancelled",
          "Incident cancelled",
        );
      await M.ReplacementVehicleRequest.updateMany(
        {
          incidentId: inc._id,
          transferStatus: { $nin: ["Journey Resumed", "Cancelled"] },
        },
        { $set: { transferStatus: "Cancelled" } },
      );
      await M.EmergencyPassengerAllocation.updateMany(
        { incidentId: inc._id, status: "Allocated" },
        { $set: { status: "Cancelled" }, $unset: { activeSeatKey: 1 } },
      );
    }
  }
  const now = new Date();
  inc.status = input.status;
  if (input.status === "Acknowledged" && !inc.acknowledgedAt) {
    inc.acknowledgedAt = now;
    inc.responseSeconds = Math.max(
      0,
      Math.round((now.getTime() - new Date(inc.reportedAt).getTime()) / 1000),
    );
  }
  if (["Resolved", "Closed"].includes(input.status)) {
    if (!inc.resolvedAt) {
      inc.resolvedAt = now;
      inc.resolutionSeconds = Math.max(
        0,
        Math.round((now.getTime() - new Date(inc.reportedAt).getTime()) / 1000),
      );
    }
    if (input.notes) inc.resolutionNotes = input.notes;

    const dtMinutes = Math.max(
      1,
      Math.round((now.getTime() - new Date(inc.reportedAt).getTime()) / 60_000),
    );
    await M.VehicleDowntimeRecord.updateOne(
      { incidentId: inc._id },
      {
        $set: {
          recoveryAt: now,
          totalDowntimeMinutes: dtMinutes,
          unavailableDays: Math.max(1, Math.ceil(dtMinutes / 1440)),
          maintenanceCompleted: true,
        },
      },
    );
  }
  await inc.save();

  await M.EmergencyActivityLog.create({
    ownerProfileId: inc.ownerProfileId,
    incidentId: inc._id,
    actorRole: actor.role,
    actorId: actor.id,
    action: "incident.status.change",
    fromStatus: prevStatus,
    toStatus: input.status,
    notes: input.notes,
  });

  const readiness = await evaluateVehicleReadinessAndUpdateStatus(
    String(inc.vehicleId),
    inc.ownerProfileId,
  );

  if (
    ["Resolved", "Closed", "Cancelled"].includes(input.status) &&
    inc.operatorId
  ) {
    await M.OperationalIssue.updateMany(
      {
        operatorId: inc.operatorId,
        key: `owner-sos:${String(inc.vehicleId)}:${String(inc._id)}`,
      },
      { $set: { status: "Resolved", resolvedAt: now } },
    );
  }

  await M.Audit.create({
    actorId: actor.id,
    operatorId: inc.operatorId || undefined,
    action: "owner.emergency.status.update",
    resource: "EmergencyIncident",
    resourceId: String(inc._id),
    requestId,
    metadata: {
      fromStatus: prevStatus,
      toStatus: input.status,
      readyForDispatch: readiness.readyForDispatch,
    },
  });

  return {
    id: String(inc._id),
    status: inc.status,
    responseSeconds: inc.responseSeconds,
    resolutionSeconds: inc.resolutionSeconds,
    vehicleReadiness: readiness,
  };
}

export async function listBreakdowns(
  ctx: AuthorizedOwnerContext,
  vehicleId?: string,
) {
  requireOwnerPermission(ctx, "emergency:view");
  if (!ctx.ownerProfileId) return { items: [] };
  const filter: Record<string, unknown> = {
    ownerProfileId: ctx.ownerProfileId,
  };
  if (vehicleId) {
    requireAuthorizedVehicle(ctx, vehicleId);
    filter.vehicleId = new mongoose.Types.ObjectId(vehicleId);
  }
  const [lookups, rows] = await Promise.all([
    loadOwnerLookups(ctx),
    M.BreakdownRecord.find(filter).sort({ breakdownAt: -1 }).lean(),
  ]);
  return {
    items: (rows as any[]).map((b) => {
      const car = lookups.carMap.get(String(b.vehicleId));
      const bus = lookups.busMap.get(String(b.vehicleId));
      return {
        ...b,
        id: String(b._id),
        vehicleId: String(b.vehicleId),
        vehicleRegistration:
          car?.registrationNumber || bus?.registration || "Vehicle",
      };
    }),
  };
}

async function applyCreateBreakdown(
  ctx: AuthorizedOwnerContext,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "emergency:manage");
  if (!ctx.ownerProfileId)
    return fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);
  await validateEmergencyVehicleLinks(ctx, input);

  let incidentId = input.incidentId;
  let sosReference = "";

  if (!incidentId) {
    const inc = await createEmergencyIncident(
      ctx,
      {
        vehicleId: input.vehicleId,
        tripId: input.tripId || null,
        driverId: input.driverId || null,
        incidentType: input.category,
        severity: input.severity || "High",
        description: input.problemDescription,
        manualAddress: input.location,
        passengerCount: input.passengerCount || 0,
        photoAttachmentIds: input.photoAttachmentIds || [],
        assistanceRequired: {
          mechanic: Boolean(input.mechanicRequired),
          towing: Boolean(input.towingRequired),
          replacement: Boolean(input.replacementRequired),
          medicalOrPolice: false,
        },
      },
      { role: "vehicle_owner", id: ctx.userId },
      requestId,
    );
    incidentId = inc.id;
    sosReference = inc.sosReference;
  } else {
    const existingInc: any = await M.EmergencyIncident.findOne({
      _id: incidentId,
      ownerProfileId: ctx.ownerProfileId,
    }).lean();
    if (!existingInc)
      return fail(404, "INCIDENT_NOT_FOUND", "Linked incident not found");
    sosReference = existingInc.sosReference;
  }

  const { severity: _severity, ...breakdownInput } = input;
  const created: any = await M.BreakdownRecord.create({
    ...breakdownInput,
    ownerProfileId: ctx.ownerProfileId,
    incidentId,
    sosReference,
    breakdownAt: new Date(),
  });

  if (input.repairCostPaise > 0) {
    await M.VehicleExpense.updateOne(
      {
        ownerProfileId: ctx.ownerProfileId,
        sourceModule: "Breakdown",
        sourceRecordId: String(created._id),
      },
      {
        $set: {
          vehicleId: created.vehicleId,
          incidentId,
          category: "Emergency Mechanic Charges",
          expenseType: "Operating",
          expenseDate: istToday(),
          amountPaise: input.repairCostPaise,
          paidBy: input.paidBy || "Owner",
          approvalStatus: "Approved",
          notes: `Breakdown ${sosReference}: ${input.problemDescription}`.slice(
            0,
            250,
          ),
          updatedBy: ctx.userId,
        },
        $setOnInsert: { createdBy: ctx.userId },
      },
      { upsert: true },
    );
  }

  return { id: String(created._id), ...created.toObject() };
}

async function applyUpdateBreakdown(
  ctx: AuthorizedOwnerContext,
  breakdownId: string,
  input: any,
) {
  requireOwnerPermission(ctx, "emergency:manage");
  return atomicEmergency(async () => {
    const doc: any = await M.BreakdownRecord.findOne({
      _id: breakdownId,
      ownerProfileId: ctx.ownerProfileId,
    });
    if (!doc) return fail(404, "NOT_FOUND", "Breakdown record not found");

    Object.assign(doc, input);

    // Sync resolved breakdown into Phase 2 VehicleMaintenanceRecord without duplication
    if (
      ["Resolved", "Closed"].includes(doc.resolutionStatus) &&
      !doc.maintenanceRecordId
    ) {
      const [maint]: any[] = await M.VehicleMaintenanceRecord.create(
        [
          {
            ownerProfileId: doc.ownerProfileId,
            vehicleId: doc.vehicleId,
            operatorId: doc.operatorId || null,
            category: "Preventive Maintenance",
            problemDescription: `Breakdown ${doc.sosReference}: ${doc.problemDescription}`,
            serviceDate: istToday(),
            sparePartsUsed: [],
            sparePartsCostPaise: 0,
            labourCostPaise: doc.repairCostPaise || 0,
            taxAmountPaise: 0,
            totalCostPaise: doc.repairCostPaise || 0,
            paidBy: doc.paidBy || "Owner",
            status: "Completed",
            actualCompletionDate: istToday(),
            notes:
              doc.repairDetails || "Created from Phase 3 Breakdown resolution",
            createdBy: ctx.userId,
            updatedBy: ctx.userId,
          },
        ],
        {},
      );
      doc.maintenanceRecordId = maint._id;
    }

    if (doc.maintenanceRecordId) {
      await M.VehicleMaintenanceRecord.updateOne(
        { _id: doc.maintenanceRecordId },
        {
          $set: {
            labourCostPaise: doc.repairCostPaise || 0,
            totalCostPaise: doc.repairCostPaise || 0,
            paidBy: doc.paidBy || "Owner",
            notes:
              doc.repairDetails || "Created from Phase 3 Breakdown resolution",
          },
        },
        {},
      );
    }
    await doc.save({});

    if (doc.repairCostPaise > 0 || input.repairCostPaise === 0) {
      await M.VehicleExpense.updateOne(
        {
          ownerProfileId: doc.ownerProfileId,
          sourceModule: "Breakdown",
          sourceRecordId: String(doc._id),
        },
        {
          $set: {
            vehicleId: doc.vehicleId,
            incidentId: doc.incidentId,
            category: "Emergency Mechanic Charges",
            expenseType: "Operating",
            expenseDate: istToday(),
            amountPaise: doc.repairCostPaise,
            paidBy: doc.paidBy || "Owner",
            approvalStatus: "Approved",
            notes: `Breakdown ${doc.sosReference}`,
            updatedBy: ctx.userId,
          },
          $setOnInsert: { createdBy: ctx.userId },
        },
        { upsert: true },
      );
    }

    return { id: String(doc._id), ...doc.toObject() };
  });
}

export async function createEmergencyIncident(
  ...args: Parameters<typeof applyCreateEmergencyIncident>
) {
  const input: any = args[1];
  return durableEmergency(
    args[0],
    "createEmergencyIncident",
    args.slice(1),
    input?.idempotencyKey || (args[0] as any).emergencyOperationKey,
    async () => {
      const cleanArgs = [...args] as Parameters<
        typeof applyCreateEmergencyIncident
      >;

      return applyCreateEmergencyIncident(...cleanArgs);
    },
  );
}

export async function transitionIncidentStatus(
  ...args: Parameters<typeof applyTransitionIncidentStatus>
) {
  const input: any = args[2];
  return durableEmergency(
    args[0],
    "transitionIncidentStatus",
    args.slice(1),
    input?.idempotencyKey || (args[0] as any).emergencyOperationKey,
    async () => {
      const cleanArgs = [...args] as Parameters<
        typeof applyTransitionIncidentStatus
      >;
      if (input && typeof input === "object") {
        const { idempotencyKey: _key, ...clean } = input;
        (cleanArgs as any)[2] = clean;
      }
      return applyTransitionIncidentStatus(...cleanArgs);
    },
  );
}

export async function createBreakdown(
  ...args: Parameters<typeof applyCreateBreakdown>
) {
  const input: any = args[1];
  return durableEmergency(
    args[0],
    "createBreakdown",
    args.slice(1),
    input?.idempotencyKey || (args[0] as any).emergencyOperationKey,
    async () => {
      const cleanArgs = [...args] as Parameters<typeof applyCreateBreakdown>;
      if (input && typeof input === "object") {
        const { idempotencyKey: _key, ...clean } = input;
        (cleanArgs as any)[1] = clean;
      }
      return applyCreateBreakdown(...cleanArgs);
    },
  );
}

export async function updateBreakdown(
  ...args: Parameters<typeof applyUpdateBreakdown>
) {
  const input: any = args[2];
  return durableEmergency(
    args[0],
    "updateBreakdown",
    args.slice(1),
    input?.idempotencyKey || (args[0] as any).emergencyOperationKey,
    async () => {
      const cleanArgs = [...args] as Parameters<typeof applyUpdateBreakdown>;
      if (input && typeof input === "object") {
        const { idempotencyKey: _key, ...clean } = input;
        (cleanArgs as any)[2] = clean;
      }
      return applyUpdateBreakdown(...cleanArgs);
    },
  );
}
