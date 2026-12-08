import { useEffect, useState } from "react";
import { ownerConnectionApi, ownerPanelApi } from "../../api";
import type {
  OwnerConnection,
  OwnerConnectionOverview,
} from "../../../../integrations/owner-connections/types";

const grants = [
  ["vehicles:view", "View shared vehicles"],
  ["photos:manage", "Manage vehicle photos"],
  ["documents:submit", "Submit documents"],
  ["vehicles:submit", "Submit new vehicles"],
  ["trips:manage", "Schedule and manage trips"],
  ["bookings:manage", "Manage bookings"],
  ["reports:view", "View reports"],
];
export function OwnerApiConnections({
  data,
  refresh,
}: {
  data?: OwnerConnectionOverview;
  refresh: () => Promise<void>;
}) {
  const [primary, setPrimary] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [token, setToken] = useState("");
  const [expiry, setExpiry] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<OwnerConnection>();
  const [permissions, setPermissions] = useState<string[]>(["vehicles:view"]);
  const [vehicles, setVehicles] = useState<string[]>([]);
  const [revokeId, setRevokeId] = useState("");
  useEffect(() => {
    void ownerPanelApi
      .profile()
      .then((res) => {
        setSetupRequired(Boolean(res.data.connectionSetupRequired));
        setPrimary(
          res.data.canAuthorizeConnections ??
            (!res.data.connectionSetupRequired &&
              (!res.data.teamRole || res.data.teamRole === "Primary Owner")),
        );
      })
      .catch(() => {});
  }, []);
  async function run(work: () => Promise<unknown>, message: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
      await refresh();
      setNotice(message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function edit(c: OwnerConnection) {
    setEditing(c);
    setPermissions(
      c.status === "AwaitingOwnerApproval"
        ? ["vehicles:view"]
        : c.connectionPermissions || grants.map(([key]) => key),
    );
    setVehicles([]);
  }
  return (
    <section className="owner-api-access op-card">
      <div className="owner-api-access-heading">
        <span className="owner-api-access-symbol" aria-hidden="true">
          ↔
        </span>
        <div>
          <h2>Invite an operator</h2>
          <small>Access starts only after your approval</small>
        </div>
      </div>
      <p>
        Operators request access through Owner API Plugin. You choose vehicles
        and permissions. Invitations identify your account; they never grant
        access without your approval.
      </p>
      {setupRequired && (
        <div role="status" className="owner-connect-setup">
          <strong>Admin profile setup required</strong>
          <p>
            Your existing owner account must be linked before you can invite
            operators. Contact your Admin to complete setup.
          </p>
          <small>Your vehicles, bookings and login remain unchanged.</small>
        </div>
      )}
      {error && (
        <p role="alert" className="op-alert error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="op-alert success">
          {notice}
        </p>
      )}
      {primary && (
        <div className="ow-actions">
          <button
            className="op-btn primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const result = await ownerConnectionApi.invitation();
                setToken(result.data.token);
                setExpiry(result.data.expiresAt);
              }, "New invitation generated. Previous invitation is invalid.")
            }
          >
            Generate / Rotate Invitation
          </button>
          <button
            className="op-btn"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await ownerConnectionApi.expireInvitation();
                setToken("");
              }, "Invitation expired. Existing connections are unchanged.")
            }
          >
            Expire Invitation
          </button>
        </div>
      )}
      {token && (
        <div className="op-alert">
          <label className="op-field">
            Invitation code - shown only here
            <input
              readOnly
              value={token}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          <small>
            Expires {new Date(expiry).toLocaleString()}. Share privately with
            verified operators.
          </small>
          <button
            className="op-btn"
            onClick={() =>
              void navigator.clipboard
                .writeText(token)
                .then(() => setNotice("Invitation copied."))
                .catch(() =>
                  setError("Select and copy the invitation code manually."),
                )
            }
          >
            Copy code
          </button>
        </div>
      )}
      {data?.connections.map((c) => (
        <article key={c.id} className="ow-statement">
          <div className="ow-heading">
            <strong>{c.operatorName}</strong>
            <span className="op-badge info">
              {c.revokedAt
                ? "Revoked"
                : c.status === "Connected"
                  ? c.accessEnabled === false
                    ? "Disabled"
                    : "Active"
                  : c.status}
            </span>
          </div>
          <p>{c.vehicleIds.length} shared vehicles</p>
          {c.operator && (
            <p>
              {c.operator.email}
              {c.operator.phone ? ` · ${c.operator.phone}` : ""}
              {c.operator.address ? ` · ${c.operator.address}` : ""} —{" "}
              {c.operator.status}
            </p>
          )}
          <small>
            Last activity:{" "}
            {c.lastActivityAt
              ? new Date(c.lastActivityAt).toLocaleString()
              : "No recorded activity"}
          </small>
          <p>
            Permissions:{" "}
            {(c.connectionPermissions || [])
              .map((p) => grants.find(([key]) => key === p)?.[1] || p)
              .join(", ") || "None until approval"}
          </p>
          {primary && (
            <div className="ow-actions">
              {c.status === "AwaitingOwnerApproval" && (
                <>
                  <button
                    className="op-btn primary"
                    disabled={busy}
                    onClick={() => edit(c)}
                  >
                    Review access request
                  </button>
                  <button
                    className="op-btn"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () =>
                          ownerConnectionApi.approve(c.id, {
                            decision: "Reject",
                            expectedRevision: c.revision,
                            vehicleIds: [],
                            permissions: ["vehicles:view"],
                          }),
                        "Request rejected.",
                      )
                    }
                  >
                    Reject
                  </button>
                </>
              )}
              {c.status === "Connected" && !c.revokedAt && (
                <>
                  <button
                    className="op-btn"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () =>
                          ownerConnectionApi.access(c.id, {
                            expectedRevision: c.revision,
                            accessEnabled: c.accessEnabled === false,
                          }),
                        c.accessEnabled === false
                          ? "Access enabled."
                          : "Access disabled. Existing records are preserved.",
                      )
                    }
                  >
                    {c.accessEnabled === false
                      ? "Enable access"
                      : "Disable access"}
                  </button>
                  <button
                    className="op-btn"
                    disabled={busy}
                    onClick={() => edit(c)}
                  >
                    Edit permissions
                  </button>
                  <button
                    className="op-btn danger"
                    disabled={busy}
                    onClick={() => setRevokeId(c.id)}
                  >
                    Revoke
                  </button>
                </>
              )}
              {c.status === "Disconnecting" && (
                <button
                  className="op-btn"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => ownerConnectionApi.revoke(c.id),
                      "Disconnection checked. Outstanding trips/reservations must finish first.",
                    )
                  }
                >
                  Finish revocation
                </button>
              )}
            </div>
          )}
        </article>
      ))}
      {editing && (
        <form
          className="ow-statement"
          onSubmit={(e) => {
            e.preventDefault();
            const c = editing;
            void run(async () => {
              if (c.status === "AwaitingOwnerApproval")
                await ownerConnectionApi.approve(c.id, {
                  decision: "Approve",
                  expectedRevision: c.revision,
                  vehicleIds: vehicles,
                  permissions,
                });
              else
                await ownerConnectionApi.access(c.id, {
                  expectedRevision: c.revision,
                  permissions,
                });
              setEditing(undefined);
            }, "Operator permissions saved.");
          }}
        >
          <h3>Authorize {editing.operatorName}</h3>
          <fieldset disabled={busy}>
            <legend>Permissions</legend>
            {grants.map(([key, label]) => (
              <label className="ow-inline" key={key}>
                <input
                  type="checkbox"
                  checked={permissions.includes(key)}
                  disabled={key === "vehicles:view"}
                  onChange={(e) =>
                    setPermissions((old) =>
                      e.target.checked
                        ? [...old, key]
                        : old.filter((p) => p !== key),
                    )
                  }
                />
                {label}
              </label>
            ))}
          </fieldset>
          {editing.status === "AwaitingOwnerApproval" && (
            <fieldset disabled={busy}>
              <legend>Vehicles to share (optional)</legend>
              {data?.vehicles
                .filter((v) => v.approvalStatus === "Approved" && !v.operatorId)
                .map((v) => (
                  <label key={v.id} className="ow-inline">
                    <input
                      type="checkbox"
                      checked={vehicles.includes(v.id)}
                      onChange={(e) =>
                        setVehicles((old) =>
                          e.target.checked
                            ? [...old, v.id]
                            : old.filter((id) => id !== v.id),
                        )
                      }
                    />
                    {v.registration} - {v.name}
                  </label>
                ))}
              <p>New vehicles are not shared automatically.</p>
            </fieldset>
          )}
          <div className="ow-actions">
            <button className="op-btn primary" disabled={busy}>
              Save approval / permissions
            </button>
            <button
              className="op-btn"
              type="button"
              disabled={busy}
              onClick={() => setEditing(undefined)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {revokeId && (
        <div className="op-alert" role="alert">
          <p>
            Revoke operator access? Fresh owner approval will be required to
            reconnect. Running trips and historical records are preserved.
          </p>
          <button
            className="op-btn danger"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await ownerConnectionApi.revoke(revokeId);
                setRevokeId("");
              }, "Access revoked. Finish disconnection after outstanding trips close.")
            }
          >
            Confirm revoke
          </button>
          <button
            className="op-btn"
            disabled={busy}
            onClick={() => setRevokeId("")}
          >
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}
