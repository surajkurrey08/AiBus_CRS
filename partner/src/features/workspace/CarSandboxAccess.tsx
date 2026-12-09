import { useState } from "react";
import { KeyRound, ExternalLink } from "lucide-react";
import { api } from "../../api/client";
import { Panel } from "../../../../admin/src/components/ui/Panel";

export function CarSandboxAccess() {
  const [password, setPassword] = useState("");
  const [result, setResult] = useState<{ token: string; expiresAt: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  return (
    <Panel
      title="Car API sandbox"
      aside={
        <a
          className="btn"
          href="/api/v1/car/docs/"
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink size={14} aria-hidden="true" />
          Open Car Swagger
        </a>
      }
    >
      <div className="portal-pad partner-car-token-card">
        <form
          className="partner-token-form"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError("");
            setResult(undefined);
            try {
              const response = await api("/partner/car/token", {
                method: "POST",
                body: JSON.stringify({ password }),
              });
              setResult(response.data);
            } catch (err) {
              setError(
                err instanceof Error
                  ? err.message
                  : "Unable to generate token",
              );
            } finally {
              setPassword("");
              setBusy(false);
            }
          }}
        >
          <label className="portal-field">
            <span>Current account password</span>
            <input
              type="password"
              autoComplete="current-password"
              placeholder="Enter password to generate 45-min token"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <button className="btn primary" disabled={busy}>
            <KeyRound size={15} aria-hidden="true" />
            {busy ? "Generating…" : "Generate / renew Car token"}
          </button>
        </form>
        <div className="partner-car-meta">
          <span>
            Base URL: <code>/api/v1/car</code>
          </span>
          <span>45-minute demo inventory token</span>
        </div>
        {error && <p role="alert">{error}</p>}
        {result && (
          <div className="partner-car-result">
            <div className="partner-car-result-head">
              <span>
                Expires: {new Date(result.expiresAt).toLocaleString()}
              </span>
              <button
                type="button"
                className="btn"
                onClick={() => setResult(undefined)}
              >
                Hide token
              </button>
            </div>
            <label className="portal-field" style={{ marginBottom: 0 }}>
              <span>Car bearer token</span>
              <textarea readOnly value={result.token} />
            </label>
          </div>
        )}
      </div>
    </Panel>
  );
}
