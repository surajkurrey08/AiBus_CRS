import { useState } from "react";
import { api } from "../../../api/client";
export function InlineRouteCity({
  name,
  busy,
  onBusy,
  onSaved,
}: {
  name: string;
  busy: boolean;
  onBusy: (v: boolean) => void;
  onSaved: (city: Record<string, any>) => void;
}) {
  const [state, setState] = useState("Maharashtra"),
    [country, setCountry] = useState("India"),
    [error, setError] = useState("");
  return (
    <section
      style={{
        border: "1px solid #dce1e8",
        borderRadius: 8,
        padding: 12,
        marginTop: 8,
      }}
    >
      <strong>New city: {name}</strong>
      <p>
        Not in your City Master. Save it here to reuse it in routes and
        pickup/drop points.
      </p>
      <div className="route-editor-grid">
        <label>
          State / region
          <input
            aria-label={"State for " + name}
            value={state}
            disabled={busy}
            onChange={(e) => setState(e.target.value)}
          />
        </label>
        <label>
          Country
          <input
            aria-label={"Country for " + name}
            value={country}
            disabled={busy}
            onChange={(e) => setCountry(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn secondary"
          disabled={busy}
          onClick={async () => {
            if (busy) return;
            if (!state.trim() || !country.trim()) {
              setError("Enter state and country before saving the city.");
              return;
            }
            onBusy(true);
            setError("");
            try {
              const result = await api("/operator/area-master/cities", {
                method: "POST",
                body: JSON.stringify({
                  name: name.trim(),
                  state: state.trim(),
                  country: country.trim(),
                  status: "Active",
                }),
              });
              onSaved(result.data);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              onBusy(false);
            }
          }}
        >
          Save {name} to City Master
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
