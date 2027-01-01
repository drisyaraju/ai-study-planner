import { useCallback, useEffect, useState } from "react";
import { API_BASE_URL, apiDelete, apiGet, apiPost, apiPut } from "./services/api";
import { WEEKDAYS, addDays, formatDate, formatLongDate, monthMatrix, todayStr, weekdayIndex, parseLocalDate } from "./utils/date";
import { Loader, ErrorAlert, SessionModal } from "./components/ui";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const CATEGORIES = [
  { key: "study", label: "Study", color: "#b7abf0" },
  { key: "class", label: "Class", color: "#cfe8d9" },
  { key: "assignment", label: "Assignment", color: "#f5d2e3" },
  { key: "personal", label: "Personal", color: "#c9f26b" },
  { key: "other", label: "Other", color: "#cfdcf5" },
];

const DAY_START = 7 * 60;   // 07:00
const DAY_END = 23 * 60;    // 23:00
const HOUR_H = 46;

function catColor(key) {
  const found = CATEGORIES.find((c) => c.key === key);
  return found ? found.color : CATEGORIES[0].color;
}

function toMin(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function fmtTime(hhmm) {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function weekStart(iso) {
  return addDays(iso, -weekdayIndex(iso));
}

function TaskModal({ task, defaults, onClose, onSaved }) {
  const isEdit = Boolean(task && task.id);
  const [form, setForm] = useState({
    title: task?.title || "",
    date: task?.date || defaults?.date || todayStr(),
    start_time: task?.start_time || defaults?.start_time || "",
    end_time: task?.end_time || defaults?.end_time || "",
    category: task?.category || defaults?.category || "study",
    notes: task?.notes || "",
    completed: Boolean(task?.completed),
    repeat: task?.repeat || "none",
    repeat_until: task?.repeat_until || "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    if (!form.title.trim()) { setError("Task name is required."); return; }
    if (!form.date) { setError("Date is required."); return; }
    if ((form.start_time && !form.end_time) || (!form.start_time && form.end_time)) {
      setError("Add both a start time and an end time, or leave both empty.");
      return;
    }
    if (form.start_time && form.end_time && form.end_time <= form.start_time) {
      setError("End time must be after start time.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const payload = {
        title: form.title.trim(),
        date: form.date,
        start_time: form.start_time || null,
        end_time: form.end_time || null,
        category: form.category,
        notes: form.notes,
        completed: form.completed,
        repeat: form.repeat,
        repeat_until: form.repeat === "none" ? null : (form.repeat_until || null),
      };
      const result = isEdit
        ? await apiPut(`/tasks/${task.id}`, payload)
        : await apiPost("/tasks", payload);
      onSaved(result.task, isEdit);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("Delete this task?")) return;
    setSaving(true);
    try {
      await apiDelete(`/tasks/${task.id}`);
      onSaved(null, true);
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal fade-in" onClick={(e) => e.stopPropagation()}>
        <div className="eyebrow" style={{ marginBottom: 8 }}>{isEdit ? "Edit task" : "New task"}</div>
        <h3 className="mono-title" style={{ fontSize: 22, marginBottom: 16 }}>
          {isEdit ? "Update your task" : "Add a task to your day"}
        </h3>
        <ErrorAlert message={error} />

        <div style={{ marginBottom: 13 }}>
          <div className="field-label">Task name</div>
          <input style={{ width: "100%" }} value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Read chapter 4" autoFocus />
        </div>

        <div className="grid grid-2" style={{ gap: 12 }}>
          <div>
            <div className="field-label">Date</div>
            <input style={{ width: "100%" }} type="date" value={form.date} onChange={(e) => set("date", e.target.value)} />
          </div>
          <div>
            <div className="field-label">Category</div>
            <select style={{ width: "100%" }} value={form.category} onChange={(e) => set("category", e.target.value)}>
              {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <div className="field-label">Start time (optional)</div>
            <input style={{ width: "100%" }} type="time" value={form.start_time} onChange={(e) => set("start_time", e.target.value)} />
          </div>
          <div>
            <div className="field-label">End time (optional)</div>
            <input style={{ width: "100%" }} type="time" value={form.end_time} onChange={(e) => set("end_time", e.target.value)} />
          </div>
        </div>

        <div className="grid grid-2" style={{ gap: 12, marginTop: 13 }}>
          <div>
            <div className="field-label">Repeat</div>
            <select style={{ width: "100%" }} value={form.repeat} onChange={(e) => set("repeat", e.target.value)}>
              <option value="none">Does not repeat</option>
              <option value="daily">Every day</option>
              <option value="weekly">Every week</option>
            </select>
          </div>
          {form.repeat !== "none" && (
            <div>
              <div className="field-label">Repeat until (optional)</div>
              <input style={{ width: "100%" }} type="date" value={form.repeat_until} onChange={(e) => set("repeat_until", e.target.value)} />
            </div>
          )}
        </div>

        <div style={{ marginTop: 13 }}>
          <div className="field-label">Notes (optional)</div>
          <textarea rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Anything to remember" />
        </div>

        <div className="row" style={{ gap: 8, marginTop: 13 }}>
          <span className="field-label" style={{ margin: 0 }}>Color</span>
          {CATEGORIES.map((c) => (
            <button key={c.key} type="button" onClick={() => set("category", c.key)} title={c.label}
              style={{
                width: 24, height: 24, borderRadius: "50%", cursor: "pointer",
                background: c.color, border: form.category === c.key ? "2px solid var(--ink)" : "2px solid transparent",
              }} />
          ))}
        </div>

        {isEdit && (
          <label className="row small" style={{ marginTop: 14, cursor: "pointer" }}>
            <input type="checkbox" checked={form.completed} onChange={(e) => set("completed", e.target.checked)} />
            Mark as done
          </label>
        )}

        <div className="row" style={{ marginTop: 20 }}>
          <button className="btn-ghost" style={{ flex: 1 }} onClick={onClose} disabled={saving}>Cancel</button>
          <button className="btn" style={{ flex: 2 }} onClick={save} disabled={saving}>
            {saving ? "Saving..." : isEdit ? "Save changes" : "Add task"}
          </button>
        </div>
        {isEdit && (
          <button className="btn-ghost" style={{ width: "100%", marginTop: 8, color: "var(--red)", borderColor: "transparent" }} onClick={remove} disabled={saving}>
            Delete task
          </button>
        )}
      </div>
    </div>
  );
}

export default function Calendar({ startTask, goTo }) {
  const [selected, setSelected] = useState(todayStr());
  const [mini, setMini] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const [tasks, setTasks] = useState([]);
  const [plan, setPlan] = useState({});
  const [exams, setExams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [modal, setModal] = useState(null);
  const [modalTask, setModalTask] = useState(null);
  const [icalUrl, setIcalUrl] = useState("");

  const flash = (text) => {
    setMessage(text);
    setTimeout(() => setMessage(""), 3000);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [taskRes, planRes, examRes] = await Promise.all([
        apiGet("/tasks"), apiGet("/plan/current"), apiGet("/exams"),
      ]);
      setTasks(taskRes.tasks || []);
      setPlan(planRes.plan || {});
      setExams(examRes.exams || []);
      try {
        const link = await apiGet("/calendar/link");
        const base = /^https?:\/\//.test(API_BASE_URL)
          ? API_BASE_URL.replace(/\/+$/, "")
          : `${window.location.origin}${API_BASE_URL.replace(/\/+$/, "")}`;
        setIcalUrl(`${base}${link.path}`);
      } catch (e) {
        setIcalUrl("");
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const pickDay = (iso) => {
    setSelected(iso);
    const d = parseLocalDate(iso);
    setMini({ year: d.getFullYear(), month: d.getMonth() });
  };

  const moveWeek = (delta) => {
    const next = addDays(selected, delta * 7);
    pickDay(next);
  };

  const moveMini = (delta) => {
    let m = mini.month + delta;
    let y = mini.year;
    if (m < 0) { m = 11; y -= 1; }
    if (m > 11) { m = 0; y += 1; }
    setMini({ year: y, month: m });
  };

  const openNewTask = (defaults) => setModal({ task: null, defaults });

  const handleSaved = (task, wasEdit) => {
    setModal(null);
    if (task && task.date) {
      const d = parseLocalDate(task.date);
      setSelected(task.date);
      setMini({ year: d.getFullYear(), month: d.getMonth() });
    }
    flash(task ? (wasEdit ? "Task updated." : "Task added.") : "Task deleted.");
    load();
  };

  const toggleTask = async (task) => {
    try {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, completed: !t.completed } : t)));
      await apiPut(`/tasks/${task.id}`, { completed: !task.completed });
    } catch (e) {
      setError(e.message);
      load();
    }
  };

  if (loading) return <Loader label="Loading calendar..." />;

  const today = todayStr();
  const monday = weekStart(selected);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const miniCells = monthMatrix(mini.year, mini.month).flat();
  const taskDates = new Set(tasks.map((t) => t.date));
  const examByDate = {};
  exams.forEach((e) => {
    // Mark every day of the exam, from the first day to the last day.
    const end = e.end_date || e.date;
    let day = e.date;
    for (let i = 0; i <= 366 && day <= end; i += 1) {
      examByDate[day] = examByDate[day] ? `${examByDate[day]}, ${e.name}` : e.name;
      day = addDays(day, 1);
    }
  });

  const tasksFor = (iso) => tasks.filter((t) => t.date === iso);
  const dayTasks = tasksFor(selected);
  const daySessions = plan[selected] || [];
  const timedTasks = tasks.filter((t) => t.start_time && t.end_time);

  const weekLabel = `${MONTHS[parseLocalDate(monday).getMonth()]} ${parseLocalDate(monday).getDate()} – ${MONTHS[parseLocalDate(addDays(monday, 6)).getMonth()]} ${parseLocalDate(addDays(monday, 6)).getDate()}, ${parseLocalDate(addDays(monday, 6)).getFullYear()}`;

  const hoursRange = [];
  for (let m = DAY_START; m < DAY_END; m += 60) hoursRange.push(m);

  return (
    <div className="page page-wide">
      {message && <div className="alert alert-success">{message}</div>}
      {error && <ErrorAlert message={error} onRetry={load} />}

      <div className="page-head">
        <div>
          <div className="eyebrow">Calendar</div>
          <h1 className="page-title">My Calendar</h1>
          <p className="page-sub">{formatLongDate(selected)} · add your daily tasks and keep your week in view.</p>
        </div>
        <div className="row">
          <button className="icon-pill" onClick={() => moveWeek(-1)} title="Previous week" aria-label="Previous week">‹</button>
          <button className="btn-ghost btn-sm" onClick={() => pickDay(todayStr())}>Today</button>
          <button className="icon-pill" onClick={() => moveWeek(1)} title="Next week" aria-label="Next week">›</button>
          <button className="btn" onClick={() => openNewTask({ date: selected })}>+ Add task</button>
        </div>
      </div>

      <div className="cal-layout">
        {/* Left column: mini month, day tasks, study plan */}
        <div className="cal-side">
          <div className="cal-panel tinted">
            <div className="mini-head">
              <strong className="mono-title" style={{ fontSize: 16 }}>{MONTHS[mini.month]} {mini.year}</strong>
              <div className="row" style={{ gap: 4 }}>
                <button className="mini-nav" onClick={() => moveMini(-1)} aria-label="Previous month">‹</button>
                <button className="mini-nav" onClick={() => moveMini(1)} aria-label="Next month">›</button>
              </div>
            </div>
            <div className="mini-grid">
              {DOW.map((d) => <div key={d} className="mini-dow">{d[0]}</div>)}
              {miniCells.map((iso, i) => {
                if (!iso) return <div key={`e-${i}`} />;
                const other = parseLocalDate(iso).getMonth() !== mini.month;
                return (
                  <button key={iso}
                    className={`mini-day ${other ? "other" : ""} ${iso === today ? "today" : ""} ${iso === selected ? "selected" : ""} ${taskDates.has(iso) ? "has-task" : ""}`}
                    onClick={() => pickDay(iso)}>
                    {parseLocalDate(iso).getDate()}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="cal-panel">
            <div className="row between" style={{ marginBottom: 8 }}>
              <strong style={{ fontSize: 13 }}>My Tasks</strong>
              <span className="tag tag-study">{formatDate(selected)}</span>
            </div>
            {dayTasks.length === 0 && (
              <div className="small muted" style={{ padding: "8px 0 10px" }}>
                No tasks for this day yet.
              </div>
            )}
            {dayTasks.map((t) => (
              <div key={t.id} className={`side-task ${t.completed ? "done" : ""}`}>
                <input type="checkbox" checked={t.completed} onChange={() => toggleTask(t)} aria-label={`Mark ${t.title} as done`} />
                <div style={{ flex: 1, minWidth: 0, cursor: "pointer" }} onClick={() => setModal({ task: t, defaults: null })}>
                  <div className="side-task-title">{t.title}</div>
                  <div className="small muted" style={{ marginTop: 2 }}>
                    {t.start_time ? `${fmtTime(t.start_time)} – ${fmtTime(t.end_time)}` : "Any time"} · {t.category}
                    {t.repeat && t.repeat !== "none" ? ` · repeats ${t.repeat}` : ""}
                  </div>
                </div>
                <span className="cat-dot" style={{ background: catColor(t.category), marginTop: 4 }} />
              </div>
            ))}
            <button className="btn-ghost btn-sm" style={{ width: "100%", marginTop: 10 }} onClick={() => openNewTask({ date: selected })}>
              + Add task for {formatDate(selected)}
            </button>
          </div>

          {icalUrl && (
            <div className="cal-panel">
              <div className="row between" style={{ marginBottom: 8 }}>
                <strong style={{ fontSize: 13 }}>Phone calendar</strong>
                <a className="btn-ghost btn-sm" href={icalUrl} target="_blank" rel="noreferrer" download="adaptivestudy.ics">Download .ics</a>
              </div>
              <div className="small muted" style={{ marginBottom: 8 }}>
                Subscribe to keep tasks and exams in your phone calendar.
              </div>
              <input readOnly value={icalUrl} onFocus={(e) => e.target.select()} style={{ width: "100%", fontSize: 11 }} aria-label="Calendar subscribe link" />
              <button
                className="btn-ghost btn-sm"
                style={{ width: "100%", marginTop: 8 }}
                onClick={() => {
                  if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(icalUrl).then(() => flash("Calendar link copied.")).catch(() => {});
                  }
                }}>
                Copy link
              </button>
            </div>
          )}

          <div className="cal-panel">
            <div className="row between" style={{ marginBottom: 8 }}>
              <strong style={{ fontSize: 13 }}>Study Plan</strong>
              {daySessions.length > 0 && (
                <span className="small muted">{daySessions.reduce((s, x) => s + x.hours, 0).toFixed(2)}h</span>
              )}
            </div>
            {examByDate[selected] && (
              <div className="tag tag-crash" style={{ marginBottom: 8 }}>Exam: {examByDate[selected]}</div>
            )}
            {daySessions.length === 0 && (
              <div className="small muted" style={{ padding: "4px 0 8px" }}>
                No planned sessions for this day.{" "}
                <button className="btn-ghost btn-sm" style={{ padding: "3px 9px", marginLeft: 4 }} onClick={() => goTo("planner")}>Open Planner</button>
              </div>
            )}
            {daySessions.map((s, i) => (
              <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 16, padding: "9px 10px", marginBottom: 7 }}>
                <div className="row between">
                  <div className="row" style={{ gap: 6 }}>
                    <span className="dot" style={{ background: s.color, width: 8, height: 8, marginRight: 0 }} />
                    <strong style={{ fontSize: 12 }}>{s.subject}</strong>
                  </div>
                  <span className="small" style={{ fontWeight: 700 }}>{s.hours}h</span>
                </div>
                <div className="small muted" style={{ margin: "3px 0 6px" }}>{s.type}{s.crash_mode ? " · crash mode" : ""} · {s.exam}</div>
                <div className="row" style={{ gap: 5 }}>
                  <button className="btn btn-sm" onClick={() => startTask({ subject: s.subject, exam: s.exam, hours: s.hours, type: s.type, date: selected })}>▶ Start</button>
                  <button className="btn-ghost btn-sm" onClick={() => setModalTask({
                    subject: s.subject, exam: s.exam, planned_hours: s.hours, completed_hours: s.hours,
                    session_type: s.type, date: selected,
                  })}>Log</button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right column: week timeline */}
        <div className="cal-board">
          <div className="row between" style={{ marginBottom: 12, flexWrap: "wrap" }}>
            <div>
              <div className="small muted" style={{ fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase" }}>{weekLabel}</div>
              <div className="small muted" style={{ marginTop: 2 }}>Click an empty slot to add a task at that time.</div>
            </div>
            <div className="row" style={{ gap: 5 }}>
              {DOW.map((d, i) => (
                <button key={d} className={`mini-nav ${days[i] === selected ? "" : ""}`}
                  style={days[i] === selected ? { background: "var(--lime)", borderColor: "transparent", color: "var(--lime-text)" } : {}}
                  onClick={() => pickDay(days[i])} title={formatLongDate(days[i])}>
                  {d[0]}
                </button>
              ))}
            </div>
          </div>

          <div className="week-xscroll">
          <div className="week-inner">
          <div className="week-head">
            <div />
            {days.map((iso) => {
              const date = parseLocalDate(iso);
              return (
                <button key={iso}
                  className={`week-day-head ${iso === today ? "today" : ""} ${iso === selected ? "selected" : ""}`}
                  onClick={() => pickDay(iso)}>
                  <div className="dow">{WEEKDAYS[weekdayIndex(iso)].slice(0, 3)}</div>
                  <div className="num">{date.getDate()}</div>
                </button>
              );
            })}
          </div>

          {/* Tasks without a time */}
          <div className="allday-row">
            <div className="small muted" style={{ textAlign: "right", paddingRight: 6, fontSize: 9, fontWeight: 700 }}>ALL DAY</div>
            {days.map((iso) => (
              <div key={iso}>
                {tasksFor(iso).filter((t) => !t.start_time).map((t) => (
                  <button key={t.id} className={`allday-chip ${t.completed ? "done" : ""}`}
                    style={{ background: catColor(t.category) }}
                    onClick={() => setModal({ task: t, defaults: null })}
                    title={`${t.title} · ${t.category}`}>
                    {t.title}
                  </button>
                ))}
                {examByDate[iso] && <div className="allday-chip" style={{ background: "#f4b4b4" }}>EXAM · {examByDate[iso]}</div>}
              </div>
            ))}
          </div>

          <div className="week-scroll">
            <div className="week-body">
              <div className="week-grid">
                {hoursRange.map((min) => {
                  const h = min / 60;
                  const label = h === 12 ? "12 PM" : h > 12 ? `${h - 12} PM` : `${h} AM`;
                  return (
                    <div key={min} className="hour-row">
                      <div className="hour-label">{label}</div>
                      {days.map((iso) => (
                        <div key={iso} className="hour-cell"
                          onClick={() => openNewTask({
                            date: iso,
                            start_time: `${String(h).padStart(2, "0")}:00`,
                            end_time: `${String(h + 1).padStart(2, "0")}:00`,
                          })}
                          title={`Add task on ${formatDate(iso)} at ${label}`} />
                      ))}
                    </div>
                  );
                })}
              </div>

              <div className="week-overlay">
                <div />
                {days.map((iso) => (
                  <div key={iso} className="week-overlay-col">
                    {timedTasks.filter((t) => t.date === iso).map((t) => {
                      const start = toMin(t.start_time);
                      const end = toMin(t.end_time);
                      if (end <= DAY_START || start >= DAY_END) return null;
                      const top = ((Math.max(start, DAY_START) - DAY_START) / 60) * HOUR_H;
                      const height = Math.max(24, ((Math.min(end, DAY_END) - Math.max(start, DAY_START)) / 60) * HOUR_H - 2);
                      return (
                        <button key={t.id}
                          className={`event-block ${t.completed ? "done" : ""}`}
                          style={{ top, height, left: 0, right: 0, background: catColor(t.category) }}
                          onClick={(e) => { e.stopPropagation(); setModal({ task: t, defaults: null }); }}
                          title={`${t.title} · ${fmtTime(t.start_time)} – ${fmtTime(t.end_time)}`}>
                          <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.title}</span>
                          <span className="ev-time">{fmtTime(t.start_time)}–{fmtTime(t.end_time)}</span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
          </div>
          </div>

          <div className="cat-legend">
            {CATEGORIES.map((c) => (
              <span key={c.key}><i className="cat-dot" style={{ background: c.color }} />{c.label}</span>
            ))}
          </div>
        </div>
      </div>

      {modal && (
        <TaskModal task={modal.task} defaults={modal.defaults} onClose={() => setModal(null)} onSaved={handleSaved} />
      )}

      {modalTask && (
        <SessionModal defaults={modalTask} onClose={() => setModalTask(null)}
          onSaved={(result) => {
            setModalTask(null);
            flash(`Session saved: +${result.points.points_earned} points`);
            load();
          }} />
      )}
    </div>
  );
}
