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
import { api, downloadBookingIncomeExport } from "../../api/client";
import { Panel } from "../../components/index";
import "./booking-income-reports.css";

type Preset = "today" | "date" | "range" | "month" | "all";
type DateBasis = "booking" | "journey";
type TabId =
  | "channels"
  | "agents"
  | "partners"
  | "vehicles"
  | "routes"
  | "details";
type ExportScope = "summary" | "details" | "agents" | "api-partners";

const VALID_REPORT_TABS: TabId[] = [
  "channels",
  "agents",
  "partners",
  "vehicles",
  "routes",
  "details",
];

interface ReportRouteState {
  tab: TabId;
  drillView: boolean;
  drillTitle: string;
  channel: string;
  agentId: string;
  partnerId: string;
  vehicleId: string;
  routeId: string;
}

function readReportRoute(): ReportRouteState {
  if (typeof window === "undefined") {
    return {
      tab: "channels",
      drillView: false,
      drillTitle: "",
      channel: "",
      agentId: "",
      partnerId: "",
      vehicleId: "",
      routeId: "",
    };
  }
  const params = new URLSearchParams(window.location.search);
  const rawTab = params.get("rTab") as TabId | null;
  const drillView = params.get("rDrill") === "1";
  const tab: TabId =
    rawTab && VALID_REPORT_TABS.includes(rawTab)
      ? rawTab
      : drillView
        ? "details"
        : "channels";
  return {
    tab,
    drillView,
    drillTitle: params.get("rTitle") || "",
    channel: params.get("rChannel") || "",
    agentId: params.get("rAgent") || "",
    partnerId: params.get("rPartner") || "",
    vehicleId: params.get("rVehicle") || "",
    routeId: params.get("rRoute") || "",
  };
}

function deriveReportScope(state: {
  tab: TabId;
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

function writeReportRoute(
  state: ReportRouteState,
  mode: "push" | "replace" = "push",
): boolean {
  if (typeof window === "undefined") return false;
  const url = new URL(window.location.href);
  const syncParam = (key: string, val: string) => {
    if (val) url.searchParams.set(key, val);
    else url.searchParams.delete(key);
  };
  syncParam(
    "rTab",
    state.tab === "channels" && !state.drillView ? "" : state.tab,
  );
  syncParam("rDrill", state.drillView ? "1" : "");
  syncParam("rTitle", state.drillView ? state.drillTitle : "");
  syncParam("rChannel", state.channel);
  syncParam("rAgent", state.agentId);
  syncParam("rPartner", state.partnerId);
  syncParam("rVehicle", state.vehicleId);
  syncParam("rRoute", state.routeId);
  const nextHref = `${url.pathname}${url.search}${url.hash}`;
  const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextHref === currentHref) return false;
  if (mode === "push") {
    window.history.pushState({ crsReportRoute: state }, "", nextHref);
    return true;
  }
  window.history.replaceState({ crsReportRoute: state }, "", nextHref);
  return false;
}

export interface SummaryBucket {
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
  refundAmountPaise?: number;
  netPayablePaise?: number;
  pendingAmountPaise?: number;
  failedAmountPaise?: number;
}

export interface BookingDetail {
  id: string;
  bookingId: string;
  reference: string;
  pnr: string;
  bookingDateIst: string;
  journeyDateIst: string;
  vehicleRegistration: string;
  vehicleType: string;
  routeName: string;
  seats: string[];
  seatCount: number;
  channel: string;
  channelLabel: string;
  actorName: string;
  actorRole: string;
  agentName?: string;
  partnerName?: string;
  status: string;
  paymentStatus: string;
  bookingAmountPaise?: number;
  commissionPaise?: number;
  commissionReversedPaise?: number;
  retainedCancellationPaise?: number;
  refundAmountPaise?: number;
  netAmountPaise?: number;
  passengerSummary?: string;
}

export interface BookingIncomeReportData {
  mode: "operator" | "admin";
  disclaimer: string;
  appliedFilters: Record<string, string>;
  totals: SummaryBucket;
  byChannel: SummaryBucket[];
  byAgent: SummaryBucket[];
  byApiPartner: SummaryBucket[];
  byVehicle: SummaryBucket[];
  byRoute: SummaryBucket[];
  filterOptions: {
    agents: { id: string; name: string }[];
    apiPartners: { id: string; name: string }[];
    vehicles: { id: string; name: string }[];
    routes: { id: string; name: string }[];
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

export function BookingIncomeReports() {
  const today = istToday();
  const [initialRoute] = useState<ReportRouteState>(readReportRoute);
  const [preset, setPreset] = useState<Preset>("month");
  const [dateBasis, setDateBasis] = useState<DateBasis>("booking");
  const [from, setFrom] = useState(today.slice(0, 7) + "-01");
  const [to, setTo] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [channel, setChannel] = useState(initialRoute.channel);
  const [agentId, setAgentId] = useState(initialRoute.agentId);
  const [partnerId, setPartnerId] = useState(initialRoute.partnerId);
  const [vehicleId, setVehicleId] = useState(initialRoute.vehicleId);
  const [routeId, setRouteId] = useState(initialRoute.routeId);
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
    deriveReportScope(initialRoute),
  );
  const [exporting, setExporting] = useState<"" | "xlsx" | "pdf">("");
  const [data, setData] = useState<BookingIncomeReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const historyDepthRef = useRef(0);
  const suppressPopRef = useRef(0);

  function buildQueryParams(includePaging = true): Record<string, string> {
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
    if (channel) query.channel = channel;
    if (agentId) query.agentId = agentId;
    if (partnerId) query.partnerId = partnerId;
    if (vehicleId) query.vehicleId = vehicleId;
    if (routeId) query.routeId = routeId;
    if (status) query.status = status;
    if (search.trim()) query.search = search.trim();
    return query;
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const params = new URLSearchParams(buildQueryParams(true));
    api<BookingIncomeReportData>(`/operator/reports/booking-income?${params}`, {
      signal: controller.signal,
    })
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
    channel,
    agentId,
    partnerId,
    vehicleId,
    routeId,
    status,
    search,
    page,
    revision,
  ]);

  function applyPreset(next: Preset) {
    setPreset(next);
    if (next === "today") {
      setFrom(today);
      setTo(today);
    } else if (next === "date") {
      setTo(from);
    }
    setPage(1);
  }

  function applyRouteState(
    next: ReportRouteState,
    mode: "push" | "replace" = "push",
  ) {
    const pushed = writeReportRoute(next, mode);
    if (pushed) historyDepthRef.current += 1;
    setTab(next.tab);
    setDrillView(next.drillView);
    setDrillTitle(next.drillTitle);
    setChannel(next.channel);
    setAgentId(next.agentId);
    setPartnerId(next.partnerId);
    setVehicleId(next.vehicleId);
    setRouteId(next.routeId);
    setSelectedDetail(null);
    setPage(1);
    setExportScope(deriveReportScope(next));
  }

  useEffect(() => {
    const onPopState = () => {
      if (suppressPopRef.current > 0) {
        suppressPopRef.current -= 1;
        return;
      }
      const next = readReportRoute();
      setTab(next.tab);
      setDrillView(next.drillView);
      setDrillTitle(next.drillTitle);
      setChannel(next.channel);
      setAgentId(next.agentId);
      setPartnerId(next.partnerId);
      setVehicleId(next.vehicleId);
      setRouteId(next.routeId);
      setSelectedDetail(null);
      setPage(1);
      setExportScope(deriveReportScope(next));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function selectTab(nextTab: TabId) {
    applyRouteState(
      {
        tab: nextTab,
        drillView: false,
        drillTitle: "",
        channel,
        agentId,
        partnerId,
        vehicleId,
        routeId,
      },
      "push",
    );
  }

  function clearFilters() {
    setStatus("");
    setSearch("");
    applyRouteState(
      {
        tab: drillView ? "channels" : tab,
        drillView: false,
        drillTitle: "",
        channel: "",
        agentId: "",
        partnerId: "",
        vehicleId: "",
        routeId: "",
      },
      "replace",
    );
  }

  function handleGoBack() {
    if (historyDepthRef.current > 0) {
      historyDepthRef.current -= 1;
      const fallback =
        channel === "agent" && agentId
          ? {
              tab: "details" as TabId,
              drillView: true,
              drillTitle: "Agents",
              channel: "agent",
              agentId: "",
              partnerId: "",
              vehicleId: "",
              routeId: "",
            }
          : {
              tab: (channel === "agent" || agentId ? "channels" : "channels") as TabId,
              drillView: false,
              drillTitle: "",
              channel: "",
              agentId: "",
              partnerId: "",
              vehicleId: "",
              routeId: "",
            };
      setTab(fallback.tab);
      setDrillView(fallback.drillView);
      setDrillTitle(fallback.drillTitle);
      setChannel(fallback.channel);
      setAgentId(fallback.agentId);
      setPartnerId(fallback.partnerId);
      setVehicleId(fallback.vehicleId);
      setRouteId(fallback.routeId);
      setSelectedDetail(null);
      setPage(1);
      setExportScope(deriveReportScope(fallback));
      suppressPopRef.current += 1;
      window.history.back();
      return;
    }
    clearFilters();
  }

  function drillIntoDetails(
    patch: {
      channel?: string;
      agentId?: string;
      partnerId?: string;
      vehicleId?: string;
      routeId?: string;
    },
    titleLabel?: string,
  ) {
    applyRouteState(
      {
        tab: "details",
        drillView: true,
        drillTitle: titleLabel || "Filtered Report",
        channel: patch.channel ?? "",
        agentId: patch.agentId ?? "",
        partnerId: patch.partnerId ?? "",
        vehicleId: patch.vehicleId ?? "",
        routeId: patch.routeId ?? "",
      },
      "push",
    );
  }

  async function handleExport(format: "xlsx" | "pdf") {
    setExporting(format);
    setError("");
    try {
      await downloadBookingIncomeExport(
        exportScope,
        format,
        buildQueryParams(false),
      );
    } catch (issue: any) {
      setError(issue.message || "Failed to export report");
    } finally {
      setExporting("");
    }
  }

  const hasActiveFilter = Boolean(
    channel || agentId || partnerId || vehicleId || routeId || status || search.trim(),
  );

  const periodSummary = data?.appliedFilters
    ? `${data.appliedFilters.dateBasis === "journey" ? "Journey Date" : "Booking Date"}: ${data.appliedFilters.from} – ${data.appliedFilters.to}`
    : `${dateBasis === "journey" ? "Journey Date" : "Booking Date"} (IST)`;

  const renderBucketRows = (
    rows: SummaryBucket[],
    firstColLabel: string,
    onSelect: (row: SummaryBucket) => void,
    isAgentTable = false,
  ) => (
    <div className="crs-report-table-wrap">
      <table className="crs-report-table">
        <thead>
          <tr>
            <th>{firstColLabel}</th>
            <th className="crs-report-num">Bookings</th>
            <th className="crs-report-num">Seats</th>
            <th>Pending / Failed / Cancelled</th>
            <th className="crs-report-num">Confirmed Amount</th>
            <th className="crs-report-num">Commission</th>
            {isAgentTable && <th className="crs-report-num">Canc. Adjustments</th>}
            <th className="crs-report-num">
              {isAgentTable ? "Agent Payable (Calc.)" : "Net Operator (Calc.)"}
            </th>
          </tr>
        </thead>
        <tbody>
          {!rows.length && (
            <tr>
              <td colSpan={isAgentTable ? 8 : 7}>
                No matching records found for the selected filters.
              </td>
            </tr>
          )}
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <button
                  type="button"
                  className="crs-report-link-btn"
                  onClick={() => onSelect(row)}
                >
                  {row.name}
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
                {row.subtitle && (
                  <small style={{ display: "block", color: "#6b5b59" }}>
                    {row.subtitle}
                  </small>
                )}
              </td>
              <td className="crs-report-num">
                <strong>{row.confirmedBookings}</strong>
                <small style={{ display: "block", color: "#6b5b59" }}>
                  of {row.bookingCount}
                </small>
              </td>
              <td className="crs-report-num">{row.seatsBooked}</td>
              <td>
                <small style={{ color: "#594a48" }}>
                  {row.pendingBookings} pend · {row.failedBookings} fail ·{" "}
                  {row.cancelledBookings} canc
                </small>
              </td>
              <td className="crs-report-num">
                {money(row.confirmedAmountPaise)}
              </td>
              <td className="crs-report-num crs-report-danger">
                {money(row.commissionPaise)}
              </td>
              {isAgentTable && (
                <td className="crs-report-num">
                  <small>
                    Ret: {money(row.retainedCancellationPaise)} · Rev:{" "}
                    {money(row.commissionReversedPaise)}
                  </small>
                </td>
              )}
              <td className="crs-report-num crs-report-positive">
                {money(row.netPayablePaise)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const t = data?.totals;

  return (
    <div className="crs-report-shell">
      <Panel
        title={
          drillView
            ? `${drillTitle || "Filtered"} — Booking & Income Report`
            : "Booking & Income Reports"
        }
        aside={
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {drillView && (
              <button
                type="button"
                className="btn secondary"
                onClick={handleGoBack}
              >
                <ArrowLeft size={14} aria-hidden="true" /> Back
              </button>
            )}
            <button
              type="button"
              className="btn secondary"
              disabled={loading}
              onClick={() => setRevision((v) => v + 1)}
            >
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </div>
        }
      >
        <div className="crs-report-shell">
          {drillView && (
            <div className="crs-report-page-bar">
              <button
                type="button"
                className="btn secondary"
                onClick={handleGoBack}
              >
                <ArrowLeft size={15} aria-hidden="true" /> Back to Reports
              </button>
              <div className="crs-report-page-crumb">
                <small>Booking &amp; Income Reports / Drill-down</small>
                <strong>{drillTitle || "Filtered Report"}</strong>
              </div>
            </div>
          )}
          <div className="crs-report-controls">
            <div className="crs-report-toolbar">
              <div className="crs-report-period-group">
                <div
                  className="crs-report-preset-group"
                  role="group"
                  aria-label="Reporting period presets"
                >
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
                      className={`crs-report-preset-btn ${preset === id ? "active" : ""}`}
                      onClick={() => applyPreset(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {preset === "month" && (
                  <label className="crs-report-inline-date">
                    <span>Select Month (IST)</span>
                    <input
                      type="month"
                      value={month}
                      onChange={(e) => {
                        setMonth(e.target.value);
                        setPage(1);
                      }}
                    />
                  </label>
                )}

                {preset === "date" && (
                  <label className="crs-report-inline-date">
                    <span>Select Date (IST)</span>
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
                )}

                {preset === "range" && (
                  <div className="crs-report-inline-range">
                    <label className="crs-report-inline-date">
                      <span>From Date (IST)</span>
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
                    <label className="crs-report-inline-date">
                      <span>To Date (IST)</span>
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

                <span className="crs-report-window-pill">
                  <Calendar size={12} aria-hidden="true" />
                  {periodSummary}
                </span>
              </div>

              <div className="crs-report-export-bar">
                {hasActiveFilter && (
                  <button
                    type="button"
                    className="btn secondary crs-report-reset-btn"
                    onClick={clearFilters}
                  >
                    <FilterX size={13} aria-hidden="true" /> Reset
                  </button>
                )}
                <label className="crs-report-export-select">
                  <span>Export</span>
                  <select
                    aria-label="Export report scope"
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
                  className="btn secondary"
                  disabled={!!exporting || loading}
                  onClick={() => void handleExport("xlsx")}
                >
                  <FileSpreadsheet size={14} aria-hidden="true" />
                  {exporting === "xlsx" ? "Exporting…" : "Excel (.xlsx)"}
                </button>
                <button
                  type="button"
                  className="btn secondary"
                  disabled={!!exporting || loading}
                  onClick={() => void handleExport("pdf")}
                >
                  <Download size={14} aria-hidden="true" />
                  {exporting === "pdf" ? "Exporting…" : "PDF (.pdf)"}
                </button>
              </div>
            </div>

            <div className="crs-report-filters">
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
                Channel
                <select
                  value={channel}
                  onChange={(e) => {
                    const next = e.target.value;
                    const nextState: ReportRouteState = {
                      tab,
                      drillView,
                      drillTitle,
                      channel: next,
                      agentId,
                      partnerId,
                      vehicleId,
                      routeId,
                    };
                    writeReportRoute(nextState, "replace");
                    setChannel(next);
                    setPage(1);
                    setExportScope(deriveReportScope(nextState));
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
                    const nextState: ReportRouteState = {
                      tab,
                      drillView,
                      drillTitle,
                      channel,
                      agentId: next,
                      partnerId,
                      vehicleId,
                      routeId,
                    };
                    writeReportRoute(nextState, "replace");
                    setAgentId(next);
                    setPage(1);
                    setExportScope(deriveReportScope(nextState));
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
                    const nextState: ReportRouteState = {
                      tab,
                      drillView,
                      drillTitle,
                      channel,
                      agentId,
                      partnerId: next,
                      vehicleId,
                      routeId,
                    };
                    writeReportRoute(nextState, "replace");
                    setPartnerId(next);
                    setPage(1);
                    setExportScope(deriveReportScope(nextState));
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
                Vehicle
                <select
                  value={vehicleId}
                  onChange={(e) => {
                    setVehicleId(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All vehicles</option>
                  {(data?.filterOptions.vehicles || []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Route
                <select
                  value={routeId}
                  onChange={(e) => {
                    setRouteId(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All routes</option>
                  {(data?.filterOptions.routes || []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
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
                  <option value="Reconciliation required">
                    Reconciliation required
                  </option>
                </select>
              </label>

              <label>
                Search Records
                <input
                  type="search"
                  placeholder="PNR, ref, vehicle, actor…"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </label>
            </div>
          </div>

          {error && <div role="alert" className="crs-report-error">{error}</div>}
          {loading && !data && (
            <p role="status">Loading operator booking & income report…</p>
          )}

          {t && (
            <div className="crs-report-kpis">
              <div className="crs-report-kpi">
                <span>Confirmed Bookings & Seats</span>
                <strong>
                  {t.confirmedBookings} · {t.seatsBooked} seats
                </strong>
                <small>{t.bookingCount} total records matching filters</small>
              </div>
              <div className="crs-report-kpi">
                <span>Confirmed Booking Amount</span>
                <strong>{money(t.confirmedAmountPaise)}</strong>
                <small>
                  Retained canc: {money(t.retainedCancellationPaise)}
                </small>
              </div>
              <div className="crs-report-kpi accent">
                <span>Applicable Commission</span>
                <strong>{money(t.commissionPaise)}</strong>
                <small>
                  Reversed on canc: {money(t.commissionReversedPaise)}
                </small>
              </div>
              <div className="crs-report-kpi net">
                <span>Net Payable to Operator (Calc.)</span>
                <strong>{money(t.netPayablePaise)}</strong>
                <small>Calculated sales amount (not verified balance)</small>
              </div>
              <div className="crs-report-kpi">
                <span>Pending / Failed / Cancelled</span>
                <strong>
                  {t.pendingBookings} / {t.failedBookings} /{" "}
                  {t.cancelledBookings}
                </strong>
                <small>
                  Pend {money(t.pendingAmountPaise)} · Fail{" "}
                  {money(t.failedAmountPaise)}
                </small>
              </div>
            </div>
          )}

          {data && (
            <>
              {!drillView && (
                <div className="crs-report-tabs" role="tablist">
                  {(
                    [
                      ["channels", "Channels", data.byChannel.length],
                      ["agents", "Agents", data.byAgent.length],
                      ["partners", "API Partners", data.byApiPartner.length],
                      ["vehicles", "Vehicles", data.byVehicle.length],
                      ["routes", "Routes", data.byRoute.length],
                      ["details", "Booking Details", data.pagination.total],
                    ] as [TabId, string, number][]
                  ).map(([id, label, count]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={tab === id}
                      className={`crs-report-tab ${tab === id ? "active" : ""}`}
                      onClick={() => selectTab(id)}
                    >
                      <span>{label}</span>
                      <span className="crs-report-tab-count">{count}</span>
                    </button>
                  ))}
                </div>
              )}

              {!drillView &&
                tab === "channels" &&
                renderBucketRows(data.byChannel, "Channel", (row) =>
                  drillIntoDetails({ channel: row.channel }, row.name),
                )}

              {!drillView &&
                tab === "agents" &&
                renderBucketRows(
                  data.byAgent,
                  "Agent",
                  (row) => drillIntoDetails({ agentId: row.id }, row.name),
                  true,
                )}

              {!drillView &&
                tab === "partners" &&
                renderBucketRows(data.byApiPartner, "API Partner", (row) =>
                  drillIntoDetails({ partnerId: row.id }, row.name),
                )}

              {!drillView &&
                tab === "vehicles" &&
                renderBucketRows(data.byVehicle, "Vehicle", (row) =>
                  drillIntoDetails(
                    { vehicleId: row.id.split(":")[1] || row.id },
                    row.name,
                  ),
                )}

              {!drillView &&
                tab === "routes" &&
                renderBucketRows(data.byRoute, "Route", (row) =>
                  drillIntoDetails(
                    { routeId: row.id.split(":")[1] || row.id },
                    row.name,
                  ),
                )}

              {drillView &&
                channel === "agent" &&
                !agentId &&
                data.byAgent.length > 0 && (
                  <div className="crs-report-subblock">
                    <h3 className="crs-report-subhead">Agent-wise Breakdown</h3>
                    {renderBucketRows(
                      data.byAgent,
                      "Agent",
                      (row) =>
                        drillIntoDetails(
                          { channel: "agent", agentId: row.id },
                          row.name,
                        ),
                      true,
                    )}
                  </div>
                )}

              {drillView &&
                channel === "api_partner" &&
                !partnerId &&
                data.byApiPartner.length > 0 && (
                  <div className="crs-report-subblock">
                    <h3 className="crs-report-subhead">
                      API Partner Breakdown
                    </h3>
                    {renderBucketRows(data.byApiPartner, "API Partner", (row) =>
                      drillIntoDetails(
                        { channel: "api_partner", partnerId: row.id },
                        row.name,
                      ),
                    )}
                  </div>
                )}

              {(tab === "details" || drillView) && (
                <>
                  {hasActiveFilter && (
                    <div className="crs-report-drill-banner">
                      <span>
                        Showing filtered booking details ({data.pagination.total}{" "}
                        records · {periodSummary})
                      </span>
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={clearFilters}
                      >
                        Clear drill-down
                      </button>
                    </div>
                  )}

                  {selectedDetail && (
                    <div
                      className="crs-report-detail-modal"
                      role="region"
                      aria-label="Selected booking breakdown"
                    >
                      <div className="crs-report-drill-banner">
                        <strong>
                          Booking {selectedDetail.reference} (PNR:{" "}
                          {selectedDetail.pnr})
                        </strong>
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() => setSelectedDetail(null)}
                        >
                          Close
                        </button>
                      </div>
                      <div className="crs-report-detail-grid">
                        <div>
                          <span>Booking Date (IST)</span>
                          <strong>{selectedDetail.bookingDateIst}</strong>
                        </div>
                        <div>
                          <span>Journey Date (IST)</span>
                          <strong>{selectedDetail.journeyDateIst}</strong>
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
                          <span>Channel & Actor</span>
                          <strong>
                            {selectedDetail.channelLabel} ·{" "}
                            {selectedDetail.actorName}
                          </strong>
                        </div>
                        <div>
                          <span>Status / Payment</span>
                          <strong>
                            {selectedDetail.status} ·{" "}
                            {selectedDetail.paymentStatus}
                          </strong>
                        </div>
                        <div>
                          <span>Booking Amount</span>
                          <strong>
                            {money(selectedDetail.bookingAmountPaise)}
                          </strong>
                        </div>
                        <div>
                          <span>Commission / Net (Calc.)</span>
                          <strong>
                            {money(selectedDetail.commissionPaise)} /{" "}
                            {money(selectedDetail.netAmountPaise)}
                          </strong>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="crs-report-table-wrap">
                    <table className="crs-report-table">
                      <thead>
                        <tr>
                          <th>Booking / PNR</th>
                          <th>Booking Date</th>
                          <th>Journey Date</th>
                          <th>Vehicle</th>
                          <th>Route & Seats</th>
                          <th>Channel / Actor</th>
                          <th>Status</th>
                          <th className="crs-report-num">Amount</th>
                          <th className="crs-report-num">Commission</th>
                          <th className="crs-report-num">Net Operator</th>
                        </tr>
                      </thead>
                      <tbody>
                        {!data.bookings.length && (
                          <tr>
                            <td colSpan={10}>
                              No matching bookings for the selected filters.
                            </td>
                          </tr>
                        )}
                        {data.bookings.map((b) => (
                          <tr key={b.id}>
                            <td>
                              <button
                                type="button"
                                className="crs-report-link-btn"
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
                            <td>{b.bookingDateIst}</td>
                            <td>{b.journeyDateIst}</td>
                            <td>
                              <strong>{b.vehicleRegistration}</strong>
                              <small
                                style={{ display: "block", color: "#6b5b59" }}
                              >
                                {b.vehicleType}
                              </small>
                            </td>
                            <td>
                              <strong>{b.routeName}</strong>
                              <small
                                style={{ display: "block", color: "#6b5b59" }}
                              >
                                Seats ({b.seatCount}): {b.seats.join(", ")}
                              </small>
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
                              <strong>{b.status}</strong>
                              <small
                                style={{ display: "block", color: "#6b5b59" }}
                              >
                                {b.paymentStatus}
                              </small>
                            </td>
                            <td className="crs-report-num">
                              {money(b.bookingAmountPaise)}
                            </td>
                            <td className="crs-report-num crs-report-danger">
                              {money(b.commissionPaise)}
                            </td>
                            <td className="crs-report-num crs-report-positive">
                              {money(b.netAmountPaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {data.pagination.pages > 1 && (
                    <div className="booking-record-pagination">
                      <button
                        type="button"
                        className="btn secondary"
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
                        className="btn secondary"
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

          <div className="crs-report-footnote" role="note">
            <Info size={14} aria-hidden="true" />
            <span>
              {data?.disclaimer ||
                "Net payable is a calculated sales amount after commission and approved cancellation adjustments — it is not a verified unpaid ledger balance or bank receipt."}
            </span>
          </div>
        </div>
      </Panel>
    </div>
  );
}
