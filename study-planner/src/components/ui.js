import { useState } from "react";
import { apiPost } from "../services/api";

export function Card({ title, children, style, className = "", tone }) {
  return (
    <div className={`card ${tone ? `tone-${tone}` : ""} ${className}`} style={style}>
      {title && <div className="card-title">{title}</div>}
      {children}
    </div>
  );
}

export function StatCard({ label, value, sub, color, icon, tone = "lav" }) {
  return (
    <div className={`card tone-${tone}`} style={{ flex: 1, minWidth: 140, position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", top: -4, right: 2, fontSize: 38, opacity: "var(--stat-icon-opacity)" }}>{icon}</div>
      <div className="card-title" style={{ marginBottom: 8 }}>{label}</div>
      <div className="mono-title" style={{ fontSize: 28, fontWeight: 700, color: color || "inherit" }}>{value}</div>
      {sub && <div className="small muted" style={{ marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

export function ProgressBar({ value = 0, color = "var(--accent)", height = 6 }) {
  const width = Math.max(0, Math.min(100, value * 100));
  return (
    <div style={{ background: "var(--border)", borderRadius: 99, height, overflow: "hidden" }}>
      <div style={{ width: `${width}%`, height: "100%", background: color, borderRadius: 99, transition: "width 0.6s ease" }} />
    </div>
  );
}

export function Loader({ label = "Loading..." }) {
  return (
    <div className="loading-box">
      <div className="spinner" />
      <div>{label}</div>
    </div>
  );
}

export function ErrorAlert({ message, onRetry }) {
  if (!message) return null;
  return (
    <div className="alert alert-error row between">
      <span>{message}</span>
      {onRetry && <button className="btn-ghost btn-sm" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function EmptyState({ icon = "📭", title, text, children }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      {title && <div style={{ color: "var(--text)", fontSize: 14, marginBottom: 8 }}>{title}</div>}
      {text && <div>{text}</div>}
      {children && <div style={{ marginTop: 14 }}>{children}</div>}
    </div>
  );
}

export function ChartTooltip({ active, payload, label, unit = "h" }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, padding: "8px 12px", fontSize: 11 }}>
      <div className="muted" style={{ marginBottom: 4 }}>{label}</div>
      {payload.map((item, i) => (
        <div key={i} style={{ color: item.color || "var(--text)" }}>
          {item.name}: <strong>{item.value}{unit}</strong>
        </div>
      ))}
    </div>
  );
}

const RATINGS = [1, 2, 3, 4, 5];

export function SessionModal({ defaults = {}, onClose, onSaved }) {
  const today = defaults.date || new Date().toLocaleDateString("en-CA");
  const [form, setForm] = useState({
    subject: defaults.subject || "",
    exam: defaults.exam || "",
    planned_hours: defaults.planned_hours ?? 1,
    completed_hours: defaults.completed_hours ?? defaults.planned_hours ?? 1,
    self_rating: defaults.self_rating ?? 3,
    session_type: defaults.session_type || "study",
    duration_minutes: defaults.duration_minutes ?? null,
    topics_covered: "",
    concepts_understood: "",
    struggled_with: "",
    needs_revision: false,
    date: today,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    if (!form.subject.trim()) {
      setError("Subject is required.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const payload = {
        ...form,
        planned_hours: Number(form.planned_hours),
        completed_hours: Number(form.completed_hours),
        self_rating: Number(form.self_rating),
        needs_revision: Boolean(form.needs_revision),
      };
      if (payload.duration_minutes === null || payload.duration_minutes === undefined) {
        delete payload.duration_minutes;
      }
      const result = await apiPost("/sessions", payload);
      onSaved(result);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal fade-in" onClick={(e) => e.stopPropagation()}>
        <h3 className="mono-title" style={{ fontSize: 18, marginBottom: 16 }}>Log Study Session</h3>
        <ErrorAlert message={error} />

        <div className="grid grid-2" style={{ gap: 12 }}>
          <div>
            <div className="field-label">SUBJECT</div>
            <input style={{ width: "100%" }} value={form.subject} onChange={(e) => set("subject", e.target.value)} placeholder="e.g. Mathematics" />
          </div>
          <div>
            <div className="field-label">EXAM</div>
            <input style={{ width: "100%" }} value={form.exam} onChange={(e) => set("exam", e.target.value)} placeholder="e.g. Finals" />
          </div>
          <div>
            <div className="field-label">PLANNED (HRS)</div>
            <input style={{ width: "100%" }} type="number" min={0} step={0.25} value={form.planned_hours} onChange={(e) => set("planned_hours", e.target.value)} />
          </div>
          <div>
            <div className="field-label">COMPLETED (HRS)</div>
            <input style={{ width: "100%" }} type="number" min={0} step={0.25} value={form.completed_hours} onChange={(e) => set("completed_hours", e.target.value)} />
          </div>
          <div>
            <div className="field-label">TYPE</div>
            <select style={{ width: "100%" }} value={form.session_type} onChange={(e) => set("session_type", e.target.value)}>
              <option value="study">Study</option>
              <option value="revision">Revision</option>
            </select>
          </div>
          <div>
            <div className="field-label">DATE</div>
            <input style={{ width: "100%" }} type="date" value={form.date} onChange={(e) => set("date", e.target.value)} />
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <div className="field-label">SELF RATING (UNDERSTANDING)</div>
          <div className="row" style={{ gap: 6 }}>
            {RATINGS.map((n) => (
              <button key={n} onClick={() => set("self_rating", n)}
                className="btn btn-sm"
                style={{
                  flex: 1,
                  background: n <= form.self_rating ? "linear-gradient(135deg, var(--accent), var(--accent-2))" : "var(--border)",
                  color: n <= form.self_rating ? "#fff" : "var(--muted)",
                }}>{n}</button>
            ))}
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <div className="field-label">TOPICS COVERED</div>
          <textarea rows={2} value={form.topics_covered} onChange={(e) => set("topics_covered", e.target.value)} placeholder="What did you study?" />
        </div>
        <div style={{ marginTop: 12 }}>
          <div className="field-label">CONCEPTS UNDERSTOOD</div>
          <textarea rows={2} value={form.concepts_understood} onChange={(e) => set("concepts_understood", e.target.value)} placeholder="What feels clear now?" />
        </div>
        <div style={{ marginTop: 12 }}>
          <div className="field-label">CONCEPTS YOU STRUGGLED WITH</div>
          <textarea rows={2} value={form.struggled_with} onChange={(e) => set("struggled_with", e.target.value)} placeholder="What needs more practice?" />
        </div>

        <label className="row small" style={{ marginTop: 12, cursor: "pointer" }}>
          <input type="checkbox" checked={form.needs_revision} onChange={(e) => set("needs_revision", e.target.checked)} />
          Mark for revision later
        </label>

        <div className="row" style={{ marginTop: 18 }}>
          <button className="btn-ghost" style={{ flex: 1 }} onClick={onClose} disabled={saving}>Cancel</button>
          <button className="btn" style={{ flex: 2 }} onClick={save} disabled={saving}>
            {saving ? "Saving..." : "Save Session"}
          </button>
        </div>
      </div>
    </div>
  );
}
