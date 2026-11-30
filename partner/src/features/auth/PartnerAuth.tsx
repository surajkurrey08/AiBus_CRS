import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Code2,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { login, post } from "../../api/client";
import { Overlay } from "../../../../admin/src/components/ui/Overlay";
import "./partner-auth.css";

const registrationFields = [
  ["name", "Company name", "text", "Your travel company"],
  ["contactPerson", "Contact person", "text", "Full name"],
  ["businessEmail", "Business email", "email", "you@company.com"],
  ["phone", "Contact number", "tel", "Business contact number"],
  ["address", "Business address", "text", "Street, city and postal code"],
  [
    "registrationDetails",
    "Company registration details (optional)",
    "text",
    "Registration or business reference",
  ],
  [
    "technicalEmail",
    "Technical contact email",
    "email",
    "developer@company.com",
  ],
  [
    "intendedUsage",
    "Intended API usage",
    "text",
    "Tell us how you plan to use CRS APIs",
  ],
  [
    "password",
    "Owner password (8+ characters)",
    "password",
    "Create a strong password",
  ],
];
export function Auth() {
  const [mode, setMode] = useState("login"),
    [error, setError] = useState(""),
    [invalid, setInvalid] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [draft, setDraft] = useState<any>(),
    [visible, setVisible] = useState(false),
    [nextMode, setNextMode] = useState<string>();
  const form = useRef<HTMLFormElement>(null),
    dirty = useRef(false),
    errorSummary = useRef<HTMLDivElement>(null);
  const reset = new URLSearchParams(location.search).get("reset");
  const registering = !reset && mode === "register";
  useEffect(() => {
    if (error && !invalid) errorSummary.current?.focus();
  }, [error, invalid]);
  const fields = reset
    ? [["password", "New password", "password", "At least 8 characters"]]
    : registering
      ? registrationFields
      : mode === "reset"
        ? [["email", "Email", "email", "you@company.com"]]
        : [
            ["email", "Email", "email", "you@company.com"],
            ["password", "Password", "password", "Enter your password"],
          ];
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (dirty.current && registering) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [registering]);
  const changeMode = (value: string) => {
    setMode(value);
    setError("");
    setMessage("");
    setInvalid("");
    setVisible(false);
    dirty.current = false;
  };
  const navigate = (value: string) => {
    if (registering && dirty.current) setNextMode(value);
    else changeMode(value);
  };
  const renderField = ([name, label, type, placeholder]: string[]) => {
    const autoComplete =
      type === "password"
        ? mode === "login" && !reset
          ? "current-password"
          : "new-password"
        : type === "email"
          ? "email"
          : name === "contactPerson"
            ? "name"
            : name === "phone"
              ? "tel"
              : name === "name"
                ? "organization"
                : "off";

    if (!registering) {
      const inputId = `partner-${name}`;
      return (
        <div className="crs-signin-field" key={name}>
          {type === "password" ? (
            <LockKeyhole size={18} aria-hidden="true" />
          ) : (
            <Mail size={18} aria-hidden="true" />
          )}
          <div className="crs-signin-field-content">
            <label htmlFor={inputId}>{label}</label>
            <input
              id={inputId}
              name={name}
              aria-label={label}
              type={type === "password" && visible ? "text" : type}
              placeholder={placeholder}
              aria-invalid={invalid === name}
              aria-describedby={invalid === name ? "partner-auth-error" : undefined}
              autoComplete={autoComplete}
              disabled={busy}
            />
          </div>
          {type === "password" && (
            <button
              type="button"
              className="crs-password-toggle"
              aria-label={visible ? "Hide password" : "Show password"}
              aria-pressed={visible}
              disabled={busy}
              onClick={() => setVisible((v) => !v)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          )}
        </div>
      );
    }

    return (
      <label
        className={`portal-field ${name === "password" ? "auth-field-wide" : ""}`}
        key={name}
      >
        <span>{label}</span>
        <span
          className={
            type === "password" ? "auth-password-control" : "auth-input-control"
          }
        >
          <input
            name={name}
            aria-label={label}
            type={type === "password" && visible ? "text" : type}
            placeholder={placeholder}
            aria-invalid={invalid === name}
            aria-describedby={
              invalid === name
                ? "partner-auth-error"
                : name === "password"
                  ? "partner-password-hint"
                  : undefined
            }
            autoComplete={autoComplete}
            disabled={busy}
          />
          {type === "password" && (
            <button
              type="button"
              className="icon-btn"
              aria-label={visible ? "Hide password" : "Show password"}
              aria-pressed={visible}
              disabled={busy}
              onClick={() => setVisible((v) => !v)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          )}
        </span>
        {name === "password" && (
          <small id="partner-password-hint">
            Use 8?128 characters with at least 1 uppercase letter, 4 lowercase letters and 1 special character. This is your portal password, not an API
            key.
          </small>
        )}
      </label>
    );
  };
  return (
    <main className="crs-signin">
      <img
        className="crs-signin-logo"
        src="/CRS.png"
        alt="CRS — Central Reservation System"
      />
      <section
        className={`crs-signin-card ${registering ? "crs-signin-card--wide" : ""}`}
        aria-labelledby="partner-signin-title"
      >
        <div className="crs-signin-brand">
          <span className="crs-brand-icon">
            <Code2 size={22} aria-hidden="true" />
          </span>
          <div className="crs-signin-title-wrap">
            <span className="crs-signin-subtitle">
              {registering
                ? "Company Application"
                : reset || mode === "reset"
                  ? "Account Recovery"
                  : "Partner Login"}
            </span>
            <h1 id="partner-signin-title">
              {reset
                ? "Reset your password"
                : registering
                  ? "Register your company"
                  : mode === "reset"
                    ? "Recover access"
                    : "Welcome back"}
            </h1>
          </div>
        </div>
        {message && (
          <div className="partner-auth-feedback is-success" role="status">
            <CheckCircle2 size={18} />
            <span>{message}</span>
          </div>
        )}
        {error && (
          <div
            className="partner-auth-feedback is-error"
            id="partner-auth-error"
            role="alert"
            ref={errorSummary}
            tabIndex={-1}
          >
            <ShieldCheck size={18} />
            <span>{error}</span>
          </div>
        )}
          {draft ? (
            <div className="auth-draft">
              <h3>Your application draft is saved</h3>
              <p>
                Submit it for review within 24 hours, before leaving this page.
              </p>
              <button
                className="btn primary full"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError("");
                  try {
                    await post(
                      "/partner/applications/" + draft.id + "/submit",
                      { submissionToken: draft.submissionToken },
                    );
                    setDraft(undefined);
                    changeMode("login");
                    setMessage(
                      "Application submitted. CRS will review your company.",
                    );
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? "Submitting..." : "Submit draft for review"}
                <ArrowRight size={16} />
              </button>
            </div>
          ) : (
            <form
              key={mode + Boolean(reset)}
              ref={form}
              noValidate
              onChange={() => {
                dirty.current = true;
              }}
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                setError("");
                setInvalid("");
                const values = Object.fromEntries(
                  new FormData(e.currentTarget),
                ) as Record<string, string>;
                for (const [name, label, type] of fields) {
                  if (
                    (name !== "registrationDetails" && !values[name]?.trim()) ||
                    (type === "email" &&
                      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values[name])) ||
                    ((reset || registering) &&
                      name === "password" &&
                      values[name].length < 8)
                  ) {
                    setInvalid(name);
                    setError("Enter a valid " + label.toLowerCase() + ".");
                    (
                      form.current?.elements.namedItem(name) as HTMLElement
                    )?.focus();
                    return;
                  }
                }
                setBusy(true);
                setVisible(false);
                try {
                  if (reset) {
                    await post("/auth/reset-password", {
                      token: reset,
                      password: values.password,
                    });
                    history.replaceState(null, "", location.pathname);
                    dirty.current = false;
                    changeMode("login");
                    setMessage(
                      "Password changed. Sign in with your new password.",
                    );
                    form.current?.reset();
                  } else if (mode === "login")
                    await login(values.email, values.password);
                  else if (mode === "reset") {
                    await post("/auth/forgot-password", {
                      email: values.email,
                    });
                    dirty.current = false;
                    setMessage(
                      "If the account exists, a reset link has been sent.",
                    );
                  } else {
                    const result = await post("/partner/applications", {
                      ...values,
                      registrationDetails:
                        values.registrationDetails?.trim() || undefined,
                      requestedEnvironment: values.requestedEnvironment,
                      submit: values.submit !== "draft",
                    });
                    dirty.current = false;
                    if (result.data.submissionToken) setDraft(result.data);
                    else {
                      changeMode("login");
                      setMessage(
                        "Application submitted. Sign-in becomes available after approval.",
                      );
                      form.current?.reset();
                    }
                  }
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {registering ? (
                <>
                  <fieldset className="auth-fieldset">
                    <legend>Company details</legend>
                    <div className="auth-fields-grid">
                      {fields.slice(0, 6).map(renderField)}
                    </div>
                  </fieldset>
                  <fieldset className="auth-fieldset">
                    <legend>Integration &amp; account access</legend>
                    <div className="auth-fields-grid">
                      {fields.slice(6).map(renderField)}
                      <label className="portal-field">
                        <span>Requested environment</span>
                        <select name="requestedEnvironment" disabled={busy}>
                          <option>Sandbox</option>
                          <option>Production</option>
                        </select>
                      </label>
                      <label className="portal-field">
                        <span>Application action</span>
                        <select name="submit" disabled={busy}>
                          <option value="submit">Submit for approval</option>
                          <option value="draft">Save draft</option>
                        </select>
                      </label>
                    </div>
                    <p className="auth-environment-note">
                      Sandbox access is available after review. Production
                      requests are recorded for a separate approval process.
                    </p>
                  </fieldset>
                </>
              ) : (
                <div className="auth-login-fields" style={{ display: "grid", gap: "16px" }}>
                  {fields.map(renderField)}
                </div>
              )}
              <div className="auth-submit-area">
                <button className="btn primary full" disabled={busy}>
                  {busy
                    ? "Please wait..."
                    : reset
                      ? "Reset password"
                      : registering
                        ? "Save application"
                        : mode === "reset"
                          ? "Send reset link"
                          : "Sign in"}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
                {registering && (
                  <p>
                    Your application will be reviewed before portal access is
                    enabled.
                  </p>
                )}
              </div>
            </form>
          )}
          {!reset && !draft && (
            <div className="partner-auth-footer">
              {mode === "login" ? (
                <>
                  <span>New to CRS APIs?</span>
                  <div className="partner-auth-actions">
                    <button
                      type="button"
                      className="partner-auth-link"
                      disabled={busy}
                      onClick={() => navigate("register")}
                    >
                      Register company
                    </button>
                    <button
                      type="button"
                      className="partner-auth-link"
                      disabled={busy}
                      onClick={() => navigate("reset")}
                    >
                      Forgot password?
                    </button>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  className="partner-auth-link"
                  disabled={busy}
                  onClick={() => navigate("login")}
                >
                  <ArrowLeft size={15} />
                  Back to sign in
                </button>
              )}
            </div>
          )}
      </section>
      {nextMode && (
        <Overlay
          title="Discard company application?"
          onClose={() => setNextMode(undefined)}
        >
          <div className="dialog-body">
            <p>
              Your unsaved details will be cleared. Save a draft first if you
              want to submit it later.
            </p>
          </div>
          <div className="dialog-footer">
            <button className="btn" onClick={() => setNextMode(undefined)}>
              Keep editing
            </button>
            <button
              className="btn primary"
              onClick={() => {
                changeMode(nextMode);
                setNextMode(undefined);
              }}
            >
              Discard and continue
            </button>
          </div>
        </Overlay>
      )}
    </main>
  );
}
