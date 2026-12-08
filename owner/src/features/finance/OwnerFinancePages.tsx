import { useEffect, useState } from "react";
import { ownerPanelApi } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";

export function OwnerRevenueBillingPage() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [operatorId, setOperatorId] = useState("");
  const [source, setSource] = useState("");
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState("");

  async function load() {
    setError("");
    try {
      const res = await ownerPanelApi.revenue({ from, to, operatorId, source });
      setData(res.data);
    } catch (e: any) {
      setError(e?.message || "Failed to load revenue breakdown");
    }
  }

  useEffect(() => {
    void load();
  }, [from, to, operatorId, source]);

  const s = data?.summary || {};
  const b = data?.breakdowns || {};

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {error && <div className="op-alert error">{error}</div>}
      <div className="op-card">
        <div className="op-card-header">
          <h2>Revenue, Commissions & Financial Ledger</h2>
        </div>
        <div className="op-filters">
          <label className="op-field">
            From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="op-field">
            To
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label className="op-field">
            Source
            <select value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">All Booking Sources</option>
              <option value="operator">CRS Operator</option>
              <option value="agent">CRS Agent</option>
              <option value="customer">Website / Mobile App</option>
              <option value="external">API Partner</option>
            </select>
          </label>
          <button className="op-btn" onClick={() => void load()}>
            Refresh
          </button>
        </div>
      </div>

      {data && !s.hasActiveAgreements && (
        <div className="op-alert warn" style={{ background: "#fef6e6", border: "1px solid #f7dc9b", color: "#8a5204" }}>
          No active Admin Commercial Agreement is configured yet for these trips. Gross revenue is reported while Owner Payable remains ₹0.00 until configured.
        </div>
      )}

      <div className="op-kpi-grid">
        <div className="op-kpi-card">
          <span className="op-kpi-label">Gross Ticket Revenue</span>
          <span className="op-kpi-val">{inr(s.grossTicketRevenuePaise)}</span>
        </div>
        <div className="op-kpi-card">
          <span className="op-kpi-label">Full Vehicle Rentals</span>
          <span className="op-kpi-val">{inr(s.privateRentalRevenuePaise)}</span>
        </div>
        <div className="op-kpi-card">
          <span className="op-kpi-label">Cancelled / Refunded</span>
          <span className="op-kpi-val">{inr(s.refundedAmountPaise)}</span>
        </div>
        <div className="op-kpi-card">
          <span className="op-kpi-label">Agent & Partner Comm.</span>
          <span className="op-kpi-val">
            {inr((s.agentCommissionPaise || 0) + (s.apiPartnerCommissionPaise || 0))}
          </span>
        </div>
        <div className="op-kpi-card">
          <span className="op-kpi-label">Operator Commission</span>
          <span className="op-kpi-val">{inr(s.operatorCommissionPaise)}</span>
        </div>
        <div className="op-kpi-card">
          <span className="op-kpi-label">Platform Charges & Tax</span>
          <span className="op-kpi-val">
            {inr((s.platformChargesPaise || 0) + (s.taxPaise || 0))}
          </span>
        </div>
        <div className="op-kpi-card">
          <span className="op-kpi-label">Net Owner Payable</span>
          <span className="op-kpi-val">{inr(s.netOwnerPayablePaise)}</span>
        </div>
        <div className="op-kpi-card">
          <span className="op-kpi-label">Settled / Pending</span>
          <span className="op-kpi-val">
            {inr(s.settledPaidPaise)} / {inr(s.pendingSettlementPaise)}
          </span>
        </div>
      </div>

      <div className="op-charts-grid">
        <div className="op-card">
          <div className="op-card-header">
            <h3>Breakdown by Vehicle</h3>
          </div>
          <div className="op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Bookings</th>
                  <th>Gross</th>
                  <th>Owner Payable</th>
                </tr>
              </thead>
              <tbody>
                {(b.byVehicle || []).map((r: any, i: number) => (
                  <tr key={i}>
                    <td><strong>{r.registration}</strong></td>
                    <td>{r.bookingsCount}</td>
                    <td>{inr(r.grossPaise)}</td>
                    <td>{inr(r.ownerPayablePaise)}</td>
                  </tr>
                ))}
                {!(b.byVehicle || []).length && (
                  <tr><td colSpan={4} className="op-empty">No vehicle revenue rows.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="op-card">
          <div className="op-card-header">
            <h3>Breakdown by Operator</h3>
          </div>
          <div className="op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Operator</th>
                  <th>Bookings</th>
                  <th>Gross</th>
                  <th>Owner Payable</th>
                </tr>
              </thead>
              <tbody>
                {(b.byOperator || []).map((r: any, i: number) => (
                  <tr key={i}>
                    <td><strong>{r.operatorName}</strong></td>
                    <td>{r.bookingsCount}</td>
                    <td>{inr(r.grossPaise)}</td>
                    <td>{inr(r.ownerPayablePaise)}</td>
                  </tr>
                ))}
                {!(b.byOperator || []).length && (
                  <tr><td colSpan={4} className="op-empty">No operator revenue rows.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="op-card">
          <div className="op-card-header">
            <h3>Breakdown by Route</h3>
          </div>
          <div className="op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Route</th>
                  <th>Seats</th>
                  <th>Gross</th>
                  <th>Owner Payable</th>
                </tr>
              </thead>
              <tbody>
                {(b.byRoute || []).map((r: any, i: number) => (
                  <tr key={i}>
                    <td><strong>{r.routeName}</strong></td>
                    <td>{r.seatsCount}</td>
                    <td>{inr(r.grossPaise)}</td>
                    <td>{inr(r.ownerPayablePaise)}</td>
                  </tr>
                ))}
                {!(b.byRoute || []).length && (
                  <tr><td colSpan={4} className="op-empty">No route revenue rows.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="op-card">
          <div className="op-card-header">
            <h3>Breakdown by Booking Source</h3>
          </div>
          <div className="op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Bookings</th>
                  <th>Gross</th>
                  <th>Commissions & Fees</th>
                </tr>
              </thead>
              <tbody>
                {(b.bySource || []).map((r: any, i: number) => (
                  <tr key={i}>
                    <td><strong>{r.source}</strong></td>
                    <td>{r.bookingsCount}</td>
                    <td>{inr(r.grossPaise)}</td>
                    <td>{inr((r.commissionsPaise || 0) + (r.platformTaxPaise || 0))}</td>
                  </tr>
                ))}
                {!(b.bySource || []).length && (
                  <tr><td colSpan={4} className="op-empty">No source revenue rows.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="op-card">
        <div className="op-card-header">
          <h3>Booking Financial Ledger</h3>
        </div>
        <div className="op-table-wrap">
          <table className="op-table">
            <thead>
              <tr>
                <th>PNR</th>
                <th>Booked Date</th>
                <th>Vehicle</th>
                <th>Operator</th>
                <th>Source</th>
                <th>Gross</th>
                <th>Comm. & Tax</th>
                <th>Refund</th>
                <th>Owner Payable</th>
              </tr>
            </thead>
            <tbody>
              {(data?.transactions || []).map((t: any) => (
                <tr key={t.id}>
                  <td><strong>{t.pnr}</strong></td>
                  <td>{t.date}</td>
                  <td>{t.vehicleRegistration}</td>
                  <td>{t.operatorName}</td>
                  <td>{t.source}</td>
                  <td>{inr(t.grossPaise)}</td>
                  <td>
                    {inr((t.commissionPaise || 0) + (t.platformChargesPaise || 0) + (t.taxPaise || 0))}
                  </td>
                  <td>{inr(t.refundPaise)}</td>
                  <td><strong>{inr(t.ownerPayablePaise)}</strong></td>
                </tr>
              ))}
              {!(data?.transactions || []).length && (
                <tr>
                  <td colSpan={9} className="op-empty">No financial transactions in selected period.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function OwnerSettlementsPage({ mode = "settlements" }: { mode?: "settlements" | "invoices" }) {
  const [status, setStatus] = useState("");
  const [data, setData] = useState<any | null>(null);
  const [selected, setSelected] = useState<any | null>(null);
  const [error, setError] = useState("");

  async function load() {
    setError("");
    try {
      const res = await ownerPanelApi.settlements({ status, page: 1, limit: 50 });
      setData(res.data);
    } catch (e: any) {
      setError(e?.message || "Failed to load settlements");
    }
  }

  useEffect(() => {
    void load();
  }, [status]);

  const sum = data?.summary || {};
  const items = data?.items || [];

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {error && <div className="op-alert error">{error}</div>}
      <div className="op-kpi-grid">
        <div className="op-kpi-card">
          <span className="op-kpi-label">Total Settlements</span>
          <span className="op-kpi-val">{sum.totalSettlements || 0}</span>
        </div>
        <div className="op-kpi-card">
          <span className="op-kpi-label">Total Payable</span>
          <span className="op-kpi-val">{inr(sum.totalPayablePaise)}</span>
        </div>
        <div className="op-kpi-card">
          <span className="op-kpi-label">Total Paid</span>
          <span className="op-kpi-val">{inr(sum.totalPaidPaise)}</span>
        </div>
        <div className="op-kpi-card">
          <span className="op-kpi-label">Pending Balance</span>
          <span className="op-kpi-val">{inr(sum.totalOutstandingPaise)}</span>
        </div>
      </div>

      <div className="op-card">
        <div className="op-card-header">
          <h2>
            {mode === "invoices"
              ? "Invoices & Settlement Statements"
              : "Payments & Settlements"}
          </h2>
          <div style={{ display: "flex", gap: 8 }}>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              style={{ minHeight: 36, borderRadius: 8, border: "1px solid var(--op-border)", padding: "0 10px" }}
            >
              <option value="">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Processing">Processing</option>
              <option value="Partially Paid">Partially Paid</option>
              <option value="Paid">Paid</option>
              <option value="Failed">Failed</option>
              <option value="Disputed">Disputed</option>
            </select>
            <button className="op-btn no-print" onClick={() => window.print()}>
              Print Statements
            </button>
          </div>
        </div>

        <div className="op-table-wrap">
          <table className="op-table">
            <thead>
              <tr>
                <th>Statement #</th>
                <th>Operator</th>
                <th>Period</th>
                <th>Gross</th>
                <th>Deductions</th>
                <th>Net Payable</th>
                <th>Paid</th>
                <th>Outstanding</th>
                <th>Status</th>
                <th className="no-print">Statement</th>
              </tr>
            </thead>
            <tbody>
              {items.map((s: any) => (
                <tr key={s.id}>
                  <td><strong>{s.settlementNumber}</strong></td>
                  <td>{s.operatorName}</td>
                  <td>{s.periodFrom} to {s.periodTo}</td>
                  <td>{inr(s.grossPaise)}</td>
                  <td>{inr(s.deductionsPaise)}</td>
                  <td><strong>{inr(s.netPayablePaise)}</strong></td>
                  <td>{inr(s.paidPaise)}</td>
                  <td>{inr(s.outstandingPaise)}</td>
                  <td>
                    <span
                      className={`op-badge ${
                        s.status === "Paid"
                          ? "success"
                          : s.status === "Pending" || s.status === "Processing"
                            ? "warn"
                            : "danger"
                      }`}
                    >
                      {s.status}
                    </span>
                  </td>
                  <td className="no-print">
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        className="op-btn"
                        onClick={() =>
                          ownerPanelApi
                            .settlementDetail(s.id)
                            .then((res) => setSelected(res.data))
                        }
                      >
                        View
                      </button>
                      <button
                        className="op-btn primary"
                        onClick={() => void ownerPanelApi.downloadSettlementPdf(s.id)}
                      >
                        PDF
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!items.length && (
                <tr>
                  <td colSpan={10} className="op-empty">
                    No settlement statements issued yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <div className="op-card">
          <div className="op-card-header">
            <h3>Statement #{selected.settlementNumber}</h3>
            <button className="op-btn no-print" onClick={() => setSelected(null)}>
              Close
            </button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 8 }}>
            <div><strong>Operator:</strong> {selected.operatorName}</div>
            <div><strong>Period:</strong> {selected.periodFrom} to {selected.periodTo}</div>
            <div><strong>Payment Method:</strong> {selected.paymentMethod}</div>
            <div><strong>Reference:</strong> {selected.transactionReference || "—"}</div>
            <div><strong>Net Payable:</strong> {inr(selected.netPayablePaise)}</div>
            <div><strong>Paid Amount:</strong> {inr(selected.paidPaise)}</div>
            <div><strong>Outstanding:</strong> {inr(selected.outstandingPaise)}</div>
            <div><strong>Status:</strong> {selected.status}</div>
          </div>
        </div>
      )}
    </div>
  );
}
