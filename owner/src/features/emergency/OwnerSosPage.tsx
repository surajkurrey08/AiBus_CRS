import { useEffect, useState } from "react";
import { ownerPanelApi, ownerPhase3Api } from "../../api";

export function OwnerSosPage() {
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [incidents, setIncidents] = useState<any[]>([]);
  const [vehicleId, setVehicleId] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function load() {
    const [fleet, cases] = await Promise.all([
      ownerPanelApi.vehicles({ limit: 100 }),
      ownerPhase3Api.incidents({ limit: 20 }),
    ]);
    setVehicles(fleet.data?.vehicles || []);
    setIncidents(cases.data?.items || cases.data?.incidents || []);
  }
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  return (
    <section className="op-card ow-page">
      <div>
        <h2>SOS - Contact Admin</h2>
        <p>
          After speaking to your driver by phone, report the vehicle problem
          here for Admin assistance. This form records an SOS; it does not place
          a phone call.
        </p>
      </div>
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
        style={{ display: "grid", gap: 16 }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          setNotice("");
          try {
            const result = await ownerPhase3Api.createIncident({
              vehicleId,
              incidentType: "Other Emergency",
              severity: "High",
              description,
              manualAddress: location,
              passengerCount: 0,
              assistanceRequired: {
                mechanic: false,
                towing: false,
                replacement: false,
                medicalOrPolice: false,
              },
            });
            setNotice(
              `SOS recorded${result.data?.sosReference ? `: ${result.data.sosReference}` : "."}`,
            );
            setDescription("");
            setLocation("");
            await load();
          } catch (issue) {
            setError((issue as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset
          disabled={busy}
          style={{ display: "grid", gap: 16, border: 0, padding: 0 }}
        >
          <label>
            Vehicle
            <select
              required
              value={vehicleId}
              onChange={(e) => setVehicleId(e.target.value)}
            >
              <option value="">Select your vehicle</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.registrationNumber || v.registration} -{" "}
                  {v.vehicleName || v.name || "Vehicle"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Location / landmark
            <input
              required
              maxLength={240}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </label>
          <label>
            Driver's problem
            <textarea
              required
              minLength={10}
              maxLength={1000}
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <button className="op-btn danger" type="submit">
            {busy ? "Sending SOS..." : "Send SOS to Admin"}
          </button>
        </fieldset>
      </form>
      <div className="ow-heading">
        <h3>Your recent SOS cases</h3>
        <button
          className="op-btn"
          disabled={busy}
          onClick={() => void load().catch((e) => setError(e.message))}
        >
          Refresh status
        </button>
      </div>
      {!incidents.length && <p className="op-empty">No SOS cases recorded.</p>}
      {incidents.map((c) => (
        <article className="ow-statement" key={c.id || c._id}>
          <strong>{c.sosReference || "SOS"}</strong>
          <span className="op-badge info">{c.status}</span>
          <p>{c.description}</p>
        </article>
      ))}
    </section>
  );
}
