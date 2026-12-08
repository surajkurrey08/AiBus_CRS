import { Router, type Request } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import type { Config } from "../config/env.js";
import { asyncRoute, fail, ok, type Principal } from "../utils/core.js";
import { tenant } from "../middleware/authorization.js";
import * as M from "../models/index.js";
import { bookingActors, bookingRecords, describeBookingActor } from "../services/booking-records.service.js";
import {
  cancelBookingDirect,
  confirmDirectBooking,
  createBooking,
  createHold,
  passengerInput,
  releaseHold,
  seatList,
} from "../services/inventory.service.js";
import {
  contactInput,
  gstInput,
  issueQuote,
} from "../services/pricing.service.js";
import {
  buildCounterCitiesCatalog,
  searchCounterTrips,
} from "../services/counter-search.service.js";
import { dateOnly, id, text } from "../validators/common.schemas.js";
import { getOperatorFleetComplianceStatus } from "../modules/owner-panel/services/owner-admin-phase2.service.js";
import { evaluateVehicleDocumentCompliance } from "../modules/owner-panel/services/vehicle-doc-compliance.service.js";
import {
  getOperatorVehicleDocumentStatus,
  operatorNotifyOwnerToUploadDocuments,
  requestAdminAssistanceForCase,
  searchOperatorOwnerDirectory,
} from "../modules/owner-panel/services/vehicle-doc-workflow.service.js";
import { requestAdminAssistanceSchema } from "../modules/owner-panel/validators/vehicle-document-workflow.schemas.js";
import {
  listOperatorEmergencyIncidents,
  operatorApproveReplacement,
  operatorReplacementCandidates,
  operatorUpdateIncidentStatus,
} from "../modules/owner-panel/services/owner-phase3-admin-operator.service.js";
import { updateIncidentStatusSchema } from "../modules/owner-panel/validators/owner-panel-phase3.schemas.js";
import { ownerReliabilityRouter } from "../modules/owner-panel/routes/owner-reliability.routes.js";

function requireOperatorAdmin(req: Request) {
  if (
    req.auth.role !== "operator_admin" ||
    !req.auth.permissions.includes("fleet:write")
  )
    fail(
      403,
      "FORBIDDEN",
      "Vehicle owner management requires an operator admin",
    );
}

async function assignedVehicles(scope: { operatorId: string }, ownerId: unknown) {
  const [cars, buses] = await Promise.all([
    M.Car.find({ ...scope, ownerId })
      .select(
        "registrationNumber make model vehicleCategory bookablePassengerCapacity status images ownerConnectionId approvalStatus",
      )
      .lean(),
    M.Bus.find({ ...scope, ownerId })
      .select("registration name type capacity status images")
      .lean(),
  ]);
  return [
    ...cars.map((car) => ({
      id: String(car._id),
      registration: car.registrationNumber,
      name: `${car.make} ${car.model}`,
      category: car.vehicleCategory,
      capacity: car.bookablePassengerCapacity,
      status: car.status,
      approvalStatus: car.approvalStatus,
      photos: (Array.isArray(car.images) ? car.images : []).map((name: string) => /^[a-f\d-]{36}\.(jpg|png|webp)$/.test(name) ? `/api/v1/operator/owner-connections/${car.ownerConnectionId}/fleet-vehicles/${car._id}/photos/${name}` : name),
    })),
    ...buses.map((bus) => ({
      id: String(bus._id),
      registration: bus.registration,
      name: bus.name,
      category: bus.type,
      capacity: bus.capacity,
      photos: (Array.isArray(bus.images) ? bus.images : []).filter((url: string) => url.startsWith("https://")),
      status: bus.status,
    })),
  ];
}

export function vehicleOwnerManagementRouter(config?: Config) {
  const router = Router();
  router.use("/emergency", ownerReliabilityRouter("operator"));
  router.get(
    "/vehicle-owners",
    asyncRoute(async (req, res) => {
      requireOperatorAdmin(req);
      const scope = tenant(req);
      const owners = await M.FleetOwner.find({ ...scope, status: "Active" }).select("name email ownerProfileId").sort({ name: 1 }).lean();
      const accounts = await M.User.find({ role: "vehicle_owner", $or: [{ ...scope }, { ownerProfileId: { $in: owners.map(o => o.ownerProfileId).filter(Boolean) } }] }).select("fleetOwnerId ownerProfileId email").lean();
      const logins = new Map(accounts.filter(a => a.fleetOwnerId).map(account => [String(account.fleetOwnerId), account.email]));
      const profileLogins = new Map(accounts.filter(a => a.ownerProfileId).map(account => [String(account.ownerProfileId), account.email]));
      ok(
        res,
        owners.map((owner) => ({
          id: String(owner._id),
          name: owner.name,
          email: owner.email,
          loginEmail: profileLogins.get(String(owner.ownerProfileId)) || logins.get(String(owner._id)),
        })),
      );
    }),
  );

  router.get(
    "/vehicle-owners/:id/vehicles",
    asyncRoute(async (req, res) => {
      requireOperatorAdmin(req);
      const scope = tenant(req);
      const ownerId = id.parse(req.params.id);
      const owner = await M.FleetOwner.exists({ ...scope, _id: ownerId, status: "Active" });
      if (!owner) fail(404, "NOT_FOUND", "Vehicle owner not found");
      ok(res, await assignedVehicles(scope, ownerId));
    }),
  );

  router.post("/vehicle-owners", asyncRoute(async () => {
    fail(403, "ADMIN_OWNER_CREATION_REQUIRED", "Owner accounts are created only by the platform administrator. Use an owner connection request.");
  }));

  router.patch("/cars/:id/owner", asyncRoute(async () => { fail(403, "OWNER_CONFIRMATION_REQUIRED", "Vehicle ownership changes require owner confirmation and administrator review. Use Owner Connections."); }));

  router.get(
    "/fleet/compliance-status",
    asyncRoute(async (req, res) => {
      if (!req.auth.operatorId || req.auth.agentId || !req.auth.permissions.includes("read")) {
        fail(403, "FORBIDDEN", "Operator staff access required");
      }
      const scope = tenant(req);
      ok(res, await getOperatorFleetComplianceStatus(scope.operatorId));
    }),
  );

  router.get(
    "/emergency/incidents",
    asyncRoute(async (req, res) => {
      if (!req.auth.operatorId || req.auth.agentId || !req.auth.permissions.includes("read")) {
        fail(403, "FORBIDDEN", "Operator staff access required");
      }
      const scope = tenant(req);
      ok(res, await listOperatorEmergencyIncidents(scope.operatorId));
    }),
  );

  router.patch(
    "/emergency/incidents/:id/status",
    asyncRoute(async (req, res) => {
      if (!req.auth.operatorId || req.auth.agentId || !req.auth.permissions.includes("fleet:write")) {
        fail(403, "FORBIDDEN", "Operator fleet permission required");
      }
      const scope = tenant(req);
      const input = updateIncidentStatusSchema.parse(req.body);
      ok(
        res,
        await operatorUpdateIncidentStatus(
          scope.operatorId,
          req.auth.userId,
          id.parse(req.params.id),
          input,
          req.requestId,
        ),
      );
    }),
  );

  router.get(
    "/emergency/replacements/:id/candidates",
    asyncRoute(async (req, res) => {
      if (!req.auth.operatorId || req.auth.agentId || !req.auth.permissions.includes("read")) {
        fail(403, "FORBIDDEN", "Operator staff access required");
      }
      const scope = tenant(req);
      ok(
        res,
        await operatorReplacementCandidates(
          scope.operatorId,
          id.parse(req.params.id),
        ),
      );
    }),
  );

  router.post(
    "/emergency/replacements/:id/approve",
    asyncRoute(async (req, res) => {
      if (!req.auth.operatorId || req.auth.agentId || !req.auth.permissions.includes("fleet:write")) {
        fail(403, "FORBIDDEN", "Operator fleet permission required");
      }
      const scope = tenant(req);
      const body = z
        .object({
          replacementVehicleId: id,
          assignedDriverId: id.nullable().optional(),
          allocationPlanNotes: z.string().max(1000).optional(),
        })
        .parse(req.body);
      ok(
        res,
        await operatorApproveReplacement(
          scope.operatorId,
          id.parse(req.params.id),
          body,
          req.auth.userId,
        ),
      );
    }),
  );

  // ---- Operator Centralized Vehicle Document Workflow Endpoints ----
  router.get(
    "/owner-directory",
    asyncRoute(async (req, res) => {
      if (!req.auth.operatorId || req.auth.agentId || !req.auth.permissions.includes("read")) {
        fail(403, "FORBIDDEN", "Operator staff access required");
      }
      const search = z.string().trim().max(100).optional().parse(req.query.search);
      ok(res, await searchOperatorOwnerDirectory(search));
    }),
  );

  router.get(
    "/vehicles/:id/document-status",
    asyncRoute(async (req, res) => {
      if (!req.auth.operatorId || req.auth.agentId || !req.auth.permissions.includes("read")) {
        fail(403, "FORBIDDEN", "Operator staff access required");
      }
      const scope = tenant(req);
      ok(
        res,
        await getOperatorVehicleDocumentStatus(
          scope.operatorId,
          id.parse(req.params.id),
          config,
        ),
      );
    }),
  );

  router.get(
    "/vehicles/:id/approval-history",
    asyncRoute(async (req, res) => {
      if (!req.auth.operatorId || req.auth.agentId || !req.auth.permissions.includes("read")) {
        fail(403, "FORBIDDEN", "Operator staff access required");
      }
      const scope = tenant(req);
      const data = await getOperatorVehicleDocumentStatus(
        scope.operatorId,
        id.parse(req.params.id),
        config,
      );
      ok(res, {
        vehicleId: data.vehicleId,
        registration: data.registration,
        requestCode: data.requestCode,
        overallStatus: data.overallStatus,
        history: data.approvalHistory,
      });
    }),
  );

  router.get(
    "/vehicles/:id/scheduling-eligibility",
    asyncRoute(async (req, res) => {
      if (!req.auth.operatorId || req.auth.agentId || !req.auth.permissions.includes("read")) {
        fail(403, "FORBIDDEN", "Operator staff access required");
      }
      const scope = tenant(req);
      const vehicleId = id.parse(req.params.id);
      const car = await M.Car.exists({ _id: vehicleId, ...scope });
      const bus = !car ? await M.Bus.exists({ _id: vehicleId, ...scope }) : null;
      if (!car && !bus) fail(404, "VEHICLE_NOT_FOUND", "Vehicle not found");
      const q = z
        .object({
          departureAt: z.string().datetime({ offset: true }).optional(),
          arrivalAt: z.string().datetime({ offset: true }).optional(),
        })
        .parse(req.query);
      const tripWindow =
        q.departureAt && q.arrivalAt
          ? { departureAt: new Date(q.departureAt), arrivalAt: new Date(q.arrivalAt) }
          : undefined;
      ok(res, await evaluateVehicleDocumentCompliance(vehicleId, { tripWindow }));
    }),
  );

  router.post(
    "/vehicles/:id/request-documents",
    asyncRoute(async (req, res) => {
      if (!req.auth.operatorId || req.auth.agentId || !req.auth.permissions.includes("fleet:write")) {
        fail(403, "FORBIDDEN", "Operator fleet permission required");
      }
      const scope = tenant(req);
      const body = z.object({ notes: z.string().trim().max(500).optional() }).strict().parse(req.body ?? {});
      ok(
        res,
        await operatorNotifyOwnerToUploadDocuments(
          scope.operatorId,
          req.auth,
          id.parse(req.params.id),
          body.notes,
          req.requestId,
        ),
        undefined,
        201,
      );
    }),
  );

  router.post(
    "/vehicles/:id/request-admin-assistance",
    asyncRoute(async (req, res) => {
      if (!req.auth.operatorId || req.auth.agentId || !req.auth.permissions.includes("fleet:write")) {
        fail(403, "FORBIDDEN", "Operator fleet permission required");
      }
      const scope = tenant(req);
      const body = requestAdminAssistanceSchema.parse(req.body ?? {});
      ok(
        res,
        await requestAdminAssistanceForCase({
          actorId: req.auth.userId,
          actorRole: req.auth.role,
          operatorId: scope.operatorId,
          caseIdOrVehicleId: id.parse(req.params.id),
          channel: body.channel,
          notes: body.notes,
          senderPhone: body.senderPhone,
          requestId: req.requestId,
          config,
        }),
        undefined,
        201,
      );
    }),
  );

  return router;
}

async function requireOwnerContext(req: Request) {
  if (req.auth.role !== "vehicle_owner")
    fail(403, "FORBIDDEN", "Vehicle owner access required");
  const scope = tenant(req);
  const account = await M.User.findOne({
    ...scope,
    _id: req.auth.userId,
    role: "vehicle_owner",
    active: true,
  })
    .select("fleetOwnerId")
    .lean();
  const ownerId = account?.fleetOwnerId;
  if (!ownerId) {
    fail(403, "OWNER_INACTIVE", "Vehicle owner access is unavailable");
    throw new Error("OWNER_INACTIVE");
  }
  return { scope, ownerId };
}

async function ownedOwnerTrip(
  scope: { operatorId: string },
  ownerId: unknown,
  rawTripId: string | string[] | undefined,
) {
  const tripId = id.parse(rawTripId);
  const trip = (await M.Trip.findOne({
    ...scope,
    _id: tripId,
    fleetOwnerId: ownerId,
  }).lean()) as any;
  if (!trip) fail(404, "NOT_FOUND", "Trip not found");
  return { tripId, trip };
}

function ownerBookingPrincipal(req: Request): Principal {
  return { ...req.auth, permissions: ["bookings:write"] };
}

export function vehicleOwnerRouter(config: Config) {
  const router = Router();
  router.get("/booking-records", asyncRoute(async (req, res) => {
    const { scope, ownerId } = await requireOwnerContext(req);
    ok(res, await bookingRecords(scope.operatorId, req.query, { ownerId: String(ownerId), ownerUserId: req.auth.userId }, false));
  }));
  router.get(
    "/overview",
    asyncRoute(async (req, res) => {
      const { scope, ownerId } = await requireOwnerContext(req);
      const query = z
        .object({
          from: dateOnly,
          to: dateOnly,
          page: z.coerce.number().int().min(1).max(1000).default(1),
        })
        .strict()
        .refine(
          (value) => value.from <= value.to,
          "End date must follow the start date",
        )
        .parse(req.query);
      const filter = {
        ...scope,
        fleetOwnerId: ownerId,
        journeyDate: { $gte: query.from, $lte: query.to },
      };
      const [vehicles, rows, totalTrips] = await Promise.all([
        assignedVehicles(scope, ownerId),
        M.Trip.find(filter)
          .select(
            "tripNumber routeName routeId carRegistration departureAt arrivalAt journeyDate status seats.number seats.state seats.isDriver seats.isBookable seats.category",
          )
          .sort({ departureAt: 1, _id: 1 })
          .skip((query.page - 1) * 25)
          .limit(25)
          .lean(),
        M.Trip.countDocuments(filter),
      ]);
      const routes = await M.Route.find({
        ...scope,
        _id: { $in: rows.map((trip) => trip.routeId) },
      })
        .select("source destination")
        .lean();
      const routeNames = new Map(
        routes.map((route) => [
          String(route._id),
          `${route.source} → ${route.destination}`,
        ]),
      );
      ok(res, {
        vehicles,
        trips: rows.map((trip) => {
          const seats = (
            trip.seats as {
              number: string;
              state: string;
              isDriver?: boolean;
              isBookable?: boolean;
              category?: string;
            }[]
          ).filter(
            (seat) =>
              !seat.isDriver &&
              seat.isBookable !== false &&
              seat.number !== "D" &&
              seat.category !== "driver",
          );
          return {
            id: String(trip._id),
            number: trip.tripNumber,
            route: trip.routeName || routeNames.get(String(trip.routeId)),
            registration: trip.carRegistration,
            departureAt: trip.departureAt,
            arrivalAt: trip.arrivalAt,
            status: trip.status,
            capacity: seats.length,
            bookedSeats: seats.filter((seat) => seat.state === "booked").length,
          };
        }),
        totalTrips,
      });
    }),
  );

  router.get(
    "/counter/cities",
    asyncRoute(async (req, res) => {
      const { scope, ownerId } = await requireOwnerContext(req);
      const routeIds = await M.Trip.distinct("routeId", {
        ...scope,
        fleetOwnerId: ownerId,
        status: "Scheduled",
      });
      if (!routeIds.length)
        return ok(res, { cities: [], destinationsByOrigin: {} });
      ok(res, await buildCounterCitiesCatalog(scope.operatorId, routeIds));
    }),
  );

  router.get(
    "/counter/trips",
    asyncRoute(async (req, res) => {
      const { scope, ownerId } = await requireOwnerContext(req);
      const q = z
        .object({
          from: z.string().trim().max(80).default(""),
          to: z.string().trim().max(80).default(""),
          journeyDate: dateOnly,
          page: z.coerce.number().int().min(1).default(1),
          limit: z.coerce.number().int().min(1).max(50).default(20),
        })
        .strict()
        .parse(req.query);
      const result = await searchCounterTrips(config, scope.operatorId, q, {
        fleetOwnerId: ownerId,
      });
      ok(res, result.data, result.meta);
    }),
  );

  router.get(
    "/counter/trips/:id/seats",
    asyncRoute(async (req, res) => {
      const { scope, ownerId } = await requireOwnerContext(req);
      const { trip } = await ownedOwnerTrip(scope, ownerId, req.params.id);
      const now = new Date();
      const bookingIds = (trip.seats as any[])
        .filter((s: any) => s.state === "booked" && s.bookingId)
        .map((s: any) => s.bookingId);
      const bookings: any[] = bookingIds.length
        ? await M.Booking.find({ ...scope, _id: { $in: bookingIds } })
            .select("_id source agentId createdByUserId bookedByVehicleOwner commissionSnapshot")
            .lean()
        : [];
      const bookingMap = new Map(bookings.map((b: any) => [String(b._id), b]));
      const actors = await bookingActors(scope.operatorId, bookings);

      const seats = (trip.seats as any[]).map((s) => {
        const booking = s.bookingId ? bookingMap.get(String(s.bookingId)) : null;
        const actor = s.state === "booked" && booking
          ? describeBookingActor(booking, actors.get(String(booking.createdByUserId)))
          : undefined;
        return {
          number: s.number,
          deck: s.deck,
          row: s.row,
          column: s.column,
          category: s.category,
          farePaise: s.farePaise,
          quotaLabel: s.quotaLabel,
          isDriver: !!s.isDriver || s.number === "D" || s.category === "driver",
          isBookable:
            s.isBookable !== false &&
            !s.isDriver &&
            s.number !== "D" &&
            s.category !== "driver",
          state:
            s.state === "held" && s.holdUntil && new Date(s.holdUntil) <= now
              ? "available"
              : s.state,
          bookedByChannel: actor?.channel,
          bookedByName: actor?.name ? `${actor.label} · ${actor.name}` : actor?.label,
        };
      });
      ok(res, {
        tripId: String(trip._id),
        status: trip.status,
        inventoryOwner: trip.inventoryOwner,
        seats,
      });
    }),
  );

  router.get(
    "/counter/trips/:id/bookings",
    asyncRoute(async (req, res) => {
      const { scope, ownerId } = await requireOwnerContext(req);
      const { tripId } = await ownedOwnerTrip(scope, ownerId, req.params.id);
      const bookings = await M.Booking.find({
        ...scope,
        tripId,
        createdByUserId: req.auth.userId,
        bookedByVehicleOwner: true,
        status: { $in: ["Confirmed", "Pending payment"] },
      })
        .select("_id reference pnr status paymentStatus source bookedByVehicleOwner createdByUserId agentId salesPartnerId commissionSnapshot passengers.name passengers.seat totalPaise createdAt")
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();
      const actors = await bookingActors(scope.operatorId, bookings);
      ok(res, {
        bookings: bookings.map((b: any) => ({
          id: String(b._id),
          reference: b.reference,
          pnr: b.pnr,
          status: b.status,
          paymentStatus: b.paymentStatus,
          totalPaise: b.totalPaise,
          createdAt: b.createdAt,
          actor: describeBookingActor(b, actors.get(String(b.createdByUserId))),
          passengers: (b.passengers || []).map((p: any) => ({ seat: p.seat, name: p.name })),
        })),
      });
    }),
  );
  router.post(
    "/counter/trips/:id/quote",
    asyncRoute(async (req, res) => {
      const { scope, ownerId } = await requireOwnerContext(req);
      const { tripId } = await ownedOwnerTrip(scope, ownerId, req.params.id);
      const input = z
        .object({
          seats: seatList,
          holdId: z.string().uuid().optional(),
          fromCity: text.optional(),
          toCity: text.optional(),
          promoCode: z
            .string()
            .regex(/^[A-Z\d_-]{3,24}$/)
            .optional(),
        })
        .strict()
        .parse(req.body);
      ok(
        res,
        await issueQuote(
          req.auth,
          tripId,
          input.seats,
          {
            fromCity: input.fromCity,
            toCity: input.toCity,
            promoCode: input.promoCode,
            operatorDiscountPaise: 0,
          },
          input.holdId,
        ),
      );
    }),
  );

  router.post(
    "/counter/trips/:id/holds",
    asyncRoute(async (req, res) => {
      const { scope, ownerId } = await requireOwnerContext(req);
      const { tripId } = await ownedOwnerTrip(scope, ownerId, req.params.id);
      const { seats, fromCity, toCity } = z
        .object({
          seats: seatList,
          fromCity: text.optional(),
          toCity: text.optional(),
        })
        .strict()
        .parse(req.body);
      ok(
        res,
        await createHold(
          ownerBookingPrincipal(req),
          tripId,
          seats,
          undefined,
          fromCity && toCity ? { fromCity, toCity } : undefined,
        ),
        undefined,
        201,
      );
    }),
  );

  router.delete(
    "/counter/trips/:id/holds/:holdId",
    asyncRoute(async (req, res) => {
      const { scope, ownerId } = await requireOwnerContext(req);
      const { tripId } = await ownedOwnerTrip(scope, ownerId, req.params.id);
      await releaseHold(
        ownerBookingPrincipal(req),
        tripId,
        z.string().uuid().parse(String(req.params.holdId)),
      );
      ok(res, { released: true });
    }),
  );

  router.post(
    "/counter/bookings",
    asyncRoute(async (req, res) => {
      const { scope, ownerId } = await requireOwnerContext(req);
      const input = z
        .object({
          tripId: id,
          holdId: z.string().uuid(),
          passengers: z.array(passengerInput).min(1).max(6),
          quoteId: id.optional(),
          fromCity: text.optional(),
          toCity: text.optional(),
          contact: contactInput.optional(),
          gst: gstInput.optional(),
          promoCode: z
            .string()
            .regex(/^[A-Z\d_-]{3,24}$/)
            .optional(),
        })
        .strict()
        .parse(req.body);
      await ownedOwnerTrip(scope, ownerId, input.tripId);
      const key = z.string().min(16).max(100).parse(req.get("idempotency-key"));
      ok(
        res,
        await createBooking(
          ownerBookingPrincipal(req),
          { ...input, operatorDiscountPaise: 0 },
          key,
          "operator",
        ),
        undefined,
        201,
      );
    }),
  );

  router.post(
    "/counter/bookings/:id/confirm-direct",
    asyncRoute(async (req, res) => {
      const { scope, ownerId } = await requireOwnerContext(req);
      const bookingId = id.parse(String(req.params.id));
      const booking = (await M.Booking.findOne({
        ...scope,
        _id: bookingId,
        createdByUserId: req.auth.userId,
      })
        .select("tripId")
        .lean()) as any;
      if (!booking) fail(404, "NOT_FOUND", "Booking not found");
      await ownedOwnerTrip(scope, ownerId, String(booking.tripId));
      ok(res, await confirmDirectBooking(ownerBookingPrincipal(req), bookingId));
    }),
  );

  const cancelOwnerBooking = asyncRoute(async (req, res) => {
    const { ownerId } = await requireOwnerContext(req);
    const bookingId = id.parse(String(req.params.id));
    const { reason } = z
      .object({ reason: text.default("Cancelled by vehicle owner") })
      .strict()
      .parse(req.body ?? {});
    ok(
      res,
      await cancelBookingDirect(ownerBookingPrincipal(req), bookingId, reason, {
        fleetOwnerId: String(ownerId),
        scopeFilter: {
          createdByUserId: req.auth.userId,
          bookedByVehicleOwner: true,
        },
      }),
    );
  });
  router.post("/bookings/:id/cancel", cancelOwnerBooking);
  router.post("/counter/bookings/:id/cancel", cancelOwnerBooking);

  return router;
}
