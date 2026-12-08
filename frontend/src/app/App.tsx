import "./compact-page-header.css";
import { MasterHub } from "../features/masters/MasterHub";
import { FinanceHub } from "../features/finance/FinanceHub";
import {
  Armchair,
  ArrowRight,
  ArrowUpRight,
  BadgePercent,
  Bell,
  Car,
  Calculator,
  CalendarDays,
  CalendarClock,
  ChartNoAxesCombined,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  ContactRound,
  Download,
  FileText,
  Headphones,
  Folders,
  IndianRupee,
  LayoutDashboard,
  LayoutGrid,
  Menu,
  PanelLeftClose,
  Plus,
  Printer,
  RefreshCw,
  Route,
  Settings,
  ShieldCheck,
  Tag,
  Ticket,
  TicketCheck,
  TicketX,
  TrendingUp,
  Users,
  Warehouse,
  MapPin,
  X,
} from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api, downloadRevenue } from "../api/client.ts";
import { BookingRecords } from "../components/BookingRecords.tsx";
import { BookingAllowance } from "../features/agents/BookingAllowance";
import {
  Badge,
  DataTable,
  MiniStats,
  Overlay,
  Panel,
  RecordForm,
  RevenueChart,
} from "../components/index.ts";
import {
  WorkspaceProvider,
  useWorkspace,
} from "../context/WorkspaceContext.tsx";
import { type Row, money } from "../data/demo-data.ts";
import { BookingCounter } from "../features/booking-counter/BookingCounter.tsx";
import { RazorpayPaymentActions } from "../features/payments/components/RazorpayPaymentActions";
import {
  LiveManifest,
  LivePolicy,
  LiveSettings,
  TripControls,
} from "../features/index.ts";
import { SeatInventory } from "../features/inventory/SeatInventory.tsx";
import { AgentsPage } from "../features/agents/AgentsPage.tsx";
import { AgentRecordsPage } from "../features/agents/AgentRecordsPage.tsx";
import { AgentCommissionOverviewPanel } from "../features/agents/AgentCommissionOverviewPanel.tsx";
import { BookingIncomeReports } from "../features/reports/BookingIncomeReports.tsx";
import { TripCalendar } from "../features/trips/TripCalendar.tsx";
import { CarMaster } from "../features/car-master/CarMaster";
import { VehicleOwnersPage } from "../features/vehicle-owner/VehicleOwnersPage";
import { CarTripMaster } from "../features/car-trip-master/CarTripMaster";
import { VehicleLayoutEditor } from "../features/car-layout/VehicleLayoutEditor";
import { AreaMaster } from "../features/area/AreaMaster";
import "../styles/base.css";
import "../styles/theme.css";
import "../styles/agent-owner-ui.css";
import "../../../integrations/workspace-ui/workspace.css";
import { normalize } from "../utils/normalize.ts";
import {
  canOpenWorkspacePage,
  isAgentWorkspace,
  workspaceRoleLabel,
} from "../utils/workspace-access.ts";
const nav = [
  ["Overview", LayoutDashboard],
  ["Vehicle Master", Car],
  ["Route Master", Route],
  ["Trip Master", CalendarClock],
  ["Seat Layout Designer", LayoutGrid],
  ["Seat Availability", Armchair],
  ["Booking Counter", Calculator],
  ["Passenger Manifest", ClipboardList],
  ["Agents", Users],
  ["Finance", IndianRupee],
  ["Reports", ChartNoAxesCombined],
  ["Settings", Settings],
  ["Owners", ContactRound],
  ["Agent Records", FileText],
] as const;
const masterActive = (page: number) => [1, 2, 3, 14, 15].includes(page);
const sidebarPages = [0, 1, 4, 5, 6, 7, 12, 8, 13, 9, 10, 11] as const;
const pagePaths = [
  "overview", "vehicles", "routes", "trips", "layouts", "seats", "counter",
  "manifest", "agents", "finance", "reports", "settings", "owners",
  "agent-records", "", "master",
];
const workspaceTabUrl = (page: number) => {
  const url = new URL(window.location.href);
  url.searchParams.set("view", "standalone");
  url.hash = pagePaths[page];
  return `${url.pathname}${url.search}${url.hash}`;
};
const navCaptions = [
  "Overview",
  "Vehicles",
  "Routes",
  "Trips",
  "Layouts",
  "Seats",
  "Counter",
  "Manifest",
  "Agents",
  "Finance",
  "Reports",
  "Settings",
  "Owners",
  "Agent Records",
];
const descriptions = [
  "Your car operator records, departures and recorded ticket sales.",
  "Manage vehicle details, seating capacity, ownership and document readiness.",
  "Connect cities. Keep every departure on schedule.",
  "Scheduled One-Way and Round-Trip car trip operations and seat inventory.",
  "Design and customize 4-passenger and 7-passenger top-down car seat charts.",
  "Real-time car seat inventory and availability maps.",
  "Search car trips, select individual seats, and calculate authoritative fares.",
  "Car passenger manifests, contact information and pickup/drop points.",
  "Manage travel agencies, approved credit balances and commission rates.",
  "Manage agency funds and approved credit with ledger-backed records.",
  "Understand operational performance and track car seat revenues.",
  "Manage your company, team and workspace preferences.",
  "Create vehicle owner accounts and view their login details.",
  "Review agent booking activity, confirmed sales and recorded commission.",
];
export function App({ demo = false }: { demo?: boolean }) {
  return (
    <WorkspaceProvider demo={demo}>
      <Dashboard />
    </WorkspaceProvider>
  );
}
function Dashboard() {
  const ws = useWorkspace();
  const standalone = new URLSearchParams(window.location.search).get("view") === "standalone";
  const canManageOwners = !ws.demo && ws.user.role === "operator_admin" &&
    ws.user.permissions.includes("fleet:write");
  const agentWorkspace = isAgentWorkspace(ws.user.role);
  const canViewAgentRecords = !ws.demo && ws.user.role === "operator_admin" &&
    ws.user.permissions.includes("finance:read");
  const pageLabel = (index: number) =>
    index === 15 ? "Master" :
      agentWorkspace && index === 0 ? "Bookings" : nav[index][0];
  const counterGuard = useRef<((proceed: () => void) => void) | null>(null);
  const [reportSection, setReportSection] = useState<"income" | "charts">("income");
  const permitted = (p: string) => ws.user.permissions.includes(p);
  const canOpenPage = (target: number) =>
    canOpenWorkspacePage(ws.user.role, target) &&
    (target !== 12 || canManageOwners) &&
    (target !== 13 || canViewAgentRecords) &&
    (target !== 7 || permitted("manifest:read")) &&
    (![9, 10].includes(target) || permitted("finance:read"));
  const readPage = () => {
    const target = pagePaths.indexOf(window.location.hash.slice(1).split("?")[0]);
    return target >= 0 && target !== 14 && canOpenPage(target) ? target : 0;
  };
  const routeNames = ws.records.routes.map((r) => r.route);
  const [page, setPage] = useState(readPage),
    [collapsed, setCollapsed] = useState(
      () => window.matchMedia?.("(max-width: 600px)")?.matches ?? false,
    ),
    [tripMasterTab, setTripMasterTab] = useState("services");
  const { bookings, buses: fleet, routes, fares, offers, refunds } = ws.records;
  const [toast, setToast] = useState(""),
    [detail, setDetail] = useState<Row | null>(null),
    [form, setForm] = useState<{
      title: string;
      fields: string[];
      record?: Row;
      save: (r: Row) => void | Promise<void>;
    } | null>(null);
  useEffect(() => {
    const syncPage = () => {
      setPage(readPage());
      setDetail(null);
    };
    syncPage();
    window.addEventListener("hashchange", syncPage);
    return () => window.removeEventListener("hashchange", syncPage);
  }, [ws.user.role, canManageOwners, canViewAgentRecords, permitted("manifest:read"), permitted("finance:read")]);
  const [notifications, setNotifications] = useState(false),
    [account, setAccount] = useState(false),
    [date, setDate] = useState(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date()),
    ),
    [reportFrom, setReportFrom] = useState("2026-11-01"),
    [chartPeriod, setChartPeriod] = useState("This month"),
    [chartMode, setChartMode] = useState<"area" | "bar">("area"),
    [settingsTab, setSettingsTab] = useState("Company profile"),
    [trip, setTrip] = useState(routeNames[0]);
  const profile = ws.demo
    ? {
        company: "Sree Kaleswari Travels",
        email: "operations@kaleswaritravels.in",
        phone: "+91 98490 12345",
        address: "Gachibowli, Hyderabad",
      }
    : ws.profile;
  const setProfile = ws.setProfile;
  const [report, setReport] = useState<Record<string, any>>({});
  useEffect(() => {
    if (!ws.demo && !agentWorkspace && permitted("finance:read"))
      api("/operator/reports/revenue?from=" + reportFrom + "&to=" + date)
        .then((r) => setReport(r.data))
        .catch((e) => ws.notify(e.message));
  }, [reportFrom, date, ws.revision]);
  const reportPoints = (report.dailyRevenue || []).map(
    (r: Record<string, any>) => ({
      day: r._id,
      revenue: r.grossPaise / 100,
      previous: 0,
    }),
  );
  const reportGross = (report.grossPaise || 0) / 100;
  const summary = ws.summary;
  const notify = (m: string) => setToast(m);
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(""), 4000);
      return () => clearTimeout(t);
    }
  }, [toast]);
  const navigate = (i: number) => {
    const proceed = () => {
      let target = i;
      if (i === 14) target = 3;
      else if (i === 16) target = 9;
      if (!canOpenPage(target)) return;
      if (window.location.hash !== `#${pagePaths[target]}`)
        window.history.pushState(null, "", `#${pagePaths[target]}`);
      setPage(target);
      setDetail(null);
    };
    if (page === 6 && i !== 6 && counterGuard.current)
      counterGuard.current(proceed);
    else proceed();
  };
  const edit = (kind: string, r?: Row) => {
    const fields =
      kind === "Bus"
        ? ["id", "name", "type", "capacity", "status"]
        : kind === "Route"
          ? [
              "source",
              "destination",
              "boarding",
              "dropping",
              "departure",
              "arrival",
              "durationMinutes",
              "status",
            ]
          : kind === "Fare"
            ? ["route", "weekday", "single", "weekend", "singleWeekend"]
            : ["id", "name", "discount", "period", "status"];
    setForm({
      title: (r ? "Edit " : "Add ") + kind.toLowerCase(),
      fields,
      record: r,
      save: async (values) => {
        await ws.save(kind, values, r);
        setForm(null);
        notify(kind + " saved");
      },
    });
  };
  const newBooking = () => {
    if (!ws.demo) {
      navigate(6);
      return;
    }
    setForm({
      title: "New booking",
      fields: ["passenger", "phone", "route", "seat"],
      save: async (values) => {
        await ws.newBooking(values, date);
        setForm(null);
        notify(
          "Booking pending payment. No ticket is issued until authoritative confirmation.",
        );
      },
    });
  };
  const cancelBookingModal = (record: Row) =>
    setForm({
      title: "Cancel ticket",
      fields: ["reason"],
      save: async (values) => {
        const cancelEndpoint =
          ws.user.role === "agent"
            ? `/agent/bookings/${record._id || record.id}/cancel`
            : `/operator/bookings/${record._id || record.id}/cancel`;
        await api(cancelEndpoint, {
          method: "POST",
          body: JSON.stringify({
            reason: String(values.reason || "").trim() || "Cancelled",
          }),
        });
        setForm(null);
        setDetail(null);
        await ws.refresh();
        notify("Ticket cancelled and seats released for rebooking.");
      },
    });

  const bookingCols: [string, string][] = [
    ["id", "Booking ID"],
    ["passenger", "Passenger"],
    ["route", "Route"],
    ["seat", "Seat"],
    ["fare", "Amount"],
    ["status", "Status"],
  ];
  const agentNavItems = [0, 6, 7].filter((i) => canOpenPage(i));
  const agentConfirmedCount = bookings.filter((b) => b.status === "Confirmed").length;
  const agentOtherCount = bookings.length - agentConfirmedCount;
  const agentConfirmedAmount = bookings
    .filter((b) => b.status === "Confirmed")
    .reduce((sum, b) => sum + Number(b.fare || 0), 0);
  return (
    <div
      className={`app workspace-crs ${!agentWorkspace && page !== 6 ? "ui-workspace" : ""} ${agentWorkspace ? "agent-owner-page" : ""} ${collapsed || standalone ? "sidebar-collapsed" : ""} ${page === 6 ? "is-booking-counter" : ""}`}
    >
      {agentWorkspace ? (
        <header className="agent-owner-header">
          <a
            className="agent-owner-brand-group"
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              navigate(0);
            }}
          >
            <img
              className="agent-owner-logo"
              src="/CRS.png"
              alt="CRS — Central Reservation System"
            />
            <span className="agent-owner-portal-tag">Agent</span>
          </a>
          <nav
            id="workspace-navigation"
            className="agent-owner-nav"
            aria-label="Workspace navigation"
          >
            {agentNavItems.map((i) => {
              const [, Icon] = nav[i];
              const caption = i === 0 ? "Bookings" : navCaptions[i];
              return (
                <a
                  key={i}
                  aria-label={pageLabel(i)}
                  title={pageLabel(i)}
                  aria-current={page === i ? "page" : undefined}
                  className={page === i ? "is-active" : undefined}
                  href={`#${pagePaths[i]}`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(i);
                  }}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{caption}</span>
                </a>
              );
            })}
          </nav>
          <div className="agent-owner-header-right">
            <span className="live">
              <i />
              {ws.error ? "Connection requires attention" : "Operator API connected"}
            </span>
            <button
              className="account"
              onClick={() => {
                setAccount(!account);
                setNotifications(false);
              }}
            >
              <span className="avatar">
                {ws.user.name
                  .split(" ")
                  .map((part) => part[0])
                  .slice(0, 2)
                  .join("")}
              </span>
              <span>
                <strong>{ws.user.name}</strong>
                <small>{workspaceRoleLabel(ws.user.role)}</small>
              </span>
              <ChevronDown size={14} />
            </button>
            {account && (
              <div className="header-popover account-pop">
                <strong>{profile.company}</strong>
                <p>Operator ID · {ws.user.operatorId}</p>
                <button className="text-btn" onClick={ws.logout}>
                  Sign out
                </button>
              </div>
            )}
          </div>
        </header>
      ) : (
      <aside className="sidebar" id="workspace-sidebar">
        <a
          className="brand"
          aria-label="CRS overview"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            navigate(0);
          }}
        >
          <img className="workspace-crs-logo" src="/CRS.png" alt="CRS ? Central Reservation System" />
        </a>
        <button className="workspace" onClick={() => setAccount(!account)}>
          <span className="operator-icon">
            {profile.company
              .split(" ")
              .map((s) => s[0])
              .slice(0, 2)
              .join("")}
          </span>
          {!collapsed && (
            <>
              <span>
                <strong>{profile.company || "Operator workspace"}</strong>
                <small>Operator account</small>
              </span>
              <ChevronDown size={14} />
            </>
          )}
        </button>
        <div className="nav-label">{collapsed ? "•••" : "WORKSPACE"}</div>
        <nav id="workspace-navigation" aria-label="Workspace navigation">
          {sidebarPages.map((i) => {
            const [label, Icon] = nav[i];
            if (!canOpenPage(i)) return null;
            if (i === 1) return (
              <a
                key="master"
                aria-label="Master"
                title="Master"
                aria-current={masterActive(page) ? "page" : undefined}
                className={masterActive(page) ? "nav-item active" : "nav-item"}
                href={workspaceTabUrl(15)}
                target="_blank"
                rel="noopener"
              >
                <Folders size={21} aria-hidden="true" />
                <span className="nav-caption" aria-hidden="true">Master</span>
              </a>
            );
            return (
              <React.Fragment key={label}>
                {i === 4 && (
                  <div className="nav-label">
                    {collapsed ? "•••" : "INVENTORY"}
                  </div>
                )}
                {(i === 12 || (i === 8 && !canManageOwners)) && (
                  <div className="nav-label">
                    {collapsed ? "•••" : "BUSINESS"}
                  </div>
                )}
                {i === 11 && <div className="nav-divider" />}
                <a
                  aria-label={pageLabel(i)}
                  title={pageLabel(i)}
                  aria-current={page === i ? "page" : undefined}
                  className={page === i ? "nav-item active" : "nav-item"}
                  href={i === 0 ? "#overview" : workspaceTabUrl(i)}
                  target={i === 0 ? undefined : "_blank"}
                  rel={i === 0 ? undefined : "noopener"}
                >
                  <Icon size={21} aria-hidden="true" />
                  <span className="nav-caption" aria-hidden="true">
                    {agentWorkspace && i === 0 ? "Bookings" : navCaptions[i]}
                  </span>
                </a>
              </React.Fragment>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          {!collapsed && (
            <div className="support">
              <span className="support-icon">
                <Headphones size={20} />
              </span>
              <strong>Here to keep you moving</strong>
              <p>Your operator support team.</p>
              <button
                onClick={() =>
                  notify(
                    "Contact your Aibus platform administrator for operator support.",
                  )
                }
              >
                Contact support
                <ArrowUpRight size={14} />
              </button>
            </div>
          )}
          <button
            className="collapse-btn"
            onClick={() => setCollapsed(!collapsed)}
            aria-label="Toggle sidebar"
          >
            <PanelLeftClose size={17} />
            {!collapsed && "Collapse sidebar"}
          </button>
        </div>
      </aside>
      )}
      <div className={agentWorkspace ? "agent-owner-shell" : "main-shell"}>
        {!agentWorkspace && (
        <header className="topbar">
          <div className="breadcrumb">
            {!standalone && <button
              className="sidebar-toggle"
              aria-label={collapsed ? "Show sidebar" : "Hide sidebar"}
              aria-expanded={!collapsed}
              aria-controls="workspace-sidebar"
              title={collapsed ? "Show sidebar" : "Hide sidebar"}
              onClick={() => setCollapsed(!collapsed)}
            >
              {collapsed ? <Menu size={21} /> : <X size={21} />}
            </button>}
            Workspace
            <ChevronRight size={13} />
            {masterActive(page) && page !== 15 && (
              <>
                <button
                  className="text-btn"
                  aria-label="All masters"
                  onClick={() => navigate(15)}
                >
                  Master
                </button>
                <ChevronRight size={13} />
              </>
            )}
            <strong>{pageLabel(page)}</strong>
          </div>
          <div className="header-right">
            <span className="live">
              <i />
              {ws.error
                ? "Connection requires attention"
                : "Operator API connected"}
            </span>
            <div className="header-divider" />
            <button
              className="notification icon-btn"
              aria-label="Notifications"
              onClick={() => {
                setNotifications(!notifications);
                setAccount(false);
              }}
            >
              <Bell size={19} />
              <i />
            </button>
            <button
              className="account"
              onClick={() => {
                setAccount(!account);
                setNotifications(false);
              }}
            >
              <span className="avatar">
                {ws.user.name
                  .split(" ")
                  .map((s) => s[0])
                  .slice(0, 2)
                  .join("")}
              </span>
              <span>
                <strong>{ws.user.name}</strong>
                <small>{workspaceRoleLabel(ws.user.role)}</small>
              </span>
              <ChevronDown size={14} />
            </button>
          </div>
          {notifications && (
            <div className="header-popover">
              <h3>Notifications</h3>
              {(ws.raw.notifications || []).length ? (
                (ws.raw.notifications || []).map((n) => (
                  <p key={n._id}>
                    <strong>{n.title}</strong>
                    <br />
                    {n.message}
                  </p>
                ))
              ) : (
                <p>No new operator notifications.</p>
              )}
              <button
                className="text-btn"
                onClick={async () => {
                  try {
                    await Promise.all(
                      (ws.raw.notifications || [])
                        .filter((n) => !n.readAt)
                        .map((n) =>
                          api(`/operator/notifications/${n._id}/read`, {
                            method: "PATCH",
                          }),
                        ),
                    );
                    setNotifications(false);
                    await ws.refresh();
                    notify("Notifications marked as read");
                  } catch (e) {
                    notify((e as Error).message);
                  }
                }}
              >
                Mark all as read
                <Check size={14} />
              </button>
            </div>
          )}
          {account && (
            <div className="header-popover account-pop">
              <strong>{profile.company}</strong>
              <p>Operator ID · {ws.user.operatorId}</p>
              {!agentWorkspace && (
                <button
                  className="text-btn"
                  onClick={() => {
                    navigate(10);
                    setAccount(false);
                  }}
                >
                  Manage account
                  <Settings size={15} />
                </button>
              )}
              <button className="text-btn" onClick={ws.logout}>
                Sign out
              </button>
            </div>
          )}
        </header>
        )}
        <main data-compact-header={!agentWorkspace && [1, 2, 3, 5, 7, 8, 9, 10, 11, 12, 13, 15].includes(page) ? "true" : undefined} data-master-compact={!agentWorkspace && [1, 2, 3, 15].includes(page) ? "true" : undefined} className={agentWorkspace ? "agent-owner-main" : standalone && page === 4 ? "standalone-layouts" : standalone && page === 15 ? "standalone-masters" : undefined}>
          {agentWorkspace ? (
            <div className="agent-owner-hero">
              <div className="agent-owner-hero-copy">
                <span className="agent-owner-eyebrow">
                  {profile.company.toUpperCase()} · {ws.user.operatorId?.slice(-8)}
                </span>
                <h1>
                  {page === 0 ? "Agent Bookings Portal" : pageLabel(page)}
                </h1>
                <p>
                  {ws.user.name} ·{" "}
                  {page === 0
                    ? "Find booking records, manage tickets, and cancel seats."
                    : descriptions[page]}
                </p>
              </div>
              <div className="agent-owner-hero-actions">
                {page === 0 && (
                  <label className="agent-owner-date-pill">
                    <CalendarDays size={15} />
                    <input
                      aria-label="Journey date"
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                    />
                  </label>
                )}
                {page === 0 && permitted("bookings:write") ? (
                  <button
                    type="button"
                    className="btn secondary agent-owner-hero-btn"
                    onClick={newBooking}
                  >
                    <Ticket size={15} /> New booking
                  </button>
                ) : page !== 0 ? (
                  <button
                    type="button"
                    className="btn secondary agent-owner-hero-btn"
                    onClick={() => navigate(0)}
                  >
                    <LayoutDashboard size={15} /> Back to bookings
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn secondary agent-owner-hero-btn"
                  onClick={() => void ws.refresh()}
                >
                  <RefreshCw size={15} /> Refresh
                </button>
              </div>
            </div>
          ) : (
            <>
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {profile.company.toUpperCase()}{" "}
                <span>· {ws.user.operatorId?.slice(-8)}</span>
              </div>
              <h1>
                {page === 0 && !agentWorkspace
                  ? "Your operations, at a glance."
                  : pageLabel(page)}
              </h1>
              <p>
                {agentWorkspace && page === 0
                  ? "Find booking records and open passenger and ticket details."
                  : descriptions[page]}
              </p>
            </div>
            <div className="heading-actions">
              {[0, 2, 3].includes(page) && (
                <label className="date-control">
                  <CalendarDays size={16} />
                  <input
                    aria-label="Journey date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
              )}
              {page === 0 && permitted("bookings:write") ? (
                <button className="btn primary" onClick={newBooking}>
                  <Plus size={16} />
                  New booking
                </button>
              ) : null}
            </div>
          </div>
          {(ws.demo || ![1, 2, 3, 5, 7, 8, 9, 10, 11, 12, 13, 15].includes(page)) && <div className="demo-strip">
            <span className="demo-dot" />
            {ws.demo
              ? "Demo workspace"
              : agentWorkspace
                ? "Agent workspace"
                : "Operator workspace"}
            <span className="demo-caption">
              {ws.demo
                ? "Sample operational data"
                : "Connected to operator API"}
            </span>
            <span className="today-pill">{date}</span>
          </div>}
            </>
          )}
          {page === 0 && !ws.demo && ws.user.role === "agent" && (
            <Panel title="Booking history">
              <BookingRecords
                initialAllHistory
                load={api}
                path="/agent/booking-records"
                cancelPath="/agent/bookings"
                onCancelled={() => void ws.refresh()}
              />
              <details>
                <summary>Manage bookings</summary>
                <DataTable rows={bookings} journeyDate={date} columns={bookingCols}
                  title="bookings" onView={setDetail} />
              </details>
            </Panel>
          )}
          {page === 0 && agentWorkspace && (
            <section aria-label="Agent summary" className="agent-owner-metrics">
              <div className="agent-owner-metric-card">
                <span className="agent-owner-metric-top">
                  <Ticket size={16} aria-hidden="true" />
                </span>
                <strong>{bookings.length}</strong>
                <span>Recorded bookings</span>
              </div>
              <div className="agent-owner-metric-card">
                <span className="agent-owner-metric-top">
                  <TicketCheck size={16} aria-hidden="true" />
                </span>
                <strong>{agentConfirmedCount}</strong>
                <span>Confirmed tickets</span>
              </div>
              <div className="agent-owner-metric-card">
                <span className="agent-owner-metric-top">
                  <TicketX size={16} aria-hidden="true" />
                </span>
                <strong>{agentOtherCount}</strong>
                <span>Pending / cancelled</span>
              </div>
              <div className="agent-owner-metric-card">
                <span className="agent-owner-metric-top">
                  <IndianRupee size={16} aria-hidden="true" />
                </span>
                <strong>{money(agentConfirmedAmount)}</strong>
                <span>Confirmed amount</span>
              </div>
            </section>
          )}
          {page === 0 && agentWorkspace && !ws.demo && <BookingAllowance agencyAgent={ws.user.role === "agent"} />}
          {page === 0 && agentWorkspace && (ws.demo || ws.user.role !== "agent") && (
            <Panel title="Booking history">
              {!ws.demo ? <BookingRecords initialAllHistory load={api} path="/operator/my-booking-records" cancelPath="/operator/bookings" onCancelled={() => void ws.refresh()} /> :
              <DataTable
                rows={bookings}
                journeyDate={date}
                columns={bookingCols}
                title="bookings"
                onView={setDetail}
                onCancel={!ws.demo && permitted("bookings:write") ? cancelBookingModal : undefined}
              />}
            </Panel>
          )}
          {page === 0 && !agentWorkspace && (
            <>
              <div className="stats-grid">
                {[
                  {
                    label: "Today's bookings",
                    value: String(summary.totalBookings || 0),
                    change: "Recorded bookings",
                    note: "today",
                    Icon: Ticket,
                    chart: [3, 5, 4, 6, 5, 8, 7, 10],
                  },
                  {
                    label: "Total ticket sales",
                    value: money((summary.grossPaise || 0) / 100),
                    change: "Gross sales",
                    note: "vs. yesterday",
                    Icon: IndianRupee,
                    chart: [3, 4, 3, 6, 5, 7, 7, 10],
                  },
                  {
                    label: "Active cars",
                    value: String(
                      fleet.filter((r) => r.status === "Active").length,
                    ),
                    change: `${fleet.length} total cars`,
                    note: `${fleet.filter((r) => r.status !== "Active").length} inactive`,
                    Icon: Car,
                    chart: [5, 5, 6, 6, 7, 7, 7, 8],
                  },
                  {
                    label: "Seats booked",
                    value: String(summary.occupancy || 0) + "%",
                    change: `${summary.bookedSeats || 0} / ${summary.totalSeats || 0}`,
                    note: `${summary.availableSeats || 0} seats available`,
                    Icon: Armchair,
                    chart: [2, 4, 4, 5, 7, 6, 8, 9],
                  },
                ].map((s, i) => (
                  <div className="stat-card" key={s.label}>
                    <div className="stat-top">
                      <span>{s.label}</span>
                      <span className={`stat-icon s${i}`}>
                        <s.Icon size={17} />
                      </span>
                    </div>
                    <div className="stat-body">
                      <strong>{s.value}</strong>
                      <div className="sparkline">
                        {s.chart.map((v, j) => (
                          <i
                            key={j}
                            style={{ height: v * 3, opacity: 0.25 + j * 0.09 }}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="stat-bottom">
                      <span className={i < 2 ? "positive" : ""}>
                        {s.change}
                      </span>
                      <small>{s.note}</small>
                    </div>
                  </div>
                ))}
              </div>
              <div className="overview-grid">
                <div className="overview-left">
                  <Panel
                    title="Revenue overview"
                    aside={
                      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                        <div className="segmented" role="group" aria-label="Chart type">
                          {(
                            [
                              ["area", "Area"],
                              ["bar", "Bar"],
                            ] as const
                          ).map(([mode, label]) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => setChartMode(mode)}
                              className={chartMode === mode ? "selected" : ""}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <div className="segmented" role="group" aria-label="Chart period">
                          {["This week", "This month"].map((p) => (
                            <button
                              key={p}
                              type="button"
                              onClick={() => setChartPeriod(p)}
                              className={chartPeriod === p ? "selected" : ""}
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                      </div>
                    }
                  >
                    <div className="chart-summary">
                      <div>
                        <strong>
                          {money((summary.grossPaise || 0) / 100)}
                        </strong>
                        <span className="growth">
                          <TrendingUp size={13} />
                          Recorded
                        </span>
                        <small>Actual recorded ticket value</small>
                      </div>
                      <div className="chart-legend">
                        <span>
                          <i />
                          This period
                        </span>
                        <span>
                          <i />
                          Previous period
                        </span>
                      </div>
                    </div>
                    <RevenueChart
                      weekly={chartPeriod === "This week"}
                      endDate={date}
                      chartType={chartMode}
                      points={(summary.dailyRevenue || []).map(
                        (r: Record<string, any>) => ({
                          day: r._id,
                          revenue: r.grossPaise / 100,
                          previous: 0,
                        }),
                      )}
                    />
                    <div className="chart-note">
                      <span>
                        <span className="tiny-dot" />
                        Revenue is based on confirmed ticket sales
                      </span>
                      <button className="text-btn" onClick={() => navigate(9)}>
                        View report
                        <ArrowRight size={13} />
                      </button>
                    </div>
                  </Panel>
                  <Panel
                    title="Route performance"
                    aside={
                      <button className="text-btn" onClick={() => navigate(2)}>
                        All routes
                        <ArrowUpRight size={14} />
                      </button>
                    }
                  >
                    <div className="performance-head">
                      <span>ROUTE</span>
                      <span>OCCUPANCY</span>
                      <span>REVENUE</span>
                    </div>
                    {routeNames.length === 0 && (
                      <p className="empty">No active routes yet. Add routes to see occupancy performance.</p>
                    )}
                    {routeNames.slice(0, 3).map((r, i) => (
                      <div className="performance-row" key={r}>
                        <div>
                          <span className="route-icon">
                            <Route size={16} />
                          </span>
                          <div>
                            <strong>{r}</strong>
                            <small>
                              {summary.routePerformance?.[i]?.trips || 0} trips
                            </small>
                          </div>
                        </div>
                        <div className="occupancy">
                          <div>
                            <i
                              style={{
                                width: `${summary.routePerformance?.[i]?.occupancy || 0}%`,
                              }}
                            />
                          </div>
                          <span>
                            {summary.routePerformance?.[i]?.occupancy || 0}%
                          </span>
                        </div>
                        <strong>
                          {summary.routePerformance?.[i]?.booked || 0} booked
                        </strong>
                      </div>
                    ))}
                  </Panel>
                </div>
                <div className="overview-right">
                  <Panel
                    title="Upcoming departures"
                    aside={
                      <span className="count">
                        {summary.upcomingDepartures?.length || 0} upcoming
                      </span>
                    }
                  >
                    <div className="departure-date">
                      <CalendarDays size={14} />
                      {date} <span>IST</span>
                    </div>
                    {(ws.demo
                      ? routes.slice(0, 3)
                      : (summary.upcomingDepartures || []).map(
                          (t: Record<string, any>) => {
                            const r = routes.find((r) => r.id === t.routeId);
                            return {
                              ...r,
                              id: t._id,
                              departure: new Intl.DateTimeFormat("en-IN", {
                                timeZone: "Asia/Kolkata",
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: false,
                              }).format(new Date(t.departureAt)),
                              route: r?.route || "Trip",
                              booked: (t.seats || []).filter(
                                (s: Record<string, any>) =>
                                  s.state === "booked",
                              ).length,
                              capacity: t.seats?.length,
                            };
                          },
                        )
                    ).map((r: Record<string, any>, i: number) => (
                      <div className="departure" key={r.id}>
                        <div className="departure-time">
                          <strong>{r.departure}</strong>
                          <span className={i === 0 ? "leaving" : ""}>
                            Scheduled
                          </span>
                        </div>
                        <h4>{r.route}</h4>
                        <p>
                          <Car size={13} />
                          {fleet[i]?.id || "Car"} <span>4/7-Pax Car</span>
                        </p>
                        <div className="departure-bottom">
                          <span>
                            <Users size={13} />
                            {r.booked || 0} / {r.capacity || 0} booked
                          </span>
                          <button
                            className="text-btn"
                            onClick={() => {
                              setTrip(r.route);
                              navigate(5);
                            }}
                          >
                            Manifest
                            <ArrowUpRight size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                    <button className="full-link" onClick={() => navigate(2)}>
                      View all departures
                      <ArrowRight size={14} />
                    </button>
                  </Panel>
                  <Panel title="Quick actions">
                    <div className="quick-actions">
                      {[
                        { Icon: Armchair, label: "Manage seats", target: 3 },
                        { Icon: Car, label: "Manage fleet", target: 1 },
                        { Icon: Tag, label: "Create offer", target: 8 },
                        { Icon: Download, label: "Download report", target: 9 },
                      ]
                        .filter(
                          ({ target }) =>
                            canOpenWorkspacePage(ws.user.role, target) &&
                            permitted(
                              target === 1
                                ? "fleet:write"
                                : target === 8
                                  ? "offers:write"
                                  : target === 9
                                    ? "finance:read"
                                    : "read",
                            ),
                        )
                        .map(({ Icon, label, target }) => (
                          <button
                            key={label}
                            onClick={() => {
                              navigate(target);
                              if (target === 1) edit("Bus");
                              if (target === 8) edit("Offer");
                            }}
                          >
                            <Icon size={18} />
                            <span>{label}</span>
                            <ChevronRight size={14} />
                          </button>
                        ))}
                    </div>
                  </Panel>
                </div>
              </div>
              {!ws.demo && permitted("agents:read") && permitted("finance:read") && (
                <AgentCommissionOverviewPanel onManageAgents={() => navigate(8)} />
              )}
              <div className="section-heading">
                <h3>
                  Recent bookings <span className="count">Today</span>
                </h3>
                <button className="text-btn" onClick={() => navigate(4)}>
                  View all bookings
                  <ArrowRight size={14} />
                </button>
              </div>
              <DataTable
                rows={bookings}
                journeyDate={date}
                columns={bookingCols}
                title="bookings"
                onView={setDetail}
              />
            </>
          )}
          {page === 1 && <CarMaster />}
          {page === 2 && <AreaMaster defaultTab="routes" />}
          {page === 3 && <CarTripMaster />}
          {page === 4 && <VehicleLayoutEditor />}
          {page === 5 && (
            <SeatInventory routes={routes} date={date} onDateChange={setDate} notify={notify} />
          )}
          {page === 6 && <BookingCounter navigationGuard={counterGuard} />}
          {page === 7 && <LiveManifest date={date} initialRoute={trip} />}
          {page === 8 && <AgentsPage />}
          {page === 9 && permitted("finance:read") && <FinanceHub date={date} onDateChange={setDate} onExport={async () => { try { await downloadRevenue(reportFrom, date); } catch (e) { notify((e as Error).message); } }} />}
          {page === 10 && (
            <>
              {!ws.demo && permitted("finance:read") && (
                <div className="crs-report-subnav" role="tablist" aria-label="Operator report modules">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={reportSection === "income"}
                    className={`crs-report-subnav-btn ${reportSection === "income" ? "active" : ""}`}
                    onClick={() => setReportSection("income")}
                  >
                    Booking & Income Reports
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={reportSection === "charts"}
                    className={`crs-report-subnav-btn ${reportSection === "charts" ? "active" : ""}`}
                    onClick={() => setReportSection("charts")}
                  >
                    Revenue Charts & Settlements
                  </button>
                </div>
              )}
              {!ws.demo && permitted("finance:read") && reportSection === "income" ? (
                <BookingIncomeReports />
              ) : (
                <>
                  <div className="report-range">
                <label>
                  From
                  <input
                    aria-label="Report from"
                    type="date"
                    value={reportFrom}
                    max={date}
                    onChange={(e) => setReportFrom(e.target.value)}
                  />
                </label>
                <label>
                  To
                  <input
                    aria-label="Report to"
                    type="date"
                    min={reportFrom}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
                <select
                  aria-label="Revenue period"
                  value={chartPeriod}
                  onChange={(e) => setChartPeriod(e.target.value)}
                >
                  <option>This month</option>
                  <option>This week</option>
                </select>
              </div>
              <MiniStats
                items={[
                  [money(reportGross), "Gross revenue"],
                  [
                    money((report.commissionPaise || 0) / 100),
                    "Recorded commission",
                  ],
                  [money((report.netEarningsPaise || 0) / 100), "Net earnings"],
                  [String(report.occupancy || 0) + "%", "Average occupancy"],
                ]}
              />
              <div className="reports-grid">
                <Panel title="Ticket sales & revenue">
                  <RevenueChart
                    weekly={chartPeriod === "This week"}
                    endDate={date}
                    points={reportPoints}
                  />
                </Panel>
                <Panel title="Route occupancy">
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart
                      data={routeNames.map((r, i) => ({
                        route: r.split(" → ")[1],
                        occupancy: report.routePerformance?.[i]?.occupancy || 0,
                      }))}
                    >
                      <CartesianGrid vertical={false} stroke="#edf1f3" />
                      <XAxis
                        dataKey="route"
                        fontSize={11}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis fontSize={11} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar
                        dataKey="occupancy"
                        fill="#146c74"
                        radius={[5, 5, 0, 0]}
                        barSize={35}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </Panel>
              </div>
              <DataTable
                key="settlements"
                rows={(ws.raw.settlements || []).map((r) =>
                  normalize("settlements", r),
                )}
                columns={[
                  ["id", "Settlement ID"],
                  ["date", "Settled on"],
                  ["amount", "Net amount"],
                  ["commission", "Commission"],
                    ["status", "Status"],
                  ]}
                  title="settlements"
                  exportable
                />
                </>
              )}
            </>
          )}
          {page === 11 && <LiveSettings />}
          {page === 12 && canManageOwners && <VehicleOwnersPage onOpenVehicles={() => navigate(1)} />}
          {page === 13 && canViewAgentRecords && (
            <AgentRecordsPage title="Agent records" staff={ws.raw.staff} />
          )}
          {page === 14 && <CarTripMaster />}
          {page === 15 && <MasterHub onOpen={navigate} />}
          {page === 16 && permitted("finance:read") && <FinanceHub />}
          <footer className="app-footer">
            <span>{agentWorkspace ? "© 2026 CRS · Agent Portal" : "© 2026 Aibus · Operator workspace"}</span>
            <span>
              <ShieldCheck size={12} />
              Built for journeys that matter.
            </span>
          </footer>
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={18} />
          {toast}
          <button
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {form && (
        <RecordForm
          {...form}
          onSave={form.save}
          onClose={() => setForm(null)}
        />
      )}
      {detail && (
        <Overlay
          title={
            detail.pnr
              ? "Booking details"
              : detail.id?.startsWith("RF")
                ? "Refund request"
                : "Record details"
          }
          onClose={() => setDetail(null)}
          drawer
        >
          <div className="detail-content">
            <div className="detail-hero">
              <span className="route-icon">
                {detail.pnr ? <Ticket size={24} /> : <Car size={24} />}
              </span>
              <h2>{detail.id}</h2>
              <Badge value={detail.status || "Active"} />
            </div>

            {(page === 0 || page === 4) &&
              !ws.demo &&
              ws.user.role !== "agent" &&
              permitted("bookings:write") &&
              detail.status === "Pending payment" && (
                <div style={{ margin: "10px 0" }}>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={async () => {
                      try {
                        const res = await api<any>(
                          `/operator/bookings/${detail._id || detail.id}/confirm-direct`,
                          { method: "POST" },
                        );
                        setDetail({
                          ...detail,
                          status: res.data.status,
                          paymentStatus: res.data.paymentStatus,
                          pnr: res.data.pnr || "Not issued",
                        });
                        void ws.refresh();
                      } catch (e: any) {
                        alert(e.message || "Failed to confirm booking");
                      }
                    }}
                  >
                    Confirm Booking & Mark Paid (Counter Cash)
                  </button>
                </div>
              )}
            {Object.entries(detail).map(([k, v]) => (
              <div className="detail-row" key={k}>
                <span>{k.replace(/^./, (s) => s.toUpperCase())}</span>
                <strong>{["fare", "amount"].includes(k) ? money(v) : v}</strong>
              </div>
            ))}
            {detail.pnr &&
              detail.pnr !== "Not issued" &&
              detail.status === "Confirmed" && (
                <div className="ticket-stub">
                  <div className="brand ticket-brand">
                    aibus <span>E-TICKET</span>
                  </div>
                  <h3>{detail.route}</h3>
                  <p>
                    {detail.passenger} · Seat {detail.seat}
                  </p>
                  <p>{detail.date} · Journey date shown in IST</p>
                  <strong>PNR {detail.pnr}</strong>
                  <div className="barcode" />
                  <small>Confirmed ticket</small>
                </div>
              )}
            <div className="detail-actions">
              {["Confirmed", "Pending payment"].includes(detail.status) &&
                detail.passenger &&
                !ws.demo &&
                (agentWorkspace || permitted("bookings:write") || permitted("refunds:write")) && (
                  <button
                    className="btn"
                    onClick={() =>
                      setForm({
                        title: "Cancel ticket",
                        fields: ["reason"],
                        save: async (values) => {
                          const cancelEndpoint =
                            ws.user.role === "agent"
                              ? `/agent/bookings/${detail._id || detail.id}/cancel`
                              : `/operator/bookings/${detail._id || detail.id}/cancel`;
                          await api(cancelEndpoint, {
                            method: "POST",
                            body: JSON.stringify({
                              reason:
                                String(values.reason || "").trim() ||
                                "Cancelled",
                            }),
                          });
                          setForm(null);
                          setDetail(null);
                          await ws.refresh();
                          notify(
                            "Ticket cancelled and seats released for rebooking.",
                          );
                        },
                      })
                    }
                  >
                    Cancel ticket
                  </button>
                )}
              {detail.pnr &&
                detail.pnr !== "Not issued" &&
                detail.status === "Confirmed" && (
                  <button
                    className="btn primary"
                    onClick={async () => {
                      try {
                        if (!ws.demo)
                          await api(
                            "/operator/bookings/" +
                              (detail._id || detail.id) +
                              "/ticket",
                          );
                        window.print();
                      } catch (error) {
                        notify((error as Error).message);
                      }
                    }}
                  >
                    <Printer size={16} />
                    Print e-ticket
                  </button>
                )}
              {page === 7 &&
                permitted("refunds:write") &&
                detail.status === "Requested" && (
                  <button
                    className="btn primary"
                    onClick={async () => {
                      try {
                        await api(
                          "/operator/refunds/" + detail.id + "/process",
                          { method: "POST" },
                        );
                        await ws.refresh();
                      } catch (error) {
                        notify((error as Error).message);
                      }
                    }}
                  >
                    Request refund processing
                  </button>
                )}
              <button className="btn" onClick={() => setDetail(null)}>
                Close details
              </button>
            </div>
          </div>
        </Overlay>
      )}
    </div>
  );
}
