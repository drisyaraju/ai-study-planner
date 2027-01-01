import { useCallback, useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "./services/api";
import { WEEKDAYS, formatDate, formatLongDate, todayStr } from "./utils/date";
import { Card, Loader, ErrorAlert, EmptyState, SessionModal } from "./components/ui";

const COLORS = ["#c084fc", "#f472b6", "#fb923c", "#34d399", "#38bdf8", "#facc15", "#f87171"];
const MOODS = [
  { key: "tired", label: "Tired", emoji: "😴", desc: "Today at 60%" },
  { key: "normal", label: "Normal", emoji: "😊", desc: "Today at 100%" },
  { key: "focused", label: "Focused", emoji: "🧠", desc: "Today at 130%" },
];

function emptySubject(index) {
  return {
    name: "", difficulty: 3, hours_per_day: 1, importance: 1,
    color: COLORS[index % COLORS.length], prerequisites: [],
  };
}

function SubjectRow({ exam, index, onChange, onRemove }) {
  const sub = exam.subjects[index];
  const others = exam.subjects.filter((_, i) => i !== index && _.name.trim()).map((s) => s.name);
  const togglePrereq = (name) => {
    const has = (sub.prerequisites || []).includes(name);
    const next = has
      ? sub.prerequisites.filter((p) => p !== name)
      : [...(sub.prerequisites || []), name];
    onChange({ prerequisites: next });
  };
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 12, marginBottom: 10 }}>
      <div className="row" style={{ gap: 10 }}>
        <span className="dot" style={{ background: sub.color, width: 10, height: 10 }} />
        <input placeholder="Subject name" value={sub.name} onChange={(e) => onChange({ name: e.target.value })} style={{ width: 160 }} />
        <span className="field-label" style={{ margin: 0 }}>DIFFICULTY</span>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} className="btn btn-sm" onClick={() => onChange({ difficulty: n })}
            style={{
              width: 26, padding: "3px 0",
              background: n <= sub.difficulty ? "linear-gradient(135deg, var(--accent), var(--accent-2))" : "var(--border)",
              color: n <= sub.difficulty ? "#fff" : "var(--muted)",
            }}>{n}</button>
        ))}
        <span className="field-label" style={{ margin: 0 }}>HRS/DAY</span>
        <input type="number" min={0.25} max={8} step={0.25} value={sub.hours_per_day}
          onChange={(e) => onChange({ hours_per_day: e.target.value })} style={{ width: 64 }} />
        <span className="field-label" style={{ margin: 0 }}>IMPORTANCE</span>
        <input type="number" min={0.5} max={3} step={0.5} value={sub.importance}
          onChange={(e) => onChange({ importance: e.target.value })} style={{ width: 60 }} title="Topic importance (0.5 to 3)" />
        <button className="btn-danger" onClick={onRemove} title="Remove subject">✕</button>
      </div>
      {others.length > 0 && (
        <div className="row small muted" style={{ marginTop: 8, gap: 6 }}>
          <span>Needs first:</span>
          {others.map((name) => (
            <button key={name} className="btn-ghost btn-sm"
              onClick={() => togglePrereq(name)}
              style={(sub.prerequisites || []).includes(name) ? { borderColor: "var(--accent)", color: "var(--accent)" } : {}}>
              {(sub.prerequisites || []).includes(name) ? "✓ " : ""}{name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ExamEditor({ exam, onSave, onDelete, saving }) {
  const [draft, setDraft] = useState(exam);
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const setSubject = (index, patch) => setDraft((d) => ({
    ...d,
    subjects: d.subjects.map((s, i) => (i === index ? { ...s, ...patch } : s)),
  }));

  return (
    <Card style={{ marginBottom: 14 }}>
      <div className="row between" style={{ marginBottom: 12 }}>
        <div className="row">
          <input value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Exam name" style={{ width: 200 }} />
          <span className="field-label" style={{ margin: 0 }}>FROM</span>
          <input type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} title="First exam day" />
          <span className="field-label" style={{ margin: 0 }}>TO</span>
          <input type="date" value={draft.end_date || ""} min={draft.date || undefined} onChange={(e) => set({ end_date: e.target.value })} title="Last exam day (leave empty for a one-day exam)" />
          <span className="field-label" style={{ margin: 0 }}>REVISION BUFFER (days)</span>
          <input type="number" min={0} max={14} value={draft.revision_buffer}
            onChange={(e) => set({ revision_buffer: Number(e.target.value) })} style={{ width: 60 }} />
        </div>
        <div className="row">
          <button className="btn btn-sm" onClick={() => onSave(draft)} disabled={saving}>
            {saving ? "Saving..." : draft.id ? "Save changes" : "Add exam"}
          </button>
          {draft.id && <button className="btn-danger" onClick={() => onDelete(draft.id)} title="Delete exam">🗑</button>}
        </div>
      </div>
      <div className="card-title" style={{ marginBottom: 8 }}>SUBJECTS</div>
      {draft.subjects.map((_, index) => (
        <SubjectRow key={index} exam={draft} index={index}
          onChange={(patch) => setSubject(index, patch)}
          onRemove={() => set(({ subjects: draft.subjects.filter((__, i) => i !== index) }))} />
      ))}
      <button className="btn-ghost btn-sm" onClick={() => set({ subjects: [...draft.subjects, emptySubject(draft.subjects.length)] })}>
        + Add subject
      </button>
    </Card>
  );
}

function PlanViewer({ plan, onStart, onLog, onMissed, backlog }) {
  const days = Object.keys(plan);
  const [selectedDay, setSelectedDay] = useState(() => (days.includes(todayStr()) ? todayStr() : days[0] || null));
  const sessions = selectedDay ? plan[selectedDay] || [] : [];

  useEffect(() => {
    if (selectedDay && !plan[selectedDay]) {
      setSelectedDay(days.includes(todayStr()) ? todayStr() : days[0] || null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);

  if (days.length === 0) {
    return <EmptyState icon="📅" title="No plan yet" text="Add exams and click Generate Plan." />;
  }

  const dayTotal = sessions.reduce((sum, s) => sum + s.hours, 0);

  return (
    <div className="split">
      <div className="sidebar">
        <div className="card-title">SCHEDULE</div>
        {days.map((day) => {
          const hours = (plan[day] || []).reduce((sum, s) => sum + s.hours, 0);
          const isToday = day === todayStr();
          return (
            <button key={day} className={`day-btn ${selectedDay === day ? "active" : ""} ${isToday ? "today" : ""}`}
              onClick={() => setSelectedDay(day)}>
              <div style={{ fontWeight: 500 }}>{formatDate(day)}</div>
              <div className="small" style={{ opacity: 0.75 }}>{hours.toFixed(2)}h · {(plan[day] || []).length} sessions</div>
              {isToday && <div style={{ fontSize: 9, color: "var(--green)", marginTop: 2 }}>TODAY</div>}
            </button>
          );
        })}
        {backlog.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div className="card-title">UNFINISHED SESSIONS</div>
            {backlog.map((item, i) => (
              <div key={i} className="small" style={{ marginBottom: 8, color: "var(--amber)" }}>
                {item.subject} · {item.date} · {item.hours}h
                <button className="btn-ghost btn-sm" style={{ marginTop: 4 }} onClick={() => onMissed(item.date, item.subject, item.hours)}>
                  Reschedule
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="content">
        {selectedDay && (
          <>
            <div className="row between" style={{ marginBottom: 18 }}>
              <div>
                <h2 className="mono-title" style={{ fontSize: 21 }}>{formatLongDate(selectedDay)}</h2>
                <div className="small muted">{dayTotal.toFixed(2)} total hours · {sessions.length} sessions planned</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="mono-title" style={{ fontSize: 30, fontWeight: 700, color: "var(--accent)" }}>{dayTotal.toFixed(2)}</div>
                <div className="small muted">HOURS</div>
              </div>
            </div>

            {sessions.length === 0 && <div className="muted small">No sessions for this day.</div>}

            {sessions.map((task, i) => (
              <div key={i} style={{ display: "flex", gap: 14, marginBottom: 12 }} className="fade-in">
                <div style={{ width: 3, background: task.color, borderRadius: 2, flexShrink: 0 }} />
                <div style={{ flex: 1, background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10, padding: "12px 16px" }}>
                  <div className="row between">
                    <div>
                      <div className="row" style={{ gap: 8 }}>
                        <strong style={{ fontSize: 14 }}>{task.subject}</strong>
                        <span className={`tag ${task.type === "revision" ? "tag-revision" : "tag-study"}`}>{task.type}</span>
                        {task.crash_mode && <span className="tag tag-crash">crash mode</span>}
                        {task.review_interval && <span className="tag tag-revision">spaced review {task.review_interval}d</span>}
                        {task.rescheduled && <span className="tag tag-live">rescheduled</span>}
                        {task.mood && task.mood !== "normal" && <span className="tag tag-revision">{task.mood} day</span>}
                      </div>
                      <div className="small muted" style={{ marginTop: 4 }}>for: {task.exam} · priority {task.priority}</div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 18, fontWeight: 700, color: task.color }}>{task.hours}h</div>
                    </div>
                  </div>
                  <div className="row" style={{ marginTop: 10, gap: 6 }}>
                    <button className="btn btn-sm" onClick={() => onStart({ subject: task.subject, exam: task.exam, hours: task.hours, type: task.type, date: selectedDay })}>
                      ▶ Start session
                    </button>
                    <button className="btn-ghost btn-sm" onClick={() => onLog({ subject: task.subject, exam: task.exam, planned_hours: task.hours, completed_hours: task.hours, session_type: task.type })}>
                      Log session
                    </button>
                    <button className="btn-ghost btn-sm" onClick={() => onMissed(selectedDay, task.subject, task.hours)}>
                      Mark missed
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

export default function StudyPlanner({ startTask, dataChanged, goTo }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [exams, setExams] = useState([]);
  const [availability, setAvailability] = useState({});
  const [timetable, setTimetable] = useState([]);
  const [plan, setPlan] = useState({});
  const [planId, setPlanId] = useState(null);
  const [view, setView] = useState("setup");
  const [mood, setMood] = useState("normal");
  const [generating, setGenerating] = useState(false);
  const [savingExam, setSavingExam] = useState(false);
  const [slot, setSlot] = useState({ weekday: 0, start_time: "09:00", end_time: "15:00", label: "College" });
  const [modalTask, setModalTask] = useState(null);
  const [missedTask, setMissedTask] = useState(null);

  const flash = (text) => {
    setMessage(text);
    setTimeout(() => setMessage(""), 3500);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [examRes, availRes, ttRes, planRes] = await Promise.all([
        apiGet("/exams"), apiGet("/availability"), apiGet("/timetable"), apiGet("/plan/current"),
      ]);
      setExams(examRes.exams);
      setAvailability(availRes.availability);
      setTimetable(ttRes.timetable);
      setPlan(planRes.plan || {});
      setPlanId(planRes.plan_id);
      if (planRes.plan_id) setView("plan");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const saveExam = async (draft) => {
    if (!draft.name.trim() || !draft.date) {
      flash("Exam needs a name and a date.");
      return;
    }
    if (draft.end_date && draft.end_date < draft.date) {
      flash("The last exam date must be on or after the first exam date.");
      return;
    }
    setSavingExam(true);
    try {
      const payload = {
        name: draft.name,
        date: draft.date,
        end_date: draft.end_date || draft.date,
        revision_buffer: Number(draft.revision_buffer) || 0,
        subjects: draft.subjects
          .filter((s) => s.name.trim())
          .map((s) => ({
            name: s.name.trim(),
            difficulty: Number(s.difficulty),
            hours_per_day: Number(s.hours_per_day),
            color: s.color,
            importance: Number(s.importance) || 1,
            prerequisites: (s.prerequisites || []).filter((p) => p !== s.name.trim()),
          })),
      };
      if (draft.id) await apiPut(`/exams/${draft.id}`, payload);
      else await apiPost("/exams", payload);
      flash("Exam saved.");
      load();
      dataChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setSavingExam(false);
    }
  };

  const deleteExam = async (id) => {
    if (!window.confirm("Delete this exam and its subjects?")) return;
    try {
      await apiDelete(`/exams/${id}`);
      load();
      dataChanged();
    } catch (e) {
      setError(e.message);
    }
  };

  const saveAvailability = async () => {
    try {
      const res = await apiPut("/availability", { availability });
      setAvailability(res.availability);
      flash("Daily study hours saved.");
    } catch (e) {
      setError(e.message);
    }
  };

  const addSlot = async () => {
    try {
      await apiPost("/timetable", { ...slot, weekday: Number(slot.weekday) });
      setSlot({ ...slot, label: slot.label });
      const res = await apiGet("/timetable");
      setTimetable(res.timetable);
    } catch (e) {
      setError(e.message);
    }
  };

  const removeSlot = async (id) => {
    try {
      await apiDelete(`/timetable/${id}`);
      setTimetable((prev) => prev.filter((s) => s.id !== id));
    } catch (e) {
      setError(e.message);
    }
  };

  const generate = async () => {
    setGenerating(true);
    setError("");
    try {
      const res = await apiPost("/plan/generate", { mood });
      setPlan(res.plan);
      setPlanId(res.plan_id);
      setView("plan");
      flash(`Plan saved: ${res.total_days_planned} days, ${res.total_hours} total hours.`);
      dataChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setGenerating(false);
    }
  };

  const rescheduleMissed = async (date, subject, missedHours) => {
    if (!planId) {
      setError("Generate a plan first.");
      return;
    }
    try {
      const res = await apiPost("/plan/reschedule", { date, subject, missed_hours: missedHours });
      setPlan(res.plan);
      setMissedTask(null);
      flash(res.unplaced_hours > 0
        ? `Rescheduled ${res.rescheduled_hours}h. ${res.unplaced_hours}h did not fit in the remaining free time.`
        : `Rescheduled ${res.rescheduled_hours}h across the next days.`);
      dataChanged();
    } catch (e) {
      setError(e.message);
    }
  };

  if (loading) return <Loader label="Loading planner..." />;

  const backlog = [];
  const today = todayStr();
  Object.entries(plan).forEach(([day, sessions]) => {
    if (day < today) {
      sessions.forEach((s) => {
        if (!s.missed && !s.completed) backlog.push({ date: day, subject: s.subject, hours: s.hours });
      });
    }
  });

  return (
    <div>
      {message && <div className="alert alert-success" style={{ margin: "12px 24px 0" }}>{message}</div>}
      {error && <div style={{ padding: "12px 24px 0" }}><ErrorAlert message={error} onRetry={load} /></div>}

      <div className="page page-wide">
        <div className="page-head">
          <div>
            <div className="eyebrow">Planner</div>
            <h1 className="page-title">Learning Schedule Plan</h1>
            <p className="page-sub">Add your exams, free hours and classes. Then generate a plan that fits your time.</p>
          </div>
          <div className="row">
            <div className="nav-pill nav">
              <button className={`nav-btn ${view === "setup" ? "active" : ""}`} onClick={() => setView("setup")}>Setup</button>
              <button className={`nav-btn ${view === "plan" ? "active" : ""}`} onClick={() => setView("plan")}>Current plan</button>
            </div>
            <button className="btn" onClick={generate} disabled={generating || exams.length === 0}>
              {generating ? "Generating..." : "Generate plan"}
            </button>
          </div>
        </div>
        <div className="row" style={{ marginBottom: 16 }}>
          <span className="small muted">Today's mood:</span>
          {MOODS.map((m) => (
            <button key={m.key} className={`nav-btn ${mood === m.key ? "active" : ""}`} onClick={() => setMood(m.key)} title={m.desc}
              style={{ border: "1px solid var(--border)", borderRadius: 999, background: mood === m.key ? "var(--ink)" : "transparent", color: mood === m.key ? "var(--ink-text)" : "var(--muted)" }}>
              {m.emoji} {m.label}
            </button>
          ))}
        </div>

        {view === "setup" && (
          <>
            <div className="grid grid-2" style={{ marginBottom: 16 }}>
              <Card title="DAILY STUDY AVAILABILITY (HOURS)">
                <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: 10 }}>
                  {WEEKDAYS.map((name, index) => (
                    <div key={name}>
                      <div className="field-label">{name.toUpperCase()}</div>
                      <input type="number" min={0} max={16} step={0.5} style={{ width: "100%" }}
                        value={availability[String(index)] ?? 3}
                        onChange={(e) => setAvailability({ ...availability, [String(index)]: Number(e.target.value) })} />
                    </div>
                  ))}
                </div>
                <div className="row between" style={{ marginTop: 14 }}>
                  <span className="small muted">We keep 10% of free time for rest.</span>
                  <button className="btn btn-sm" onClick={saveAvailability}>Save hours</button>
                </div>
              </Card>

              <Card title="CLASS TIMETABLE (COLLEGE HOURS)">
                {timetable.length === 0 && <div className="small muted" style={{ marginBottom: 10 }}>No classes added. Add them so the planner avoids those hours.</div>}
                {timetable.map((s) => (
                  <div key={s.id} className="row between" style={{ padding: "6px 0", borderBottom: "1px solid var(--border)", fontSize: 12 }}>
                    <span>{WEEKDAYS[s.weekday]} · {s.start_time}–{s.end_time} · <span className="muted">{s.label}</span></span>
                    <button className="btn-danger" onClick={() => removeSlot(s.id)}>✕</button>
                  </div>
                ))}
                <div className="row" style={{ marginTop: 12, gap: 8 }}>
                  <select value={slot.weekday} onChange={(e) => setSlot({ ...slot, weekday: e.target.value })}>
                    {WEEKDAYS.map((name, index) => <option key={name} value={index}>{name}</option>)}
                  </select>
                  <input type="time" value={slot.start_time} onChange={(e) => setSlot({ ...slot, start_time: e.target.value })} />
                  <input type="time" value={slot.end_time} onChange={(e) => setSlot({ ...slot, end_time: e.target.value })} />
                  <input value={slot.label} onChange={(e) => setSlot({ ...slot, label: e.target.value })} placeholder="Label" style={{ width: 100 }} />
                  <button className="btn btn-sm" onClick={addSlot}>+ Add class</button>
                </div>
              </Card>
            </div>

            <div className="row between" style={{ marginBottom: 12 }}>
              <h2 className="mono-title" style={{ fontSize: 18 }}>Your Exams</h2>
              <button className="btn-ghost" onClick={() => setExams([...exams, { id: null, name: "", date: "", end_date: "", revision_buffer: 2, subjects: [] }])}>
                + Add exam
              </button>
            </div>

            {exams.length === 0 ? (
              <EmptyState icon="📚" title="No exams added yet" text="Click '+ Add exam'. Add the first and last exam day, then add subjects with difficulty and hours per day." />
            ) : (
              exams.map((exam, index) => (
                <ExamEditor key={exam.id || `new-${index}`} exam={exam}
                  onSave={saveExam} onDelete={deleteExam} saving={savingExam} />
              ))
            )}

            {exams.length > 0 && (
              <div style={{ textAlign: "center", marginTop: 12 }}>
                <button className="btn" style={{ padding: "11px 28px" }} onClick={generate} disabled={generating}>
                  {generating ? "Generating..." : "Generate realistic plan"}
                </button>
              </div>
            )}
          </>
        )}

        {view === "plan" && (
          <div style={{ margin: "0 -24px" }}>
            <PlanViewer
              plan={plan}
              backlog={backlog}
              onStart={startTask}
              onLog={(task) => setModalTask(task)}
              onMissed={(date, subject, hours) => setMissedTask({ date, subject, hours })}
            />
          </div>
        )}
      </div>

      {modalTask && (
        <SessionModal defaults={modalTask} onClose={() => setModalTask(null)}
          onSaved={(result) => {
            setModalTask(null);
            flash(`Session saved: +${result.points.points_earned} points`);
            dataChanged();
          }} />
      )}

      {missedTask && (
        <div className="modal-backdrop" onClick={() => setMissedTask(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="mono-title" style={{ fontSize: 17, marginBottom: 10 }}>Reschedule missed session</h3>
            <p className="small muted" style={{ marginTop: 0 }}>
              {missedTask.subject} on {formatDate(missedTask.date)}. Enter the missed hours. They will be spread across later days.
            </p>
            <input type="number" min={0.25} max={12} step={0.25} value={missedTask.hours}
              onChange={(e) => setMissedTask({ ...missedTask, hours: e.target.value })}
              style={{ width: "100%", marginBottom: 14 }} />
            <div className="row">
              <button className="btn-ghost" style={{ flex: 1 }} onClick={() => setMissedTask(null)}>Cancel</button>
              <button className="btn" style={{ flex: 2 }} onClick={() => rescheduleMissed(missedTask.date, missedTask.subject, Number(missedTask.hours))}>
                Reschedule
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
