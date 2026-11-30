import { useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BusFront,
  CheckCircle2,
  CircleAlert,
  LoaderCircle,
  LockKeyhole,
  Mail,
} from "lucide-react";
import { api, login } from "../../api/client.ts";
import { PasswordField } from "../../components/forms/PasswordField";
import "./auth.css";

type Mode = "login" | "register" | "forgot" | "reset";
const companyFields = [
  {
    name: "name",
    label: "Full name",
    placeholder: "Your full name",
    autoComplete: "name",
  },
  {
    name: "company",
    label: "Company name",
    placeholder: "Your travel company",
    autoComplete: "organization",
  },
  {
    name: "phone",
    label: "Phone number",
    placeholder: "Company contact number",
    autoComplete: "tel",
  },
  {
    name: "address",
    label: "Company address",
    placeholder: "City and business address",
    autoComplete: "street-address",
  },
];
const headings: Record<Mode, string> = {
  login: "Welcome back",
  register: "Register your company",
  forgot: "Forgot your password?",
  reset: "Set a new password",
};
const descriptions: Record<Mode, string> = {
  login: "Sign in to your operator workspace.",
  register:
    "Create your account. Your company will be reviewed before access is approved.",
  forgot: "Enter your account email and we’ll send you a reset link.",
  reset: "Choose a new password to get back to your workspace.",
};

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>(
    new URLSearchParams(location.search).has("reset") ? "reset" : "login",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  function changeMode(next: Mode) {
    if (pending.current) return;
    setMode(next);
    setPassword("");
    setError("");
    setMessage("");
    setFieldErrors({});
    requestAnimationFrame(() => heading.current?.focus());
  }
  function clearFieldError(name: string) {
    setFieldErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const invalid: Record<string, string> = {};
    if (mode === "register")
      for (const field of companyFields) {
        if (!String(fields[field.name] ?? "").trim())
          invalid[field.name] = `Enter your ${field.label.toLowerCase()}.`;
      }
    if (mode === "register" && !/^[0-9]{10}$/.test(String(fields.phone ?? "").trim()))
      invalid.phone = "Enter exactly 10 digits.";
    if (mode !== "reset" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      invalid.email = "Enter a valid email address.";
    if (mode !== "forgot" && !password)
      invalid.password = "Enter your password.";
    else if ((mode === "register" || mode === "reset") && (password.length < 8 || password.length > 128 || !/[A-Z]/.test(password) || (password.match(/[a-z]/g) ?? []).length < 4 || !/[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E]/.test(password)))
      invalid.password = "Use 8?128 characters with at least 1 uppercase letter, 4 lowercase letters and 1 special character.";
    setFieldErrors(invalid);
    setError("");
    setMessage("");
    if (Object.keys(invalid).length) {
      (
        form.current?.elements.namedItem(
          Object.keys(invalid)[0],
        ) as HTMLInputElement | null
      )?.focus();
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      if (mode === "login") await login(email.trim(), password);
      else if (mode === "register") {
        await api("/auth/register", {
          method: "POST",
          body: JSON.stringify({ ...fields, email: email.trim(), password }),
        });
        setMessage(
          "Registration submitted. A platform administrator must approve your operator account.",
        );
      } else if (mode === "reset") {
        await api("/auth/reset-password", {
          method: "POST",
          body: JSON.stringify({
            token: new URLSearchParams(location.search).get("reset"),
            password,
          }),
        });
        history.replaceState({}, "", location.pathname);
        setMode("login");
        setPassword("");
        setMessage("Password changed. Sign in to continue.");
      } else {
        await api("/auth/forgot-password", {
          method: "POST",
          body: JSON.stringify({ email: email.trim() }),
        });
        setMessage("If your account exists, a reset link was sent.");
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Request failed. Please try again.",
      );
      requestAnimationFrame(() => feedback.current?.focus());
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <main className="crs-signin">
      <img
        className="crs-signin-logo"
        src="/CRS.png"
        alt="CRS — Central Reservation System"
      />
      <section
        className={`crs-signin-card ${mode === "register" ? "crs-signin-card--wide" : ""}`}
        aria-labelledby="operator-auth-title"
      >
        {mode !== "login" && (
          <button
            type="button"
            className="operator-auth-back"
            disabled={busy}
            onClick={() => changeMode("login")}
          >
            <ArrowLeft size={15} aria-hidden="true" /> Back to sign in
          </button>
        )}
        <div className="crs-signin-brand">
          <span className="crs-brand-icon">
            <BusFront size={22} aria-hidden="true" />
          </span>
          <div className="crs-signin-title-wrap">
            <span className="crs-signin-subtitle">
              {mode === "login" ? "Operator Login" : "Operator Account"}
            </span>
            <h1 id="operator-auth-title" ref={heading} tabIndex={-1}>
              {headings[mode]}
            </h1>
          </div>
        </div>
        {mode !== "login" && (
          <p className="operator-auth-hint" style={{ margin: "0 0 14px" }}>
            {descriptions[mode]}
          </p>
        )}
        <form ref={form} noValidate aria-busy={busy} onSubmit={submit}>
          {mode === "register" && (
            <div className="operator-auth-company-fields">
              {companyFields.map((field) => (
                <div className="operator-auth-field" key={field.name}>
                  <label htmlFor={`operator-${field.name}`}>
                    {field.label}
                  </label>
                  <input
                    id={`operator-${field.name}`}
                    name={field.name}
                    type={field.name === "phone" ? "tel" : "text"}
                    placeholder={field.placeholder}
                    autoComplete={field.autoComplete}
                    required
                    disabled={busy}
                    maxLength={field.name === "phone" ? 10 : 200}
                    aria-invalid={!!fieldErrors[field.name]}
                    aria-describedby={
                      fieldErrors[field.name]
                        ? `operator-${field.name}-error`
                        : undefined
                    }
                    onChange={() => clearFieldError(field.name)}
                  />
                  {fieldErrors[field.name] && (
                    <span
                      className="operator-auth-field-error"
                      id={`operator-${field.name}-error`}
                    >
                      {fieldErrors[field.name]}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
          {mode !== "reset" && (
            <div className="crs-signin-field-group">
              <div className="crs-signin-field">
                <Mail size={18} aria-hidden="true" />
                <div className="crs-signin-field-content">
                  <label htmlFor="operator-email">Email</label>
                  <input
                    id="operator-email"
                    type="email"
                    name="email"
                    autoComplete={mode === "login" ? "username" : "email"}
                    placeholder="you@yourcompany.com"
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      clearFieldError("email");
                    }}
                    required
                    disabled={busy}
                    maxLength={254}
                    spellCheck={false}
                    autoCapitalize="none"
                    aria-invalid={!!fieldErrors.email}
                    aria-describedby={
                      fieldErrors.email ? "operator-email-error" : undefined
                    }
                  />
                </div>
              </div>
              {fieldErrors.email && (
                <span
                  className="operator-auth-field-error"
                  id="operator-email-error"
                >
                  {fieldErrors.email}
                </span>
              )}
            </div>
          )}
          {mode !== "forgot" && (
            <div className="crs-signin-field-group">
              <div className="crs-signin-field">
                <LockKeyhole size={18} aria-hidden="true" />
                <div className="crs-signin-field-content">
                  <label htmlFor="operator-password">Password</label>
                  <PasswordField
                    key={mode}
                    id="operator-password"
                    name="password"
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    placeholder={
                      mode === "login"
                        ? "Enter your password"
                        : "Create a password"
                    }
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      clearFieldError("password");
                    }}
                    required
                    disabled={busy}
                    maxLength={128}
                    aria-invalid={!!fieldErrors.password}
                    aria-describedby={
                      fieldErrors.password
                        ? "operator-password-error"
                        : mode === "login"
                          ? undefined
                          : "operator-password-help"
                    }
                  />
                </div>
              </div>
              {fieldErrors.password ? (
                <span
                  className="operator-auth-field-error"
                  id="operator-password-error"
                >
                  {fieldErrors.password}
                </span>
              ) : (
                mode !== "login" && (
                  <span
                    className="operator-auth-hint"
                    id="operator-password-help"
                  >
                    Use 8?128 characters with at least 1 uppercase letter, 4 lowercase letters and 1 special character.
                  </span>
                )
              )}
              {mode === "login" && (
                <div className="crs-signin-row-end">
                  <button
                    type="button"
                    className="operator-auth-link"
                    disabled={busy}
                    onClick={() => changeMode("forgot")}
                  >
                    Forgot password?
                  </button>
                </div>
              )}
            </div>
          )}
          <div
            className={`operator-auth-feedback${error ? " is-error" : message ? " is-success" : ""}`}
            ref={feedback}
            tabIndex={-1}
            role={error ? "alert" : "status"}
          >
            {error ? (
              <>
                <CircleAlert size={17} aria-hidden="true" />
                <span>{error}</span>
              </>
            ) : message ? (
              <>
                <CheckCircle2 size={17} aria-hidden="true" />
                <span>{message}</span>
              </>
            ) : null}
          </div>
          <button
            type="submit"
            className="btn primary full operator-auth-submit"
            disabled={busy}
          >
            {busy ? (
              <>
                <LoaderCircle
                  className="operator-auth-spinner"
                  size={18}
                  aria-hidden="true"
                />{" "}
                Please wait…
              </>
            ) : (
              <>
                {mode === "login"
                  ? "Sign in"
                  : mode === "register"
                    ? "Submit registration"
                    : mode === "reset"
                      ? "Save password"
                      : "Send reset link"}
                <ArrowRight size={18} aria-hidden="true" />
              </>
            )}
          </button>
        </form>
        {mode === "login" && (
          <div className="operator-auth-register">
            <span>New to CRS?</span>
            <button
              type="button"
              className="operator-auth-link"
              disabled={busy}
              onClick={() => changeMode("register")}
            >
              Register your operator company{" "}
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
