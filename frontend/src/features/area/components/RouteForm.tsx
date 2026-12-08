import { RouteCityPoints, type RoutePoint } from "./RouteCityPoints";
import { useState, useId } from "react";
import { ArrowRight, MapPin, Plus, Trash2 } from "lucide-react";
import {
  calculateSegments,
  segmentInputs,
  type ViaSegment,
} from "./route-segments";
import { api } from "../../../api/client";
import { PageView as Overlay } from "../../../components/ui/PageView";
import "../../car-master/car-master.css";
import "../route-editor.css";

export function RouteForm({
  record,
  cities,
  locations = [],
  onClose,
  onSaved,
}: {
  record?: Record<string, any>;
  cities: Record<string, any>[];
  locations?: Record<string, any>[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const sourceDatalistId = useId();
  const destDatalistId = useId();

  const [source, setSource] = useState(record?.source || "");
  const [destination, setDestination] = useState(record?.destination || "");
  const [durationMinutes, setDurationMinutes] = useState<number>(
    record?.durationMinutes || 300,
  );
  const [distanceKm, setDistanceKm] = useState<string>(
    record?.distanceKm !== undefined ? String(record.distanceKm) : "",
  );
  const [viaLabel, setViaLabel] = useState<string>(record?.viaLabel || "");
  const [viaQuickText, setViaQuickText] = useState<string>("");
  const [viaStops, setViaStops] = useState<ViaSegment[]>(() =>
    segmentInputs(record?.viaStops || []),
  );
  const segments = calculateSegments(viaStops, distanceKm, durationMinutes);
  const exceedsTotal = segments.exceedsTotals;
  const [status, setStatus] = useState<string>(record?.status || "Active");

  // Boarding & Dropping stops
  const [boarding, setBoarding] = useState<RoutePoint[]>(() => {
    if (record?.boarding?.length) return record.boarding;
    return [
      {
        name: record?.source ? `${record.source} Main Stand` : "Origin Point",
      },
    ];
  });

  const [dropping, setDropping] = useState<RoutePoint[]>(() => {
    if (record?.dropping?.length) return record.dropping;
    return [
      {
        name: record?.destination
          ? `${record.destination} Bus Stand`
          : "Destination Point",
      },
    ];
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function handleSourceChange(newSource: string) {
    setSource(newSource);
    if (
      boarding.length === 1 &&
      (!boarding[0].name ||
        boarding[0].name === "Origin Point" ||
        cities.some((c) => boarding[0].name.startsWith(c.name)))
    ) {
      setBoarding([{ name: `${newSource.trim()} Main Stand` }]);
    }
  }

  function handleDestinationChange(newDest: string) {
    setDestination(newDest);
    if (
      dropping.length === 1 &&
      (!dropping[0].name ||
        dropping[0].name === "Destination Point" ||
        cities.some((c) => dropping[0].name.startsWith(c.name)))
    ) {
      setDropping([{ name: `${newDest.trim()} Bus Stand` }]);
    }
  }

  // Matching locations suggestions
  const activeCities = cities.filter((c) => c.status === "Active");
  const sourceCity = activeCities.find(
    (c) => c.name.toLowerCase() === source.trim().toLowerCase(),
  );
  const destCity = activeCities.find(
    (c) => c.name.toLowerCase() === destination.trim().toLowerCase(),
  );

  const sourceLocationSuggestions = locations.filter(
    (loc) =>
      loc.status === "Active" &&
      ["Pickup", "Both"].includes(loc.usage) &&
      (sourceCity
        ? loc.cityId === sourceCity._id
        : loc.cityName?.toLowerCase() === source.trim().toLowerCase()) &&
      !boarding.some((b) => b.name.toLowerCase() === loc.name.toLowerCase()),
  );

  const destLocationSuggestions = locations.filter(
    (loc) =>
      loc.status === "Active" &&
      ["Drop", "Both"].includes(loc.usage) &&
      (destCity
        ? loc.cityId === destCity._id
        : loc.cityName?.toLowerCase() === destination.trim().toLowerCase()) &&
      !dropping.some((d) => d.name.toLowerCase() === loc.name.toLowerCase()),
  );

  const hours = Math.floor(durationMinutes / 60);
  const mins = durationMinutes % 60;

  return (
    <Overlay
      title={`${record ? "Edit route" : "Create route (City pair)"}`}
      onClose={() => {
        if (!busy) onClose();
      }}
      className="car-editor-dialog route-editor-dialog"
    >
      <form
        className="car-editor-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          if (!source.trim() || !destination.trim()) {
            setError("Origin and Destination cities are required");
            return;
          }
          if (
            source.trim().toLowerCase() === destination.trim().toLowerCase()
          ) {
            setError("Origin and Destination cities must be different");
            return;
          }
          const named = viaStops
            .map((stop) => stop.city.trim().toLowerCase())
            .filter(Boolean);
          if (
            new Set([
              source.trim().toLowerCase(),
              destination.trim().toLowerCase(),
              ...named,
            ]).size !==
            named.length + 2
          ) {
            setError(
              "Via cities must be unique and different from origin and destination.",
            );
            return;
          }
          if (segments.missingValues || segments.invalidOrder) {
            setError(
              "Enter KM and elapsed minutes from origin for every via city, in increasing route order.",
            );
            return;
          }
          if (exceedsTotal) {
            setError(
              "Segment distance or time exceeds the route total. Correct the segments or update the total.",
            );
            return;
          }
          setBusy(true);
          setError("");

          try {
            const cleanBoarding = boarding
              .filter((b) => b.name.trim())
              .map((b) => ({
                name: b.name.trim(),
                ...(b.locationId ? { locationId: b.locationId } : {}),
                ...(b.address ? { address: b.address.trim() } : {}),
              }));

            const cleanDropping = dropping
              .filter((d) => d.name.trim())
              .map((d) => ({
                name: d.name.trim(),
                ...(d.locationId ? { locationId: d.locationId } : {}),
                ...(d.address ? { address: d.address.trim() } : {}),
              }));

            const payload: Record<string, any> = {
              source: source.trim(),
              ...(sourceCity
                ? { sourceCityId: sourceCity._id || sourceCity.id }
                : {}),
              ...(destCity
                ? { destinationCityId: destCity._id || destCity.id }
                : {}),
              destination: destination.trim(),
              durationMinutes: Number(durationMinutes) || 60,
              boarding: cleanBoarding.length
                ? cleanBoarding
                : [{ name: `${source.trim()} Main Stand` }],
              dropping: cleanDropping.length
                ? cleanDropping
                : [{ name: `${destination.trim()} Bus Stand` }],
              status,
            };

            if (
              distanceKm &&
              !isNaN(Number(distanceKm)) &&
              Number(distanceKm) > 0
            ) {
              payload.distanceKm = Number(distanceKm);
            }
            if (viaLabel.trim()) {
              payload.viaLabel = viaLabel.trim();
            }
            const cleanViaStops = segments.rows
              .filter((v) => v.city.trim())
              .map((v) => ({
                city: v.city.trim(),
                distanceKm: Math.round(v.cumulativeKm * 100) / 100,
                durationMinutes: v.cumulativeMinutes,
              }));
            if (cleanViaStops.length) {
              payload.viaStops = cleanViaStops;
            } else if (record?.viaStops?.length) {
              payload.viaStops = [];
            }

            await api(
              record
                ? `/operator/routes/${record._id || record.id}`
                : "/operator/routes",
              {
                method: record ? "PATCH" : "POST",
                body: JSON.stringify(payload),
              },
            );

            onSaved();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {/* Visual Route Preview Banner */}
        <div className="route-editor-banner">
          <div className="route-editor-banner-pair">
            <span>{source.trim() || "From (e.g. Pune)"}</span>
            <ArrowRight size={16} />
            <span>{destination.trim() || "To (e.g. Nashik)"}</span>
            {viaLabel.trim() && (
              <span className="route-editor-via-tag">{viaLabel.trim()}</span>
            )}
          </div>
          <span className="route-editor-banner-meta">
            {hours > 0 ? `${hours}h ` : ""}
            {mins}m
            {distanceKm && Number(distanceKm) > 0 ? ` · ${distanceKm} km` : ""}
          </span>
        </div>

        <div className="car-editor-body route-editor-body">
          <section className="route-basics-section">
            <div className="route-section-heading"><h3>Route details</h3></div>
          <div className="route-editor-grid">
            <label>
              From / Origin city *
              <input
                aria-label="From / Origin city"
                required
                type="text"
                list={sourceDatalistId}
                placeholder="e.g. Pune"
                value={source}
                onChange={(e) => handleSourceChange(e.target.value)}
              />
              <datalist id={sourceDatalistId}>
                {activeCities.map((c) => (
                  <option key={c._id} value={c.name}>
                    {c.name} ({c.state})
                  </option>
                ))}
              </datalist>
            </label>

            <label>
              To / Destination city *
              <input
                aria-label="To / Destination city"
                required
                type="text"
                list={destDatalistId}
                placeholder="e.g. Nashik"
                value={destination}
                onChange={(e) => handleDestinationChange(e.target.value)}
              />
              <datalist id={destDatalistId}>
                {activeCities.map((c) => (
                  <option key={c._id} value={c.name}>
                    {c.name} ({c.state})
                  </option>
                ))}
              </datalist>
            </label>

            <label>
              Total Duration (mins) *
              <input
                aria-label="Duration in minutes"
                required
                type="number"
                min={1}
                max={4320}
                value={durationMinutes}
                onChange={(e) =>
                  setDurationMinutes(Number(e.target.value) || 0)
                }
              />
            </label>

            <label>
              Approx Distance (km)
              <input
                aria-label="Distance in km"
                type="number"
                min={1}
                max={5000}
                placeholder="e.g. 210"
                value={distanceKm}
                onChange={(e) => setDistanceKm(e.target.value)}
              />
            </label>

            <label>
              Route Status
              <select
                aria-label="Route status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </label>

            <label>
              Highway / Via Route Note
              <input
                aria-label="Highway / Via Route Note"
                type="text"
                placeholder="e.g. Via NH-60 (approx 5 hrs)"
                value={viaLabel}
                onChange={(e) => setViaLabel(e.target.value)}
              />
            </label>
          </div>

          </section>

          {/* Via Cities / Intermediate Stops Section */}
          <div className="route-editor-card">
            <div className="route-editor-card-head">
              <strong>
                <MapPin size={15} color="#0f766e" />
                Via Cities / Intermediate Stops (Distance &amp; Time from{" "}
                {source.trim() || "Origin"})
              </strong>
              <button
                type="button"
                className="text-btn"
                onClick={() =>
                  setViaStops([
                    ...viaStops,
                    {
                      city: "",
                      distanceKm: undefined,
                      durationMinutes: undefined,
                    },
                  ])
                }
              >
                <Plus size={13} /> Add via city
              </button>
            </div>
            <p className="route-via-path-preview">
              Enter distance and total elapsed minutes from{" "}
              {source.trim() || "Origin"} to each city. We calculate the
              distance/time between stops and the remaining journey
              automatically.
            </p>
            <div className="route-via-quick-bar">
              <input
                type="text"
                aria-label="Quick add via cities"
                placeholder="Paste cities separated by comma (e.g. Moshi, Chakan, Rajgurunagar, Manchar, Sangamner)"
                value={viaQuickText}
                onChange={(e) => setViaQuickText(e.target.value)}
              />
              <button
                type="button"
                className="btn secondary"
                disabled={!viaQuickText.trim()}
                onClick={() => {
                  const names = viaQuickText
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean);
                  if (!names.length) return;
                  const usedNames = new Set(
                    [
                      source.trim(),
                      destination.trim(),
                      ...viaStops.map((v) => v.city.trim()),
                    ].map((v) => v.toLowerCase()),
                  );
                  const generated = names
                    .filter((city) => {
                      const key = city.toLowerCase();
                      if (usedNames.has(key)) return false;
                      usedNames.add(key);
                      return true;
                    })
                    .map((city) => ({
                      city,
                      distanceKm: undefined,
                      durationMinutes: undefined,
                    }));
                  setViaStops([
                    ...viaStops.filter((v) => v.city.trim()),
                    ...generated,
                  ]);
                  setViaQuickText("");
                }}
              >
                Add stops
              </button>
            </div>
            {
              <div className="route-via-list">
                <div className="route-via-row route-via-cols-head">
                  <span>#</span>
                  <span>City Name</span>
                  <span>KM from {source.trim() || "Origin"}</span>
                  <span>Mins from {source.trim() || "Origin"}</span>
                  <span />
                </div>
                {segments.rows.map((vStop, idx) => (
                  <div key={idx} className="route-via-row">
                    <span className="route-via-index">{idx + 1}</span>
                    <input
                      type="text"
                      list={sourceDatalistId}
                      aria-label={`Via city ${idx + 1}`}
                      placeholder={`From ${source.trim() || "Origin"} to city ${idx + 1}`}
                      value={vStop.city}
                      onChange={(e) => {
                        const updated = [...viaStops];
                        updated[idx].city = e.target.value;
                        setViaStops(updated);
                      }}
                    />
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      placeholder="Km"
                      title="Distance from origin (km)"
                      aria-label={`Via city ${idx + 1} distance from origin in km`}
                      step="0.01"
                      required={Boolean(vStop.city.trim())}
                      value={vStop.distanceKm ?? ""}
                      onChange={(e) => {
                        const updated = [...viaStops];
                        updated[idx].distanceKm = e.target.value;
                        setViaStops(updated);
                      }}
                    />
                    <input
                      type="number"
                      min={0}
                      max={4320}
                      placeholder="Mins"
                      title="Elapsed travel minutes from origin"
                      aria-label={`Via city ${idx + 1} elapsed minutes from origin`}
                      required={Boolean(vStop.city.trim())}
                      value={vStop.durationMinutes ?? ""}
                      onChange={(e) => {
                        const updated = [...viaStops];
                        updated[idx].durationMinutes = e.target.value;
                        setViaStops(updated);
                      }}
                    />
                    <button
                      type="button"
                      className="text-btn"
                      title="Remove via city"
                      onClick={() =>
                        setViaStops(viaStops.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 size={15} color="#ef4444" />
                    </button>
                  </div>
                ))}
                <div
                  className="route-destination-row"
                  role={
                    exceedsTotal || segments.invalidOrder ? "alert" : "status"
                  }
                >
                  <strong>
                    Final destination - totals from {source.trim() || "Origin"}
                  </strong>
                  <div className="route-via-row">
                    <span className="route-via-index">
                      {viaStops.length + 1}
                    </span>
                    <label>
                      Destination (auto)
                      <input
                        aria-label="Final destination city"
                        readOnly
                        value={destination.trim()}
                        placeholder="Select destination above"
                      />
                    </label>
                    <label>
                      KM from {source.trim() || "Origin"}
                      <input
                        aria-label="Final destination distance from origin in km"
                        readOnly
                        value={distanceKm}
                        placeholder="Enter total KM"
                      />
                    </label>
                    <label>
                      Mins from {source.trim() || "Origin"}
                      <input
                        aria-label="Final destination elapsed minutes from origin"
                        readOnly
                        value={durationMinutes || ""}
                        placeholder="Enter total minutes"
                      />
                    </label>
                    <span />
                  </div>
                  {!segments.missingValues && (
                    <p aria-label="Remaining journey">
                      Remaining:{" "}
                      {viaStops.filter((v) => v.city.trim()).slice(-1)[0]
                        ?.city ||
                        source.trim() ||
                        "Origin"}{" "}
                      &rarr; {destination.trim() || "Destination"}:{" "}
                      {segments.remainingKm == null
                        ? "Enter total KM"
                        : segments.remainingKm + " km"}{" "}
                      &middot; {segments.remainingMinutes} mins
                    </p>
                  )}
                  {segments.missingValues && (
                    <small>
                      Complete the via city KM and minutes to calculate the last
                      leg.
                    </small>
                  )}
                  {exceedsTotal && (
                    <p>
                      Distance or time exceeds the route total. Correct the via
                      values or update the total.
                    </p>
                  )}
                </div>
                <div aria-label="Calculated travel legs">
                  {segments.rows
                    .filter((row) => row.city.trim())
                    .map((row, index, named) => (
                      <p key={index} className="route-via-path-preview">
                        {index
                          ? named[index - 1].city
                          : source.trim() || "Origin"}{" "}
                        &rarr; {row.city}:{" "}
                        {row.legKm == null ? "Enter KM" : row.legKm + " km"}{" "}
                        &middot;{" "}
                        {row.legMinutes == null
                          ? "Enter minutes"
                          : row.legMinutes + " mins"}
                      </p>
                    ))}
                  {segments.invalidOrder && (
                    <p role="alert">
                      KM and minutes from origin must increase along the route.
                      Check the city order and entered values.
                    </p>
                  )}
                </div>
                <p className="route-via-path-preview">
                  Path:{" "}
                  {[
                    source.trim() || "Origin",
                    ...viaStops
                      .map((v) => v.city.trim())
                      .filter(
                        (c) =>
                          c &&
                          c.toLowerCase() !== source.trim().toLowerCase() &&
                          c.toLowerCase() !== destination.trim().toLowerCase(),
                      ),
                    destination.trim() || "Destination",
                  ].join(" → ")}
                </p>
              </div>
            }
          </div>

          <RouteCityPoints
            names={[source, ...viaStops.map((v) => v.city), destination]}
            cities={cities}
            locations={locations}
            boarding={boarding}
            dropping={dropping}
            onChange={(side, points) => {
              if (side === "boarding") setBoarding(points);
              else setDropping(points);
            }}
          />
          <div className="route-stops-split">
            {/* Boarding (Pickup) Points Section */}
            <div className="route-editor-card">
              <div className="route-editor-card-head">
                <strong>
                  <MapPin size={15} color="#ea580c" />
                  Boarding Points ({source.trim() || "Origin"})
                </strong>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setBoarding([...boarding, { name: "" }])}
                >
                  <Plus size={13} /> Add stop
                </button>
              </div>

              {sourceLocationSuggestions.length > 0 && (
                <div className="route-quick-chips">
                  <span>Quick add:</span>
                  {sourceLocationSuggestions.slice(0, 4).map((loc) => (
                    <button
                      key={loc._id}
                      type="button"
                      className="btn"
                      onClick={() =>
                        setBoarding([
                          ...boarding,
                          {
                            name: loc.name,
                            locationId: String(loc._id || loc.id),
                            address: loc.address,
                          },
                        ])
                      }
                    >
                      + {loc.name}
                    </button>
                  ))}
                </div>
              )}

              <div className="route-stop-rows">
                {boarding.map((stop, idx) => (
                  <div
                    key={idx}
                    className="route-stop-row route-stop-location-only"
                  >
                    <input
                      type="text"
                      required
                      placeholder={`Stop (e.g. ${source.trim() || "Pune"} Stand)`}
                      value={stop.name}
                      readOnly={Boolean(stop.locationId)}
                      onChange={(e) => {
                        const updated = [...boarding];
                        updated[idx].name = e.target.value;
                        setBoarding(updated);
                      }}
                    />
                    {boarding.length > 1 && (
                      <button
                        type="button"
                        className="text-btn"
                        title="Remove stop"
                        onClick={() =>
                          setBoarding(boarding.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 size={15} color="#ef4444" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Dropping Points Section */}
            <div className="route-editor-card">
              <div className="route-editor-card-head">
                <strong>
                  <MapPin size={15} color="#0284c7" />
                  Dropping Points ({destination.trim() || "Destination"})
                </strong>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setDropping([...dropping, { name: "" }])}
                >
                  <Plus size={13} /> Add stop
                </button>
              </div>

              {destLocationSuggestions.length > 0 && (
                <div className="route-quick-chips">
                  <span>Quick add:</span>
                  {destLocationSuggestions.slice(0, 4).map((loc) => (
                    <button
                      key={loc._id}
                      type="button"
                      className="btn"
                      onClick={() =>
                        setDropping([
                          ...dropping,
                          {
                            name: loc.name,
                            locationId: String(loc._id || loc.id),
                            address: loc.address,
                          },
                        ])
                      }
                    >
                      + {loc.name}
                    </button>
                  ))}
                </div>
              )}

              <div className="route-stop-rows">
                {dropping.map((stop, idx) => (
                  <div
                    key={idx}
                    className="route-stop-row route-stop-location-only"
                  >
                    <input
                      type="text"
                      required
                      placeholder={`Stop (e.g. ${destination.trim() || "Nashik"} CBS)`}
                      value={stop.name}
                      readOnly={Boolean(stop.locationId)}
                      onChange={(e) => {
                        const updated = [...dropping];
                        updated[idx].name = e.target.value;
                        setDropping(updated);
                      }}
                    />
                    {dropping.length > 1 && (
                      <button
                        type="button"
                        className="text-btn"
                        title="Remove stop"
                        onClick={() =>
                          setDropping(dropping.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 size={15} color="#ef4444" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {error && (
            <p className="error" role="alert" style={{ margin: 0 }}>
              {error}
            </p>
          )}
        </div>

        <div className="car-editor-footer">
          <button
            className="btn secondary"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            {busy ? "Saving..." : record ? "Save changes" : "Save route"}
          </button>
        </div>
      </form>
    </Overlay>
  );
}
