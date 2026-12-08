import { useEffect, useState } from "react";
import {
  Bus,
  IndianRupee,
  RefreshCw,
  Ticket,
  Wallet,
} from "lucide-react";
import { ownerPanelApi } from "../../api";

export const inr = (paise = 0) =>
  `₹${(Math.round(Number(paise || 0)) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function EmptyChartBox({ message }: { message: string }) {
  return (
    <div className="ot-empty-chart">
      <img
        src="/images/analytics-chart-art.jpg"
        alt=""
        className="ot-empty-art"
      />
      <span>{message}</span>
    </div>
  );
}

function BarList({
  items,
  labelKey,
  valueKey,
  format = "inr",
}: {
  items: any[];
  labelKey: string;
  valueKey: string;
  format?: "inr" | "percent" | "int";
}) {
  if (!items?.length) {
    return <EmptyChartBox message="No records available for the selected date range." />;
  }
  const maxVal = Math.max(
    1,
    ...items.map((item) => Number(item[valueKey] || 0)),
  );
  return (
    <div style={{ display: "grid", gap: 11 }}>
      {items.slice(0, 8).map((item, idx) => {
        const val = Number(item[valueKey] || 0);
        const pct = Math.max(3, Math.round((val / maxVal) * 100));
        const display =
          format === "inr"
            ? inr(val)
            : format === "percent"
              ? `${val}%`
              : String(val);
        return (
          <div key={idx} style={{ display: "grid", gap: 5 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontSize: 12.5,
              }}
            >
              <span style={{ fontWeight: 700, color: "#2b1619" }}>
                {item[labelKey]}
              </span>
              <span
                style={{
                  color: "#a41015",
                  fontWeight: 800,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {display}
              </span>
            </div>
            <div
              style={{
                height: 8,
                borderRadius: 999,
                background: "#f2ecee",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${pct}%`,
                  height: "100%",
                  borderRadius: 999,
                  background: "linear-gradient(90deg, #a41015 0%, #d4383f 100%)",
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TrendSparkBars({
  items,
  labelKey,
  valueKey,
  secondaryKey,
  currency = false,
}: {
  items: any[];
  labelKey: string;
  valueKey: string;
  secondaryKey?: string;
  currency?: boolean;
}) {
  if (!items?.length) {
    return <EmptyChartBox message="No activity recorded yet for this period." />;
  }
  const visible = items.slice(-14);
  const maxVal = Math.max(1, ...visible.map((i) => Number(i[valueKey] || 0)));
  return (
    <div style={{ position: "relative", paddingTop: 8 }}>
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: "18px 0 28px 0",
          display: "grid",
          alignContent: "space-between",
          pointerEvents: "none",
        }}
      >
        {[0, 1, 2].map((line) => (
          <div
            key={line}
            style={{ borderBottom: "1px dashed #ece4e6", width: "100%" }}
          />
        ))}
      </div>
      <div
        style={{
          position: "relative",
          display: "grid",
          gridTemplateColumns: `repeat(${visible.length}, minmax(20px, 1fr))`,
          gap: 8,
          alignItems: "end",
          minHeight: 162,
          paddingTop: 10,
        }}
      >
        {visible.map((item, idx) => {
          const val = Number(item[valueKey] || 0);
          const h = Math.max(6, Math.round((val / maxVal) * 108));
          const sec = secondaryKey ? Number(item[secondaryKey] || 0) : null;
          return (
            <div
              key={idx}
              title={`${item[labelKey]}: ${currency ? inr(val) : val}${sec !== null ? ` | Owner Earnings: ${inr(sec)}` : ""}`}
              style={{
                display: "grid",
                justifyItems: "center",
                gap: 5,
              }}
            >
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: "#5f4c4f",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {currency ? `₹${Math.round(val / 100)}` : val}
              </span>
              <div
                style={{
                  width: "100%",
                  maxWidth: 28,
                  height: h,
                  borderRadius: "6px 6px 2px 2px",
                  background: "linear-gradient(180deg, #c9212b 0%, #7d1116 100%)",
                  boxShadow: "0 2px 6px rgba(164, 16, 21, 0.18)",
                }}
              />
              <span
                style={{
                  fontSize: 10.5,
                  color: "#7e6b6e",
                  writingMode: visible.length > 7 ? "vertical-rl" : undefined,
                  whiteSpace: "nowrap",
                }}
              >
                {String(item[labelKey]).slice(-5)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function OwnerDashboard({
  defaultPreset = "thisMonth",
}: {
  defaultPreset?: string;
}) {
  const [preset, setPreset] = useState(defaultPreset);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [operatorId, setOperatorId] = useState("");
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await ownerPanelApi.dashboard({
        preset,
        ...(preset === "custom" && from && to ? { from, to } : {}),
        ...(vehicleId ? { vehicleId } : {}),
        ...(operatorId ? { operatorId } : {}),
      });
      setData(res.data);
    } catch (e: any) {
      setError(e?.message || "Failed to load dashboard metrics");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (preset === "custom" && (!from || !to)) return;
    void load();
  }, [preset, from, to, vehicleId, operatorId]);

  const cards = data?.summary || data?.cards || {
    totalVehicles: 0,
    activeVehicles: 0,
    inactiveVehicles: 0,
    todaysBookings: 0,
    todaysBookedSeats: 0,
    todaysCancelledTickets: 0,
    todaysGrossRevenuePaise: 0,
    todaysOwnerEarningsPaise: 0,
    upcomingTrips: 0,
    completedTrips: 0,
    pendingSettlementsPaise: 0,
    totalReceivedPaymentsPaise: 0,
  };
  const filterOptions = data?.filters || data?.filterOptions || { vehicles: [], operators: [] };
  const transactions = data?.recentFinancialTransactions || data?.recentTransactions || [];

  return (
    <div className="ot-dashboard">
      <div className="op-card ot-dashboard-filters">
        <div className="ot-section-title">
          <div>
            <span>PERFORMANCE & FILTERS</span>
            <h2>Business overview</h2>
          </div>
          <small>All revenue, bookings & settlements are calculated live in IST</small>
        </div>
        <div className="ot-filter-bar">
          <div className="ot-period-pills" role="tablist" aria-label="Date range">
            {(
              [
                ["today", "Today"],
                ["yesterday", "Yesterday"],
                ["last7", "Last 7 Days"],
                ["thisMonth", "This Month"],
                ["lastMonth", "Last Month"],
                ["custom", "Custom Range"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`op-tab ${preset === k ? "active" : ""}`}
                onClick={() => setPreset(k)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="ot-select-controls">
            {preset === "custom" && (
              <>
                <label className="op-field">
                  From
                  <input
                    type="date"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                </label>
                <label className="op-field">
                  To
                  <input
                    type="date"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                  />
                </label>
              </>
            )}
            <label className="op-field">
              Vehicle
              <select
                value={vehicleId}
                onChange={(e) => setVehicleId(e.target.value)}
              >
                <option value="">All My Vehicles</option>
                {(filterOptions.vehicles || []).map((v: any) => (
                  <option key={v.id} value={v.id}>
                    {v.label || `${v.registration} (${v.name})`}
                  </option>
                ))}
              </select>
            </label>
            <label className="op-field">
              Operator
              <select
                value={operatorId}
                onChange={(e) => setOperatorId(e.target.value)}
              >
                <option value="">All Assigned Operators</option>
                {(filterOptions.operators || []).map((o: any) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="op-btn" onClick={() => void load()}>
              <RefreshCw size={14} />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {error && <div className="op-alert error">{error}</div>}
      {loading && !data && <div className="op-card op-empty">Loading owner metrics...</div>}

      <div className="ot-hero-kpis">
        <article className="ot-hero-card">
          <div className="ot-hero-head">
            <span className="ot-hero-label">Total Vehicles</span>
            <span className="ot-hero-icon"><Bus size={17} /></span>
          </div>
          <div className="ot-hero-val">{cards.totalVehicles}</div>
          <div className="ot-hero-foot">
            <span className="ot-chip ok">{cards.activeVehicles} Active</span>
            <span className="ot-chip">{cards.inactiveVehicles} Inactive</span>
          </div>
        </article>

        <article className="ot-hero-card">
          <div className="ot-hero-head">
            <span className="ot-hero-label">Today&apos;s Bookings (IST)</span>
            <span className="ot-hero-icon"><Ticket size={17} /></span>
          </div>
          <div className="ot-hero-val">{cards.todaysBookings}</div>
          <div className="ot-hero-foot">
            <span className="ot-chip ok">{cards.todaysBookedSeats} Seats Booked</span>
            <span className="ot-chip warn">{cards.todaysCancelledTickets} Cancelled</span>
          </div>
        </article>

        <article className="ot-hero-card">
          <div className="ot-hero-head">
            <span className="ot-hero-label">Today&apos;s Gross Ticket Revenue</span>
            <span className="ot-hero-icon"><IndianRupee size={17} /></span>
          </div>
          <div className="ot-hero-val">{inr(cards.todaysGrossRevenuePaise)}</div>
          <div className="ot-hero-foot">
            <span className="ot-chip">{cards.upcomingTrips} Upcoming Trips</span>
            <span className="ot-chip ok">{cards.completedTrips} Completed</span>
          </div>
        </article>

        <article className="ot-hero-card accent">
          <div className="ot-hero-head">
            <span className="ot-hero-label">Today&apos;s Owner Earnings</span>
            <span className="ot-hero-icon"><Wallet size={17} /></span>
          </div>
          <div className="ot-hero-val">{inr(cards.todaysOwnerEarningsPaise)}</div>
          <div className="ot-hero-foot">
            <span className="ot-chip dark">Pending {inr(cards.pendingSettlementsPaise)}</span>
            <span>Received {inr(cards.totalReceivedPaymentsPaise)}</span>
          </div>
        </article>
      </div>

      <div className="ot-breakdown-grid">
        <section className="ot-metric-panel">
          <header>
            <div>
              <h3>Fleet &amp; Trips</h3>
              <p>Vehicle readiness &amp; schedule count</p>
            </div>
            <img src="/images/fleet-banner-coach.jpg" alt="" className="ot-card-thumb" />
          </header>
          <dl>
            <div><dt>Active Vehicles</dt><dd>{cards.activeVehicles}</dd></div>
            <div><dt>Inactive Vehicles</dt><dd>{cards.inactiveVehicles}</dd></div>
            <div><dt>Upcoming Trips</dt><dd>{cards.upcomingTrips}</dd></div>
            <div><dt>Completed Trips</dt><dd>{cards.completedTrips}</dd></div>
          </dl>
        </section>

        <section className="ot-metric-panel">
          <header>
            <div>
              <h3>Seat &amp; Cancellation Summary</h3>
              <p>Today&apos;s counter &amp; partner bookings</p>
            </div>
            <img src="/images/ticket-revenue-art.jpg" alt="" className="ot-card-thumb" />
          </header>
          <dl>
            <div><dt>Today&apos;s Bookings</dt><dd>{cards.todaysBookings}</dd></div>
            <div><dt>Today&apos;s Booked Seats</dt><dd>{cards.todaysBookedSeats}</dd></div>
            <div><dt>Today&apos;s Cancelled Tickets</dt><dd>{cards.todaysCancelledTickets}</dd></div>
            <div><dt>Gross Revenue (Today)</dt><dd>{inr(cards.todaysGrossRevenuePaise)}</dd></div>
          </dl>
        </section>

        <section className="ot-metric-panel">
          <header>
            <div>
              <h3>Settlement Summary</h3>
              <p>Payables and settled payouts</p>
            </div>
            <img src="/images/analytics-chart-art.jpg" alt="" className="ot-card-thumb" />
          </header>
          <dl>
            <div><dt>Owner Earnings (Today)</dt><dd>{inr(cards.todaysOwnerEarningsPaise)}</dd></div>
            <div><dt>Pending Settlements</dt><dd>{inr(cards.pendingSettlementsPaise)}</dd></div>
            <div><dt>Total Received Payments</dt><dd>{inr(cards.totalReceivedPaymentsPaise)}</dd></div>
          </dl>
        </section>
      </div>

      <div className="op-charts-grid">
        <div className="op-card ot-chart-card">
          <div className="op-card-header" style={{ marginBottom: 0 }}>
            <h3>Daily Booking Trends</h3>
            <span className="ot-chart-meta">{(data?.charts?.dailyBookingTrends || []).length} days</span>
          </div>
          <TrendSparkBars
            items={data?.charts?.dailyBookingTrends || []}
            labelKey="date"
            valueKey="bookings"
          />
        </div>

        <div className="op-card ot-chart-card">
          <div className="op-card-header" style={{ marginBottom: 0 }}>
            <h3>Weekly Booking Trends</h3>
            <span className="ot-chart-meta">{(data?.charts?.weeklyBookingTrends || []).length} weeks</span>
          </div>
          <TrendSparkBars
            items={data?.charts?.weeklyBookingTrends || []}
            labelKey="week"
            valueKey="bookings"
          />
        </div>

        <div className="op-card ot-chart-card">
          <div className="op-card-header" style={{ marginBottom: 0 }}>
            <h3>Monthly Revenue</h3>
            <span className="ot-chart-meta">Gross vs Earnings</span>
          </div>
          <TrendSparkBars
            items={data?.charts?.monthlyRevenue || []}
            labelKey="month"
            valueKey="grossPaise"
            secondaryKey="ownerEarningsPaise"
            currency
          />
        </div>

        <div className="op-card ot-chart-card">
          <div className="op-card-header" style={{ marginBottom: 0 }}>
            <h3>Vehicle-wise Revenue</h3>
            <span className="ot-chart-meta">Top Vehicles</span>
          </div>
          <BarList
            items={data?.charts?.vehicleWiseRevenue || []}
            labelKey="registration"
            valueKey="grossPaise"
            format="inr"
          />
        </div>

        <div className="op-card ot-chart-card">
          <div className="op-card-header" style={{ marginBottom: 0 }}>
            <h3>Vehicle-wise Occupancy</h3>
            <span className="ot-chart-meta">Utilization %</span>
          </div>
          <BarList
            items={data?.charts?.vehicleWiseOccupancy || []}
            labelKey="registration"
            valueKey="occupancyPercent"
            format="percent"
          />
        </div>

        <div className="op-card ot-chart-card">
          <div className="op-card-header" style={{ marginBottom: 0 }}>
            <h3>Booking Source Distribution</h3>
            <span className="ot-chart-meta">Channels</span>
          </div>
          <BarList
            items={data?.charts?.bookingSourceDistribution || []}
            labelKey="label"
            valueKey="bookings"
            format="int"
          />
        </div>
      </div>

      <div className="op-card ot-table-card">
        <div className="op-card-header">
          <h3>Recent Bookings</h3>
          <span className="ot-chart-meta">{(data?.recentBookings || []).length} records</span>
        </div>
        <div className="op-table-wrap">
          <table className="op-table">
            <thead>
              <tr>
                <th>PNR</th>
                <th>Vehicle</th>
                <th>Operator</th>
                <th>Route</th>
                <th>Journey Date</th>
                <th>Source</th>
                <th>Status</th>
                <th>Gross</th>
              </tr>
            </thead>
            <tbody>
              {(data?.recentBookings || []).map((b: any) => (
                <tr key={b.id}>
                  <td><strong>{b.pnr}</strong></td>
                  <td>{b.vehicleRegistration}</td>
                  <td>{b.operatorName}</td>
                  <td>{b.routeName}</td>
                  <td>{b.journeyDateIst || b.journeyDate}</td>
                  <td>{b.sourceLabel || b.source}</td>
                  <td>
                    <span
                      className={`op-badge ${b.status === "Confirmed" ? "success" : "danger"}`}
                    >
                      {b.status}
                    </span>
                  </td>
                  <td style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                    {inr(b.amountPaise)}
                  </td>
                </tr>
              ))}
              {!(data?.recentBookings || []).length && (
                <tr>
                  <td colSpan={8} className="op-empty">
                    No bookings recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="op-charts-grid">
        <div className="op-card ot-table-card">
          <div className="op-card-header">
            <h3>Upcoming Trips</h3>
            <span className="ot-chart-meta">{(data?.upcomingTrips || []).length} trips</span>
          </div>
          <div className="op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Operator</th>
                  <th>Route</th>
                  <th>Journey Date</th>
                  <th>Booked</th>
                </tr>
              </thead>
              <tbody>
                {(data?.upcomingTrips || []).map((t: any) => (
                  <tr key={t.id}>
                    <td>{t.registration || t.vehicleRegistration}</td>
                    <td>{t.operatorName}</td>
                    <td>{t.routeName}</td>
                    <td>{t.journeyDate}</td>
                    <td style={{ fontWeight: 700 }}>{t.bookedSeats}/{t.capacity}</td>
                  </tr>
                ))}
                {!(data?.upcomingTrips || []).length && (
                  <tr>
                    <td colSpan={5} className="op-empty">No upcoming trips scheduled.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="op-card ot-table-card">
          <div className="op-card-header">
            <h3>Recent Financial Transactions</h3>
            <span className="ot-chart-meta">{transactions.length} records</span>
          </div>
          <div className="op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Statement / Ref</th>
                  <th>Operator</th>
                  <th>Period</th>
                  <th>Net Payable</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((s: any) => (
                  <tr key={s.id}>
                    <td><strong>{s.settlementNumber}</strong></td>
                    <td>{s.operatorName}</td>
                    <td>{s.period || `${s.periodFrom} to ${s.periodTo}`}</td>
                    <td style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                      {inr(s.netPayablePaise)}
                    </td>
                    <td>
                      <span
                        className={`op-badge ${s.status === "Paid" ? "success" : "warn"}`}
                      >
                        {s.status}
                      </span>
                    </td>
                  </tr>
                ))}
                {!transactions.length && (
                  <tr>
                    <td colSpan={5} className="op-empty">
                      No settlements processed yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
