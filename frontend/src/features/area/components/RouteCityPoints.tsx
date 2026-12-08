import { useEffect, useState } from "react";
import { api } from "../../../api/client";
export type RoutePoint = {
  name: string;
  address?: string;
  time?: string;
  locationId?: string;
};
const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
export function RouteCityPoints({
  names,
  cities,
  locations,
  boarding,
  dropping,
  onChange,
}: {
  names: string[];
  cities: Record<string, any>[];
  locations: Record<string, any>[];
  boarding: RoutePoint[];
  dropping: RoutePoint[];
  onChange: (side: "boarding" | "dropping", points: RoutePoint[]) => void;
}) {
  const [points, setPoints] = useState(locations);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => setPoints(locations), [locations]);
  async function refresh() {
    setLoading(true);
    setError("");
    try {
      let page = 1;
      const all: Record<string, any>[] = [];
      while (true) {
        const res = await api(
          "/operator/area-master/locations?limit=100&page=" + page,
        );
        if (!Array.isArray(res.data)) throw Error("Unable to load locations");
        all.push(...res.data);
        if (page >= (res.meta?.pages || 1)) break;
        page++;
      }
      setPoints(all);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  const path = names
    .map((n) => n.trim())
    .filter(Boolean)
    .filter(
      (n, i, a) => a.findIndex((x) => normalize(x) === normalize(n)) === i,
    );
  return (
    <section className="route-editor-card">
      <div className="route-editor-card-head">
        <strong>Saved pickup & drop points by city</strong>
        <button
          type="button"
          className="btn"
          disabled={loading}
          onClick={() => void refresh()}
        >
          {loading ? "Loading..." : "Refresh saved points"}
        </button>
      </div>
      <p>
        Select the points used on this route. Times are set during trip
        scheduling.
      </p>
      {error && <p role="alert">{error}</p>}
      {path.map((city, index) => {
        const ids = cities
          .filter((c) => normalize(c.name) === normalize(city))
          .map((c) => String(c._id || c.id));
        const available = points.filter(
          (p) =>
            p.status === "Active" &&
            (ids.includes(String(p.cityId?._id || p.cityId)) ||
              normalize(p.cityName || "") === normalize(city)),
        );
        return (
          <section
            key={normalize(city)}
            style={{ padding: 12, borderTop: "1px solid #dce1e8" }}
          >
            <strong>{city}</strong>
            {!available.length && (
              <p>
                No saved active points for this city. Add points in Pickup &
                drop points, then refresh.
              </p>
            )}
            {available.map((p) => (
              <div
                key={p._id}
                style={{
                  display: "flex",
                  gap: 16,
                  flexWrap: "wrap",
                  padding: "8px 0",
                }}
              >
                <span>
                  {p.name}
                  {p.address ? " - " + p.address : ""}
                </span>
                {(["boarding", "dropping"] as const)
                  .filter((side) =>
                    side === "boarding"
                      ? index < path.length - 1 &&
                        ["Pickup", "Both"].includes(p.usage)
                      : index > 0 && ["Drop", "Both"].includes(p.usage),
                  )
                  .map((side) => {
                    const selected = side === "boarding" ? boarding : dropping;
                    const id = String(p._id || p.id);
                    return (
                      <label key={side}>
                        <input
                          type="checkbox"
                          aria-label={city + " - " + p.name + " - " + side}
                          checked={selected.some((s) => s.locationId === id)}
                          onChange={(e) =>
                            onChange(
                              side,
                              e.target.checked
                                ? [
                                    ...selected,
                                    {
                                      locationId: id,
                                      name: p.name,
                                      ...(p.address
                                        ? { address: p.address }
                                        : {}),
                                    },
                                  ]
                                : selected.filter((s) => s.locationId !== id),
                            )
                          }
                        />
                        {side === "boarding" ? "Boarding" : "Dropping"}
                      </label>
                    );
                  })}
              </div>
            ))}
          </section>
        );
      })}
    </section>
  );
}
