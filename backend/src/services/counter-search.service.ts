import type { Config } from "../config/env.js";
import { razorpayEnabled } from "../integrations/razorpay.js";
import * as M from "../models/index.js";
import { literalRegex } from "../utils/core.js";
import { resolveAreaRoutes } from "./area-master.service.js";

export async function buildCounterCitiesCatalog(
  operatorId: string,
  routeIds?: unknown[],
) {
  const routeFilter: Record<string, unknown> = {
    operatorId,
    status: { $ne: "Inactive" },
    ...(routeIds ? { _id: { $in: routeIds } } : {}),
  };
  const [savedCities, rawRoutes] = await Promise.all([
    routeIds
      ? Promise.resolve([])
      : M.City.find({ operatorId, status: { $ne: "Inactive" } })
          .select({ name: 1 })
          .lean(),
    M.Route.find(routeFilter).lean(),
  ]);
  const routes = await resolveAreaRoutes(operatorId, rawRoutes);
  const cityByKey = new Map<string, string>();
  const registerCity = (raw: unknown) => {
    const name = String(raw || "").trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (!cityByKey.has(key)) cityByKey.set(key, name);
  };
  for (const c of savedCities as any[]) registerCity(c.name);
  const destSets = new Map<string, Set<string>>();
  for (const r of routes as any[]) {
    const ordered = [
      r.source,
      ...(Array.isArray(r.viaStops) ? r.viaStops.map((v: any) => v.city) : []),
      r.destination,
    ]
      .map((value) => String(value || "").trim())
      .filter(Boolean);
    for (const stop of ordered) registerCity(stop);
    for (let i = 0; i < ordered.length - 1; i++) {
      const fromKey = ordered[i].toLowerCase();
      if (!destSets.has(fromKey)) destSets.set(fromKey, new Set());
      const targets = destSets.get(fromKey)!;
      for (let j = i + 1; j < ordered.length; j++) {
        const toCanonical =
          cityByKey.get(ordered[j].toLowerCase()) || ordered[j];
        if (toCanonical.toLowerCase() !== fromKey) targets.add(toCanonical);
      }
    }
  }
  const cities = [...cityByKey.values()].sort((a, b) => a.localeCompare(b));
  const destinationsByOrigin: Record<string, string[]> = {};
  for (const [originKey, dests] of destSets.entries()) {
    destinationsByOrigin[originKey] = [...dests];
  }
  return { cities, destinationsByOrigin };
}

export async function searchCounterTrips(
  config: Config,
  operatorId: string,
  q: {
    from: string;
    to: string;
    journeyDate: string;
    page: number;
    limit: number;
  },
  extraTripFilter: Record<string, unknown> = {},
) {
  const routeAnd: any[] = [];
  if (q.from) {
    const re = literalRegex(q.from);
    routeAnd.push({ $or: [{ source: re }, { "viaStops.city": re }] });
  }
  if (q.to) {
    const re = literalRegex(q.to);
    routeAnd.push({ $or: [{ destination: re }, { "viaStops.city": re }] });
  }
  const routeFilter: any = {
    operatorId,
    ...(routeAnd.length ? { $and: routeAnd } : {}),
  };
  const allResolvedRoutes = await resolveAreaRoutes(
    operatorId,
    await M.Route.find(routeFilter).lean(),
  );
  const fromRe = q.from ? literalRegex(q.from) : null;
  const toRe = q.to ? literalRegex(q.to) : null;
  const matchedSegmentsByRoute = new Map<
    string,
    { fromCity: string; toCity: string }
  >();
  const routes = allResolvedRoutes.filter((r: any) => {
    const ordered = [
      r.source,
      ...(Array.isArray(r.viaStops) ? r.viaStops.map((v: any) => v.city) : []),
      r.destination,
    ].filter(Boolean) as string[];
    if (!fromRe && !toRe) return true;
    if (fromRe && toRe) {
      for (let i = 0; i < ordered.length - 1; i++) {
        if (!fromRe.test(ordered[i])) continue;
        for (let j = i + 1; j < ordered.length; j++) {
          if (toRe.test(ordered[j])) {
            matchedSegmentsByRoute.set(String(r._id), {
              fromCity: ordered[i],
              toCity: ordered[j],
            });
            return true;
          }
        }
      }
      return false;
    }
    if (fromRe) {
      return ordered.slice(0, -1).some((c) => fromRe.test(c));
    }
    return ordered.slice(1).some((c) => toRe!.test(c));
  });
  const filter = {
    operatorId,
    ...extraTripFilter,
    routeId: { $in: routes.map((r) => r._id) },
    journeyDate: q.journeyDate,
    status: "Scheduled",
  };
  const [trips, total] = await Promise.all([
    M.Trip.find(filter)
      .sort({ departureAt: 1, _id: 1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .lean(),
    M.Trip.countDocuments(filter),
  ]);
  const vehicleIds = trips.map((t) => t.carId || t.busId).filter(Boolean);
  const [buses, cars] = await Promise.all([
    M.Bus.find({ operatorId, _id: { $in: vehicleIds } }).lean(),
    M.Car.find({ operatorId, _id: { $in: vehicleIds } }).lean(),
  ]);
  const now = new Date();
  const data = trips.map((t) => {
    const route = routes.find((r) => String(r._id) === String(t.routeId));
    const car = cars.find(
      (c) => String(c._id) === String(t.carId || t.busId),
    );
    const bus = buses.find((b) => String(b._id) === String(t.busId));
    const vehicleName = car
      ? `${car.make} ${car.model || car.modelName || ""}`.trim()
      : bus?.name || t.carRegistration || "Car";
    const vehicleReg =
      car?.registrationNumber ||
      car?.registration ||
      t.carRegistration ||
      bus?.registration ||
      "";
    const vehicleType =
      car?.vehicleCategory ||
      car?.category ||
      t.vehicleCategory ||
      bus?.type ||
      "4-Passenger Sedan";

    const seats = t.seats as any[],
      internal = t.inventoryOwner === "internal";
    const routeSegment = matchedSegmentsByRoute.get(String(t.routeId));
    const segFare =
      routeSegment && Array.isArray(t.segmentFares)
        ? (t.segmentFares as any[]).find(
            (seg) =>
              String(seg.fromCity || "").trim().toLowerCase() ===
                routeSegment.fromCity.trim().toLowerCase() &&
              String(seg.toCity || "").trim().toLowerCase() ===
                routeSegment.toCity.trim().toLowerCase(),
          )
        : undefined;
    const isSubSegment =
      routeSegment &&
      (routeSegment.fromCity.trim().toLowerCase() !==
        String(route?.source || "").trim().toLowerCase() ||
        routeSegment.toCity.trim().toLowerCase() !==
          String(route?.destination || "").trim().toLowerCase());
    return {
      id: String(t._id),
      routeId: String(t.routeId),
      busId: String(t.busId || t.carId),
      route: `${route?.source} → ${route?.destination}`,
      source: route?.source,
      destination: route?.destination,
      boarding: t.boarding ?? route?.boarding ?? [],
      dropping: t.dropping ?? route?.dropping ?? [],
      viaLabel: route?.viaLabel || "",
      viaStops: route?.viaStops || [],
      distanceKm: route?.distanceKm ?? null,
      durationMinutes: route?.durationMinutes ?? null,
      segmentFares: t.segmentFares || [],
      ...(routeSegment
        ? {
            matchedSegment: {
              fromCity: routeSegment.fromCity,
              toCity: routeSegment.toCity,
              ...(segFare ? { farePaise: segFare.farePaise } : {}),
            },
          }
        : {}),
      busName: vehicleName,
      registration: vehicleReg,
      busType: vehicleType,
      amenities: t.amenities ?? bus?.amenities ?? [],
      tripType: t.tripType,
      journeyDate: t.journeyDate,
      departureAt: t.departureAt,
      arrivalAt: t.arrivalAt,
      bookingOpen:
        t.bookingOpen !== false && new Date(t.departureAt as Date) > now,
      version: t.__v || 0,
      inventoryOwner: t.inventoryOwner,
      totalSeats: internal
        ? seats.filter((s) => !s.isDriver && s.number !== "D").length
        : null,
      availableSeats: internal
        ? seats.filter(
            (s) =>
              !s.isDriver &&
              s.number !== "D" &&
              (s.state === "available" ||
                (s.state === "held" && new Date(s.holdUntil) <= now)),
          ).length
        : null,
      bookedSeats: internal
        ? seats.filter((s) => s.state === "booked").length
        : null,
      blockedSeats: internal
        ? seats.filter(
            (s) => s.state === "blocked" && !s.isDriver && s.number !== "D",
          ).length
        : null,
      quotaSeats: internal
        ? seats.filter((s) => s.state === "quota").length
        : null,
      baseFarePaise:
        internal && seats.length
          ? isSubSegment && segFare
            ? segFare.farePaise
            : Math.min(
                ...seats
                  .filter((s) => !s.isDriver && s.number !== "D")
                  .map((s) => s.farePaise),
              )
          : null,
      capabilities: {
        inventory: internal,
        quote: internal,
        confirmation: internal && razorpayEnabled(config),
        payment: internal && razorpayEnabled(config),
        externalAdapter: false,
      },
    };
  });

  return {
    data,
    meta: {
      page: q.page,
      limit: q.limit,
      total,
      pages: Math.max(1, Math.ceil(total / q.limit)),
    },
  };
}
