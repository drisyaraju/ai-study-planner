import { useCallback, useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost } from "./services/api";
import { Card, Loader, ErrorAlert, EmptyState, ProgressBar } from "./components/ui";

export default function Groups() {
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [goal, setGoal] = useState(10);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiGet("/groups");
      setGroups(res.groups || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const flash = (text) => {
    setMessage(text);
    setTimeout(() => setMessage(""), 3000);
  };

  const create = async () => {
    if (!name.trim()) { setError("Group name is required."); return; }
    setBusy(true);
    setError("");
    try {
      await apiPost("/groups", { name: name.trim(), weekly_goal_hours: Number(goal) });
      setName("");
      flash("Group created.");
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const join = async () => {
    if (!code.trim()) { setError("Enter an invite code."); return; }
    setBusy(true);
    setError("");
    try {
      await apiPost("/groups/join", { invite_code: code.trim() });
      setCode("");
      flash("You joined the group.");
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const leave = async (group) => {
    const text = group.is_owner
      ? "You own this group. Leaving deletes it for everyone. Continue?"
      : `Leave ${group.name}?`;
    if (!window.confirm(text)) return;
    try {
      await apiPost(`/groups/${group.id}/leave`);
      flash("You left the group.");
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  const remove = async (group) => {
    if (!window.confirm(`Delete ${group.name} for everyone?`)) return;
    try {
      await apiDelete(`/groups/${group.id}`);
      flash("Group deleted.");
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  if (loading) return <Loader label="Loading study groups..." />;

  return (
    <div className="page">
      {message && <div className="alert alert-success">{message}</div>}
      {error && <ErrorAlert message={error} onRetry={load} />}

      <div className="page-head">
        <div>
          <div className="eyebrow">Groups</div>
          <h1 className="page-title">Study together</h1>
          <p className="page-sub">Share a weekly goal with friends and keep each other going.</p>
        </div>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <Card title="Create a group">
          <div className="field-label">Group name</div>
          <input style={{ width: "100%" }} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Math warriors" />
          <div className="field-label" style={{ marginTop: 12 }}>Weekly goal per person (hours)</div>
          <input style={{ width: "100%" }} type="number" min={1} max={168} value={goal} onChange={(e) => setGoal(e.target.value)} />
          <button className="btn" style={{ width: "100%", marginTop: 14 }} onClick={create} disabled={busy}>
            {busy ? "Please wait..." : "Create group"}
          </button>
        </Card>

        <Card title="Join with an invite code">
          <div className="field-label">Invite code</div>
          <input style={{ width: "100%" }} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. A1B2C3" />
          <button className="btn" style={{ width: "100%", marginTop: 14 }} onClick={join} disabled={busy}>
            {busy ? "Please wait..." : "Join group"}
          </button>
        </Card>
      </div>

      {groups.length === 0 ? (
        <EmptyState icon="👥" title="No study groups yet" text="Create one and share the invite code with your study partner." />
      ) : (
        groups.map((group) => (
          <Card key={group.id} title={group.name} style={{ marginBottom: 14 }}>
            <div className="row between" style={{ marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
              <span className="small muted">
                Invite code: <strong style={{ letterSpacing: 1 }}>{group.invite_code}</strong> · Goal: {group.weekly_goal_hours}h per person each week
              </span>
              <div className="row" style={{ gap: 6 }}>
                {group.is_owner ? (
                  <button className="btn-ghost btn-sm" onClick={() => remove(group)}>Delete group</button>
                ) : (
                  <button className="btn-ghost btn-sm" onClick={() => leave(group)}>Leave group</button>
                )}
              </div>
            </div>
            {group.members.map((member) => {
              const ratio = group.weekly_goal_hours > 0 ? member.week_hours / group.weekly_goal_hours : 0;
              return (
                <div key={member.id} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px", marginBottom: 8 }}>
                  <div className="row between">
                    <strong style={{ fontSize: 13 }}>{member.name}</strong>
                    <span className="small muted">🔥 {member.streak} day streak · {member.week_hours}h this week</span>
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <ProgressBar value={Math.min(1, ratio)} color={ratio >= 1 ? "var(--green)" : "var(--accent)"} height={7} />
                  </div>
                </div>
              );
            })}
          </Card>
        ))
      )}
    </div>
  );
}
