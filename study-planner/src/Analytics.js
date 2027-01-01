import { useCallback, useEffect, useState } from "react";
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend,
} from "recharts";
import { apiGet } from "./services/api";
import { Card, Loader, ErrorAlert, EmptyState, ProgressBar, ChartTooltip } from "./components/ui";

const axisTick = { fontSize: 10, fill: "var(--muted)" };

function TrendBadge({ direction }) {
  if (direction === "improving") return <span className="tag tag-live">↗ improving</span>;
  if (direction === "declining") return <span className="tag tag-crash">↘ declining</span>;
  return <span className="tag tag-study">→ stable</span>;
}

export default function Analytics({ goTo }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await apiGet("/analytics");
      setData(result.analytics);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) return <Loader label="Loading analytics..." />;
  if (error) return <div className="page"><ErrorAlert message={error} onRetry={load} /></div>;
  if (!data) return null;
  const a = data;
  const subjects = Object.entries(a.subject_analytics);
  const hasAny = subjects.length > 0 || a.exam_progress.length > 0;

  if (!hasAny) {
    return (
      <div className="page">
        <EmptyState icon="📊" title="No analytics yet"
          text="Log study sessions and generate a plan. Charts, weak subjects and exam progress will appear here.">
          <button className="btn" onClick={() => goTo("planner")}>Open Planner</button>
        </EmptyState>
      </div>
    );
  }

  const weekdayData = a.productive_days.by_weekday.map((d) => ({ name: d.name.slice(0, 3), hours: d.avg_hours, total: d.total_hours }));
  const consistencyData = a.consistency.by_weekday.map((d) => ({
    name: d.name.slice(0, 3),
    completed: d.completed,
    missed: d.missed_sessions,
  }));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Analytics</div>
          <h1 className="page-title">Your Progress Today</h1>
          <p className="page-sub">Study patterns, weak areas, and exam preparation progress.</p>
        </div>
      </div>

      <div className="grid grid-3" style={{ marginBottom: 16 }}>
        <Card title="REALISTIC DAILY TARGET">
          <div className="mono-title" style={{ fontSize: 26, fontWeight: 700, color: "var(--accent)" }}>{a.predicted_hours.predicted_hours}h</div>
          <div className="small muted" style={{ marginTop: 4 }}>{a.predicted_hours.reason}</div>
        </Card>
        <Card title="OVERALL LEARNING TREND">
          <div style={{ marginBottom: 8 }}><TrendBadge direction={a.learning_trend.direction} /></div>
          <div className="small muted">
            {a.learning_trend.recent_avg === null
              ? "Log at least 3 sessions to see a trend."
              : `Recent score ${a.learning_trend.recent_avg} vs earlier ${a.learning_trend.previous_avg}.`}
          </div>
        </Card>
        <Card title="CONSISTENCY">
          <div className="small" style={{ marginBottom: 4 }}>Best day: <strong>{a.consistency.best_day || "—"}</strong></div>
          <div className="small" style={{ marginBottom: 4 }}>Most missed: <strong>{a.consistency.most_missed_day || "—"}</strong></div>
          <div className="small muted">Missed sessions: {a.consistency.missed_sessions_total} · Longest gap: {a.consistency.longest_gap_days} day(s)</div>
        </Card>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <Card title="WEEKLY STUDY HOURS (LAST 8 WEEKS)">
          <ResponsiveContainer width="100%" height={210}>
            <LineChart data={a.weekly}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} unit="h" />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="planned" stroke="var(--muted)" strokeDasharray="4 4" strokeWidth={2} dot={false} name="Planned" />
              <Line type="monotone" dataKey="completed" stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 3 }} name="Completed" />
            </LineChart>
          </ResponsiveContainer>
        </Card>

        <Card title="MONTHLY STUDY HOURS (LAST 6 MONTHS)">
          <ResponsiveContainer width="100%" height={210}>
            <BarChart data={a.monthly}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} unit="h" />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="planned" fill="var(--border)" name="Planned" radius={[4, 4, 0, 0]} />
              <Bar dataKey="completed" fill="var(--accent)" name="Completed" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <Card title="PLANNED vs ACTUAL HOURS (LAST 14 DAYS)">
          <ResponsiveContainer width="100%" height={210}>
            <BarChart data={a.planned_vs_actual}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} unit="h" />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="planned" fill="var(--border)" name="Planned" radius={[3, 3, 0, 0]} />
              <Bar dataKey="completed" fill="var(--green)" name="Completed" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>

        <Card title="MOST PRODUCTIVE DAYS (AVG COMPLETED HOURS)">
          <ResponsiveContainer width="100%" height={210}>
            <BarChart data={weekdayData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="name" tick={axisTick} axisLine={false} tickLine={false} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} unit="h" />
              <Tooltip content={<ChartTooltip />} />
              <Bar dataKey="hours" name="Avg hours" fill="var(--pink)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
          <div className="small muted" style={{ marginTop: 6 }}>
            Best day: {a.productive_days.best_day || "No data yet"}
          </div>
        </Card>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <Card title="SUBJECT COMPLETION RATES">
          {subjects.length === 0 ? (
            <div className="small muted">No sessions logged yet.</div>
          ) : (
            subjects.map(([name, info]) => (
              <div key={name} style={{ marginBottom: 14 }}>
                <div className="row between" style={{ marginBottom: 4 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <strong style={{ fontSize: 12 }}>{name}</strong>
                    {info.weak_area && <span className="tag tag-weak">weak</span>}
                    <TrendBadge direction={info.trend} />
                  </div>
                  <span className="small muted">{Math.round(info.avg_completion_rate * 100)}% · {info.avg_self_rating}/5</span>
                </div>
                <ProgressBar value={info.avg_completion_rate}
                  color={info.avg_completion_rate >= 0.8 ? "var(--green)" : info.avg_completion_rate >= 0.6 ? "var(--amber)" : "var(--red)"} />
                <div className="small muted" style={{ marginTop: 3 }}>
                  {info.total_completed_hours}h / {info.total_planned_hours}h · {info.sessions_count} session(s)
                </div>
              </div>
            ))
          )}
        </Card>

        <Card title="WEAK SUBJECTS & IMPROVEMENT TRENDS">
          {a.weak_subjects.length === 0 ? (
            <div className="small muted">No weak subjects. Keep it up!</div>
          ) : (
            a.weak_subjects.map((w) => (
              <div key={w.subject} className="row between" style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
                <div>
                  <strong style={{ fontSize: 12 }}>{w.subject}</strong>
                  <div className="small muted">rating {w.avg_self_rating}/5 · completion {Math.round(w.avg_completion_rate * 100)}%</div>
                </div>
                <TrendBadge direction={w.trend} />
              </div>
            ))
          )}

          {a.weak_topics.length > 0 && (
            <>
              <div className="card-title" style={{ marginTop: 18 }}>TOPICS TO REVISE</div>
              {a.weak_topics.map((w) => (
                <div key={w.subject} className="small" style={{ marginBottom: 6 }}>
                  <strong>{w.subject}</strong>
                  {w.weak_topics.length > 0 ? <span style={{ color: "var(--amber)" }}> · {w.weak_topics.join(", ")}</span> : null}
                  {w.needs_revision_count > 0 && <span className="muted"> · {w.needs_revision_count} marked for revision</span>}
                </div>
              ))}
            </>
          )}
        </Card>
      </div>

      <div className="grid grid-2">
        <Card title="EXAM PREPARATION PROGRESS">
          {a.exam_progress.length === 0 ? (
            <div className="small muted">Add exams to see preparation progress.</div>
          ) : (
            a.exam_progress.map((exam) => (
              <div key={exam.exam} style={{ marginBottom: 16 }}>
                <div className="row between">
                  <strong style={{ fontSize: 13 }}>{exam.exam}</strong>
                  <span className={`tag ${exam.days_left <= 3 ? "tag-crash" : "tag-study"}`}>
                    {exam.days_left < 0 ? "past" : `${exam.days_left} days left`}
                  </span>
                </div>
                <div className="small muted" style={{ margin: "4px 0 6px" }}>
                  {exam.end_date && exam.end_date !== exam.date ? `${exam.date} → ${exam.end_date}` : exam.date} · {exam.completed_hours}h done of {exam.planned_hours}h planned
                </div>
                <ProgressBar value={exam.progress} color="var(--accent)" height={8} />
                {exam.subjects.map((s) => (
                  <div key={s.subject} className="small" style={{ marginTop: 6 }}>
                    <div className="row between">
                      <span>{s.subject}</span>
                      <span className="muted">{s.completed_hours}h / {s.planned_hours}h</span>
                    </div>
                    <ProgressBar value={s.progress} color="var(--green)" height={4} />
                  </div>
                ))}
              </div>
            ))
          )}
        </Card>

        <Card title="CONSISTENCY BY WEEKDAY (HOURS)">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={consistencyData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="name" tick={axisTick} axisLine={false} tickLine={false} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} unit="h" />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="completed" stackId="a" fill="var(--green)" name="Completed" radius={[3, 3, 0, 0]} />
              <Bar dataKey="missed" stackId="b" fill="var(--red)" name="Missed sessions" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>
    </div>
  );
}
