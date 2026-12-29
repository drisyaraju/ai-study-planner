import { useCallback, useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "./services/api";
import { formatDate, parseLocalDate, todayStr } from "./utils/date";
import { Loader, ErrorAlert, EmptyState, ProgressBar } from "./components/ui";

export const STATUSES = [
  { key: "active", label: "Active", tag: "tag-live" },
  { key: "planned", label: "Planned", tag: "tag-study" },
  { key: "paused", label: "Paused", tag: "tag-revision" },
  { key: "done", label: "Done", tag: "tag-lime" },
];

export const COLORS = [
  { key: "lavender", label: "Lavender", hex: "#b7abf0" },
  { key: "mint", label: "Mint", hex: "#cfe8d9" },
  { key: "lime", label: "Lime", hex: "#c9f26b" },
  { key: "pink", label: "Pink", hex: "#f5d2e3" },
  { key: "blue", label: "Blue", hex: "#cfdcf5" },
];

function statusInfo(key) {
  return STATUSES.find((s) => s.key === key) || STATUSES[0];
}

function colorHex(key) {
  const found = COLORS.find((c) => c.key === key);
  return found ? found.hex : COLORS[0].hex;
}

function dueText(due) {
  if (!due) return "";
  const days = Math.round((parseLocalDate(due) - parseLocalDate(todayStr())) / 86400000);
  if (days === 0) return "Due today";
  if (days < 0) return `Overdue by ${Math.abs(days)}d`;
  if (days === 1) return "Due tomorrow";
  return `${days} days left`;
}

function ProjectModal({ project, onClose, onSaved }) {
  const isEdit = Boolean(project && project.id);
  const [form, setForm] = useState({
    name: project?.name || "",
    description: project?.description || "",
    status: project?.status || "active",
    due_date: project?.due_date || "",
    color: project?.color || "lavender",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    if (!form.name.trim()) { setError("Project name is required."); return; }
    setSaving(true);
    setError("");
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description,
        status: form.status,
        due_date: form.due_date || null,
        color: form.color,
      };
      const result = isEdit
        ? await apiPut(`/projects/${project.id}`, payload)
        : await apiPost("/projects", payload);
      onSaved(result.project, isEdit);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal fade-in" onClick={(e) => e.stopPropagation()}>
        <div className="eyebrow" style={{ marginBottom: 8 }}>{isEdit ? "Edit project" : "New project"}</div>
        <h3 className="mono-title" style={{ fontSize: 22, marginBottom: 16 }}>
          {isEdit ? "Update your project" : "Start a new project"}
        </h3>
        <ErrorAlert message={error} />

        <div style={{ marginBottom: 13 }}>
          <div className="field-label">Project name</div>
          <input style={{ width: "100%" }} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Portfolio website" autoFocus />
        </div>

        <div style={{ marginBottom: 13 }}>
          <div className="field-label">Description (optional)</div>
          <textarea rows={2} value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="What is this project about?" />
        </div>

        <div className="grid grid-2" style={{ gap: 12 }}>
          <div>
            <div className="field-label">Status</div>
            <select style={{ width: "100%" }} value={form.status} onChange={(e) => set("status", e.target.value)}>
              {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <div className="field-label">Due date (optional)</div>
            <input style={{ width: "100%" }} type="date" value={form.due_date} onChange={(e) => set("due_date", e.target.value)} />
          </div>
        </div>

        <div className="row" style={{ gap: 8, marginTop: 14 }}>
          <span className="field-label" style={{ margin: 0 }}>Color</span>
          {COLORS.map((c) => (
            <button key={c.key} type="button" onClick={() => set("color", c.key)} title={c.label} aria-label={c.label}
              style={{
                width: 24, height: 24, borderRadius: "50%", cursor: "pointer",
                background: c.hex, border: form.color === c.key ? "2px solid var(--ink)" : "2px solid transparent",
              }} />
          ))}
        </div>

        <div className="row" style={{ marginTop: 20 }}>
          <button className="btn-ghost" style={{ flex: 1 }} onClick={onClose} disabled={saving}>Cancel</button>
          <button className="btn" style={{ flex: 2 }} onClick={save} disabled={saving}>
            {saving ? "Saving..." : isEdit ? "Save changes" : "Create project"}
          </button>
        </div>
      </div>
    </div>
  );
}

function TodoRow({ todo, onToggle, onDelete }) {
  return (
    <div className={`todo-row ${todo.completed ? "done" : ""}`}>
      <input type="checkbox" checked={todo.completed} onChange={() => onToggle(todo)} aria-label={`Mark ${todo.title} as done`} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="todo-title">{todo.title}</div>
        {todo.due_date && <div className="small muted" style={{ marginTop: 2 }}>Due {formatDate(todo.due_date)}</div>}
      </div>
      <button className="btn-danger" onClick={() => onDelete(todo)} title="Delete to-do" aria-label={`Delete ${todo.title}`}>✕</button>
    </div>
  );
}

export default function Projects() {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState("all");
  const [selectedId, setSelectedId] = useState(null);
  const [modal, setModal] = useState(null);
  const [todoTitle, setTodoTitle] = useState("");
  const [todoDue, setTodoDue] = useState("");
  const [busy, setBusy] = useState(false);

  const flash = (text) => {
    setMessage(text);
    setTimeout(() => setMessage(""), 3000);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await apiGet("/projects");
      setProjects(result.projects || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const replaceProject = (updated) => {
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const selected = projects.find((p) => p.id === selectedId) || null;

  const handleProjectSaved = (project, wasEdit) => {
    setModal(null);
    if (wasEdit) {
      replaceProject(project);
      flash("Project updated.");
    } else {
      setProjects((prev) => [project, ...prev]);
      flash("Project created.");
    }
  };

  const deleteProject = async (project) => {
    if (!window.confirm("Delete this project and all its to-dos?")) return;
    setBusy(true);
    try {
      await apiDelete(`/projects/${project.id}`);
      setProjects((prev) => prev.filter((p) => p.id !== project.id));
      setSelectedId(null);
      flash("Project deleted.");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const addTodo = async () => {
    if (!selected || !todoTitle.trim()) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiPost(`/projects/${selected.id}/todos`, {
        title: todoTitle.trim(),
        due_date: todoDue || null,
      });
      replaceProject(result.project);
      setTodoTitle("");
      setTodoDue("");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleTodo = async (todo) => {
    if (!selected) return;
    try {
      setProjects((prev) => prev.map((p) => {
        if (p.id !== selected.id) return p;
        const todos = p.todos.map((t) => (t.id === todo.id ? { ...t, completed: !t.completed } : t));
        const done = todos.filter((t) => t.completed).length;
        return { ...p, todos, done_todos: done, progress: todos.length ? done / todos.length : 0 };
      }));
      const result = await apiPut(`/projects/${selected.id}/todos/${todo.id}`, { completed: !todo.completed });
      replaceProject(result.project);
    } catch (e) {
      setError(e.message);
      load();
    }
  };

  const deleteTodo = async (todo) => {
    if (!selected) return;
    try {
      const result = await apiDelete(`/projects/${selected.id}/todos/${todo.id}`);
      replaceProject(result.project);
      flash("To-do deleted.");
    } catch (e) {
      setError(e.message);
    }
  };

  if (loading) return <Loader label="Loading projects..." />;

  const counts = {};
  STATUSES.forEach((s) => { counts[s.key] = projects.filter((p) => p.status === s.key).length; });
  const visible = filter === "all" ? projects : projects.filter((p) => p.status === filter);

  return (
    <div className="page page-wide">
      {message && <div className="alert alert-success">{message}</div>}

      {selected ? (
        <>
          <div className="page-head">
            <div>
              <button className="btn-ghost btn-sm" onClick={() => setSelectedId(null)} style={{ marginBottom: 10 }}>← All projects</button>
              <div className="eyebrow">Project</div>
              <h1 className="page-title">{selected.name}</h1>
              <p className="page-sub">{selected.description || "No description yet."}</p>
            </div>
            <div className="row">
              <button className="btn-ghost" onClick={() => setModal({ project: selected })}>✎ Edit</button>
              <button className="btn-ghost" style={{ color: "var(--red)" }} onClick={() => deleteProject(selected)} disabled={busy}>Delete project</button>
            </div>
          </div>

          {error && <ErrorAlert message={error} onRetry={load} />}

          <div className="grid proj-detail-grid">
            <div className="cal-panel" style={{ background: "var(--card-2)" }}>
              <div className="row between" style={{ marginBottom: 10 }}>
                <strong className="mono-title" style={{ fontSize: 18 }}>Progress</strong>
                <span className={`tag ${statusInfo(selected.status).tag}`}>{statusInfo(selected.status).label}</span>
              </div>
              <div className="mono-title" style={{ fontSize: 34, fontWeight: 700, marginBottom: 8 }}>
                {Math.round(selected.progress * 100)}%
              </div>
              <ProgressBar value={selected.progress} color={colorHex(selected.color)} height={10} />
              <div className="small muted" style={{ marginTop: 8 }}>
                {selected.done_todos} of {selected.total_todos} to-dos done
              </div>
              <div className="small muted" style={{ marginTop: 12 }}>
                {selected.due_date
                  ? <>Due {formatDate(selected.due_date)} · <strong>{dueText(selected.due_date)}</strong></>
                  : "No due date set."}
              </div>
            </div>

            <div className="cal-panel">
              <div className="row between" style={{ marginBottom: 12 }}>
                <strong className="mono-title" style={{ fontSize: 18 }}>To-do list</strong>
                <span className="tag tag-study">{selected.total_todos} item(s)</span>
              </div>

              <div className="todo-add">
                <input
                  style={{ flex: "1 1 200px", minWidth: 0 }}
                  value={todoTitle}
                  onChange={(e) => setTodoTitle(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") addTodo(); }}
                  placeholder="Add a to-do item..."
                  aria-label="New to-do title"
                />
                <input type="date" value={todoDue} onChange={(e) => setTodoDue(e.target.value)} aria-label="To-do due date" />
                <button className="btn" onClick={addTodo} disabled={busy || !todoTitle.trim()}>+ Add</button>
              </div>

              {selected.todos.length === 0 ? (
                <div className="small muted" style={{ padding: "14px 0 6px" }}>
                  No to-dos yet. Add your first item above.
                </div>
              ) : (
                selected.todos.map((t) => (
                  <TodoRow key={t.id} todo={t} onToggle={toggleTodo} onDelete={deleteTodo} />
                ))
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="page-head">
            <div>
              <div className="eyebrow">Projects</div>
              <h1 className="page-title">My Projects</h1>
              <p className="page-sub">Track your projects, deadlines and to-do items in one place.</p>
            </div>
            <div className="row">
              <button className="btn" onClick={() => setModal({ project: null })}>+ New project</button>
            </div>
          </div>

          {error && <ErrorAlert message={error} onRetry={load} />}

          <div className="filter-pills">
            <button className={`nav-btn ${filter === "all" ? "active" : ""}`} onClick={() => setFilter("all")}>
              All {projects.length}
            </button>
            {STATUSES.map((s) => (
              <button key={s.key} className={`nav-btn ${filter === s.key ? "active" : ""}`} onClick={() => setFilter(s.key)}>
                {s.label} {counts[s.key]}
              </button>
            ))}
          </div>

          {projects.length === 0 ? (
            <EmptyState icon="🗂️" title="No projects yet" text="Create a project, add to-dos, and watch your progress grow.">
              <button className="btn" onClick={() => setModal({ project: null })}>+ New project</button>
            </EmptyState>
          ) : visible.length === 0 ? (
            <EmptyState icon="📭" title="Nothing here" text="No projects with this status." />
          ) : (
            <div className="proj-grid">
              {visible.map((p) => (
                <button key={p.id} className="proj-card card" onClick={() => setSelectedId(p.id)}>
                  <div className="proj-band" style={{ background: colorHex(p.color) }} />
                  <div className="proj-body">
                    <div className="row between" style={{ gap: 6 }}>
                      <span className={`tag ${statusInfo(p.status).tag}`}>{statusInfo(p.status).label}</span>
                      {p.due_date && (
                        <span className="small muted" style={{ color: dueText(p.due_date).startsWith("Overdue") ? "var(--red)" : undefined }}>
                          {dueText(p.due_date)}
                        </span>
                      )}
                    </div>
                    <div className="proj-name">{p.name}</div>
                    {p.description && <div className="proj-desc">{p.description}</div>}
                    <div style={{ marginTop: "auto" }}>
                      <div className="row between small muted" style={{ marginBottom: 5 }}>
                        <span>{p.done_todos} of {p.total_todos} to-dos done</span>
                        <span>{Math.round(p.progress * 100)}%</span>
                      </div>
                      <ProgressBar value={p.progress} color={colorHex(p.color)} height={8} />
                    </div>
                    <div className="small" style={{ color: "var(--accent)", fontWeight: 700, marginTop: 4 }}>Open project →</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {modal && (
        <ProjectModal project={modal.project} onClose={() => setModal(null)} onSaved={handleProjectSaved} />
      )}
    </div>
  );
}
