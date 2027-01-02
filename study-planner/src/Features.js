import { useCallback, useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost } from "./services/api";
import { Card, Loader, ErrorAlert, EmptyState, ProgressBar, SessionModal } from "./components/ui";
import { CUSTOM_PRESET_INDEX, PRESETS, formatClock as formatTime } from "./utils/pomodoro";
import { formatStopwatch } from "./hooks/useStopwatch";
import { todayStr } from "./utils/date";

// Turn a planned session from the dashboard into a task for the timers.
function taskFromSession(s) {
  return { subject: s.subject, exam: s.exam, hours: s.hours, type: s.type, date: todayStr() };
}

function TodayTasksCard({ today, activeTask, onPickTask, goTo }) {
  const sessions = today?.sessions || [];
  return (
    <Card title="TODAY'S TASKS">
      {!today ? (
        <div className="small muted">Loading today's tasks...</div>
      ) : sessions.length === 0 ? (
        <div className="small muted">
          No tasks planned for today.{" "}
          {goTo && (
            <button className="btn-ghost btn-sm" onClick={() => goTo("planner")}>Open Planner</button>
          )}
        </div>
      ) : (
        <>
          <div className="row between small muted" style={{ marginBottom: 6 }}>
            <span>{today.completed_hours}h done of {today.planned_hours}h planned</span>
            <span>{Math.round((today.progress || 0) * 100)}%</span>
          </div>
          <ProgressBar value={today.progress || 0} color="var(--green)" height={6} />
          <div className="today-task-list">
            {sessions.map((s, i) => {
              const selected = Boolean(activeTask && activeTask.subject === s.subject && activeTask.exam === s.exam);
              return (
                <button key={i} className={`today-task ${selected ? "selected" : ""}`}
                  onClick={() => { if (!selected) onPickTask(taskFromSession(s)); }}
                  title={selected ? "Selected for your timer" : "Use this task for your timer"}
                  aria-pressed={selected}>
                  <span className="dot" style={{ background: s.color, width: 8, height: 8, flex: "none" }} />
                  <span className="today-task-name">{s.subject}</span>
                  <span className="tag tag-study">{s.type}</span>
                  <span className="small muted">{s.hours}h</span>
                  <span className="today-task-action">{selected ? "✓ Selected" : "▶ Start"}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </Card>
  );
}

function StopwatchTimer({ activeTask, clearTask, onComplete, onQuickSave, stopwatch, todayHours }) {
  const { running, elapsed, laps, toggle, lap, reset } = stopwatch;
  const actualHours = Math.round((elapsed / 3600) * 100) / 100;
  const plannedHours = activeTask ? Number(activeTask.hours) : (actualHours > 0 ? actualHours : 1);
  const sessionDefaults = {
    subject: activeTask?.subject || "",
    exam: activeTask?.exam || "",
    planned_hours: plannedHours,
    completed_hours: actualHours > 0 ? actualHours : plannedHours,
    session_type: activeTask?.type || "study",
    duration_minutes: Math.max(1, Math.round(elapsed / 60)),
  };
  // The ring fills once per minute, like the second hand of a watch.
  const dialRadius = 88;
  const dialLength = 2 * Math.PI * dialRadius;
  const sweep = (elapsed % 60) / 60;
  const ticks = Array.from({ length: 60 }, (_, i) => i);

  return (
    <Card title="STOPWATCH">
      {activeTask ? (
        <div style={{ background: "var(--accent-soft)", border: "1px solid var(--accent)", borderRadius: 10, padding: "10px 14px", marginBottom: 14 }}>
          <div className="small muted">STUDYING FOR TODAY'S TASK</div>
          <div className="row between" style={{ marginTop: 4 }}>
            <strong>{activeTask.subject}</strong>
            <span className="small">{activeTask.hours}h planned</span>
          </div>
          <div className="small muted">for: {activeTask.exam} · {activeTask.type}</div>
        </div>
      ) : (
        <div className="small muted" style={{ marginBottom: 14 }}>
          No task selected. Start the stopwatch now and add the subject when you save the session.
        </div>
      )}

      <div className="sw-wrap">
        <div className={`sw-dial ${running ? "running" : ""}`}>
          <span className="sw-crown" aria-hidden="true" />
          <svg className="sw-ring" viewBox="0 0 240 240" aria-hidden="true">
            <defs>
              <linearGradient id="sw-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="var(--accent)" />
                <stop offset="100%" stopColor="#f472b6" />
              </linearGradient>
            </defs>
            <circle cx="120" cy="120" r="104" className="sw-ring-bg" />
            {ticks.map((i) => (
              <line key={i} x1="120" y1={i % 5 === 0 ? 14 : 18} x2="120" y2={i % 5 === 0 ? 25 : 22}
                className={`sw-tick ${i % 5 === 0 ? "major" : ""}`}
                transform={`rotate(${i * 6} 120 120)`} />
            ))}
            <circle cx="120" cy="120" r={dialRadius} className="sw-ring-track" />
            <circle cx="120" cy="120" r={dialRadius} className={`sw-ring-fill ${running ? "pulse" : ""}`}
              strokeDasharray={dialLength} strokeDashoffset={dialLength * (1 - sweep)}
              transform="rotate(-90 120 120)" />
          </svg>
          <div className="sw-center">
            <div className="mono-title sw-time">{formatStopwatch(elapsed)}</div>
            <div className="sw-status">{running ? "Counting up" : elapsed > 0 ? "Paused" : "Ready"}</div>
            {todayHours !== null && (
              <div className="sw-today">Today: {todayHours}h focused</div>
            )}
          </div>
        </div>

        <div className="sw-controls">
          <button className="sw-side-btn" onClick={lap} disabled={elapsed < 1}
            title="Mark a lap without stopping the stopwatch" aria-label="Mark a lap">
            ⚑<span>LAP</span>
          </button>
          <button className={`sw-main-btn ${running ? "running" : ""}`} onClick={toggle}
            title={running ? "Pause the stopwatch" : elapsed > 0 ? "Resume the stopwatch" : "Start the stopwatch"}
            aria-label={running ? "Pause the stopwatch" : elapsed > 0 ? "Resume the stopwatch" : "Start the stopwatch"}>
            {running ? "⏸" : "▶"}
          </button>
          <button className="sw-side-btn" onClick={reset} title="Reset the stopwatch" aria-label="Reset the stopwatch">
            ↺<span>RESET</span>
          </button>
        </div>

        {laps.length > 0 && (
          <div className="sw-laps">
            {laps.map((total, i) => i).reverse().map((i) => {
              const prev = i > 0 ? laps[i - 1] : 0;
              return (
                <span key={i} className="sw-lap">
                  L{i + 1} · {formatStopwatch(laps[i] - prev)}
                </span>
              );
            })}
          </div>
        )}

        <div className="sw-save-row">
          <button className="btn" style={{ flex: 2, padding: "11px 0" }}
            disabled={elapsed < 1}
            onClick={() => onQuickSave(sessionDefaults)}>
            ✓ Save session
          </button>
          <button className="btn-ghost" style={{ flex: 1.4, padding: "11px 0" }}
            disabled={elapsed < 1}
            onClick={() => onComplete(sessionDefaults)}>
            📝 Add notes
          </button>
        </div>
        <div className="small muted" style={{ textAlign: "center" }}>
          {formatStopwatch(elapsed)} recorded ({actualHours}h). Focus time saves by itself every minute while the stopwatch runs.
        </div>
        {activeTask && (
          <button className="btn-ghost" style={{ width: "100%", maxWidth: 420 }} onClick={clearTask}>
            Clear selected task
          </button>
        )}
      </div>
    </Card>
  );
}

function PomodoroTimer({ activeTask, clearTask, onComplete, pomodoro, todayHours }) {
  const {
    preset, durations, timeLeft, running, focusSeconds, progress,
    toggle, reset, switchPreset, setCustom,
  } = pomodoro;
  const presetIndex = pomodoro.state.presetIndex;
  const phase = pomodoro.state.phase;
  const completedBlocks = pomodoro.completedBlocks;
  const customStudy = pomodoro.state.customStudy;
  const customShortBreak = pomodoro.state.customShortBreak;

  const [studyDraft, setStudyDraft] = useState(String(customStudy));
  const [breakDraft, setBreakDraft] = useState(String(customShortBreak));
  useEffect(() => { setStudyDraft(String(customStudy)); }, [customStudy]);
  useEffect(() => { setBreakDraft(String(customShortBreak)); }, [customShortBreak]);
  const commitCustom = () => setCustom(studyDraft, breakDraft);

  const actualHours = Math.round((focusSeconds / 3600) * 100) / 100;
  const plannedHours = activeTask ? Number(activeTask.hours) : Math.round((preset.study / 60) * 100) / 100;
  const completionRatio = plannedHours > 0 ? Math.min(1, actualHours / plannedHours) : 0;

  const colors = { study: "var(--accent)", shortBreak: "var(--green)", longBreak: "var(--blue)" };
  const labels = { study: "Study Session", shortBreak: "Short Break ☕", longBreak: "Long Break 🎉" };
  const color = colors[phase];
  const radius = 70;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="grid grid-2">
      <Card title="POMODORO TIMER">
        {activeTask ? (
          <div style={{ background: "var(--accent-soft)", border: "1px solid var(--accent)", borderRadius: 10, padding: "10px 14px", marginBottom: 14 }}>
            <div className="small muted">STUDYING FOR TODAY'S TASK</div>
            <div className="row between" style={{ marginTop: 4 }}>
              <strong>{activeTask.subject}</strong>
              <span className="small">{activeTask.hours}h planned</span>
            </div>
            <div className="small muted">for: {activeTask.exam} · {activeTask.type}</div>
          </div>
        ) : (
          <div className="small muted" style={{ marginBottom: 14 }}>
            No task selected. Pick a task in Today's tasks above, or start now and add the subject when you save.
          </div>
        )}

        <div className="row" style={{ gap: 8, marginBottom: presetIndex === CUSTOM_PRESET_INDEX ? 12 : 18 }}>
          {PRESETS.map((p, i) => (
            <button key={p.label} className="btn-ghost btn-sm"
              onClick={() => switchPreset(i)}
              style={presetIndex === i ? { borderColor: "var(--accent)", color: "var(--accent)", flex: 1 } : { flex: 1 }}>
              {p.label}
            </button>
          ))}
        </div>

        {presetIndex === CUSTOM_PRESET_INDEX && (
          <div className="row" style={{ gap: 10, marginBottom: 18, alignItems: "flex-end" }}>
            <label className="small muted" style={{ flex: 1 }}>
              Focus minutes (1-180)
              <input type="number" min="1" max="180" value={studyDraft}
                onChange={(e) => setStudyDraft(e.target.value)} onBlur={commitCustom}
                onKeyDown={(e) => { if (e.key === "Enter") commitCustom(); }}
                style={{ width: "100%", marginTop: 4 }} aria-label="Custom focus minutes" />
            </label>
            <label className="small muted" style={{ flex: 1 }}>
              Break minutes (1-60)
              <input type="number" min="1" max="60" value={breakDraft}
                onChange={(e) => setBreakDraft(e.target.value)} onBlur={commitCustom}
                onKeyDown={(e) => { if (e.key === "Enter") commitCustom(); }}
                style={{ width: "100%", marginTop: 4 }} aria-label="Custom break minutes" />
            </label>
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "center", marginBottom: 16 }}>
          <div style={{ position: "relative", width: 180, height: 180 }}>
            <svg width="180" height="180" style={{ transform: "rotate(-90deg)" }}>
              <circle cx="90" cy="90" r={radius} fill="none" stroke="var(--border)" strokeWidth="6" />
              <circle cx="90" cy="90" r={radius} fill="none" stroke={color} strokeWidth="6"
                strokeDasharray={circumference} strokeDashoffset={circumference * (1 - progress)} strokeLinecap="round" />
            </svg>
            <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
              <div className="mono-title" style={{ fontSize: 32, fontWeight: 700, color }}>{formatTime(timeLeft)}</div>
              <div className="small muted" style={{ marginTop: 4 }}>{labels[phase]}</div>
            </div>
          </div>
        </div>

        <div className="row" style={{ gap: 10 }}>
          <button className="btn" style={{ flex: 2, padding: "11px 0" }} onClick={toggle}>
            {running ? "⏸ Pause" : timeLeft < durations[phase] ? "▶ Resume" : "▶ Start"}
          </button>
          <button className="btn-ghost" style={{ flex: 1, padding: "11px 0" }} onClick={reset}>↺ Reset</button>
        </div>

        <div className="small muted" style={{ marginTop: 12, textAlign: "center" }}>
          {completedBlocks} study block(s) done · {formatTime(focusSeconds)} focused this session
          {todayHours !== null && <> · Today: {todayHours}h</>}
        </div>
        <div className="small muted" style={{ marginTop: 4, textAlign: "center" }}>
          Starting one timer pauses the other.
        </div>
      </Card>

      <Card title="ACTUAL STUDY TIME & NOTES">
        <div className="small muted">RECORDED FOCUS TIME</div>
        <div className="mono-title" style={{ fontSize: 30, fontWeight: 700, color: "var(--accent)", margin: "6px 0" }}>
          {actualHours}h
        </div>
        <div className="row between small muted" style={{ marginBottom: 6 }}>
          <span>Planned: {plannedHours}h</span>
          <span>{Math.round(completionRatio * 100)}%</span>
        </div>
        <ProgressBar value={completionRatio} color="var(--green)" height={8} />

        <p className="small muted" style={{ marginTop: 16 }}>
          When you finish, log what you learned: topics covered, concepts you understood, and concepts you struggled with.
          These notes improve your weak-topic detection and recommendations.
        </p>

        <button className="btn" style={{ width: "100%", padding: "11px 0" }}
          onClick={() => onComplete({
            subject: activeTask?.subject || "",
            exam: activeTask?.exam || "",
            planned_hours: plannedHours,
            completed_hours: actualHours > 0 ? actualHours : plannedHours,
            session_type: activeTask?.type || "study",
            duration_minutes: Math.round(focusSeconds / 60),
          })}>
          ✓ Complete & log session
        </button>
        <div className="small muted" style={{ marginTop: 8, textAlign: "center" }}>
          Focus time also saves by itself when a study block ends or the timer resets.
        </div>
        {activeTask && (
          <button className="btn-ghost" style={{ width: "100%", marginTop: 8 }} onClick={clearTask}>
            Clear selected task
          </button>
        )}
      </Card>
    </div>
  );
}

function Rewards() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await apiGet("/dashboard");
      setData(result.dashboard);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) return <Loader label="Loading rewards..." />;
  if (error) return <ErrorAlert message={error} onRetry={load} />;
  if (!data) return null;
  const d = data;

  return (
    <div className="grid grid-2">
      <Card title="YOUR PROGRESS">
        <div className="row" style={{ gap: 12, marginBottom: 16 }}>
          <div className="card" style={{ flex: 1, textAlign: "center" }}>
            <div className="mono-title" style={{ fontSize: 26, fontWeight: 700, color: "var(--amber)" }}>🔥 {d.streak.current}</div>
            <div className="small muted">Day streak (best: {d.streak.best})</div>
          </div>
          <div className="card" style={{ flex: 1, textAlign: "center" }}>
            <div className="mono-title" style={{ fontSize: 26, fontWeight: 700, color: "var(--accent)" }}>{d.total_points}</div>
            <div className="small muted">Total points</div>
          </div>
        </div>
        <div style={{ background: "var(--accent-soft)", border: "1px solid var(--accent)", borderRadius: 10, padding: 14, textAlign: "center" }}>
          <div className="small muted">CURRENT LEVEL</div>
          <div className="mono-title" style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>{d.level}</div>
        </div>
        <div className="small muted" style={{ marginTop: 12 }}>
          {d.total_sessions} session(s) · {d.total_completed_hours}h studied · {d.total_study_days} study day(s)
        </div>
      </Card>

      <Card title="BADGES">
        <div className="grid" style={{ gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
          {d.badges.map((b) => (
            <div key={b.id} style={{
              border: "1px solid var(--border)", borderRadius: 10, padding: "12px 8px", textAlign: "center",
              opacity: b.earned ? 1 : 0.4, background: b.earned ? "var(--accent-soft)" : "var(--surface)",
            }} title={b.description}>
              <div style={{ fontSize: 22 }}>{b.icon}</div>
              <div className="small" style={{ marginTop: 4 }}>{b.name}</div>
            </div>
          ))}
        </div>

        <div className="card-title" style={{ marginTop: 18 }}>HOW TO EARN POINTS</div>
        {[
          ["Complete a study session", "+10"],
          ["Finish a revision session", "+20"],
          ["Rate your understanding 5/5", "+15"],
          ["Reach a 7-day streak", "+50"],
        ].map(([label, pts]) => (
          <div key={label} className="row between" style={{ padding: "6px 0", fontSize: 12 }}>
            <span className="muted">{label}</span>
            <strong style={{ color: "var(--accent)" }}>{pts}</strong>
          </div>
        ))}
      </Card>
    </div>
  );
}

export default function Features({ activeTask, clearTask, pomodoro, stopwatch, onPickTask, goTo }) {
  const [tab, setTab] = useState("pomodoro");
  const [modalDefaults, setModalDefaults] = useState(null);
  const [modalSource, setModalSource] = useState("pomodoro");
  const [message, setMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const [today, setToday] = useState(null);
  const [nextChoice, setNextChoice] = useState(null);
  const todayHours = today ? today.completed_hours : null;

  const loadToday = useCallback(async () => {
    try {
      const result = await apiGet("/dashboard");
      const data = result.dashboard?.today || null;
      if (data) setToday(data);
      return data;
    } catch (e) {
      // today's total is optional; keep the last value
      return null;
    }
  }, []);

  // After a session saves, offer the other tasks planned for today.
  const offerNextTask = (saved, todayData) => {
    const sessions = todayData?.sessions || [];
    const remaining = sessions.filter((s) => !(s.subject === saved?.subject && s.exam === saved?.exam));
    setNextChoice({ tasks: remaining });
  };

  const pickTask = (task) => {
    setNextChoice(null);
    onPickTask(task);
  };

  // Refresh the day total when the page opens and when a timer tab starts.
  useEffect(() => { loadToday(); }, [loadToday, tab]);

  const flashMessage = (text) => {
    setMessage(text);
    setTimeout(() => setMessage(""), 3500);
  };

  // Stopwatch time is auto-saved to one session today. The full session replaces it.
  const clearAutosave = () => { apiDelete("/sessions/autosave").catch(() => {}); };

  const quickSaveStopwatch = async (payload) => {
    setSaveError("");
    try {
      const body = { ...payload, subject: payload.subject || "General study" };
      const result = await apiPost("/sessions", body);
      clearAutosave();
      clearTask();
      stopwatch.reset();
      flashMessage(`Session saved: +${result.points.points_earned} points. Progress updated.`);
      const todayData = await loadToday();
      offerNextTask({ subject: body.subject, exam: body.exam }, todayData);
    } catch (e) {
      setSaveError(`Could not save the session: ${e.message}`);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Focus</div>
          <h1 className="page-title">Focus & Rewards</h1>
          <p className="page-sub">Run a Pomodoro timer or a stopwatch, save notes, and collect points.</p>
        </div>
        <div className="nav-pill nav">
          <button className={`nav-btn ${tab === "pomodoro" ? "active" : ""}`} onClick={() => setTab("pomodoro")}>⏱ Pomodoro</button>
          <button className={`nav-btn ${tab === "stopwatch" ? "active" : ""}`} onClick={() => setTab("stopwatch")}>⏲ Stopwatch</button>
          <button className={`nav-btn ${tab === "rewards" ? "active" : ""}`} onClick={() => setTab("rewards")}>🏆 Rewards</button>
        </div>
      </div>

      {message && <div className="alert alert-success">{message}</div>}
      {saveError && <ErrorAlert message={saveError} />}

      {tab !== "rewards" && nextChoice && (
        <div className="next-task-banner" role="status">
          <strong>
            ✓ Session saved.{" "}
            {nextChoice.tasks.length > 0
              ? "Do you want to start the next task?"
              : "All today's tasks are done. Great work! 🎉"}
          </strong>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {nextChoice.tasks.map((s, i) => (
              <button key={i} className="btn btn-sm" onClick={() => pickTask(taskFromSession(s))}>
                ▶ {s.subject} · {s.hours}h
              </button>
            ))}
            <button className="btn-ghost btn-sm" onClick={() => setNextChoice(null)}>Dismiss</button>
          </div>
        </div>
      )}

      {tab !== "rewards" && (
        <div style={{ marginBottom: 16 }}>
          <TodayTasksCard today={today} activeTask={activeTask} onPickTask={pickTask} goTo={goTo} />
        </div>
      )}

      {tab === "pomodoro" && (
        <>
          <PomodoroTimer activeTask={activeTask} clearTask={clearTask} todayHours={todayHours}
            onComplete={(d) => { setModalSource("pomodoro"); setModalDefaults(d); }} pomodoro={pomodoro} />
          {!activeTask && (
            <div style={{ marginTop: 14 }}>
              <EmptyState icon="⏱️" text="Tip: pick a task in Today's tasks above to link your session to a planned subject." />
            </div>
          )}
        </>
      )}
      {tab === "stopwatch" && (
        <>
          <StopwatchTimer activeTask={activeTask} clearTask={clearTask} stopwatch={stopwatch} todayHours={todayHours}
            onQuickSave={quickSaveStopwatch}
            onComplete={(d) => { setModalSource("stopwatch"); setModalDefaults(d); setSaveError(""); }} />
          {!activeTask && (
            <div style={{ marginTop: 14 }}>
              <EmptyState icon="⏲️" text="Tip: pick a task in Today's tasks above to link your session to a planned subject." />
            </div>
          )}
        </>
      )}
      {tab === "rewards" && <Rewards />}

      {modalDefaults && (
        <SessionModal defaults={modalDefaults} onClose={() => setModalDefaults(null)}
          onSaved={(result) => {
            setModalDefaults(null);
            clearTask();
            if (modalSource === "stopwatch") {
              stopwatch.reset();
              clearAutosave();
            } else {
              pomodoro.markLogged();
            }
            flashMessage(`Session saved: +${result.points.points_earned} points. Progress updated.`);
            const saved = result.session || modalDefaults || {};
            loadToday().then((todayData) => offerNextTask({ subject: saved.subject, exam: saved.exam }, todayData));
          }} />
      )}
    </div>
  );
}
