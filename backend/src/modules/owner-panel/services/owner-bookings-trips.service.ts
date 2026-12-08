import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { cancelBookingDirect } from "../../../services/inventory.service.js";
import { fail, type Principal } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import {
  bookableSeatsOfTrip,
  bookingSourceLabel,
  computeBookingFinancials,
  findOwnerTrips,
  istEndUtc,
  istStartUtc,
  istToday,
  loadOwnerLookups,
  resolveVehicleObjectId,
  toIstDateString,
  tripLifecycleStatus,
} from "./owner-shared.service.js";

export async function listOwnerBookings(
  ctx: AuthorizedOwnerContext,
  query: {
    category: string;
    bookingFrom?: string;
    bookingTo?: string;
    journeyFrom?: string;
    journeyTo?: string;
    vehicleId?: string;
    vehicleCategory?: string;
    operatorId?: string;
    routeId?: string;
    source?: "operator" | "agent" | "customer" | "external";
    status?: string;
    paymentStatus?: string;
    search: string;
    page: number;
    limit: number;
  },
) {
  requireOwnerPermission(ctx, "bookings:view");
  const today = istToday();
  const lookups = await loadOwnerLookups(ctx);

  const tripFilter: Record<string, unknown> = {};
  if (query.operatorId && mongoose.isValidObjectId(query.operatorId)) {
    tripFilter.operatorId = new mongoose.Types.ObjectId(query.operatorId);
  }
  if (query.routeId && mongoose.isValidObjectId(query.routeId)) {
    tripFilter.routeId = new mongoose.Types.ObjectId(query.routeId);
  }
  if (query.vehicleId && mongoose.isValidObjectId(query.vehicleId)) {
    const vid = new mongoose.Types.ObjectId(query.vehicleId);
    tripFilter.$or = [{ carId: vid }, { busId: vid }];
  }
  if (query.journeyFrom || query.journeyTo) {
    const jd: Record<string, string> = {};
    if (query.journeyFrom) jd.$gte = query.journeyFrom;
    if (query.journeyTo) jd.$lte = query.journeyTo;
    tripFilter.journeyDate = jd;
  }

  const trips = await findOwnerTrips(ctx, tripFilter);
  const tripIds = trips.map((t: any) => t._id);
  const tripMap = new Map<string, any>(trips.map((t: any) => [String(t._id), t]));

  const bookingQuery: Record<string, unknown> = tripIds.length
    ? { tripId: { $in: tripIds } }
    : { _id: { $in: [] } };

  if (query.bookingFrom || query.bookingTo) {
    const createdAt: Record<string, Date> = {};
    if (query.bookingFrom) createdAt.$gte = istStartUtc(query.bookingFrom);
    if (query.bookingTo) createdAt.$lte = istEndUtc(query.bookingTo);
    bookingQuery.createdAt = createdAt;
  }
  if (query.source) bookingQuery.source = query.source;
  if (query.status) bookingQuery.status = query.status;
  if (query.paymentStatus) bookingQuery.paymentStatus = query.paymentStatus;

  const rawBookings: any[] = tripIds.length
    ? await M.Booking.find(bookingQuery).sort({ createdAt: -1 }).lean()
    : [];

  // Prevent double-counting across channels by keying strictly by unique _id
  const bookings = Array.from(
    new Map(rawBookings.map((b: any) => [String(b._id), b])).values(),
  );

  const now = new Date();
  const rows: any[] = [];
  const vehicleSummaryMap = new Map<
    string,
    {
      vehicleId: string;
      registration: string;
      vehicleCategory: string;
      confirmedBookings: number;
      bookedSeats: number;
      cancelledTickets: number;
      capacitySeats: number;
      availableSeats: number;
      occupancyPercent: number;
      revenuePaise: number;
      ownerEarningsPaise: number;
    }
  >();

  // Aggregate trip capacities per vehicle for occupancy without cancelled bookings
  for (const trip of trips as any[]) {
    const vId = resolveVehicleObjectId(trip) || String(trip._id);
    const vDoc = lookups.carMap.get(vId) || lookups.busMap.get(vId);
    const vCategory =
      vDoc?.vehicleCategory || vDoc?.type || trip.vehicleCategory || "Vehicle";
    if (query.vehicleCategory && vCategory !== query.vehicleCategory) continue;

    const entry = vehicleSummaryMap.get(vId) || {
      vehicleId: vId,
      registration:
        vDoc?.registrationNumber || vDoc?.registration || trip.carRegistration || "—",
      vehicleCategory: vCategory,
      confirmedBookings: 0,
      bookedSeats: 0,
      cancelledTickets: 0,
      capacitySeats: 0,
      availableSeats: 0,
      occupancyPercent: 0,
      revenuePaise: 0,
      ownerEarningsPaise: 0,
    };
    if (trip.status !== "Cancelled") {
      const bookable = bookableSeatsOfTrip(trip);
      const cap = bookable.length || trip.bookableCapacity || 0;
      const used = bookable.filter((s: any) => s.state === "booked").length;
      entry.capacitySeats += cap;
      entry.availableSeats += Math.max(0, cap - used);
    }
    vehicleSummaryMap.set(vId, entry);
  }

  for (const b of bookings) {
    const trip = tripMap.get(String(b.tripId));
    if (!trip) continue;
    const vId = resolveVehicleObjectId(trip) || String(trip._id);
    const vDoc = lookups.carMap.get(vId) || lookups.busMap.get(vId);
    const vehicleType =
      vDoc?.vehicleCategory || vDoc?.type || trip.vehicleCategory || "Vehicle";
    if (query.vehicleCategory && vehicleType !== query.vehicleCategory) continue;

    const createdIst = toIstDateString(b.createdAt);
    const depAt = new Date(trip.departureAt);
    const lifecycle = tripLifecycleStatus(trip, now);

    // Category filter matching Section 5 tabs
    if (query.category === "today" && createdIst !== today) continue;
    if (query.category === "upcoming" && !(b.status === "Confirmed" && depAt >= now)) continue;
    if (query.category === "confirmed" && b.status !== "Confirmed") continue;
    if (query.category === "completed" && !(b.status === "Confirmed" && lifecycle === "Completed")) continue;
    if (query.category === "cancelled" && b.status !== "Cancelled") continue;
    if (query.category === "refunds" && !["Refund pending", "Refunded"].includes(b.paymentStatus)) continue;
    if (query.category === "history" && createdIst >= today) continue;

    const op = lookups.operatorMap.get(String(b.operatorId));
    const registration =
      vDoc?.registrationNumber || vDoc?.registration || trip.carRegistration || "—";
    const seatNumbers = Array.isArray(b.passengers)
      ? b.passengers.map((p: any) => p.seat).filter(Boolean)
      : [];

    if (query.search.trim()) {
      const term = query.search.trim().toLowerCase();
      const hay = [
        b.reference,
        b.pnr,
        registration,
        trip.routeName,
        op?.company,
        ...seatNumbers,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(term)) continue;
    }

    const fin = computeBookingFinancials(
      b,
      trip,
      lookups.agreements,
      lookups.refundByBookingId,
    );
    const vs = vehicleSummaryMap.get(vId);
    if (vs) {
      if (b.status === "Confirmed") {
        vs.confirmedBookings += 1;
        vs.bookedSeats += seatNumbers.length;
        vs.revenuePaise += fin.grossPaise;
      } else if (b.status === "Cancelled") {
        vs.cancelledTickets += 1;
      }
      vs.ownerEarningsPaise += fin.ownerPayablePaise;
    }

    const firstPax = Array.isArray(b.passengers) ? b.passengers[0] : null;
    rows.push({
      id: String(b._id),
      bookingId: String(b._id),
      reference: b.reference,
      pnr: b.pnr || "Not issued",
      bookingDateTime: b.createdAt,
      bookingDateIst: createdIst,
      journeyDateIst: trip.journeyDate,
      departureAt: trip.departureAt,
      vehicleId: vId,
      vehicleNumber: registration,
      vehicleType,
      operatorId: String(b.operatorId),
      operatorName: op?.company || "Operator",
      routeName: trip.routeName || "Route",
      boardingPoint: firstPax?.boarding || "—",
      droppingPoint: firstPax?.dropping || "—",
      passengerCount: seatNumbers.length,
      seatNumbers,
      bookingType: b.isFullVehicleBooking ? "Full Vehicle" : "Individual Seats",
      ticketAmountPaise: b.totalPaise,
      ownerEarningsPaise: fin.ownerPayablePaise,
      refundAmountPaise: fin.refundAmountPaise,
      bookingSource: bookingSourceLabel(b),
      paymentStatus: b.paymentStatus,
      bookingStatus: b.status,
    });
  }

  for (const vs of vehicleSummaryMap.values()) {
    vs.occupancyPercent =
      vs.capacitySeats > 0
        ? Math.round((vs.bookedSeats / vs.capacitySeats) * 1000) / 10
        : 0;
  }

  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / query.limit));
  const offset = (query.page - 1) * query.limit;

  return {
    bookings: rows.slice(offset, offset + query.limit),
    vehicleSummary: Array.from(vehicleSummaryMap.values()),
    pagination: { page: query.page, limit: query.limit, total, pages },
    permissions: {
      canModify: ctx.permissions.has("bookings:modify"),
      canCancel: ctx.permissions.has("bookings:cancel"),
      canRequestRefund: ctx.permissions.has("refunds:request"),
    },
  };
}

export async function getOwnerBookingDetail(
  ctx: AuthorizedOwnerContext,
  bookingId: string,
) {
  requireOwnerPermission(ctx, "bookings:view");
  if (!mongoose.isValidObjectId(bookingId)) {
    fail(400, "INVALID_ID", "Invalid booking id");
  }
  const booking: any = await M.Booking.findById(bookingId).lean();
  if (!booking) fail(404, "NOT_FOUND", "Booking not found");

  const trip: any = await M.Trip.findById(booking.tripId).lean();
  if (!trip) fail(404, "NOT_FOUND", "Trip not found");

  const vehicleId = resolveVehicleObjectId(trip);
  const authorized =
    (vehicleId &&
      ctx.historicalVehicleIds.some((id) => String(id) === vehicleId)) ||
    (trip.fleetOwnerId &&
      ctx.fleetOwnerIds.some((id) => String(id) === String(trip.fleetOwnerId)));

  if (!authorized) {
    fail(403, "FORBIDDEN", "You do not have access to this booking");
  }

  const lookups = await loadOwnerLookups(ctx);
  const fin = computeBookingFinancials(
    booking,
    trip,
    lookups.agreements,
    lookups.refundByBookingId,
  );
  const op = lookups.operatorMap.get(String(booking.operatorId));

  // Privacy-safe passenger summary (first name / seat / pickup & drop without exposing PII phone/email unless needed)
  const passengers = Array.isArray(booking.passengers)
    ? booking.passengers.map((p: any) => ({
        name: p.name ? `${String(p.name).split(" ")[0]} (${p.seat})` : p.seat,
        seat: p.seat,
        boarding: p.boarding || "—",
        dropping: p.dropping || "—",
      }))
    : [];

  return {
    booking: {
      id: String(booking._id),
      reference: booking.reference,
      pnr: booking.pnr || "Not issued",
      bookingDateTime: booking.createdAt,
      bookingDateIst: toIstDateString(booking.createdAt),
      journeyDateIst: trip.journeyDate,
      departureAt: trip.departureAt,
      vehicleNumber: trip.carRegistration || "—",
      vehicleType: trip.vehicleCategory || "Vehicle",
      operatorName: op?.company || "Operator",
      routeName: trip.routeName || "Route",
      passengerCount: passengers.length,
      passengers,
      seatNumbers: passengers.map((p: any) => p.seat),
      bookingType: booking.isFullVehicleBooking ? "Full Vehicle" : "Individual Seats",
      ticketAmountPaise: booking.totalPaise,
      grossPaise: booking.grossPaise,
      taxPaise: booking.taxPaise || 0,
      chargePaise: booking.chargePaise || 0,
      discountPaise: booking.discountPaise || 0,
      financials: fin,
      bookingSource: bookingSourceLabel(booking),
      paymentStatus: booking.paymentStatus,
      bookingStatus: booking.status,
      cancelledAt: booking.cancelledAt || null,
      cancellationReason: booking.cancellationReason || null,
    },
  };
}

export async function cancelOwnerAuthorizedBooking(
  ctx: AuthorizedOwnerContext,
  bookingId: string,
  reason: string,
) {
  const detail = await getOwnerBookingDetail(ctx, bookingId);
  const raw: any = await M.Booking.findById(bookingId)
    .select("operatorId createdByUserId bookedByVehicleOwner fleetOwnerId")
    .lean();
  if (!raw) fail(404, "NOT_FOUND", "Booking not found");

  const isOwnCounterBooking =
    String(raw.createdByUserId || "") === ctx.userId &&
    Boolean(raw.bookedByVehicleOwner);

  if (!isOwnCounterBooking && !ctx.permissions.has("bookings:cancel")) {
    if (!ctx.ownerProfileId) {
      fail(404, "NOT_FOUND", "Booking not found");
    }
    requireOwnerPermission(ctx, "bookings:cancel");
  }

  const principal: Principal = {
    userId: ctx.userId,
    operatorId: String(raw.operatorId),
    role: "vehicle_owner",
    sessionId: "owner-panel",
    permissions: ["bookings:write"],
    ownerProfileId: ctx.ownerProfileId ? String(ctx.ownerProfileId) : undefined,
  };
  const result = await cancelBookingDirect(
    principal,
    bookingId,
    reason,
    isOwnCounterBooking
      ? {
          fleetOwnerId: String(
            raw.fleetOwnerId || ctx.fleetOwnerIds[0] || "",
          ),
          scopeFilter: {
            createdByUserId: ctx.userId,
            bookedByVehicleOwner: true,
          },
        }
      : undefined,
  );
  await M.Booking.updateOne(
    { _id: bookingId },
    { $set: { cancelledAt: new Date(), cancellationReason: reason } },
  );
  return {
    ...(typeof result === "object" && result ? result : {}),
    bookingId,
    reference: detail.booking.reference,
    status: "Cancelled",
  };
}

export async function listOwnerTrips(
  ctx: AuthorizedOwnerContext,
  query: {
    from?: string;
    to?: string;
    vehicleId?: string;
    operatorId?: string;
    status?: string;
    search: string;
    page: number;
    limit: number;
  },
) {
  const lookups = await loadOwnerLookups(ctx);
  const filter: Record<string, unknown> = {};
  if (query.from || query.to) {
    const jd: Record<string, string> = {};
    if (query.from) jd.$gte = query.from;
    if (query.to) jd.$lte = query.to;
    filter.journeyDate = jd;
  }
  if (query.operatorId && mongoose.isValidObjectId(query.operatorId)) {
    filter.operatorId = new mongoose.Types.ObjectId(query.operatorId);
  }
  if (query.vehicleId && mongoose.isValidObjectId(query.vehicleId)) {
    const vid = new mongoose.Types.ObjectId(query.vehicleId);
    filter.$or = [{ carId: vid }, { busId: vid }];
  }

  const trips = await findOwnerTrips(ctx, filter);
  const tripIds = trips.map((t: any) => t._id);
  const confirmedBookings: any[] = tripIds.length
    ? await M.Booking.find({ tripId: { $in: tripIds }, status: "Confirmed" })
        .select("tripId totalPaise passengers.seat")
        .lean()
    : [];

  const revByTrip = new Map<string, number>();
  for (const b of confirmedBookings) {
    const key = String(b.tripId);
    revByTrip.set(key, (revByTrip.get(key) || 0) + Math.round(Number(b.totalPaise || 0)));
  }

  const now = new Date();
  let rows = trips.map((trip: any) => {
    const vId = resolveVehicleObjectId(trip);
    const vDoc = vId ? lookups.carMap.get(vId) || lookups.busMap.get(vId) : null;
    const op = lookups.operatorMap.get(String(trip.operatorId));
    const bookable = bookableSeatsOfTrip(trip);
    const totalCapacity = bookable.length || trip.bookableCapacity || 0;
    const bookedSeats = bookable.filter((s: any) => s.state === "booked").length;
    const availableSeats = Math.max(0, totalCapacity - bookedSeats);
    const status = tripLifecycleStatus(trip, now);
    const registration =
      vDoc?.registrationNumber || vDoc?.registration || trip.carRegistration || "—";

    return {
      id: String(trip._id),
      tripNumber: trip.tripNumber || "Trip",
      vehicle: {
        id: vId || "",
        registration,
        name: vDoc?.vehicleName || (vDoc?.make ? `${vDoc.make} ${vDoc.model}` : vDoc?.name || trip.vehicleCategory),
        category: vDoc?.vehicleCategory || vDoc?.type || trip.vehicleCategory,
      },
      operator: {
        id: String(trip.operatorId),
        name: op?.company || "Operator",
      },
      driver: vDoc?.assignedDriverName
        ? { name: vDoc.assignedDriverName, phone: vDoc.assignedDriverPhone || "" }
        : null,
      routeName: trip.routeName || "Route",
      journeyDate: trip.journeyDate,
      departureAt: trip.departureAt,
      arrivalAt: trip.arrivalAt || trip.estimatedArrivalAt || null,
      totalCapacity,
      bookedSeats,
      availableSeats,
      occupancyPercent:
        totalCapacity > 0
          ? Math.round((bookedSeats / totalCapacity) * 1000) / 10
          : 0,
      tripRevenuePaise: revByTrip.get(String(trip._id)) || 0,
      status,
    };
  });

  if (query.status) {
    const st = query.status.toLowerCase();
    rows = rows.filter((t) => t.status.toLowerCase() === st);
  }
  if (query.search.trim()) {
    const term = query.search.trim().toLowerCase();
    rows = rows.filter((t) =>
      [t.tripNumber, t.vehicle.registration, t.operator.name, t.routeName]
        .filter(Boolean)
        .some((f) => String(f).toLowerCase().includes(term)),
    );
  }

  rows.sort((a, b) => Date.parse(String(b.departureAt)) - Date.parse(String(a.departureAt)));
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / query.limit));
  const offset = (query.page - 1) * query.limit;

  return {
    trips: rows.slice(offset, offset + query.limit),
    pagination: { page: query.page, limit: query.limit, total, pages },
  };
}
