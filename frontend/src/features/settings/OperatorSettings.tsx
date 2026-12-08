import { Armchair, CheckCircle2, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../api/client.ts";
import { Badge, Panel } from "../../components/index.ts";
import { useWorkspace } from "../../context/WorkspaceContext.tsx";
import { type Raw } from "../../utils/normalize.ts";
import { LiveStaff } from "./StaffManagement";
import "./operator-settings.css";

export function LiveSettings() {
  const ws = useWorkspace(),
    [tab, setTab] = useState("Company profile"),
    [prefs, setPrefs] = useState<Record<string, boolean>>({}),
    [integration, setIntegration] = useState<Raw>({});
  useEffect(() => {
    if (ws.demo) return;
    api<Record<string, boolean>>("/operator/preferences")
      .then((r) => setPrefs(r.data))
      .catch((e) => ws.notify(e.message));
    api<Raw>("/operator/integrations")
      .then((r) => setIntegration(r.data))
      .catch((e) => ws.notify(e.message));
  }, [ws.revision]);
  return (
    <div className="crs-settings-page">
      <div className="tabs" role="tablist" aria-label="Settings sections">
        {[
          "Company profile",
          ...(ws.user.permissions.includes("staff:write")
            ? ["Internal Staff"]
            : []),
          "Notifications",
          "Integrations",
        ].map((t) => (
          <button
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={tab === t ? "selected" : ""}
            key={t}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Company profile" ? (
        <Panel title="Company profile">
          <form
            className="settings-form"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await ws.setProfile(
                  Object.fromEntries(new FormData(e.currentTarget)) as Record<
                    string,
                    string
                  >,
                );
                ws.notify("Company profile saved");
              } catch (e) {
                ws.notify((e as Error).message);
              }
            }}
          >
            <div className="crs-company-identity">
              <div className="company-avatar" aria-hidden="true">
                {ws.profile.company.slice(0, 2).toUpperCase()}
              </div>
              <div className="crs-company-meta">
                <strong>{ws.profile.company}</strong>
                <span className="crs-verified-pill">
                  <CheckCircle2 size={13} aria-hidden="true" />
                  Approved operator
                </span>
              </div>
            </div>
            <div className="form-grid">
              {Object.entries(ws.profile).map(([key, value]) => (
                <label key={key}>
                  {key.replace(/^./, (s) => s.toUpperCase())}
                  <input
                    name={key}
                    defaultValue={value}
                    disabled={!ws.user.permissions.includes("settings:write")}
                  />
                </label>
              ))}
            </div>
            {ws.user.permissions.includes("settings:write") && (
              <div className="crs-settings-foot">
                <button className="btn primary">
                  <Save size={15} aria-hidden="true" />
                  Save changes
                </button>
              </div>
            )}
          </form>
        </Panel>
      ) : tab === "Internal Staff" ? (
        <LiveStaff />
      ) : tab === "Notifications" ? (
        <Panel title="Notification preferences">
          <div className="crs-prefs-list">
            {[
              "New bookings",
              "Cancellation requests",
              "Upcoming departures",
              "Settlement updates",
            ].map((name) => (
              <div className="preference" key={name}>
                <div>
                  <strong>{name}</strong>
                  <p>Workspace notifications for {name.toLowerCase()}.</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label={name}
                  aria-checked={!!prefs[name]}
                  className={`switch ${prefs[name] ? "on" : ""}`}
                  onClick={async () => {
                    try {
                      const next = { ...prefs, [name]: !prefs[name] };
                      await api("/operator/preferences", {
                        method: "PATCH",
                        body: JSON.stringify(next),
                      });
                      setPrefs(next);
                    } catch (e) {
                      ws.notify((e as Error).message);
                    }
                  }}
                >
                  <i />
                </button>
              </div>
            ))}
          </div>
        </Panel>
      ) : (
        <Panel title="API integration status">
          <div className="integration crs-integration-card">
            <div className="crs-integration-icon" aria-hidden="true">
              <Armchair size={22} />
            </div>
            <div className="crs-integration-body">
              <div className="crs-integration-head">
                <h3>Reservation provider</h3>
                <Badge
                  value={
                    integration.reservation?.configured
                      ? "Active"
                      : "Not connected"
                  }
                />
              </div>
              <p>
                {integration.reservation?.configured
                  ? "Connected"
                  : "Not configured. Your provider API can be connected through the backend adapter."}
              </p>
              <p className="crs-integration-sub">
                Payments:{" "}
                <strong>
                  {integration.payment?.configured ? "Connected" : "Not configured"}
                </strong>
              </p>
            </div>
          </div>
        </Panel>
      )}
      <div className="crs-settings-account-bar">
        <span>
          Signed in as <strong>{ws.user.email}</strong>
        </span>
        <button type="button" className="btn secondary" onClick={ws.logout}>
          Sign out
        </button>
      </div>
    </div>
  );
}
