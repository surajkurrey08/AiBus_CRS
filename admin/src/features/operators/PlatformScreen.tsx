import { ApiPartners } from "../platform/ApiPartners";
import { CityCatalog } from "../platform/CityCatalog";
import { OperationsConsole } from "../platform/OperationsConsole";
import "./assistance-notifications.css";
import { useEffect, useState } from "react";
import {
  Bell,
  LayoutDashboard,
  Building2,
  Car,
  Users,
  Ticket,
  Wallet,
  ChartNoAxesCombined,
  ClipboardList,
  UserCog,
  Settings,
  LogOut,
  Network,
  ShieldCheck,
  Menu,
  X,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { AdminNavIcon } from "./AdminNavIcons";
import { api, logout, type Identity } from "../../api/client";
import { AdminOwnersPanel } from "../owners/AdminOwnersPanel";
import { AdminVehicleDocumentsPanel } from "../owners/AdminVehicleDocumentsPanel";
import { AdminFinanceHub } from "../finance/AdminFinanceHub";
import { PlatformOverview } from "../platform/PlatformOverview";
import {
  PlatformWorkspace,
  PlatformReports,
  canPlatform,
} from "../platform/PlatformWorkspace";
import { PlatformUsers } from "../platform/PlatformUsers";
import { PlatformSettings } from "../platform/PlatformSettings";
import "./platform.css";
import "../platform/platform.css";
import "./admin-workspace.css";
import "../../../../integrations/workspace-ui/workspace.css";
import "./admin-clean.css";
const navigation = [
  {
    id: "overview",
    label: "Overview",
    group: "Overview",
    title: "Admin overview",
    icon: LayoutDashboard,
    permission: "platform:overview:read",
  },
  { id: "city-catalog", label: "City Master", group: "City Master", title: "Central City Master", icon: Building2, permission: "platform:settings:read" },
  {
    id: "operators",
    label: "Operator",
    group: "Operator",
    title: "Operator",
    icon: Building2,
    permission: "platform:operators:read",
  },
  {
    id: "owners",
    label: "Vehicle Owners",
    group: "Owners & Compliance",
    title: "Vehicle Owners & Settlements",
    icon: ShieldCheck,
    permission: "platform:operators:read",
  },
  {
    id: "vehicle-documents",
    label: "Vehicle Documents",
    group: "Owners & Compliance",
    title: "Vehicle Document Management",
    icon: ClipboardList,
    permission: "platform:operators:read",
  },
  {
    id: "api-partners",
    label: "API Partners",
    group: "Operations & Partners",
    title: "API partner management",
    icon: Network,
    permission: "platform:partners:read",
  },
  {
    id: "monitor",
    label: "Cars & Trips",
    group: "Operations & Partners",
    title: "Car fleet and trip monitoring",
    icon: Car,
    permission: "platform:monitor:read",
  },
  {
    id: "agencies",
    label: "Agencies",
    group: "Operations & Partners",
    title: "Operator agency oversight",
    icon: Users,
    permission: "platform:agencies:read",
  },
  {
    id: "bookings",
    label: "Bookings",
    group: "Bookings",
    title: "Central bookings",
    icon: Ticket,
    permission: "platform:bookings:read",
  },
  {
    id: "finance",
    label: "Finance",
    group: "Finance & Reports",
    title: "Financial oversight",
    icon: Wallet,
    permission: "platform:finance:read",
  },
  {
    id: "reports",
    label: "Reports",
    group: "Finance & Reports",
    title: "Platform reports",
    icon: ChartNoAxesCombined,
    permission: "platform:reports:read",
  },
  {
    id: "audit",
    label: "Audit Logs",
    group: "Admin & Settings",
    title: "Security and audit history",
    icon: ClipboardList,
    permission: "platform:audit:read",
  },
  {
    id: "users",
    label: "Admin Users & Roles",
    group: "Admin & Settings",
    title: "Admin users and roles",
    icon: UserCog,
    permission: "platform:staff:write",
  },
  {
    id: "settings",
    label: "Settings",
    group: "Admin & Settings",
    title: "Platform settings",
    icon: Settings,
    permission: "platform:settings:read",
  },
];
type AssistanceAlert = {
  id: string;
  ownerName: string;
  vehicleRegistration: string;
  requestCode: string;
};

function AssistanceNotifications({ onOpen }: { onOpen: (id: string) => void }) {
  const [alerts, setAlerts] = useState<AssistanceAlert[]>([]);
  const [count, setCount] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      try {
        const { data } = await api<{ items: AssistanceAlert[]; pagination: { total: number } }>(
          "/platform/vehicle-document-requests?tab=assistance_requested&limit=10",
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        if (!Array.isArray(data?.items) || typeof data.pagination?.total !== "number") {
          setFailed(true);
          return;
        }
        setAlerts(data.items);
        setCount(data.pagination.total);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 30000);
      }
    }
    void refresh();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, []);

  return <details className="admin-assistance-alerts">
    <summary className="btn" aria-label={`Document assistance notifications (${count} pending)`}>
      <Bell size={16} aria-hidden="true" /><span aria-live="polite">{count || ""}</span>
    </summary>
    <div className="admin-assistance-list">
      <strong>Document assistance ? {count} pending</strong>
      {failed && <p role="status">Unable to refresh requests. Retrying shortly.</p>}
      {!failed && !count && <p>No pending assistance requests.</p>}
      {alerts.map((alert) => (
        <button key={alert.id} className="btn" onClick={(event) => {
          event.currentTarget.closest("details")?.removeAttribute("open");
          onOpen(alert.id);
        }}>
          <strong>{alert.ownerName}</strong>
          <span>{alert.vehicleRegistration} ? {alert.requestCode}</span>
        </button>
      ))}
      {count > alerts.length && <button className="btn" onClick={(event) => {
        event.currentTarget.closest("details")?.removeAttribute("open");
        onOpen("");
      }}>View all pending requests</button>}
    </div>
  </details>;
}

export function PlatformScreen({ user }: { user: Identity }) {
  const available = navigation.filter((n) => canPlatform(user, n.permission));
  const groups = Array.from(new Set(available.map((i) => i.group)));
  const [page, setPage] = useState(() => {
    if (new URLSearchParams(window.location.search).has("documentCase") && available.some((item) => item.id === "vehicle-documents")) return "vehicle-documents";
    return available[0]?.id || "";
  });
  const [assistanceSelection, setAssistanceSelection] = useState<{ id: string; revision: number }>();
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const collapsed = !pinned && !hovered && !navigationOpen;
  const active = available.find((n) => n.id === page) || available[0];
  function navigateWorkspace(id: string) {
    const url = new URL(window.location.href);
    if (url.searchParams.has("documentCase")) {
      url.searchParams.delete("documentCase");
      window.history.replaceState(null, "", url);
    }
    setAssistanceSelection(undefined);
    setPage(id);
  }

  useEffect(() => {
    function restoreCasePage() {
      if (new URLSearchParams(window.location.search).has("documentCase") &&
        canPlatform(user, "platform:operators:read")) setPage("vehicle-documents");
    }
    window.addEventListener("popstate", restoreCasePage);
    return () => window.removeEventListener("popstate", restoreCasePage);
  }, [user]);

  function toggleGroup(grp: string) {
    setCollapsedGroups((prev) => ({ [grp]: !(prev[grp] ?? true) }));
  }
  useEffect(() => {
    document.title = (active?.title || "Access required") + " | AIBUS Admin";
  }, [active?.title]);
  useEffect(() => {
    if (!navigationOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNavigationOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [navigationOpen]);
  return (
    <div className={`platform-admin workspace-crs ui-workspace${navigationOpen ? " navigation-open" : ""}${!pinned ? " rail-layout" : ""}${collapsed ? " admin-sidebar-collapsed" : ""}`} data-section={active?.id || ""}>
      {navigationOpen && <button className="admin-nav-backdrop" aria-label="Close navigation" onClick={() => setNavigationOpen(false)} />}
      <aside
        className="platform-sidebar"
        id="admin-navigation"
        onPointerEnter={(e) => { if (e.pointerType !== "touch") setHovered(true); }}
        onPointerLeave={(e) => { if (e.pointerType !== "touch") { setHovered(false); setCollapsedGroups({}); } }}
      >
        <div className="platform-brand">
          <button
            type="button"
            className="admin-rail-toggle"
            aria-label={pinned ? "Collapse navigation" : "Expand navigation"}
            title={pinned ? "Collapse navigation" : "Expand navigation"}
            onClick={() => setPinned((v) => !v)}
          >
            <Menu size={17} strokeWidth={2.2} />
          </button>
          {!collapsed && (
            <img className="platform-crs-logo" src="/CRS.png" alt="CRS — Central Reservation System" />
          )}
        </div>
        <nav aria-label="Admin navigation">
          {groups.map((grp) => {
            const groupItems = available.filter((i) => i.group === grp);
            if (groupItems.length === 1) {
              const item = groupItems[0];
              const isActive = active?.id === item.id;
              return (
                <div key={grp} className="admin-nav-group">
                  <button
                    type="button"
                    aria-label={item.label}
                    title={item.label}
                    className={`${collapsed ? "admin-rail-btn " : ""}${isActive ? "active" : ""}`.trim()}
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => { navigateWorkspace(item.id); setNavigationOpen(false); }}
                  >
                    <span className="admin-nav-icon-wrap" aria-hidden="true">
                      <AdminNavIcon id={item.id} size={collapsed ? 20 : 19} />
                    </span>
                    {!collapsed && <span className="admin-nav-text">{item.label}</span>}
                  </button>
                </div>
              );
            }
            const activeInGroup = active?.group === grp;
            const isGroupCollapsed = (collapsedGroups[grp] ?? true) && !collapsed;
            return (
              <div key={grp} className="admin-nav-group">
                <button
                  type="button"
                  aria-label={collapsed ? grp : undefined}
                  title={grp}
                  aria-expanded={collapsed ? undefined : !isGroupCollapsed}
                  className={collapsed ? `admin-rail-btn ${activeInGroup ? "active" : ""}`.trim() : "admin-nav-group-label"}
                  onClick={() => {
                    if (collapsed) {
                      setPinned(true);
                      setCollapsedGroups({ [grp]: false });
                    } else {
                      toggleGroup(grp);
                    }
                  }}
                >
                  <span className="admin-nav-group-heading">
                    <span className="admin-nav-icon-wrap" aria-hidden="true">
                      <AdminNavIcon id={grp} size={collapsed ? 20 : 19} />
                    </span>
                    {!collapsed && <span>{grp}</span>}
                  </span>
                  {!collapsed && (isGroupCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />)}
                </button>
                {!collapsed && !isGroupCollapsed && groupItems.map((item) => {
                  const isActive = active?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`admin-nav-child ${isActive ? "active" : ""}`}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => { navigateWorkspace(item.id); setNavigationOpen(false); }}
                    >
                      <span className="admin-nav-icon-wrap" aria-hidden="true">
                        <AdminNavIcon id={item.id} size={17} />
                      </span>
                      <span className="admin-nav-text">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
          <div className="admin-nav-group admin-nav-logout">
            <button
              type="button"
              className={collapsed ? "admin-rail-btn" : undefined}
              onClick={() => void logout()}
              title="Logout"
              aria-label="Logout"
            >
              <span className="admin-nav-icon-wrap" aria-hidden="true">
                <AdminNavIcon id="logout" size={19} />
              </span>
              {!collapsed && <span className="admin-nav-text">Logout</span>}
            </button>
          </div>
        </nav>
      </aside>
      <div className="platform-main">
        <header className="platform-topbar">
          <div className="admin-breadcrumb"><button className="btn admin-nav-toggle" aria-label={navigationOpen ? "Close menu" : "Open menu"} aria-expanded={navigationOpen} aria-controls="admin-navigation" onClick={() => setNavigationOpen(v => !v)}>{navigationOpen ? <X size={20} /> : <Menu size={20} />}</button><span>Workspace</span><ChevronRight size={14} /><strong>{active?.label || "Access required"}</strong></div>
          <div>
            {available.some((item) => item.id === "vehicle-documents") && (
              <AssistanceNotifications onOpen={(id) => {
                setAssistanceSelection((previous) => ({ id, revision: (previous?.revision || 0) + 1 }));
                setPage("vehicle-documents");
              }} />
            )}
            <div className="admin-identity"><span className="admin-avatar" aria-hidden="true">{user.name.slice(0, 1).toUpperCase()}</span><div><strong>{user.name}</strong><small>{user.platformProfile || "Super Admin"}</small></div></div>
            <button className="btn" onClick={() => void logout()}>
              <LogOut size={16} />
              Sign out
            </button>
          </div>
        </header>
        <main className={`platform-content${active?.id === "overview" ? " admin-overview-page" : ""}`}>
          <div className="page-heading">
            <div className="admin-page-heading-copy">
              <div className="admin-heading-title-row">
                <h1>{active?.title || "No authorized modules"}</h1>
                {active?.id === "overview" && (
                  <span className="admin-role-pill">{user.platformProfile || "Super Admin"}</span>
                )}
              </div>
              {active?.id !== "overview" && active?.id !== "vehicle-documents" && (
                <p>
                  {active?.id === "owners" ? "Owner accounts, connected operators and fleet verification." : active?.id === "operators" ? "Onboard operators, review accounts and manage platform access." : active?.id === "finance" ? "Review payments, settlements and financial activity." : "Manage accounts, fleet and daily operations."}
                </p>
              )}
            </div>
            {active?.id === "overview" && (
              <div className="admin-overview-shortcuts" aria-label="Quick workspace shortcuts">
                {[
                  { id: "operators", label: "Manage Operators", navIcon: "operators" },
                  { id: "owners", label: "Owner Directory", navIcon: "owners" },
                  { id: "vehicle-documents", label: "Document Queue", navIcon: "vehicle-documents" },
                ]
                  .filter((item) => available.some((navItem) => navItem.id === item.id))
                  .map(({ id, label, navIcon }) => (
                    <button
                      key={id}
                      type="button"
                      className="admin-shortcut-pill"
                      onClick={() => navigateWorkspace(id)}
                    >
                      <span aria-hidden="true"><AdminNavIcon id={navIcon} size={16} /></span>
                      <strong>{label}</strong>
                    </button>
                  ))}
              </div>
            )}
          </div>
          {!active ? (
            <p role="alert">
              Ask an authorized Super Admin to assign the required functional
              permissions.
            </p>
          ) : active.id === "overview" ? (
            <PlatformOverview />
          ) : active.id === "city-catalog" ? (
            <CityCatalog user={user} />
          ) : active.id === "api-partners" ? (
            <ApiPartners user={user} />
          ) : active.id === "owners" ? (
            <AdminOwnersPanel user={user} />
          ) : active.id === "vehicle-documents" ? (
            <AdminVehicleDocumentsPanel key={assistanceSelection?.revision} user={user} assistanceCaseId={assistanceSelection?.id} />
          ) : active.id === "finance" ? (
            <AdminFinanceHub user={user} />
          ) : active.id === "monitor" ? (
            <>
              <OperationsConsole user={user} />
              <PlatformWorkspace user={user} section="monitor" />
            </>
          ) : active.id === "reports" ? (
            <PlatformReports user={user} />
          ) : active.id === "users" ? (
            <PlatformUsers user={user} />
          ) : active.id === "settings" ? (
            <PlatformSettings user={user} />
          ) : (
            <PlatformWorkspace
              key={active.id}
              user={user}
              section={active.id}
            />
          )}
        </main>
      </div>
    </div>
  );
}
