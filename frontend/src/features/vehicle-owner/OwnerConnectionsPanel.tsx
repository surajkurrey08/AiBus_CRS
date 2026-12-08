import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { Overlay } from "../../components";
import { OwnerApiPlugin } from "./OwnerApiPlugin";
import { RestrictedOwnerCompletion } from "./RestrictedOwnerCompletion";
import type { OwnerConnection } from "../../../../integrations/owner-connections/types";

const endpoint = "/operator/owner-connections";
function invitationToken(value: string) {
  if (/^[a-f0-9]{64}$/.test(value.trim())) return value.trim();
  try {
    return (
      new URLSearchParams(new URL(value).hash.split("?")[1] || "").get(
        "invite",
      ) || ""
    );
  } catch {
    return "";
  }
}
export function OwnerConnectionsPanel() {
  const [legacyOpen, setLegacyOpen] = useState(false);
  const [rows, setRows] = useState<OwnerConnection[]>();
  const [link, setLink] = useState("");
  const [preview, setPreview] = useState<OwnerConnection>();
  const [addVehicle, setAddVehicle] = useState<OwnerConnection>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function load() {
    setRows((await api<OwnerConnection[]>(endpoint)).data);
  }
  async function action(work: () => Promise<unknown>, success = "") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
      if (success) setNotice(success);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load().catch((e) => setError(e.message));
    const token = new URLSearchParams(
      window.location.hash.split("?")[1] || "",
    ).get("invite");
    if (token) {
      setLink(token);
      setLegacyOpen(true);
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}#owners`,
      );
    }
  }, []);
  async function decision(
    row: OwnerConnection,
    value: "Connected" | "Rejected",
  ) {
    await action(
      async () => {
        await api(`${endpoint}/${row.id}/decision`, {
          method: "POST",
          body: JSON.stringify({
            decision: value,
            expectedRevision: row.revision,
          }),
        });
        setPreview(undefined);
        setLink("");
      },
      value === "Connected"
        ? "Owner connected. Shared vehicles are available in Vehicles."
        : "Connection request rejected.",
    );
  }
  function details(row: OwnerConnection) {
    return (
      <>
        <p>
          {row.owner?.companyName || row.owner?.name} · {row.owner?.email}{" "}
          {row.owner?.phone || ""}
        </p>
        {row.message && <p>Owner message: {row.message}</p>}
        {row.vehicles?.length ? (
          <ul>
            {row.vehicles.map((v) => (
              <li key={v.id}>
                {v.registration} · {v.name} · {v.capacity} passenger seats
              </li>
            ))}
          </ul>
        ) : (
          <p>
            No vehicles shared yet. The owner can share vehicles after
            connection.
          </p>
        )}
      </>
    );
  }
  return (
    <div className="owner-connections-workspace">
      <OwnerApiPlugin refresh={load} />
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <details
        className="owner-legacy-invitation"
        open={legacyOpen}
        onToggle={(e) => setLegacyOpen(e.currentTarget.open)}
      >
        <summary>Have an existing owner connection link?</summary>
        <div className="owner-legacy-content">
          <p>
            Owner accounts are created by the platform administrator. Accept a
            request to manage only the vehicles the owner shares with you.
          </p>
          <form
            className="owner-legacy-form"
            onSubmit={(e) => {
              e.preventDefault();
              void action(async () => {
                const token = invitationToken(link);
                if (!token)
                  throw Error("Paste a valid owner connection link or code.");
                setPreview(
                  (
                    await api<OwnerConnection>(`${endpoint}/preview`, {
                      method: "POST",
                      body: JSON.stringify({ token }),
                    })
                  ).data,
                );
              });
            }}
            style={{ display: "grid", gap: 8 }}
          >
            <label>
              Owner connection link or code
              <input
                value={link}
                onChange={(e) => setLink(e.target.value)}
                autoComplete="off"
                required
              />
            </label>
            <div>
              <button className="btn primary" disabled={busy}>
                Preview Connection
              </button>{" "}
              <button
                className="btn secondary"
                type="button"
                disabled={busy}
                onClick={() => void action(load)}
              >
                Refresh requests
              </button>
            </div>
          </form>
        </div>
      </details>
      <div className="owner-connections-heading">
        <div>
          <h3>Owner connection requests</h3>
          <p>View access status, shared vehicles and owner permissions.</p>
        </div>
        <span>
          {rows ? `${rows.length} connections` : "Loading connections..."}
        </span>
      </div>
      {preview && (
        <section className="panel" style={{ padding: 16 }}>
          <h3>Review {preview.owner?.name}</h3>
          {details(preview)}
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => void decision(preview, "Connected")}
          >
            Accept & Connect
          </button>{" "}
          <button
            className="btn secondary"
            disabled={busy}
            onClick={() => setPreview(undefined)}
          >
            Close preview
          </button>
        </section>
      )}
      {!rows && <p role="status">Loading owner connections…</p>}
      {rows?.length === 0 && (
        <div className="owner-connections-empty">
          <strong>No owner requests yet.</strong>
          <p>Use an invitation above to connect your first owner.</p>
        </div>
      )}
      {rows?.map((row) => (
        <article key={row.id} className="owner-connection-card">
          <h3>
            {row.owner?.name || "Owner"}
            <span
              className={`owner-connection-status ${row.status === "Connected" && row.accessEnabled !== false && !row.revokedAt ? "active" : ""}`}
            >
              {row.revokedAt
                ? "Revoked"
                : row.status === "Connected" && row.accessEnabled === false
                  ? "Disabled"
                  : row.status === "AwaitingOwnerApproval"
                    ? "Awaiting owner approval"
                    : row.status}
            </span>
          </h3>
          {details(row)}
          <p>
            API access:{" "}
            {row.revokedAt
              ? "Revoked"
              : row.status === "Connected" && row.accessEnabled !== false
                ? "Active"
                : row.status === "AwaitingOwnerApproval"
                  ? "Awaiting owner approval"
                  : "Unavailable"}
          </p>
          {row.connectionPermissions && (
            <small>
              Permissions: {row.connectionPermissions.join(", ") || "None"}
            </small>
          )}
          {(["Disconnecting", "Suspended"].includes(row.status) ||
            (row.status === "Connected" && row.accessEnabled === false)) && (
            <RestrictedOwnerCompletion connectionId={row.id} refresh={load} />
          )}
          {row.status === "Pending" && (
            <div className="heading-actions">
              <button
                className="btn primary"
                disabled={busy}
                onClick={() => void decision(row, "Connected")}
              >
                Accept & Connect
              </button>
              <button
                className="btn secondary"
                disabled={busy}
                onClick={() => void decision(row, "Rejected")}
              >
                Reject Request
              </button>
            </div>
          )}
          {row.status === "Connected" &&
            row.accessEnabled !== false &&
            !row.revokedAt &&
            (!row.connectionPermissions ||
              row.connectionPermissions.includes("vehicles:submit")) && (
              <button
                className="btn secondary"
                disabled={busy}
                onClick={() => setAddVehicle(row)}
              >
                Add vehicle for owner
              </button>
            )}
          {row.status === "Disconnecting" && (
            <p>
              New trips are blocked. Resolve existing trips and emergency
              reservations so the owner can finish disconnection.
            </p>
          )}
        </article>
      ))}
      {addVehicle && (
        <Overlay
          title={`Add vehicle for ${addVehicle.owner?.name}`}
          onClose={() => {
            if (!busy) setAddVehicle(undefined);
          }}
        >
          <form
            className="car-editor-form"
            onSubmit={(e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              void action(async () => {
                await api(`${endpoint}/${addVehicle.id}/vehicles`, {
                  method: "POST",
                  body: JSON.stringify({
                    action: "CREATE",
                    registrationNumber: fields.get("registrationNumber"),
                    make: fields.get("make"),
                    model: fields.get("model"),
                    vehicleCategory: fields.get("vehicleCategory"),
                    seatingCapacity: Number(fields.get("seatingCapacity")),
                    year: Number(fields.get("year")),
                    fuelType: fields.get("fuelType"),
                  }),
                });
                setAddVehicle(undefined);
              }, "Vehicle submitted. After owner confirmation it is saved automatically; the owner can then share it.");
            }}
          >
            <div
              className="car-editor-body"
              style={{ display: "grid", gap: 12 }}
            >
              <p>
                This creates an ownership confirmation request, not an
                immediately bookable vehicle.
              </p>
              <label>
                Registration number
                <input
                  name="registrationNumber"
                  required
                  minLength={4}
                  maxLength={24}
                  disabled={busy}
                />
              </label>
              <label>
                Make
                <input name="make" required maxLength={80} disabled={busy} />
              </label>
              <label>
                Model
                <input name="model" required maxLength={80} disabled={busy} />
              </label>
              <label>
                Category
                <select name="vehicleCategory" disabled={busy}>
                  {[
                    "Sedan",
                    "Hatchback",
                    "SUV",
                    "MUV",
                    "Tempo Traveller",
                    "Mini Bus",
                    "Seater Bus",
                    "Sleeper Bus",
                    "Other",
                  ].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Passenger seats
                <input
                  type="number"
                  name="seatingCapacity"
                  defaultValue={4}
                  min={1}
                  max={100}
                  required
                  disabled={busy}
                />
              </label>
              <label>
                Manufacturing year
                <input
                  type="number"
                  name="year"
                  defaultValue={new Date().getFullYear()}
                  min={1980}
                  max={2040}
                  required
                  disabled={busy}
                />
              </label>
              <label>
                Fuel type
                <select name="fuelType" disabled={busy}>
                  {[
                    "Diesel",
                    "Petrol",
                    "CNG",
                    "Electric",
                    "Hybrid",
                    "Other",
                  ].map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
              {error && <p role="alert">{error}</p>}
            </div>
            <div className="car-editor-footer">
              <button
                className="btn secondary"
                type="button"
                disabled={busy}
                onClick={() => setAddVehicle(undefined)}
              >
                Cancel
              </button>
              <button className="btn primary" disabled={busy}>
                Send to owner for confirmation
              </button>
            </div>
          </form>
        </Overlay>
      )}
    </div>
  );
}
