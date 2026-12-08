import { useEffect, useState } from "react";
import { ownerPanelApi, ownerPhase3Api } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";

const ROLES = [
  "Driver",
  "Assistant Driver",
  "Conductor",
  "Cleaner",
  "Fleet Manager",
  "Mechanic",
  "Accountant",
  "Other",
];

const AVAILABILITY = ["Available", "Assigned", "On Trip", "On Leave", "Inactive"];

export function DriversStaffPage() {
  const [tab, setTab] = useState<"staff" | "assignments" | "attendance" | "salary">("staff");
  const [drivers, setDrivers] = useState<any[]>([]);
  const [expiringLicences, setExpiringLicences] = useState(0);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [salaries, setSalaries] = useState<any[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [staffForm, setStaffForm] = useState({
    role: "Driver",
    fullName: "",
    contactNumber: "",
    licenceNumber: "",
    licenceCategory: "LMV-TR",
    licenceExpiryDate: "",
    badgeNumber: "",
    badgeExpiryDate: "",
    salaryType: "Monthly",
    salaryAmountPaise: 1500000,
    availabilityStatus: "Available",
  });

  const [assignForm, setAssignForm] = useState({
    driverId: "",
    vehicleId: "",
    startDate: new Date().toISOString().slice(0, 10),
    endDate: "",
    dutyShift: "Day",
    status: "Active",
  });

  const [attForm, setAttForm] = useState({
    staffId: "",
    attendanceDate: new Date().toISOString().slice(0, 10),
    status: "Present",
    shiftHours: 8,
  });

  const [salForm, setSalForm] = useState({
    staffId: "",
    salaryMonth: new Date().toISOString().slice(0, 7),
    baseAmountPaise: 1500000,
    allowancesPaise: 0,
    deductionsPaise: 0,
    paidPaise: 1500000,
    paidBy: "Owner",
    referenceNumber: "",
  });

  async function load() {
    setError("");
    try {
      const [dRes, vRes, aRes, attRes, salRes] = await Promise.all([
        ownerPanelApi.driversList(),
        ownerPanelApi.vehicles({ limit: 100 }),
        ownerPanelApi.driverAssignments(),
        ownerPanelApi.staffAttendance(),
        ownerPanelApi.staffSalary(),
      ]);
      const dList = dRes.data?.items || [];
      const vList = vRes.data?.vehicles || [];
      setDrivers(dList);
      setExpiringLicences(dRes.data?.expiringLicencesCount || 0);
      setVehicles(vList);
      setAssignments(aRes.data?.items || []);
      setAttendance(attRes.data?.items || []);
      setSalaries(salRes.data?.items || []);

      if (!assignForm.driverId && dList[0]?.id) setAssignForm((f) => ({ ...f, driverId: dList[0].id }));
      if (!assignForm.vehicleId && vList[0]?.id) setAssignForm((f) => ({ ...f, vehicleId: vList[0].id }));
      if (!attForm.staffId && dList[0]?.id) setAttForm((f) => ({ ...f, staffId: dList[0].id }));
      if (!salForm.staffId && dList[0]?.id) setSalForm((f) => ({ ...f, staffId: dList[0].id }));
    } catch (e: any) {
      setError(e?.message || "Failed to load drivers & staff");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {notice && <div className="op-alert success">{notice}</div>}
      {error && <div className="op-alert error">{error}</div>}

      <div className="op-kpi-grid">
        <div className="op-kpi-card"><span className="op-kpi-label">Total Staff</span><span className="op-kpi-val">{drivers.length}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Available Drivers</span><span className="op-kpi-val">{drivers.filter((d) => d.availabilityStatus === "Available").length}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Expiring / Expired Licences</span><span className="op-kpi-val">{expiringLicences}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Active Duty Assignments</span><span className="op-kpi-val">{assignments.filter((a) => a.status === "Active").length}</span></div>
      </div>

      <div className="op-card">
        <div className="op-card-header">
          <div className="op-tabs">
            <button className={`op-tab ${tab === "staff" ? "active" : ""}`} onClick={() => setTab("staff")}>Profiles</button>
            <button className={`op-tab ${tab === "assignments" ? "active" : ""}`} onClick={() => setTab("assignments")}>Duty Assignments</button>
            <button className={`op-tab ${tab === "attendance" ? "active" : ""}`} onClick={() => setTab("attendance")}>Attendance & Leave</button>
            <button className={`op-tab ${tab === "salary" ? "active" : ""}`} onClick={() => setTab("salary")}>Salary Ledger (Manual)</button>
          </div>
          {tab === "staff" && (
            <button className="op-btn primary" onClick={() => setShowAdd((v) => !v)}>
              {showAdd ? "Cancel" : "+ Register Driver / Staff"}
            </button>
          )}
        </div>
      </div>

      {showAdd && tab === "staff" && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            try {
              await ownerPanelApi.createDriver({
                ...staffForm,
                licenceExpiryDate: staffForm.licenceExpiryDate || null,
                badgeExpiryDate: staffForm.badgeExpiryDate || null,
              });
              setNotice("Driver / staff profile registered.");
              setShowAdd(false);
              await load();
            } catch (err: any) {
              setError(err?.message || "Failed to create profile");
            }
          }}
          className="op-card"
          style={{ display: "grid", gap: 10 }}
        >
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
            <label className="op-field">
              Role *
              <select value={staffForm.role} onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })}>
                {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label className="op-field">
              Full Name *
              <input required value={staffForm.fullName} onChange={(e) => setStaffForm({ ...staffForm, fullName: e.target.value })} />
            </label>
            <label className="op-field">
              Contact Number *
              <input required value={staffForm.contactNumber} onChange={(e) => setStaffForm({ ...staffForm, contactNumber: e.target.value })} />
            </label>
            <label className="op-field">
              Driving Licence #
              <input value={staffForm.licenceNumber} onChange={(e) => setStaffForm({ ...staffForm, licenceNumber: e.target.value })} />
            </label>
            <label className="op-field">
              Licence Expiry Date
              <input type="date" value={staffForm.licenceExpiryDate} onChange={(e) => setStaffForm({ ...staffForm, licenceExpiryDate: e.target.value })} />
            </label>
            <label className="op-field">
              Badge Expiry Date
              <input type="date" value={staffForm.badgeExpiryDate} onChange={(e) => setStaffForm({ ...staffForm, badgeExpiryDate: e.target.value })} />
            </label>
            <label className="op-field">
              Salary (Paise)
              <input type="number" min={0} value={staffForm.salaryAmountPaise} onChange={(e) => setStaffForm({ ...staffForm, salaryAmountPaise: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              Availability
              <select value={staffForm.availabilityStatus} onChange={(e) => setStaffForm({ ...staffForm, availabilityStatus: e.target.value })}>
                {AVAILABILITY.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
          </div>
          <div><button className="op-btn primary">Register Staff</button></div>
        </form>
      )}

      {tab === "staff" && (
        <div className="op-card">
          <div className="op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Name / Role</th>
                  <th>Phone</th>
                  <th>Licence # / Expiry</th>
                  <th>Assigned Vehicle</th>
                  <th>Availability</th>
                  <th>Verification</th>
                  <th>Portal Access</th>
                </tr>
              </thead>
              <tbody>
                {drivers.map((d) => (
                  <tr key={d.id}>
                    <td><strong>{d.fullName}</strong><div style={{ fontSize: 11.5, color: "var(--op-muted)" }}>{d.role}</div></td>
                    <td>{d.contactNumber}</td>
                    <td>
                      {d.licenceNumber || "—"}
                      <div style={{ fontSize: 11.5, color: ["Expired", "Expiring Soon"].includes(d.licenceAlert) ? "var(--op-danger)" : "var(--op-muted)" }}>
                        {d.licenceExpiryDate || "No expiry"} ({d.licenceAlert})
                      </div>
                    </td>
                    <td>{d.assignedVehicleRegistration || "Unassigned"}</td>
                    <td><span className="op-badge info">{d.availabilityStatus}</span></td>
                    <td><span className={`op-badge ${d.verificationStatus === "Verified" ? "success" : "warn"}`}>{d.verificationStatus}</span></td>
                    <td>
                      <button
                        type="button"
                        className="op-btn"
                        onClick={async () => {
                          const p = window.prompt(`Set 4-16 digit Driver Portal PIN for ${d.fullName}:`, "1234");
                          if (!p) return;
                          await ownerPhase3Api.configureDriverPortalAccess(d.id, { enabled: true, pin: p });
                          setNotice(`Driver Portal access enabled for ${d.fullName}.`);
                          await load();
                        }}
                      >
                        {d.portalEnabled ? "Reset PIN" : "Enable Portal"}
                      </button>
                    </td>
                  </tr>
                ))}
                {!drivers.length && <tr><td colSpan={7} className="op-empty">No drivers or staff registered yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "assignments" && (
        <div style={{ display: "grid", gap: 14 }}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError("");
              setNotice("");
              try {
                await ownerPanelApi.createDriverAssignment({
                  ...assignForm,
                  endDate: assignForm.endDate || null,
                });
                setNotice("Duty assignment saved.");
                await load();
              } catch (err: any) {
                setError(err?.message || "Assignment conflict or invalid dates");
              }
            }}
            className="op-card"
            style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end" }}
          >
            <label className="op-field">
              Staff Member
              <select required value={assignForm.driverId} onChange={(e) => setAssignForm({ ...assignForm, driverId: e.target.value })}>
                {drivers.map((d) => <option key={d.id} value={d.id}>{d.fullName} ({d.role})</option>)}
              </select>
            </label>
            <label className="op-field">
              Vehicle
              <select required value={assignForm.vehicleId} onChange={(e) => setAssignForm({ ...assignForm, vehicleId: e.target.value })}>
                {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
              </select>
            </label>
            <label className="op-field">
              Start Date
              <input type="date" required value={assignForm.startDate} onChange={(e) => setAssignForm({ ...assignForm, startDate: e.target.value })} />
            </label>
            <label className="op-field">
              End Date
              <input type="date" value={assignForm.endDate} onChange={(e) => setAssignForm({ ...assignForm, endDate: e.target.value })} />
            </label>
            <button className="op-btn primary">Assign Staff</button>
          </form>

          <div className="op-card op-table-wrap">
            <table className="op-table">
              <thead><tr><th>Staff</th><th>Vehicle</th><th>Start</th><th>End</th><th>Status</th></tr></thead>
              <tbody>
                {assignments.map((a) => (
                  <tr key={a.id}>
                    <td><strong>{a.driverName}</strong> ({a.driverRole})</td>
                    <td>{a.vehicleRegistration}</td>
                    <td>{a.startDate}</td>
                    <td>{a.endDate || "Ongoing"}</td>
                    <td>{a.status}</td>
                  </tr>
                ))}
                {!assignments.length && <tr><td colSpan={5} className="op-empty">No duty assignments recorded.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "attendance" && (
        <div style={{ display: "grid", gap: 14 }}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await ownerPanelApi.recordAttendance(attForm);
              setNotice("Attendance recorded.");
              await load();
            }}
            className="op-card"
            style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end" }}
          >
            <label className="op-field">
              Staff
              <select required value={attForm.staffId} onChange={(e) => setAttForm({ ...attForm, staffId: e.target.value })}>
                {drivers.map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}
              </select>
            </label>
            <label className="op-field">
              Date
              <input type="date" value={attForm.attendanceDate} onChange={(e) => setAttForm({ ...attForm, attendanceDate: e.target.value })} />
            </label>
            <label className="op-field">
              Status
              <select value={attForm.status} onChange={(e) => setAttForm({ ...attForm, status: e.target.value })}>
                {["Present", "Absent", "Half Day", "On Leave", "Off Duty"].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <button className="op-btn primary">Record Attendance</button>
          </form>

          <div className="op-card op-table-wrap">
            <table className="op-table">
              <thead><tr><th>Date</th><th>Staff</th><th>Role</th><th>Status</th><th>Hours</th></tr></thead>
              <tbody>
                {attendance.map((r) => (
                  <tr key={r.id}><td>{r.attendanceDate}</td><td>{r.staffName}</td><td>{r.staffRole}</td><td>{r.status}</td><td>{r.shiftHours}</td></tr>
                ))}
                {!attendance.length && <tr><td colSpan={5} className="op-empty">No attendance logs yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "salary" && (
        <div style={{ display: "grid", gap: 14 }}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await ownerPanelApi.createSalary(salForm);
              setNotice("Manual salary record logged (no automatic transfer performed).");
              await load();
            }}
            className="op-card"
            style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end" }}
          >
            <label className="op-field">
              Staff
              <select required value={salForm.staffId} onChange={(e) => setSalForm({ ...salForm, staffId: e.target.value })}>
                {drivers.map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}
              </select>
            </label>
            <label className="op-field">
              Month
              <input type="month" value={salForm.salaryMonth} onChange={(e) => setSalForm({ ...salForm, salaryMonth: e.target.value })} />
            </label>
            <label className="op-field">
              Base (Paise)
              <input type="number" min={0} value={salForm.baseAmountPaise} onChange={(e) => setSalForm({ ...salForm, baseAmountPaise: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              Paid Amount (Paise)
              <input type="number" min={0} value={salForm.paidPaise} onChange={(e) => setSalForm({ ...salForm, paidPaise: Number(e.target.value) })} />
            </label>
            <button className="op-btn primary">Record Manual Salary</button>
          </form>

          <div className="op-card op-table-wrap">
            <table className="op-table">
              <thead><tr><th>Month</th><th>Staff</th><th>Net Payable</th><th>Paid</th><th>Status</th></tr></thead>
              <tbody>
                {salaries.map((s) => (
                  <tr key={s.id}><td>{s.salaryMonth}</td><td>{s.staffName}</td><td>{inr(s.netPayablePaise)}</td><td>{inr(s.paidPaise)}</td><td>{s.paymentStatus}</td></tr>
                ))}
                {!salaries.length && <tr><td colSpan={5} className="op-empty">No salary records yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
