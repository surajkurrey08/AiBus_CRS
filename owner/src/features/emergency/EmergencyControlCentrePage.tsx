import { useEffect, useState } from "react";
import { AlertOctagon, PhoneCall, RefreshCw, ShieldAlert } from "lucide-react";
import { ownerPanelApi, ownerPhase3Api } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";

const EMERGENCY_CATEGORIES = [
  "Mechanical Breakdown",
  "Engine Failure",
  "Tyre Puncture",
  "Battery Failure",
  "Fuel Shortage",
  "Vehicle Accident",
  "Medical Emergency",
  "Passenger Safety Issue",
  "Driver Emergency",
  "Other Emergency",
];

const NEXT_STATUS_OPTIONS = [
  "Acknowledged",
  "Assistance Assigned",
  "Assistance En Route",
  "Assistance Arrived",
  "Repair In Progress",
  "Replacement Required",
  "Passenger Transfer In Progress",
  "Resolved",
  "Closed",
  "Cancelled",
];

export function EmergencyControlCentrePage({
  onNavigate,
}: {
  onNavigate?: (id: string) => void;
}) {
  const [dash, setDash] = useState<any>(null);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [selectedIncident, setSelectedIncident] = useState<any>(null);
  const [showSosForm, setShowSosForm] = useState(false);
  const [sosForm, setSosForm] = useState({
    vehicleId: "",
    incidentType: "Mechanical Breakdown",
    severity: "High",
    description: "",
    manualAddress: "",
    passengerCount: 0,
    assistanceRequired: {
      mechanic: true,
      towing: false,
      replacement: false,
      medicalOrPolice: false,
    },
  });
  const [statusInput, setStatusInput] = useState({
    status: "Acknowledged",
    notes: "",
  });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setError("");
    try {
      const [dRes, vRes] = await Promise.all([
        ownerPhase3Api.emergencyDashboard(),
        ownerPanelApi.vehicles({ limit: 100 }),
      ]);
      setDash(dRes.data);
      const list = vRes.data?.vehicles || [];
      setVehicles(list);
      if (!sosForm.vehicleId && list[0]?.id) {
        setSosForm((f) => ({ ...f, vehicleId: list[0].id }));
      }
    } catch (e: any) {
      setError(e?.message || "Failed to load Emergency Control Centre");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function inspectIncident(id: string) {
    try {
      const res = await ownerPhase3Api.incidentDetail(id);
      const incident = res.data.incident || res.data;
      setSelectedIncident({
        ...incident,
        activities: res.data.timeline || [],
        location:
          incident.latitude == null
            ? null
            : { latitude: incident.latitude, longitude: incident.longitude },
      });
    } catch (e: any) {
      setError(e?.message || "Failed to load incident detail");
    }
  }

  async function submitSos(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await ownerPhase3Api.createIncident({
        ...sosForm,

      });
      setNotice(`Emergency SOS recorded (${res.data?.sosReference}).`);
      setShowSosForm(false);
      setSosForm((f) => ({ ...f, description: "", manualAddress: "" }));
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to raise emergency alert");
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(
    incidentId: string,
    status: string,
    notes?: string,
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await ownerPhase3Api.updateIncidentStatus(incidentId, { status, notes });
      setNotice(`Incident moved to ${status}`);
      await load();
      await inspectIncident(incidentId);
    } catch (err: any) {
      setError(err?.message || "Failed to update incident status");
    } finally {
      setBusy(false);
    }
  }

  const k = dash?.kpis || {};

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div
        className="op-alert warn"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <PhoneCall size={18} />
          <span>
            <strong>Life-Threatening Emergency Notice:</strong> For Police,
            Ambulance, or Fire assistance, contact official emergency numbers
            directly (<strong>112 / 108 / 101</strong>) before or alongside
            portal coordination.
          </span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            className="op-btn"
            onClick={() => setShowSosForm((s) => !s)}
            style={{
              background: "#b42318",
              color: "#fff",
              borderColor: "#b42318",
            }}
          >
            <AlertOctagon size={15} />{" "}
            {showSosForm ? "Close SOS Form" : "Raise SOS / Incident"}
          </button>
          <button className="op-btn primary" onClick={() => void load()}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="op-alert error">{error}</div>}
      {notice && <div className="op-alert success">{notice}</div>}

      {showSosForm && (
        <form
          onSubmit={submitSos}
          className="op-card"
          style={{ display: "grid", gap: 12, borderLeft: "4px solid #b42318" }}
        >
          <h3 style={{ margin: 0, color: "#b42318" }}>
            Trigger Emergency SOS / Incident
          </h3>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 10,
            }}
          >
            <label className="op-field">
              Vehicle *
              <select
                required
                value={sosForm.vehicleId}
                onChange={(e) =>
                  setSosForm({ ...sosForm, vehicleId: e.target.value })
                }
              >
                <option value="">Select vehicle</option>
                {vehicles.map((v: any) => (
                  <option key={v.id} value={v.id}>
                    {v.registrationNumber} ({v.category})
                  </option>
                ))}
              </select>
            </label>
            <label className="op-field">
              Incident Type
              <select
                value={sosForm.incidentType}
                onChange={(e) =>
                  setSosForm({ ...sosForm, incidentType: e.target.value })
                }
              >
                {EMERGENCY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="op-field">
              Severity
              <select
                value={sosForm.severity}
                onChange={(e) =>
                  setSosForm({ ...sosForm, severity: e.target.value })
                }
              >
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
                <option value="Critical">Critical</option>
              </select>
            </label>
            <label className="op-field">
              Passengers Affected
              <input
                type="number"
                min={0}
                value={sosForm.passengerCount}
                onChange={(e) =>
                  setSosForm({
                    ...sosForm,
                    passengerCount: Number(e.target.value),
                  })
                }
              />
            </label>
          </div>
          <div
            style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}
          >
            <label className="op-field">
              Landmark / Highway Location
              <input
                value={sosForm.manualAddress}
                onChange={(e) =>
                  setSosForm({ ...sosForm, manualAddress: e.target.value })
                }
                placeholder="NH-48 near Toll Plaza..."
              />
            </label>
            <label className="op-field">
              Problem Summary *
              <input
                required
                minLength={4}
                value={sosForm.description}
                onChange={(e) =>
                  setSosForm({ ...sosForm, description: e.target.value })
                }
                placeholder="Overheating / tyre burst / medical need..."
              />
            </label>
          </div>
          <div
            style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13 }}
          >
            {(
              ["mechanic", "towing", "replacement", "medicalOrPolice"] as const
            ).map((flag) => (
              <label
                key={flag}
                style={{ display: "flex", gap: 6, alignItems: "center" }}
              >
                <input
                  type="checkbox"
                  checked={sosForm.assistanceRequired[flag]}
                  onChange={(e) =>
                    setSosForm({
                      ...sosForm,
                      assistanceRequired: {
                        ...sosForm.assistanceRequired,
                        [flag]: e.target.checked,
                      },
                    })
                  }
                />
                Require {flag}
              </label>
            ))}
          </div>
          <div>
            <button
              type="submit"
              className="op-btn primary"
              disabled={busy}
              style={{ background: "#b42318", borderColor: "#b42318" }}
            >
              {busy ? "Recording SOS..." : "Confirm & Dispatch Alert"}
            </button>
          </div>
        </form>
      )}

      <div className="op-kpi-grid">
        <div className="op-kpi">
          <div className="op-kpi-label">Running Vehicles</div>
          <div className="op-kpi-value">{k.totalRunningVehicles ?? 0}</div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Active Tracking (Live)</div>
          <div className="op-kpi-value" style={{ color: "#0d7a4f" }}>
            {k.vehiclesWithActiveTracking ?? 0}
          </div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Offline / Unavailable</div>
          <div className="op-kpi-value">{k.offlineVehicles ?? 0}</div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Active Emergencies</div>
          <div className="op-kpi-value" style={{ color: "#b42318" }}>
            {k.activeEmergencyRequests ?? 0}
          </div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Open Breakdowns</div>
          <div className="op-kpi-value">{k.openBreakdownCases ?? 0}</div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Open Accidents</div>
          <div className="op-kpi-value">{k.openAccidentCases ?? 0}</div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Awaiting Assistance</div>
          <div className="op-kpi-value">
            {k.vehiclesAwaitingAssistance ?? 0}
          </div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Assigned Mechanics</div>
          <div className="op-kpi-value">{k.assignedMechanics ?? 0}</div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Active Towing</div>
          <div className="op-kpi-value">{k.activeTowingRequests ?? 0}</div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Replacement Needed</div>
          <div className="op-kpi-value">
            {k.replacementVehiclesRequired ?? 0}
          </div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Passengers Affected</div>
          <div className="op-kpi-value">{k.passengersAffected ?? 0}</div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Resolved Today</div>
          <div className="op-kpi-value">{k.resolvedIncidentsToday ?? 0}</div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Avg Response</div>
          <div className="op-kpi-value">
            {k.averageResponseMinutes !== null &&
            k.averageResponseMinutes !== undefined
              ? `${k.averageResponseMinutes}m`
              : "—"}
          </div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Avg Resolution</div>
          <div className="op-kpi-value">
            {k.averageResolutionMinutes !== null &&
            k.averageResolutionMinutes !== undefined
              ? `${k.averageResolutionMinutes}m`
              : "—"}
          </div>
        </div>
        <div className="op-kpi">
          <div className="op-kpi-label">Emergency Expenses</div>
          <div className="op-kpi-value">
            {inr(k.monthlyEmergencyExpensesPaise || 0)}
          </div>
        </div>
      </div>

      {Boolean(dash?.highPriorityAlerts?.length) && (
        <div className="op-card" style={{ borderLeft: "4px solid #b42318" }}>
          <div className="op-card-header">
            <h3
              style={{
                margin: 0,
                color: "#b42318",
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <ShieldAlert size={18} /> High-Priority SOS Alerts (
              {dash.highPriorityAlerts.length})
            </h3>
          </div>
          <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
            {dash.highPriorityAlerts.map((a: any) => (
              <div
                key={a.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "8px 10px",
                  background: "#fdeceb",
                  borderRadius: 8,
                  gap: 10,
                }}
              >
                <div>
                  <strong>{a.sosReference}</strong> · {a.vehicleRegistration} ·{" "}
                  {a.incidentType} ({a.severity}) ·{" "}
                  <span>Status: {a.status}</span>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  {a.status === "Reported" && (
                    <button
                      className="op-btn primary"
                      onClick={() =>
                        void changeStatus(
                          a.id,
                          "Acknowledged",
                          "Acknowledged via Control Centre",
                        )
                      }
                    >
                      Acknowledge
                    </button>
                  )}
                  <button
                    className="op-btn"
                    onClick={() => void inspectIncident(a.id)}
                  >
                    Manage Incident
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: selectedIncident ? "1.3fr 1fr" : "1fr",
          gap: 14,
        }}
      >
        <div className="op-card">
          <div className="op-card-header">
            <h3 style={{ margin: 0 }}>
              Recent Emergency Incidents & SOS Queue
            </h3>
            {onNavigate && (
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  className="op-btn"
                  onClick={() => onNavigate("live-tracking")}
                >
                  Live Map
                </button>
                <button
                  className="op-btn"
                  onClick={() => onNavigate("breakdowns")}
                >
                  Breakdowns
                </button>
              </div>
            )}
          </div>
          <div className="op-table-wrap" style={{ marginTop: 10 }}>
            <table className="op-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Vehicle</th>
                  <th>Type</th>
                  <th>Severity</th>
                  <th>Status</th>
                  <th>Reported</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {(dash?.recentSosRequests || []).map((inc: any) => (
                  <tr key={inc.id}>
                    <td>
                      <strong>{inc.sosReference}</strong>
                    </td>
                    <td>{inc.vehicleRegistration}</td>
                    <td>{inc.incidentType}</td>
                    <td>
                      <span
                        className={`op-badge ${inc.severity === "Critical" ? "danger" : inc.severity === "High" ? "warn" : "info"}`}
                      >
                        {inc.severity}
                      </span>
                    </td>
                    <td>{inc.status}</td>
                    <td>{new Date(inc.reportedAt).toLocaleString()}</td>
                    <td>
                      <button
                        className="op-btn"
                        onClick={() => void inspectIncident(inc.id)}
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
                {!(dash?.recentSosRequests || []).length && (
                  <tr>
                    <td colSpan={7} className="op-empty">
                      No emergency incidents recorded.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {selectedIncident && (
          <div
            className="op-card"
            style={{ display: "grid", gap: 10, alignContent: "start" }}
          >
            <div className="op-card-header">
              <h3 style={{ margin: 0 }}>
                {selectedIncident.sosReference} ·{" "}
                {selectedIncident.vehicleRegistration}
              </h3>
              <button
                className="op-btn"
                onClick={() => setSelectedIncident(null)}
              >
                Close
              </button>
            </div>
            <div style={{ fontSize: 13 }}>
              <div>
                <strong>Type:</strong> {selectedIncident.incidentType} (
                {selectedIncident.severity})
              </div>
              <div>
                <strong>Current Status:</strong> {selectedIncident.status}
              </div>
              <div>
                <strong>Location:</strong>{" "}
                {selectedIncident.manualAddress ||
                  (selectedIncident.location
                    ? `${selectedIncident.location.latitude}, ${selectedIncident.location.longitude}`
                    : "—")}
              </div>
              <div>
                <strong>Description:</strong> {selectedIncident.description}
              </div>
            </div>
            <div
              style={{
                display: "grid",
                gap: 6,
                paddingTop: 6,
                borderTop: "1px solid #eef2f6",
              }}
            >
              <label className="op-field">
                Transition Incident Status
                <select
                  value={statusInput.status}
                  onChange={(e) =>
                    setStatusInput({ ...statusInput, status: e.target.value })
                  }
                >
                  {NEXT_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>
              <input
                placeholder="Transition notes..."
                value={statusInput.notes}
                onChange={(e) =>
                  setStatusInput({ ...statusInput, notes: e.target.value })
                }
              />
              <button
                className="op-btn primary"
                disabled={busy}
                onClick={() =>
                  void changeStatus(
                    selectedIncident.id,
                    statusInput.status,
                    statusInput.notes,
                  )
                }
              >
                Update Status
              </button>
            </div>
            <div style={{ borderTop: "1px solid #eef2f6", paddingTop: 8 }}>
              <strong style={{ fontSize: 12.5 }}>
                Activity Timeline ({(selectedIncident.activities || []).length})
              </strong>
              <div style={{ maxHeight: 170, overflowY: "auto", fontSize: 12 }}>
                {(selectedIncident.activities || []).map((act: any) => (
                  <div
                    key={act.id}
                    style={{
                      padding: "4px 0",
                      borderBottom: "1px solid #f4f6f9",
                    }}
                  >
                    <strong>{act.action}</strong> ({act.actorRole}) —{" "}
                    {act.notes || ""}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <div className="op-card">
          <h3 style={{ margin: "0 0 8px" }}>Emergency Contact Directory</h3>
          <div style={{ display: "grid", gap: 6, fontSize: 13 }}>
            {(dash?.emergencyDirectory || [])
              .slice(0, 8)
              .map((p: any, i: number) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    padding: "5px 0",
                    borderBottom: "1px solid #eef2f6",
                  }}
                >
                  <span>
                    <strong>{p.businessName}</strong> ({p.category}, {p.city})
                  </span>
                  <span>{p.contactNumber}</span>
                </div>
              ))}
            {!(dash?.emergencyDirectory || []).length && (
              <p className="op-empty">No providers registered yet.</p>
            )}
          </div>
        </div>
        <div className="op-card">
          <h3 style={{ margin: "0 0 8px" }}>Recent Incident Timeline Feed</h3>
          <div
            style={{
              display: "grid",
              gap: 6,
              fontSize: 12.5,
              maxHeight: 220,
              overflowY: "auto",
            }}
          >
            {(dash?.activeTimeline || []).slice(0, 10).map((t: any) => (
              <div
                key={t.id}
                style={{ padding: "4px 0", borderBottom: "1px solid #eef2f6" }}
              >
                <strong>{t.action}</strong> · {t.notes} ·{" "}
                <span style={{ color: "var(--op-muted)" }}>
                  {new Date(t.createdAt).toLocaleTimeString()}
                </span>
              </div>
            ))}
            {!(dash?.activeTimeline || []).length && (
              <p className="op-empty">No timeline events yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
