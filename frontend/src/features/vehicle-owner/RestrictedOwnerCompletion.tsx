import { useState } from "react";
import { api } from "../../api/client";
export function RestrictedOwnerCompletion({
  connectionId,
  refresh,
}: {
  connectionId: string;
  refresh: () => Promise<void>;
}) {
  const [trips, setTrips] = useState<any[]>();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const base = `/operator/owner-connections/${connectionId}/completion`;
  async function load() {
    setTrips((await api<any[]>(base)).data);
  }
  async function run(tripId?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (tripId) {
        await api(`${base}/trips/${tripId}`, {
          method: "POST",
          body: JSON.stringify({ reason }),
        });
        setReason("");
        await refresh();
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <p>
        Normal access is blocked. Only an already running or arrived trip can be
        completed here. Future trips require owner re-authorization or Admin
        assistance.
      </p>
      <button
        className="btn secondary"
        disabled={busy}
        onClick={() => void run()}
      >
        Review outstanding trips
      </button>
      {error && <p role="alert">{error}</p>}
      {trips && (
        <>
          <label>
            Completion reason
            <input
              minLength={10}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {trips.length === 0 && <p>No outstanding trips.</p>}
          {trips.map((t) => (
            <p key={t._id}>
              {t.tripNumber || t._id} - {t.routeName || "Trip"} - {t.status}
              {["On Road", "Arrived"].includes(t.status) && (
                <button
                  className="btn secondary"
                  disabled={busy || reason.trim().length < 10}
                  onClick={() => void run(t._id)}
                >
                  Mark completed
                </button>
              )}
            </p>
          ))}
        </>
      )}
    </section>
  );
}
