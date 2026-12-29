import { useCallback, useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "./services/api";
import { Card, EmptyState, ErrorAlert, Loader } from "./components/ui";

export default function Todos() {
  const [todos, setTodos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const res = await apiGet("/todos");
      setTodos(res.todos || []);
    } catch (e) {
      setError(e.message);
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const add = async (event) => {
    event.preventDefault();
    if (busy || !title.trim()) return;
    setBusy(true);
    setError("");
    try {
      await apiPost("/todos", { title: title.trim() });
      setTitle("");
      await load({ quiet: true });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (todo) => {
    setError("");
    try {
      await apiPut(`/todos/${todo.id}`, { completed: !todo.completed });
      await load({ quiet: true });
    } catch (e) {
      setError(e.message);
    }
  };

  const remove = async (todo) => {
    setError("");
    try {
      await apiDelete(`/todos/${todo.id}`);
      await load({ quiet: true });
    } catch (e) {
      setError(e.message);
    }
  };

  if (loading) return <Loader label="Loading your to-do list..." />;

  const open = todos.filter((t) => !t.completed).length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">To-do</div>
          <h1 className="page-title">Things to do later</h1>
          <p className="page-sub">A simple list for ideas and plans. No dates needed.</p>
        </div>
      </div>

      {error && <ErrorAlert message={error} onRetry={() => load()} />}

      <Card title="Add something" style={{ marginBottom: 16 }}>
        <form className="row" style={{ gap: 8, flexWrap: "wrap" }} onSubmit={add}>
          <input
            style={{ flex: 1, minWidth: 200 }}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Learn to play guitar"
            aria-label="New to-do item"
            maxLength={300}
            disabled={busy}
          />
          <button className="btn" type="submit" disabled={busy || !title.trim()}>
            {busy ? "Adding..." : "Add"}
          </button>
        </form>
      </Card>

      {todos.length === 0 ? (
        <EmptyState
          icon="📝"
          title="Your list is empty"
          text="Add anything you want to do in the future. Tick it off when it is done."
        />
      ) : (
        <Card title={`${open} left · ${todos.length} total`}>
          {todos.map((todo) => (
            <div
              key={todo.id}
              className="row between"
              style={{ borderBottom: "1px solid var(--border)", padding: "10px 0", gap: 10 }}
            >
              <label className="row" style={{ gap: 10, flex: 1, cursor: "pointer", alignItems: "center" }}>
                <input
                  type="checkbox"
                  checked={todo.completed}
                  onChange={() => toggle(todo)}
                  aria-label={`Mark "${todo.title}" as done`}
                />
                <span
                  style={{
                    textDecoration: todo.completed ? "line-through" : "none",
                    color: todo.completed ? "var(--muted)" : "inherit",
                    wordBreak: "break-word",
                  }}
                >
                  {todo.title}
                </span>
              </label>
              <button
                className="btn-ghost btn-sm"
                onClick={() => remove(todo)}
                aria-label={`Remove "${todo.title}"`}
              >
                Remove
              </button>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
