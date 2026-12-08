import { routeStopOffsets } from "./route-stop-offsets";
export const istLocal = (timestamp: number) =>
  new Date(timestamp + 330 * 60000).toISOString().slice(0, 16);
export function RouteScheduleStops({
  route,
  locations,
  cities,
  departure,
  arrival,
  overrides,
  onChange,
}: {
  route: any;
  locations: any[];
  cities: any[];
  departure: string;
  arrival: string;
  overrides: any;
  onChange: (v: any) => void;
}) {
  const start = Date.parse(departure + ":00+05:30");
  if (!route || !Number.isFinite(start)) return null;
  const defaults = routeStopOffsets(
    {
      ...route,
      durationMinutes: Math.round(
        (Date.parse(arrival + ":00+05:30") - start) / 60000,
      ),
    },
    locations,
    new Map(cities.map((c) => [String(c._id || c.id), c.name])),
  );
  const times = overrides || defaults;
  return (
    <section className="route-editor-card">
      <strong>
        Route schedule:{" "}
        {[
          route.source,
          ...(route.viaStops || []).map((v: any) => v.city),
          route.destination,
        ].join(" / ")}
      </strong>
      <p>
        {route.distanceKm || "-"} km / {route.durationMinutes} mins. Times use
        saved city offsets; check each point and adjust as needed.
      </p>
      {(["boarding", "dropping"] as const).map((side) => (
        <div key={side}>
          <h4>{side === "boarding" ? "Boarding times" : "Dropping times"}</h4>
          {(route[side] || []).map((point: any, index: number) => (
            <label
              key={index}
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 12,
                marginBottom: 8,
              }}
            >
              {point.name}
              <input
                type="datetime-local"
                required
                aria-label={side + " time for " + point.name}
                value={
                  Number.isFinite(times[side][index])
                    ? istLocal(start + times[side][index] * 60000)
                    : ""
                }
                onChange={(e) => {
                  const updated = {
                    boarding: [...times.boarding],
                    dropping: [...times.dropping],
                  };
                  updated[side][index] = Math.round(
                    (Date.parse(e.target.value + ":00+05:30") - start) / 60000,
                  );
                  onChange(updated);
                }}
              />
            </label>
          ))}
        </div>
      ))}
    </section>
  );
}
