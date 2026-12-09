import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Clock3,
  Code2,
  KeyRound,
  Network,
  Ticket,
  Webhook,
} from "lucide-react";
import type { Identity } from "../../api/client";
import { can } from "../../config";

const count = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value)
    ? value.toLocaleString("en-IN")
    : "0";

export function PartnerOverview({
  data: d,
  user,
  onNavigate,
}: {
  data: any;
  user: Identity;
  onNavigate?: (page: string) => void;
}) {
  const usage = d.usage || {};
  const total = Number(usage.total || 0);
  const success = Number(usage.success || 0);
  const failed = Number(usage.failed || 0);
  const latencyMs = Number(usage.latencyMs || 0);
  const successRate =
    total > 0 ? ((success / total) * 100).toFixed(1) + "%" : "0.0%";
  const webhooks = Array.isArray(d.webhooks) ? d.webhooks : [];
  const totalDeliveries = webhooks.reduce(
    (sum: number, row: any) => sum + Number(row.count || 0),
    0,
  );
  const activity = Array.isArray(d.activity) ? d.activity : [];

  const actions = [
    {
      id: "credentials",
      label: "API credentials",
      permission: "credentials:read",
      Icon: KeyRound,
    },
    {
      id: "docs",
      label: "API documentation",
      permission: "docs",
      Icon: BookOpen,
    },
    {
      id: "playground",
      label: "Open playground",
      permission: "playground",
      Icon: Code2,
    },
  ].filter((action) => can(user, action.permission));

  return (
    <div className="partner-overview">
      <section className="partner-overview-welcome">
        <div className="partner-overview-title-row">
          <h2>{d.name}</h2>
          <span className="partner-account-status">
            {d.status || "Pending"} · Sandbox
          </span>
        </div>

        <div
          className={`partner-environment-status ${
            d.sandboxAvailable ? "ready" : "unavailable"
          }`}
        >
          <span className="partner-env-icon" aria-hidden="true">
            {d.sandboxAvailable ? (
              <CheckCircle2 size={17} />
            ) : (
              <AlertCircle size={17} />
            )}
          </span>
          <strong>
            {d.sandboxAvailable ? "Sandbox ready" : "Sandbox unavailable"}
          </strong>
        </div>
      </section>

      <div className="partner-overview-metrics">
        <article className="partner-kpi tone-crimson">
          <div>
            <span>Authorized operators</span>
            <span className="partner-metric-icon" aria-hidden="true">
              <Network size={17} />
            </span>
          </div>
          <strong>{count(d.authorizedOperators)}</strong>
        </article>

        <article className="partner-kpi tone-blue">
          <div>
            <span>Available trips</span>
            <span className="partner-metric-icon" aria-hidden="true">
              <Ticket size={17} />
            </span>
          </div>
          <strong>{count(d.authorizedTrips)}</strong>
        </article>

        <article className="partner-kpi tone-amber">
          <div>
            <span>API requests</span>
            <span className="partner-metric-icon" aria-hidden="true">
              <Activity size={17} />
            </span>
          </div>
          <strong>{count(usage.total)}</strong>
        </article>

        <article className="partner-kpi featured">
          <div>
            <span>Sandbox bookings</span>
            <span className="partner-metric-icon" aria-hidden="true">
              <CheckCircle2 size={17} />
            </span>
          </div>
          <strong>{count(d.bookings)}</strong>
        </article>
      </div>

      <div className="partner-overview-grid">
        <div className="partner-overview-col">
          <section className="partner-dashboard-card">
            <header>
              <h3>API performance</h3>
              <span className="partner-success-rate">
                {successRate} success
              </span>
            </header>
            <div className="partner-performance-stats">
              <div>
                <span>Successful requests</span>
                <strong>{count(success)}</strong>
              </div>
              <div>
                <span>Failed requests</span>
                <strong>{count(failed)}</strong>
              </div>
              <div>
                <span>
                  <Clock3 size={13} aria-hidden="true" /> Average latency
                </span>
                <strong>
                  {count(latencyMs)}
                  <small> ms</small>
                </strong>
              </div>
            </div>
            <div className="partner-request-distribution" aria-label="Request outcomes">
              <div className="partner-request-track">
                <span
                  style={{
                    width:
                      total > 0
                        ? Math.min(100, Math.max(3, (success / total) * 100)) + "%"
                        : "0%",
                  }}
                />
              </div>
            </div>
          </section>

          <section className="partner-dashboard-card">
            <header>
              <h3>Recent organization activity</h3>
            </header>
            <div className="partner-activity-list">
              {activity.length ? (
                activity.map((a: any) => (
                  <div key={a._id || `${a.action}-${a.createdAt}`}>
                    <span className="partner-activity-icon" aria-hidden="true">
                      <Activity size={15} />
                    </span>
                    <div className="partner-activity-body">
                      <strong>{a.action}</strong>
                      <time>
                        {new Date(a.createdAt).toLocaleString("en-IN", {
                          timeZone: "Asia/Kolkata",
                        })}{" "}
                        IST
                      </time>
                    </div>
                  </div>
                ))
              ) : (
                <div className="partner-dashboard-empty">
                  <Activity size={18} aria-hidden="true" />
                  <span>No recent activity</span>
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="partner-overview-col">
          <section className="partner-dashboard-card">
            <header>
              <h3>Developer tools</h3>
            </header>
            <div className="partner-overview-actions">
              {actions.length ? (
                actions.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onNavigate?.(id)}
                  >
                    <span className="partner-action-icon" aria-hidden="true">
                      <Icon size={16} />
                    </span>
                    <span className="partner-action-label">{label}</span>
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </button>
                ))
              ) : (
                <div className="partner-dashboard-empty">
                  <span>Read-only access</span>
                </div>
              )}
            </div>
          </section>

          <section className="partner-dashboard-card">
            <header>
              <h3>Webhook deliveries</h3>
              <Webhook size={16} aria-hidden="true" />
            </header>
            <div className="partner-webhook-total">
              <strong>{count(totalDeliveries)}</strong>
              <span>Deliveries</span>
            </div>
            {webhooks.length > 0 && (
              <div className="partner-webhook-status">
                {webhooks.map((row: any, index: number) => (
                  <span key={row._id || row.status || index}>
                    {row._id || row.status || "Deliveries"}
                    <strong>{count(row.count)}</strong>
                  </span>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
