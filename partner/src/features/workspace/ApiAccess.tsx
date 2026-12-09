import { useState } from "react";
import { KeyRound, Network, RefreshCw, ShieldCheck, Ticket } from "lucide-react";
import { api } from "../../api/client";
import { Load } from "../../components/PortalPrimitives";
import { Panel } from "../../../../admin/src/components/ui/Panel";
import { PlatformTable } from "../../../../admin/src/components/platform/PlatformTable";
import "../developer/developer.css";

export const credentialStatus = (row: any) =>
  row.revokedAt
    ? "Revoked"
    : new Date(row.expiresAt).getTime() <= Date.now()
      ? "Expired"
      : "Active";

export const credentialRequest: typeof api = async (path, options) => {
  const response = await api(path, options);
  return {
    ...response,
    data: response.data.map((row: any) => ({
      ...row,
      status: credentialStatus(row),
      scopesLabel: (row.scopes || []).join(", ") || "No scopes",
      expiryLabel:
        new Date(row.expiresAt).toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
        }) + " IST",
      lastUsedLabel: row.lastUsedAt
        ? new Date(row.lastUsedAt).toLocaleString("en-IN", {
            timeZone: "Asia/Kolkata",
          }) + " IST"
        : "Never used",
    })),
  };
};

export function CredentialsGuide({ writable }: { writable: boolean }) {
  return (
    <div className="dev-basics partner-compact-steps">
      <div>
        <strong>1. Generate credential</strong>
        <span>Up to 90-day expiry</span>
      </div>
      <div>
        <strong>2. Save secret once</strong>
        <span>{writable ? "Store safely on your server" : "Read-only role"}</span>
      </div>
      <div>
        <strong>3. Exchange for token</strong>
        <code>POST /api/v1/public/auth/token</code>
      </div>
    </div>
  );
}

export function InventoryAccess() {
  const [revision, setRevision] = useState(0);
  return (
    <Load path="/partner/inventory" revision={revision}>
      {(d) => {
        const grants = d.grants || [],
          trips = d.trips || [];
        const active = grants.filter((g: any) => g.active && g.sandboxEnabled);
        const tableRequest: typeof api = async (path) => {
          const q = new URL(path, "https://local.invalid").searchParams;
          const page = Math.max(1, Number(q.get("page")) || 1),
            limit = 25,
            search = (q.get("search") || "").toLowerCase();
          const rows = trips
            .map((t: any) => ({
              ...t,
              routeLabel: `${t.route?.from?.name || "Unknown origin"} → ${t.route?.to?.name || "Unknown destination"}`,
              busType: t.bus?.type,
              availability: `${t.availableSeats} / ${t.seatCount}`,
              departure: new Date(t.departureAt).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
              }),
            }))
            .filter((t: any) =>
              [t.id, t.operator, t.routeLabel, t.journeyDate]
                .join(" ")
                .toLowerCase()
                .includes(search),
            );
          return {
            data: rows.slice((page - 1) * limit, page * limit),
            meta: {
              page,
              limit,
              total: rows.length,
              pages: Math.ceil(rows.length / limit),
            },
          };
        };

        return (
          <>
            <div className="partner-subpage-metrics">
              <article className="partner-kpi tone-crimson">
                <div>
                  <span>Usable grants</span>
                  <span className="partner-metric-icon" aria-hidden="true">
                    <ShieldCheck size={17} />
                  </span>
                </div>
                <strong>{active.length}</strong>
              </article>
              <article className="partner-kpi tone-blue">
                <div>
                  <span>Eligible trips</span>
                  <span className="partner-metric-icon" aria-hidden="true">
                    <Ticket size={17} />
                  </span>
                </div>
                <strong>{trips.length}</strong>
              </article>
              <article className="partner-kpi tone-amber">
                <div>
                  <span>Access owner</span>
                  <span className="partner-metric-icon" aria-hidden="true">
                    <Network size={17} />
                  </span>
                </div>
                <strong>AIBUS Admin</strong>
              </article>
              <div className="partner-metric-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setRevision((v) => v + 1)}
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  Refresh inventory
                </button>
              </div>
            </div>

            {d.unavailable && (
              <p className="dev-notice" role="status">
                {d.unavailable}
              </p>
            )}

            <Panel
              title="Inventory permissions"
              aside={<span className="partner-account-status">Sandbox grants</span>}
            >
              <div className="portal-pad">
                {grants.length ? (
                  <div className="dev-grants">
                    {grants.map((g: any) => (
                      <article key={g.id} className="dev-grant">
                        <div className="dev-section-heading">
                          <h3>{g.operator || "Operator unavailable"}</h3>
                          <span
                            className={`dev-access-state ${g.active && g.sandboxEnabled ? "dev-ok" : "dev-failed"}`}
                          >
                            {!g.active
                              ? "Inactive / expired"
                              : !g.sandboxEnabled
                                ? "Sandbox disabled"
                                : "Active grant"}
                          </span>
                        </div>
                        <dl>
                          <div>
                            <dt>Access level</dt>
                            <dd>{g.kind}</dd>
                          </div>
                          <div>
                            <dt>Granted resource ID</dt>
                            <dd>
                              <code>{g.targetId}</code>
                            </dd>
                          </div>
                          <div>
                            <dt>Expires</dt>
                            <dd>
                              {new Date(g.expiresAt).toLocaleString("en-IN", {
                                timeZone: "Asia/Kolkata",
                              })}{" "}
                              IST
                            </dd>
                          </div>
                        </dl>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="partner-dashboard-empty">
                    <ShieldCheck size={20} aria-hidden="true" />
                    <div>
                      <strong>No inventory granted yet</strong>
                      <p style={{ margin: "4px 0 0" }}>
                        Ask AIBUS Admin to assign sandbox inventory. Generating a
                        credential will not grant access automatically.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </Panel>

            <PlatformTable
              key={revision}
              request={tableRequest}
              onRefresh={() => setRevision((v) => v + 1)}
              title="Available authorized trips"
              path="/partner/inventory"
              dates={false}
              exportable={false}
              columns={[
                ["id", "Public trip ID"],
                ["operator", "Operator"],
                ["routeLabel", "Route"],
                ["journeyDate", "Journey date"],
                ["departure", "Departure · IST"],
                ["busType", "Bus type"],
                ["availability", "Available / total"],
              ]}
            />
          </>
        );
      }}
    </Load>
  );
}
