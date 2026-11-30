import { useState } from "react";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck } from "lucide-react";
import { login } from "../../api/client";
import "./admin-login.css";

export function AdminLogin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  return (
    <main className="crs-signin">
      <img
        className="crs-signin-logo"
        src="/CRS.png"
        alt="CRS — Central Reservation System"
      />
      <section className="crs-signin-card" aria-labelledby="admin-signin-title">
        <div className="crs-signin-brand">
          <span className="crs-brand-icon">
            <ShieldCheck size={22} aria-hidden="true" />
          </span>
          <h1 id="admin-signin-title">Admin Login</h1>
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setError("");
            try {
              await login(email, password);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="crs-signin-field">
            <Mail size={18} aria-hidden="true" />
            <div className="crs-signin-field-content">
              <label htmlFor="admin-email">Email</label>
              <input
                id="admin-email"
                required
                type="email"
                autoComplete="username"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
          <div className="crs-signin-field">
            <LockKeyhole size={18} aria-hidden="true" />
            <div className="crs-signin-field-content">
              <label htmlFor="admin-password">Password</label>
              <input
                id="admin-password"
                required
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="crs-password-toggle"
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((shown) => !shown)}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="btn primary full" disabled={busy}>
            {busy ? "Signing in..." : "Sign in"}
            {!busy && <ArrowRight size={17} aria-hidden="true" />}
          </button>
        </form>
      </section>
    </main>
  );
}
