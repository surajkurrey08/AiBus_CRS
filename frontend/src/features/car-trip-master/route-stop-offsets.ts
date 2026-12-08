export function routeStopOffsets(
  route: any,
  locations: any[],
  cityNames: Map<string, string>,
) {
  const norm = (s: string) => s.trim().toLowerCase();
  const offsets = new Map<string, number>([
    [norm(route.source), 0],
    [norm(route.destination), Number(route.durationMinutes)],
  ]);
  for (const stop of route.viaStops || [])
    offsets.set(norm(stop.city), Number(stop.durationMinutes));
  const result: { boarding: number[]; dropping: number[] } = {
    boarding: [],
    dropping: [],
  };
  for (const side of ["boarding", "dropping"] as const)
    result[side] = (route[side] || []).map((point: any) => {
      const loc = locations.find(
        (l) => String(l._id || l.id) === String(point.locationId),
      );
      const city = loc
        ? cityNames.get(String(loc.cityId)) || loc.cityName
        : undefined;
      return city
        ? (offsets.get(norm(city)) ??
            (side === "boarding" ? 0 : Number(route.durationMinutes)))
        : side === "boarding"
          ? 0
          : Number(route.durationMinutes);
    });
  return result;
}
