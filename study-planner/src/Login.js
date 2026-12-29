import { useEffect, useState } from "react";
import { api } from "./services/api";

const BOOKS = [
  { label: "MATH", width: 200, color: "#cfe0fa" },
  { label: "PHYSICS", width: 182, color: "#b9d4f7" },
  { label: "HISTORY", width: 196, color: "#dbe7fc" },
  { label: "BIOLOGY", width: 172, color: "#a9c9f4" },
];

function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch (e) {
    return "";
  }
}

export default function Login({ onLoggedIn }) {
  const [mode, setMode] = useState("login");
  const [resetToken, setResetToken] = useState("");
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "" });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const token = params.get("reset");
      if (token) {
        setResetToken(token);
        setMode("reset");
      }
    } catch (e) {
      // ignore
    }
  }, []);

  const switchMode = (next) => {
    setMode(next);
    setError("");
    setMessage("");
  };

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (mode === "forgot") {
        const result = await api("/auth/forgot-password", {
          method: "POST",
          body: { email: form.email },
          auth: false,
        });
        setMessage(result.message || "Check your email for the reset link.");
        return;
      }
      if (mode === "reset") {
        if (form.password !== form.confirm) {
          setError("The two passwords do not match.");
          return;
        }
        const result = await api("/auth/reset-password", {
          method: "POST",
          body: { token: resetToken, password: form.password },
          auth: false,
        });
        setMessage(result.message || "Your password is changed. You can log in now.");
        setResetToken("");
        setForm({ name: "", email: "", password: "", confirm: "" });
        setMode("login");
        // Drop the one-time reset token from the address bar.
        try {
          const url = new URL(window.location.href);
          url.searchParams.delete("reset");
          window.history.replaceState({}, "", url.pathname + url.search);
        } catch (e) {
          // ignore
        }
        return;
      }
      const path = mode === "login" ? "/auth/login" : "/auth/register";
      const timezone = browserTimezone();
      const body = mode === "login"
        ? { email: form.email, password: form.password, timezone }
        : { name: form.name, email: form.email, password: form.password, timezone };
      const result = await api(path, { method: "POST", body, auth: false });
      onLoggedIn(result.token, result.user);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const heading = {
    login: "Welcome back.",
    register: "Create your account.",
    forgot: "Forgot your password?",
    reset: "Choose a new password.",
  }[mode];
  const subheading = {
    login: "Log in to see your plan, tasks and progress.",
    register: "Sign up in a few seconds. No card needed.",
    forgot: "Enter your email and we will send you a reset link.",
    reset: "Enter a new password for your account.",
  }[mode];

  return (
    <div className="login-wrap">
      <div className="login-shell fade-in">
        <div className="login-art">
          <span className="spark" style={{ top: 28, left: 30 }}>✦</span>
          <span className="spark" style={{ top: 64, right: 46, fontSize: 13 }}>✦</span>
          <span className="spark" style={{ bottom: 170, right: 28, fontSize: 12 }}>✦</span>

          <div className="row" style={{ gap: 8, position: "relative", zIndex: 1 }}>
            <div className="logo-mark" style={{ background: "#241f3a", color: "#fff" }}>A</div>
            <strong style={{ fontFamily: "Fraunces, Georgia, serif", fontSize: 17 }}>AdaptiveStudy</strong>
          </div>

          <div className="login-books">
            {BOOKS.map((b) => (
              <div key={b.label} className="book" style={{ width: b.width, background: b.color }}>
                {b.label}
              </div>
            ))}
          </div>

          <div>
            <h2>Start learning<br />today.</h2>
            <p>Plan your study, track your progress, and get personal recommendations.</p>
          </div>
        </div>

        <form className="login-form" onSubmit={submit}>
          <div className="eyebrow" style={{ marginBottom: 10 }}>Study planner</div>
          <h1 className="page-title" style={{ fontSize: 30, marginBottom: 6 }}>{heading}</h1>
          <p className="small muted" style={{ margin: "0 0 20px" }}>{subheading}</p>

          {(mode === "login" || mode === "register") && (
            <div className="login-tabs">
              <button type="button" className={`nav-btn ${mode === "login" ? "active" : ""}`} onClick={() => switchMode("login")}>Login</button>
              <button type="button" className={`nav-btn ${mode === "register" ? "active" : ""}`} onClick={() => switchMode("register")}>Create account</button>
            </div>
          )}

          {error && <div className="alert alert-error">{error}</div>}
          {message && <div className="alert alert-success">{message}</div>}

          {mode === "register" && (
            <div style={{ marginBottom: 13 }}>
              <div className="field-label">Name</div>
              <input style={{ width: "100%" }} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" autoComplete="name" required />
            </div>
          )}
          {mode !== "reset" && (
            <div style={{ marginBottom: 13 }}>
              <div className="field-label">Email</div>
              <input style={{ width: "100%" }} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" autoComplete="email" required />
            </div>
          )}
          {mode !== "forgot" && (
            <div style={{ marginBottom: mode === "reset" ? 13 : 20 }}>
              <div className="field-label">{mode === "reset" ? "New password" : "Password"}</div>
              <input style={{ width: "100%" }} type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="At least 6 characters" minLength={6} autoComplete={mode === "login" ? "current-password" : "new-password"} required />
            </div>
          )}
          {mode === "reset" && (
            <div style={{ marginBottom: 20 }}>
              <div className="field-label">Repeat new password</div>
              <input style={{ width: "100%" }} type="password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} placeholder="Type it again" minLength={6} autoComplete="new-password" required />
            </div>
          )}

          <button className="btn" style={{ width: "100%", padding: "12px 0", fontSize: 13 }} disabled={busy}>
            {busy ? "Please wait..." : {
              login: "Login",
              register: "Create account",
              forgot: "Send reset link",
              reset: "Change password",
            }[mode]}
          </button>

          {mode === "login" && (
            <button type="button" className="btn-ghost btn-sm" style={{ width: "100%", marginTop: 10 }} onClick={() => switchMode("forgot")}>
              Forgot password?
            </button>
          )}
          {(mode === "forgot" || mode === "reset") && (
            <button type="button" className="btn-ghost btn-sm" style={{ width: "100%", marginTop: 10 }} onClick={() => switchMode("login")}>
              Back to login
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
