import { useCallback, useEffect, useState } from "react";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { apiGet } from "./services/api";
import Onboarding from "./Onboarding";
import { formatLongDate, todayStr } from "./utils/date";
import {
  Card, StatCard, ProgressBar, Loader, ErrorAlert, EmptyState, ChartTooltip, SessionModal,
} from "./components/ui";

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export default function Dashboard({ user, startTask, dataChanged, goTo }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modalTask, setModalTask] = useState(null);
  const [message, setMessage] = useState("");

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

  const handleSaved = (result) => {
    setModalTask(null);
    setMessage(`Session saved: +${result.points.points_earned} points`);
    setTimeout(() => setMessage(""), 3000);
    load();
    dataChanged();
  };

  if (loading) return <Loader label="Loading dashboard..." />;
  if (error) return <div className="page"><ErrorAlert message={error} onRetry={load} /></div>;
  if (!data) return null;

  const d = data;
  const today = d.today;
  const isNewUser = !d.has_plan && !d.has_sessions;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Dashboard</div>
          <h1 className="page-title">{greeting()}{user?.name ? `, ${user.name.split(" ")[0]}` : ""}.</h1>
          <div className="page-sub">{formatLongDate(todayStr())} · here is your progress today.</div>
        </div>
        {message && <span className="alert alert-success" style={{ marginBottom: 0 }}>{message}</span>}
      </div>

      {isNewUser ? (
        <Onboarding onDone={() => { load(); dataChanged(); }} onSkip={() => goTo("planner")} />
      ) : (
        <>
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", marginBottom: 16 }}>
            <StatCard label="Current streak" value={`${d.streak.current} days`} sub={`Best: ${d.streak.best} days`} tone="pink" icon="🔥" />
            <StatCard label="Total points" value={d.total_points} sub={d.level} tone="lav" icon="⭐" />
            <StatCard label="Hours studied" value={`${d.total_completed_hours}h`} sub={`${d.total_sessions} sessions`} tone="mint" icon="📚" />
            <StatCard label="Weak subjects" value={d.weak_subjects.length}
              sub={d.weak_subjects.join(", ") || "None. Great job!"}
              tone={d.weak_subjects.length ? "pink" : "lime"} icon="⚠️" />
          </div>

          <div className="grid grid-2" style={{ marginBottom: 16 }}>
            {/* Today's tasks */}
            <Card title="Today's tasks & sessions">
              {!d.has_plan ? (
                <EmptyState icon="📅" title="No plan yet" text="Generate a plan from the Planner page.">
                  <button className="btn" onClick={() => goTo("planner")}>Open Planner</button>
                </EmptyState>
              ) : today.sessions.length === 0 ? (
                <div className="muted small" style={{ padding: "10px 0" }}>
                  No sessions planned for today. {today.logged_count > 0 && `You logged ${today.logged_count} session(s) today.`}
                </div>
              ) : (
                <>
                  <div className="row between small muted" style={{ marginBottom: 6 }}>
                    <span>{today.completed_hours}h done of {today.planned_hours}h planned</span>
                    <span>{Math.round(today.progress * 100)}%</span>
                  </div>
                  <ProgressBar value={today.progress} color="var(--green)" height={8} />
                  <div style={{ marginTop: 14 }}>
                    {today.sessions.map((s, i) => (
                      <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px", marginBottom: 8 }}>
                        <div className="row between">
                          <div className="row" style={{ gap: 8 }}>
                            <span className="dot" style={{ background: s.color, width: 9, height: 9 }} />
                            <strong style={{ fontSize: 13 }}>{s.subject}</strong>
                            <span className="tag tag-study">{s.type}</span>
                            {s.crash_mode && <span className="tag tag-crash">crash mode</span>}
                            {s.review_interval && <span className="tag tag-revision">review {s.review_interval}d</span>}
                          </div>
                          <span style={{ fontSize: 13, fontWeight: 700, color: s.color }}>{s.hours}h</span>
                        </div>
                        <div className="row between" style={{ marginTop: 8 }}>
                          <span className="small muted">for: {s.exam}</span>
                          <div className="row" style={{ gap: 6 }}>
                            <button className="btn btn-sm" onClick={() => startTask({
                              subject: s.subject, exam: s.exam, hours: s.hours,
                              type: s.type, date: todayStr(),
                            })}>▶ Start</button>
                            <button className="btn-ghost btn-sm" onClick={() => setModalTask({
                              subject: s.subject, exam: s.exam,
                              planned_hours: s.hours, completed_hours: s.hours,
                              session_type: s.type,
                            })}>Log</button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {today.logged_count > 0 && d.has_plan && today.sessions.length > 0 && (
                <div className="small muted" style={{ marginTop: 8 }}>
                  ✓ {today.logged_count} session(s) logged today ({today.completed_hours}h).
                </div>
              )}
            </Card>

            {/* Upcoming exams */}
            <Card title="Upcoming exams">
              {d.upcoming_exams.length === 0 ? (
                <EmptyState icon="🎓" title="No upcoming exams" text="Add an exam in the Planner to see countdowns here.">
                  <button className="btn" onClick={() => goTo("planner")}>Add exam</button>
                </EmptyState>
              ) : (
                d.upcoming_exams.map((exam) => (
                  <div key={exam.name} className="row between" style={{ padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{exam.name}</div>
                      <div className="small muted">
                        {exam.end_date && exam.end_date !== exam.date ? `${exam.date} → ${exam.end_date}` : exam.date} · {exam.subjects} subjects
                      </div>
                    </div>
                    <span className={`tag ${exam.crash_mode ? "tag-crash" : exam.days_left <= 7 ? "tag-revision" : "tag-study"}`}>
                      {exam.days_left === 0 ? "TODAY" : `${exam.days_left} days left`}
                    </span>
                  </div>
                ))
              )}
            </Card>
          </div>

          {/* Recommendations + prediction */}
          <div className="grid grid-2" style={{ marginBottom: 16 }}>
            <Card title="What to study next">
              {d.recommendations.length === 0 ? (
                <div className="muted small">Log a few sessions to get personal recommendations.</div>
              ) : (
                d.recommendations.slice(0, 6).map((rec, i) => (
                  <div key={i} style={{ padding: "9px 0", borderBottom: "1px solid var(--border)" }}>
                    <div className="row between">
                      <div className="row" style={{ gap: 6 }}>
                        <span className="tag tag-study">{rec.action || "Study"}</span>
                        <strong style={{ fontSize: 12 }}>{rec.subject}</strong>
                      </div>
                      {rec.recommended_hours !== undefined && (
                        <span className="small" style={{ color: "var(--accent)" }}>{rec.recommended_hours}h suggested</span>
                      )}
                    </div>
                    <div className="small muted" style={{ marginTop: 4 }}>{rec.reason}</div>
                  </div>
                ))
              )}
            </Card>

            <Card title="Today's realistic target" tone="lav">
              <div className="mono-title" style={{ fontSize: 28, fontWeight: 700, color: "var(--accent)" }}>
                {d.predicted_hours.predicted_hours}h
              </div>
              <div className="small muted" style={{ marginTop: 4 }}>{d.predicted_hours.reason}</div>

              {d.weak_topics.length > 0 && (
                <div style={{ marginTop: 16 }}>
                  <div className="card-title" style={{ marginBottom: 8 }}>WEAK TOPICS</div>
                  {d.weak_topics.map((w) => (
                    <div key={w.subject} style={{ marginBottom: 8, fontSize: 12 }}>
                      <strong>{w.subject}</strong>
                      <span className="muted small"> · rating {w.avg_rating}/5 · completion {Math.round(w.avg_completion_rate * 100)}%</span>
                      {w.weak_topics.length > 0 && (
                        <div className="small" style={{ color: "var(--amber)" }}>Focus: {w.weak_topics.join(", ")}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* 7-day chart */}
          <Card title="7-day study trend — planned vs completed">
            {!d.has_sessions ? (
              <div className="muted small">No sessions logged yet. Your chart appears after the first session.</div>
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={d.daily_chart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: "var(--muted)" }} axisLine={false} tickLine={false} unit="h" />
                  <Tooltip content={<ChartTooltip />} />
                  <Line type="monotone" dataKey="planned" stroke="var(--muted)" strokeWidth={2} dot={false} name="Planned" strokeDasharray="4 4" />
                  <Line type="monotone" dataKey="completed" stroke="var(--accent)" strokeWidth={2.5} dot={{ fill: "var(--accent)", r: 3 }} name="Completed" />
                </LineChart>
              </ResponsiveContainer>
            )}
          </Card>
        </>
      )}

      {modalTask && (
        <SessionModal defaults={modalTask} onClose={() => setModalTask(null)} onSaved={handleSaved} />
      )}
    </div>
  );
}
