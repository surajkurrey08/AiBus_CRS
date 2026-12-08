import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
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
  resolveDatePreset,
  resolveVehicleObjectId,
  toIstDateString,
} from "./owner-shared.service.js";

const inr = (paise = 0) =>
  `INR ${(Math.round(Number(paise || 0)) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function csvEscape(value: unknown): string {
  const s = value == null ? "" : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildFilteredDataset(
  ctx: AuthorizedOwnerContext,
  trips: any[],
  bookings: any[],
  lookups: Awaited<ReturnType<typeof loadOwnerLookups>>,
  filters: {
    from?: string;
    to?: string;
    month?: string;
    vehicleId?: string;
    operatorId?: string;
    routeId?: string;
    source?: string;
  },
) {
  let effectiveFrom = filters.from;
  let effectiveTo = filters.to;
  if (filters.month && !effectiveFrom && !effectiveTo) {
    const [y, m] = filters.month.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    effectiveFrom = `${filters.month}-01`;
    effectiveTo = `${filters.month}-${String(lastDay).padStart(2, "0")}`;
  }
  if (!effectiveFrom && !effectiveTo) {
    const def = resolveDatePreset("thisMonth");
    effectiveFrom = def.from;
    effectiveTo = def.to;
  }

  const tripMap = new Map<string, any>(trips.map((t: any) => [String(t._id), t]));
  const startUtc = effectiveFrom ? istStartUtc(effectiveFrom) : null;
  const endUtc = effectiveTo ? istEndUtc(effectiveTo) : null;

  const uniqueBookings = Array.from(
    new Map(bookings.map((b: any) => [String(b._id), b])).values(),
  );

  const enriched: any[] = [];
  for (const b of uniqueBookings) {
    const trip = tripMap.get(String(b.tripId));
    if (!trip) continue;

    const createdAt = new Date(b.createdAt);
    if (startUtc && createdAt < startUtc) continue;
    if (endUtc && createdAt > endUtc) continue;
    if (filters.operatorId && String(trip.operatorId) !== filters.operatorId) continue;
    if (filters.routeId && String(trip.routeId) !== filters.routeId) continue;

    const vId = resolveVehicleObjectId(trip);
    if (filters.vehicleId && vId !== filters.vehicleId) continue;

    const src = bookingSourceLabel(b);
    if (filters.source && src.code !== filters.source) continue;

    const car = vId ? lookups.carMap.get(vId) : null;
    const bus = vId ? lookups.busMap.get(vId) : null;
    const operator = lookups.operatorMap.get(String(trip.operatorId));
    const fin = computeBookingFinancials(
      b,
      trip,
      lookups.agreements,
      lookups.refundByBookingId,
    );

    enriched.push({
      booking: b,
      trip,
      vehicleId: vId || "",
      registration: car?.registrationNumber || bus?.registration || "Unassigned",
      vehicleCategory: car?.vehicleCategory || bus?.type || trip.busCategory || "Car",
      operatorId: String(trip.operatorId),
      operatorName: operator?.company || "Operator",
      routeId: String(trip.routeId),
      routeName: trip.routeName || "Route",
      bookingDate: toIstDateString(b.createdAt),
      journeyDate: trip.journeyDate,
      source: src,
      fin,
    });
  }

  return {
    effectiveFrom: effectiveFrom || "",
    effectiveTo: effectiveTo || "",
    items: enriched,
  };
}

export async function getOwnerRevenueSummary(
  ctx: AuthorizedOwnerContext,
  query: {
    from?: string;
    to?: string;
    vehicleId?: string;
    operatorId?: string;
    routeId?: string;
    source?: string;
  },
) {
  requireOwnerPermission(ctx, "finance:view");
  const [lookups, trips, settlements] = await Promise.all([
    loadOwnerLookups(ctx),
    findOwnerTrips(ctx, {}),
    ctx.ownerProfileId
      ? M.OwnerSettlement.find({ ownerProfileId: ctx.ownerProfileId })
          .sort({ periodFrom: -1, createdAt: -1 })
          .lean()
      : [],
  ]);

  const tripIds = trips.map((t: any) => t._id);
  const bookings: any[] = tripIds.length
    ? await M.Booking.find({ tripId: { $in: tripIds } }).lean()
    : [];

  const { effectiveFrom, effectiveTo, items } = buildFilteredDataset(
    ctx,
    trips,
    bookings,
    lookups,
    query,
  );

  let grossTicketRevenuePaise = 0;
  let privateRentalRevenuePaise = 0;
  let cancelledAmountPaise = 0;
  let retainedCancellationPaise = 0;
  let refundedAmountPaise = 0;
  let agentCommissionPaise = 0;
  let operatorCommissionPaise = 0;
  let apiPartnerCommissionPaise = 0;
  let platformChargesPaise = 0;
  let taxPaise = 0;
  let netOwnerPayablePaise = 0;
  let agreementsConfiguredCount = 0;

  const byVehicle = new Map<string, any>();
  const byOperator = new Map<string, any>();
  const byRoute = new Map<string, any>();
  const bySource = new Map<string, any>();
  const byPaymentMethod = new Map<string, any>();

  for (const row of items) {
    const f = row.fin;
    grossTicketRevenuePaise += f.grossPaise;
    privateRentalRevenuePaise += f.privateRentalPaise;
    cancelledAmountPaise += f.cancelledAmountPaise;
    retainedCancellationPaise += f.retainedCancellationPaise;
    refundedAmountPaise += f.refundAmountPaise;
    agentCommissionPaise += f.agentCommissionPaise;
    operatorCommissionPaise += f.operatorCommissionPaise;
    apiPartnerCommissionPaise += f.apiPartnerCommissionPaise;
    platformChargesPaise += f.platformChargesPaise;
    taxPaise += f.taxPaise;
    netOwnerPayablePaise += f.ownerPayablePaise;
    if (f.agreementConfigured) agreementsConfiguredCount += 1;

    const addBucket = (map: Map<string, any>, key: string, meta: Record<string, unknown>) => {
      const bucket = map.get(key) || {
        ...meta,
        bookingsCount: 0,
        seatsCount: 0,
        grossPaise: 0,
        cancelledPaise: 0,
        refundPaise: 0,
        commissionsPaise: 0,
        platformTaxPaise: 0,
        ownerPayablePaise: 0,
      };
      bucket.bookingsCount += row.booking.status === "Confirmed" ? 1 : 0;
      bucket.seatsCount +=
        row.booking.status === "Confirmed"
          ? Array.isArray(row.booking.passengers)
            ? row.booking.passengers.length
            : 0
          : 0;
      bucket.grossPaise += f.grossPaise;
      bucket.cancelledPaise += f.cancelledAmountPaise;
      bucket.refundPaise += f.refundAmountPaise;
      bucket.commissionsPaise +=
        f.agentCommissionPaise + f.operatorCommissionPaise + f.apiPartnerCommissionPaise;
      bucket.platformTaxPaise += f.platformChargesPaise + f.taxPaise;
      bucket.ownerPayablePaise += f.ownerPayablePaise;
      map.set(key, bucket);
    };

    addBucket(byVehicle, row.vehicleId || row.registration, {
      vehicleId: row.vehicleId,
      registration: row.registration,
      vehicleCategory: row.vehicleCategory,
    });
    addBucket(byOperator, row.operatorId, {
      operatorId: row.operatorId,
      operatorName: row.operatorName,
    });
    addBucket(byRoute, row.routeId, {
      routeId: row.routeId,
      routeName: row.routeName,
    });
    addBucket(bySource, row.source.label, { source: row.source.label });

    const pmKey = row.booking.paymentStatus || "Pending";
    const pm = byPaymentMethod.get(pmKey) || {
      paymentStatus: pmKey,
      count: 0,
      amountPaise: 0,
    };
    pm.count += 1;
    pm.amountPaise += Math.round(Number(row.booking.totalPaise || 0));
    byPaymentMethod.set(pmKey, pm);
  }

  let settledPaidPaise = 0;
  let pendingSettlementPaise = 0;
  for (const s of settlements as any[]) {
    if (query.operatorId && String(s.operatorId) !== query.operatorId) continue;
    settledPaidPaise += Math.round(Number(s.paidPaise || 0));
    if (["Pending", "Processing", "Partially Paid"].includes(s.status)) {
      pendingSettlementPaise += Math.round(Number(s.outstandingPaise || 0));
    }
  }

  const bookingTransactions = items
    .slice(0, 100)
    .map((row) => ({
      id: String(row.booking._id),
      pnr: row.booking.pnr || String(row.booking._id).slice(-8).toUpperCase(),
      date: row.bookingDate,
      journeyDate: row.journeyDate,
      vehicleRegistration: row.registration,
      operatorName: row.operatorName,
      routeName: row.routeName,
      source: row.source.label,
      status: row.booking.status,
      paymentStatus: row.booking.paymentStatus,
      grossPaise: row.fin.grossPaise,
      refundPaise: row.fin.refundAmountPaise,
      commissionPaise:
        row.fin.agentCommissionPaise +
        row.fin.operatorCommissionPaise +
        row.fin.apiPartnerCommissionPaise,
      platformChargesPaise: row.fin.platformChargesPaise,
      taxPaise: row.fin.taxPaise,
      ownerPayablePaise: row.fin.ownerPayablePaise,
      agreementConfigured: row.fin.agreementConfigured,
    }));

  return {
    filters: { from: effectiveFrom, to: effectiveTo },
    summary: {
      grossTicketRevenuePaise,
      privateRentalRevenuePaise,
      cancelledAmountPaise,
      retainedCancellationPaise,
      refundedAmountPaise,
      agentCommissionPaise,
      operatorCommissionPaise,
      apiPartnerCommissionPaise,
      platformChargesPaise,
      taxPaise,
      netOwnerPayablePaise,
      settledPaidPaise,
      pendingSettlementPaise,
      hasActiveAgreements:
        lookups.agreements.some((a: any) => a.status === "Active") ||
        agreementsConfiguredCount > 0,
    },
    agreements: lookups.agreements.map((a: any) => ({
      id: String(a._id),
      operatorId: String(a.operatorId),
      operatorName: lookups.operatorMap.get(String(a.operatorId))?.company || "Operator",
      vehicleId: a.vehicleId ? String(a.vehicleId) : null,
      modelType: a.modelType,
      ownerShareBps: a.ownerShareBps,
      operatorCommissionBps: a.operatorCommissionBps,
      platformFeeBps: a.platformFeeBps,
      taxRateBps: a.taxRateBps,
      fixedRentalPaise: a.fixedRentalPaise,
      rentalPeriod: a.rentalPeriod,
      perTripPaise: a.perTripPaise,
      status: a.status,
      effectiveFrom: a.effectiveFrom,
      effectiveTo: a.effectiveTo,
    })),
    breakdowns: {
      byVehicle: [...byVehicle.values()],
      byOperator: [...byOperator.values()],
      byRoute: [...byRoute.values()],
      bySource: [...bySource.values()],
      byPaymentStatus: [...byPaymentMethod.values()],
    },
    transactions: bookingTransactions,
  };
}

export async function listOwnerSettlements(
  ctx: AuthorizedOwnerContext,
  query: {
    status?: string;
    operatorId?: string;
    from?: string;
    to?: string;
    page: number;
    limit: number;
  },
) {
  requireOwnerPermission(ctx, "settlements:view");
  if (!ctx.ownerProfileId) {
    return {
      summary: { totalSettlements: 0, totalPayablePaise: 0, totalPaidPaise: 0, totalOutstandingPaise: 0 },
      items: [],
      page: query.page,
      limit: query.limit,
      total: 0,
    };
  }

  const filter: Record<string, unknown> = { ownerProfileId: ctx.ownerProfileId };
  if (query.status) filter.status = query.status;
  if (query.operatorId && mongoose.isValidObjectId(query.operatorId)) {
    filter.operatorId = new mongoose.Types.ObjectId(query.operatorId);
  }
  if (query.from) filter.periodFrom = { $gte: query.from };
  if (query.to) filter.periodTo = { $lte: query.to };

  const [allForSummary, total, items, lookups] = await Promise.all([
    M.OwnerSettlement.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
    M.OwnerSettlement.countDocuments(filter),
    M.OwnerSettlement.find(filter)
      .sort({ periodTo: -1, createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    loadOwnerLookups(ctx),
  ]);

  let totalPayablePaise = 0;
  let totalPaidPaise = 0;
  let totalOutstandingPaise = 0;
  for (const s of allForSummary as any[]) {
    totalPayablePaise += Math.round(Number(s.netPayablePaise || 0));
    totalPaidPaise += Math.round(Number(s.paidPaise || 0));
    totalOutstandingPaise += Math.round(Number(s.outstandingPaise || 0));
  }

  return {
    summary: {
      totalSettlements: allForSummary.length,
      totalPayablePaise,
      totalPaidPaise,
      totalOutstandingPaise,
    },
    items: items.map((s: any) => ({
      id: String(s._id),
      settlementNumber: s.settlementNumber,
      operatorId: String(s.operatorId),
      operatorName:
        lookups.operatorMap.get(String(s.operatorId))?.company || "Operator",
      periodFrom: s.periodFrom,
      periodTo: s.periodTo,
      vehicleIds: (s.vehicleIds || []).map((v: any) => String(v)),
      grossPaise: s.grossPaise,
      deductionsPaise: s.deductionsPaise,
      refundAdjustmentsPaise: s.refundAdjustmentsPaise,
      netPayablePaise: s.netPayablePaise,
      paidPaise: s.paidPaise,
      outstandingPaise: s.outstandingPaise,
      paymentMethod: s.paymentMethod,
      transactionReference: s.transactionReference || null,
      settledAt: s.settledAt,
      status: s.status,
      notes: s.notes || null,
      createdAt: s.createdAt,
    })),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function getOwnerSettlementDetail(
  ctx: AuthorizedOwnerContext,
  settlementId: string,
) {
  requireOwnerPermission(ctx, "settlements:view");
  if (!ctx.ownerProfileId || !mongoose.isValidObjectId(settlementId)) {
    fail(404, "SETTLEMENT_NOT_FOUND", "Settlement not found");
  }
  const settlement: any = await M.OwnerSettlement.findOne({
    _id: settlementId,
    ownerProfileId: ctx.ownerProfileId,
  }).lean();
  if (!settlement) {
    fail(404, "SETTLEMENT_NOT_FOUND", "Settlement not found");
  }
  const lookups = await loadOwnerLookups(ctx);
  const operator = lookups.operatorMap.get(String(settlement.operatorId));
  return {
    id: String(settlement._id),
    settlementNumber: settlement.settlementNumber,
    ownerName: ctx.profile?.name || ctx.user?.name || "Vehicle Owner",
    ownerEmail: ctx.profile?.email || ctx.user?.email || "",
    ownerCompany: ctx.profile?.companyName || "",
    ownerGst: ctx.profile?.gstNumber || "",
    operatorId: String(settlement.operatorId),
    operatorName: operator?.company || "Operator",
    periodFrom: settlement.periodFrom,
    periodTo: settlement.periodTo,
    grossPaise: settlement.grossPaise,
    deductionsPaise: settlement.deductionsPaise,
    refundAdjustmentsPaise: settlement.refundAdjustmentsPaise,
    netPayablePaise: settlement.netPayablePaise,
    paidPaise: settlement.paidPaise,
    outstandingPaise: settlement.outstandingPaise,
    paymentMethod: settlement.paymentMethod,
    transactionReference: settlement.transactionReference || null,
    settledAt: settlement.settledAt,
    status: settlement.status,
    notes: settlement.notes || null,
    createdAt: settlement.createdAt,
  };
}

export async function exportOwnerSettlementStatementPdf(
  ctx: AuthorizedOwnerContext,
  settlementId: string,
): Promise<{ filename: string; buffer: Buffer }> {
  requireOwnerPermission(ctx, "reports:export");
  const detail = await getOwnerSettlementDetail(ctx, settlementId);
  const doc = new PDFDocument({ margin: 42, size: "A4" });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));

  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  doc.fontSize(18).fillColor("#0f2744").text("CRS Vehicle Owner Settlement Statement");
  doc.moveDown(0.3);
  doc
    .fontSize(10)
    .fillColor("#475569")
    .text(`Statement #: ${detail.settlementNumber}  |  Status: ${detail.status}`);
  doc.text(`Period (IST): ${detail.periodFrom} to ${detail.periodTo}`);
  doc.moveDown();

  doc.fontSize(11).fillColor("#0f2744").text("Owner & Operator Details");
  doc.fontSize(10).fillColor("#1e293b");
  doc.text(`Owner: ${detail.ownerName}${detail.ownerCompany ? ` (${detail.ownerCompany})` : ""}`);
  if (detail.ownerEmail) doc.text(`Email: ${detail.ownerEmail}`);
  if (detail.ownerGst) doc.text(`GST: ${detail.ownerGst}`);
  doc.text(`Operator: ${detail.operatorName}`);
  doc.moveDown();

  const rows: [string, string][] = [
    ["Gross Revenue", inr(detail.grossPaise)],
    ["Commission & Platform Deductions", inr(detail.deductionsPaise)],
    ["Refund Adjustments", inr(detail.refundAdjustmentsPaise)],
    ["Net Owner Payable", inr(detail.netPayablePaise)],
    ["Paid Amount", inr(detail.paidPaise)],
    ["Outstanding Balance", inr(detail.outstandingPaise)],
    ["Payment Method", detail.paymentMethod],
    ["Transaction Reference", detail.transactionReference || "—"],
  ];

  doc.fontSize(11).fillColor("#0f2744").text("Financial Breakdown");
  doc.moveDown(0.3);
  for (const [k, v] of rows) {
    doc.fontSize(10).fillColor("#334155").text(`${k}: `, { continued: true });
    doc.fillColor("#0f172a").text(v);
  }
  if (detail.notes) {
    doc.moveDown();
    doc.fontSize(10).fillColor("#475569").text(`Notes: ${detail.notes}`);
  }
  doc.moveDown(2);
  doc
    .fontSize(8)
    .fillColor("#64748b")
    .text(`Generated via CRS Independent Vehicle Owner Portal (${istToday()})`);

  doc.end();
  return {
    filename: `owner-settlement-${detail.settlementNumber}.pdf`,
    buffer: await done,
  };
}

interface OwnerReportColumn {
  key: string;
  label: string;
  format?: "currency" | "integer" | "percent" | "text";
}

export async function getOwnerReport(
  ctx: AuthorizedOwnerContext,
  query: {
    reportType:
      | "daily-booking"
      | "monthly-booking"
      | "historical-booking"
      | "vehicle-sales"
      | "operator-revenue"
      | "route-revenue"
      | "cancellation"
      | "refund"
      | "payment"
      | "settlement"
      | "occupancy";
    from?: string;
    to?: string;
    month?: string;
    vehicleId?: string;
    operatorId?: string;
    search: string;
    sortDir: "asc" | "desc";
    page: number;
    limit: number;
  },
) {
  requireOwnerPermission(ctx, "finance:view");
  const [lookups, trips, settlements] = await Promise.all([
    loadOwnerLookups(ctx),
    findOwnerTrips(ctx, {}),
    ctx.ownerProfileId
      ? M.OwnerSettlement.find({ ownerProfileId: ctx.ownerProfileId })
          .sort({ periodTo: -1 })
          .lean()
      : [],
  ]);

  const tripIds = trips.map((t: any) => t._id);
  const bookings: any[] = tripIds.length
    ? await M.Booking.find({ tripId: { $in: tripIds } }).lean()
    : [];

  const { effectiveFrom, effectiveTo, items } = buildFilteredDataset(
    ctx,
    trips,
    bookings,
    lookups,
    query,
  );

  let columns: OwnerReportColumn[] = [];
  let rows: Record<string, any>[] = [];

  if (query.reportType === "daily-booking" || query.reportType === "monthly-booking") {
    const grouped = new Map<string, any>();
    for (const r of items) {
      const periodKey =
        query.reportType === "daily-booking"
          ? r.bookingDate
          : r.bookingDate.slice(0, 7);
      const b = grouped.get(periodKey) || {
        period: periodKey,
        confirmedBookings: 0,
        cancelledBookings: 0,
        seatsBooked: 0,
        grossPaise: 0,
        refundPaise: 0,
        ownerPayablePaise: 0,
      };
      if (r.booking.status === "Confirmed") {
        b.confirmedBookings += 1;
        b.seatsBooked += Array.isArray(r.booking.passengers)
          ? r.booking.passengers.length
          : 0;
      } else if (r.booking.status === "Cancelled") {
        b.cancelledBookings += 1;
      }
      b.grossPaise += r.fin.grossPaise;
      b.refundPaise += r.fin.refundAmountPaise;
      b.ownerPayablePaise += r.fin.ownerPayablePaise;
      grouped.set(periodKey, b);
    }
    columns = [
      { key: "period", label: query.reportType === "daily-booking" ? "Date (IST)" : "Month" },
      { key: "confirmedBookings", label: "Confirmed Bookings", format: "integer" },
      { key: "cancelledBookings", label: "Cancelled Bookings", format: "integer" },
      { key: "seatsBooked", label: "Booked Seats", format: "integer" },
      { key: "grossPaise", label: "Gross Revenue", format: "currency" },
      { key: "refundPaise", label: "Refunds", format: "currency" },
      { key: "ownerPayablePaise", label: "Owner Net Payable", format: "currency" },
    ];
    rows = [...grouped.values()];
  } else if (
    query.reportType === "historical-booking" ||
    query.reportType === "cancellation" ||
    query.reportType === "refund" ||
    query.reportType === "payment"
  ) {
    columns = [
      { key: "pnr", label: "PNR" },
      { key: "bookingDate", label: "Booking Date" },
      { key: "journeyDate", label: "Journey Date" },
      { key: "registration", label: "Vehicle" },
      { key: "operatorName", label: "Operator" },
      { key: "routeName", label: "Route" },
      { key: "source", label: "Source" },
      { key: "bookingStatus", label: "Status" },
      { key: "paymentStatus", label: "Payment Status" },
      { key: "grossPaise", label: "Ticket Amount", format: "currency" },
      { key: "refundPaise", label: "Refund Amount", format: "currency" },
      { key: "ownerPayablePaise", label: "Owner Payable", format: "currency" },
    ];
    rows = items
      .filter((r) => {
        if (query.reportType === "cancellation") return r.booking.status === "Cancelled";
        if (query.reportType === "refund") {
          return r.fin.refundAmountPaise > 0 || r.booking.paymentStatus === "Refunded";
        }
        return true;
      })
      .map((r) => ({
        pnr: r.booking.pnr || String(r.booking._id).slice(-8).toUpperCase(),
        bookingDate: r.bookingDate,
        journeyDate: r.journeyDate,
        registration: r.registration,
        operatorName: r.operatorName,
        routeName: r.routeName,
        source: r.source.label,
        bookingStatus: r.booking.status,
        paymentStatus: r.booking.paymentStatus,
        grossPaise: Math.round(Number(r.booking.totalPaise || 0)),
        refundPaise: r.fin.refundAmountPaise,
        ownerPayablePaise: r.fin.ownerPayablePaise,
      }));
  } else if (
    query.reportType === "vehicle-sales" ||
    query.reportType === "operator-revenue" ||
    query.reportType === "route-revenue"
  ) {
    const keyField =
      query.reportType === "vehicle-sales"
        ? "registration"
        : query.reportType === "operator-revenue"
          ? "operatorName"
          : "routeName";
    const grouped = new Map<string, any>();
    for (const r of items) {
      const k = r[keyField] || "Unknown";
      const b = grouped.get(k) || {
        dimension: k,
        confirmedBookings: 0,
        seatsBooked: 0,
        grossPaise: 0,
        deductionsPaise: 0,
        ownerPayablePaise: 0,
      };
      if (r.booking.status === "Confirmed") {
        b.confirmedBookings += 1;
        b.seatsBooked += Array.isArray(r.booking.passengers)
          ? r.booking.passengers.length
          : 0;
      }
      b.grossPaise += r.fin.grossPaise;
      b.deductionsPaise +=
        r.fin.agentCommissionPaise +
        r.fin.operatorCommissionPaise +
        r.fin.apiPartnerCommissionPaise +
        r.fin.platformChargesPaise +
        r.fin.taxPaise;
      b.ownerPayablePaise += r.fin.ownerPayablePaise;
      grouped.set(k, b);
    }
    columns = [
      {
        key: "dimension",
        label:
          query.reportType === "vehicle-sales"
            ? "Vehicle"
            : query.reportType === "operator-revenue"
              ? "Operator"
              : "Route",
      },
      { key: "confirmedBookings", label: "Confirmed Bookings", format: "integer" },
      { key: "seatsBooked", label: "Seats Sold", format: "integer" },
      { key: "grossPaise", label: "Gross Revenue", format: "currency" },
      { key: "deductionsPaise", label: "Commissions & Fees", format: "currency" },
      { key: "ownerPayablePaise", label: "Owner Payable", format: "currency" },
    ];
    rows = [...grouped.values()];
  } else if (query.reportType === "settlement") {
    columns = [
      { key: "settlementNumber", label: "Settlement #" },
      { key: "operatorName", label: "Operator" },
      { key: "period", label: "Period" },
      { key: "grossPaise", label: "Gross", format: "currency" },
      { key: "deductionsPaise", label: "Deductions", format: "currency" },
      { key: "netPayablePaise", label: "Net Payable", format: "currency" },
      { key: "paidPaise", label: "Paid", format: "currency" },
      { key: "outstandingPaise", label: "Outstanding", format: "currency" },
      { key: "status", label: "Status" },
    ];
    rows = (settlements as any[])
      .filter((s) => !query.operatorId || String(s.operatorId) === query.operatorId)
      .map((s) => ({
        settlementNumber: s.settlementNumber,
        operatorName:
          lookups.operatorMap.get(String(s.operatorId))?.company || "Operator",
        period: `${s.periodFrom} to ${s.periodTo}`,
        grossPaise: s.grossPaise,
        deductionsPaise: s.deductionsPaise,
        netPayablePaise: s.netPayablePaise,
        paidPaise: s.paidPaise,
        outstandingPaise: s.outstandingPaise,
        status: s.status,
      }));
  } else {
    // occupancy report
    const grouped = new Map<string, any>();
    for (const t of trips as any[]) {
      if (t.status === "Cancelled") continue;
      if (effectiveFrom && t.journeyDate < effectiveFrom) continue;
      if (effectiveTo && t.journeyDate > effectiveTo) continue;
      const vId = resolveVehicleObjectId(t) || "";
      if (query.vehicleId && vId !== query.vehicleId) continue;
      if (query.operatorId && String(t.operatorId) !== query.operatorId) continue;

      const car = vId ? lookups.carMap.get(vId) : null;
      const bus = vId ? lookups.busMap.get(vId) : null;
      const key = vId || String(t._id);
      const seats = bookableSeatsOfTrip(t);
      const booked = seats.filter((s: any) => s.state === "booked").length;
      const b = grouped.get(key) || {
        registration: car?.registrationNumber || bus?.registration || "Vehicle",
        category: car?.vehicleCategory || bus?.type || t.busCategory || "Car",
        tripsCount: 0,
        totalCapacitySeats: 0,
        bookedSeats: 0,
      };
      b.tripsCount += 1;
      b.totalCapacitySeats += seats.length;
      b.bookedSeats += booked;
      grouped.set(key, b);
    }
    columns = [
      { key: "registration", label: "Vehicle" },
      { key: "category", label: "Category" },
      { key: "tripsCount", label: "Trips", format: "integer" },
      { key: "totalCapacitySeats", label: "Total Seat Capacity", format: "integer" },
      { key: "bookedSeats", label: "Booked Seats", format: "integer" },
      { key: "occupancyPercent", label: "Occupancy %", format: "percent" },
    ];
    rows = [...grouped.values()].map((r) => ({
      ...r,
      occupancyPercent: r.totalCapacitySeats
        ? Number(((r.bookedSeats / r.totalCapacitySeats) * 100).toFixed(1))
        : 0,
    }));
  }

  const term = query.search.trim().toLowerCase();
  const filteredRows = term
    ? rows.filter((row) =>
        Object.values(row).some((val) => String(val || "").toLowerCase().includes(term)),
      )
    : rows;

  const firstKey = columns[0]?.key || "";
  filteredRows.sort((a, b) => {
    const cmp = String(a[firstKey] ?? "").localeCompare(String(b[firstKey] ?? ""));
    return query.sortDir === "asc" ? cmp : -cmp;
  });

  const total = filteredRows.length;
  const start = (query.page - 1) * query.limit;
  const pagedRows = filteredRows.slice(start, start + query.limit);

  return {
    reportType: query.reportType,
    filters: { from: effectiveFrom, to: effectiveTo },
    columns,
    rows: pagedRows,
    allRowsCount: total,
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function exportOwnerReportBuffer(
  ctx: AuthorizedOwnerContext,
  query: Parameters<typeof getOwnerReport>[1] & { format: "xlsx" | "csv" | "pdf" },
): Promise<{ filename: string; contentType: string; buffer: Buffer }> {
  requireOwnerPermission(ctx, "reports:export");
  const report = await getOwnerReport(ctx, {
    ...query,
    page: 1,
    limit: 5000,
  });

  const baseName = `owner-${query.reportType}-${report.filters.from || istToday()}`;

  if (query.format === "csv") {
    const header = report.columns.map((c) => csvEscape(c.label)).join(",");
    const lines = report.rows.map((r) =>
      report.columns
        .map((c) => {
          const val = r[c.key];
          if (c.format === "currency") return csvEscape((Number(val || 0) / 100).toFixed(2));
          return csvEscape(val);
        })
        .join(","),
    );
    return {
      filename: `${baseName}.csv`,
      contentType: "text/csv; charset=utf-8",
      buffer: Buffer.from([header, ...lines].join("\r\n"), "utf8"),
    };
  }

  if (query.format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Owner Report");
    ws.addRow([`CRS Owner Report — ${query.reportType}`]);
    ws.addRow([
      `Owner: ${ctx.profile?.name || ctx.user?.name || "Owner"} | Period (IST): ${report.filters.from} to ${report.filters.to}`,
    ]);
    ws.addRow([]);
    const headerRow = ws.addRow(report.columns.map((c) => c.label));
    headerRow.font = { bold: true };
    for (const r of report.rows) {
      ws.addRow(
        report.columns.map((c) => {
          const val = r[c.key];
          if (c.format === "currency") return Math.round(Number(val || 0)) / 100;
          return val ?? "";
        }),
      );
    }
    const out = await wb.xlsx.writeBuffer();
    return {
      filename: `${baseName}.xlsx`,
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from(out),
    };
  }

  const doc = new PDFDocument({ margin: 36, size: "A4", layout: "landscape" });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  doc.fontSize(15).fillColor("#0f2744").text(`CRS Vehicle Owner Report — ${query.reportType}`);
  doc
    .fontSize(9)
    .fillColor("#475569")
    .text(
      `Owner: ${ctx.profile?.name || ctx.user?.name || "Owner"} | Period (IST): ${report.filters.from} to ${report.filters.to} | Rows: ${report.rows.length}`,
    );
  doc.moveDown(0.5);

  doc
    .fontSize(8)
    .fillColor("#0f2744")
    .text(report.columns.map((c) => c.label).join(" | "));
  doc.moveDown(0.2);

  for (const r of report.rows.slice(0, 200)) {
    const line = report.columns
      .map((c) => {
        const val = r[c.key];
        if (c.format === "currency") return inr(Number(val || 0));
        if (c.format === "percent") return `${val}%`;
        return String(val ?? "");
      })
      .join(" | ");
    doc.fontSize(8).fillColor("#1e293b").text(line);
  }
  doc.end();
  return {
    filename: `${baseName}.pdf`,
    contentType: "application/pdf",
    buffer: await done,
  };
}
