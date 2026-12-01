import mongoose, { Types } from "mongoose";
import { z } from "zod";
import * as M from "../models/index.js";
import * as P from "../models/public-api.model.js";
import { dateOnly } from "../validators/common.schemas.js";
import { fail, type Principal } from "../utils/core.js";
import { effectiveBookingCommissionPaise } from "./commission.service.js";
import { paise, safeMoney } from "./ledger.service.js";

const IST_TIME_ZONE = "Asia/Kolkata";
const MAX_REPORT_BOOKINGS = 20000;

export const reportChannels = [
  "operator_counter",
  "agent",
  "vehicle_owner",
  "api_partner",
  "customer",
] as const;

export type ReportChannel = (typeof reportChannels)[number];

export const channelLabels: Record<ReportChannel, string> = {
  operator_counter: "Operator Counter",
  agent: "Agents",
  vehicle_owner: "Vehicle Owners",
  api_partner: "API Partners",
  customer: "Customer App",
};

const monthRegex = /^\d{4}-(0[1-9]|1[0-2])$/;

export const bookingIncomeQuerySchema = z
  .object({
    dateBasis: z.enum(["booking", "journey"]).default("booking"),
    from: dateOnly.optional(),
    to: dateOnly.optional(),
    month: z.string().regex(monthRegex, "Use YYYY-MM month format").optional(),
    operatorId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    channel: z.enum(reportChannels).optional(),
    agentId: z.string().trim().min(1).max(80).optional(),
    partnerId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    vehicleId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    routeId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    status: z
      .enum([
        "Pending payment",
        "Confirmed",
        "Failed",
        "Cancelled",
        "Reconciliation required",
      ])
      .optional(),
    search: z.string().trim().max(120).optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict()
  .refine(
    (q) => (!q.from && !q.to) || (!!q.from && !!q.to && q.from <= q.to),
    "Provide both start and end dates with end date on or after start date",
  );

export type BookingIncomeQuery = z.infer<typeof bookingIncomeQuerySchema>;

function formatIstDate(date: Date | string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(date));
}

function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${month}-01`,
    to: `${month}-${String(lastDay).padStart(2, "0")}`,
  };
}

function resolveDateRange(q: BookingIncomeQuery): {
  from?: string;
  to?: string;
  month?: string;
} {
  if (q.from && q.to) {
    return { from: q.from, to: q.to, month: q.month };
  }
  if (q.month) {
    return { ...monthBounds(q.month), month: q.month };
  }
  return {};
}

function toBigIntSum(values: number[]): number {
  let sum = 0n;
  for (const val of values) {
    sum += paise(Math.max(0, Number(val || 0)));
  }
  return safeMoney(sum);
}

export interface ReportSummaryBucket {
  id: string;
  name: string;
  subtitle?: string;
  channel?: ReportChannel;
  bookingCount: number;
  confirmedBookings: number;
  pendingBookings: number;
  failedBookings: number;
  cancelledBookings: number;
  seatsBooked: number;
  confirmedAmountPaise: number;
  retainedCancellationPaise: number;
  effectiveGrossPaise: number;
  commissionPaise: number;
  commissionReversedPaise: number;
  refundAmountPaise: number;
  netPayablePaise: number;
  platformIncomePaise: number;
  pendingAmountPaise: number;
  failedAmountPaise: number;
}

export interface ReportBookingDetailRow {
  id: string;
  bookingId: string;
  reference: string;
  pnr: string;
  operatorId: string;
  operatorName: string;
  bookingDateIst: string;
  createdAt: string;
  journeyDateIst: string;
  tripId: string;
  tripNumber?: string;
  vehicleId?: string;
  vehicleRegistration: string;
  vehicleType: string;
  routeId?: string;
  routeName: string;
  seats: string[];
  seatCount: number;
  channel: ReportChannel;
  channelLabel: string;
  actorName: string;
  actorRole: string;
  agentKey?: string;
  agentName?: string;
  partnerId?: string;
  partnerName?: string;
  status: string;
  paymentStatus: string;
  bookingAmountPaise: number;
  commissionPaise: number;
  commissionReversedPaise: number;
  retainedCancellationPaise: number;
  refundAmountPaise: number;
  netAmountPaise: number;
  platformIncomePaise: number;
  hasCancellationQuote: boolean;
  passengerSummary?: string;
}

function emptyBucket(
  id: string,
  name: string,
  extra?: Partial<ReportSummaryBucket>,
): ReportSummaryBucket {
  return {
    id,
    name,
    bookingCount: 0,
    confirmedBookings: 0,
    pendingBookings: 0,
    failedBookings: 0,
    cancelledBookings: 0,
    seatsBooked: 0,
    confirmedAmountPaise: 0,
    retainedCancellationPaise: 0,
    effectiveGrossPaise: 0,
    commissionPaise: 0,
    commissionReversedPaise: 0,
    refundAmountPaise: 0,
    netPayablePaise: 0,
    platformIncomePaise: 0,
    pendingAmountPaise: 0,
    failedAmountPaise: 0,
    ...extra,
  };
}

function accumulateRow(bucket: ReportSummaryBucket, row: ReportBookingDetailRow) {
  bucket.bookingCount += 1;
  if (row.status === "Confirmed") {
    bucket.confirmedBookings += 1;
    bucket.seatsBooked += row.seatCount;
    bucket.confirmedAmountPaise = safeMoney(
      paise(bucket.confirmedAmountPaise) + paise(row.bookingAmountPaise),
    );
  } else if (row.status === "Pending payment") {
    bucket.pendingBookings += 1;
    bucket.pendingAmountPaise = safeMoney(
      paise(bucket.pendingAmountPaise) + paise(row.bookingAmountPaise),
    );
  } else if (
    row.status === "Failed" ||
    row.status === "Reconciliation required"
  ) {
    bucket.failedBookings += 1;
    bucket.failedAmountPaise = safeMoney(
      paise(bucket.failedAmountPaise) + paise(row.bookingAmountPaise),
    );
  } else if (row.status === "Cancelled") {
    bucket.cancelledBookings += 1;
  }

  bucket.retainedCancellationPaise = safeMoney(
    paise(bucket.retainedCancellationPaise) +
      paise(row.retainedCancellationPaise),
  );
  bucket.commissionPaise = safeMoney(
    paise(bucket.commissionPaise) + paise(row.commissionPaise),
  );
  bucket.commissionReversedPaise = safeMoney(
    paise(bucket.commissionReversedPaise) + paise(row.commissionReversedPaise),
  );
  bucket.refundAmountPaise = safeMoney(
    paise(bucket.refundAmountPaise) + paise(row.refundAmountPaise),
  );
  bucket.platformIncomePaise = safeMoney(
    paise(bucket.platformIncomePaise) + paise(row.platformIncomePaise),
  );
  bucket.effectiveGrossPaise = safeMoney(
    paise(bucket.confirmedAmountPaise) + paise(bucket.retainedCancellationPaise),
  );
  bucket.netPayablePaise = safeMoney(
    paise(bucket.netPayablePaise) + paise(row.netAmountPaise),
  );
}

export async function generateBookingIncomeReport(
  auth: Principal,
  mode: "operator" | "admin",
  rawQuery: unknown,
  exportAll = false,
) {
  const q = bookingIncomeQuerySchema.parse(rawQuery ?? {});

  let scopedOperatorId: string | undefined;
  if (mode === "operator") {
    if (
      !auth.operatorId ||
      auth.agentId ||
      ["agent", "booking_staff", "vehicle_owner", "partner"].includes(auth.role)
    ) {
      fail(403, "FORBIDDEN", "Authorized operator account required");
    }
    if (!auth.permissions.includes("finance:read")) {
      fail(403, "FORBIDDEN", "Operator finance report permission required");
    }
    if (q.operatorId && q.operatorId !== auth.operatorId) {
      fail(403, "FORBIDDEN", "Access to another operator's records is denied");
    }
    scopedOperatorId = auth.operatorId ?? undefined;
  } else {
    if (
      auth.role !== "super_admin" ||
      auth.operatorId ||
      auth.agentId ||
      !auth.permissions.includes("platform:reports:read")
    ) {
      fail(403, "FORBIDDEN", "Explicit platform report permission is required");
    }
    if (q.operatorId) {
      const exists = await M.Operator.exists({ _id: q.operatorId });
      if (!exists) fail(404, "NOT_FOUND", "Selected operator was not found");
      scopedOperatorId = q.operatorId;
    }
  }

  const includeFinance =
    mode === "operator" || auth.permissions.includes("platform:finance:read");
  const includePassengers =
    mode === "operator"
      ? auth.permissions.includes("manifest:read")
      : auth.permissions.includes("platform:passengers:read");

  const { from, to, month } = resolveDateRange(q);
  const tenantFilter = scopedOperatorId
    ? { operatorId: new Types.ObjectId(scopedOperatorId) }
    : {};

  // Authoritative trip filter from Trip/Vehicle/Route records
  const tripFilter: Record<string, unknown> = { ...tenantFilter };
  if (q.dateBasis === "journey" && from && to) {
    tripFilter.journeyDate = { $gte: from, $lte: to };
  }
  if (q.routeId) {
    tripFilter.routeId = new Types.ObjectId(q.routeId);
  }
  if (q.vehicleId) {
    const vid = new Types.ObjectId(q.vehicleId);
    tripFilter.$or = [{ carId: vid }, { busId: vid }];
  }

  const tripFilteredByConstraint =
    q.dateBasis === "journey" || !!q.routeId || !!q.vehicleId;

  let constrainedTripIds: Types.ObjectId[] | undefined;
  if (tripFilteredByConstraint) {
    const matchedTrips = await M.Trip.find(tripFilter)
      .select("_id")
      .lean();
    constrainedTripIds = matchedTrips.map((t: any) => t._id as Types.ObjectId);
  }

  const bookingFilter: Record<string, unknown> = { ...tenantFilter };
  if (constrainedTripIds !== undefined) {
    bookingFilter.tripId = { $in: constrainedTripIds };
  }
  if (q.dateBasis === "booking" && from && to) {
    const start = new Date(`${from}T00:00:00+05:30`);
    const end = new Date(`${to}T00:00:00+05:30`);
    end.setTime(end.getTime() + 86_400_000);
    bookingFilter.createdAt = { $gte: start, $lt: end };
  }
  if (q.status) {
    bookingFilter.status = q.status;
  }

  const rawBookings: any[] =
    constrainedTripIds && constrainedTripIds.length === 0
      ? []
      : await M.Booking.find(bookingFilter)
          .select(
            "_id operatorId tripId userId createdByUserId bookedByVehicleOwner agentId salesPartnerId source status paymentStatus fundingMethod passengers reference pnr grossPaise discountPaise taxPaise chargePaise commissionPaise commissionSnapshot totalPaise createdAt paidAt",
          )
          .sort({ createdAt: -1, _id: -1 })
          .limit(MAX_REPORT_BOOKINGS + 1)
          .lean();

  if (rawBookings.length > MAX_REPORT_BOOKINGS) {
    fail(
      413,
      "REPORT_TOO_LARGE",
      "Narrow the date range or filters before viewing or exporting this report",
    );
  }

  const bookingIds = rawBookings.map((b) => b._id);
  const tripIds = [
    ...new Set(rawBookings.map((b) => String(b.tripId)).filter(Boolean)),
  ].map((tid) => new Types.ObjectId(tid));
  const operatorIds = [
    ...new Set(rawBookings.map((b) => String(b.operatorId)).filter(Boolean)),
  ].map((oid) => new Types.ObjectId(oid));

  const [
    operators,
    trips,
    users,
    salesPartners,
    apiPartners,
    partnerRefs,
    cancellations,
    refunds,
    platformAccounts,
  ] = await Promise.all([
    M.Operator.find(scopedOperatorId ? { _id: scopedOperatorId } : {})
      .select("_id company status")
      .lean(),
    tripIds.length
      ? M.Trip.find({ _id: { $in: tripIds }, ...tenantFilter })
          .select(
            "_id operatorId routeId carId busId fleetOwnerId carRegistration vehicleCategory routeName tripNumber journeyDate departureAt status",
          )
          .lean()
      : Promise.resolve([]),
    M.User.find(tenantFilter)
      .select(
        "_id operatorId name email role active commissionType commissionRate salesPartnerId fleetOwnerId",
      )
      .lean(),
    M.SalesPartner.find({ ...tenantFilter, kind: "Agent" })
      .select("_id operatorId name email status commissionType commissionRate")
      .lean(),
    P.ApiPartner.find({})
      .select("_id publicId name businessEmail status productionAccess.operatorIds")
      .lean(),
    bookingIds.length
      ? P.PartnerBookingReference.find({
          ...tenantFilter,
          bookingId: { $in: bookingIds },
        })
          .select("partnerId bookingId publicId reference")
          .lean()
      : Promise.resolve([]),
    bookingIds.length
      ? M.Cancellation.find({
          ...tenantFilter,
          bookingId: { $in: bookingIds },
        })
          .select("bookingId status acceptedQuoteId refundPaise")
          .lean()
      : Promise.resolve([]),
    bookingIds.length
      ? M.Refund.find({
          ...tenantFilter,
          bookingId: { $in: bookingIds },
        })
          .select("bookingId status amountPaise")
          .lean()
      : Promise.resolve([]),
    includeFinance && operatorIds.length
      ? M.LedgerAccount.find({
          operatorId: { $in: operatorIds },
          code: "platform-commission",
        })
          .select("_id operatorId")
          .lean()
      : Promise.resolve([]),
  ]);

  const quoteIds = cancellations
    .map((c: any) => c.acceptedQuoteId)
    .filter(Boolean);
  const quotes: any[] = quoteIds.length
    ? await M.CancellationQuote.find({
        _id: { $in: quoteIds },
        ...tenantFilter,
      })
        .select(
          "_id bookingId originalPaise refundPaise retainedPaise commissionReversePaise",
        )
        .lean()
    : [];

  const platformAccountIds = platformAccounts.map((a: any) => a._id);
  const platformJournals: any[] =
    includeFinance && platformAccountIds.length && bookingIds.length
      ? await M.JournalEntry.find({
          ...tenantFilter,
          bookingId: { $in: bookingIds },
          "lines.accountId": { $in: platformAccountIds },
        })
          .select("bookingId lines")
          .lean()
      : [];

  const platformAccountSet = new Set(
    platformAccountIds.map((id: any) => String(id)),
  );
  const platformFeeByBooking = new Map<string, number>();
  for (const j of platformJournals) {
    const bid = String(j.bookingId || "");
    if (!bid) continue;
    let delta = 0n;
    for (const line of j.lines || []) {
      if (platformAccountSet.has(String(line.accountId))) {
        delta +=
          paise(Math.max(0, Number(line.creditPaise || 0))) -
          paise(Math.max(0, Number(line.debitPaise || 0)));
      }
    }
    const existing = BigInt(platformFeeByBooking.get(bid) || 0);
    const combined = existing + delta;
    platformFeeByBooking.set(
      bid,
      combined > 0n ? safeMoney(combined) : 0,
    );
  }

  // Vehicle & Route lookups across all referenced trips
  const carIds = [
    ...new Set(trips.map((t: any) => String(t.carId || t.busId || "")).filter(Boolean)),
  ].map((cid) => new Types.ObjectId(cid));
  const busIds = [
    ...new Set(trips.map((t: any) => String(t.busId || "")).filter(Boolean)),
  ].map((bid) => new Types.ObjectId(bid));
  const routeIds = [
    ...new Set(trips.map((t: any) => String(t.routeId || "")).filter(Boolean)),
  ].map((rid) => new Types.ObjectId(rid));
  const fleetOwnerIds = [
    ...new Set(trips.map((t: any) => String(t.fleetOwnerId || "")).filter(Boolean)),
  ].map((fid) => new Types.ObjectId(fid));

  const [cars, buses, routes, fleetOwners] = await Promise.all([
    carIds.length
      ? M.Car.find({ _id: { $in: carIds }, ...tenantFilter })
          .select("_id registration make model vehicleCategory")
          .lean()
      : Promise.resolve([]),
    busIds.length
      ? M.Bus.find({ _id: { $in: busIds }, ...tenantFilter })
          .select("_id registration name type")
          .lean()
      : Promise.resolve([]),
    routeIds.length
      ? M.Route.find({ _id: { $in: routeIds }, ...tenantFilter })
          .select("_id source destination")
          .lean()
      : Promise.resolve([]),
    fleetOwnerIds.length
      ? M.FleetOwner.find({ _id: { $in: fleetOwnerIds }, ...tenantFilter })
          .select("_id name email")
          .lean()
      : Promise.resolve([]),
  ]);

  const operatorMap = new Map(
    operators.map((o: any) => [String(o._id), o]),
  );
  const tripMap = new Map(trips.map((t: any) => [String(t._id), t]));
  const carMap = new Map(cars.map((c: any) => [String(c._id), c]));
  const busMap = new Map(buses.map((b: any) => [String(b._id), b]));
  const routeMap = new Map(routes.map((r: any) => [String(r._id), r]));
  const fleetOwnerMap = new Map(
    fleetOwners.map((f: any) => [String(f._id), f]),
  );
  const userMap = new Map(users.map((u: any) => [String(u._id), u]));
  const salesPartnerMap = new Map(
    salesPartners.map((s: any) => [String(s._id), s]),
  );
  const apiPartnerMap = new Map(
    apiPartners.map((p: any) => [String(p._id), p]),
  );
  const partnerRefByBookingId = new Map(
    partnerRefs.map((ref: any) => [String(ref.bookingId), ref]),
  );
  const cancellationByBookingId = new Map(
    cancellations.map((c: any) => [String(c.bookingId), c]),
  );
  const quoteById = new Map(quotes.map((qt: any) => [String(qt._id), qt]));
  const refundByBookingId = new Map(
    refunds.map((rf: any) => [String(rf.bookingId), rf]),
  );

  // Build canonical rows enforcing authoritative trip ownership
  const allRows: ReportBookingDetailRow[] = [];

  for (const b of rawBookings) {
    const trip = tripMap.get(String(b.tripId));
    // Ownership guarantee: booking must match an authoritative Trip owned by the same operator
    if (!trip || String(trip.operatorId) !== String(b.operatorId)) {
      continue;
    }

    const operator = operatorMap.get(String(b.operatorId));
    const creator = b.createdByUserId
      ? userMap.get(String(b.createdByUserId))
      : undefined;
    const car = carMap.get(String(trip.carId || trip.busId || ""));
    const bus = busMap.get(String(trip.busId || ""));
    const route = routeMap.get(String(trip.routeId || ""));
    const fleetOwner = trip.fleetOwnerId
      ? fleetOwnerMap.get(String(trip.fleetOwnerId))
      : undefined;

    const vehicleId = trip.carId
      ? String(trip.carId)
      : trip.busId
        ? String(trip.busId)
        : undefined;
    const vehicleRegistration =
      trip.carRegistration ||
      car?.registration ||
      bus?.registration ||
      "Vehicle";
    const vehicleType =
      car?.vehicleCategory || trip.vehicleCategory || bus?.type || "Car";
    const routeName =
      trip.routeName ||
      (route ? `${route.source} → ${route.destination}` : "Route");

    const ref = partnerRefByBookingId.get(String(b._id));
    const externalPartnerId = ref?.partnerId
      ? String(ref.partnerId)
      : b.source === "external" && apiPartnerMap.has(String(b.userId))
        ? String(b.userId)
        : undefined;
    const apiPartner = externalPartnerId
      ? apiPartnerMap.get(externalPartnerId)
      : undefined;

    // Channel classification
    let channel: ReportChannel = "operator_counter";
    if (
      b.bookedByVehicleOwner === true ||
      (b.source === "operator" && creator?.role === "vehicle_owner")
    ) {
      channel = "vehicle_owner";
    } else if (b.source === "external" || externalPartnerId) {
      channel = "api_partner";
    } else if (
      b.agentId ||
      b.commissionSnapshot?.partnerKind === "Agent" ||
      b.source === "agent" ||
      (b.source === "operator" &&
        (creator?.role === "booking_staff" || creator?.role === "agent"))
    ) {
      channel = "agent";
    } else if (b.source === "customer") {
      channel = "customer";
    }

    // Actor & Attribution resolution
    const agencyId = String(
      b.agentId ||
        (b.commissionSnapshot?.partnerKind === "Agent"
          ? b.salesPartnerId || ""
          : ""),
    );
    const agency = agencyId ? salesPartnerMap.get(agencyId) : undefined;

    let agentKey: string | undefined;
    let agentName: string | undefined;
    if (channel === "agent") {
      if (agencyId) {
        agentKey = `agency:${agencyId}`;
        agentName =
          agency?.name ||
          b.commissionSnapshot?.partnerName ||
          creator?.name ||
          "Travel Agency";
      } else if (b.createdByUserId) {
        agentKey = `staff:${String(b.createdByUserId)}`;
        agentName =
          creator?.name || b.commissionSnapshot?.partnerName || "Booking Agent";
      } else {
        agentKey = "agent:unassigned";
        agentName = b.commissionSnapshot?.partnerName || "Agent";
      }
    }

    let actorName = "Operator Counter";
    let actorRole = "Operator";
    if (channel === "vehicle_owner") {
      actorName = creator?.name || fleetOwner?.name || "Vehicle Owner";
      actorRole = "Vehicle Owner";
    } else if (channel === "api_partner") {
      actorName = apiPartner?.name || "API Partner";
      actorRole = "API Partner";
    } else if (channel === "agent") {
      actorName = creator?.name || agentName || "Agent";
      actorRole = agencyId ? "Travel Agency" : "Booking Agent";
    } else if (channel === "customer") {
      actorName = "Customer App";
      actorRole = "Customer";
    } else if (creator?.name) {
      actorName = creator.name;
      actorRole =
        creator.role === "operator_admin"
          ? "Operator Admin"
          : String(creator.role || "Operator");
    }

    const seats: string[] = Array.isArray(b.passengers)
      ? b.passengers.map((p: any) => String(p.seat || "")).filter(Boolean)
      : [];
    const seatCount = seats.length;

    const bookingDateIst = formatIstDate(b.createdAt);
    const journeyDateIst = String(trip.journeyDate || "");

    // Integer paise monetary & cancellation adjustment rules
    const staffRule =
      channel === "agent" &&
      !b.agentId &&
      !b.salesPartnerId &&
      creator &&
      !creator.salesPartnerId
        ? {
            commissionType: creator.commissionType,
            commissionRate: creator.commissionRate,
          }
        : undefined;

    const bookingAmountPaise = Number(b.totalPaise || 0);
    const cancellation = cancellationByBookingId.get(String(b._id));
    const quote = cancellation?.acceptedQuoteId
      ? quoteById.get(String(cancellation.acceptedQuoteId))
      : undefined;
    const refund = refundByBookingId.get(String(b._id));

    let commissionPaise = 0;
    let commissionReversedPaise = 0;
    let retainedCancellationPaise = 0;
    let refundAmountPaise = 0;
    let netAmountPaise = 0;
    const platformIncomePaise = platformFeeByBooking.get(String(b._id)) || 0;

    if (b.status === "Confirmed") {
      commissionPaise =
        b.paymentStatus === "Paid"
          ? effectiveBookingCommissionPaise(b, staffRule)
          : Number(b.commissionPaise || 0);
      netAmountPaise = safeMoney(
        paise(bookingAmountPaise) >=
          paise(commissionPaise) + paise(platformIncomePaise)
          ? paise(bookingAmountPaise) -
              paise(commissionPaise) -
              paise(platformIncomePaise)
          : 0n,
      );
    } else if (b.status === "Cancelled") {
      const originalCommission = Number(b.commissionPaise || 0);
      if (quote) {
        retainedCancellationPaise = Number(quote.retainedPaise || 0);
        refundAmountPaise = Number(quote.refundPaise || 0);
        commissionReversedPaise = Number(quote.commissionReversePaise || 0);
        const remainingCommission = Math.max(
          0,
          originalCommission - commissionReversedPaise,
        );
        commissionPaise = remainingCommission;
        netAmountPaise = safeMoney(
          paise(retainedCancellationPaise) >=
            paise(remainingCommission) + paise(platformIncomePaise)
            ? paise(retainedCancellationPaise) -
                paise(remainingCommission) -
                paise(platformIncomePaise)
            : 0n,
        );
      } else {
        commissionReversedPaise = originalCommission;
        refundAmountPaise =
          refund?.status === "Refunded" ? Number(refund.amountPaise || 0) : 0;
        retainedCancellationPaise = 0;
        commissionPaise = 0;
        netAmountPaise = 0;
      }
    }

    const passengerSummary = includePassengers
      ? (b.passengers || [])
          .map((p: any) => p.name)
          .filter(Boolean)
          .join(", ")
      : undefined;

    allRows.push({
      id: String(b._id),
      bookingId: String(b._id),
      reference: String(b.reference || ""),
      pnr: String(b.pnr || "Not issued"),
      operatorId: String(b.operatorId),
      operatorName: String(operator?.company || "Operator"),
      bookingDateIst,
      createdAt: new Date(b.createdAt).toISOString(),
      journeyDateIst,
      tripId: String(trip._id),
      tripNumber: trip.tripNumber ? String(trip.tripNumber) : undefined,
      vehicleId,
      vehicleRegistration,
      vehicleType,
      routeId: trip.routeId ? String(trip.routeId) : undefined,
      routeName,
      seats,
      seatCount,
      channel,
      channelLabel: channelLabels[channel],
      actorName,
      actorRole,
      agentKey,
      agentName,
      partnerId: externalPartnerId,
      partnerName: apiPartner?.name,
      status: String(b.status),
      paymentStatus: String(b.paymentStatus),
      bookingAmountPaise: includeFinance ? bookingAmountPaise : 0,
      commissionPaise: includeFinance ? commissionPaise : 0,
      commissionReversedPaise: includeFinance ? commissionReversedPaise : 0,
      retainedCancellationPaise: includeFinance ? retainedCancellationPaise : 0,
      refundAmountPaise: includeFinance ? refundAmountPaise : 0,
      netAmountPaise: includeFinance ? netAmountPaise : 0,
      platformIncomePaise: includeFinance ? platformIncomePaise : 0,
      hasCancellationQuote: Boolean(quote),
      ...(passengerSummary ? { passengerSummary } : {}),
    });
  }

  // Apply post-resolution filters (channel, agent, partner, search)
  const needle = q.search?.toLowerCase();
  const filteredRows = allRows.filter((row) => {
    if (q.channel && row.channel !== q.channel) return false;
    if (q.agentId) {
      const normalized = q.agentId.includes(":") ? q.agentId : undefined;
      const matchesAgent =
        row.agentKey === normalized ||
        row.agentKey === `agency:${q.agentId}` ||
        row.agentKey === `staff:${q.agentId}`;
      if (!matchesAgent) return false;
    }
    if (q.partnerId && row.partnerId !== q.partnerId) return false;
    if (needle) {
      const haystack = [
        row.reference,
        row.pnr,
        row.operatorName,
        row.vehicleRegistration,
        row.vehicleType,
        row.routeName,
        row.actorName,
        row.agentName,
        row.partnerName,
        row.passengerSummary,
        row.seats.join(" "),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });

  // Build totals & breakdown buckets from all matching authorized records
  const totals = emptyBucket("totals", "All Matching Bookings");
  const channelMap = new Map<ReportChannel, ReportSummaryBucket>(
    reportChannels.map((ch) => [
      ch,
      emptyBucket(ch, channelLabels[ch], { channel: ch }),
    ]),
  );
  const agentMap = new Map<string, ReportSummaryBucket>();
  const partnerSummaryMap = new Map<string, ReportSummaryBucket>();
  const vehicleMap = new Map<string, ReportSummaryBucket>();
  const routeSummaryMap = new Map<string, ReportSummaryBucket>();
  const operatorSummaryMap = new Map<string, ReportSummaryBucket>();

  for (const row of filteredRows) {
    accumulateRow(totals, row);

    const chBucket = channelMap.get(row.channel)!;
    accumulateRow(chBucket, row);

    if (row.channel === "agent" && row.agentKey) {
      const aBucket =
        agentMap.get(row.agentKey) ||
        emptyBucket(row.agentKey, row.agentName || "Agent", {
          channel: "agent",
          subtitle: row.agentKey.startsWith("agency:")
            ? "Travel Agency"
            : "Booking Agent",
        });
      accumulateRow(aBucket, row);
      agentMap.set(row.agentKey, aBucket);
    }

    if (row.channel === "api_partner" && row.partnerId) {
      const pBucket =
        partnerSummaryMap.get(row.partnerId) ||
        emptyBucket(row.partnerId, row.partnerName || "API Partner", {
          channel: "api_partner",
          subtitle: "External API Partner",
        });
      accumulateRow(pBucket, row);
      partnerSummaryMap.set(row.partnerId, pBucket);
    }

    const vKey = `${row.operatorId}:${row.vehicleId || row.vehicleRegistration}`;
    const vBucket =
      vehicleMap.get(vKey) ||
      emptyBucket(vKey, row.vehicleRegistration, {
        subtitle:
          mode === "admin"
            ? `${row.vehicleType} · ${row.operatorName}`
            : row.vehicleType,
      });
    accumulateRow(vBucket, row);
    vehicleMap.set(vKey, vBucket);

    const rKey = `${row.operatorId}:${row.routeId || row.routeName}`;
    const rBucket =
      routeSummaryMap.get(rKey) ||
      emptyBucket(rKey, row.routeName, {
        subtitle: mode === "admin" ? row.operatorName : undefined,
      });
    accumulateRow(rBucket, row);
    routeSummaryMap.set(rKey, rBucket);

    const opBucket =
      operatorSummaryMap.get(row.operatorId) ||
      emptyBucket(row.operatorId, row.operatorName);
    accumulateRow(opBucket, row);
    operatorSummaryMap.set(row.operatorId, opBucket);
  }

  const sortBuckets = (list: ReportSummaryBucket[]) =>
    list.sort(
      (a, b) =>
        b.effectiveGrossPaise - a.effectiveGrossPaise ||
        b.bookingCount - a.bookingCount ||
        a.name.localeCompare(b.name),
    );

  // Filter options available to this authorized user
  const operatorFilterOptions =
    mode === "admin"
      ? operators.map((o: any) => ({ id: String(o._id), name: o.company }))
      : [];

  const agentFilterOptions = [
    ...salesPartners.map((s: any) => ({
      id: `agency:${String(s._id)}`,
      name: `${s.name} (Agency)`,
    })),
    ...users
      .filter(
        (u: any) =>
          (u.role === "booking_staff" || u.role === "agent") &&
          !u.salesPartnerId,
      )
      .map((u: any) => ({
        id: `staff:${String(u._id)}`,
        name: `${u.name} (Booking Agent)`,
      })),
  ].sort((a, b) => a.name.localeCompare(b.name));

  const partnerFilterOptions = (
    mode === "admin"
      ? apiPartners
      : apiPartners.filter(
          (p: any) =>
            partnerSummaryMap.has(String(p._id)) ||
            p.productionAccess?.operatorIds?.some(
              (oid: any) => String(oid) === scopedOperatorId,
            ),
        )
  ).map((p: any) => ({ id: String(p._id), name: String(p.name) }));

  const vehicleFilterOptions = [...vehicleMap.values()].map((v) => ({
    id: v.id.split(":")[1] || v.id,
    name: v.name,
  }));
  const routeFilterOptions = [...routeSummaryMap.values()].map((r) => ({
    id: r.id.split(":")[1] || r.id,
    name: r.name,
  }));

  const totalBookingsCount = filteredRows.length;
  const pagedBookings = exportAll
    ? filteredRows
    : filteredRows.slice((q.page - 1) * q.limit, q.page * q.limit);

  const redactFinance = <T extends Record<string, any>>(obj: T): T => {
    if (includeFinance) return obj;
    const copy: Record<string, any> = { ...obj };
    for (const key of Object.keys(copy)) {
      if (key.endsWith("Paise")) delete copy[key];
    }
    return copy as T;
  };

  return {
    mode,
    currency: "INR",
    moneyUnit: "integer paise",
    financeRestricted: !includeFinance,
    disclaimer:
      "Net payable is a calculated sales amount after commission and approved cancellation adjustments — it is not a verified unpaid ledger balance or bank receipt.",
    platformIncomeDisclaimer:
      "CRS platform income includes only configured/posted platform commission ledger entries. Ticket gross value is never counted as platform income.",
    appliedFilters: {
      dateBasis: q.dateBasis,
      from: from || "All history",
      to: to || "All history",
      month: month || "",
      operatorId: mode === "admin" ? scopedOperatorId || "" : "",
      operatorName: scopedOperatorId
        ? String(operatorMap.get(scopedOperatorId)?.company || "")
        : "",
      channel: q.channel ? channelLabels[q.channel] : "",
      agentId: q.agentId
        ? agentFilterOptions.find((a) => a.id === q.agentId)?.name || q.agentId
        : "",
      partnerId: q.partnerId
        ? partnerFilterOptions.find((p) => p.id === q.partnerId)?.name ||
          q.partnerId
        : "",
      vehicleId: q.vehicleId
        ? vehicleFilterOptions.find((v) => v.id === q.vehicleId)?.name ||
          q.vehicleId
        : "",
      routeId: q.routeId
        ? routeFilterOptions.find((r) => r.id === q.routeId)?.name || q.routeId
        : "",
      status: q.status || "",
      search: q.search || "",
    },
    totals: redactFinance(totals),
    byChannel: [...channelMap.values()]
      .filter((c) => c.channel !== "customer" || c.bookingCount > 0)
      .map(redactFinance),
    byAgent: sortBuckets([...agentMap.values()]).map(redactFinance),
    byApiPartner: sortBuckets([...partnerSummaryMap.values()]).map(
      redactFinance,
    ),
    byVehicle: sortBuckets([...vehicleMap.values()]).map(redactFinance),
    byRoute: sortBuckets([...routeSummaryMap.values()]).map(redactFinance),
    ...(mode === "admin"
      ? {
          byOperator: sortBuckets([...operatorSummaryMap.values()]).map(
            redactFinance,
          ),
        }
      : {}),
    filterOptions: {
      operators: operatorFilterOptions,
      agents: agentFilterOptions,
      apiPartners: partnerFilterOptions,
      vehicles: vehicleFilterOptions,
      routes: routeFilterOptions,
    },
    bookings: pagedBookings.map(redactFinance),
    pagination: {
      page: q.page,
      limit: q.limit,
      total: totalBookingsCount,
      pages: Math.max(1, Math.ceil(totalBookingsCount / q.limit)),
    },
    ...(includeFinance
      ? {
          verificationCheck: {
            allConfirmedSumPaise: toBigIntSum(
              filteredRows
                .filter((r) => r.status === "Confirmed")
                .map((r) => r.bookingAmountPaise),
            ),
          },
        }
      : {}),
  };
}
