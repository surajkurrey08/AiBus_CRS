import "../../integrations/workspace-ui/workspace.css";
import "./workspace-refresh.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  LayoutDashboard,
  KeyRound,
  Network,
  BookOpen,
  Code2,
  Ticket,
  IndianRupee,
  Webhook,
  ChartNoAxesCombined,
  ShieldCheck,
  Users,
  LifeBuoy,
  Settings,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import {
  api,
  login,
  logout,
  refreshSession,
  subscribeAuth,
  authState,
  type Identity,
} from "./api/client";
import { Panel } from "../../admin/src/components/ui/Panel";
import { Overlay } from "../../admin/src/components/ui/Overlay";
import {
  FinanceReviewForm,
  type ReviewField,
} from "../../admin/src/features/finance/FinanceReviewForm";
import { PlatformTable } from "../../admin/src/components/platform/PlatformTable";

import { can } from "./config";
import { Auth } from "./features/auth/PartnerAuth";
import { Page } from "./features/workspace/PartnerPages";
import { PartnerNavIcon } from "./components/PartnerNavIcons";
export { Load, OneTimeSecret } from "./components/PortalPrimitives";
const nav = [
  ["overview", "Overview", "overview", LayoutDashboard],
  ["credentials", "API Credentials", "credentials:read", KeyRound],
  ["inventory", "Inventory Access", "inventory", Network],
  ["docs", "API Documentation", "docs", BookOpen],
  ["playground", "API Playground", "playground", Code2],
  ["bookings", "Bookings", "bookings", Ticket],
  ["webhooks", "Webhooks", "webhooks:read", Webhook],
  ["usage", "Usage & Analytics", "analytics", ChartNoAxesCombined],
  ["integration-status", "Integration Status", "overview", ShieldCheck],
  ["team", "Team & Permissions", "team:read", Users],
  ["support", "Support", "support:read", LifeBuoy],
  ["settings", "Settings", "overview", Settings],
] as const;
export function App() {
  const [user, setUser] = useState(authState().user),
    [ready, setReady] = useState(false);
  useEffect(() => {
    const off = subscribeAuth(() => setUser(authState().user));
    void refreshSession()
      .catch(() => {})
      .finally(() => setReady(true));
    return off;
  }, []);
  return !ready ? (
    <p role="status">Restoring session…</p>
  ) : user ? (
    <Workspace user={user} />
  ) : (
    <Auth />
  );
}
function Workspace({ user }: { user: Identity }) {
  const available = nav.filter((n) => can(user, n[2]));
  const resolvePageFromPath = (pathname: string) => {
    const id = pathname.replace(/^\/+|\/+$/g, "");
    return available.find(([key]) => key === id)?.[0] || available[0]?.[0] || "overview";
  };
  const [page, setPage] = useState(() => resolvePageFromPath(window.location.pathname));
  const [navigationOpen,setNavigationOpen]=useState(false);
  const navigationRef=useRef<HTMLElement>(null);
  const menuRef=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!navigationOpen)return;
    const media=window.matchMedia("(max-width:750px)");
    if(!media.matches)return;
    const resized=()=>{if(!media.matches)setNavigationOpen(false);};
    media.addEventListener?.("change",resized);
    const previous=document.activeElement as HTMLElement|null;
    const originalOverflow=document.body.style.overflow;
    document.body.style.overflow="hidden";
    const items=()=>Array.from(navigationRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],[tabindex="0"]')||[]);
    items()[0]?.focus();
    const key=(event:KeyboardEvent)=>{
      if(event.key==="Escape"){event.preventDefault();setNavigationOpen(false);}
      if(event.key==="Tab"){const list=items();const first=list[0],last=list[list.length-1];if(!first)return;if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}
    };
    document.addEventListener("keydown",key);
    return()=>{media.removeEventListener?.("change",resized);document.body.style.overflow=originalOverflow;document.removeEventListener("keydown",key);(previous||menuRef.current)?.focus();};
  },[navigationOpen]);
  const active = available.find((n) => n[0] === page) || available[0] || nav[0];
  useEffect(() => {
    document.title = active[1] + " | AIBUS Partner";
  }, [active[1]]);
  useEffect(() => {
    const targetPath = `/${active[0]}`;
    if (window.location.pathname !== targetPath) {
      window.history.replaceState(null, "", targetPath);
    }
  }, [active[0]]);
  useEffect(() => {
    const syncFromUrl = () => {
      setPage(resolvePageFromPath(window.location.pathname));
      setNavigationOpen(false);
    };
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, [user]);
  function selectPage(id: string) {
    const target = available.find(([key]) => key === id);
    if (!target) return;
    const nextPath = `/${target[0]}`;
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, "", nextPath);
    }
    setPage(target[0]);
    setNavigationOpen(false);
  }
  return (
    <div className={`platform-admin workspace-crs partner-shell ui-workspace ${navigationOpen?"navigation-open":""}`} data-page={page}>
      {navigationOpen&&<button className="partner-nav-backdrop" aria-label="Close partner navigation" onClick={()=>setNavigationOpen(false)}/> }
      <aside ref={navigationRef} className="platform-sidebar" id="partner-navigation">
        {navigationOpen && (
          <button
            type="button"
            className="btn partner-nav-close"
            aria-label="Close navigation menu"
            onClick={() => setNavigationOpen(false)}
          >
            <X size={18} />
            Close menu
          </button>
        )}
        <div className="platform-brand">
          <img className="platform-crs-logo" src="/CRS.png" alt="CRS — Central Reservation System" />
          <span className="partner-brand-badge">PARTNER</span>
        </div>
        <nav aria-label="Partner navigation">
          {[
            { label: "Workspace", ids: ["overview", "inventory", "bookings", "usage"] },
            { label: "Developer tools", ids: ["credentials", "docs", "playground", "webhooks", "integration-status"] },
            { label: "Organization", ids: ["team", "support", "settings"] },
          ].map((group) => {
            const items = available.filter(([id]) => group.ids.includes(id));
            return items.length ? (
              <div className="partner-nav-group" key={group.label}>
                <span className="partner-nav-group-label">{group.label}</span>
                {items.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={id === page ? "active" : ""}
                    aria-current={id === page ? "page" : undefined}
                    onClick={() => {
                      selectPage(id);
                    }}
                  >
                    <span className="partner-nav-icon-wrap" aria-hidden="true">
                      <PartnerNavIcon id={id} size={19} />
                    </span>
                    <span className="partner-nav-label-text">{label}</span>
                  </button>
                ))}
              </div>
            ) : null;
          })}
        </nav>
      </aside>
      <div className="platform-main">
        <header className="platform-topbar">
          <div className="partner-topbar-title">
            <button
              type="button"
              ref={menuRef}
              className="btn partner-nav-toggle"
              aria-label={navigationOpen ? "Close menu" : "Open menu"}
              aria-expanded={navigationOpen}
              aria-controls="partner-navigation"
              onClick={() => setNavigationOpen((v) => !v)}
            >
              {navigationOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
            <span className="partner-topbar-crumb">
              Partner <b>/</b> <strong>{active[1]}</strong>
            </span>
          </div>
          <div className="partner-topbar-right">
            <span className="partner-user-pill">
              <span className="partner-user-avatar" aria-hidden="true">
                {user.name.slice(0, 1).toUpperCase()}
              </span>
              <span>
                {user.name} · {user.partnerRole}
              </span>
            </span>
            <button
              className="btn"
              onClick={() => {
                window.history.replaceState(null, "", "/");
                void logout();
              }}
            >
              <LogOut size={16} />
              Sign out
            </button>
          </div>
        </header>
        <div className="sandbox-ribbon">
          SANDBOX WORKSPACE · Test bookings only · Production access unavailable
        </div>
        <main className="platform-content partner-content">
          <div className="page-heading">
            <div>
              <h1>{active[1]}</h1>
            </div>
          </div>
          <Page key={page} page={page} user={user} onNavigate={(id) => selectPage(id)} />
        </main>
      </div>
    </div>
  );
}
