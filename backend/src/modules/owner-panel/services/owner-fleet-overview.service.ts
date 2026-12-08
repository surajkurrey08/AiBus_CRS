import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import {
  addDaysIst,
  istToday,
  loadOwnerLookups,
  resolveDatePreset,
  resolveVehicleObjectId,
  toIstDateString,
  computeBookingFinancials,
  findOwnerTrips,
} from "./owner-shared.service.js";
import { computeDocumentStatus } from "./owner-compliance.service.js";
import { getOwnerVehicleDetail } from "./owner-vehicles.service.js";

export async function getOwnerFleetOverview(
  ctx: AuthorizedOwnerContext,
  query: { preset?: string; from?: string; to?: string },
) {
  requireOwnerPermission(ctx, "maintenance:view");
  const range = resolveDatePreset(query.preset || "thisMonth", query.from, query.to);
  const today = istToday();
  const soon30 = addDaysIst(today, 30);

  if (!ctx.ownerProfileId) {
    return {
      period: range,
      kpis: {
        totalFleetVehicles: 0,
        activeVehicles: 0,
        availableVehicles: 0,
        underMaintenanceVehicles: 0,
        underRepairVehicles: 0,
        breakdownVehicles: 0,
        documentsExpiringSoon: 0,
        expiredDocuments: 0,
        upcomingServices: 0,
        totalMaintenanceExpensesPaise: 0,
        totalFuelExpensesPaise: 0,
        totalDrivers: 0,
        availableDrivers: 0,
        driversWithExpiringLicences: 0,
        totalOperatingExpensesPaise: 0,
      },
      charts: {
        monthlyMaintenanceExpenses: [],
        vehicleWiseMaintenanceCosts: [],
        fuelConsumptionTrends: [],
        fleetAvailability: [],
        vehicleDowntime: [],
        documentComplianceStatus: [],
        vehicleWiseProfitability: [],
      },
    };
  }

  const [lookups, maintRows, schedRows, docRows, insRows, driverRows, fuelRows, expRows, trips] =
    await Promise.all([
      loadOwnerLookups(ctx),
      M.VehicleMaintenanceRecord.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
      M.VehicleMaintenanceSchedule.find({ ownerProfileId: ctx.ownerProfileId, active: true }).lean(),
      M.OwnerVehicleDocument.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
      M.VehicleInsurancePolicy.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
      M.OwnerDriverProfile.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
      M.VehicleFuelRecord.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
      M.VehicleExpense.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
      findOwnerTrips(ctx, {}),
    ]);

  const tripIds = trips.map((t: any) => t._id);
  const bookings: any[] = tripIds.length
    ? await M.Booking.find({ tripId: { $in: tripIds }, status: "Confirmed" }).lean()
    : [];

  const allVehicles = [
    ...[...lookups.carMap.values()].map((c: any) => ({
      id: String(c._id),
      registration: c.registrationNumber || c.registration,
      status: c.status || "Active",
    })),
    ...[...lookups.busMap.values()].map((b: any) => ({
      id: String(b._id),
      registration: b.registration,
      status: b.status || "Active",
    })),
  ];
  const regMap = new Map(allVehicles.map((v) => [v.id, v.registration]));

  let activeVehicles = 0;
  let availableVehicles = 0;
  let underMaintenanceVehicles = 0;
  let underRepairVehicles = 0;
  let breakdownVehicles = 0;

  for (const v of allVehicles) {
    if (["Active", "Available", "Assigned", "On Trip"].includes(v.status)) activeVehicles += 1;
    if (v.status === "Available" || v.status === "Active") availableVehicles += 1;
    if (v.status === "Under Maintenance" || v.status === "Maintenance") {
      underMaintenanceVehicles += 1;
    }
    if (v.status === "Breakdown") breakdownVehicles += 1;
  }

  underRepairVehicles = (maintRows as any[]).filter(
    (m) =>
      ["In Progress", "Waiting for Spare Parts"].includes(m.status) &&
      m.category.includes("Repair"),
  ).length;

  // Docs + Insurance compliance counts
  let docsValid = 0;
  let documentsExpiringSoon = 0;
  let expiredDocuments = 0;
  let docsMissing = 0;

  for (const d of docRows as any[]) {
    const st = computeDocumentStatus(d);
    if (st === "Valid") docsValid += 1;
    else if (st === "Expiring Soon") documentsExpiringSoon += 1;
    else if (st === "Expired") expiredDocuments += 1;
    else if (st === "Missing") docsMissing += 1;
  }
  for (const ins of insRows as any[]) {
    if (ins.status === "Superseded") continue;
    if (ins.expiryDate < today) expiredDocuments += 1;
    else if (ins.expiryDate <= soon30) documentsExpiringSoon += 1;
    else docsValid += 1;
  }

  const upcomingServices = (schedRows as any[]).filter(
    (s) => s.nextDueDate && s.nextDueDate <= soon30,
  ).length;

  const monthlyMaintMap = new Map<string, number>();
  const vehicleMaintMap = new Map<string, { registration: string; costPaise: number; downtimeHours: number }>();
  let totalMaintenanceExpensesPaise = 0;

  for (const m of maintRows as any[]) {
    if (m.status === "Cancelled") continue;
    const cost = Math.round(Number(m.totalCostPaise || 0));
    const dt = Number(m.downtimeHours || 0);
    if (m.serviceDate >= range.from && m.serviceDate <= range.to) {
      totalMaintenanceExpensesPaise += cost;
    }
    const mk = String(m.serviceDate || "").slice(0, 7);
    if (mk) monthlyMaintMap.set(mk, (monthlyMaintMap.get(mk) || 0) + cost);

    const vid = String(m.vehicleId);
    const cur = vehicleMaintMap.get(vid) || {
      registration: regMap.get(vid) || "Vehicle",
      costPaise: 0,
      downtimeHours: 0,
    };
    cur.costPaise += cost;
    cur.downtimeHours += dt;
    vehicleMaintMap.set(vid, cur);
  }

  let totalFuelExpensesPaise = 0;
  const fuelTrendMap = new Map<string, { month: string; quantity: number; costPaise: number }>();
  for (const f of fuelRows as any[]) {
    const c = Math.round(Number(f.totalCostPaise || 0));
    if (f.entryDateIst >= range.from && f.entryDateIst <= range.to) {
      totalFuelExpensesPaise += c;
    }
    const mk = String(f.entryDateIst || "").slice(0, 7);
    const cur = fuelTrendMap.get(mk) || { month: mk, quantity: 0, costPaise: 0 };
    cur.quantity += Number(f.quantity || 0);
    cur.costPaise += c;
    fuelTrendMap.set(mk, cur);
  }

  let totalOperatingExpensesPaise = 0;
  const expenseByVehicle = new Map<string, number>();
  for (const ex of expRows as any[]) {
    if (ex.approvalStatus === "Rejected" || ex.expenseType !== "Operating") continue;
    if (ex.expenseDate >= range.from && ex.expenseDate <= range.to) {
      const amt = Math.round(Number(ex.amountPaise || 0));
      totalOperatingExpensesPaise += amt;
      if (ex.vehicleId) {
        const vid = String(ex.vehicleId);
        expenseByVehicle.set(vid, (expenseByVehicle.get(vid) || 0) + amt);
      }
    }
  }

  const tripMap = new Map(trips.map((t: any) => [String(t._id), t]));
  const earningsByVehicle = new Map<string, number>();
  for (const b of bookings) {
    const trip = tripMap.get(String(b.tripId));
    if (!trip) continue;
    const bDate = toIstDateString(b.createdAt);
    if (bDate < range.from || bDate > range.to) continue;
    const fin = computeBookingFinancials(
      b,
      trip,
      lookups.agreements,
      lookups.refundByBookingId,
    );
    const vid = resolveVehicleObjectId(trip);
    if (vid) {
      earningsByVehicle.set(vid, (earningsByVehicle.get(vid) || 0) + fin.ownerPayablePaise);
    }
  }

  const totalDrivers = driverRows.length;
  const availableDrivers = (driverRows as any[]).filter(
    (d) => d.availabilityStatus === "Available",
  ).length;
  const driversWithExpiringLicences = (driverRows as any[]).filter(
    (d) => d.licenceExpiryDate && d.licenceExpiryDate <= soon30,
  ).length;

  const availabilityCounts = new Map<string, number>();
  for (const v of allVehicles) {
    availabilityCounts.set(v.status, (availabilityCounts.get(v.status) || 0) + 1);
  }

  return {
    period: range,
    kpis: {
      totalFleetVehicles: allVehicles.length,
      activeVehicles,
      availableVehicles,
      underMaintenanceVehicles,
      underRepairVehicles,
      breakdownVehicles,
      documentsExpiringSoon,
      expiredDocuments,
      upcomingServices,
      totalMaintenanceExpensesPaise,
      totalFuelExpensesPaise,
      totalDrivers,
      availableDrivers,
      driversWithExpiringLicences,
      totalOperatingExpensesPaise,
    },
    charts: {
      monthlyMaintenanceExpenses: [...monthlyMaintMap.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([month, costPaise]) => ({ month, costPaise })),
      vehicleWiseMaintenanceCosts: [...vehicleMaintMap.values()],
      fuelConsumptionTrends: [...fuelTrendMap.values()].sort((a, b) =>
        a.month.localeCompare(b.month),
      ),
      fleetAvailability: [...availabilityCounts.entries()].map(([status, count]) => ({
        status,
        count,
      })),
      vehicleDowntime: [...vehicleMaintMap.values()].map((v) => ({
        registration: v.registration,
        downtimeHours: v.downtimeHours,
      })),
      documentComplianceStatus: [
        { status: "Valid", count: docsValid },
        { status: "Expiring Soon", count: documentsExpiringSoon },
        { status: "Expired", count: expiredDocuments },
        { status: "Missing", count: docsMissing },
      ],
      vehicleWiseProfitability: allVehicles.map((v) => {
        const earningsPaise = earningsByVehicle.get(v.id) || 0;
        const expensesPaise = expenseByVehicle.get(v.id) || 0;
        return {
          vehicleId: v.id,
          registration: v.registration,
          earningsPaise,
          expensesPaise,
          estimatedProfitPaise: earningsPaise - expensesPaise,
        };
      }),
    },
  };
}

export async function getVehicleHealthProfile(
  ctx: AuthorizedOwnerContext,
  vehicleId: string,
) {
  const detail = await getOwnerVehicleDetail(ctx, vehicleId);
  const vid = new mongoose.Types.ObjectId(vehicleId);
  const today = istToday();
  const soon30 = addDaysIst(today, 30);

  const [
    maintenance,
    schedules,
    documents,
    insurance,
    fuel,
    tyres,
    batteries,
    driverAssignments,
    inspections,
    expenses,
    trips,
    audits,
    latestLocation,
    locationEvents,
    incidents,
    breakdowns,
    accidents,
    downtime,
  ] = await Promise.all([
    M.VehicleMaintenanceRecord.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid })
      .sort({ serviceDate: -1 })
      .limit(30)
      .lean(),
    M.VehicleMaintenanceSchedule.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid }).lean(),
    M.OwnerVehicleDocument.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid }).lean(),
    M.VehicleInsurancePolicy.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid })
      .sort({ expiryDate: -1 })
      .lean(),
    M.VehicleFuelRecord.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid })
      .sort({ entryAt: -1 })
      .limit(30)
      .lean(),
    M.VehicleTyreRecord.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid }).lean(),
    M.VehicleBatteryRecord.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid }).lean(),
    M.OwnerDriverAssignment.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid })
      .sort({ startDate: -1 })
      .lean(),
    M.VehicleSafetyInspection.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid })
      .sort({ inspectedAt: -1 })
      .limit(20)
      .lean(),
    M.VehicleExpense.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid })
      .sort({ expenseDate: -1 })
      .limit(50)
      .lean(),
    findOwnerTrips(ctx, { $or: [{ carId: vid }, { busId: vid }] }),
    M.Audit.find({
      $or: [{ resourceId: vehicleId }, { "metadata.vehicleId": vehicleId }],
    })
      .sort({ createdAt: -1 })
      .limit(25)
      .lean(),
    ctx.permissions.has("tracking:view") && ctx.activeVehicleIds.some((id) => String(id) === vehicleId) ? M.VehicleLatestLocation.findOne({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid, expiresAt: { $gt: new Date() } }).lean() : null,
    ctx.permissions.has("tracking:view") ? M.VehicleLocationEvent.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid, expiresAt: { $gt: new Date() } })
      .sort({ deviceAt: -1 })
      .limit(50)
      .lean() : [],
    M.EmergencyIncident.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid })
      .sort({ reportedAt: -1 })
      .limit(25)
      .lean(),
    M.BreakdownRecord.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid })
      .sort({ breakdownAt: -1 })
      .limit(25)
      .lean(),
    M.AccidentRecord.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid })
      .sort({ accidentAt: -1 })
      .limit(25)
      .lean(),
    M.VehicleDowntimeRecord.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: vid })
      .sort({ startedAt: -1 })
      .limit(25)
      .lean(),
  ]);

  const tripIds = trips.map((t: any) => t._id);
  const bookings: any[] = tripIds.length
    ? await M.Booking.find({ tripId: { $in: tripIds } }).sort({ createdAt: -1 }).limit(30).lean()
    : [];

  const driverIds = [...new Set(driverAssignments.map((d: any) => d.driverId))];
  const drivers = driverIds.length
    ? await M.OwnerDriverProfile.find({ _id: { $in: driverIds } }).lean()
    : [];
  const driverMap = new Map(drivers.map((d: any) => [String(d._id), d]));

  // Derive honest Health Indicator from recorded inspections, docs & service schedules
  const latestInspection: any = inspections[0] || null;
  const expiredDoc = (documents as any[]).some(
    (d) => computeDocumentStatus(d) === "Expired",
  );
  const expiredIns =
    insurance.length > 0 && (insurance[0] as any).expiryDate < today;
  const overdueService = (schedules as any[]).some(
    (s) => s.active && s.nextDueDate && s.nextDueDate < today,
  );
  const soonService = (schedules as any[]).some(
    (s) => s.active && s.nextDueDate && s.nextDueDate <= soon30,
  );

  let healthStatus:
    | "Good"
    | "Attention Required"
    | "Service Due"
    | "Critical Issue"
    | "Insufficient Data" = "Insufficient Data";
  const healthReasons: string[] = [];

  if (latestInspection?.overallResult === "Failed" || latestInspection?.dispatchBlocked) {
    healthStatus = "Critical Issue";
    healthReasons.push("Latest safety inspection failed / dispatch restricted");
  } else if (expiredDoc || expiredIns) {
    healthStatus = "Critical Issue";
    healthReasons.push("Expired compliance document or insurance policy");
  } else if (overdueService || soonService) {
    healthStatus = "Service Due";
    healthReasons.push("Preventive service schedule due or overdue");
  } else if (
    latestInspection?.overallResult === "Attention Required" ||
    (documents as any[]).some((d) => computeDocumentStatus(d) === "Expiring Soon")
  ) {
    healthStatus = "Attention Required";
    healthReasons.push("Attention required on inspection checklist or expiring documents");
  } else if (latestInspection || maintenance.length > 0 || documents.length > 0) {
    healthStatus = "Good";
    healthReasons.push("Recorded inspections, service schedules, and documents are in good standing");
  } else {
    healthReasons.push("Record a pre-trip safety inspection or servicing log to evaluate vehicle health");
  }

  return {
    ...detail,
    health: {
      indicator: healthStatus,
      reasons: healthReasons,
    },
    tabs: {
      bookings: bookings.map((b: any) => ({
        id: String(b._id),
        pnr: b.pnr || b.reference,
        status: b.status,
        totalPaise: b.totalPaise,
        createdAt: b.createdAt,
      })),
      trips: trips.slice(0, 25).map((t: any) => ({
        id: String(t._id),
        journeyDate: t.journeyDate,
        routeName: t.routeName,
        status: t.status,
      })),
      revenueSummary: {
        grossConfirmedPaise: bookings
          .filter((b: any) => b.status === "Confirmed")
          .reduce((a: number, b: any) => a + Number(b.totalPaise || 0), 0),
        totalExpensesPaise: (expenses as any[]).reduce(
          (a, e) => a + Number(e.amountPaise || 0),
          0,
        ),
      },
      maintenanceHistory: maintenance.map((m: any) => ({ ...m, id: String(m._id) })),
      maintenanceSchedules: schedules.map((s: any) => ({ ...s, id: String(s._id) })),
      documents: documents.map((d: any) => ({
        ...d,
        id: String(d._id),
        computedStatus: computeDocumentStatus(d),
      })),
      insurance: insurance.map((i: any) => ({ ...i, id: String(i._id) })),
      fuelHistory: fuel.map((f: any) => ({ ...f, id: String(f._id) })),
      tyreAndBattery: {
        tyres: tyres.map((t: any) => ({ ...t, id: String(t._id) })),
        batteries: batteries.map((b: any) => ({ ...b, id: String(b._id) })),
      },
      assignedDrivers: driverAssignments.map((a: any) => {
        const drv: any = driverMap.get(String(a.driverId));
        return {
          ...a,
          id: String(a._id),
          driverName: drv?.fullName || "Staff",
          role: drv?.role || "Driver",
          contactNumber: drv?.contactNumber || "",
          licenceExpiryDate: drv?.licenceExpiryDate || null,
        };
      }),
      safetyInspections: inspections.map((i: any) => ({ ...i, id: String(i._id) })),
      expenseHistory: expenses.map((e: any) => ({ ...e, id: String(e._id) })),
      liveLocation: latestLocation || null,
      gpsHistory: locationEvents.map((e: any) => ({ ...e, id: String(e._id) })),
      emergencyHistory: incidents.map((i: any) => ({ ...i, id: String(i._id) })),
      breakdownHistory: breakdowns.map((b: any) => ({ ...b, id: String(b._id) })),
      accidentHistory: accidents.map((a: any) => ({ ...a, id: String(a._id) })),
      downtimeHistory: downtime.map((d: any) => ({ ...d, id: String(d._id) })),
      activityTimeline: audits.map((a: any) => ({
        id: String(a._id),
        action: a.action,
        createdAt: a.createdAt,
        metadata: a.metadata || {},
      })),
    },
  };
}
