import { useEffect, useState } from "react";
import { ownerPanelApi } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";

const EXPENSE_CATEGORIES = [
  "Fuel",
  "Maintenance",
  "Repairs",
  "Spare Parts",
  "Tyres",
  "Battery",
  "Driver Salary",
  "Staff Salary",
  "Insurance",
  "RTO Charges",
  "Road Tax",
  "Permit Fees",
  "Toll Charges",
  "FASTag",
  "Parking",
  "Vehicle EMI",
  "Loan Interest",
  "Cleaning",
  "Traffic Challan",
  "Other Expenses",
];

export function VehicleExpensesPage() {
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [data, setData] = useState<any | null>(null);
  const [paidByFilter, setPaidByFilter] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [notice, setNotice] = useState("");

  const [form, setForm] = useState({
    vehicleId: "",
    category: "Toll Charges",
    expenseType: "Operating",
    expenseDate: new Date().toISOString().slice(0, 10),
    amountPaise: 0,
    paidBy: "Owner",
    vendorDetails: "",
    invoiceNumber: "",
    notes: "",
  });

  async function load() {
    const [vRes, eRes] = await Promise.all([
      ownerPanelApi.vehicles({ limit: 100 }),
      ownerPanelApi.expenses({ paidBy: paidByFilter || undefined }),
    ]);
    const vList = vRes.data?.vehicles || [];
    setVehicles(vList);
    if (!form.vehicleId && vList[0]?.id) setForm((f) => ({ ...f, vehicleId: vList[0].id }));
    setData(eRes.data);
  }

  useEffect(() => {
    void load();
  }, [paidByFilter]);

  const s = data?.summary || {};
  const items = data?.items || [];

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {notice && <div className="op-alert success">{notice}</div>}
      <div className="op-kpi-grid">
        <div className="op-kpi-card"><span className="op-kpi-label">Total Recorded Expenses</span><span className="op-kpi-val">{inr(s.totalPaise)}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Owner Paid</span><span className="op-kpi-val">{inr(s.ownerPaidPaise)}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Operator Paid</span><span className="op-kpi-val">{inr(s.operatorPaidPaise)}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">EMI / Financing Outflows</span><span className="op-kpi-val">{inr(s.financingPaise)}</span></div>
      </div>

      <div className="op-card">
        <div className="op-card-header">
          <h2>Unified Vehicle Expense Ledger</h2>
          <div style={{ display: "flex", gap: 8 }}>
            <select value={paidByFilter} onChange={(e) => setPaidByFilter(e.target.value)}>
              <option value="">All Payers</option>
              <option value="Owner">Owner Paid</option>
              <option value="Operator">Operator Paid</option>
            </select>
            <button className="op-btn primary" onClick={() => setShowAdd((v) => !v)}>
              {showAdd ? "Cancel" : "+ Add Manual Expense"}
            </button>
          </div>
        </div>
      </div>

      {showAdd && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await ownerPanelApi.createExpense({
              ...form,
              vehicleId: form.vehicleId || null,
            });
            setNotice("Expense entry saved to shared ledger.");
            setShowAdd(false);
            await load();
          }}
          className="op-card"
          style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: 10 }}
        >
          <label className="op-field">
            Vehicle
            <select value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}>
              <option value="">General Fleet</option>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
            </select>
          </label>
          <label className="op-field">
            Category
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="op-field">
            Classification
            <select value={form.expenseType} onChange={(e) => setForm({ ...form, expenseType: e.target.value })}>
              <option value="Operating">Operating</option>
              <option value="Financing">Financing (EMI / Interest)</option>
              <option value="Capital">Capital Expenditure</option>
            </select>
          </label>
          <label className="op-field">
            Date
            <input type="date" value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} />
          </label>
          <label className="op-field">
            Amount (Paise)
            <input type="number" min={0} required value={form.amountPaise} onChange={(e) => setForm({ ...form, amountPaise: Number(e.target.value) })} />
          </label>
          <label className="op-field">
            Paid By
            <select value={form.paidBy} onChange={(e) => setForm({ ...form, paidBy: e.target.value })}>
              <option value="Owner">Owner Paid</option>
              <option value="Operator">Operator Paid</option>
            </select>
          </label>
          <button className="op-btn primary" style={{ alignSelf: "end" }}>Save Expense</button>
        </form>
      )}

      <div className="op-card op-table-wrap">
        <table className="op-table">
          <thead><tr><th>Date</th><th>Vehicle</th><th>Category</th><th>Paid By</th><th>Source</th><th>Amount</th></tr></thead>
          <tbody>
            {items.map((e: any) => (
              <tr key={e.id}>
                <td>{e.expenseDate}</td>
                <td><strong>{e.vehicleRegistration}</strong></td>
                <td>{e.category} ({e.expenseType})</td>
                <td><span className={`op-badge ${e.paidBy === "Owner" ? "info" : "neutral"}`}>{e.paidBy}</span></td>
                <td>{e.sourceModule}</td>
                <td><strong>{inr(e.amountPaise)}</strong></td>
              </tr>
            ))}
            {!items.length && <tr><td colSpan={6} className="op-empty">No expense records yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function VehicleProfitabilityPage() {
  const [preset, setPreset] = useState("thisMonth");
  const [data, setData] = useState<any | null>(null);

  useEffect(() => {
    ownerPanelApi.profitability({ preset }).then((r) => setData(r.data)).catch(() => {});
  }, [preset]);

  const s = data?.summary || {};
  const vehicles = data?.vehicles || [];

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="op-card">
        <div className="op-card-header">
          <h2>Vehicle Profitability Report (Estimated)</h2>
          <div className="op-tabs">
            {(["today", "last7", "thisMonth", "lastMonth"] as const).map((k) => (
              <button key={k} className={`op-tab ${preset === k ? "active" : ""}`} onClick={() => setPreset(k)}>{k}</button>
            ))}
          </div>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--op-muted)" }}>
          {data?.profitabilityNote || "Calculated using Phase 1 commercial agreements minus recorded owner operating expenses."}
        </div>
      </div>

      <div className="op-kpi-grid">
        <div className="op-kpi-card"><span className="op-kpi-label">Gross Ticket Revenue</span><span className="op-kpi-val">{inr(s.grossTicketRevenuePaise)}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Owner Agreement Earnings</span><span className="op-kpi-val">{inr(s.ownerEarningsPaise)}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Recorded Operating Expenses</span><span className="op-kpi-val">{inr(s.totalRecordedExpensesPaise)}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Estimated Operating Profit</span><span className="op-kpi-val">{inr(s.estimatedOperatingProfitPaise)}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Actual Received Settlements</span><span className="op-kpi-val">{inr(s.actualReceivedSettlementsPaise)}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Pending Settlements</span><span className="op-kpi-val">{inr(s.pendingSettlementsPaise)}</span></div>
      </div>

      <div className="op-card op-table-wrap">
        <table className="op-table">
          <thead>
            <tr>
              <th>Vehicle</th>
              <th>Gross Revenue</th>
              <th>Owner Earnings</th>
              <th>Fuel</th>
              <th>Maintenance</th>
              <th>Driver / Staff</th>
              <th>Insurance & Other</th>
              <th>Est. Operating Profit</th>
            </tr>
          </thead>
          <tbody>
            {vehicles.map((v: any) => (
              <tr key={v.vehicleId}>
                <td><strong>{v.registration}</strong></td>
                <td>{inr(v.grossTicketRevenuePaise)}</td>
                <td>{inr(v.ownerEarningsPaise)}</td>
                <td>{inr(v.fuelExpensesPaise)}</td>
                <td>{inr(v.maintenanceExpensesPaise)}</td>
                <td>{inr(v.driverStaffExpensesPaise)}</td>
                <td>{inr((v.insuranceExpensesPaise || 0) + (v.otherOperatingExpensesPaise || 0))}</td>
                <td style={{ fontWeight: 700, color: v.estimatedOperatingProfitPaise < 0 ? "var(--op-danger)" : "var(--op-success)" }}>
                  {inr(v.estimatedOperatingProfitPaise)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ChallansTollsPage({ mode }: { mode: "challans" | "tolls" }) {
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [challans, setChallans] = useState<any[]>([]);
  const [tolls, setTolls] = useState<any[]>([]);
  const [notice, setNotice] = useState("");
  const [cForm, setCForm] = useState({
    vehicleId: "",
    challanNumber: "",
    violationDate: new Date().toISOString().slice(0, 10),
    violationDescription: "",
    fineAmountPaise: 100000,
    paymentStatus: "Unpaid",
  });
  const [tForm, setTForm] = useState({
    vehicleId: "",
    fastagProvider: "NETC FASTag",
    maskedTagId: "TAG-XXXX",
    tollPlaza: "",
    transactionDate: new Date().toISOString().slice(0, 10),
    tollAmountPaise: 12000,
  });

  async function load() {
    const [vRes, cRes, tRes] = await Promise.all([
      ownerPanelApi.vehicles({ limit: 100 }),
      ownerPanelApi.challans(),
      ownerPanelApi.tolls(),
    ]);
    const vList = vRes.data?.vehicles || [];
    setVehicles(vList);
    if (!cForm.vehicleId && vList[0]?.id) setCForm((f) => ({ ...f, vehicleId: vList[0].id }));
    if (!tForm.vehicleId && vList[0]?.id) setTForm((f) => ({ ...f, vehicleId: vList[0].id }));
    setChallans(cRes.data?.items || []);
    setTolls(tRes.data?.items || []);
  }

  useEffect(() => {
    void load();
  }, [mode]);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {notice && <div className="op-alert success">{notice}</div>}
      <div className="op-card">
        <div className="op-card-header">
          <h2>{mode === "challans" ? "Manual Traffic Challan Tracker" : "Manual FASTag & Toll Records"}</h2>
          <a href={mode === "challans" ? "https://echallan.parivahan.gov.in/" : "https://www.npci.org.in/what-we-do/netc-fastag/product-overview"} target="_blank" rel="noreferrer" className="op-btn">
            Verified External Portal ↗
          </a>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--op-muted)" }}>
          Automated Parivahan/FASTag sync requires authorized API integration; enter verified records manually below.
        </div>
      </div>

      {mode === "challans" ? (
        <>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await ownerPanelApi.createChallan(cForm);
              setNotice("Challan saved.");
              await load();
            }}
            className="op-card"
            style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end" }}
          >
            <select required value={cForm.vehicleId} onChange={(e) => setCForm({ ...cForm, vehicleId: e.target.value })}>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
            </select>
            <input required placeholder="Challan #" value={cForm.challanNumber} onChange={(e) => setCForm({ ...cForm, challanNumber: e.target.value })} />
            <input type="date" value={cForm.violationDate} onChange={(e) => setCForm({ ...cForm, violationDate: e.target.value })} />
            <input required placeholder="Violation" value={cForm.violationDescription} onChange={(e) => setCForm({ ...cForm, violationDescription: e.target.value })} />
            <input type="number" min={0} value={cForm.fineAmountPaise} onChange={(e) => setCForm({ ...cForm, fineAmountPaise: Number(e.target.value) })} />
            <select value={cForm.paymentStatus} onChange={(e) => setCForm({ ...cForm, paymentStatus: e.target.value })}>
              <option value="Unpaid">Unpaid</option>
              <option value="Paid">Paid</option>
              <option value="Disputed">Disputed</option>
            </select>
            <button className="op-btn primary">Save Challan</button>
          </form>

          <div className="op-card op-table-wrap">
            <table className="op-table">
              <thead><tr><th>Date</th><th>Vehicle</th><th>Challan #</th><th>Violation</th><th>Fine</th><th>Status</th></tr></thead>
              <tbody>
                {challans.map((c) => (
                  <tr key={c.id}><td>{c.violationDate}</td><td>{c.vehicleRegistration}</td><td>{c.challanNumber}</td><td>{c.violationDescription}</td><td>{inr(c.fineAmountPaise)}</td><td>{c.paymentStatus}</td></tr>
                ))}
                {!challans.length && <tr><td colSpan={6} className="op-empty">No traffic challans logged.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await ownerPanelApi.createToll(tForm);
              setNotice("FASTag / toll record saved.");
              await load();
            }}
            className="op-card"
            style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end" }}
          >
            <select required value={tForm.vehicleId} onChange={(e) => setTForm({ ...tForm, vehicleId: e.target.value })}>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
            </select>
            <input placeholder="FASTag Provider" value={tForm.fastagProvider} onChange={(e) => setTForm({ ...tForm, fastagProvider: e.target.value })} />
            <input required placeholder="Toll Plaza" value={tForm.tollPlaza} onChange={(e) => setTForm({ ...tForm, tollPlaza: e.target.value })} />
            <input type="date" value={tForm.transactionDate} onChange={(e) => setTForm({ ...tForm, transactionDate: e.target.value })} />
            <input type="number" min={0} value={tForm.tollAmountPaise} onChange={(e) => setTForm({ ...tForm, tollAmountPaise: Number(e.target.value) })} />
            <button className="op-btn primary">Add Toll Record</button>
          </form>

          <div className="op-card op-table-wrap">
            <table className="op-table">
              <thead><tr><th>Date</th><th>Vehicle</th><th>Provider / Tag</th><th>Toll Plaza</th><th>Amount</th></tr></thead>
              <tbody>
                {tolls.map((t) => (
                  <tr key={t.id}><td>{t.transactionDate}</td><td>{t.vehicleRegistration}</td><td>{t.fastagProvider} ({t.maskedTagId})</td><td>{t.tollPlaza}</td><td>{inr(t.tollAmountPaise)}</td></tr>
                ))}
                {!tolls.length && <tr><td colSpan={5} className="op-empty">No toll records yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
