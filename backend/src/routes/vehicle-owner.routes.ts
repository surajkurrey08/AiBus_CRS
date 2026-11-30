import { Router, type Request } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import type { Config } from "../config/env.js";
import { asyncRoute, fail, ok, type Principal } from "../utils/core.js";
import { tenant } from "../middleware/authorization.js";
import { hashPassword } from "../modules/auth/index.js";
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
import { strongPassword } from "../validators/account-input.schemas.js";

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
        "registrationNumber make model vehicleCategory bookablePassengerCapacity status",
      )
      .lean(),
    M.Bus.find({ ...scope, ownerId })
      .select("registration name type capacity status")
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
    })),
    ...buses.map((bus) => ({
      id: String(bus._id),
      registration: bus.registration,
      name: bus.name,
      category: bus.type,
      capacity: bus.capacity,
      status: bus.status,
    })),
  ];
}

export function vehicleOwnerManagementRouter() {
  const router = Router();
  router.get(
    "/vehicle-owners",
    asyncRoute(async (req, res) => {
      requireOperatorAdmin(req);
      const scope = tenant(req);
      const [owners, accounts] = await Promise.all([
        M.FleetOwner.find({ ...scope, status: "Active" })
          .select("name email")
          .sort({ name: 1 })
          .lean(),
        M.User.find({ ...scope, role: "vehicle_owner" })
          .select("fleetOwnerId email")
          .lean(),
      ]);
      const logins = new Map(
        accounts.map((account) => [
          String(account.fleetOwnerId),
          account.email,
        ]),
      );
      ok(
        res,
        owners.map((owner) => ({
          id: String(owner._id),
          name: owner.name,
          email: owner.email,
          loginEmail: logins.get(String(owner._id)),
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

  router.post(
    "/vehicle-owners",
    asyncRoute(async (req, res) => {
      requireOperatorAdmin(req);
      const input = z
        .object({
          ownerId: id.optional(),
          name: z.string().trim().min(2).max(120).optional(),
          email: z
            .string()
            .trim()
            .email()
            .max(254)
            .transform((value) => value.toLowerCase()),
          password: strongPassword,
        })
        .strict()
        .refine(
          (value) => Boolean(value.ownerId) !== Boolean(value.name),
          "Choose an existing owner or enter a new owner name",
        )
        .parse(req.body);
      const scope = tenant(req);
      const passwordHash = await hashPassword(input.password);
      const result = await mongoose.connection.transaction(async (session) => {
        const owner = input.ownerId
          ? await M.FleetOwner.findOne({
              ...scope,
              _id: input.ownerId,
              status: "Active",
            }).session(session)
          : (
              await M.FleetOwner.create(
                [{ ...scope, name: input.name, email: input.email }],
                { session },
              )
            )[0];
        if (!owner)
          return fail(
            404,
            "OWNER_NOT_FOUND",
            "Choose an active owner from your fleet",
          );
        if (input.ownerId)
          await M.FleetOwner.updateOne(
            { ...scope, _id: owner._id },
            { $inc: { loginRevision: 1 } },
            { session },
          );
        if (
          await M.User.exists({
            ...scope,
            fleetOwnerId: owner._id,
            role: "vehicle_owner",
          }).session(session)
        )
          return fail(
            409,
            "OWNER_ACCOUNT_EXISTS",
            "This owner already has a login",
          );
        await M.User.create(
          [
            {
              ...scope,
              fleetOwnerId: owner._id,
              name: owner.name,
              email: input.email,
              passwordHash,
              role: "vehicle_owner",
            },
          ],
          { session },
        );
        await M.Audit.create(
          [
            {
              ...scope,
              actorId: req.auth.userId,
              action: "fleet.owner.account.create",
              resourceId: String(owner._id),
              requestId: req.requestId,
            },
          ],
          { session },
        );
        return {
          id: String(owner._id),
          name: owner.name,
          loginEmail: input.email,
        };
      });
      ok(res, result, undefined, 201);
    }),
  );

  router.patch(
    "/cars/:id/owner",
    asyncRoute(async (req, res) => {
      requireOperatorAdmin(req);
      const carId = id.parse(req.params.id);
      const { ownerId, expectedOwnerId } = z
        .object({ ownerId: id.nullable(), expectedOwnerId: id.nullable() })
        .strict()
        .parse(req.body);
      const scope = tenant(req);
      await mongoose.connection.transaction(async (session) => {
        if (
          ownerId &&
          !(await M.FleetOwner.exists({
            ...scope,
            _id: ownerId,
            status: "Active",
          }).session(session))
        )
          return fail(
            404,
            "OWNER_NOT_FOUND",
            "Choose an active owner from your fleet",
          );
        const updated = await M.Car.updateOne(
          {
            ...scope,
            _id: carId,
            providerId: null,
            ownerId: expectedOwnerId,
          },
          { $set: { ownerId }, $inc: { schedulingRevision: 1 } },
          { session },
        );
        if (!updated.matchedCount)
          return fail(
            409,
            "VEHICLE_CHANGED",
            "Vehicle is unavailable or its owner changed. Refresh and try again",
          );
        await M.Audit.create(
          [
            {
              ...scope,
              actorId: req.auth.userId,
              action: "fleet.vehicle.owner.assign",
              resourceId: carId,
              requestId: req.requestId,
              metadata: { previousOwnerId: expectedOwnerId, ownerId },
            },
          ],
          { session },
        );
      });
      ok(res, { ownerId });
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
