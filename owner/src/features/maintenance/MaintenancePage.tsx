import { useEffect, useState } from "react";
import { ownerPanelApi } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";

const CATEGORIES = [
  "General Servicing",
  "Engine Maintenance",
  "Engine Oil Replacement",
  "Oil Filter Replacement",
  "Air Filter Replacement",
  "Brake Maintenance",
  "Clutch Maintenance",
  "Transmission Maintenance",
  "Battery Replacement",
  "AC Repair",
  "Electrical Repair",
  "Suspension Repair",
  "Tyre Replacement",
  "Wheel Alignment",
  "Vehicle Cleaning",
  "Accident Repair",
  "Preventive Maintenance",
  "Other Custom Maintenance",
];

const STATUSES = [
  "Scheduled",
  "Pending",
  "In Progress",
  "Waiting for Spare Parts",
  "Completed",
  "Cancelled",
];

export function MaintenancePage() {
  const [tab, setTab] = useState<"records" | "schedules">("records");
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [records, setRecords] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>({});
  const [schedules, setSchedules] = useState<any[]>([]);
  const [vehicleFilter, setVehicleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [showSchedForm, setShowSchedForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [form, setForm] = useState({
    vehicleId: "",
    category: "General Servicing",
    problemDescription: "",
    serviceDate: new Date().toISOString().slice(0, 10),
    odometerKm: 0,
    nextServiceDate: "",
    nextServiceOdometerKm: "",
    garageName: "",
    mechanicName: "",
    mechanicPhone: "",
    sparePartsCostPaise: 0,
    labourCostPaise: 0,
    taxAmountPaise: 0,
    paidBy: "Owner",
    invoiceNumber: "",
    invoiceAttachmentId: "",
    downtimeHours: 0,
    makesVehicleUnavailable: false,
    status: "Scheduled",
    notes: "",
  });

  const [schedForm, setSchedForm] = useState({
    vehicleId: "",
    category: "Preventive Maintenance",
    title: "10,000 km Periodic Service",
    intervalDays: 180,
    intervalKm: 10000,
    lastServiceDate: new Date().toISOString().slice(0, 10),
    lastServiceOdometerKm: 0,
  });

  async function load() {
    setError("");
    try {
      const [vRes, mRes, sRes] = await Promise.all([
        ownerPanelApi.vehicles({ limit: 100 }),
        ownerPanelApi.maintenanceList({
          vehicleId: vehicleFilter,
          status: statusFilter,
          search,
        }),
        ownerPanelApi.maintenanceSchedules(vehicleFilter || undefined),
      ]);
      const vList = vRes.data?.vehicles || [];
      setVehicles(vList);
      if (!form.vehicleId && vList[0]?.id) {
        setForm((f) => ({ ...f, vehicleId: vList[0].id }));
      }
      if (!schedForm.vehicleId && vList[0]?.id) {
        setSchedForm((s) => ({ ...s, vehicleId: vList[0].id }));
      }
      setRecords(mRes.data?.items || []);
      setSummary(mRes.data?.summary || {});
      setSchedules(sRes.data?.items || []);
    } catch (e: any) {
      setError(e?.message || "Failed to load maintenance data");
    }
  }

  useEffect(() => {
    void load();
  }, [vehicleFilter, statusFilter]);

  async function uploadInvoice(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !form.vehicleId) return;
    try {
      const res = await ownerPanelApi.uploadAttachment(file, "maintenance", form.vehicleId);
      setForm((f) => ({ ...f, invoiceAttachmentId: res.data.id }));
      setNotice(`Uploaded invoice: ${res.data.originalName}`);
    } catch (err: any) {
      setError(err?.message || "Attachment upload failed");
    }
  }

  async function createRecord(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await ownerPanelApi.createMaintenance({
        ...form,
        nextServiceDate: form.nextServiceDate || null,
        nextServiceOdometerKm: form.nextServiceOdometerKm
          ? Number(form.nextServiceOdometerKm)
          : null,
        invoiceAttachmentId: form.invoiceAttachmentId || null,
      });
      setNotice("Maintenance record saved. Assigned operator notified if vehicle marked unavailable.");
      setShowForm(false);
      await load();
    } catch (err: any) {
      setError(err?.message || "Could not save maintenance record");
    } finally {
      setBusy(false);
    }
  }

  async function createSchedule(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await ownerPanelApi.createMaintenanceSchedule(schedForm);
      setNotice("Preventive maintenance schedule created.");
      setShowSchedForm(false);
      await load();
    } catch (err: any) {
      setError(err?.message || "Could not create schedule");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {notice && <div className="op-alert success">{notice}</div>}
      {error && <div className="op-alert error">{error}</div>}

      <div className="op-kpi-grid">
        <div className="op-kpi-card"><span className="op-kpi-label">Maintenance Jobs</span><span className="op-kpi-val">{summary.totalRecords || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Total Maintenance Cost</span><span className="op-kpi-val">{inr(summary.totalCostPaise)}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Total Downtime</span><span className="op-kpi-val">{summary.totalDowntimeHours || 0} hrs</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Preventive Schedules</span><span className="op-kpi-val">{schedules.length}</span></div>
      </div>

      <div className="op-card">
        <div className="op-card-header">
          <div className="op-tabs">
            <button className={`op-tab ${tab === "records" ? "active" : ""}`} onClick={() => setTab("records")}>
              Maintenance Logs
            </button>
            <button className={`op-tab ${tab === "schedules" ? "active" : ""}`} onClick={() => setTab("schedules")}>
              Service Schedules & Reminders
            </button>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              className="op-btn"
              onClick={() => void ownerPanelApi.exportFleetReport({ reportType: "maintenance-history", vehicleId: vehicleFilter }, "xlsx")}
            >
              Export Excel
            </button>
            {tab === "records" ? (
              <button className="op-btn primary" onClick={() => setShowForm((v) => !v)}>
                {showForm ? "Cancel" : "+ Schedule / Log Maintenance"}
              </button>
            ) : (
              <button className="op-btn primary" onClick={() => setShowSchedForm((v) => !v)}>
                {showSchedForm ? "Cancel" : "+ Add Service Schedule"}
              </button>
            )}
          </div>
        </div>

        <div className="op-filters">
          <label className="op-field">
            Vehicle
            <select value={vehicleFilter} onChange={(e) => setVehicleFilter(e.target.value)}>
              <option value="">All Vehicles</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>{v.registrationNumber} ({v.vehicleName})</option>
              ))}
            </select>
          </label>
          <label className="op-field">
            Status
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All</option>
              {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="op-field">
            Search
            <div style={{ display: "flex", gap: 6 }}>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Category, garage, invoice..." />
              <button className="op-btn" onClick={() => void load()}>Go</button>
            </div>
          </label>
        </div>
      </div>

      {showForm && (
        <form onSubmit={createRecord} className="op-card" style={{ display: "grid", gap: 12 }}>
          <h3 style={{ margin: 0 }}>New Vehicle Maintenance / Repair Log</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
            <label className="op-field">
              Vehicle *
              <select required value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}>
                {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
              </select>
            </label>
            <label className="op-field">
              Category *
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="op-field">
              Service Date *
              <input type="date" required value={form.serviceDate} onChange={(e) => setForm({ ...form, serviceDate: e.target.value })} />
            </label>
            <label className="op-field">
              Odometer (km)
              <input type="number" min={0} value={form.odometerKm} onChange={(e) => setForm({ ...form, odometerKm: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              Status
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="op-field">
              Paid By
              <select value={form.paidBy} onChange={(e) => setForm({ ...form, paidBy: e.target.value })}>
                <option value="Owner">Owner Paid</option>
                <option value="Operator">Operator Paid</option>
              </select>
            </label>
            <label className="op-field">
              Spare Parts Cost (Paise)
              <input type="number" min={0} value={form.sparePartsCostPaise} onChange={(e) => setForm({ ...form, sparePartsCostPaise: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              Labour Cost (Paise)
              <input type="number" min={0} value={form.labourCostPaise} onChange={(e) => setForm({ ...form, labourCostPaise: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              Tax (Paise)
              <input type="number" min={0} value={form.taxAmountPaise} onChange={(e) => setForm({ ...form, taxAmountPaise: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              Garage / Workshop
              <input value={form.garageName} onChange={(e) => setForm({ ...form, garageName: e.target.value })} />
            </label>
            <label className="op-field">
              Invoice #
              <input value={form.invoiceNumber} onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })} />
            </label>
            <label className="op-field">
              Downtime (Hours)
              <input type="number" min={0} value={form.downtimeHours} onChange={(e) => setForm({ ...form, downtimeHours: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              Invoice Attachment (PDF/JPG/PNG)
              <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={uploadInvoice} />
            </label>
          </div>
          <label className="op-field">
            Problem / Servicing Description *
            <input required minLength={3} value={form.problemDescription} onChange={(e) => setForm({ ...form, problemDescription: e.target.value })} />
          </label>
          <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input type="checkbox" checked={form.makesVehicleUnavailable} onChange={(e) => setForm({ ...form, makesVehicleUnavailable: e.target.checked })} />
            Mark vehicle unavailable (alerts assigned operator without auto-cancelling passenger bookings)
          </label>
          <div>
            <button className="op-btn primary" disabled={busy}>Save Maintenance Record</button>
          </div>
        </form>
      )}

      {showSchedForm && (
        <form onSubmit={createSchedule} className="op-card" style={{ display: "grid", gap: 12 }}>
          <h3 style={{ margin: 0 }}>New Preventive Maintenance Schedule</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
            <label className="op-field">
              Vehicle *
              <select required value={schedForm.vehicleId} onChange={(e) => setSchedForm({ ...schedForm, vehicleId: e.target.value })}>
                {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
              </select>
            </label>
            <label className="op-field">
              Title *
              <input required value={schedForm.title} onChange={(e) => setSchedForm({ ...schedForm, title: e.target.value })} />
            </label>
            <label className="op-field">
              Interval Days
              <input type="number" min={1} value={schedForm.intervalDays} onChange={(e) => setSchedForm({ ...schedForm, intervalDays: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              Interval km
              <input type="number" min={100} value={schedForm.intervalKm} onChange={(e) => setSchedForm({ ...schedForm, intervalKm: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              Last Service Date
              <input type="date" value={schedForm.lastServiceDate} onChange={(e) => setSchedForm({ ...schedForm, lastServiceDate: e.target.value })} />
            </label>
            <label className="op-field">
              Last Odometer (km)
              <input type="number" min={0} value={schedForm.lastServiceOdometerKm} onChange={(e) => setSchedForm({ ...schedForm, lastServiceOdometerKm: Number(e.target.value) })} />
            </label>
          </div>
          <div><button className="op-btn primary" disabled={busy}>Save Schedule</button></div>
        </form>
      )}

      <div className="op-card">
        {tab === "records" ? (
          <div className="op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Vehicle</th>
                  <th>Category & Issue</th>
                  <th>Odometer</th>
                  <th>Garage</th>
                  <th>Total Cost</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id}>
                    <td>{r.serviceDate}</td>
                    <td><strong>{r.vehicleRegistration}</strong></td>
                    <td>
                      <strong>{r.category}</strong>
                      <div style={{ fontSize: 12, color: "var(--op-muted)" }}>{r.problemDescription}</div>
                    </td>
                    <td>{r.odometerKm} km</td>
                    <td>{r.garageName || "—"}</td>
                    <td>{inr(r.totalCostPaise)}</td>
                    <td><span className={`op-badge ${r.status === "Completed" ? "success" : "warn"}`}>{r.status}</span></td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        {r.status !== "Completed" && (
                          <button
                            className="op-btn"
                            onClick={async () => {
                              await ownerPanelApi.updateMaintenance(r.id, {
                                status: "Completed",
                                actualCompletionDate: new Date().toISOString().slice(0, 10),
                              });
                              await load();
                            }}
                          >
                            Complete
                          </button>
                        )}
                        {r.invoiceAttachmentId && (
                          <button
                            className="op-btn"
                            onClick={() => void ownerPanelApi.downloadAttachment(r.invoiceAttachmentId)}
                          >
                            Invoice
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {!records.length && <tr><td colSpan={8} className="op-empty">No maintenance logs recorded yet.</td></tr>}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Title</th>
                  <th>Interval</th>
                  <th>Next Due Date</th>
                  <th>Next Due km</th>
                  <th>State</th>
                </tr>
              </thead>
              <tbody>
                {schedules.map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.vehicleRegistration}</strong></td>
                    <td>{s.title}</td>
                    <td>{s.intervalDays ? `${s.intervalDays} days` : ""} {s.intervalKm ? `/ ${s.intervalKm} km` : ""}</td>
                    <td>{s.nextDueDate || "—"}</td>
                    <td>{s.nextDueOdometerKm ?? "—"}</td>
                    <td><span className={`op-badge ${s.dueState === "Overdue" ? "danger" : s.dueState === "Due Soon" ? "warn" : "success"}`}>{s.dueState}</span></td>
                  </tr>
                ))}
                {!schedules.length && <tr><td colSpan={6} className="op-empty">No preventive schedules created yet.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
