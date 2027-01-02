import { useCallback, useEffect, useState } from "react";
import Login from "./Login";
import Dashboard from "./Dashboard";
import StudyPlanner from "./StudyPlanner";
import Calendar from "./Calendar";
import Projects from "./Projects";
import Features from "./Features";
import Analytics from "./Analytics";
import Groups from "./Groups";
import Todos from "./Todos";
import { api, apiGet, apiPost, apiPut, getToken, setToken } from "./services/api";
import usePomodoro from "./hooks/usePomodoro";
import useStopwatch, { formatStopwatch } from "./hooks/useStopwatch";
import useReminders from "./hooks/useReminders";
import RemindersModal from "./components/RemindersModal";
import { registerServiceWorker, syncPushSubscription, unsubscribeFromPush } from "./services/push";
import { formatClock } from "./utils/pomodoro";
import { Loader } from "./components/ui";

const PAGES = [
  { key: "dashboard", label: "Home" },
  { key: "planner", label: "Planner" },
  { key: "calendar", label: "Calendar" },
  { key: "projects", label: "Projects" },
  { key: "groups", label: "Groups" },
  { key: "todos", label: "To-do" },
  { key: "focus", label: "Focus" },
  { key: "analytics", label: "Analytics" },
];

function initials(name, email) {
  const source = (name || email || "?").trim();
  const parts = source.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [page, setPage] = useState("dashboard");
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem("adaptive_study_theme") || "light"; } catch (e) { return "light"; }
  });
  const [activeTask, setActiveTask] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showReminders, setShowReminders] = useState(false);
  const [browserReminders, setBrowserReminders] = useState(false);
  const pomodoro = usePomodoro({ activeTask });
  const stopwatch = useStopwatch({ activeTask });

  // Only one timer runs at a time. Starting one pauses the other.
  const togglePomodoro = () => {
    if (!pomodoro.running) stopwatch.pause();
    pomodoro.toggle();
  };
  const toggleStopwatch = () => {
    if (!stopwatch.running) pomodoro.pause();
    stopwatch.toggle();
  };
  const pomodoroActions = { ...pomodoro, toggle: togglePomodoro };
  const stopwatchActions = { ...stopwatch, toggle: toggleStopwatch };
  const reminders = useReminders({ enabled: Boolean(user) && browserReminders });

  useEffect(() => {
    if (!user) {
      setBrowserReminders(false);
      return undefined;
    }
    let cancelled = false;
    apiGet("/reminders/settings")
      .then((res) => {
        const on = Boolean(res.settings && res.settings.browser_enabled);
        if (!cancelled) setBrowserReminders(on);
        if (on && res.push_configured) syncPushSubscription();
      })
      .catch(() => { /* reminders settings are optional */ });
    return () => { cancelled = true; };
  }, [user]);

  // Keep the user's time zone up to date so reminders fire at the right hour.
  useEffect(() => {
    if (!user) return undefined;
    let detected = "";
    try {
      detected = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch (e) {
      detected = "";
    }
    if (!detected || detected === user.timezone) return undefined;
    apiPut("/auth/timezone", { timezone: detected })
      .then((res) => { if (res.user) setUser(res.user); })
      .catch(() => { /* reminders still use the saved zone */ });
    return undefined;
  }, [user]);

  // Register the service worker for installable/offline use (unsupported browsers skip).
  useEffect(() => {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      registerServiceWorker().catch(() => { /* PWA is optional */ });
    }
  }, []);

  // Handle a Snooze / Done button pressed on a browser notification.
  useEffect(() => {
    const runAction = async (action, key) => {
      if (!action || !key) return;
      try {
        if (action === "snooze") await apiPost("/reminders/snooze", { key, minutes: 10 });
        else if (action === "done") await apiPost("/reminders/done", { key });
      } catch (e) {
        // ignore; the reminder will show again
      }
    };
    try {
      const params = new URLSearchParams(window.location.search);
      const action = params.get("reminder_action");
      const key = params.get("key");
      if (action && key) {
        runAction(action, key);
        params.delete("reminder_action");
        params.delete("key");
        const rest = params.toString();
        window.history.replaceState({}, "", window.location.pathname + (rest ? `?${rest}` : ""));
      }
    } catch (e) {
      // ignore
    }
    let onMessage = null;
    if (typeof navigator !== "undefined" && navigator.serviceWorker) {
      onMessage = (event) => {
        const data = event.data || {};
        if (data.type === "reminder-action") runAction(data.action, data.key);
      };
      navigator.serviceWorker.addEventListener("message", onMessage);
    }
    return () => {
      if (onMessage && navigator.serviceWorker) {
        navigator.serviceWorker.removeEventListener("message", onMessage);
      }
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem("adaptive_study_theme", theme); } catch (e) { /* ignore */ }
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      if (!getToken()) {
        setChecking(false);
        return;
      }
      try {
        const result = await api("/auth/me");
        if (!cancelled) setUser(result.user);
      } catch (e) {
        setToken(null);
      } finally {
        if (!cancelled) setChecking(false);
      }
    };
    restore();
    return () => { cancelled = true; };
  }, []);

  const handleLoggedIn = (token, loggedUser) => {
    setToken(token);
    setUser(loggedUser);
    setPage("dashboard");
  };

  const logout = async () => {
    pomodoro.stopAndSave();
    stopwatch.stopAndSave();
    setShowReminders(false);
    // Remove this browser's push subscription so reminders stop after logout.
    try { await unsubscribeFromPush(); } catch (e) { /* ignore */ }
    setToken(null);
    setUser(null);
    setActiveTask(null);
    setPage("dashboard");
  };

  const toggleTheme = async () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    if (user) {
      try { await apiPut("/auth/theme", { theme: next }); } catch (e) { /* theme is only visual */ }
    }
  };

  const startTask = useCallback((task) => {
    setActiveTask(task);
    setPage("focus");
  }, []);

  const dataChanged = useCallback(() => setRefreshKey((k) => k + 1), []);

  if (checking) {
    return <div style={{ paddingTop: 80 }}><Loader label="Loading AdaptiveStudy..." /></div>;
  }
  if (!user) {
    return <Login onLoggedIn={handleLoggedIn} />;
  }

  return (
    <div>
      <header className="app-header">
        <div className="brand">
          <div className="logo-mark">A</div>
          <div>
            <div className="brand-name">AdaptiveStudy</div>
            <div className="brand-sub">Plan · Track · Improve</div>
          </div>
        </div>

        <nav className="nav nav-pill">
          {PAGES.map((p) => (
            <button key={p.key} className={`nav-btn ${page === p.key ? "active" : ""}`} onClick={() => setPage(p.key)}>
              {p.label}
            </button>
          ))}
        </nav>

        <div className="row header-controls">
          <button className="icon-pill" onClick={() => setShowReminders(true)} title="Reminder settings" aria-label="Reminder settings">
            🔔
          </button>
          <button className="icon-pill" onClick={toggleTheme} title="Switch light or dark mode" aria-label="Switch theme">
            {theme === "dark" ? "☀️" : "🌙"}
          </button>
          <div className="user-chip" title={user.email}>
            <span className="avatar">{initials(user.name, user.email)}</span>
            <span>{user.name || user.email}</span>
          </div>
          <button className="btn-ghost btn-sm" onClick={logout} title="Log out of your account">Logout</button>
        </div>
      </header>

      {page !== "focus" && (pomodoro.started || stopwatch.started) && (
        <div className="timer-chip-stack">
          {pomodoro.started && (
            <div className={`timer-chip ${pomodoro.running ? "running" : ""}`}>
              <button className="timer-chip-main" onClick={() => setPage("focus")}
                title="Open the Focus timer"
                aria-label={`Pomodoro timer, ${formatClock(pomodoro.timeLeft)} left. Open Focus page`}>
                <span className="timer-dot" />
                <span>{formatClock(pomodoro.timeLeft)}</span>
                <span className="timer-chip-label">{pomodoro.phase === "study" ? "Focus" : "Break"}</span>
              </button>
              <button className="timer-chip-toggle" onClick={pomodoroActions.toggle}
                title={pomodoro.running ? "Pause the Pomodoro timer" : "Start the Pomodoro timer"}
                aria-label={pomodoro.running ? "Pause the Pomodoro timer" : "Start the Pomodoro timer"}>
                {pomodoro.running ? "⏸" : "▶"}
              </button>
            </div>
          )}
          {stopwatch.started && (
            <div className={`timer-chip ${stopwatch.running ? "running" : ""}`}>
              <button className="timer-chip-main" onClick={() => setPage("focus")}
                title="Open the stopwatch"
                aria-label={`Stopwatch, ${formatStopwatch(stopwatch.elapsed)}. Open Focus page`}>
                <span className="timer-dot" />
                <span>{formatStopwatch(stopwatch.elapsed)}</span>
                <span className="timer-chip-label">Stopwatch</span>
              </button>
              <button className="timer-chip-toggle" onClick={stopwatchActions.toggle}
                title={stopwatch.running ? "Pause the stopwatch" : "Start the stopwatch"}
                aria-label={stopwatch.running ? "Pause the stopwatch" : "Start the stopwatch"}>
                {stopwatch.running ? "⏸" : "▶"}
              </button>
            </div>
          )}
        </div>
      )}

      {(pomodoro.notice || reminders.notices.length > 0) && (
        <div className="toast-stack">
          {pomodoro.notice && (
            <div className={`timer-toast ${pomodoro.notice.tone === "error" ? "error" : ""}`} role="status">
              <span>{pomodoro.notice.text}</span>
              <button className="btn-ghost btn-sm" onClick={pomodoro.dismissNotice}>Dismiss</button>
            </div>
          )}
          {reminders.notices.map((n) => (
            <div key={n.id} className="timer-toast reminder-toast" role="status">
              <span>
                <strong style={{ display: "block", marginBottom: 2 }}>🔔 {n.title}</strong>
                {n.body}
              </span>
              <span className="row" style={{ gap: 4 }}>
                <button className="btn-ghost btn-sm" onClick={() => reminders.snooze(n.id, n.key, 10)}>Snooze</button>
                <button className="btn-ghost btn-sm" onClick={() => reminders.done(n.id, n.key)}>Done</button>
                <button className="btn-ghost btn-sm" onClick={() => reminders.dismiss(n.id)}>Dismiss</button>
              </span>
            </div>
          ))}
        </div>
      )}

      {page === "dashboard" && (
        <Dashboard
          key={`dash-${refreshKey}`}
          user={user}
          startTask={startTask}
          refreshKey={refreshKey}
          dataChanged={dataChanged}
          goTo={setPage}
        />
      )}
      {page === "planner" && (
        <StudyPlanner
          key={`planner-${refreshKey}`}
          startTask={startTask}
          dataChanged={dataChanged}
          goTo={setPage}
        />
      )}
      {page === "calendar" && (
        <Calendar
          key={`calendar-${refreshKey}`}
          startTask={startTask}
          dataChanged={dataChanged}
          goTo={setPage}
        />
      )}
      {page === "projects" && (
        <Projects key={`projects-${refreshKey}`} />
      )}
      {page === "groups" && (
        <Groups key={`groups-${refreshKey}`} />
      )}
      {page === "todos" && (
        <Todos key={`todos-${refreshKey}`} />
      )}
      {page === "focus" && (
        <Features
          key={`focus-${refreshKey}`}
          activeTask={activeTask}
          clearTask={() => setActiveTask(null)}
          onPickTask={startTask}
          goTo={setPage}
          pomodoro={pomodoroActions}
          stopwatch={stopwatchActions}
        />
      )}
      {page === "analytics" && (
        <Analytics key={`analytics-${refreshKey}`} goTo={setPage} />
      )}

      {showReminders && (
        <RemindersModal
          user={user}
          onClose={() => setShowReminders(false)}
          onSaved={(settings) => setBrowserReminders(Boolean(settings.browser_enabled))}
        />
      )}
    </div>
  );
}
