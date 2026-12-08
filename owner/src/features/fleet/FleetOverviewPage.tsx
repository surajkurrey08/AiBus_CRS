import { useEffect, useState } from "react";
import { ownerPanelApi } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";

function SimpleMetricBars({
  items,
  labelKey,
  valueKey,
  format = "inr",
}: {
  items: any[];
  labelKey: string;
  valueKey: string;
  format?: "inr" | "int" | "hours";
}) {
  if (!items?.length) return <p className="op-empty">No records in selected period.</p>;
  const maxVal = Math.max(1, ...items.map((i) => Math.abs(Number(i[valueKey] || 0))));
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {items.slice(0, 8).map((item, idx) => {
        const val = Number(item[valueKey] || 0);
        const pct = Math.max(3, Math.round((Math.abs(val) / maxVal) * 100));
        const text =
          format === "inr" ? inr(val) : format === "hours" ? `${val} hrs` : String(val);
        return (
          <div key={idx} style={{ display: "grid", gap: 4 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
              <span style={{ fontWeight: 600 }}>{item[labelKey]}</span>
              <span style={{ fontWeight: 700, color: val < 0 ? "var(--op-danger)" : "var(--op-navy)" }}>
                {text}
              </span>
            </div>
            <div style={{ height: 8, background: "#eef2f6", borderRadius: 999, overflow: "hidden" }}>
              <div
                style={{
                  width: `${pct}%`,
                  height: "100%",
                  background: val < 0 ? "var(--op-danger)" : "var(--op-navy)",
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function FleetOverviewPage() {
  const [preset, setPreset] = useState("thisMonth");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState("");

  async function load() {
    setError("");
    try {
      const res = await ownerPanelApi.fleetOverview({
        preset,
        ...(preset === "custom" && from && to ? { from, to } : {}),
      });
      setData(res.data);
    } catch (e: any) {
      setError(e?.message || "Failed to load fleet overview");
    }
  }

  useEffect(() => {
    if (preset === "custom" && (!from || !to)) return;
    void load();
  }, [preset, from, to]);

  const k = data?.kpis || {};
  const c = data?.charts || {};

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {error && <div className="op-alert error">{error}</div>}
      <div className="op-card">
        <div className="op-filters">
          <div className="op-tabs">
            {(
              [
                ["today", "Today"],
                ["yesterday", "Yesterday"],
                ["last7", "Last 7 Days"],
                ["thisMonth", "This Month"],
                ["lastMonth", "Last Month"],
                ["custom", "Custom Range"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`op-tab ${preset === key ? "active" : ""}`}
                onClick={() => setPreset(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {preset === "custom" && (
            <>
              <label className="op-field">
                From
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label className="op-field">
                To
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </label>
            </>
          )}
          <button className="op-btn" onClick={() => void load()}>Refresh</button>
        </div>
      </div>

      <div className="op-kpi-grid">
        <div className="op-kpi-card"><span className="op-kpi-label">Total Fleet Vehicles</span><span className="op-kpi-val">{k.totalFleetVehicles || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Active Vehicles</span><span className="op-kpi-val">{k.activeVehicles || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Available Vehicles</span><span className="op-kpi-val">{k.availableVehicles || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Under Maintenance</span><span className="op-kpi-val">{k.underMaintenanceVehicles || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Under Repair</span><span className="op-kpi-val">{k.underRepairVehicles || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Breakdown</span><span className="op-kpi-val">{k.breakdownVehicles || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Docs Expiring Soon</span><span className="op-kpi-val">{k.documentsExpiringSoon || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Expired Documents</span><span className="op-kpi-val">{k.expiredDocuments || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Upcoming Services</span><span className="op-kpi-val">{k.upcomingServices || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Maintenance Expenses</span><span className="op-kpi-val">{inr(k.totalMaintenanceExpensesPaise)}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Fuel Expenses</span><span className="op-kpi-val">{inr(k.totalFuelExpensesPaise)}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Total Drivers & Staff</span><span className="op-kpi-val">{k.totalDrivers || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Available Drivers</span><span className="op-kpi-val">{k.availableDrivers || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Expiring Licences</span><span className="op-kpi-val">{k.driversWithExpiringLicences || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Total Operating Expenses</span><span className="op-kpi-val">{inr(k.totalOperatingExpensesPaise)}</span></div>
      </div>

      <div className="op-charts-grid">
        <div className="op-card">
          <div className="op-card-header"><h3>Monthly Maintenance Expenses</h3></div>
          <SimpleMetricBars items={c.monthlyMaintenanceExpenses || []} labelKey="month" valueKey="costPaise" format="inr" />
        </div>
        <div className="op-card">
          <div className="op-card-header"><h3>Vehicle-wise Maintenance Costs</h3></div>
          <SimpleMetricBars items={c.vehicleWiseMaintenanceCosts || []} labelKey="registration" valueKey="costPaise" format="inr" />
        </div>
        <div className="op-card">
          <div className="op-card-header"><h3>Fuel Consumption Trends</h3></div>
          <SimpleMetricBars items={c.fuelConsumptionTrends || []} labelKey="month" valueKey="costPaise" format="inr" />
        </div>
        <div className="op-card">
          <div className="op-card-header"><h3>Fleet Availability</h3></div>
          <SimpleMetricBars items={c.fleetAvailability || []} labelKey="status" valueKey="count" format="int" />
        </div>
        <div className="op-card">
          <div className="op-card-header"><h3>Vehicle Downtime (Hours)</h3></div>
          <SimpleMetricBars items={c.vehicleDowntime || []} labelKey="registration" valueKey="downtimeHours" format="hours" />
        </div>
        <div className="op-card">
          <div className="op-card-header"><h3>Document Compliance Status</h3></div>
          <SimpleMetricBars items={c.documentComplianceStatus || []} labelKey="status" valueKey="count" format="int" />
        </div>
      </div>

      <div className="op-card">
        <div className="op-card-header"><h3>Vehicle-wise Estimated Operating Profitability</h3></div>
        <div className="op-table-wrap">
          <table className="op-table">
            <thead>
              <tr>
                <th>Vehicle</th>
                <th>Owner Earnings</th>
                <th>Recorded Expenses</th>
                <th>Estimated Operating Profit</th>
              </tr>
            </thead>
            <tbody>
              {(c.vehicleWiseProfitability || []).map((v: any) => (
                <tr key={v.vehicleId}>
                  <td><strong>{v.registration}</strong></td>
                  <td>{inr(v.earningsPaise)}</td>
                  <td>{inr(v.expensesPaise)}</td>
                  <td style={{ fontWeight: 700, color: v.estimatedProfitPaise < 0 ? "var(--op-danger)" : "var(--op-success)" }}>
                    {inr(v.estimatedProfitPaise)}
                  </td>
                </tr>
              ))}
              {!(c.vehicleWiseProfitability || []).length && (
                <tr><td colSpan={4} className="op-empty">No vehicles found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
