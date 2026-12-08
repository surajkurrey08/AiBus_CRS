import { useEffect, useState } from "react";
import { api } from "../../api/client";

type Connection = {
  id: string;
  operatorName: string;
  status: string;
  vehicles: number;
};
export function AdminOwnerConnections({
  ownerId,
  canWrite,
}: {
  ownerId: string;
  canWrite: boolean;
}) {
  const [rows, setRows] = useState<Connection[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  async function load() {
    setRows(
      (await api<Connection[]>(`/platform/owners/${ownerId}/connections`)).data,
    );
  }
  useEffect(() => {
    setError("");
    void load().catch((e) => setError(e.message));
  }, [ownerId]);
  async function change(row: Connection) {
    setBusy(true);
    setError("");
    try {
      await api(`/platform/owners/connections/${row.id}/status`, {
        method: "POST",
        body: JSON.stringify({
          status: row.status === "Suspended" ? "Connected" : "Suspended",
          reason,
        }),
      });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel" style={{ padding: 18, marginTop: 16 }}>
      <h3>Owner–operator connections</h3>
      <p>
        Owners choose operators and shared vehicles. Admin can suspend an
        accepted connection to block new trips while preserving existing
        records.
      </p>
      {error && <p role="alert">{error}</p>}
      {!rows.length && <p>No operator connections.</p>}
      {canWrite && (
        <label>
          Reason for suspension/resume
          <input
            value={reason}
            minLength={3}
            maxLength={240}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      )}
      {rows.map((row) => (
        <div
          key={row.id}
          style={{ display: "flex", gap: 12, alignItems: "center", padding: 8 }}
        >
          <strong>{row.operatorName}</strong>
          <span>
            {row.status} · {row.vehicles} selected vehicles
          </span>
          {canWrite && ["Connected", "Suspended"].includes(row.status) && (
            <button
              className="btn secondary"
              disabled={busy || reason.trim().length < 3}
              onClick={() => void change(row)}
            >
              {row.status === "Suspended"
                ? "Resume Connection"
                : "Suspend Connection"}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
