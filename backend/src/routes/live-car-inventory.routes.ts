import { Router, type Request } from "express";
import { z } from "zod";
import { rateLimit, type Limiter } from "../middleware/auth.middleware.js";
import { searchLivePartnerInventory } from "../services/live-partner-inventory.service.js";
import { asyncRoute, dateOnly, fail, ok } from "../utils/core.js";
import * as P from "../models/public-api.model.js";
import { hashToken } from "../services/auth.service.js";
import { Booking, Cancellation, Operator, Policy, Refund, Route, Ticket, Trip } from "../models/index.js";
import { createHold, seatList } from "../services/inventory.service.js";
import { issueQuote } from "../services/pricing.service.js";
import { requestCancellation } from "../services/cancellation.service.js";
import { confirmLivePartnerBooking, liveBookingInput } from "../services/live-partner-booking.service.js";
import { quoteCancellation } from "../services/refund-workflow.service.js";

const city = z.string().trim().min(1).max(100);
const querySchema = z
  .object({
    source: city,
    destination: city,
    journeyDate: dateOnly,
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    vehicleType: z.enum(["all", "bus", "car"]).default("all"),
  })
  .strict();

function normalizeIp(value: string) {
  return value.startsWith("::ffff:") ? value.slice(7) : value;
}

function routerFor(limiter: Limiter, carOnly: boolean) {
  const router = Router();
  const ipLimit = rateLimit(limiter, "live-partner-inventory-ip", 240, 60);
  async function liveAccess(req: Request) {
      const authorization = req.get("Authorization") ?? "";
      if (!authorization)
        fail(
          401,
          "PRODUCTION_CREDENTIAL_REQUIRED",
          "Send the production credential in Authorization: Bearer <credential>.",
        );
      const match = /^Bearer (aicar_live_[a-f\d]{64})$/i.exec(authorization);
      if (!match)
        return fail(
          401,
          "PRODUCTION_CREDENTIAL_FORMAT",
          "Expected Authorization: Bearer aicar_live_<64 hexadecimal characters>. Copy the production credential issued in Admin → API Partners.",
        );

      const credentialHash = hashToken(match[1]);
      const partner: any = await P.ApiPartner.findOne({
        onboardingStatus: "Approved",
        status: "Active",
        "productionAccess.status": "Enabled",
        "productionAccess.credentialHash": credentialHash,
      })
        .select(
          "productionAccess.operatorIds productionAccess.allowedIps productionAccess.postpaidBookingEnabled productionAccess.postpaidCancellationEnabled productionAccess.postpaidCreditLimitPaise productionAccess.postpaidOutstandingPaise requestsPerMinute",
        )
        .lean();
      if (!partner)
        fail(
          401,
          "PRODUCTION_ACCESS_UNAVAILABLE",
          "Credential is invalid, rotated, or revoked, or the partner is not approved and active with Production Access enabled. Check Admin → API Partners and use the latest issued credential.",
        );

      const partnerLimit = Number(partner.requestsPerMinute) || 120;
      if (
        !(await limiter.check(
          `live-partner-inventory:${partner._id}`,
          partnerLimit,
          60,
        ))
      )
        fail(
          429,
          "PRODUCTION_PARTNER_RATE_LIMIT",
          `This partner exceeded its configured limit of ${partnerLimit} requests per minute. Wait and retry, or ask Admin to review the partner request limit.`,
        );

      const allowedIps: string[] = partner.productionAccess?.allowedIps ?? [];
      if (allowedIps.length && !allowedIps.includes(normalizeIp(req.ip ?? "")))
        fail(
          403,
          "PRODUCTION_IP_NOT_ALLOWED",
          "The request reached the CRS from an IP that is not on this partner's Production Access allowlist. Add the partner backend's public outbound IP in Admin.",
        );

      return {
        partnerId: String(partner._id),
        operatorIds: (partner.productionAccess?.operatorIds ?? []).map(String) as string[],
        bookingEnabled: partner.productionAccess?.postpaidBookingEnabled === true,
        cancellationEnabled: partner.productionAccess?.postpaidCancellationEnabled === true,
        creditLimitPaise: Number(partner.productionAccess?.postpaidCreditLimitPaise) || 0,
        outstandingPaise: Number(partner.productionAccess?.postpaidOutstandingPaise) || 0,
        credentialHash,
      };
  }
  const objectId = z.string().regex(/^[a-f0-9]{24}$/i);
  const bookingView = (booking: any) => ({
    id: String(booking._id),
    status: booking.status,
    pnr: booking.pnr ?? null,
    totalPaise: booking.totalPaise,
    currency: "INR",
  });
  router.get("/trips/search", ipLimit, asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const parsed = querySchema.parse(req.query);
      if (parsed.source.toLowerCase() === parsed.destination.toLowerCase())
        fail(400, "INVALID_ROUTE", "source and destination must be different cities");
      const result = await searchLivePartnerInventory(
        (await liveAccess(req)).operatorIds,
        parsed,
        carOnly ? "car" : parsed.vehicleType,
      );
      ok(res, result.data, {
        page: parsed.page,
        limit: parsed.limit,
        total: result.total,
        ...(result.emptyReason ? { emptyReason: result.emptyReason } : {}),
      });
    }),
  );
  if (!carOnly) {
    router.get("/capabilities", ipLimit, asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const access = await liveAccess(req);
      const operators = await Operator.find({ _id: { $in: access.operatorIds }, status: "approved", salesBlocked: { $ne: true } }).select("_id").lean();
      const availableCreditPaise = Math.max(0, access.creditLimitPaise - access.outstandingPaise);
      ok(res, {
        version: "1",
        environment: "production",
        inventory: true,
        productionCredential: true,
        allowedOperatorCount: access.operatorIds.length,
        activeAllowedOperatorCount: operators.length,
        holds: access.bookingEnabled,
        booking: access.bookingEnabled,
        cancellation: access.cancellationEnabled,
        postpaidCredit: {
          currency: "INR",
          limitPaise: access.creditLimitPaise,
          outstandingPaise: access.outstandingPaise,
          availablePaise: availableCreditPaise,
        },
        funding: "Admin-configured postpaid partner credit; partner checkout is external",
        paymentMode: "partner_checkout_external",
        livePayments: false,
        liveRefunds: false,
        partnerCheckoutRefunds: "Operator-reviewed; reconcile with partner checkout",
        reschedule: false,
        partnerWallet: false,
        webhooks: "Not exposed on live partner API",
      });
    }));
    router.get("/cities", ipLimit, asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const { operatorIds } = await liveAccess(req);
      const page = z.coerce.number().int().min(1).max(10000).default(1).parse(req.query.page);
      const limit = z.coerce.number().int().min(1).max(100).default(25).parse(req.query.limit);
      const operators = await Operator.find({ _id: { $in: operatorIds }, status: "approved", salesBlocked: { $ne: true } }).select("_id").lean();
      const activeOperatorIds = operators.map((operator) => operator._id);
      if (!activeOperatorIds.length)
        return fail(409, "NO_ACTIVE_ALLOWED_OPERATORS", "Production access is enabled, but none of this partner's allowed operators are currently approved and open for sales. Review the operator allowlist in Admin.");
      const routes = await Route.find({ operatorId: { $in: activeOperatorIds }, status: "Active" })
        .select("source destination")
        .lean();
      const names = [...new Set(routes.flatMap((route: any) => [route.source, route.destination]).filter((value): value is string => typeof value === "string" && value.trim().length > 0))]
        .sort((a, b) => a.localeCompare(b));
      const data = names.map((name) => ({ name, searchValue: name }));
      ok(res, data.slice((page - 1) * limit, page * limit), { page, limit, total: data.length });
    }));
    for (const resource of ["details", "seats", "stops"] as const) {
      const path = resource === "details" ? "/trips/:id" : "/trips/:id/" + resource;
      router.get(path, ipLimit, asyncRoute(async (req, res) => {
        res.set("Cache-Control", "no-store");
        const { operatorIds } = await liveAccess(req);
        const tripId = z.string().regex(/^[a-f\d]{24}$/i).parse(req.params.id);
        const { data: [trip] } = await searchLivePartnerInventory(operatorIds, { tripId, page: 1, limit: 1 });
        if (!trip) return fail(404, "TRIP_NOT_FOUND", "No sellable trip found for this credential and trip ID.");
        if (resource === "seats") {
          ok(res, { tripId, seats: trip.seats, availableSeatsCount: trip.availableSeatsCount, currency: trip.currency });
        } else if (resource === "stops") {
          ok(res, { tripId, ...trip.route, timeZone: "Asia/Kolkata" });
        } else {
          ok(res, trip);
        }
      }));
    }
    router.get("/trips/:id/cancellation-policy", ipLimit, asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const { operatorIds } = await liveAccess(req);
      const tripId = objectId.parse(req.params.id);
      const { data: [trip] } = await searchLivePartnerInventory(operatorIds, { tripId, page: 1, limit: 1 });
      if (!trip) return fail(404, "TRIP_NOT_FOUND", "No sellable trip found for this credential and trip ID.");
      const tripOwner = await Trip.findOne({ _id: tripId, operatorId: { $in: operatorIds } }).select("operatorId").lean();
      if (!tripOwner) return fail(404, "TRIP_NOT_FOUND", "No sellable trip found for this credential and trip ID.");
      const matchedPolicy: any = await Policy.findOne({ operatorId: tripOwner.operatorId }).select("version rules").lean();
      ok(res, {
        tripId,
        configured: Boolean(matchedPolicy),
        version: matchedPolicy?.version ?? null,
        rules: (matchedPolicy?.rules ?? []).map((rule: any) => ({ hoursBefore: rule.hoursBefore, refundPercent: rule.refundPercent })),
        partialSupported: false,
        eligibility: "Final cancellation eligibility and refund are confirmed by operator review against current booking and financial policy.",
      });
    }));
    async function bookingAccess(req: Request, tripId: string) {
      const access = await liveAccess(req);
      if (!access.bookingEnabled)
        fail(403, "PRODUCTION_BOOKING_DISABLED", "Production booking permission is required.");
      const { data } = await searchLivePartnerInventory(access.operatorIds, { tripId, page: 1, limit: 1 });
      if (!data.length) return fail(404, "TRIP_NOT_FOUND", "No sellable trip found for this partner.");
      const trip = await Trip.findOne({ _id: tripId, operatorId: { $in: access.operatorIds } }).select("operatorId").lean();
      if (!trip) return fail(404, "TRIP_NOT_FOUND", "No sellable trip found for this partner.");
      return {
        ...access,
        auth: {
          userId: access.partnerId,
          operatorId: String(trip.operatorId),
          role: "booking_staff" as const,
          sessionId: access.partnerId,
          permissions: ["read", "bookings:write"] as const,
        },
      };
    }
    router.post("/trips/:id/holds", ipLimit, asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const tripId = objectId.parse(req.params.id);
      const { auth } = await bookingAccess(req, tripId);
      const { seats } = z.object({ seats: seatList }).strict().parse(req.body);
      const hold = await createHold({ ...auth, permissions: [...auth.permissions] }, tripId, seats) as {
        holdId: string;
        seats: string[];
        expiresAt: Date;
      };
      ok(res, { id: hold.holdId, seats: hold.seats, expiresAt: hold.expiresAt }, undefined, 201);
    }));
    router.post("/trips/:id/quotes", ipLimit, asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const tripId = objectId.parse(req.params.id);
      const { auth } = await bookingAccess(req, tripId);
      const { seats, holdId } = z.object({ seats: seatList, holdId: z.string().min(1).max(128) }).strict().parse(req.body);
      const quote = await issueQuote({ ...auth, permissions: [...auth.permissions] }, tripId, seats, {}, holdId);
      ok(res, { id: quote.quoteId, holdId, expiresAt: quote.expiresAt, totalPaise: quote.pricing.totalPaise, currency: "INR" });
    }));
    router.post("/bookings", ipLimit, asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const input = liveBookingInput.parse(req.body);
      const { auth, credentialHash } = await bookingAccess(req, input.tripId);
      const booking = await confirmLivePartnerBooking({ ...auth, permissions: [...auth.permissions] }, credentialHash, input);
      ok(res, bookingView(booking), undefined, 201);
    }));
    async function ownedBooking(id: string, access: Awaited<ReturnType<typeof liveAccess>>) {
      const booking = await Booking.findOne({
        _id: id,
        userId: access.partnerId,
        operatorId: { $in: access.operatorIds },
        source: "external",
        fundingMethod: "partner_postpaid",
      }).select("_id operatorId status pnr totalPaise").lean();
      if (!booking) return fail(404, "BOOKING_NOT_FOUND", "Partner booking not found.");
      return booking;
    }
    router.get("/bookings/:id", ipLimit, asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const booking = await ownedBooking(objectId.parse(req.params.id), await liveAccess(req));
      const filter = { bookingId: booking._id, operatorId: booking.operatorId };
      const [cancellation, refund] = await Promise.all([
        Cancellation.findOne(filter).select("status").lean(),
        Refund.findOne(filter).select("status amountPaise").lean(),
      ]);
      ok(res, {
        ...bookingView(booking),
        cancellationStatus: cancellation?.status ?? null,
        checkoutRefundPaise: refund?.status === "Partner checkout refund" ? refund.amountPaise : null,
      });
    }));
    router.get("/bookings/:id/ticket", ipLimit, asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const access = await liveAccess(req);
      const booking = await ownedBooking(objectId.parse(req.params.id), access);
      const ticket = await Ticket.findOne({ bookingId: booking._id, operatorId: booking.operatorId }).lean();
      if (!ticket) return fail(409, "TICKET_NOT_ISSUED", "No confirmed ticket has been issued for this booking.");
      const fullBooking: any = await Booking.findOne({ _id: booking._id, userId: access.partnerId, operatorId: booking.operatorId })
        .select("passengers")
        .lean();
      ok(res, {
        bookingId: String(booking._id),
        pnr: ticket.pnr,
        status: ticket.status,
        issuedAt: ticket.issuedAt,
        passengers: (fullBooking?.passengers ?? []).map((passenger: any) => ({
          name: passenger.name, seat: passenger.seat, boarding: passenger.boarding, dropping: passenger.dropping,
        })),
        environment: "production",
      });
    }));
    router.post("/bookings/:id/cancellation-quotes", ipLimit, asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const access = await liveAccess(req);
      if (!access.cancellationEnabled)
        fail(403, "PRODUCTION_CANCELLATION_DISABLED", "Production cancellation permission is required.");
      const booking = await ownedBooking(objectId.parse(req.params.id), access);
      const quote = await quoteCancellation({
        userId: access.partnerId,
        operatorId: String(booking.operatorId),
        role: "booking_staff",
        sessionId: access.partnerId,
        permissions: ["refunds:write"],
      }, String(booking._id));
      ok(res, {
        id: String(quote._id),
        expiresAt: quote.expiresAt,
        refundPaise: quote.refundPaise,
        retainedPaise: quote.retainedPaise,
        currency: "INR",
        partialSupported: false,
      });
    }));
    router.get("/bookings/:id/refund", ipLimit, asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const access = await liveAccess(req);
      const booking = await ownedBooking(objectId.parse(req.params.id), access);
      const [cancellation, refund] = await Promise.all([
        Cancellation.findOne({ bookingId: booking._id, operatorId: booking.operatorId }).select("status").lean(),
        Refund.findOne({ bookingId: booking._id, operatorId: booking.operatorId }).select("status amountPaise confirmedAt").lean(),
      ]);
      ok(res, {
        bookingId: String(booking._id),
        bookingStatus: booking.status,
        cancellationStatus: cancellation?.status ?? null,
        refund: refund ? { status: refund.status, amountPaise: refund.amountPaise ?? null, confirmedAt: refund.confirmedAt ?? null } : null,
        liveRefunds: false,
        partnerCheckoutRefunds: refund?.status === "Partner checkout refund",
      });
    }));
    router.post("/reschedule", ipLimit, asyncRoute(async (req, res) => {
      await liveAccess(req);
      fail(501, "PRODUCTION_RESCHEDULE_UNAVAILABLE", "Live rescheduling is not enabled for API partners. Contact the operator to handle this booking.");
    }));
    router.get("/wallet", ipLimit, asyncRoute(async (req, res) => {
      await liveAccess(req);
      fail(501, "PRODUCTION_PARTNER_WALLET_UNAVAILABLE", "API partners do not have a wallet. Postpaid credit and settlement are managed by Admin.");
    }));
    router.post("/bookings/:id/cancellations", ipLimit, asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const access = await liveAccess(req);
      if (!access.cancellationEnabled)
        fail(403, "PRODUCTION_CANCELLATION_DISABLED", "Production cancellation permission is required.");
      const bookingId = objectId.parse(req.params.id);
      const booking = await ownedBooking(bookingId, access);
      const { reason } = z.object({ reason: z.string().trim().min(5).max(200) }).strict().parse(req.body);
      const cancellation = await requestCancellation({
        operatorId: String(booking.operatorId),
        userId: access.partnerId,
        sessionId: access.partnerId,
        role: "booking_staff",
        permissions: ["bookings:write"],
      }, bookingId, reason, req.requestId, access.partnerId);
      ok(res, { id: String(cancellation._id), bookingId, status: cancellation.status }, undefined, 202);
    }));
  }
  return router;
}

/** Current CRS inventory for a partner's reviewed operator allowlist. */
export function livePartnerInventoryRouter(limiter: Limiter) {
  return routerFor(limiter, false);
}

/** Backward-compatible car-only search endpoint. */
export function liveCarInventoryRouter(limiter: Limiter) {
  return routerFor(limiter, true);
}
