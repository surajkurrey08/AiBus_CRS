import * as M from "../models/index.js";
import { fail } from "../utils/core.js";

export type LiveInventoryQuery = {
  source: string;
  destination: string;
  journeyDate: string;
  page: number;
  limit: number;
};

type VehicleKind = "all" | "bus" | "car";
type Seat = {
  number: string;
  row?: number;
  column?: number;
  deck?: string;
  category?: string;
  isDriver?: boolean;
  isBookable?: boolean;
  farePaise?: number;
  state: string;
  holdUntil?: Date;
};

function seatView(seats: Seat[], now: Date) {
  return seats.map((seat) => {
    const isDriver = seat.isDriver === true || seat.number === "D";
    const isBookable = !isDriver && seat.isBookable !== false;
    const expired =
      seat.state === "held" && seat.holdUntil && seat.holdUntil <= now;
    const state = !isBookable
      ? "non_bookable"
      : expired
        ? "available"
        : seat.state;
    return {
      seatId: seat.number,
      row: seat.row,
      column: seat.column,
      deck: seat.deck,
      category: seat.category,
      isDriver,
      isBookable,
      farePaise: seat.farePaise,
      state,
    };
  });
}

/** Read current, sellable CRS inventory for only the operators assigned to this partner. */
export async function searchLivePartnerInventory(
  configuredOperatorIds: string[],
  query: LiveInventoryQuery,
  kind: VehicleKind = "all",
) {
  const operators = await M.Operator.find({
    _id: { $in: configuredOperatorIds },
    status: "approved",
    salesBlocked: { $ne: true },
  })
    .select("_id company")
    .lean();
  const operatorIds = operators.map((operator) => String(operator._id));
  if (!operatorIds.length)
    fail(
      409,
      "NO_ACTIVE_ALLOWED_OPERATORS",
      "Production access is enabled, but none of this partner's allowed operators are currently approved and open for sales. Review the operator allowlist in Admin.",
    );

  const routes = await M.Route.find({
    operatorId: { $in: operatorIds },
    source: query.source,
    destination: query.destination,
    status: "Active",
  })
    .select("_id operatorId source destination boarding dropping")
    .lean();
  if (!routes.length)
    return {
      data: [],
      total: 0,
      emptyReason: "NO_ACTIVE_ROUTE_MATCH" as const,
    };

  const vehicleFilter =
    kind === "bus"
      ? {
          busId: { $type: "objectId" },
          $or: [{ carId: null }, { carId: { $exists: false } }],
        }
      : kind === "car"
        ? { carId: { $type: "objectId" } }
        : {
            $or: [
              { busId: { $type: "objectId" } },
              { carId: { $type: "objectId" } },
            ],
          };
  const candidates = await M.Trip.find({
    operatorId: { $in: operatorIds },
    routeId: { $in: routes.map((route) => route._id) },
    journeyDate: query.journeyDate,
    status: "Scheduled",
    inventoryOwner: "internal",
    bookingOpen: { $ne: false },
    departureAt: { $gt: new Date() },
    ...vehicleFilter,
  })
    .select(
      "_id operatorId routeId busId carId tripNumber journeyDate departureAt arrivalAt estimatedArrivalAt vehicleCategory bookableCapacity totalPhysicalSeats seats amenities",
    )
    .sort({ departureAt: 1, _id: 1 })
    .limit(501)
    .lean();
  if (candidates.length > 500)
    fail(
      413,
      "LIVE_SEARCH_SCOPE_TOO_LARGE",
      "More than 500 sellable trips match this route and date. Narrow the search or ask the platform administrator to review the partner's operator access.",
    );

  const operatorById = new Map(
    operators.map((operator) => [String(operator._id), operator]),
  );
  const routeById = new Map(routes.map((route) => [String(route._id), route]));
  const [cars, buses] = await Promise.all([
    M.Car.find({
      _id: { $in: candidates.map((trip: any) => trip.carId).filter(Boolean) },
      operatorId: { $in: operatorIds },
      status: "Active",
    })
      .select("make model modelName vehicleCategory")
      .lean(),
    M.Bus.find({
      _id: { $in: candidates.map((trip: any) => trip.busId).filter(Boolean) },
      operatorId: { $in: operatorIds },
      status: "Active",
    })
      .select("name type capacity amenities")
      .lean(),
  ]);
  const carById = new Map(cars.map((car: any) => [String(car._id), car]));
  const busById = new Map(buses.map((bus: any) => [String(bus._id), bus]));
  const now = new Date();
  const data = [];
  for (const trip of candidates as any[]) {
    const operator = operatorById.get(String(trip.operatorId));
    const route = routeById.get(String(trip.routeId));
    if (!operator || !route) continue;

    let vehicle: any;
    let vehicleType: "bus" | "car";
    if (trip.carId) {
      const car: any = carById.get(String(trip.carId));
      if (!car || ["Bus", "Mini Bus"].includes(String(car.vehicleCategory)))
        continue;
      vehicleType = "car";
      vehicle = {
        category: car.vehicleCategory ?? trip.vehicleCategory,
        make: car.make,
        model: car.modelName ?? car.model,
        capacity: trip.bookableCapacity,
      };
    } else {
      const bus: any = busById.get(String(trip.busId));
      if (!bus) continue;
      vehicleType = "bus";
      vehicle = {
        name: bus.name,
        category: bus.type,
        capacity: bus.capacity,
        amenities: trip.amenities ?? bus.amenities ?? [],
      };
    }

    const seats = seatView((trip.seats ?? []) as Seat[], now);
    data.push({
      id: String(trip._id),
      tripNumber: trip.tripNumber,
      operator: { name: operator.company },
      vehicleType,
      vehicle,
      ...(vehicleType === "car"
        ? { car: { make: vehicle.make, modelName: vehicle.model } }
        : {
            bus: {
              name: vehicle.name,
              type: vehicle.category,
              amenities: vehicle.amenities ?? [],
            },
          }),
      vehicleCategory: vehicle.category,
      journeyDate: trip.journeyDate,
      departureAt: trip.departureAt,
      arrivalAt: trip.estimatedArrivalAt ?? trip.arrivalAt ?? null,
      route: {
        source: route.source,
        destination: route.destination,
        boarding: route.boarding ?? [],
        dropping: route.dropping ?? [],
      },
      bookableCapacity: trip.bookableCapacity,
      totalPhysicalSeats: trip.totalPhysicalSeats,
      availableSeatsCount: seats.filter((seat) => seat.state === "available")
        .length,
      seats,
      currency: "INR",
      environment: "production",
    });
  }

  const offset = (query.page - 1) * query.limit;
  return {
    data: data.slice(offset, offset + query.limit),
    total: data.length,
    ...(data.length
      ? {}
      : { emptyReason: "NO_PUBLISHED_TRIPS_MATCH" as const }),
  };
}
