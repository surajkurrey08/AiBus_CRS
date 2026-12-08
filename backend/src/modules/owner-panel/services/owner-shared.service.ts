import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { ownerTripMatch, type AuthorizedOwnerContext } from "../middleware/owner-context.middleware.js";

const IST_OFFSET_MS = 330 * 60_000;

const istDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function istToday(): string {
  return istDateFormatter.format(new Date());
}

export function toIstDateString(dateInput: Date | string): string {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return istToday();
  return istDateFormatter.format(d);
}

export function addDaysIst(dateStr: string, deltaDays: number): string {
  const base = Date.parse(`${dateStr}T00:00:00.000Z`);
  const next = new Date(base + deltaDays * 86_400_000);
  return next.toISOString().slice(0, 10);
}

export function istStartUtc(dateStr: string): Date {
  return new Date(Date.parse(`${dateStr}T00:00:00.000Z`) - IST_OFFSET_MS);
}

export function istEndUtc(dateStr: string): Date {
  return new Date(Date.parse(`${dateStr}T23:59:59.999Z`) - IST_OFFSET_MS);
}

export function resolveDatePreset(
  preset: string,
  from?: string,
  to?: string,
): { from: string; to: string } {
  const today = istToday();
  if (preset === "today") return { from: today, to: today };
  if (preset === "yesterday") {
    const y = addDaysIst(today, -1);
    return { from: y, to: y };
  }
  if (preset === "last7") {
    return { from: addDaysIst(today, -6), to: today };
  }
  if (preset === "lastMonth") {
    const [year, month] = today.split("-").map(Number);
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
    const mm = String(prevMonth).padStart(2, "0");
    return {
      from: `${prevYear}-${mm}-01`,
      to: `${prevYear}-${mm}-${String(lastDay).padStart(2, "0")}`,
    };
  }
  if (preset === "custom" && from && to) {
    return { from, to };
  }
  if (from && to) return { from, to };
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

export function bookingSourceLabel(b: {
  source?: string;
  bookedByVehicleOwner?: boolean;
}): { code: string; label: string } {
  if (b.bookedByVehicleOwner) {
    return { code: "owner", label: "Direct / Owner" };
  }
  switch (b.source) {
    case "operator":
      return { code: "operator", label: "CRS Operator" };
    case "agent":
      return { code: "agent", label: "CRS Agent" };
    case "customer":
      return { code: "customer", label: "Website / Mobile App" };
    case "external":
      return { code: "external", label: "API Partner" };
    default:
      return { code: "operator", label: "CRS Operator" };
  }
}

export function bookableSeatsOfTrip(trip: any): any[] {
  const raw = Array.isArray(trip?.seats) ? trip.seats : [];
  return raw.filter(
    (s: any) =>
      !s?.isDriver &&
      s?.isBookable !== false &&
      s?.number !== "D" &&
      s?.category !== "driver",
  );
}

export function tripLifecycleStatus(trip: any, now = new Date()): string {
  const raw = String(trip?.status || "Scheduled");
  if (raw === "Cancelled" || raw === "Completed") return raw;
  if (raw === "Arrived") return "Completed";
  if (raw === "On Road") return "Running";
  if (raw === "Boarding") return "Boarding";
  if (trip?.operationStage === "Delayed") return "Delayed";
  if (trip?.departureAt && trip?.arrivalAt) {
    const dep = new Date(trip.departureAt);
    const arr = new Date(trip.arrivalAt);
    if (now >= arr) return "Completed";
    if (now >= dep && now < arr) return "Running";
  }
  return "Scheduled";
}

export async function loadOwnerLookups(ctx: AuthorizedOwnerContext) {
  const vehicleIdList = ctx.historicalVehicleIds;
  const [cars, buses, operators, agreements, refundQuotes] = await Promise.all([
    vehicleIdList.length
      ? M.Car.find({ _id: { $in: vehicleIdList } }).lean()
      : [],
    vehicleIdList.length
      ? M.Bus.find({ _id: { $in: vehicleIdList } }).lean()
      : [],
    ctx.operatorIds.length
      ? M.Operator.find({ _id: { $in: ctx.operatorIds } })
          .select("company email phone address status")
          .lean()
      : [],
    ctx.ownerProfileId
      ? M.OwnerCommercialAgreement.find({
          ownerProfileId: ctx.ownerProfileId,
        })
          .sort({ effectiveFrom: -1, createdAt: -1 })
          .lean()
      : [],
    ctx.operatorIds.length
      ? M.CancellationQuote.find({
          operatorId: { $in: ctx.operatorIds },
          status: { $in: ["Applied", "Approved", "Settled"] },
        })
          .select(
            "bookingId refundPaise retainedPaise agentCommissionReversalPaise",
          )
          .lean()
      : [],
  ]);

  const carMap = new Map<string, any>(cars.map((c: any) => [String(c._id), c]));
  const busMap = new Map<string, any>(buses.map((b: any) => [String(b._id), b]));
  const operatorMap = new Map<string, any>(
    operators.map((o: any) => [String(o._id), o]),
  );
  const refundByBookingId = new Map<string, any>(
    refundQuotes.map((q: any) => [String(q.bookingId), q]),
  );

  return { carMap, busMap, operatorMap, agreements, refundByBookingId };
}

export function resolveEffectiveAgreement(
  agreements: any[],
  operatorId: string,
  vehicleId: string | undefined,
  onDate: Date,
) {
  const matches = agreements.filter((a: any) => {
    if (a.status !== "Active") return false;
    if (String(a.operatorId) !== operatorId) return false;
    if (a.vehicleId && vehicleId && String(a.vehicleId) !== vehicleId) return false;
    if (a.vehicleId && !vehicleId) return false;
    const from = a.effectiveFrom ? new Date(a.effectiveFrom) : null;
    const to = a.effectiveTo ? new Date(a.effectiveTo) : null;
    if (from && onDate < from) return false;
    if (to && onDate > to) return false;
    return true;
  });
  const vehicleSpecific = matches.find((a: any) => Boolean(a.vehicleId));
  return vehicleSpecific || matches[0] || null;
}

export interface OwnerBookingFinanceBreakdown {
  grossPaise: number;
  privateRentalPaise: number;
  cancelledAmountPaise: number;
  retainedCancellationPaise: number;
  refundAmountPaise: number;
  agentCommissionPaise: number;
  operatorCommissionPaise: number;
  apiPartnerCommissionPaise: number;
  platformChargesPaise: number;
  taxPaise: number;
  ownerPayablePaise: number;
  agreementId: string | null;
  agreementModelType: string | null;
  agreementConfigured: boolean;
}

export function computeBookingFinancials(
  booking: any,
  trip: any,
  agreements: any[],
  refundByBookingId: Map<string, any>,
): OwnerBookingFinanceBreakdown {
  const isConfirmed = booking.status === "Confirmed";
  const isCancelled = booking.status === "Cancelled";
  const isPaidOrConfirmed = isConfirmed || isCancelled;

  const totalPaise = Math.round(Number(booking.totalPaise || 0));
  const rawGross = Math.round(
    Number(booking.grossPaise || booking.totalPaise || 0),
  );
  const taxFromBooking = Math.round(Number(booking.taxPaise || 0));
  const platformFromBooking = Math.round(Number(booking.chargePaise || 0));
  const channelCommission = Math.round(Number(booking.commissionPaise || 0));
  const quote = refundByBookingId.get(String(booking._id));

  const grossPaise = isConfirmed ? totalPaise : 0;
  const privateRentalPaise =
    isConfirmed && booking.isFullVehicleBooking ? totalPaise : 0;
  const cancelledAmountPaise = isCancelled ? totalPaise : 0;
  const refundAmountPaise = isCancelled
    ? Math.round(Number(quote?.refundPaise || (booking.paymentStatus === "Refunded" ? totalPaise : 0)))
    : 0;
  const retainedCancellationPaise = isCancelled
    ? Math.max(0, totalPaise - refundAmountPaise)
    : 0;

  const isAgent = booking.source === "agent" || Boolean(booking.agentId);
  const isApi = booking.source === "external" || Boolean(booking.salesPartnerId);

  const commissionReversal = isCancelled
    ? Math.round(Number(quote?.agentCommissionReversalPaise || channelCommission))
    : 0;
  const effectiveChannelCommission = isConfirmed
    ? channelCommission
    : Math.max(0, channelCommission - commissionReversal);

  const agentCommissionPaise = isAgent ? effectiveChannelCommission : 0;
  const apiPartnerCommissionPaise = isApi && !isAgent ? effectiveChannelCommission : 0;

  const effectiveGrossForSplit = isConfirmed
    ? rawGross
    : isCancelled
      ? retainedCancellationPaise
      : 0;

  const vehicleId = trip?.carId
    ? String(trip.carId)
    : trip?.busId
      ? String(trip.busId)
      : undefined;

  const agreement = resolveEffectiveAgreement(
    agreements,
    String(booking.operatorId),
    vehicleId,
    new Date(booking.createdAt || trip?.departureAt || Date.now()),
  );

  let operatorCommissionPaise = 0;
  let platformChargesPaise = isConfirmed ? platformFromBooking : 0;
  let taxPaise = isConfirmed ? taxFromBooking : 0;
  let ownerPayablePaise = 0;

  if (agreement && isPaidOrConfirmed && effectiveGrossForSplit > 0) {
    if (agreement.platformFeeBps > 0 && platformChargesPaise === 0) {
      platformChargesPaise = Math.round(
        (effectiveGrossForSplit * agreement.platformFeeBps) / 10000,
      );
    }
    if (agreement.taxRateBps > 0 && taxPaise === 0) {
      taxPaise = Math.round(
        (effectiveGrossForSplit * agreement.taxRateBps) / 10000,
      );
    }
    if (agreement.operatorCommissionBps > 0) {
      operatorCommissionPaise = Math.round(
        (effectiveGrossForSplit * agreement.operatorCommissionBps) / 10000,
      );
    }

    const netDistributable = Math.max(
      0,
      effectiveGrossForSplit -
        agentCommissionPaise -
        apiPartnerCommissionPaise -
        platformChargesPaise -
        taxPaise,
    );

    if (agreement.modelType === "REVENUE_SHARE") {
      const shareBase = Math.max(0, netDistributable - operatorCommissionPaise);
      ownerPayablePaise = Math.round(
        (shareBase * (agreement.ownerShareBps || 0)) / 10000,
      );
      if (!agreement.operatorCommissionBps) {
        operatorCommissionPaise = Math.max(0, netDistributable - ownerPayablePaise);
      }
    } else if (agreement.modelType === "COMMISSION") {
      ownerPayablePaise = Math.max(0, netDistributable - operatorCommissionPaise);
    } else {
      // FIXED_RENTAL and PER_TRIP agreements earn on trip/period basis rather than per-booking ticket cut
      ownerPayablePaise = 0;
    }
  }

  return {
    grossPaise,
    privateRentalPaise,
    cancelledAmountPaise,
    retainedCancellationPaise,
    refundAmountPaise,
    agentCommissionPaise,
    operatorCommissionPaise,
    apiPartnerCommissionPaise,
    platformChargesPaise,
    taxPaise,
    ownerPayablePaise,
    agreementId: agreement ? String(agreement._id) : null,
    agreementModelType: agreement ? agreement.modelType : null,
    agreementConfigured: Boolean(agreement),
  };
}

export async function findOwnerTrips(
  ctx: AuthorizedOwnerContext,
  filterExtra: Record<string, unknown> = {},
) {
  return M.Trip.find({ $and: [ownerTripMatch(ctx), filterExtra] }).lean();
}

export function resolveVehicleObjectId(trip: any): string | undefined {
  if (trip?.carId) return String(trip.carId);
  if (trip?.busId) return String(trip.busId);
  return undefined;
}

export function objectIdArray(ids: string[]): mongoose.Types.ObjectId[] {
  return ids
    .filter((v) => mongoose.isValidObjectId(v))
    .map((v) => new mongoose.Types.ObjectId(v));
}
