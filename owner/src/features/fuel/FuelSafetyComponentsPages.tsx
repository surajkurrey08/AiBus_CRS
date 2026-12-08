import { useEffect, useState } from "react";
import { ownerPanelApi } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";

const FUEL_TYPES = ["Diesel", "Petrol", "CNG", "LPG", "Electric Charging", "Hybrid", "Other"];

export function FuelManagementPage() {
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [data, setData] = useState<any | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [form, setForm] = useState({
    vehicleId: "",
    stationName: "",
    entryDateIst: new Date().toISOString().slice(0, 10),
    fuelType: "Diesel",
    quantity: 20,
    unit: "L",
    unitPricePaise: 9400,
    odometerKm: 12000,
    fullTank: true,
    paidBy: "Owner",
    receiptNumber: "",
  });

  async function load() {
    setError("");
    try {
      const [vRes, fRes] = await Promise.all([
        ownerPanelApi.vehicles({ limit: 100 }),
        ownerPanelApi.fuelList(),
      ]);
      const vList = vRes.data?.vehicles || [];
      setVehicles(vList);
      if (!form.vehicleId && vList[0]?.id) setForm((f) => ({ ...f, vehicleId: vList[0].id }));
      setData(fRes.data);
    } catch (e: any) {
      setError(e?.message || "Failed to load fuel records");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const summary = data?.summary || {};
  const items = data?.items || [];

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {notice && <div className="op-alert success">{notice}</div>}
      {error && <div className="op-alert error">{error}</div>}

      <div className="op-kpi-grid">
        <div className="op-kpi-card"><span className="op-kpi-label">Total Fuel Entries</span><span className="op-kpi-val">{summary.totalEntries || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Total Fuel Quantity</span><span className="op-kpi-val">{summary.totalQuantity || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Total Fuel Spend</span><span className="op-kpi-val">{inr(summary.totalCostPaise)}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Flagged Anomalies</span><span className="op-kpi-val">{summary.flaggedCount || 0}</span></div>
      </div>

      <div className="op-card">
        <div className="op-card-header">
          <h2>Fuel & EV Charging Log</h2>
          <button className="op-btn primary" onClick={() => setShowAdd((v) => !v)}>
            {showAdd ? "Cancel" : "+ Add Fuel / Charging Entry"}
          </button>
        </div>
      </div>

      {showAdd && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await ownerPanelApi.createFuel(form);
              setNotice("Fuel entry logged.");
              setShowAdd(false);
              await load();
            } catch (err: any) {
              setError(err?.message || "Failed to record fuel");
            }
          }}
          className="op-card"
          style={{ display: "grid", gap: 10 }}
        >
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: 10 }}>
            <label className="op-field">
              Vehicle *
              <select required value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}>
                {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
              </select>
            </label>
            <label className="op-field">
              Fuel Type
              <select value={form.fuelType} onChange={(e) => setForm({ ...form, fuelType: e.target.value })}>
                {FUEL_TYPES.map((ft) => <option key={ft} value={ft}>{ft}</option>)}
              </select>
            </label>
            <label className="op-field">
              Quantity
              <input type="number" step="0.01" min={0.1} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              Unit
              <select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
                <option value="L">Litres (L)</option>
                <option value="kg">Kilograms (kg)</option>
                <option value="kWh">Kilowatt-hours (kWh)</option>
              </select>
            </label>
            <label className="op-field">
              Unit Price (Paise)
              <input type="number" min={0} value={form.unitPricePaise} onChange={(e) => setForm({ ...form, unitPricePaise: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              Odometer (km)
              <input type="number" min={0} value={form.odometerKm} onChange={(e) => setForm({ ...form, odometerKm: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              Station
              <input value={form.stationName} onChange={(e) => setForm({ ...form, stationName: e.target.value })} />
            </label>
            <label className="op-field">
              Receipt #
              <input value={form.receiptNumber} onChange={(e) => setForm({ ...form, receiptNumber: e.target.value })} />
            </label>
          </div>
          <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input type="checkbox" checked={form.fullTank} onChange={(e) => setForm({ ...form, fullTank: e.target.checked })} />
            Full Tank / Full Charge (required for reliable mileage calculation)
          </label>
          <div><button className="op-btn primary">Save Fuel Entry</button></div>
        </form>
      )}

      {Boolean((summary.byVehicle || []).length) && (
        <div className="op-card">
          <div className="op-card-header"><h3>Vehicle-wise Fuel Efficiency (Based on Verified Full-Tank Progressions)</h3></div>
          <div className="op-table-wrap">
            <table className="op-table">
              <thead><tr><th>Vehicle</th><th>Entries</th><th>Quantity</th><th>Measured Distance</th><th>Avg Mileage</th><th>Cost / km</th><th>Total Spend</th></tr></thead>
              <tbody>
                {summary.byVehicle.map((v: any) => (
                  <tr key={v.vehicleId}>
                    <td><strong>{v.registration}</strong></td>
                    <td>{v.entries}</td>
                    <td>{v.totalQuantity} {v.unit}</td>
                    <td>{v.distanceKm !== null ? `${v.distanceKm} km` : "Insufficient full-tank data"}</td>
                    <td>{v.mileage !== null ? `${v.mileage} km/${v.unit}` : "—"}</td>
                    <td>{v.costPerKmPaise !== null ? inr(v.costPerKmPaise) : "—"}</td>
                    <td>{inr(v.totalCostPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="op-card op-table-wrap">
        <table className="op-table">
          <thead><tr><th>Date</th><th>Vehicle</th><th>Type / Qty</th><th>Odometer</th><th>Total Cost</th><th>Anomaly Check</th></tr></thead>
          <tbody>
            {items.map((r: any) => (
              <tr key={r.id}>
                <td>{r.entryDateIst}</td>
                <td><strong>{r.vehicleRegistration}</strong></td>
                <td>{r.fuelType}: {r.quantity} {r.unit}</td>
                <td>{r.odometerKm} km</td>
                <td>{inr(r.totalCostPaise)}</td>
                <td>
                  {r.anomalyFlagged ? (
                    <span className="op-badge danger">{r.anomalyReason || "Flagged"}</span>
                  ) : (
                    <span className="op-badge success">Verified Reading</span>
                  )}
                </td>
              </tr>
            ))}
            {!items.length && <tr><td colSpan={6} className="op-empty">No fuel entries logged yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function TyreBatteryPage() {
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [tyres, setTyres] = useState<any[]>([]);
  const [batteries, setBatteries] = useState<any[]>([]);
  const [notice, setNotice] = useState("");

  const [tyreForm, setTyreForm] = useState({
    vehicleId: "",
    brand: "",
    size: "195/55 R16",
    serialNumber: "",
    installationPosition: "Front Left",
    installationDate: new Date().toISOString().slice(0, 10),
    purchaseCostPaise: 0,
    condition: "Good",
  });

  const [batForm, setBatForm] = useState({
    vehicleId: "",
    batteryType: "Lead-Acid",
    brand: "",
    serialNumber: "",
    installationDate: new Date().toISOString().slice(0, 10),
    warrantyExpiryDate: "",
    purchaseCostPaise: 0,
    condition: "Good",
  });

  async function load() {
    const [vRes, tbRes] = await Promise.all([
      ownerPanelApi.vehicles({ limit: 100 }),
      ownerPanelApi.tyresAndBatteries(),
    ]);
    const vList = vRes.data?.vehicles || [];
    setVehicles(vList);
    if (!tyreForm.vehicleId && vList[0]?.id) setTyreForm((f) => ({ ...f, vehicleId: vList[0].id }));
    if (!batForm.vehicleId && vList[0]?.id) setBatForm((f) => ({ ...f, vehicleId: vList[0].id }));
    setTyres(tbRes.data?.tyres || []);
    setBatteries(tbRes.data?.batteries || []);
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {notice && <div className="op-alert success">{notice}</div>}
      <div className="op-charts-grid">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await ownerPanelApi.createTyre(tyreForm);
            setNotice("Tyre recorded.");
            await load();
          }}
          className="op-card"
          style={{ display: "grid", gap: 10 }}
        >
          <h3 style={{ margin: 0 }}>Add Tyre Record</h3>
          <select required value={tyreForm.vehicleId} onChange={(e) => setTyreForm({ ...tyreForm, vehicleId: e.target.value })}>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
          </select>
          <input required placeholder="Brand (MRF / Apollo)" value={tyreForm.brand} onChange={(e) => setTyreForm({ ...tyreForm, brand: e.target.value })} />
          <input required placeholder="Serial Number" value={tyreForm.serialNumber} onChange={(e) => setTyreForm({ ...tyreForm, serialNumber: e.target.value })} />
          <input required placeholder="Position (Front Left / Rear Right)" value={tyreForm.installationPosition} onChange={(e) => setTyreForm({ ...tyreForm, installationPosition: e.target.value })} />
          <button className="op-btn primary">Save Tyre</button>
        </form>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await ownerPanelApi.createBattery({
              ...batForm,
              warrantyExpiryDate: batForm.warrantyExpiryDate || null,
            });
            setNotice("Battery recorded.");
            await load();
          }}
          className="op-card"
          style={{ display: "grid", gap: 10 }}
        >
          <h3 style={{ margin: 0 }}>Add Battery Record</h3>
          <select required value={batForm.vehicleId} onChange={(e) => setBatForm({ ...batForm, vehicleId: e.target.value })}>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
          </select>
          <input required placeholder="Brand (Exide / Amaron)" value={batForm.brand} onChange={(e) => setBatForm({ ...batForm, brand: e.target.value })} />
          <input required placeholder="Serial Number" value={batForm.serialNumber} onChange={(e) => setBatForm({ ...batForm, serialNumber: e.target.value })} />
          <input type="date" value={batForm.warrantyExpiryDate} onChange={(e) => setBatForm({ ...batForm, warrantyExpiryDate: e.target.value })} />
          <button className="op-btn primary">Save Battery</button>
        </form>
      </div>

      <div className="op-card op-table-wrap">
        <h3>Tyres ({tyres.length})</h3>
        <table className="op-table">
          <thead><tr><th>Vehicle</th><th>Brand / Size</th><th>Serial #</th><th>Position</th><th>Condition</th></tr></thead>
          <tbody>
            {tyres.map((t) => (
              <tr key={t.id}><td>{t.vehicleRegistration}</td><td>{t.brand} ({t.size})</td><td>{t.serialNumber}</td><td>{t.installationPosition}</td><td>{t.condition}</td></tr>
            ))}
            {!tyres.length && <tr><td colSpan={5} className="op-empty">No tyre records yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="op-card op-table-wrap">
        <h3>Batteries ({batteries.length})</h3>
        <table className="op-table">
          <thead><tr><th>Vehicle</th><th>Type / Brand</th><th>Serial #</th><th>Warranty Expiry</th><th>Condition</th></tr></thead>
          <tbody>
            {batteries.map((b) => (
              <tr key={b.id}><td>{b.vehicleRegistration}</td><td>{b.batteryType} {b.brand}</td><td>{b.serialNumber}</td><td>{b.warrantyExpiryDate || "—"}</td><td>{b.condition}</td></tr>
            ))}
            {!batteries.length && <tr><td colSpan={5} className="op-empty">No battery records yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const DEFAULT_CHECKLIST = [
  "Brakes",
  "Tyres",
  "Headlights",
  "Engine Oil",
  "Battery",
  "Seat Belts",
  "Fire Extinguisher",
  "First Aid Kit",
];

export function SafetyInspectionsPage() {
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [vehicleId, setVehicleId] = useState("");
  const [overallResult, setOverallResult] = useState("Passed");
  const [severity, setSeverity] = useState("None");
  const [defects, setDefects] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const [vRes, iRes] = await Promise.all([
      ownerPanelApi.vehicles({ limit: 100 }),
      ownerPanelApi.inspections(),
    ]);
    const vList = vRes.data?.vehicles || [];
    setVehicles(vList);
    if (!vehicleId && vList[0]?.id) setVehicleId(vList[0].id);
    setItems(iRes.data?.items || []);
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {notice && <div className="op-alert success">{notice}</div>}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await ownerPanelApi.createInspection({
            vehicleId,
            inspectionType: "Pre-Trip",
            overallResult,
            severity,
            defectsIdentified: defects || undefined,
            checklistResults: DEFAULT_CHECKLIST.map((c) => ({
              category: c,
              result: overallResult === "Failed" ? "Failed" : "Passed",
            })),
          });
          setNotice("Safety inspection logged. Critical issues automatically flag dispatch hold.");
          setDefects("");
          await load();
        }}
        className="op-card"
        style={{ display: "grid", gap: 10 }}
      >
        <h2 style={{ margin: 0 }}>Pre-Trip & Daily Safety Inspection</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
          <label className="op-field">
            Vehicle *
            <select required value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
            </select>
          </label>
          <label className="op-field">
            Result
            <select value={overallResult} onChange={(e) => setOverallResult(e.target.value)}>
              <option value="Passed">Passed</option>
              <option value="Attention Required">Attention Required</option>
              <option value="Failed">Failed</option>
            </select>
          </label>
          <label className="op-field">
            Severity
            <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="None">None</option>
              <option value="Low">Low</option>
              <option value="Medium">Medium</option>
              <option value="High">High</option>
              <option value="Critical">Critical (Blocks Dispatch)</option>
            </select>
          </label>
          <label className="op-field">
            Defects / Notes
            <input value={defects} onChange={(e) => setDefects(e.target.value)} placeholder="Brake pad wear, headlamp..." />
          </label>
        </div>
        <div><button className="op-btn primary">Submit Inspection</button></div>
      </form>

      <div className="op-card op-table-wrap">
        <table className="op-table">
          <thead><tr><th>Date</th><th>Vehicle</th><th>Result</th><th>Severity</th><th>Dispatch Status</th><th>Defects</th></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td>{i.inspectionDateIst}</td>
                <td><strong>{i.vehicleRegistration}</strong></td>
                <td>{i.overallResult}</td>
                <td>{i.severity}</td>
                <td>
                  <span className={`op-badge ${i.dispatchBlocked ? "danger" : "success"}`}>
                    {i.dispatchBlocked ? "DISPATCH BLOCKED" : "Cleared"}
                  </span>
                </td>
                <td>{i.defectsIdentified || "None"}</td>
              </tr>
            ))}
            {!items.length && <tr><td colSpan={6} className="op-empty">No inspections recorded yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
