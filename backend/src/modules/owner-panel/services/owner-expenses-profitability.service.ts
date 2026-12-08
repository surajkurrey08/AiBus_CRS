import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { requireAuthorizedVehicle } from "./owner-attachment.service.js";
import {
  computeBookingFinancials,
  findOwnerTrips,
  loadOwnerLookups,
  resolveDatePreset,
  resolveVehicleObjectId,
  toIstDateString,
} from "./owner-shared.service.js";

export async function listVehicleExpenses(
  ctx: AuthorizedOwnerContext,
  query: {
    vehicleId?: string;
    category?: string;
    paidBy?: "Owner" | "Operator";
    expenseType?: string;
    from?: string;
    to?: string;
    search?: string;
    page?: number;
    limit?: number;
  },
) {
  requireOwnerPermission(ctx, "finance:view");
  if (!ctx.ownerProfileId) {
    return {
      summary: { totalPaise: 0, ownerPaidPaise: 0, operatorPaidPaise: 0, operatingPaise: 0, financingPaise: 0, capitalPaise: 0 },
      items: [],
      total: 0,
    };
  }

  const filter: Record<string, unknown> = { ownerProfileId: ctx.ownerProfileId };
  if (query.vehicleId) {
    requireAuthorizedVehicle(ctx, query.vehicleId);
    filter.vehicleId = new mongoose.Types.ObjectId(query.vehicleId);
  }
  if (query.category) filter.category = query.category;
  if (query.paidBy) filter.paidBy = query.paidBy;
  if (query.expenseType) filter.expenseType = query.expenseType;
  if (query.from || query.to) {
    const ed: Record<string, string> = {};
    if (query.from) ed.$gte = query.from;
    if (query.to) ed.$lte = query.to;
    filter.expenseDate = ed;
  }

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 25)));

  const [lookups, rows] = await Promise.all([
    loadOwnerLookups(ctx),
    M.VehicleExpense.find(filter).sort({ expenseDate: -1, createdAt: -1 }).lean(),
  ]);

  const term = (query.search || "").trim().toLowerCase();
  const mapped = (rows as any[])
    .map((e) => {
      const car = e.vehicleId ? lookups.carMap.get(String(e.vehicleId)) : null;
      const bus = e.vehicleId ? lookups.busMap.get(String(e.vehicleId)) : null;
      return {
        ...e,
        id: String(e._id),
        vehicleId: e.vehicleId ? String(e.vehicleId) : null,
        vehicleRegistration: car?.registrationNumber || bus?.registration || "General Fleet",
      };
    })
    .filter((e) =>
      !term
        ? true
        : [e.vehicleRegistration, e.category, e.vendorDetails, e.invoiceNumber, e.notes]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(term)),
    );

  let totalPaise = 0;
  let ownerPaidPaise = 0;
  let operatorPaidPaise = 0;
  let operatingPaise = 0;
  let financingPaise = 0;
  let capitalPaise = 0;

  for (const e of mapped) {
    if (e.approvalStatus === "Rejected") continue;
    const amt = Math.round(Number(e.amountPaise || 0));
    totalPaise += amt;
    if (e.paidBy === "Operator") operatorPaidPaise += amt;
    else ownerPaidPaise += amt;
    if (e.expenseType === "Financing") financingPaise += amt;
    else if (e.expenseType === "Capital") capitalPaise += amt;
    else operatingPaise += amt;
  }

  return {
    summary: {
      totalPaise,
      ownerPaidPaise,
      operatorPaidPaise,
      operatingPaise,
      financingPaise,
      capitalPaise,
    },
    items: mapped.slice((page - 1) * limit, page * limit),
    total: mapped.length,
    page,
    limit,
  };
}

export async function createManualExpense(
  ctx: AuthorizedOwnerContext,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "expenses:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  if (input.vehicleId) requireAuthorizedVehicle(ctx, input.vehicleId);

  const created: any = await M.VehicleExpense.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
    sourceModule: "Manual",
    sourceRecordId: null,
    approvalStatus: "Approved",
    createdBy: ctx.userId,
    updatedBy: ctx.userId,
  });

  await M.Audit.create({
    actorId: ctx.userId,
    action: "owner.expense.create",
    resource: "VehicleExpense",
    resourceId: String(created._id),
    requestId,
    metadata: {
      ownerProfileId: String(ctx.ownerProfileId),
      category: created.category,
      amountPaise: created.amountPaise,
      paidBy: created.paidBy,
    },
  });

  return { id: String(created._id), ...created.toObject() };
}

export async function updateExpenseRecord(
  ctx: AuthorizedOwnerContext,
  expenseId: string,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "expenses:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  const doc: any = await M.VehicleExpense.findOne({
    _id: expenseId,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (!doc) fail(404, "EXPENSE_NOT_FOUND", "Expense record not found");
  if (input.vehicleId) requireAuthorizedVehicle(ctx, input.vehicleId);

  Object.assign(doc, input, { updatedBy: ctx.userId });
  await doc.save();

  await M.Audit.create({
    actorId: ctx.userId,
    action: "owner.expense.update",
    resource: "VehicleExpense",
    resourceId: String(doc._id),
    requestId,
    metadata: { ownerProfileId: String(ctx.ownerProfileId), ...input },
  });

  return { id: String(doc._id), ...doc.toObject() };
}

export async function getVehicleProfitabilityReport(
  ctx: AuthorizedOwnerContext,
  query: {
    preset?: string;
    from?: string;
    to?: string;
    vehicleId?: string;
  },
) {
  requireOwnerPermission(ctx, "finance:view");
  const range = resolveDatePreset(query.preset || "thisMonth", query.from, query.to);
  if (query.vehicleId) requireAuthorizedVehicle(ctx, query.vehicleId);

  const [lookups, trips, expenses, settlements] = await Promise.all([
    loadOwnerLookups(ctx),
    findOwnerTrips(ctx, {}),
    ctx.ownerProfileId
      ? M.VehicleExpense.find({
          ownerProfileId: ctx.ownerProfileId,
          expenseDate: { $gte: range.from, $lte: range.to },
          approvalStatus: { $ne: "Rejected" },
        }).lean()
      : [],
    ctx.ownerProfileId
      ? M.OwnerSettlement.find({ ownerProfileId: ctx.ownerProfileId }).lean()
      : [],
  ]);

  const tripIds = trips.map((t: any) => t._id);
  const bookings: any[] = tripIds.length
    ? await M.Booking.find({ tripId: { $in: tripIds } }).lean()
    : [];
  const tripMap = new Map(trips.map((t: any) => [String(t._id), t]));

  const perVehicle = new Map<string, any>();
  const ensureVehicle = (vid: string) => {
    const car = lookups.carMap.get(vid);
    const bus = lookups.busMap.get(vid);
    const existing = perVehicle.get(vid);
    if (existing) return existing;
    const row = {
      vehicleId: vid,
      registration: car?.registrationNumber || bus?.registration || "General Fleet",
      category: car?.vehicleCategory || bus?.type || "Fleet",
      grossTicketRevenuePaise: 0,
      ownerEarningsPaise: 0,
      privateRentalRevenuePaise: 0,
      maintenanceExpensesPaise: 0,
      fuelExpensesPaise: 0,
      insuranceExpensesPaise: 0,
      driverStaffExpensesPaise: 0,
      otherOperatingExpensesPaise: 0,
      financingOutflowPaise: 0,
      capitalOutflowPaise: 0,
      totalRecordedOperatingExpensesPaise: 0,
      operatorPaidExpensesPaise: 0,
      estimatedOperatingProfitPaise: 0,
    };
    perVehicle.set(vid, row);
    return row;
  };

  for (const vid of [...lookups.carMap.keys(), ...lookups.busMap.keys()]) {
    if (!query.vehicleId || query.vehicleId === vid) ensureVehicle(vid);
  }

  for (const b of bookings) {
    const trip = tripMap.get(String(b.tripId));
    if (!trip) continue;
    const bDate = toIstDateString(b.createdAt);
    if (bDate < range.from || bDate > range.to) continue;
    const vid = resolveVehicleObjectId(trip) || "general";
    if (query.vehicleId && vid !== query.vehicleId) continue;

    const row = ensureVehicle(vid);
    const fin = computeBookingFinancials(
      b,
      trip,
      lookups.agreements,
      lookups.refundByBookingId,
    );
    row.grossTicketRevenuePaise += fin.grossPaise;
    row.privateRentalRevenuePaise += fin.privateRentalPaise;
    row.ownerEarningsPaise += fin.ownerPayablePaise;
  }

  for (const ex of expenses as any[]) {
    const vid = ex.vehicleId ? String(ex.vehicleId) : "general";
    if (query.vehicleId && vid !== query.vehicleId) continue;
    const row = ensureVehicle(vid);
    const amt = Math.round(Number(ex.amountPaise || 0));

    if (ex.paidBy === "Operator") {
      row.operatorPaidExpensesPaise += amt;
      continue;
    }

    if (ex.expenseType === "Financing") {
      row.financingOutflowPaise += amt;
      continue;
    }
    if (ex.expenseType === "Capital") {
      row.capitalOutflowPaise += amt;
      continue;
    }

    row.totalRecordedOperatingExpensesPaise += amt;
    if (["Maintenance", "Repairs", "Spare Parts", "Tyres", "Battery", "Cleaning"].includes(ex.category)) {
      row.maintenanceExpensesPaise += amt;
    } else if (ex.category === "Fuel") {
      row.fuelExpensesPaise += amt;
    } else if (ex.category === "Insurance") {
      row.insuranceExpensesPaise += amt;
    } else if (["Driver Salary", "Staff Salary"].includes(ex.category)) {
      row.driverStaffExpensesPaise += amt;
    } else {
      row.otherOperatingExpensesPaise += amt;
    }
  }

  const vehicles = [...perVehicle.values()].map((r) => ({
    ...r,
    estimatedOperatingProfitPaise:
      r.ownerEarningsPaise - r.totalRecordedOperatingExpensesPaise,
  }));

  const totals = vehicles.reduce(
    (acc, r) => ({
      grossTicketRevenuePaise: acc.grossTicketRevenuePaise + r.grossTicketRevenuePaise,
      ownerEarningsPaise: acc.ownerEarningsPaise + r.ownerEarningsPaise,
      privateRentalRevenuePaise: acc.privateRentalRevenuePaise + r.privateRentalRevenuePaise,
      maintenanceExpensesPaise: acc.maintenanceExpensesPaise + r.maintenanceExpensesPaise,
      fuelExpensesPaise: acc.fuelExpensesPaise + r.fuelExpensesPaise,
      insuranceExpensesPaise: acc.insuranceExpensesPaise + r.insuranceExpensesPaise,
      driverStaffExpensesPaise: acc.driverStaffExpensesPaise + r.driverStaffExpensesPaise,
      otherOperatingExpensesPaise: acc.otherOperatingExpensesPaise + r.otherOperatingExpensesPaise,
      totalRecordedExpensesPaise:
        acc.totalRecordedExpensesPaise + r.totalRecordedOperatingExpensesPaise,
      estimatedOperatingProfitPaise:
        acc.estimatedOperatingProfitPaise + r.estimatedOperatingProfitPaise,
      financingOutflowPaise: acc.financingOutflowPaise + r.financingOutflowPaise,
      capitalOutflowPaise: acc.capitalOutflowPaise + r.capitalOutflowPaise,
      operatorPaidExpensesPaise: acc.operatorPaidExpensesPaise + r.operatorPaidExpensesPaise,
    }),
    {
      grossTicketRevenuePaise: 0,
      ownerEarningsPaise: 0,
      privateRentalRevenuePaise: 0,
      maintenanceExpensesPaise: 0,
      fuelExpensesPaise: 0,
      insuranceExpensesPaise: 0,
      driverStaffExpensesPaise: 0,
      otherOperatingExpensesPaise: 0,
      totalRecordedExpensesPaise: 0,
      estimatedOperatingProfitPaise: 0,
      financingOutflowPaise: 0,
      capitalOutflowPaise: 0,
      operatorPaidExpensesPaise: 0,
    },
  );

  let actualReceivedSettlementsPaise = 0;
  let pendingSettlementsPaise = 0;
  for (const s of settlements as any[]) {
    actualReceivedSettlementsPaise += Math.round(Number(s.paidPaise || 0));
    if (["Pending", "Processing", "Partially Paid", "Disputed"].includes(s.status)) {
      pendingSettlementsPaise += Math.round(Number(s.outstandingPaise || 0));
    }
  }

  return {
    period: range,
    profitabilityNote:
      "Operating profit is estimated from Phase 1 commercial agreement earnings minus recorded owner-paid operating expenses (excluding financing EMI, capital outlays, and operator-paid expenses).",
    summary: {
      ...totals,
      actualReceivedSettlementsPaise,
      pendingSettlementsPaise,
    },
    vehicles,
  };
}
