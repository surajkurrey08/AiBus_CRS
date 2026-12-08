import { useEffect, useMemo, useState } from "react";
import { MapPin, Radio, RefreshCw, ShieldAlert } from "lucide-react";
import { ownerPanelApi, ownerPhase3Api } from "../../api";

function markerColor(v: any) {
  if (v.activeEmergency?.severity === "Critical" || v.status === "Breakdown") return "#b42318";
  if (v.trackingStatus === "Delayed" || v.activeEmergency) return "#d97706";
  if (["Offline", "Location Unavailable", "Not Connected"].includes(v.trackingStatus)) {
    return "#64748b";
  }
  if (v.movementState === "Moving") return "#0d7a4f";
  return "#175cd3";
}

function trackingBadgeTone(status: string) {
  if (status === "Live") return "success";
  if (status === "Delayed") return "warn";
  if (status === "Offline") return "danger";
  return "info";
}

export function LiveTrackingMapPage() {
  const [data, setData] = useState<any>(null);
  const [vehiclesList, setVehiclesList] = useState<any[]>([]);
  const [filters, setFilters] = useState({
    category: "",
    trackingStatus: "",
    vehicleStatus: "",
  });
  const [selected, setSelected] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [showRegister, setShowRegister] = useState(false);
  const [deviceForm, setDeviceForm] = useState({
    vehicleId: "",
    deviceId: "",
    providerType: "GPS Hardware",
    providerName: "",
    freshnessThresholdSeconds: 300,
    locationRetentionDays: 30,
  });
  const [createdSecret, setCreatedSecret] = useState<string>("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setError("");
    try {
      const [tr, vRes] = await Promise.all([
        ownerPhase3Api.trackingVehicles(filters),
        ownerPanelApi.vehicles({ limit: 100 }),
      ]);
      setData(tr.data);
      const vItems = vRes.data?.vehicles || [];
      setVehiclesList(vItems);
      if (!deviceForm.vehicleId && vItems[0]?.id) {
        setDeviceForm((p) => ({ ...p, vehicleId: vItems[0].id }));
      }
      if (selected) {
        const refreshed = (tr.data?.vehicles || []).find(
          (v: any) => v.vehicleId === selected.vehicleId,
        );
        if (refreshed) setSelected(refreshed);
      }
    } catch (e: any) {
      setError(e?.message || "Failed to load fleet tracking");
    }
  }

  useEffect(() => {
    void load();
  }, [filters.category, filters.trackingStatus, filters.vehicleStatus]);

  async function inspectVehicle(v: any) {
    setSelected(v);
    setHistory([]);
    try {
      const res = await ownerPhase3Api.vehicleLocationHistory(v.vehicleId, { limit: 30 });
      setHistory(res.data?.events || []);
    } catch {
      /* optional empty history */
    }
  }

  async function registerDevice(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    setCreatedSecret("");
    try {
      const res = await ownerPhase3Api.registerTrackingDevice(deviceForm);
      setCreatedSecret(res.data?.deviceSecret || "");
      setNotice(`Registered tracking device ${deviceForm.deviceId}. Save the generated device key now.`);
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to register GPS device");
    } finally {
      setBusy(false);
    }
  }

  const vehicles = data?.vehicles || [];
  const withCoords = useMemo(
    () =>
      vehicles.filter(
        (v: any) =>
          v.location &&
          typeof v.location.latitude === "number" &&
          typeof v.location.longitude === "number",
      ),
    [vehicles],
  );

  const bounds = useMemo(() => {
    if (!withCoords.length) return { minLat: 18.5, maxLat: 19.5, minLng: 72.8, maxLng: 74.0 };
    const lats = withCoords.map((v: any) => v.location.latitude);
    const lngs = withCoords.map((v: any) => v.location.longitude);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const latPad = Math.max((maxLat - minLat) * 0.25, 0.05);
    const lngPad = Math.max((maxLng - minLng) * 0.25, 0.05);
    return {
      minLat: minLat - latPad,
      maxLat: maxLat + latPad,
      minLng: minLng - lngPad,
      maxLng: maxLng + lngPad,
    };
  }, [withCoords]);

  function project(lat: number, lng: number) {
    const x = ((lng - bounds.minLng) / Math.max(0.0001, bounds.maxLng - bounds.minLng)) * 740 + 30;
    const y = 320 - ((lat - bounds.minLat) / Math.max(0.0001, bounds.maxLat - bounds.minLat)) * 280;
    return { x, y };
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {error && <div className="op-alert error">{error}</div>}
      {notice && <div className="op-alert success">{notice}</div>}

      <div className="op-card">
        <div className="op-card-header">
          <div>
            <h2 style={{ margin: 0 }}>Live Fleet Tracking & GPS Telemetry</h2>
            <div style={{ fontSize: 12.5, color: "var(--op-muted)" }}>
              Vehicles only appear on the coordinate plot when authenticated GPS or active-shift Driver telemetry exists. Stale updates are never shown as Live.
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="op-btn" onClick={() => setShowRegister((s) => !s)}>
              <Radio size={15} /> {showRegister ? "Hide Device Setup" : "Register GPS Device"}
            </button>
            <button className="op-btn primary" onClick={() => void load()}>
              <RefreshCw size={15} /> Refresh
            </button>
          </div>
        </div>

        <div className="op-kpi-grid" style={{ marginTop: 12 }}>
          <div className="op-kpi"><div className="op-kpi-label">Total Vehicles</div><div className="op-kpi-value">{data?.summary?.total ?? 0}</div></div>
          <div className="op-kpi"><div className="op-kpi-label">Live GPS</div><div className="op-kpi-value" style={{ color: "#0d7a4f" }}>{data?.summary?.live ?? 0}</div></div>
          <div className="op-kpi"><div className="op-kpi-label">Delayed</div><div className="op-kpi-value" style={{ color: "#9a5b07" }}>{data?.summary?.delayed ?? 0}</div></div>
          <div className="op-kpi"><div className="op-kpi-label">Offline</div><div className="op-kpi-value" style={{ color: "#b42318" }}>{data?.summary?.offline ?? 0}</div></div>
          <div className="op-kpi"><div className="op-kpi-label">Not Connected</div><div className="op-kpi-value">{data?.summary?.notConnected ?? 0}</div></div>
        </div>
      </div>

      {showRegister && (
        <form onSubmit={registerDevice} className="op-card" style={{ display: "grid", gap: 12 }}>
          <div className="op-card-header">
            <h3 style={{ margin: 0 }}>Connect Vehicle GPS / Telemetry Device</h3>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
            <label className="op-field">
              Vehicle *
              <select
                required
                value={deviceForm.vehicleId}
                onChange={(e) => setDeviceForm({ ...deviceForm, vehicleId: e.target.value })}
              >
                <option value="">Select vehicle</option>
                {vehiclesList.map((v: any) => (
                  <option key={v.id} value={v.id}>
                    {v.registrationNumber} ({v.category})
                  </option>
                ))}
              </select>
            </label>
            <label className="op-field">
              Device ID / IMEI *
              <input
                required
                value={deviceForm.deviceId}
                onChange={(e) => setDeviceForm({ ...deviceForm, deviceId: e.target.value })}
                placeholder="GPS-MH12-001"
              />
            </label>
            <label className="op-field">
              Source Type
              <select
                value={deviceForm.providerType}
                onChange={(e) => setDeviceForm({ ...deviceForm, providerType: e.target.value })}
              >
                <option value="GPS Hardware">GPS Hardware</option>
                <option value="Driver Mobile">Driver Mobile</option>
                <option value="Third-Party API">Third-Party API</option>
              </select>
            </label>
            <label className="op-field">
              Freshness Limit (sec)
              <input
                type="number"
                min={30}
                value={deviceForm.freshnessThresholdSeconds}
                onChange={(e) =>
                  setDeviceForm({ ...deviceForm, freshnessThresholdSeconds: Number(e.target.value) })
                }
              />
            </label>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button type="submit" className="op-btn primary" disabled={busy}>
              {busy ? "Generating Key..." : "Register Device & Issue Key"}
            </button>
          </div>
          {createdSecret && (
            <div className="op-alert warn" style={{ fontFamily: "monospace", wordBreak: "break-all" }}>
              One-Time Device Key (`x-device-key`): <strong>{createdSecret}</strong> — Copy this securely now; only its hash is stored.
            </div>
          )}
        </form>
      )}

      <div className="op-card" style={{ display: "grid", gap: 12 }}>
        <div className="op-filters">
          <label className="op-field">
            Tracking Status
            <select
              value={filters.trackingStatus}
              onChange={(e) => setFilters({ ...filters, trackingStatus: e.target.value })}
            >
              <option value="">All States</option>
              <option value="Live">Live</option>
              <option value="Delayed">Delayed</option>
              <option value="Offline">Offline</option>
              <option value="Location Unavailable">Location Unavailable</option>
              <option value="Not Connected">Not Connected</option>
            </select>
          </label>
          <label className="op-field">
            Vehicle Status
            <select
              value={filters.vehicleStatus}
              onChange={(e) => setFilters({ ...filters, vehicleStatus: e.target.value })}
            >
              <option value="">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Breakdown">Breakdown</option>
              <option value="Under Maintenance">Under Maintenance</option>
            </select>
          </label>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(260px, 1fr)", gap: 14 }}>
          <div style={{ border: "1px solid var(--op-border)", borderRadius: 10, background: "#f8fbff", padding: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8, fontSize: 12 }}>
              <strong>Fleet Coordinate Plot (No paid tile service required)</strong>
              <span style={{ color: "var(--op-muted)" }}>
                Green: Moving · Blue: Parked · Amber: Delayed · Red: Breakdown/SOS
              </span>
            </div>
            {withCoords.length === 0 ? (
              <div style={{ height: 280, display: "grid", placeItems: "center", color: "var(--op-muted)", textAlign: "center", padding: 20 }}>
                <div>
                  <MapPin size={28} style={{ opacity: 0.5, marginBottom: 6 }} />
                  <div><strong>Location Unavailable / No GPS Telemetry Received</strong></div>
                  <div style={{ fontSize: 12.5 }}>
                    Register a GPS device or have a driver start an active work shift to stream live coordinates.
                  </div>
                </div>
              </div>
            ) : (
              <svg viewBox="0 0 800 350" style={{ width: "100%", height: 320, background: "#eef4fb", borderRadius: 8 }} aria-label="Live Fleet Coordinate Map">
                {[70, 140, 210, 280].map((y) => (
                  <line key={y} x1="0" y1={y} x2="800" y2={y} stroke="#dbe5f1" strokeDasharray="4 4" />
                ))}
                {[160, 320, 480, 640].map((x) => (
                  <line key={x} x1={x} y1="0" x2={x} y2="350" stroke="#dbe5f1" strokeDasharray="4 4" />
                ))}
                {withCoords.map((v: any) => {
                  const pt = project(v.location.latitude, v.location.longitude);
                  const col = markerColor(v);
                  const isSel = selected?.vehicleId === v.vehicleId;
                  return (
                    <g
                      key={v.vehicleId}
                      transform={`translate(${pt.x}, ${pt.y})`}
                      onClick={() => void inspectVehicle(v)}
                      style={{ cursor: "pointer" }}
                    >
                      <circle r={isSel ? 12 : 8} fill={col} stroke="#ffffff" strokeWidth={2} />
                      <text x="12" y="4" fontSize="11" fontWeight="700" fill="#0f2744">
                        {v.registration} ({v.location.speedKmh ?? 0} km/h)
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>

          <div style={{ border: "1px solid var(--op-border)", borderRadius: 10, padding: 12, background: "#ffffff" }}>
            <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>Vehicle Telemetry Inspector</h3>
            {!selected ? (
              <p className="op-empty">Select a vehicle marker or row below to view live GPS details, trip assignment, and location trail.</p>
            ) : (
              <div style={{ display: "grid", gap: 8, fontSize: 13 }}>
                <div><strong>{selected.registration}</strong> · {selected.vehicleName}</div>
                <div>
                  Status: <span className={`op-badge ${trackingBadgeTone(selected.trackingStatus)}`}>{selected.trackingStatus}</span>{" "}
                  ({selected.movementState})
                </div>
                {selected.location ? (
                  <>
                    <div>Coordinates: {selected.location.latitude.toFixed(5)}, {selected.location.longitude.toFixed(5)}</div>
                    <div>Speed: {selected.location.speedKmh} km/h · Accuracy: {selected.location.accuracyMeters}m</div>
                    <div>Source: {selected.location.locationSource}</div>
                    <div>Last Signal: {selected.secondsSinceUpdate ?? 0}s ago</div>
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${selected.location.latitude}&mlon=${selected.location.longitude}#map=15/${selected.location.latitude}/${selected.location.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: "#175cd3", fontWeight: 600 }}
                    >
                      Open Location in OpenStreetMap ↗
                    </a>
                  </>
                ) : (
                  <div className="op-alert warn">Location Not Available — {selected.trackingStatus}</div>
                )}
                {selected.activeEmergency && (
                  <div className="op-alert error" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <ShieldAlert size={15} /> Active SOS: {selected.activeEmergency.sosReference} ({selected.activeEmergency.status})
                  </div>
                )}
                <div style={{ borderTop: "1px solid #eef2f6", paddingTop: 8 }}>
                  <strong>Recent GPS Points ({history.length})</strong>
                  <div style={{ maxHeight: 130, overflowY: "auto", fontSize: 12 }}>
                    {history.slice(0, 8).map((ev: any) => (
                      <div key={ev.id} style={{ padding: "3px 0", borderBottom: "1px solid #f4f6f9" }}>
                        {Number(ev.latitude).toFixed(4)}, {Number(ev.longitude).toFixed(4)} · {ev.speedKmh} km/h · {new Date(ev.deviceAt).toLocaleTimeString()}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="op-table-wrap">
          <table className="op-table">
            <thead>
              <tr>
                <th>Vehicle</th>
                <th>Category</th>
                <th>Tracking</th>
                <th>Movement</th>
                <th>Speed</th>
                <th>Driver</th>
                <th>Active Trip</th>
                <th>Last Ping</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {vehicles.map((v: any) => (
                <tr key={v.vehicleId}>
                  <td><strong>{v.registration}</strong></td>
                  <td>{v.category}</td>
                  <td><span className={`op-badge ${trackingBadgeTone(v.trackingStatus)}`}>{v.trackingStatus}</span></td>
                  <td>{v.movementState}</td>
                  <td>{v.location ? `${v.location.speedKmh} km/h` : "—"}</td>
                  <td>{v.driver?.name || "—"}</td>
                  <td>{v.activeTrip ? `${v.activeTrip.routeName} (${v.activeTrip.status})` : "No active trip"}</td>
                  <td>{v.lastUpdatedAt ? new Date(v.lastUpdatedAt).toLocaleTimeString() : "Never"}</td>
                  <td>
                    <button className="op-btn" onClick={() => void inspectVehicle(v)}>Inspect</button>
                  </td>
                </tr>
              ))}
              {!vehicles.length && (
                <tr><td colSpan={9} className="op-empty">No vehicles match the active tracking filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
