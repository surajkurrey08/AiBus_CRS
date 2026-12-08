import { OwnerSosPage } from "../features/emergency/OwnerSosPage";
import { OwnerConnections } from "../features/operators/OwnerConnections";
import { OwnerStatementsPage, OwnerFleetSafetyPage } from "../features/workspace/OwnerWorkspacePages";
import { WorkspaceSummary } from "../features/workspace/shared";
import "../features/workspace/owner-workspace.css";
import { useEffect, useState } from "react";

import { ArrowRight, Bell, Building2, Bus, CalendarClock, CarFront, ChevronDown, ChevronRight, Eye, EyeOff, FileCheck2, Home, LockKeyhole, LogOut, Mail, Menu, ShieldCheck, Siren, Ticket, User, UserCircle, BarChart3 } from "lucide-react";
import { OwnerNavIcon } from "./OwnerNavIcons";
import { login, logout, ownerPanelApi, refresh, type Identity } from "../api";
import { OwnerDashboard } from "../features/dashboard/OwnerDashboard";

import { MyVehiclesPage } from "../features/vehicles/MyVehiclesPage";

import { OwnerBookingsPage } from "../features/bookings/OwnerBookingsPage";
import { OwnerTripsPage } from "../features/trips/OwnerTripsPage";



import { ComplianceDocumentsPage } from "../features/compliance/CompliancePages";
import { VehicleDocumentRequestsPage } from "../features/compliance/VehicleDocumentRequestsPage";



import { OwnerNotificationsPage, OwnerProfilePage } from "../features/account/OwnerAccountPages";





import "../styles/owner-portal.css";
import "../styles/onetrip-dashboard.css";
import "../../../integrations/workspace-ui/workspace.css";

type NavItem = {
  id: string;
  label: string;
  group: string;
  icon: typeof Home;
  permission?: string;
};

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Dashboard", group: "Overview", icon: Home, permission: "dashboard:view" },
  { id: "vehicles", label: "My Vehicles & Photos", group: "Fleet and Operations", icon: Bus, permission: "vehicles:view" },
  { id: "safety-check", label: "Fleet Safety Check", group: "Fleet and Operations", icon: ShieldCheck, permission: "vehicles:view" },
  { id: "document-requests", label: "Vehicle Document Requests", group: "Fleet and Operations", icon: FileCheck2, permission: "documents:view" },
  { id: "documents", label: "Vehicle Documents", group: "Fleet and Operations", icon: FileCheck2, permission: "documents:view" },
  { id: "trips", label: "Routes & Today's Operations", group: "Fleet and Operations", icon: CalendarClock, permission: "services:view" },
  { id: "operators", label: "Owner API Connections", group: "Fleet and Operations", icon: Building2, permission: "vehicles:view" },
  { id: "bookings-all", label: "My Vehicle Bookings", group: "Booking Management", icon: Ticket, permission: "bookings:view" },
  { id: "invoices", label: "Reports", group: "Finance", icon: BarChart3, permission: "settlements:view" },
  { id: "sos-alerts", label: "SOS - Contact Admin", group: "Emergency", icon: Siren, permission: "emergency:view" },
  { id: "notifications", label: "Notifications & Renewals", group: "Account", icon: Bell },
  { id: "profile", label: "My Profile", group: "Account", icon: User },
];

export function OwnerPortalShell({
  user,
  onSignOut,
}: {
  user: Identity;
  onSignOut: () => void;
}) {
  const [page, setPage] = useState(() => {
    const id = window.location.pathname.replace(/^\/+|\/+$/g, "");
    return NAV_ITEMS.some(item => item.id === id) ? id : "dashboard";
  });
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const collapsed = !pinned && !hovered && !mobileOpen;
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [profileInfo, setProfileInfo] = useState<{
    ownerName?: string;
    permissions: string[];
    unreadNotificationsCount: number;
    defaultDateRange?: string;
    teamRole?: string;
  }>({
    permissions: user.ownerPermissions || [
      "dashboard:view", "vehicles:view", "services:view", "team:view", "team:manage", "services:request", "assignments:request", "tutorials:view", "feedback:view", "feedback:manage",
      "bookings:view",
      "refunds:view",
      "vehicles:submit",
      "vehicles:edit",
      "finance:view",
      "settlements:view",
      "reports:export",
      "maintenance:view",
      "maintenance:manage",
      "documents:view",
      "documents:manage",
      "drivers:manage",
      "fuel:manage",
      "inspections:manage",
      "expenses:manage",
      "tracking:view",
      "tracking:manage",
      "emergency:view",
      "emergency:manage",
      "providers:manage",
      "replacements:manage",
      "claims:manage",
    ],
    unreadNotificationsCount: 0,
  });

  function refreshHeaderMeta() {
    ownerPanelApi
      .profile()
      .then((res) => {
        if (res?.data) {
          setProfileInfo({
            ownerName: res.data.name || user.name,
            permissions: res.data.permissions || [],
            teamRole: res.data.teamRole || "Primary Owner",
            unreadNotificationsCount: res.data.unreadNotificationsCount || 0,
            defaultDateRange: res.data.preferences?.defaultDateRange || "thisMonth",
          });
        }
      })
      .catch(() => {});
  }

  useEffect(() => {
    refreshHeaderMeta();
  }, [user.id]);

  const isReadOnlyTeam = profileInfo.teamRole === "Read Only Viewer";
  const visibleItems = NAV_ITEMS.filter(
    (item) =>
      !item.permission || profileInfo.permissions.includes(item.permission),
  );
  const groups = Array.from(new Set(visibleItems.map((i) => i.group)));
  const activeItem =
    visibleItems.find((i) => i.id === page) || visibleItems[0];

  useEffect(() => {
    document.title = `${activeItem?.label || "Owner Portal"} | TripOne Owner Portal`;
  }, [activeItem?.label]);

  useEffect(() => {
    const path = `/${activeItem?.id || "dashboard"}`;
    if (window.location.pathname !== path) window.history.replaceState(null, "", path);
  }, [activeItem?.id]);

  useEffect(() => {
    const syncPage = () => {
      const id = window.location.pathname.replace(/^\/+|\/+$/g, "");
      setPage(NAV_ITEMS.some(item => item.id === id) ? id : "dashboard");
      setMobileOpen(false);
    };
    window.addEventListener("popstate", syncPage);
    return () => window.removeEventListener("popstate", syncPage);
  }, []);

  function selectPage(id: string) {
    if (window.location.pathname !== `/${id}`) window.history.pushState(null, "", `/${id}`);
    setPage(id);
    setMobileOpen(false);
  }

  function toggleGroup(grp: string) {
    setCollapsedGroups((prev) => ({ [grp]: !(prev[grp] ?? true) }));
  }

  return (
    <div className={`op-shell ui-workspace ${!pinned ? "rail-layout" : ""} ${collapsed ? "collapsed" : ""}`}>
      <aside className={`op-sidebar ${mobileOpen ? "open" : ""}`} onPointerEnter={e => { if (e.pointerType !== "touch") setHovered(true); }} onPointerLeave={e => { if (e.pointerType !== "touch") { setHovered(false); setCollapsedGroups({}); } }}>
        <div className="op-brand">
          <div className="op-brand-title">
            <button
              type="button"
              className="op-rail-menu-btn"
              aria-label={pinned ? "Collapse navigation" : "Expand navigation"}
              onClick={() => setPinned((p) => !p)}
            >
              <Menu size={17} strokeWidth={2.2} />
            </button>
            {!collapsed && <span className="op-brand-wordmark op-owner-name" title={profileInfo.ownerName || user.name}>{profileInfo.ownerName || user.name}</span>}
          </div>
        </div>

        <nav aria-label="Owner navigation" style={{ display: "grid", gap: 3 }}>
          {collapsed && ["Overview", ...groups.filter(g => g !== "Overview")].filter(g => groups.includes(g)).map(grp => {
            const groupItems = visibleItems.filter((i) => i.group === grp);
            const activeInGroup = activeItem?.group === grp;
            const iconKey = groupItems.length === 1 ? groupItems[0].id : grp;
            return (
              <button
                key={grp}
                type="button"
                className={`op-nav-btn op-rail-button ${activeInGroup ? "active" : ""}`}
                aria-label={groupItems.length === 1 ? groupItems[0].label : grp}
                title={groupItems.length === 1 ? groupItems[0].label : grp}
                onClick={() => {
                  if (groupItems.length === 1) {
                    selectPage(groupItems[0].id);
                  } else {
                    setPinned(true);
                    setCollapsedGroups({ [grp]: false });
                  }
                }}
              >
                <OwnerNavIcon id={iconKey} size={20} />
              </button>
            );
          })}
          {!collapsed && groups.map((grp) => {
            const groupItems = visibleItems.filter((i) => i.group === grp);
            if (groupItems.length === 1) {
              const item = groupItems[0];
              const active = activeItem?.id === item.id;
              return (
                <div key={grp} className="op-nav-group">
                  <button
                    type="button"
                    className={`op-nav-btn ${active ? "active" : ""}`}
                    aria-current={active ? "page" : undefined}
                    onClick={() => selectPage(item.id)}
                    style={{ minHeight: 38 }}
                  >
                    <span className="op-nav-icon-wrap" aria-hidden="true"><OwnerNavIcon id={item.id} size={20} /></span>
                    <span>{item.label}</span>
                    {item.id === "notifications" &&
                      profileInfo.unreadNotificationsCount > 0 && (
                        <span className="op-nav-badge">
                          {profileInfo.unreadNotificationsCount}
                        </span>
                      )}
                  </button>
                </div>
              );
            }
            const isGroupCollapsed = (collapsedGroups[grp] ?? true) && !collapsed;
            return (
              <div key={grp} className="op-nav-group">
                {!collapsed && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(grp)}
                    aria-expanded={!isGroupCollapsed}
                    className="op-nav-group-label"
                  >
                    <span className="op-nav-group-heading"><span className="op-nav-icon-wrap" aria-hidden="true"><OwnerNavIcon id={grp} size={20} /></span><span>{grp}</span></span>
                    {isGroupCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  </button>
                )}
                {!isGroupCollapsed &&
                  groupItems.map((item) => {
                      const active = activeItem?.id === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`op-nav-btn ${active ? "active" : ""}`}
                          aria-current={active ? "page" : undefined}
                          onClick={() => selectPage(item.id)}
                        >
                          <span className="op-nav-icon-wrap" aria-hidden="true"><OwnerNavIcon id={item.id} size={18} /></span>
                          {!collapsed && <span>{item.label}</span>}
                          {!collapsed &&
                            item.id === "notifications" &&
                            profileInfo.unreadNotificationsCount > 0 && (
                              <span className="op-nav-badge">
                                {profileInfo.unreadNotificationsCount}
                              </span>
                            )}
                        </button>
                      );
                    })}
              </div>
            );
          })}

          <div className="op-nav-group" style={{ marginTop: 4 }}>
            <button
              type="button"
              className="op-nav-btn"
              onClick={onSignOut}
              title="Logout"
            >
              <span className="op-nav-icon-wrap" aria-hidden="true"><OwnerNavIcon id="logout" size={19} /></span>
              {!collapsed && <span>Logout</span>}
            </button>
          </div>
        </nav>
      </aside>

      <div className="op-main">
        <header className="op-topbar">
          <div className="op-topbar-left">
            <button
              type="button"
              className="op-btn op-mobile-toggle"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen((o) => !o)}
            >
              <Menu size={18} />
            </button>
            <div className="op-product-title" aria-label="TripOne Owner"><strong><span>Trip</span><span>One</span></strong><span className="op-wordmark-tag"><span>O</span><span>WN</span><span>ER</span></span></div>
          </div>
          <div className="op-topbar-right">
            <button
              type="button"
              className="op-btn"
              onClick={() => selectPage("notifications")}
              aria-label="Notifications"
            >
              <Bell size={16} />
              {profileInfo.unreadNotificationsCount > 0 && (
                <span>({profileInfo.unreadNotificationsCount})</span>
              )}
            </button>
            <button
              type="button"
              className="op-btn"
              onClick={() => selectPage("profile")}
            >
              <UserCircle size={16} />
              <span>{user.name}</span>
            </button>
            <button
              type="button"
              className="op-btn"
              onClick={onSignOut}
            >
              <LogOut size={16} />
              <span>Sign out</span>
            </button>
          </div>
        </header>

        <main className={`op-content ${activeItem?.id === "dashboard" ? "ot-dashboard-page" : ""} ${isReadOnlyTeam ? "ow-read-only" : ""}`}>{activeItem?.id === "dashboard" ? <section className="op-welcome" aria-label="Welcome to TripOne"><div className="op-welcome-copy"><img src="/images/fleet-banner-coach.jpg" alt="TripOne Fleet" className="ot-welcome-thumb" /><div className="ot-welcome-text"><span className="op-workspace-eyebrow">TRIPONE / OWNER HOME</span><h2>Your fleet, in focus.</h2><p>{user.name}, here is your business at a glance.</p></div><span className="op-workspace-role">{profileInfo.teamRole || "Vehicle Owner"}</span></div><div className="op-welcome-tools"><div className="op-tools-heading"><span>Workspace shortcuts</span><small>Choose where to start</small></div><div className="op-welcome-actions">{[{ id: "safety-check", title: "Fleet Safety Check", detail: "Review your vehicle documents" }, { id: "operators", title: "Owner API Connections", detail: "Manage your operator partnerships" }, { id: "sos-alerts", title: "SOS - Contact Admin", detail: "Report a vehicle emergency" }].filter(link => visibleItems.some(item => item.id === link.id)).map(link => <button key={link.id} type="button" onClick={() => selectPage(link.id)}><span aria-hidden="true"><OwnerNavIcon id={link.id} size={18} /></span><span><strong>{link.title}</strong><small>{link.detail}</small></span><ChevronRight size={18} /></button>)}</div></div></section> : <section className="op-page-hero" aria-label="TripOne workspace"><div><span className="op-hero-tag">TripOne Owner Portal</span><h2>{activeItem?.label}</h2><p>{user.name} - Your fleet, operators and earnings in one place.</p></div><span className="op-hero-role">{profileInfo.teamRole || "Vehicle Owner"}</span></section>}

          {activeItem?.id === "dashboard" && (profileInfo.permissions.includes("finance:view") ? <OwnerDashboard defaultPreset={profileInfo.defaultDateRange} /> : <WorkspaceSummary />)}
          {activeItem?.id === "vehicles" && <MyVehiclesPage permissions={profileInfo.permissions} />}
          {activeItem?.id === "safety-check" && <OwnerFleetSafetyPage permissions={profileInfo.permissions} />}
          {activeItem?.id === "document-requests" && <VehicleDocumentRequestsPage />}
          {activeItem?.id === "documents" && <ComplianceDocumentsPage />}
          {activeItem?.id === "trips" && <OwnerTripsPage />}
          {activeItem?.id === "operators" && <OwnerConnections />}
          {activeItem?.id === "bookings-all" && <OwnerBookingsPage defaultCategory="all" permissions={profileInfo.permissions} />}
          {activeItem?.id === "invoices" && <OwnerStatementsPage permissions={profileInfo.permissions} />}
          {activeItem?.id === "sos-alerts" && <OwnerSosPage />}
          {activeItem?.id === "notifications" && <OwnerNotificationsPage onReadChange={refreshHeaderMeta} />}
          {activeItem?.id === "profile" && <fieldset disabled={Boolean(profileInfo.teamRole && profileInfo.teamRole !== "Primary Owner")} style={{ border: 0, padding: 0, margin: 0 }}><OwnerProfilePage /></fieldset>}

        </main>
      </div>
    </div>
  );
}

export function OwnerPortalApp() {
  const [user, setUser] = useState<Identity>();
  const [starting, setStarting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    let active = true;
    refresh()
      .then((identity) => {
        if (active) setUser(identity);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setStarting(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function signOut() {
    setError("");
    try {
      await logout();
      window.history.replaceState(null, "", "/login");
      setUser(undefined);
    } catch (issue) {
      setError((issue as Error).message);
    }
  }

  if (starting) {
    return (
      <main
        style={{
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          background: "#f4f6f9",
          color: "var(--op-navy)",
        }}
      >
        <p role="status">Checking Owner Portal session…</p>
      </main>
    );
  }


  if (user) {
    return (
      <>
        {error && (
          <div className="op-alert error" role="alert">
            {error}
          </div>
        )}
        <OwnerPortalShell user={user} onSignOut={() => void signOut()} />
      </>
    );
  }

  return (
    <main
      style={{
        minHeight: "100dvh",
        display: "grid",
        placeItems: "center",
        padding: 24,
        background: "linear-gradient(135deg, #750a0d 0%, #a41015 55%, #bd242b 100%)",
      }}
    >
      <section
        aria-label="Vehicle owner sign in"
        style={{
          width: "min(100%, 430px)",
          background: "#ffffff",
          borderRadius: 16,
          padding: "36px 32px",
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.32)",
          display: "grid",
          gap: 18,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 10,
              background: "var(--op-navy)",
              color: "#ffffff",
              display: "grid",
              placeItems: "center",
            }}
          >
            <CarFront size={22} />
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--op-muted)", textTransform: "uppercase" }}>
              TripOne Owner Portal
            </div>
            <h1 style={{ margin: 0, fontSize: 21, color: "var(--op-navy)" }}>
              Vehicle Owner Sign In
            </h1>
          </div>
        </div>

        <form
          style={{ display: "grid", gap: 14 }}
          onSubmit={async (event) => {
            event.preventDefault();
            setError("");
            setBusy(true);
            const formData = new FormData(event.currentTarget);
            try {
              setUser(
                await login(
                  String(formData.get("email") || ""),
                  String(formData.get("password") || ""),
                ),
              );
            } catch (issue) {
              setError((issue as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="op-field">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Mail size={14} /> Owner Email
            </span>
            <input
              id="owner-email"
              type="email"
              name="email"
              autoComplete="username"
              placeholder="Email address or team Login ID"
              required
            />
          </label>

          <label className="op-field">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <LockKeyhole size={14} /> Password
            </span>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                id="owner-password"
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                required
                style={{ flex: 1 }}
              />
              <button
                type="button"
                className="op-btn"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((s) => !s)}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>

          {error && (
            <div className="op-alert error" role="alert">
              {error}
            </div>
          )}

          <button className="op-btn primary" disabled={busy} style={{ minHeight: 42 }}>
            {busy ? "Signing in…" : "Sign in to Owner Portal"}
            {!busy && <ArrowRight size={16} />}
          </button>
        </form>

        <div style={{ borderTop: "1px solid var(--op-border)", paddingTop: 12, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 12.5, color: "var(--op-muted)" }}>Active trip driver?</span>
        </div>
      </section>
    </main>
  );
}
