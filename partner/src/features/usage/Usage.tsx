import { useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Clock3, Download } from "lucide-react";
import { api, authState, type Identity } from "../../api/client";
import { can } from "../../config";
import { Panel } from "../../../../admin/src/components/ui/Panel";
import { PlatformTable } from "../../../../admin/src/components/platform/PlatformTable";
import { Load } from "../../components/PortalPrimitives";

export function Usage({ user }: { user: Identity }) {
  const [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [endpoint, setEndpoint] = useState(""),
    [status, setStatus] = useState(""),
    [query, setQuery] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);

  const request: typeof api = (path, opts, retry) =>
    api(path + (query ? "&" + query : ""), opts, retry);

  const handleExport = async () => {
    setBusy(true);
    try {
      const { accessToken } = authState();
      const r = await fetch("/api/v1/partner/usage/export?" + query, {
        headers: {
          Authorization: "Bearer " + accessToken,
          "X-Aibus-Client": "partner",
        },
        credentials: "include",
      });
      if (!r.ok)
        throw Error(
          "Export unavailable. Refresh your session or narrow the date range.",
        );
      const url = URL.createObjectURL(await r.blob()),
        a = document.createElement("a");
      a.href = url;
      a.download = "sandbox-usage.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Panel
        title="Sandbox request filters"
        aside={
          can(user, "export") && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void handleExport()}
            >
              <Download size={14} aria-hidden="true" />
              Export filtered CSV
            </button>
          )
        }
      >
        <form
          className="portal-pad partner-usage-filters"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (from && to && from > to) {
              setError("End date must follow start date.");
              return;
            }
            setError("");
            setQuery(
              new URLSearchParams({
                ...(from ? { from } : {}),
                ...(to ? { to } : {}),
                ...(endpoint ? { endpoint } : {}),
                ...(status ? { status } : {}),
              }).toString(),
            );
          }}
        >
          <label className="portal-field">
            From · IST
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label className="portal-field">
            To · IST
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          <label className="portal-field">
            Exact endpoint
            <input
              placeholder="GET /cities"
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
            />
          </label>
          <label className="portal-field">
            HTTP status
            <input
              inputMode="numeric"
              placeholder="200"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            />
          </label>
          <div className="partner-filter-submit">
            <button className="btn primary">Apply filters</button>
          </div>
        </form>
        {error && (
          <p role="alert" className="portal-pad" style={{ paddingTop: 0 }}>
            {error}
          </p>
        )}
      </Panel>

      <Load path={"/partner/usage/summary?" + query}>
        {(d) => {
          const endpointRows = Array.isArray(d.endpoints)
            ? d.endpoints
            : d.endpoints && typeof d.endpoints === "object"
              ? Object.entries(d.endpoints).map(([name, meta]: [string, any]) => ({
                  endpoint: name,
                  ...(typeof meta === "object" && meta !== null ? meta : { count: meta }),
                }))
              : [];

          return (
            <>
              <div className="partner-overview-metrics">
                <article className="partner-kpi featured">
                  <div>
                    <span>Requests</span>
                    <span className="partner-metric-icon" aria-hidden="true">
                      <Activity size={17} />
                    </span>
                  </div>
                  <strong>{Number(d.total ?? 0).toLocaleString("en-IN")}</strong>
                </article>
                <article className="partner-kpi tone-crimson">
                  <div>
                    <span>Successful</span>
                    <span className="partner-metric-icon" aria-hidden="true">
                      <CheckCircle2 size={17} />
                    </span>
                  </div>
                  <strong>{Number(d.success ?? 0).toLocaleString("en-IN")}</strong>
                </article>
                <article className="partner-kpi tone-amber">
                  <div>
                    <span>Failed</span>
                    <span className="partner-metric-icon" aria-hidden="true">
                      <AlertTriangle size={17} />
                    </span>
                  </div>
                  <strong>{Number(d.failed ?? 0).toLocaleString("en-IN")}</strong>
                </article>
                <article className="partner-kpi tone-blue">
                  <div>
                    <span>Average latency</span>
                    <span className="partner-metric-icon" aria-hidden="true">
                      <Clock3 size={17} />
                    </span>
                  </div>
                  <strong>{Number(d.latencyMs ?? 0)} ms</strong>
                </article>
              </div>

              <Panel
                title="Endpoint performance"
                aside={
                  <span className="partner-account-status">
                    {String(d.environment || "sandbox")}
                  </span>
                }
              >
                <div className="portal-pad">
                  {endpointRows.length ? (
                    <div className="dev-table-wrap">
                      <table className="dev-table">
                        <thead>
                          <tr>
                            <th>Endpoint</th>
                            <th>Requests</th>
                            <th>Failed</th>
                            <th>Avg latency</th>
                          </tr>
                        </thead>
                        <tbody>
                          {endpointRows.map((row: any, i: number) => (
                            <tr key={row.endpoint || row._id || i}>
                              <td>
                                <code>{row.endpoint || row._id || row.operation || "—"}</code>
                              </td>
                              <td>{row.total ?? row.count ?? 0}</td>
                              <td>{row.failed ?? 0}</td>
                              <td>
                                {row.latencyMs ?? row.avgLatencyMs ?? 0} ms
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="partner-dashboard-empty" style={{ minHeight: 72 }}>
                      <span>No endpoint activity recorded</span>
                    </div>
                  )}
                </div>
              </Panel>
            </>
          );
        }}
      </Load>

      <PlatformTable
        key={query}
        request={request}
        title="API requests"
        path="/partner/usage"
        dates={false}
        exportable={false}
        columns={[
          ["requestId", "Request ID"],
          ["operation", "Endpoint"],
          ["status", "HTTP status"],
          ["durationMs", "Latency ms"],
          ["createdAt", "Time"],
        ]}
      />
    </>
  );
}
