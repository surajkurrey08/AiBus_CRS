import * as M from "../models/index.js";
import { fail } from "../utils/core.js";
import { routeStopOffsets } from "./route-stop-offsets.js";
export async function tripStopSchedule(
  route: any,
  operatorId: any,
  departure: Date,
  arrival: Date,
  overrides: any,
  session: any,
) {
  const ids = [...(route.boarding || []), ...(route.dropping || [])]
    .map((p: any) => p.locationId)
    .filter(Boolean);
  const locations: any[] = await M.AreaLocation.find({
    operatorId,
    _id: { $in: ids },
  })
    .session(session)
    .lean();
  const cities: any[] = await M.City.find({
    operatorId,
    _id: { $in: locations.map((l) => l.cityId) },
  })
    .session(session)
    .lean();
  const defaults = routeStopOffsets(
    { ...route, durationMinutes: Math.round((+arrival - +departure) / 60000) },
    locations,
    new Map(cities.map((c) => [String(c._id), c.name])),
  );
  const result: any = {};
  for (const side of ["boarding", "dropping"] as const) {
    const points = route[side] || [];
    const times = overrides?.[side] || defaults[side];
    if (times.length !== points.length)
      fail(
        409,
        "ROUTE_POINTS_CHANGED",
        "Route points changed. Reload the route before scheduling.",
      );
    let previous = -1;
    result[side] = points.map((point: any, i: number) => {
      const offset = Number(times[i]);
      if (
        !Number.isInteger(offset) ||
        offset < 0 ||
        offset < previous ||
        +departure + offset * 60000 > +arrival
      )
        fail(
          400,
          "INVALID_STOP_TIME",
          "Stop times must follow route order and fall between trip departure and arrival",
        );
      previous = offset;
      return {
        name: point.name,
        ...(point.locationId ? { locationId: point.locationId } : {}),
        ...(point.address ? { address: point.address } : {}),
        scheduledAt: new Date(+departure + offset * 60000),
        time: new Date(+departure + (offset + 330) * 60000)
          .toISOString()
          .slice(11, 16),
      };
    });
  }
  return result;
}
