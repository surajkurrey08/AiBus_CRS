import { useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  BarChart3,
  Building2,
  CalendarClock,
  Car,
  CheckCircle2,
  IndianRupee,
  RefreshCw,
  Route,
  SlidersHorizontal,
  Ticket,
  Wallet,
} from "lucide-react";
import { api } from "../../api/client";
import { Panel } from "../../components/ui/Panel";
import "./overview-ui.css";

const names: Record<string, string> = {
  totalOperators: "Registered operators",
  activeOperators: "Active operators",
  pendingOperators: "Pending approvals",
  cars: "Registered cars",
  buses: "Registered fleet",
  routes: "Active routes",
  scheduledTrips: "Scheduled trips",
  activeTrips: "Active car trips",
  departingToday: "Departing today",
  confirmedBookings: "Confirmed bookings",
  pendingBookings: "Pending bookings",
  cancelledBookings: "Cancelled bookings",
  availableSeats: "Available car seats",
  grossBookingValuePaise: "Gross booking value",
  platformEarningsPaise: "Authorized platform earnings",
  pendingSettlements: "Pending settlements",
  refundExceptions: "Finance exceptions",
};

const istDay = (offsetDays = 0) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(Date.now() + offsetDays * 86400000));

const inr = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(paise / 100);

const num = (v: unknown) =>
  typeof v === "number" ? v.toLocaleString("en-IN") : "Not available";

function metricIcon(key: string) {
  if (key.includes("Operator") || key === "pendingOperators") return Building2;
  if (key === "cars" || key === "buses" || key === "availableSeats") return Car;
  if (key.includes("Trip") || key === "departingToday") return CalendarClock;
  if (key.includes("Booking")) return Ticket;
  if (key.includes("Earnings") || key.includes("Settlement")) return Wallet;
  if (key.includes("Value") || key.endsWith("Paise")) return IndianRupee;
  return CheckCircle2;
}

type DatePreset = "all" | "today" | "yesterday" | "last7" | "month" | "custom";

export function PlatformOverview() {
  const [preset, setPreset] = useState<DatePreset>("all"),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [operatorId, setOperator] = useState(""),
    [source, setSource] = useState(""),
    [companies, setCompanies] = useState<any[]>([]),
    [data, setData] = useState<any>(null),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0);

  function applyPreset(next: DatePreset) {
    setPreset(next);
    const today = istDay(0);
    if (next === "all") {
      setFrom("");
      setTo("");
    } else if (next === "today") {
      setFrom(today);
      setTo(today);
    } else if (next === "yesterday") {
      const y = istDay(-1);
      setFrom(y);
      setTo(y);
    } else if (next === "last7") {
      setFrom(istDay(-6));
      setTo(today);
    } else if (next === "month") {
      setFrom(`${today.slice(0, 7)}-01`);
      setTo(today);
    }
  }

  useEffect(() => {
    const abort = new AbortController();
    setError("");
    setData(null);
    if (from && to && from > to) {
      setError("Choose a valid date range.");
      return;
    }
    const params = new URLSearchParams({
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(operatorId ? { operatorId } : {}),
      ...(source ? { source } : {}),
    });
    void api(`/platform/overview${params.size ? `?${params}` : ""}`, {
      signal: abort.signal,
    })
      .then((r) => {
        if (!abort.signal.aborted) setData(r.data);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [from, to, operatorId, source, revision]);

  const maxTrend = Math.max(
    1,
    ...(Array.isArray(data?.trends) ? data.trends.map((v: any) => Number(v.count || 0)) : [1]),
  );
  const maxRoute = Math.max(
    1,
    ...(Array.isArray(data?.routes) ? data.routes.map((v: any) => Number(v.count || 0)) : [1]),
  );

  const rawMetrics: Record<string, unknown> = data
    ? data.metrics || {
        totalOperators: data.totalOperators,
        pendingOperators: data.operators?.pending,
        cars: data.cars,
        activeTrips: data.scheduledTrips,
      }
    : {};

  // Build 4 hero cards + secondary strip when full live platform metrics exist
  const hasRichMetrics =
    "totalOperators" in rawMetrics &&
    ("confirmedBookings" in rawMetrics || "grossBookingValuePaise" in rawMetrics);

  const financeAvailable = typeof rawMetrics.platformEarningsPaise === "number" || typeof rawMetrics.grossBookingValuePaise === "number";
  const heroEntries = hasRichMetrics
    ? [
        {
          key: "totalOperators",
          label: "Registered operators",
          value: num(rawMetrics.totalOperators),
          Icon: Building2,
          accent: false,
          pills: [
            ...(typeof rawMetrics.activeOperators === "number"
              ? [{ text: `${rawMetrics.activeOperators} Active`, tone: "ok" }]
              : []),
            ...(typeof rawMetrics.pendingOperators === "number"
              ? [{ text: `${rawMetrics.pendingOperators} Pending`, tone: "warn" }]
              : []),
          ],
        },
        {
          key: "fleet",
          label: "cars" in rawMetrics ? "Registered cars" : "Registered fleet",
          value: num("cars" in rawMetrics ? rawMetrics.cars : rawMetrics.buses),
          Icon: Car,
          accent: false,
          pills: [
            ...(typeof rawMetrics.activeTrips === "number"
              ? [{ text: `${rawMetrics.activeTrips} Active trips`, tone: "ok" }]
              : []),
            ...(typeof rawMetrics.departingToday === "number"
              ? [{ text: `${rawMetrics.departingToday} Today`, tone: "neutral" }]
              : []),
          ],
        },
        {
          key: "bookings",
          label: "Confirmed bookings",
          value: num(rawMetrics.confirmedBookings),
          Icon: Ticket,
          accent: false,
          pills: [
            ...(typeof rawMetrics.pendingBookings === "number"
              ? [{ text: `${rawMetrics.pendingBookings} Pending`, tone: "warn" }]
              : []),
            ...(typeof rawMetrics.cancelledBookings === "number"
              ? [{ text: `${rawMetrics.cancelledBookings} Cancelled`, tone: "neutral" }]
              : []),
          ],
        },
        {
          key: "finance",
          label: !financeAvailable ? "Available car seats" :
            "platformEarningsPaise" in rawMetrics
              ? "Authorized platform earnings"
              : "Gross booking value",
          value:
            typeof rawMetrics.platformEarningsPaise === "number"
              ? inr(rawMetrics.platformEarningsPaise)
              : typeof rawMetrics.grossBookingValuePaise === "number"
                ? inr(rawMetrics.grossBookingValuePaise)
                : num(rawMetrics.availableSeats),
          Icon: financeAvailable ? Wallet : Car,
          accent: financeAvailable,
          pills: [
            ...(typeof rawMetrics.grossBookingValuePaise === "number" &&
            "platformEarningsPaise" in rawMetrics
              ? [{ text: `Gross ${inr(rawMetrics.grossBookingValuePaise)}`, tone: "neutral" }]
              : []),
            ...(typeof rawMetrics.pendingSettlements === "number"
              ? [{ text: `${rawMetrics.pendingSettlements} Pending payout`, tone: "neutral" }]
              : []),
          ],
        },
      ]
    : Object.entries(rawMetrics).map(([key, value], idx, arr) => ({
        key,
        label: names[key] || key,
        value:
          typeof value === "number"
            ? key.endsWith("Paise")
              ? inr(value)
              : value.toLocaleString("en-IN")
            : "Not available",
        Icon: metricIcon(key),
        accent:
          key === "platformEarningsPaise" ||
          (idx === arr.length - 1 && !("platformEarningsPaise" in rawMetrics) && arr.length > 2),
        pills: [] as { text: string; tone: string }[],
      }));

  const secondaryKeys = hasRichMetrics
    ? ["availableSeats", "pendingSettlements", "refundExceptions", "routes", "scheduledTrips"].filter(
        (k) => k in rawMetrics && (k !== "availableSeats" || financeAvailable),
      )
    : [];

  return (
    <div className="platform-section overview-dashboard">
      <div className="admin-filter-card">
        <div className="admin-filter-card-head">
          <div className="admin-filter-title">
            <strong>Platform operations</strong>
          </div>
          <div className="admin-filter-presets" role="group" aria-label="Date range presets">
            {(
              [
                ["all", "All History"],
                ["today", "Today"],
                ["yesterday", "Yesterday"],
                ["last7", "Last 7 Days"],
                ["month", "This Month"],
              ] as [DatePreset, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={preset === id ? "active" : ""}
                aria-pressed={preset === id}
                onClick={() => applyPreset(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="admin-overview-filter-bar">
          <div className="admin-overview-filter-fields">
            <label>
              From · IST
              <input
                type="date"
                value={from}
                onChange={(e) => {
                  setPreset("custom");
                  setFrom(e.target.value);
                }}
              />
            </label>
            <label>
              To · IST
              <input
                type="date"
                value={to}
                onChange={(e) => {
                  setPreset("custom");
                  setTo(e.target.value);
                }}
              />
            </label>
            <label>
              Operator
              <select
                value={operatorId}
                onChange={(e) => setOperator(e.target.value)}
              >
                <option value="">All operators</option>
                {companies.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.company}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Booking source
              <select value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">All sources</option>
                {["operator", "customer", "agent", "external"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="admin-overview-filter-actions">
            <button
              type="button"
              className="btn"
              onClick={async () => {
                try {
                  setCompanies((await api("/platform/operators?limit=100")).data);
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              Load operators
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setRevision((v) => v + 1)}
            >
              <RefreshCw size={14} aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {error ? (
        <div className="platform-notice error" role="alert">
          {error}
          <button className="btn" onClick={() => setRevision((v) => v + 1)}>
            Retry overview
          </button>
        </div>
      ) : !data ? (
        <p className="platform-table-state" role="status">
          Loading platform operations…
        </p>
      ) : (
        <>
          <div className="platform-kpis ot-style-kpis">
            {heroEntries.map((card) => (
              <div key={card.key} className={card.accent ? "accent" : undefined}>
                <div className="admin-kpi-head">
                  <span>{card.label}</span>
                  <span className="admin-kpi-icon" aria-hidden="true">
                    <card.Icon size={15} />
                  </span>
                </div>
                <strong>{card.value}</strong>
                {card.pills.length > 0 && (
                  <div className="admin-kpi-pills">
                    {card.pills.map((p) => (
                      <small key={p.text} className={`admin-kpi-pill ${p.tone}`}>
                        {p.text}
                      </small>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {secondaryKeys.length > 0 && (
            <div className="admin-secondary-kpis">
              {secondaryKeys.map((key) => (
                <div className="admin-secondary-kpi" key={key}>
                  <span>{names[key] || key}</span>
                  <strong>{num(rawMetrics[key])}</strong>
                </div>
              ))}
            </div>
          )}

          {data.financeRestricted && (
            <p className="platform-scope-note">
              Financial metrics require explicit platform finance access.
            </p>
          )}

          <div className="platform-overview-grid">
            <Panel title="Booking trends">
              <div className="panel-body">
                {data.trends?.length ? (
                  data.trends.map((r: any) => (
                    <div className="admin-overview-trend-bar" key={r.label}>
                      <span>{r.label}</span>
                      <div className="admin-overview-trend-track">
                        <div
                          className="admin-overview-trend-fill"
                          style={{
                            width: `${Math.round((Number(r.count || 0) / maxTrend) * 100)}%`,
                          }}
                        />
                      </div>
                      <strong>{r.count}</strong>
                    </div>
                  ))
                ) : (
                  <div className="admin-empty-box">
                    <span className="admin-empty-icon" aria-hidden="true">
                      <BarChart3 size={18} />
                    </span>
                    <div>No bookings yet</div>
                  </div>
                )}
              </div>
            </Panel>

            <Panel title="Route performance">
              <div className="panel-body">
                {data.routes?.length ? (
                  data.routes.map((r: any) => (
                    <div className="admin-route-row" key={r.label}>
                      <div className="admin-route-row-head">
                        <span>{r.label}</span>
                        <strong>{r.count} bookings</strong>
                      </div>
                      <div className="admin-overview-trend-track">
                        <div
                          className="admin-overview-trend-fill"
                          style={{
                            width: `${Math.round((Number(r.count || 0) / maxRoute) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="admin-empty-box">
                    <span className="admin-empty-icon" aria-hidden="true">
                      <Route size={18} />
                    </span>
                    <div>No route bookings yet</div>
                  </div>
                )}
              </div>
            </Panel>

            <Panel title="Operational alerts">
              <div className="panel-body">
                {data.alerts?.length ? (
                  data.alerts.map((a: any) => (
                    <div className="admin-activity-row" key={a.id}>
                      <span className="admin-activity-dot" aria-hidden="true" />
                      <div>
                        <strong>{a.operator}</strong> · {a.message}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="admin-empty-box">
                    <span className="admin-empty-icon" aria-hidden="true">
                      <AlertCircle size={18} />
                    </span>
                    <div>No active alerts</div>
                  </div>
                )}
              </div>
            </Panel>

            <Panel title="Recent activity">
              <div className="panel-body">
                {data.recent?.length ? (
                  data.recent.map((a: any) => (
                    <div className="admin-activity-row" key={a._id}>
                      <span className="admin-activity-dot" aria-hidden="true" />
                      <div>
                        <strong>{a.action}</strong> ·{" "}
                        {new Date(a.createdAt).toLocaleString("en-IN", {
                          timeZone: "Asia/Kolkata",
                        })}{" "}
                        IST
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="admin-empty-box">
                    <span className="admin-empty-icon" aria-hidden="true">
                      <Activity size={18} />
                    </span>
                    <div>No recent activity</div>
                  </div>
                )}
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
