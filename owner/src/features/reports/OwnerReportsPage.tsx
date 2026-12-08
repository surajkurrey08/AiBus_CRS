import { useEffect, useState } from "react";
import { ownerPanelApi, ownerPhase3Api } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";

const PHASE3_REPORT_IDS = new Set([
  "location-history",
  "emergency-incidents",
  "sos-history",
  "vehicle-breakdown",
  "mechanic-assistance",
  "towing-assistance",
  "replacement-vehicles",
  "passenger-transfers",
  "accident-history",
  "insurance-claims",
  "vehicle-downtime",
  "emergency-expenses",
  "response-times",
  "resolution-times",
  "provider-performance",
]);

const PHASE1_REPORT_IDS = new Set([
  "daily-booking",
  "monthly-booking",
  "historical-booking",
  "vehicle-sales",
  "operator-revenue",
  "route-revenue",
  "cancellation",
  "refund",
  "payment",
  "settlement",
  "occupancy",
]);

const REPORT_TYPES = [
  { id: "daily-booking", label: "Daily Booking Report" },
  { id: "monthly-booking", label: "Monthly Booking Report" },
  { id: "historical-booking", label: "Historical Booking Report" },
  { id: "vehicle-sales", label: "Vehicle-wise Sales Report" },
  { id: "operator-revenue", label: "Operator-wise Revenue Report" },
  { id: "route-revenue", label: "Route-wise Revenue Report" },
  { id: "cancellation", label: "Cancellation Report" },
  { id: "refund", label: "Refund Report" },
  { id: "payment", label: "Payment Report" },
  { id: "settlement", label: "Settlement Report" },
  { id: "occupancy", label: "Vehicle Utilization / Occupancy Report" },
  { id: "fleet-overview", label: "Fleet Overview Report" },
  { id: "maintenance-history", label: "Maintenance History Report" },
  { id: "upcoming-service", label: "Upcoming Service Report" },
  { id: "document-compliance", label: "Vehicle Document Compliance Report" },
  { id: "document-expiry", label: "Document Expiry Report" },
  { id: "insurance-renewal", label: "Insurance Renewal Report" },
  { id: "driver-attendance", label: "Driver Attendance Report" },
  { id: "driver-salary", label: "Driver Salary Report" },
  { id: "driver-licence-expiry", label: "Driver Licence Expiry Report" },
  { id: "fuel-consumption", label: "Fuel Consumption Report" },
  { id: "vehicle-mileage", label: "Vehicle Mileage Report" },
  { id: "tyre-battery", label: "Tyre and Battery Report" },
  { id: "safety-inspection", label: "Safety Inspection Report" },
  { id: "vehicle-expense", label: "Vehicle Expense Report" },
  { id: "vehicle-profitability", label: "Vehicle Profitability Report" },
  { id: "challan-toll", label: "Challan and Toll Report" },
  { id: "location-history", label: "Vehicle Location History Report" },
  { id: "emergency-incidents", label: "Emergency Incident Report" },
  { id: "sos-history", label: "SOS Alert History Report" },
  { id: "vehicle-breakdown", label: "Vehicle Breakdown Report" },
  { id: "mechanic-assistance", label: "Mechanic Assistance Report" },
  { id: "towing-assistance", label: "Towing Assistance Report" },
  { id: "replacement-vehicles", label: "Replacement Vehicle Report" },
  { id: "passenger-transfers", label: "Passenger Transfer Report" },
  { id: "accident-history", label: "Accident History Report" },
  { id: "insurance-claims", label: "Insurance Claim Report" },
  { id: "vehicle-downtime", label: "Vehicle Downtime Report" },
  { id: "emergency-expenses", label: "Emergency Expense Report" },
  { id: "response-times", label: "Response Time Analysis Report" },
  { id: "resolution-times", label: "Resolution Time Report" },
  { id: "provider-performance", label: "Service Provider Performance Report" },
] as const;

export function OwnerReportsPage() {
  const [reportType, setReportType] = useState<string>("daily-booking");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [month, setMonth] = useState("");
  const [search, setSearch] = useState("");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState("");

  async function load() {
    setError("");
    try {
      const res = PHASE1_REPORT_IDS.has(reportType)
        ? await ownerPanelApi.reports({
            reportType,
            from,
            to,
            month,
            search,
            sortDir,
            page,
            limit: 25,
          })
        : PHASE3_REPORT_IDS.has(reportType)
          ? await ownerPhase3Api.emergencyReports({
              reportType,
              from,
              to,
              page,
              limit: 25,
            })
          : await ownerPanelApi.fleetReports({
              reportType,
              from,
              to,
              search,
              page,
              limit: 25,
            });
      setData(res.data);
    } catch (e: any) {
      setError(e?.message || "Failed to generate report");
    }
  }

  useEffect(() => {
    void load();
  }, [reportType, from, to, month, sortDir, page]);

  function runExport(format: "xlsx" | "csv" | "pdf") {
    if (PHASE1_REPORT_IDS.has(reportType)) {
      return ownerPanelApi.exportReport(
        { reportType, from, to, month, search, sortDir },
        format,
      );
    }
    if (PHASE3_REPORT_IDS.has(reportType)) {
      return ownerPhase3Api.exportEmergencyReport(
        { reportType, from, to },
        format,
      );
    }
    return ownerPanelApi.exportFleetReport(
      { reportType, from, to, search },
      format,
    );
  }

  const columns = data?.columns || [];
  const rows = data?.rows || [];
  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / (data?.limit || 25)));

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {error && <div className="op-alert error">{error}</div>}
      <div className="op-card no-print" style={{ display: "grid", gap: 12 }}>
        <div className="op-card-header">
          <h2>Owner Reports & Exports</h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              className="op-btn primary"
              onClick={() => void runExport("xlsx")}
            >
              Export Excel (.xlsx)
            </button>
            <button
              className="op-btn"
              onClick={() => void runExport("csv")}
            >
              Export CSV
            </button>
            <button
              className="op-btn"
              onClick={() => void runExport("pdf")}
            >
              Export PDF
            </button>
            <button className="op-btn" onClick={() => window.print()}>
              Print
            </button>
          </div>
        </div>

        <div className="op-filters">
          <label className="op-field">
            Report Type
            <select
              value={reportType}
              onChange={(e) => {
                setReportType(e.target.value);
                setPage(1);
              }}
            >
              {REPORT_TYPES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className="op-field">
            Month (YYYY-MM)
            <input
              type="month"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="op-field">
            Date From
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="op-field">
            Date To
            <input
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="op-field">
            Sort Order
            <select
              value={sortDir}
              onChange={(e) => setSortDir(e.target.value as "asc" | "desc")}
            >
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </select>
          </label>
          <label className="op-field">
            Search
            <div style={{ display: "flex", gap: 6 }}>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter rows..."
              />
              <button className="op-btn" onClick={() => { setPage(1); void load(); }}>
                Run
              </button>
            </div>
          </label>
        </div>
      </div>

      <div className="op-card">
        <div className="op-card-header">
          <h3>
            {REPORT_TYPES.find((r) => r.id === reportType)?.label} ({data?.total || 0} rows)
          </h3>
          <span style={{ fontSize: 12, color: "var(--op-muted)" }}>
            Period (IST): {data?.filters?.from || "—"} to {data?.filters?.to || "—"}
          </span>
        </div>
        <div className="op-table-wrap">
          <table className="op-table">
            <thead>
              <tr>
                {columns.map((c: any) => (
                  <th key={c.key}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row: any, idx: number) => (
                <tr key={idx}>
                  {columns.map((c: any) => {
                    const v = row[c.key];
                    const formatted =
                      c.format === "currency"
                        ? inr(Number(v || 0))
                        : c.format === "percent"
                          ? `${v}%`
                          : String(v ?? "—");
                    return <td key={c.key}>{formatted}</td>;
                  })}
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={Math.max(1, columns.length)} className="op-empty">
                    No records matched this report period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div style={{ display: "flex", gap: 8, marginTop: 12, justifyContent: "flex-end" }}>
            <button
              className="op-btn"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Prev
            </button>
            <span style={{ alignSelf: "center", fontSize: 12.5 }}>
              Page {page} of {totalPages}
            </span>
            <button
              className="op-btn"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
