import { AuthenticatedPhoto } from "../../../../integrations/owner-connections/AuthenticatedPhoto";
import { accessToken } from "../../api";
import { useEffect, useRef, useState } from "react";
import { OwnerEmergencyWorkflows } from "../emergency/OwnerEmergencyWorkflows";
import { ownerPanelApi } from "../../api";

const VEHICLE_CATEGORIES = [
  "Sedan",
  "Hatchback",
  "SUV",
  "MUV",
  "Luxury Car",
  "Tempo Traveller",
  "Mini Bus",
  "Seater Bus",
  "Sleeper Bus",
  "AC Bus",
  "Non-AC Bus",
  "Electric Vehicle",
  "Other",
];

const VEHICLE_STATUSES = [
  "Active",
  "Inactive",
  "Available",
  "Assigned",
  "On Trip",
  "Under Maintenance",
  "Breakdown",
];

function badgeTone(status: string) {
  if (["Active", "Available"].includes(status)) return "success";
  if (["On Trip", "Assigned"].includes(status)) return "info";
  if (["Under Maintenance", "Pending"].includes(status)) return "warn";
  return "danger";
}

export function MyVehiclesPage({
  permissions,
}: {
  permissions: string[];
}) {
  const canEdit = permissions.includes("vehicles:edit");

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortDir, setSortDir] = useState("desc");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<any | null>(null);
  const [detail, setDetail] = useState<any | null>(null);
  const [detailTab, setDetailTab] = useState<string>("overview");
  const [editVehicle, setEditVehicle] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const detailRef = useRef<HTMLDivElement | null>(null);


  async function load() {
    setError("");
    try {
      const res = await ownerPanelApi.vehicles({
        search,
        category,
        status,
        sortBy,
        sortDir,
        page,
        limit: 15,
      });
      setData(res.data);
    } catch (e: any) {
      setError(e?.message || "Failed to load vehicles");
    }
  }

  useEffect(() => {
    void load();
  }, [category, status, sortBy, sortDir, page]);

  async function openDetail(id: string, scrollToPhotos = false) {
    setError("");
    setDetailTab("overview");
    try {
      const res = await ownerPanelApi.vehicleHealth(id);
      setDetail(res.data);
    } catch {
      try {
        const fallback = await ownerPanelApi.vehicleDetail(id);
        setDetail(fallback.data);
      } catch (e: any) {
        setError(e?.message || "Failed to load vehicle details");
        return;
      }
    }
    if (scrollToPhotos) {
      requestAnimationFrame(() => {
        detailRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      });
    }
  }

  async function handleRequestEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editVehicle) return;
    setBusy(true);
    setError("");
    try {
      await ownerPanelApi.updateVehicle(editVehicle.id, {
        vehicleName: editVehicle.vehicleName,
        fuelType: editVehicle.fuelType,
        assignedDriverName: editVehicle.assignedDriverName,
        assignedDriverPhone: editVehicle.assignedDriverPhone,
        status: editVehicle.status,
      });
      setNotice("Vehicle details saved successfully.");
      setEditVehicle(null);
      await load();
    } catch (err: any) {
      setError(err?.message || "Update request failed");
    } finally {
      setBusy(false);
    }
  }

  const vehicles = data?.vehicles || [];
  const pagination = data?.pagination || { page: 1, pages: 1, total: 0 };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <OwnerEmergencyWorkflows />
      {notice && <div className="op-alert success">{notice}</div>}
      {error && <div className="op-alert error">{error}</div>}

      <div className="op-card">
        <div className="op-card-header">
          <h2>My Fleet ({pagination.total})</h2>

        </div>

        <div className="op-filters">
          <label className="op-field">
            Search
            <div style={{ display: "flex", gap: 6 }}>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Reg. no, brand, model, route..."
              />
              <button className="op-btn" onClick={() => { setPage(1); void load(); }}>
                Search
              </button>
            </div>
          </label>
          <label className="op-field">
            Category
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Categories</option>
              {VEHICLE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="op-field">
            Status
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Statuses</option>
              {VEHICLE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="op-field">
            Sort By
            <select
              value={`${sortBy}:${sortDir}`}
              onChange={(e) => {
                const [by, dir] = e.target.value.split(":");
                setSortBy(by);
                setSortDir(dir);
              }}
            >
              <option value="createdAt:desc">Newest First</option>
              <option value="registration:asc">Registration A-Z</option>
              <option value="category:asc">Category A-Z</option>
              <option value="capacity:desc">Highest Capacity</option>
              <option value="status:asc">Status</option>
            </select>
          </label>
        </div>
      </div>


      <div className="op-card">
        <div className="op-table-wrap">
          <table className="op-table">
            <thead>
              <tr>
                <th>Registration</th>
                <th>Vehicle / Model</th>
                <th>Category</th>
                <th>Capacity</th>
                <th>Fuel / Year</th>
                <th>Assigned Operator</th>
                <th>Driver / Route</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {vehicles.map((v: any) => (
                <tr key={v.id}>
                  <td><strong>{v.registrationNumber}</strong></td>
                  <td>
                    <div className="op-fleet-vehicle">
                      {Array.isArray(v.photos) && v.photos.length > 0 ? (
                        <button
                          type="button"
                          className="op-fleet-thumb-btn"
                          onClick={() => void openDetail(v.id, true)}
                          title={`View ${v.vehicleName || v.registrationNumber} photos (${v.photos.length})`}
                          aria-label={`View photos for ${v.registrationNumber}`}
                        >
                          <AuthenticatedPhoto
                            src={v.photos[0]}
                            alt={`${v.vehicleName || v.registrationNumber} photo`}
                            token={accessToken}
                            className="op-fleet-thumb-img"
                          />
                          {v.photos.length > 1 && (
                            <span className="op-fleet-thumb-count">
                              +{v.photos.length - 1}
                            </span>
                          )}
                        </button>
                      ) : (
                        <div className="op-fleet-no-photo" title="No photo uploaded">
                          No photo
                        </div>
                      )}
                      <div className="op-fleet-vehicle-meta">
                        <div className="op-fleet-vehicle-name">{v.vehicleName}</div>
                        <div className="op-fleet-vehicle-sub">
                          {v.brand} {v.model}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>{v.category}</td>
                  <td>{v.seatingCapacity} seats</td>
                  <td>
                    {v.fuelType}
                    {v.manufacturingYear ? ` (${v.manufacturingYear})` : ""}
                  </td>
                  <td>{v.assignedOperator?.name}</td>
                  <td>
                    <div>{v.assignedDriver?.name || "—"}</div>
                    <div style={{ fontSize: 11.5, color: "var(--op-muted)" }}>
                      {v.assignedRoute || "No active trip"}
                    </div>
                  </td>
                  <td>
                    <span className={`op-badge ${badgeTone(v.status)}`}>
                      {v.status}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        className="op-btn"
                        onClick={() => void openDetail(v.id)}
                      >
                        View
                      </button>
                      {canEdit && (
                        <button
                          className="op-btn"
                          onClick={() =>
                            setEditVehicle({
                              id: v.id,
                              registrationNumber: v.registrationNumber,
                              vehicleName: v.vehicleName,
                              fuelType: v.fuelType === "Not specified" ? "Diesel" : v.fuelType,
                              assignedDriverName: v.assignedDriver?.name || "",
                              assignedDriverPhone: v.assignedDriver?.phone || "",
                              status: VEHICLE_STATUSES.includes(v.status)
                                ? v.status
                                : "Active",
                            })
                          }
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!vehicles.length && (
                <tr>
                  <td colSpan={9} className="op-empty">
                    No authorized vehicles found. Contact your Admin or submit a new vehicle.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {pagination.pages > 1 && (
          <div style={{ display: "flex", gap: 8, marginTop: 12, justifyContent: "flex-end" }}>
            <button
              className="op-btn"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Prev
            </button>
            <span style={{ alignSelf: "center", fontSize: 12.5 }}>
              Page {pagination.page} of {pagination.pages}
            </span>
            <button
              className="op-btn"
              disabled={page >= pagination.pages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        )}
      </div>

      {Boolean(data?.submissions?.length) && (
        <div className="op-card">
          <div className="op-card-header">
            <h3>Vehicle Activity</h3>
          </div>
          <div className="op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Action</th>
                  <th>Registration</th>
                  <th>Status</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {data.submissions.map((s: any) => (
                  <tr key={s.id}>
                    <td>{new Date(s.createdAt).toLocaleDateString()}</td>
                    <td>{s.action}</td>
                    <td>{s.registrationNumber || s.payload?.registrationNumber || "?"}</td>
                    <td>
                      <span className={`op-badge ${badgeTone(s.status)}`}>
                        {s.status}
                      </span>
                    </td>
                    <td>{s.reviewReason || (s.status === "Approved" ? "Saved" : "Earlier vehicle request")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editVehicle && (
        <form
          onSubmit={handleRequestEdit}
          className="op-card"
          style={{ display: "grid", gap: 12 }}
        >
          <div className="op-card-header">
            <h3>Update Vehicle Profile: {editVehicle.registrationNumber}</h3>
            <button
              type="button"
              className="op-btn"
              onClick={() => setEditVehicle(null)}
            >
              Close
            </button>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 10,
            }}
          >
            <label className="op-field">
              Vehicle Name
              <input
                value={editVehicle.vehicleName}
                onChange={(e) =>
                  setEditVehicle({ ...editVehicle, vehicleName: e.target.value })
                }
              />
            </label>
            <label className="op-field">
              Fuel Type
              <select
                value={editVehicle.fuelType}
                onChange={(e) =>
                  setEditVehicle({ ...editVehicle, fuelType: e.target.value })
                }
              >
                {["Diesel", "Petrol", "CNG", "Electric", "Hybrid", "Other"].map(
                  (f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label className="op-field">
              Driver Name
              <input
                value={editVehicle.assignedDriverName}
                onChange={(e) =>
                  setEditVehicle({
                    ...editVehicle,
                    assignedDriverName: e.target.value,
                  })
                }
              />
            </label>
            <label className="op-field">
              Driver Phone
              <input
                value={editVehicle.assignedDriverPhone}
                onChange={(e) =>
                  setEditVehicle({
                    ...editVehicle,
                    assignedDriverPhone: e.target.value,
                  })
                }
              />
            </label>
            <label className="op-field">
              Status
              <select
                value={editVehicle.status}
                onChange={(e) =>
                  setEditVehicle({ ...editVehicle, status: e.target.value })
                }
              >
                {VEHICLE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div>
            <button className="op-btn primary" disabled={busy}>
              Submit Update Request
            </button>
          </div>
        </form>
      )}

      <div ref={detailRef} />
      {detail?.vehicle?.photos?.length > 0 && <div className="op-card"><h3>Vehicle photos</h3><div className="ow-gallery">{detail.vehicle.photos.map((src: string, index: number) => <AuthenticatedPhoto key={src} src={src} alt={`Vehicle photo ${index + 1}`} token={accessToken} />)}</div></div>}
      {detail && (
        <div className="op-card" style={{ display: "grid", gap: 12 }}>
          <div className="op-card-header">
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <h3 style={{ margin: 0 }}>
                Vehicle Health Profile — {detail.vehicle.registrationNumber} (
                {detail.vehicle.vehicleName})
              </h3>
              {detail.health?.indicator && (
                <span
                  className={`op-badge ${
                    detail.health.indicator === "Good"
                      ? "success"
                      : detail.health.indicator === "Critical Issue"
                        ? "danger"
                        : "warn"
                  }`}
                >
                  Health: {detail.health.indicator}
                </span>
              )}
            </div>
            <button className="op-btn" onClick={() => setDetail(null)}>
              Close
            </button>
          </div>
          {Boolean(detail.health?.reasons?.length) && (
            <div style={{ fontSize: 12.5, color: "var(--op-muted)" }}>
              {detail.health.reasons.join(" · ")}
            </div>
          )}

          <div className="op-tabs">
            {(
              [
                ["overview", "Overview"],
                ["bookings", "Bookings"],
                ["trips", "Trips"],
                ["revenue", "Revenue"],
                ["maintenance", "Maintenance History"],
                ["documents", "Vehicle Documents"],
                ["insurance", "Insurance"],
                ["fuel", "Fuel History"],
                ["tyres", "Tyre & Battery"],
                ["drivers", "Assigned Drivers"],
                ["inspections", "Safety Inspections"],
                ["expenses", "Expense History"],
                ["liveLocation", "Live Location"],
                ["gpsHistory", "GPS History"],
                ["emergencyHistory", "Emergency History"],
                ["breakdownHistory", "Breakdown History"],
                ["accidentHistory", "Accident History"],
                ["downtimeHistory", "Downtime History"],
                ["timeline", "Activity Timeline"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={`op-tab ${detailTab === k ? "active" : ""}`}
                onClick={() => setDetailTab(k)}
              >
                {lbl}
              </button>
            ))}
          </div>

          {detailTab === "overview" && (
            <>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                  gap: 10,
                  fontSize: 13,
                }}
              >
                <div><strong>Vehicle ID:</strong> {detail.vehicle.id}</div>
                <div><strong>Category:</strong> {detail.vehicle.category}</div>
                <div><strong>Brand / Model:</strong> {detail.vehicle.brand} {detail.vehicle.model}</div>
                <div><strong>Year:</strong> {detail.vehicle.manufacturingYear || "—"}</div>
                <div><strong>Capacity:</strong> {detail.vehicle.seatingCapacity} passenger seats</div>
                <div><strong>Fuel Type:</strong> {detail.vehicle.fuelType}</div>
                <div><strong>Owner:</strong> {detail.vehicle.ownerDetails?.name}</div>
                <div><strong>Operator:</strong> {detail.vehicle.assignedOperator?.name}</div>
                <div><strong>Driver:</strong> {detail.vehicle.assignedDriver?.name || "—"}</div>
                <div><strong>Route:</strong> {detail.vehicle.assignedRoute || "—"}</div>
                <div><strong>Status:</strong> {detail.vehicle.status}</div>
                <div><strong>Trips Count:</strong> {detail.recentTripsCount}</div>
              </div>
              {Boolean(detail.assignmentHistory?.length) && (
                <div>
                  <h4 style={{ margin: "6px 0" }}>Assignment History</h4>
                  <div className="op-table-wrap">
                    <table className="op-table">
                      <thead>
                        <tr><th>Operator</th><th>Start Date</th><th>End Date</th><th>Status</th><th>Notes</th></tr>
                      </thead>
                      <tbody>
                        {detail.assignmentHistory.map((a: any) => (
                          <tr key={a.id}>
                            <td>{a.operatorName}</td>
                            <td>{new Date(a.startDate).toLocaleDateString()}</td>
                            <td>{a.endDate ? new Date(a.endDate).toLocaleDateString() : "Ongoing"}</td>
                            <td>{a.status}</td>
                            <td>{a.notes || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}

          {detailTab === "bookings" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>PNR</th><th>Status</th><th>Amount (INR)</th></tr></thead>
                <tbody>
                  {(detail.tabs?.bookings || []).map((b: any) => (
                    <tr key={b.id}><td>{b.pnr}</td><td>{b.status}</td><td>₹{(Number(b.totalPaise || 0) / 100).toFixed(2)}</td></tr>
                  ))}
                  {!(detail.tabs?.bookings || []).length && <tr><td colSpan={3} className="op-empty">No bookings yet.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "trips" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Journey Date</th><th>Route</th><th>Status</th></tr></thead>
                <tbody>
                  {(detail.tabs?.trips || []).map((t: any) => (
                    <tr key={t.id}><td>{t.journeyDate}</td><td>{t.routeName}</td><td>{t.status}</td></tr>
                  ))}
                  {!(detail.tabs?.trips || []).length && <tr><td colSpan={3} className="op-empty">No trips yet.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "revenue" && (
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
              <div><strong>Gross Confirmed Ticket Revenue:</strong> ₹{(Number(detail.tabs?.revenueSummary?.grossConfirmedPaise || 0) / 100).toFixed(2)}</div>
              <div><strong>Recorded Expenses:</strong> ₹{(Number(detail.tabs?.revenueSummary?.totalExpensesPaise || 0) / 100).toFixed(2)}</div>
            </div>
          )}

          {detailTab === "maintenance" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Date</th><th>Category</th><th>Status</th><th>Cost</th></tr></thead>
                <tbody>
                  {(detail.tabs?.maintenanceHistory || []).map((m: any) => (
                    <tr key={m.id}><td>{m.serviceDate}</td><td>{m.category}</td><td>{m.status}</td><td>₹{(Number(m.totalCostPaise || 0) / 100).toFixed(2)}</td></tr>
                  ))}
                  {!(detail.tabs?.maintenanceHistory || []).length && <tr><td colSpan={4} className="op-empty">No maintenance history recorded.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "documents" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Type</th><th>Number</th><th>Expiry</th><th>Status</th></tr></thead>
                <tbody>
                  {(detail.tabs?.documents || []).map((d: any) => (
                    <tr key={d.id}><td>{d.documentType}</td><td>{d.documentNumber || "—"}</td><td>{d.expiryDate || "No expiry"}</td><td>{d.computedStatus}</td></tr>
                  ))}
                  {!(detail.tabs?.documents || []).length && <tr><td colSpan={4} className="op-empty">No documents uploaded yet.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "insurance" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Insurer</th><th>Policy #</th><th>Expiry</th><th>Status</th></tr></thead>
                <tbody>
                  {(detail.tabs?.insurance || []).map((ins: any) => (
                    <tr key={ins.id}><td>{ins.insuranceCompany}</td><td>{ins.policyNumber}</td><td>{ins.expiryDate}</td><td>{ins.status}</td></tr>
                  ))}
                  {!(detail.tabs?.insurance || []).length && <tr><td colSpan={4} className="op-empty">No insurance policies recorded.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "fuel" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Date</th><th>Fuel</th><th>Quantity</th><th>Odometer</th><th>Cost</th></tr></thead>
                <tbody>
                  {(detail.tabs?.fuelHistory || []).map((f: any) => (
                    <tr key={f.id}><td>{f.entryDateIst}</td><td>{f.fuelType}</td><td>{f.quantity} {f.unit}</td><td>{f.odometerKm} km</td><td>₹{(Number(f.totalCostPaise || 0) / 100).toFixed(2)}</td></tr>
                  ))}
                  {!(detail.tabs?.fuelHistory || []).length && <tr><td colSpan={5} className="op-empty">No fuel logs recorded.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "tyres" && (
            <div style={{ fontSize: 13 }}>
              <strong>Tyres ({(detail.tabs?.tyreAndBattery?.tyres || []).length}):</strong>{" "}
              {(detail.tabs?.tyreAndBattery?.tyres || []).map((t: any) => `${t.brand} ${t.installationPosition} (${t.condition})`).join(", ") || "None"}
              <br />
              <strong>Batteries ({(detail.tabs?.tyreAndBattery?.batteries || []).length}):</strong>{" "}
              {(detail.tabs?.tyreAndBattery?.batteries || []).map((b: any) => `${b.brand} (${b.condition})`).join(", ") || "None"}
            </div>
          )}

          {detailTab === "drivers" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Driver</th><th>Role</th><th>Start</th><th>Status</th></tr></thead>
                <tbody>
                  {(detail.tabs?.assignedDrivers || []).map((d: any) => (
                    <tr key={d.id}><td>{d.driverName}</td><td>{d.role}</td><td>{d.startDate}</td><td>{d.status}</td></tr>
                  ))}
                  {!(detail.tabs?.assignedDrivers || []).length && <tr><td colSpan={4} className="op-empty">No drivers assigned.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "inspections" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Date</th><th>Result</th><th>Severity</th><th>Dispatch Blocked</th></tr></thead>
                <tbody>
                  {(detail.tabs?.safetyInspections || []).map((s: any) => (
                    <tr key={s.id}><td>{s.inspectionDateIst}</td><td>{s.overallResult}</td><td>{s.severity}</td><td>{s.dispatchBlocked ? "Yes" : "No"}</td></tr>
                  ))}
                  {!(detail.tabs?.safetyInspections || []).length && <tr><td colSpan={4} className="op-empty">No safety inspections recorded.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "expenses" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Date</th><th>Category</th><th>Paid By</th><th>Amount</th></tr></thead>
                <tbody>
                  {(detail.tabs?.expenseHistory || []).map((ex: any) => (
                    <tr key={ex.id}><td>{ex.expenseDate}</td><td>{ex.category}</td><td>{ex.paidBy}</td><td>₹{(Number(ex.amountPaise || 0) / 100).toFixed(2)}</td></tr>
                  ))}
                  {!(detail.tabs?.expenseHistory || []).length && <tr><td colSpan={4} className="op-empty">No expense rows recorded.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "liveLocation" && (
            <div style={{ fontSize: 13 }}>
              {detail.tabs?.liveLocation ? (
                <div style={{ display: "grid", gap: 6 }}>
                  <div><strong>Coordinates:</strong> {detail.tabs.liveLocation.latitude}, {detail.tabs.liveLocation.longitude}</div>
                  <div><strong>Speed:</strong> {detail.tabs.liveLocation.speedKmh} km/h · <strong>Movement:</strong> {detail.tabs.liveLocation.movementState}</div>
                  <div><strong>Last Signal:</strong> {new Date(detail.tabs.liveLocation.deviceAt).toLocaleString()}</div>
                </div>
              ) : (
                <p className="op-empty">No live telemetry received for this vehicle yet.</p>
              )}
            </div>
          )}

          {detailTab === "gpsHistory" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Timestamp</th><th>Lat</th><th>Lng</th><th>Speed</th><th>Source</th></tr></thead>
                <tbody>
                  {(detail.tabs?.gpsHistory || []).map((g: any) => (
                    <tr key={g.id}><td>{new Date(g.deviceAt).toLocaleString()}</td><td>{g.latitude}</td><td>{g.longitude}</td><td>{g.speedKmh} km/h</td><td>{g.locationSource}</td></tr>
                  ))}
                  {!(detail.tabs?.gpsHistory || []).length && <tr><td colSpan={5} className="op-empty">No GPS location points recorded.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "emergencyHistory" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Ref</th><th>Category</th><th>Severity</th><th>Status</th><th>Reported</th></tr></thead>
                <tbody>
                  {(detail.tabs?.emergencyHistory || []).map((e: any) => (
                    <tr key={e.id}><td>{e.sosReference}</td><td>{e.incidentType}</td><td>{e.severity}</td><td>{e.status}</td><td>{new Date(e.reportedAt).toLocaleString()}</td></tr>
                  ))}
                  {!(detail.tabs?.emergencyHistory || []).length && <tr><td colSpan={5} className="op-empty">No emergency history for this vehicle.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "breakdownHistory" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Date</th><th>Location</th><th>Mobility</th><th>Status</th><th>Cost</th></tr></thead>
                <tbody>
                  {(detail.tabs?.breakdownHistory || []).map((b: any) => (
                    <tr key={b.id}><td>{new Date(b.breakdownAt).toLocaleDateString()}</td><td>{b.location}</td><td>{b.mobilityStatus}</td><td>{b.resolutionStatus}</td><td>₹{(Number(b.repairCostPaise || 0) / 100).toFixed(2)}</td></tr>
                  ))}
                  {!(detail.tabs?.breakdownHistory || []).length && <tr><td colSpan={5} className="op-empty">No breakdowns recorded for this vehicle.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "accidentHistory" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Date</th><th>Location</th><th>FIR #</th><th>Status</th><th>Est. Repair</th></tr></thead>
                <tbody>
                  {(detail.tabs?.accidentHistory || []).map((a: any) => (
                    <tr key={a.id}><td>{new Date(a.accidentAt).toLocaleDateString()}</td><td>{a.location}</td><td>{a.policeReportRef || "—"}</td><td>{a.status}</td><td>₹{(Number(a.repairEstimatePaise || 0) / 100).toFixed(2)}</td></tr>
                  ))}
                  {!(detail.tabs?.accidentHistory || []).length && <tr><td colSpan={5} className="op-empty">No accidents recorded for this vehicle.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "downtimeHistory" && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Started</th><th>Ended</th><th>Reason</th><th>Downtime (min)</th></tr></thead>
                <tbody>
                  {(detail.tabs?.downtimeHistory || []).map((d: any) => (
                    <tr key={d.id}><td>{new Date(d.startedAt).toLocaleString()}</td><td>{d.endedAt ? new Date(d.endedAt).toLocaleString() : "Ongoing"}</td><td>{d.reason}</td><td>{d.durationMinutes} min</td></tr>
                  ))}
                  {!(detail.tabs?.downtimeHistory || []).length && <tr><td colSpan={4} className="op-empty">No vehicle downtime records logged.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === "timeline" && (
            <div style={{ display: "grid", gap: 6, fontSize: 12.5 }}>
              {(detail.tabs?.activityTimeline || []).map((a: any) => (
                <div key={a.id} style={{ padding: "6px 10px", borderBottom: "1px solid #eef2f6" }}>
                  <strong>{a.action}</strong> · {new Date(a.createdAt).toLocaleString()}
                </div>
              ))}
              {!(detail.tabs?.activityTimeline || []).length && <p className="op-empty">No activity logs yet.</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
