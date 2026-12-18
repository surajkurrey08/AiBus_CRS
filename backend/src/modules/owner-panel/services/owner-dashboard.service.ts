import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import type { AuthorizedOwnerContext } from "../middleware/owner-context.middleware.js";
import {
  addDaysIst,
  bookableSeatsOfTrip,
  bookingSourceLabel,
  computeBookingFinancials,
  findOwnerTrips,
  istEndUtc,
  istStartUtc,
  istToday,
  loadOwnerLookups,
  resolveDatePreset,
  resolveVehicleObjectId,
  toIstDateString,
  tripLifecycleStatus,
} from "./owner-shared.service.js";

export async function getOwnerDashboard(
  ctx: AuthorizedOwnerContext,
  query: {
    preset: string;
    from?: string;
    to?: string;
    vehicleId?: string;
    operatorId?: string;
  },
) {
  const today = istToday();
  const range = resolveDatePreset(query.preset, query.from, query.to);
  const lookups = await loadOwnerLookups(ctx);

  const allVehicleRows = [
    ...Array.from(lookups.carMap.values()).map((c: any) => ({
      id: String(c._id),
      kind: "Car" as const,
      registration: c.registrationNumber || c.registration,
      name: c.vehicleName || `${c.make} ${c.model}`,
      category: c.vehicleCategory,
      operatorId: String(c.operatorId),
      status: c.status || "Active",
    })),
    ...Array.from(lookups.busMap.values()).map((b: any) => ({
      id: String(b._id),
      kind: "Bus" as const,
      registration: b.registration,
      name: b.name,
      category: b.type,
      operatorId: String(b.operatorId),
      status: b.status || "Active",
    })),
  ].filter(
    (v) =>
      (!query.vehicleId || v.id === query.vehicleId) &&
      (!query.operatorId || v.operatorId === query.operatorId),
  );

  const vehicleInfoMap = new Map(allVehicleRows.map((v) => [v.id, v]));

  const tripFilter: Record<string, unknown> = {};
  if (query.operatorId && mongoose.isValidObjectId(query.operatorId)) {
    tripFilter.operatorId = new mongoose.Types.ObjectId(query.operatorId);
  }
  if (query.vehicleId && mongoose.isValidObjectId(query.vehicleId)) {
    const vid = new mongoose.Types.ObjectId(query.vehicleId);
    tripFilter.$or = [{ carId: vid }, { busId: vid }];
  }

  const trips = await findOwnerTrips(ctx, tripFilter);
  const tripIds = trips.map((t: any) => t._id);
  const tripMap = new Map<string, any>(trips.map((t: any) => [String(t._id), t]));

  const rangeStart = istStartUtc(range.from);
  const rangeEnd = istEndUtc(range.to);
  const todayStart = istStartUtc(today);
  const todayEnd = istEndUtc(today);

  const bookings: any[] = tripIds.length
    ? await M.Booking.find({
        tripId: { $in: tripIds },
        createdAt: {
          $gte: new Date(
            Math.min(rangeStart.getTime(), istStartUtc(addDaysIst(today, -180)).getTime()),
          ),
          $lte: new Date(Math.max(rangeEnd.getTime(), todayEnd.getTime())),
        },
      })
        .sort({ createdAt: -1 })
        .lean()
    : [];

  // Deduplicate bookings strictly by _id
  const uniqueBookings = Array.from(
    new Map(bookings.map((b: any) => [String(b._id), b])).values(),
  );

  let todaysBookings = 0;
  let todaysBookedSeats = 0;
  let todaysCancelledTickets = 0;
  let todaysGrossRevenuePaise = 0;
  let todaysOwnerEarningsPaise = 0;
  const periodSummary = {
    bookings: 0,
    bookedSeats: 0,
    cancelledBookings: 0,
    grossRevenuePaise: 0,
    ownerEarningsPaise: 0,
  };

  const dailyBuckets = new Map<
    string,
    { date: string; bookings: number; cancelled: number; grossPaise: number; ownerEarningsPaise: number }
  >();
  const monthlyBuckets = new Map<
    string,
    { month: string; bookings: number; grossPaise: number; ownerEarningsPaise: number }
  >();
  const vehicleStats = new Map<
    string,
    {
      vehicleId: string;
      registration: string;
      name: string;
      bookings: number;
      grossPaise: number;
      ownerEarningsPaise: number;
      totalCapacity: number;
      bookedSeats: number;
    }
  >();
  for (const v of allVehicleRows) {
    vehicleStats.set(v.id, {
      vehicleId: v.id,
      registration: v.registration,
      name: v.name,
      bookings: 0,
      grossPaise: 0,
      ownerEarningsPaise: 0,
      totalCapacity: 0,
      bookedSeats: 0,
    });
  }

  const sourceBuckets = new Map<
    string,
    { source: string; label: string; bookings: number; grossPaise: number }
  >();

  const recentBookings: any[] = [];

  for (const b of uniqueBookings) {
    const trip = tripMap.get(String(b.tripId));
    if (!trip) continue;

    const createdAt = new Date(b.createdAt);
    const createdIst = toIstDateString(createdAt);
    const fin = computeBookingFinancials(
      b,
      trip,
      lookups.agreements,
      lookups.refundByBookingId,
    );
    const seatCount = Array.isArray(b.passengers) ? b.passengers.length : 0;

    if (createdAt >= todayStart && createdAt <= todayEnd) {
      if (b.status === "Confirmed") {
        todaysBookings += 1;
        todaysBookedSeats += seatCount;
        todaysGrossRevenuePaise += fin.grossPaise;
        todaysOwnerEarningsPaise += fin.ownerPayablePaise;
      } else if (b.status === "Cancelled") {
        todaysCancelledTickets += 1;
        todaysOwnerEarningsPaise += fin.ownerPayablePaise;
      }
    }

    const monthKey = createdIst.slice(0, 7);
    const mEntry = monthlyBuckets.get(monthKey) || {
      month: monthKey,
      bookings: 0,
      grossPaise: 0,
      ownerEarningsPaise: 0,
    };
    if (b.status === "Confirmed") {
      mEntry.bookings += 1;
      mEntry.grossPaise += fin.grossPaise;
    }
    mEntry.ownerEarningsPaise += fin.ownerPayablePaise;
    monthlyBuckets.set(monthKey, mEntry);

    if (createdAt >= rangeStart && createdAt <= rangeEnd) {
      const dEntry = dailyBuckets.get(createdIst) || {
        date: createdIst,
        bookings: 0,
        cancelled: 0,
        grossPaise: 0,
        ownerEarningsPaise: 0,
      };
      if (b.status === "Confirmed") {
        dEntry.bookings += 1;
        dEntry.grossPaise += fin.grossPaise;
        periodSummary.bookings += 1;
        periodSummary.bookedSeats += seatCount;
        periodSummary.grossRevenuePaise += fin.grossPaise;
        periodSummary.ownerEarningsPaise += fin.ownerPayablePaise;
      } else if (b.status === "Cancelled") {
        dEntry.cancelled += 1;
        periodSummary.cancelledBookings += 1;
        periodSummary.ownerEarningsPaise += fin.ownerPayablePaise;
      }
      dEntry.ownerEarningsPaise += fin.ownerPayablePaise;
      dailyBuckets.set(createdIst, dEntry);

      const vId = resolveVehicleObjectId(trip);
      if (vId) {
        const vs = vehicleStats.get(vId) || {
          vehicleId: vId,
          registration: trip.carRegistration || "Vehicle",
          name: trip.vehicleCategory || "Vehicle",
          bookings: 0,
          grossPaise: 0,
          ownerEarningsPaise: 0,
          totalCapacity: 0,
          bookedSeats: 0,
        };
        if (b.status === "Confirmed") {
          vs.bookings += 1;
          vs.grossPaise += fin.grossPaise;
        }
        vs.ownerEarningsPaise += fin.ownerPayablePaise;
        vehicleStats.set(vId, vs);
      }

      if (b.status === "Confirmed") {
        const src = bookingSourceLabel(b);
        const sb = sourceBuckets.get(src.code) || {
          source: src.code,
          label: src.label,
          bookings: 0,
          grossPaise: 0,
        };
        sb.bookings += 1;
        sb.grossPaise += fin.grossPaise;
        sourceBuckets.set(src.code, sb);
      }

      if (recentBookings.length < 10) {
        const op = lookups.operatorMap.get(String(b.operatorId));
        recentBookings.push({
          id: String(b._id),
          reference: b.reference,
          pnr: b.pnr || "—",
          bookingDateIst: createdIst,
          journeyDateIst: trip.journeyDate,
          vehicleRegistration: trip.carRegistration || vehicleInfoMap.get(vId || "")?.registration || "—",
          operatorName: op?.company || "Operator",
          routeName: trip.routeName || "Route",
          seatCount,
          sourceLabel: bookingSourceLabel(b).label,
          status: b.status,
          paymentStatus: b.paymentStatus,
          amountPaise: b.totalPaise,
          ownerEarningsPaise: fin.ownerPayablePaise,
        });
      }
    }
  }

  // Add per-trip agreement earnings for FIXED_RENTAL / PER_TRIP models where applicable
  const now = new Date();
  let upcomingTripsCount = 0;
  let completedTripsCount = 0;
  const upcomingTripsList: any[] = [];

  for (const trip of trips as any[]) {
    const lifecycle = tripLifecycleStatus(trip, now);
    const bookableSeats = bookableSeatsOfTrip(trip);
    const capacity = bookableSeats.length || trip.bookableCapacity || 0;
    const bookedSeats = bookableSeats.filter((s: any) => s.state === "booked").length;

    if (trip.journeyDate >= range.from && trip.journeyDate <= range.to) {
      const vId = resolveVehicleObjectId(trip);
      if (vId && vehicleStats.has(vId) && lifecycle !== "Cancelled") {
        const vs = vehicleStats.get(vId)!;
        vs.totalCapacity += capacity;
        vs.bookedSeats += bookedSeats;
      }
    }

    if (lifecycle === "Completed") {
      completedTripsCount += 1;
    } else if (lifecycle !== "Cancelled" && new Date(trip.departureAt) >= now) {
      upcomingTripsCount += 1;
      upcomingTripsList.push({
        id: String(trip._id),
        tripNumber: trip.tripNumber || "Trip",
        routeName: trip.routeName || "Route",
        registration: trip.carRegistration || "—",
        operatorName:
          lookups.operatorMap.get(String(trip.operatorId))?.company || "Operator",
        journeyDate: trip.journeyDate,
        departureAt: trip.departureAt,
        arrivalAt: trip.arrivalAt,
        capacity,
        bookedSeats,
        availableSeats: Math.max(0, capacity - bookedSeats),
        status: lifecycle,
      });
    }
  }

  upcomingTripsList.sort(
    (a, b) => Date.parse(a.departureAt) - Date.parse(b.departureAt),
  );

  const settlementsFilter: Record<string, unknown> = ctx.ownerProfileId
    ? { ownerProfileId: ctx.ownerProfileId }
    : { _id: { $in: [] } };
  if (query.operatorId && mongoose.isValidObjectId(query.operatorId)) {
    settlementsFilter.operatorId = new mongoose.Types.ObjectId(query.operatorId);
  }
  const settlements = await M.OwnerSettlement.find(settlementsFilter)
    .sort({ settledAt: -1, createdAt: -1 })
    .lean();

  let pendingSettlementsPaise = 0;
  let totalReceivedPaymentsPaise = 0;
  for (const st of settlements as any[]) {
    totalReceivedPaymentsPaise += Math.round(Number(st.paidPaise || 0));
    if (["Pending", "Processing", "Partially Paid", "Disputed"].includes(st.status)) {
      pendingSettlementsPaise += Math.max(0, Math.round(Number(st.outstandingPaise || 0)));
    }
  }

  const recentFinancialTransactions = (settlements as any[])
    .slice(0, 8)
    .map((st) => ({
      id: String(st._id),
      settlementNumber: st.settlementNumber,
      operatorName:
        lookups.operatorMap.get(String(st.operatorId))?.company || "Operator",
      period: `${st.periodFrom} to ${st.periodTo}`,
      netPayablePaise: st.netPayablePaise,
      paidPaise: st.paidPaise,
      outstandingPaise: st.outstandingPaise,
      status: st.status,
      paymentMethod: st.paymentMethod,
      settledAt: st.settledAt || st.createdAt,
    }));

  // Build weekly trends (grouped by week start Monday from dailyBuckets)
  const weeklyMap = new Map<
    string,
    { week: string; bookings: number; grossPaise: number; ownerEarningsPaise: number }
  >();
  for (const d of Array.from(dailyBuckets.values()).sort((a, b) => a.date.localeCompare(b.date))) {
    const dt = new Date(`${d.date}T00:00:00.000Z`);
    const day = dt.getUTCDay();
    const diff = day === 0 ? -6 : 1 - day;
    const weekStart = addDaysIst(d.date, diff);
    const w = weeklyMap.get(weekStart) || {
      week: weekStart,
      bookings: 0,
      grossPaise: 0,
      ownerEarningsPaise: 0,
    };
    w.bookings += d.bookings;
    w.grossPaise += d.grossPaise;
    w.ownerEarningsPaise += d.ownerEarningsPaise;
    weeklyMap.set(weekStart, w);
  }

  const activeVehicles = allVehicleRows.filter((v) =>
    ["Active", "Available", "Assigned", "On Trip"].includes(v.status),
  ).length;
  const inactiveVehicles = allVehicleRows.length - activeVehicles;

  return {
    period: range,
    periodSummary,
    summary: {
      totalVehicles: allVehicleRows.length,
      activeVehicles,
      inactiveVehicles,
      todaysBookings,
      todaysBookedSeats,
      todaysCancelledTickets,
      todaysGrossRevenuePaise,
      todaysOwnerEarningsPaise,
      upcomingTrips: upcomingTripsCount,
      completedTrips: completedTripsCount,
      pendingSettlementsPaise,
      totalReceivedPaymentsPaise,
    },
    charts: {
      dailyBookingTrends: Array.from(dailyBuckets.values()).sort((a, b) =>
        a.date.localeCompare(b.date),
      ),
      weeklyBookingTrends: Array.from(weeklyMap.values()).sort((a, b) =>
        a.week.localeCompare(b.week),
      ),
      monthlyRevenue: Array.from(monthlyBuckets.values())
        .sort((a, b) => a.month.localeCompare(b.month))
        .slice(-6),
      vehicleWiseRevenue: Array.from(vehicleStats.values()).map((v) => ({
        vehicleId: v.vehicleId,
        registration: v.registration,
        name: v.name,
        bookings: v.bookings,
        grossPaise: v.grossPaise,
        ownerEarningsPaise: v.ownerEarningsPaise,
      })),
      vehicleWiseOccupancy: Array.from(vehicleStats.values()).map((v) => ({
        vehicleId: v.vehicleId,
        registration: v.registration,
        name: v.name,
        capacity: v.totalCapacity,
        bookedSeats: v.bookedSeats,
        occupancyPercent:
          v.totalCapacity > 0
            ? Math.round((v.bookedSeats / v.totalCapacity) * 1000) / 10
            : 0,
      })),
      bookingSourceDistribution: Array.from(sourceBuckets.values()),
    },
    recentBookings,
    upcomingTrips: upcomingTripsList.slice(0, 8),
    recentFinancialTransactions,
    filters: {
      vehicles: allVehicleRows.map((v) => ({
        id: v.id,
        label: `${v.registration} · ${v.name}`,
      })),
      operators: Array.from(lookups.operatorMap.entries()).map(([id, o]) => ({
        id,
        name: o.company,
      })),
    },
    agreementConfigured: lookups.agreements.some((a: any) => a.status === "Active"),
  };
}
