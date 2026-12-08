import { useEffect, useState } from "react";
import { PlugZap, Send, ShieldCheck } from "lucide-react";
import "./owner-connections.css";
import { ownerConnectionApi } from "../../api";
import { OwnerApiConnections } from "./OwnerApiConnections";
import type { OwnerConnectionOverview } from "../../../../integrations/owner-connections/types";

export function OwnerConnections() {
  const [tab, setTab] = useState("api");
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<OwnerConnectionOverview>();
  const [search, setSearch] = useState("");
  const [selectedOperator, setSelectedOperator] = useState("");
  const [selectedVehicles, setSelectedVehicles] = useState<string[]>([]);
  const [shareTarget, setShareTarget] = useState("");
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    try {
      const res = await ownerConnectionApi.overview(search);
      setData(res.data);
      setError("");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  async function act(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setSelectedVehicles([]);
      setNotice(success);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function showLink(token: string) {
    const url = new URL(
      import.meta.env.VITE_OPERATOR_PORTAL_ORIGIN ||
        (import.meta.env.DEV
          ? "http://127.0.0.1:5173/"
          : "https://bookmybus.pro/"),
    );
    // Fragment keeps the invitation secret out of normal server request logs.
    url.searchParams.set("view", "standalone");
    url.hash = `owners?invite=${token}`;
    setLink(url.toString());
  }
  return (
    <section className="owner-connect-page">
      <header className="owner-connect-title">
        <div>
          <span className="owner-connect-eyebrow">YOUR OPERATORS</span>
          <h1>Owner API Connections</h1>
          <p>
            Choose who can manage your fleet. Stay in control of every
            connection.
          </p>
        </div>
        <img src="/owner-network.svg" alt="" aria-hidden="true" />
      </header>
      <nav className="owner-connect-tabs" aria-label="Connection options">
        <button
          type="button"
          aria-pressed={tab === "api"}
          onClick={() => setTab("api")}
        >
          <PlugZap size={16} />
          API access & permissions
        </button>
        <button
          type="button"
          aria-pressed={tab === "request"}
          onClick={() => setTab("request")}
        >
          <Send size={16} />
          Operator requests & sharing
        </button>
      </nav>
      {tab === "api" && error && !/migrat/i.test(error) && (
        <p className="op-alert error" role="alert">
          {error}
        </p>
      )}
      {tab === "api" && <OwnerApiConnections data={data} refresh={load} />}
      {tab === "request" && (
        <section className="owner-connect-request op-card">
          <div className="owner-connect-section-title">
            <ShieldCheck size={20} />
            <h2>Connect with an operator</h2>
          </div>
          <p>
            Choose an approved operator and share selected vehicles. Operators
            manage trips and bookings; you retain ownership.
          </p>
          {error && (
            <p className="op-alert error" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="op-alert success" role="status">
              {notice}
            </p>
          )}
          <form
            className="owner-connect-search"
            onSubmit={(e) => {
              e.preventDefault();
              void act(load, "Operator list refreshed.");
            }}
            style={{ display: "flex", gap: 8 }}
          >
            <label className="op-field">
              Find operators
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Business name"
              />
            </label>
            <button className="op-btn" disabled={busy}>
              Search / Refresh
            </button>
          </form>
          <label className="op-field">
            Approved CRS operator
            <select
              value={selectedOperator}
              onChange={(e) => setSelectedOperator(e.target.value)}
              disabled={busy}
            >
              <option value="">Select operator</option>
              {data?.operators.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                  {o.address ? ` — ${o.address}` : ""}
                </option>
              ))}
            </select>
          </label>
          <fieldset
            disabled={busy || !data}
            style={{ border: "1px solid var(--op-border)", borderRadius: 8 }}
          >
            <legend>Vehicles to share (optional)</legend>
            {data && !data.vehicles.length && (
              <p>
                No vehicles added yet. You can connect now and share vehicles
                after approval.
              </p>
            )}
            {data?.vehicles.map((v) => (
              <label
                key={v.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: 6,
                }}
              >
                <input
                  type="checkbox"
                  checked={selectedVehicles.includes(v.id)}
                  disabled={
                    v.approvalStatus !== "Approved" || Boolean(v.operatorId)
                  }
                  onChange={(e) =>
                    setSelectedVehicles((ids) =>
                      e.target.checked
                        ? [...ids, v.id]
                        : ids.filter((id) => id !== v.id),
                    )
                  }
                />
                {v.registration} · {v.name}{" "}
                {v.operatorId
                  ? "(Assigned)"
                  : v.approvalStatus !== "Approved"
                    ? "(Approval pending)"
                    : ""}
              </label>
            ))}
          </fieldset>
          <label className="op-field">
            Message to operator
            <textarea
              maxLength={500}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </label>
          <button
            className="op-btn primary"
            disabled={busy || !data || !selectedOperator}
            onClick={() =>
              void act(async () => {
                const res = await ownerConnectionApi.request({
                  operatorId: selectedOperator,
                  vehicleIds: selectedVehicles,
                  message,
                });
                showLink(res.data.token);
              }, "Connection request sent. The operator has been notified.")
            }
          >
            Send Connection Request & Generate Link
          </button>
          {link && (
            <div style={{ display: "grid", gap: 8 }}>
              <label className="op-field">
                Connection link
                <input
                  readOnly
                  value={link}
                  onFocus={(e) => e.target.select()}
                />
              </label>
              <button
                className="op-btn"
                onClick={() =>
                  void act(
                    () => navigator.clipboard.writeText(link),
                    "Connection link copied.",
                  )
                }
              >
                Copy link
              </button>
              <small>
                Valid for 7 days. Only the selected operator can accept it.
              </small>
            </div>
          )}
          {data?.vehicles
            .filter((v) => v.connectionId)
            .map((v) => (
              <div
                key={v.id}
                style={{ display: "flex", alignItems: "center", gap: 10 }}
              >
                <span>
                  {v.registration} ?{" "}
                  {v.releasePending
                    ? "Release pending; new trips blocked"
                    : "Assigned to operator"}
                </span>
                <button
                  className="op-btn"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      () => ownerConnectionApi.release(v.connectionId!, v.id),
                      "Vehicle release updated. Existing trips/reservations must close before release completes.",
                    )
                  }
                >
                  {v.releasePending
                    ? "Finish vehicle release"
                    : "Release vehicle"}
                </button>
              </div>
            ))}
          <h3>Your connections</h3>
          {loading && <p role="status">Loading connections…</p>}
          {data && !data.connections.length && (
            <p>No connection requests yet.</p>
          )}
          {data?.connections.map((c) => (
            <article
              key={c.id}
              style={{
                padding: 14,
                border: "1px solid var(--op-border)",
                borderRadius: 8,
              }}
            >
              <strong>{c.operatorName}</strong>{" "}
              <span className="op-badge info">{c.status}</span>
              <p>{c.vehicleIds.length} shared/selected vehicles</p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {["Pending", "Expired"].includes(c.status) && (
                  <button
                    className="op-btn"
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        const res = await ownerConnectionApi.link(c.id);
                        showLink(res.data.token);
                      }, "New link generated; the old link is revoked.")
                    }
                  >
                    Regenerate Link
                  </button>
                )}
                {c.status === "Connected" && (
                  <button
                    className="op-btn"
                    disabled={busy || !selectedVehicles.length}
                    onClick={() => setShareTarget(c.id)}
                  >
                    Share selected vehicles
                  </button>
                )}
                {[
                  "Pending",
                  "Expired",
                  "Connected",
                  "Disconnecting",
                  "Suspended",
                ].includes(c.status) && (
                  <button
                    className="op-btn danger"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        async () => {
                          const res = await ownerConnectionApi.close(c.id);
                          setLink("");
                          setNotice(
                            res.data.status === "Disconnecting"
                              ? "New trips blocked. Complete existing trips/reservations, then finish disconnection."
                              : "Connection closed.",
                          );
                        },
                        c.status === "Connected" || c.status === "Disconnecting"
                          ? "Disconnection updated. Refresh to see its status; unresolved trips keep it Disconnecting."
                          : "Request withdrawn.",
                      )
                    }
                  >
                    {c.status === "Disconnecting"
                      ? "Finish Disconnection"
                      : ["Pending", "Expired"].includes(c.status)
                        ? "Withdraw Request"
                        : "Disconnect"}
                  </button>
                )}
              </div>
            </article>
          ))}
          {shareTarget && (
            <div className="op-alert">
              <p>
                Share {selectedVehicles.length} selected vehicles with{" "}
                {
                  data?.connections.find((c) => c.id === shareTarget)
                    ?.operatorName
                }
                ? This permits the operator to schedule and manage their trips.
              </p>
              <button
                className="op-btn primary"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await ownerConnectionApi.share(
                      shareTarget,
                      selectedVehicles,
                    );
                    setShareTarget("");
                  }, "Selected vehicles shared.")
                }
              >
                Confirm sharing
              </button>{" "}
              <button
                className="op-btn"
                disabled={busy}
                onClick={() => setShareTarget("")}
              >
                Cancel
              </button>
            </div>
          )}
          <h3>Vehicle ownership confirmations</h3>
          {!data?.confirmations.length && <p>No pending confirmations.</p>}
          {data?.confirmations.map((s) => (
            <article key={s.id}>
              <strong>{s.payload.registrationNumber}</strong>
              <p>
                {s.operatorName} submitted {s.payload.make} {s.payload.model} (
                {s.payload.seatingCapacity} seats).
              </p>
              <button
                className="op-btn primary"
                disabled={busy}
                onClick={() =>
                  void act(
                    () => ownerConnectionApi.confirmVehicle(s.id, true),
                    "Ownership confirmed. Administrator review is next.",
                  )
                }
              >
                Confirm ownership
              </button>{" "}
              <button
                className="op-btn danger"
                disabled={busy}
                onClick={() =>
                  void act(
                    () => ownerConnectionApi.confirmVehicle(s.id, false),
                    "Vehicle ownership rejected.",
                  )
                }
              >
                Reject ownership
              </button>
            </article>
          ))}
        </section>
      )}
    </section>
  );
}
