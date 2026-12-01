import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Calendar,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FilterX,
  Info,
  RefreshCw,
} from "lucide-react";
import {
  api,
  downloadPlatformBookingIncomeExport,
} from "../../api/client";
import { Panel } from "../../components/ui/Panel";
import "./platform-booking-income-reports.css";

type Preset = "today" | "date" | "range" | "month" | "all";
type DateBasis = "booking" | "journey";
type TabId =
  | "operators"
  | "channels"
  | "partners"
  | "agents"
  | "details";
type ExportScope = "summary" | "details" | "agents" | "api-partners";

const VALID_ADMIN_TABS: TabId[] = [
  "operators",
  "channels",
  "partners",
  "agents",
  "details",
];

interface AdminRouteState {
  tab: TabId;
  drillView: boolean;
  drillTitle: string;
  operatorId: string;
  channel: string;
  agentId: string;
  partnerId: string;
}

function readAdminRoute(): AdminRouteState {
  if (typeof window === "undefined") {
    return {
      tab: "operators",
      drillView: false,
      drillTitle: "",
      operatorId: "",
      channel: "",
      agentId: "",
      partnerId: "",
    };
  }
  const params = new URLSearchParams(window.location.search);
  const rawTab = params.get("pTab") as TabId | null;
  const drillView = params.get("pDrill") === "1";
  const tab: TabId =
    rawTab && VALID_ADMIN_TABS.includes(rawTab)
      ? rawTab
      : drillView
        ? "details"
        : "operators";
  return {
    tab,
    drillView,
    drillTitle: params.get("pTitle") || "",
    operatorId: params.get("pOp") || "",
    channel: params.get("pChannel") || "",
    agentId: params.get("pAgent") || "",
    partnerId: params.get("pPartner") || "",
  };
}

function deriveAdminScope(state: {
  tab: TabId;
  operatorId: string;
  channel: string;
  agentId: string;
  partnerId: string;
}): ExportScope {
  if (state.agentId || state.channel === "agent") return "agents";
  if (state.partnerId || state.channel === "api_partner") return "api-partners";
  if (state.tab === "agents") return "agents";
  if (state.tab === "partners") return "api-partners";
  if (state.tab === "details") return "details";
  return "summary";
}

function writeAdminRoute(
  state: AdminRouteState,
  mode: "push" | "replace" = "push",
): boolean {
  if (typeof window === "undefined") return false;
  const url = new URL(window.location.href);
  const syncParam = (key: string, val: string) => {
    if (val) url.searchParams.set(key, val);
    else url.searchParams.delete(key);
  };
  syncParam(
    "pTab",
    state.tab === "operators" && !state.drillView ? "" : state.tab,
  );
  syncParam("pDrill", state.drillView ? "1" : "");
  syncParam("pTitle", state.drillView ? state.drillTitle : "");
  syncParam("pOp", state.operatorId);
  syncParam("pChannel", state.channel);
  syncParam("pAgent", state.agentId);
  syncParam("pPartner", state.partnerId);
  const nextHref = `${url.pathname}${url.search}${url.hash}`;
  const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextHref === currentHref) return false;
  if (mode === "push") {
    window.history.pushState({ crsAdminRoute: state }, "", nextHref);
    return true;
  }
  window.history.replaceState({ crsAdminRoute: state }, "", nextHref);
  return false;
}

interface SummaryBucket {
  id: string;
  name: string;
  subtitle?: string;
  channel?: string;
  bookingCount: number;
  confirmedBookings: number;
  pendingBookings: number;
  failedBookings: number;
  cancelledBookings: number;
  seatsBooked: number;
  confirmedAmountPaise?: number;
  retainedCancellationPaise?: number;
  effectiveGrossPaise?: number;
  commissionPaise?: number;
  commissionReversedPaise?: number;
  netPayablePaise?: number;
  platformIncomePaise?: number;
}

interface BookingDetail {
  id: string;
  reference: string;
  pnr: string;
  operatorId: string;
  operatorName: string;
  bookingDateIst: string;
  journeyDateIst: string;
  vehicleRegistration: string;
  vehicleType: string;
  routeName: string;
  seats: string[];
  seatCount: number;
  channelLabel: string;
  actorName: string;
  status: string;
  paymentStatus: string;
  bookingAmountPaise?: number;
  commissionPaise?: number;
  netAmountPaise?: number;
  platformIncomePaise?: number;
}

interface PlatformIncomeReportData {
  financeRestricted: boolean;
  disclaimer: string;
  platformIncomeDisclaimer: string;
  appliedFilters: Record<string, string>;
  totals: SummaryBucket;
  byChannel: SummaryBucket[];
  byOperator?: SummaryBucket[];
  byApiPartner: SummaryBucket[];
  byAgent: SummaryBucket[];
  filterOptions: {
    operators: { id: string; name: string }[];
    agents: { id: string; name: string }[];
    apiPartners: { id: string; name: string }[];
  };
  bookings: BookingDetail[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

const istToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
const money = (paise = 0) => rupees.format(Number(paise || 0) / 100);

export function PlatformBookingIncomeReports() {
  const today = istToday();
  const [initialRoute] = useState<AdminRouteState>(readAdminRoute);
  const [preset, setPreset] = useState<Preset>("month");
  const [dateBasis, setDateBasis] = useState<DateBasis>("booking");
  const [from, setFrom] = useState(today.slice(0, 7) + "-01");
  const [to, setTo] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [operatorId, setOperatorId] = useState(initialRoute.operatorId);
  const [channel, setChannel] = useState(initialRoute.channel);
  const [agentId, setAgentId] = useState(initialRoute.agentId);
  const [partnerId, setPartnerId] = useState(initialRoute.partnerId);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [tab, setTab] = useState<TabId>(initialRoute.tab);
  const [drillView, setDrillView] = useState(initialRoute.drillView);
  const [drillTitle, setDrillTitle] = useState(initialRoute.drillTitle);
  const [selectedDetail, setSelectedDetail] = useState<BookingDetail | null>(
    null,
  );
  const [exportScope, setExportScope] = useState<ExportScope>(() =>
    deriveAdminScope(initialRoute),
  );
  const [exporting, setExporting] = useState<"" | "xlsx" | "pdf">("");
  const [data, setData] = useState<PlatformIncomeReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const historyDepthRef = useRef(0);
  const suppressPopRef = useRef(0);

  function buildQuery(includePaging = true): Record<string, string> {
    const query: Record<string, string> = {
      dateBasis,
      ...(includePaging ? { page: String(page), limit: "25" } : {}),
    };
    if (preset === "today") {
      query.from = today;
      query.to = today;
    } else if (preset === "date") {
      query.from = from;
      query.to = from;
    } else if (preset === "range" && from && to) {
      query.from = from;
      query.to = to;
    } else if (preset === "month" && month) {
      query.month = month;
    }
    if (operatorId) query.operatorId = operatorId;
    if (channel) query.channel = channel;
    if (agentId) query.agentId = agentId;
    if (partnerId) query.partnerId = partnerId;
    if (status) query.status = status;
    if (search.trim()) query.search = search.trim();
    return query;
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const params = new URLSearchParams(buildQuery(true));
    api<PlatformIncomeReportData>(
      `/platform/reports/booking-income?${params}`,
      { signal: controller.signal },
    )
      .then((res) => {
        if (!controller.signal.aborted && res.data?.totals) {
          setData(res.data);
        }
      })
      .catch((issue: Error) => {
        if (!controller.signal.aborted) setError(issue.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [
    preset,
    dateBasis,
    from,
    to,
    month,
    operatorId,
    channel,
    agentId,
    partnerId,
    status,
    search,
    page,
    revision,
  ]);

  function applyRouteState(
    next: AdminRouteState,
    mode: "push" | "replace" = "push",
  ) {
    const pushed = writeAdminRoute(next, mode);
    if (pushed) historyDepthRef.current += 1;
    setTab(next.tab);
    setDrillView(next.drillView);
    setDrillTitle(next.drillTitle);
    setOperatorId(next.operatorId);
    setChannel(next.channel);
    setAgentId(next.agentId);
    setPartnerId(next.partnerId);
    setSelectedDetail(null);
    setPage(1);
    setExportScope(deriveAdminScope(next));
  }

  useEffect(() => {
    const onPopState = () => {
      if (suppressPopRef.current > 0) {
        suppressPopRef.current -= 1;
        return;
      }
      const next = readAdminRoute();
      setTab(next.tab);
      setDrillView(next.drillView);
      setDrillTitle(next.drillTitle);
      setOperatorId(next.operatorId);
      setChannel(next.channel);
      setAgentId(next.agentId);
      setPartnerId(next.partnerId);
      setSelectedDetail(null);
      setPage(1);
      setExportScope(deriveAdminScope(next));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function selectTab(nextTab: TabId) {
    applyRouteState(
      {
        tab: nextTab,
        drillView: Boolean(drillView && operatorId && !channel && !agentId && !partnerId),
        drillTitle: drillView && operatorId ? drillTitle : "",
        operatorId,
        channel,
        agentId,
        partnerId,
      },
      "push",
    );
  }

  function resetFilters() {
    setStatus("");
    setSearch("");
    applyRouteState(
      {
        tab: drillView ? "operators" : tab,
        drillView: false,
        drillTitle: "",
        operatorId: "",
        channel: "",
        agentId: "",
        partnerId: "",
      },
      "replace",
    );
  }

  function handleGoBack() {
    if (historyDepthRef.current > 0) {
      historyDepthRef.current -= 1;
      const fallback: AdminRouteState = {
        tab: "operators",
        drillView: false,
        drillTitle: "",
        operatorId: "",
        channel: "",
        agentId: "",
        partnerId: "",
      };
      setTab(fallback.tab);
      setDrillView(fallback.drillView);
      setDrillTitle(fallback.drillTitle);
      setOperatorId(fallback.operatorId);
      setChannel(fallback.channel);
      setAgentId(fallback.agentId);
      setPartnerId(fallback.partnerId);
      setSelectedDetail(null);
      setPage(1);
      setExportScope(deriveAdminScope(fallback));
      suppressPopRef.current += 1;
      window.history.back();
      return;
    }
    resetFilters();
  }

  function drillToDetails(
    patch: {
      operatorId?: string;
      channel?: string;
      agentId?: string;
      partnerId?: string;
    },
    titleLabel?: string,
  ) {
    const nextChannel = patch.channel !== undefined ? patch.channel : "";
    const nextAgentId = patch.agentId !== undefined ? patch.agentId : "";
    const nextPartnerId = patch.partnerId !== undefined ? patch.partnerId : "";
    const nextOperatorId =
      patch.operatorId !== undefined ? patch.operatorId : operatorId;
    const isOperatorOnly =
      Boolean(nextOperatorId) && !nextChannel && !nextAgentId && !nextPartnerId;
    applyRouteState(
      {
        tab: isOperatorOnly ? "channels" : "details",
        drillView: true,
        drillTitle: titleLabel || "Filtered Platform Report",
        operatorId: nextOperatorId,
        channel: nextChannel,
        agentId: nextAgentId,
        partnerId: nextPartnerId,
      },
      "push",
    );
  }

  async function handleExport(format: "xlsx" | "pdf") {
    setExporting(format);
    setError("");
    try {
      await downloadPlatformBookingIncomeExport(
        exportScope,
        format,
        buildQuery(false),
      );
    } catch (issue: any) {
      setError(issue.message || "Platform report export failed");
    } finally {
      setExporting("");
    }
  }

  const hasActiveFilter = Boolean(
    operatorId || channel || agentId || partnerId || status || search.trim(),
  );
  const periodSummary = data?.appliedFilters
    ? `${data.appliedFilters.dateBasis === "journey" ? "Journey Date" : "Booking Date"}: ${data.appliedFilters.from} – ${data.appliedFilters.to}`
    : `${dateBasis === "journey" ? "Journey Date" : "Booking Date"} (IST)`;

  const financeOk = data && !data.financeRestricted;
  const channelCounts = new Map(
    (data?.byChannel || []).map((c) => [c.id, c.confirmedBookings]),
  );

  const renderSummaryTable = (
    rows: SummaryBucket[],
    firstCol: string,
    onSelect: (r: SummaryBucket) => void,
  ) => (
    <div className="crs-admin-table-wrap">
      <table className="crs-admin-table">
        <thead>
          <tr>
            <th>{firstCol}</th>
            <th className="crs-admin-num">Bookings</th>
            <th className="crs-admin-num">Seats</th>
            <th>Pend / Fail / Canc</th>
            {financeOk && (
              <>
                <th className="crs-admin-num">Gross Value</th>
                <th className="crs-admin-num">Commission</th>
                <th className="crs-admin-num">Operator Net (Calc.)</th>
                <th className="crs-admin-num">CRS Platform Income</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {!rows.length && (
            <tr>
              <td colSpan={financeOk ? 8 : 4}>
                No matching records found for selected filters.
              </td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <button
                  type="button"
                  className="crs-admin-link-btn"
                  onClick={() => onSelect(r)}
                >
                  {r.name}
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
                {r.subtitle && (
                  <small style={{ display: "block", color: "#6b5b59" }}>
                    {r.subtitle}
                  </small>
                )}
              </td>
              <td className="crs-admin-num">
                <strong>{r.confirmedBookings}</strong>
                <small style={{ display: "block", color: "#6b5b59" }}>
                  of {r.bookingCount}
                </small>
              </td>
              <td className="crs-admin-num">{r.seatsBooked}</td>
              <td>
                <small style={{ color: "#594a48" }}>
                  {r.pendingBookings} pend · {r.failedBookings} fail ·{" "}
                  {r.cancelledBookings} canc
                </small>
              </td>
              {financeOk && (
                <>
                  <td className="crs-admin-num">
                    {money(r.confirmedAmountPaise)}
                  </td>
                  <td className="crs-admin-num">
                    {money(r.commissionPaise)}
                  </td>
                  <td className="crs-admin-num">
                    {money(r.netPayablePaise)}
                  </td>
                  <td className="crs-admin-num">
                    <strong>{money(r.platformIncomePaise)}</strong>
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const t = data?.totals;

  const isDetailDrill = drillView && Boolean(channel || agentId || partnerId);

  return (
    <div className="crs-admin-report">
      <Panel
        title={
          drillView
            ? `${drillTitle || "Filtered"} — Platform Report`
            : "Platform Booking & Income Reports"
        }
        aside={
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {drillView && (
              <button type="button" className="btn" onClick={handleGoBack}>
                <ArrowLeft size={14} /> Back
              </button>
            )}
            <button
              type="button"
              className="btn"
              disabled={loading}
              onClick={() => setRevision((v) => v + 1)}
            >
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        }
      >
        <div className="panel-body">
          <div className="crs-admin-toolbar">
            <div className="crs-admin-preset-group" role="group" aria-label="Reporting period presets">
              {(
                [
                  ["today", "Today"],
                  ["date", "Specific Date"],
                  ["range", "Custom Range"],
                  ["month", "Monthly"],
                  ["all", "All History"],
                ] as [Preset, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`crs-admin-preset-btn ${preset === id ? "active" : ""}`}
                  onClick={() => {
                    setPreset(id);
                    if (id === "today") {
                      setFrom(today);
                      setTo(today);
                    }
                    setPage(1);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="crs-admin-export-bar">
              <label className="crs-admin-export-select">
                <span>Export</span>
                <select
                  aria-label="Admin export scope"
                  value={exportScope}
                  onChange={(e) => setExportScope(e.target.value as ExportScope)}
                >
                  <option value="summary">Summary</option>
                  <option value="details">Booking details</option>
                  <option value="agents">Agent-wise report</option>
                  <option value="api-partners">API Partner-wise report</option>
                </select>
              </label>
              <button
                type="button"
                className="btn"
                disabled={!!exporting || loading}
                onClick={() => void handleExport("xlsx")}
              >
                <FileSpreadsheet size={15} />
                {exporting === "xlsx" ? "Exporting…" : "Excel (.xlsx)"}
              </button>
              <button
                type="button"
                className="btn"
                disabled={!!exporting || loading}
                onClick={() => void handleExport("pdf")}
              >
                <Download size={15} />
                {exporting === "pdf" ? "Exporting…" : "PDF (.pdf)"}
              </button>
            </div>
          </div>

          <div className="crs-admin-filter-box">
            <div className="crs-admin-filter-head">
              <span className="crs-admin-window-pill">
                <Calendar size={13} aria-hidden="true" />
                {periodSummary}
              </span>
              {hasActiveFilter && (
                <button
                  type="button"
                  className="btn"
                  onClick={resetFilters}
                  style={{ minHeight: "30px", padding: "4px 10px", fontSize: "12px" }}
                >
                  <FilterX size={13} /> Reset filters
                </button>
              )}
            </div>

            <div className="crs-admin-filters">
              <label>
                Date Basis (IST)
                <select
                  value={dateBasis}
                  onChange={(e) => {
                    setDateBasis(e.target.value as DateBasis);
                    setPage(1);
                  }}
                >
                  <option value="booking">Booking Date (IST)</option>
                  <option value="journey">Journey Date (IST)</option>
                </select>
              </label>

              <label>
                Operator
                <select
                  value={operatorId}
                  onChange={(e) => {
                    const next = e.target.value;
                    const nextState: AdminRouteState = {
                      tab,
                      drillView,
                      drillTitle,
                      operatorId: next,
                      channel,
                      agentId,
                      partnerId,
                    };
                    writeAdminRoute(nextState, "replace");
                    setOperatorId(next);
                    setPage(1);
                  }}
                >
                  <option value="">All operators</option>
                  {(data?.filterOptions.operators || []).map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Channel
                <select
                  value={channel}
                  onChange={(e) => {
                    const next = e.target.value;
                    const nextState: AdminRouteState = {
                      tab,
                      drillView,
                      drillTitle,
                      operatorId,
                      channel: next,
                      agentId,
                      partnerId,
                    };
                    writeAdminRoute(nextState, "replace");
                    setChannel(next);
                    setPage(1);
                    setExportScope(deriveAdminScope(nextState));
                  }}
                >
                  <option value="">All channels</option>
                  <option value="operator_counter">Operator Counter</option>
                  <option value="agent">Agents</option>
                  <option value="vehicle_owner">Vehicle Owners</option>
                  <option value="api_partner">API Partners</option>
                  <option value="customer">Customer App</option>
                </select>
              </label>

              <label>
                Agent
                <select
                  value={agentId}
                  onChange={(e) => {
                    const next = e.target.value;
                    const nextState: AdminRouteState = {
                      tab,
                      drillView,
                      drillTitle,
                      operatorId,
                      channel,
                      agentId: next,
                      partnerId,
                    };
                    writeAdminRoute(nextState, "replace");
                    setAgentId(next);
                    setPage(1);
                    setExportScope(deriveAdminScope(nextState));
                  }}
                >
                  <option value="">All agents</option>
                  {(data?.filterOptions.agents || []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                API Partner
                <select
                  value={partnerId}
                  onChange={(e) => {
                    const next = e.target.value;
                    const nextState: AdminRouteState = {
                      tab,
                      drillView,
                      drillTitle,
                      operatorId,
                      channel,
                      agentId,
                      partnerId: next,
                    };
                    writeAdminRoute(nextState, "replace");
                    setPartnerId(next);
                    setPage(1);
                    setExportScope(deriveAdminScope(nextState));
                  }}
                >
                  <option value="">All API partners</option>
                  {(data?.filterOptions.apiPartners || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Booking Status
                <select
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All statuses</option>
                  <option value="Confirmed">Confirmed</option>
                  <option value="Pending payment">Pending payment</option>
                  <option value="Failed">Failed</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </label>

              <label style={{ gridColumn: "span 2" }}>
                Search Records
                <input
                  type="search"
                  placeholder="PNR, ref, vehicle, operator…"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </label>
            </div>

            {preset === "month" && (
              <div className="crs-admin-date-inputs">
                <label>
                  Select Month (IST)
                  <input
                    type="month"
                    value={month}
                    onChange={(e) => {
                      setMonth(e.target.value);
                      setPage(1);
                    }}
                  />
                </label>
              </div>
            )}

            {preset === "date" && (
              <div className="crs-admin-date-inputs">
                <label>
                  Select Date (IST)
                  <input
                    type="date"
                    value={from}
                    onChange={(e) => {
                      setFrom(e.target.value);
                      setTo(e.target.value);
                      setPage(1);
                    }}
                  />
                </label>
              </div>
            )}

            {preset === "range" && (
              <div className="crs-admin-date-inputs">
                <label>
                  From Date (IST)
                  <input
                    type="date"
                    value={from}
                    max={to}
                    onChange={(e) => {
                      setFrom(e.target.value);
                      setPage(1);
                    }}
                  />
                </label>
                <label>
                  To Date (IST)
                  <input
                    type="date"
                    value={to}
                    min={from}
                    onChange={(e) => {
                      setTo(e.target.value);
                      setPage(1);
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          {error && <div role="alert" className="crs-admin-error">{error}</div>}
          {loading && !data && <p role="status">Loading platform report…</p>}

          {t && (
            <div className="crs-admin-kpis">
              <div className="crs-admin-kpi">
                <span>Total Bookings & Seats</span>
                <strong>
                  {t.confirmedBookings} conf · {t.seatsBooked} seats
                </strong>
                <small>{t.bookingCount} total records</small>
              </div>
              <div className="crs-admin-kpi">
                <span>Confirmed by Channel</span>
                <strong>
                  Op {channelCounts.get("operator_counter") || 0} · Ag{" "}
                  {channelCounts.get("agent") || 0} · Own{" "}
                  {channelCounts.get("vehicle_owner") || 0} · API{" "}
                  {channelCounts.get("api_partner") || 0}
                </strong>
                <small>Operator counter / Agent / Owner / API Partner</small>
              </div>
              {financeOk ? (
                <>
                  <div className="crs-admin-kpi">
                    <span>Gross Booking Value</span>
                    <strong>{money(t.confirmedAmountPaise)}</strong>
                    <small>Confirmed booking sales</small>
                  </div>
                  <div className="crs-admin-kpi">
                    <span>Applicable Commission</span>
                    <strong>{money(t.commissionPaise)}</strong>
                    <small>Reversed: {money(t.commissionReversedPaise)}</small>
                  </div>
                  <div className="crs-admin-kpi net">
                    <span>Operator Net Amount (Calc.)</span>
                    <strong>{money(t.netPayablePaise)}</strong>
                    <small>Calculated operator sales payable</small>
                  </div>
                  <div className="crs-admin-kpi accent">
                    <span>CRS Platform Income</span>
                    <strong>{money(t.platformIncomePaise)}</strong>
                    <small>Only configured/posted platform fees</small>
                  </div>
                </>
              ) : (
                <div className="crs-admin-kpi">
                  <span>Financial Breakdown</span>
                  <strong>Restricted</strong>
                  <small>Requires platform:finance:read</small>
                </div>
              )}
            </div>
          )}

          {data && (
            <>
              {drillView && (
                <div className="crs-admin-page-bar">
                  <button type="button" className="btn" onClick={handleGoBack}>
                    <ArrowLeft size={14} /> Back to Platform Reports
                  </button>
                  <div className="crs-admin-page-crumb">
                    <small>Platform Reports / Drill-down</small>
                    <strong>{drillTitle || "Filtered Report"}</strong>
                  </div>
                </div>
              )}

              {!isDetailDrill && (
                <div className="crs-admin-tabs" role="tablist">
                  {(
                    [
                      ["operators", "Operators", data.byOperator?.length || 0],
                      ["channels", "Channels", data.byChannel.length],
                      ["partners", "API Partners", data.byApiPartner.length],
                      ["agents", "Agents", data.byAgent.length],
                      ["details", "Booking Details", data.pagination.total],
                    ] as [TabId, string, number][]
                  ).map(([id, label, count]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={tab === id}
                      className={`crs-admin-tab ${tab === id ? "active" : ""}`}
                      onClick={() => selectTab(id)}
                    >
                      <span>{label}</span>
                      <span className="crs-admin-tab-count">{count}</span>
                    </button>
                  ))}
                </div>
              )}

              {!isDetailDrill &&
                tab === "operators" &&
                renderSummaryTable(
                  data.byOperator || [],
                  "Operator",
                  (row) => drillToDetails({ operatorId: row.id }, row.name),
                )}

              {!isDetailDrill &&
                tab === "channels" &&
                renderSummaryTable(data.byChannel, "Channel", (row) =>
                  drillToDetails({ channel: row.channel || row.id }, row.name),
                )}

              {!isDetailDrill &&
                tab === "partners" &&
                renderSummaryTable(
                  data.byApiPartner,
                  "API Partner",
                  (row) => drillToDetails({ partnerId: row.id }, row.name),
                )}

              {!isDetailDrill &&
                tab === "agents" &&
                renderSummaryTable(data.byAgent, "Agent", (row) =>
                  drillToDetails({ agentId: row.id }, row.name),
                )}

              {isDetailDrill &&
                channel === "agent" &&
                !agentId &&
                data.byAgent.length > 0 && (
                  <div className="crs-admin-subblock">
                    <h3 className="crs-admin-subhead">Agent-wise Breakdown</h3>
                    {renderSummaryTable(data.byAgent, "Agent", (row) =>
                      drillToDetails(
                        { channel: "agent", agentId: row.id },
                        row.name,
                      ),
                    )}
                  </div>
                )}

              {isDetailDrill &&
                channel === "api_partner" &&
                !partnerId &&
                data.byApiPartner.length > 0 && (
                  <div className="crs-admin-subblock">
                    <h3 className="crs-admin-subhead">API Partner Breakdown</h3>
                    {renderSummaryTable(data.byApiPartner, "API Partner", (row) =>
                      drillToDetails(
                        { channel: "api_partner", partnerId: row.id },
                        row.name,
                      ),
                    )}
                  </div>
                )}

              {tab === "details" && (
                <>
                  {selectedDetail && (
                    <div
                      className="crs-admin-detail-card"
                      role="region"
                      aria-label="Booking detail drill-down"
                    >
                      <div className="crs-admin-toolbar" style={{ paddingBottom: "8px" }}>
                        <strong>
                          {selectedDetail.reference} (PNR: {selectedDetail.pnr})
                        </strong>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => setSelectedDetail(null)}
                        >
                          Close
                        </button>
                      </div>
                      <div className="crs-admin-detail-grid">
                        <div>
                          <span>Operator</span>
                          <strong>{selectedDetail.operatorName}</strong>
                        </div>
                        <div>
                          <span>Booking Date / Journey Date (IST)</span>
                          <strong>
                            {selectedDetail.bookingDateIst} /{" "}
                            {selectedDetail.journeyDateIst}
                          </strong>
                        </div>
                        <div>
                          <span>Vehicle</span>
                          <strong>
                            {selectedDetail.vehicleRegistration} (
                            {selectedDetail.vehicleType})
                          </strong>
                        </div>
                        <div>
                          <span>Route & Seats</span>
                          <strong>
                            {selectedDetail.routeName} ·{" "}
                            {selectedDetail.seats.join(", ")}
                          </strong>
                        </div>
                        <div>
                          <span>Channel / Actor</span>
                          <strong>
                            {selectedDetail.channelLabel} ·{" "}
                            {selectedDetail.actorName}
                          </strong>
                        </div>
                        <div>
                          <span>Status</span>
                          <strong>
                            {selectedDetail.status} ·{" "}
                            {selectedDetail.paymentStatus}
                          </strong>
                        </div>
                        {financeOk && (
                          <>
                            <div>
                              <span>Gross / Commission</span>
                              <strong>
                                {money(selectedDetail.bookingAmountPaise)} /{" "}
                                {money(selectedDetail.commissionPaise)}
                              </strong>
                            </div>
                            <div>
                              <span>Operator Net / CRS Income</span>
                              <strong>
                                {money(selectedDetail.netAmountPaise)} /{" "}
                                {money(selectedDetail.platformIncomePaise)}
                              </strong>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="crs-admin-table-wrap">
                    <table className="crs-admin-table">
                      <thead>
                        <tr>
                          <th>Ref / PNR</th>
                          <th>Operator</th>
                          <th>Book / Journey (IST)</th>
                          <th>Vehicle & Route</th>
                          <th>Seats</th>
                          <th>Channel / Actor</th>
                          <th>Status</th>
                          {financeOk && (
                            <>
                              <th className="crs-admin-num">Gross</th>
                              <th className="crs-admin-num">Comm.</th>
                              <th className="crs-admin-num">Op Net</th>
                              <th className="crs-admin-num">CRS Fee</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {!data.bookings.length && (
                          <tr>
                            <td colSpan={financeOk ? 11 : 7}>
                              No matching bookings found.
                            </td>
                          </tr>
                        )}
                        {data.bookings.map((b) => (
                          <tr key={b.id}>
                            <td>
                              <button
                                type="button"
                                className="crs-admin-link-btn"
                                onClick={() => setSelectedDetail(b)}
                              >
                                {b.pnr !== "Not issued" ? b.pnr : b.reference}
                              </button>
                              <small
                                style={{ display: "block", color: "#6b5b59" }}
                              >
                                {b.reference}
                              </small>
                            </td>
                            <td>{b.operatorName}</td>
                            <td>
                              {b.bookingDateIst}
                              <small
                                style={{ display: "block", color: "#6b5b59" }}
                              >
                                Journey: {b.journeyDateIst}
                              </small>
                            </td>
                            <td>
                              <strong>{b.vehicleRegistration}</strong>
                              <small
                                style={{ display: "block", color: "#6b5b59" }}
                              >
                                {b.routeName}
                              </small>
                            </td>
                            <td>
                              {b.seatCount} ({b.seats.join(", ")})
                            </td>
                            <td>
                              <strong>{b.channelLabel}</strong>
                              <small
                                style={{ display: "block", color: "#6b5b59" }}
                              >
                                {b.actorName}
                              </small>
                            </td>
                            <td>
                              {b.status}
                              <small
                                style={{ display: "block", color: "#6b5b59" }}
                              >
                                {b.paymentStatus}
                              </small>
                            </td>
                            {financeOk && (
                              <>
                                <td className="crs-admin-num">
                                  {money(b.bookingAmountPaise)}
                                </td>
                                <td className="crs-admin-num">
                                  {money(b.commissionPaise)}
                                </td>
                                <td className="crs-admin-num">
                                  {money(b.netAmountPaise)}
                                </td>
                                <td className="crs-admin-num">
                                  {money(b.platformIncomePaise)}
                                </td>
                              </>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {data.pagination.pages > 1 && (
                    <div className="crs-admin-pagination">
                      <button
                        type="button"
                        className="btn"
                        disabled={page === 1}
                        onClick={() => setPage(page - 1)}
                      >
                        Previous
                      </button>
                      <span>
                        Page {data.pagination.page} of {data.pagination.pages} (
                        {data.pagination.total} records)
                      </span>
                      <button
                        type="button"
                        className="btn"
                        disabled={page >= data.pagination.pages}
                        onClick={() => setPage(page + 1)}
                      >
                        Next
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          <div className="crs-admin-footnote" role="note">
            <Info size={14} aria-hidden="true" />
            <span>
              {data?.platformIncomeDisclaimer ||
                "CRS platform income includes only configured/posted platform commission ledger entries. Ticket gross value is never counted as platform income."}
            </span>
          </div>
        </div>
      </Panel>
    </div>
  );
}
