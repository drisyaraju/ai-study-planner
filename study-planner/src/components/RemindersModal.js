import { useCallback, useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "../services/api";
import {
  getExistingSubscription, getPushConfig, pushSupported, subscribeToPush, unsubscribeFromPush,
} from "../services/push";
import { Loader, ErrorAlert } from "./ui";

const LEAD_OPTIONS = [
  { value: 5, label: "5 minutes before" },
  { value: 10, label: "10 minutes before" },
  { value: 15, label: "15 minutes before" },
  { value: 30, label: "30 minutes before" },
  { value: 60, label: "1 hour before" },
];

function permissionLabel() {
  if (typeof Notification === "undefined") return "unsupported";
  return Notification.permission;
}

export default function RemindersModal({ user, onClose, onSaved }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [form, setForm] = useState(null);
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [pushConfigured, setPushConfigured] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [devices, setDevices] = useState([]);
  const [emailAddress, setEmailAddress] = useState(user?.email || "");
  const [permission, setPermission] = useState(permissionLabel);

  const loadDevices = useCallback(async () => {
    try {
      const res = await apiGet("/push/subscriptions");
      setDevices(res.subscriptions || []);
    } catch (e) {
      setDevices([]);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiGet("/reminders/settings");
      setForm(res.settings);
      setEmailConfigured(Boolean(res.email_configured));
      setPushConfigured(Boolean(res.push_configured));
      setEmailAddress(res.email_address || user?.email || "");
      setPermission(permissionLabel());
      if (pushSupported()) {
        try {
          setSubscribed(Boolean(await getExistingSubscription()));
        } catch (e) {
          setSubscribed(false);
        }
      }
      loadDevices();
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [user, loadDevices]);

  const removeDevice = async (id) => {
    try {
      await apiDelete(`/push/subscriptions/${id}`);
      setMessage("Saved device removed.");
      loadDevices();
    } catch (e) {
      setError(e.message);
    }
  };

  useEffect(() => { load(); }, [load]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      // Ask for browser permission first, while the click still counts as a user action.
      if (form.browser_enabled && typeof Notification !== "undefined" && Notification.permission === "default") {
        try {
          await Notification.requestPermission();
        } catch (e) {
          // permission dialog is optional
        }
      }
      const res = await apiPut("/reminders/settings", form);
      setForm(res.settings);
      setEmailConfigured(Boolean(res.email_configured));
      setPushConfigured(Boolean(res.push_configured));
      onSaved(res.settings);

      let note = "Reminder settings saved.";
      if (res.settings.browser_enabled) {
        if (!pushSupported()) {
          setSubscribed(false);
          note = "Saved. This browser cannot use Web Push, so reminders show inside the app only while it is open.";
        } else if (Notification.permission !== "granted") {
          setSubscribed(false);
          note = "Saved. Your browser does not allow notifications, so reminders show inside the app only while it is open.";
        } else if (!res.push_configured) {
          setSubscribed(false);
          note = "Saved. Reminders show inside the app. Web Push needs VAPID keys on the server to arrive while the app is closed.";
        } else {
          try {
            const config = await getPushConfig();
            await subscribeToPush(config.publicKey);
            setSubscribed(true);
            note = "Saved. Push reminders are on for this browser. Reminders arrive even when AdaptiveStudy is closed.";
          } catch (e) {
            setSubscribed(false);
            note = `Saved. Reminders show inside the app, but Web Push could not be turned on: ${e.message}`;
          }
        }
      } else {
        try {
          await unsubscribeFromPush();
        } catch (e) {
          // ignore
        }
        setSubscribed(false);
      }
      setPermission(permissionLabel());
      setMessage(note);
      loadDevices();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    setError("");
    setMessage("");
    try {
      const res = await apiPost("/reminders/test-email");
      setMessage(res.message || "Test email sent.");
    } catch (e) {
      setError(e.message);
    } finally {
      setTesting(false);
    }
  };

  const sendTestPush = async () => {
    setTestingPush(true);
    setError("");
    setMessage("");
    try {
      const res = await apiPost("/push/test");
      setMessage(res.message || "Test notification sent.");
    } catch (e) {
      setError(e.message);
    } finally {
      setTestingPush(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal fade-in" onClick={(e) => e.stopPropagation()}>
        <div className="eyebrow" style={{ marginBottom: 8 }}>Reminders</div>
        <h3 className="mono-title" style={{ fontSize: 22, marginBottom: 8 }}>Remind me about...</h3>
        <p className="small muted" style={{ marginTop: 0, marginBottom: 16 }}>
          Choose how AdaptiveStudy should remind you. All reminders are optional.
        </p>
        <ErrorAlert message={error} />
        {message && <div className="alert alert-success">{message}</div>}

        {loading ? <Loader label="Loading reminder settings..." /> : form && (
          <>
            <label className={`rem-option ${form.browser_enabled ? "on" : ""}`}>
              <input
                type="checkbox"
                checked={form.browser_enabled}
                onChange={(e) => set("browser_enabled", e.target.checked)}
              />
              <span className="rem-option-text">
                <strong>Browser reminders</strong>
                <span className="small muted">
                  Show a notification in this browser. With Web Push turned on, reminders arrive even when the app is closed.
                </span>
              </span>
            </label>
            {form.browser_enabled && subscribed && pushConfigured && (
              <div className="rem-note">
                Push reminders are on for this browser. They arrive even when AdaptiveStudy is closed.
                <div style={{ marginTop: 8 }}>
                  <button className="btn-ghost btn-sm" onClick={sendTestPush} disabled={testingPush}>
                    {testingPush ? "Sending..." : "Send test notification"}
                  </button>
                </div>
              </div>
            )}
            {form.browser_enabled && !pushConfigured && (
              <div className="rem-note warn">
                Web Push is not set up on the server yet. Add <strong>VAPID_PUBLIC_KEY</strong> and{" "}
                <strong>VAPID_PRIVATE_KEY</strong> to the backend .env file, then restart the backend, to get reminders
                while the app is closed. Reminders still show inside the app while it is open.
              </div>
            )}
            {form.browser_enabled && permission === "denied" && (
              <div className="rem-note warn">
                Notifications are blocked for this site in your browser. Reminders will still show inside the app while
                it is open. Allow notifications in the browser site settings to get reminders while the app is closed.
              </div>
            )}
            {form.browser_enabled && permission === "unsupported" && (
              <div className="rem-note warn">
                This browser does not support notifications. Reminders will show inside the app only.
              </div>
            )}

            <label className={`rem-option ${form.email_enabled ? "on" : ""} ${emailConfigured ? "" : "disabled"}`}>
              <input
                type="checkbox"
                checked={form.email_enabled}
                disabled={!emailConfigured}
                onChange={(e) => set("email_enabled", e.target.checked)}
              />
              <span className="rem-option-text">
                <strong>Email reminders</strong>
                <span className="small muted">Send reminders to {emailAddress}.</span>
              </span>
            </label>
            {!emailConfigured && (
              <div className="rem-note warn">
                Email is not set up on the server yet. Add <strong>RESEND_API_KEY</strong> to the backend .env file, then
                restart the backend. You can still use browser reminders now.
              </div>
            )}
            {emailConfigured && (
              <div style={{ marginBottom: 12 }}>
                <button className="btn-ghost btn-sm" onClick={sendTest} disabled={testing || !form.email_enabled}>
                  {testing ? "Sending..." : "Send test email"}
                </button>
                {!form.email_enabled && (
                  <span className="small muted" style={{ marginLeft: 8 }}>Turn on email reminders to test.</span>
                )}
              </div>
            )}

            <div className="grid grid-2" style={{ gap: 12 }}>
              <div>
                <div className="field-label">Quiet from (optional)</div>
                <input
                  style={{ width: "100%" }}
                  type="time"
                  value={form.quiet_start || ""}
                  onChange={(e) => set("quiet_start", e.target.value)}
                />
              </div>
              <div>
                <div className="field-label">Quiet until (optional)</div>
                <input
                  style={{ width: "100%" }}
                  type="time"
                  value={form.quiet_end || ""}
                  onChange={(e) => set("quiet_end", e.target.value)}
                />
                <div className="small muted" style={{ marginTop: 4 }}>No reminders during quiet hours.</div>
              </div>
            </div>

            <div className="grid grid-2" style={{ gap: 12, marginTop: 12 }}>
              <div>
                <div className="field-label">Timed task reminder</div>
                <select
                  style={{ width: "100%" }}
                  value={form.lead_minutes}
                  onChange={(e) => set("lead_minutes", Number(e.target.value))}>
                  {LEAD_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                  {!LEAD_OPTIONS.some((o) => o.value === form.lead_minutes) && (
                    <option value={form.lead_minutes}>{form.lead_minutes} minutes before</option>
                  )}
                </select>
                <div className="small muted" style={{ marginTop: 4 }}>For calendar tasks with a start time.</div>
              </div>
              <div>
                <div className="field-label">Daily reminder time</div>
                <input
                  style={{ width: "100%" }}
                  type="time"
                  value={form.daily_time}
                  onChange={(e) => set("daily_time", e.target.value)}
                />
                <div className="small muted" style={{ marginTop: 4 }}>For tasks due, project deadlines, today's plan and exams.</div>
              </div>
            </div>

            <ul className="rem-rules">
              <li>Timed tasks: a reminder before the task starts.</li>
              <li>Tasks due today or overdue, project to-dos due today or overdue.</li>
              <li>Projects due today or tomorrow, counting open to-dos.</li>
              <li>Today's study plan and each revision review, at the daily time.</li>
              <li>Exams that are tomorrow, at the daily time.</li>
              <li>Quiet hours pause every reminder until the window ends.</li>
            </ul>

            {devices.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div className="field-label">This account's push devices</div>
                {devices.map((device) => (
                  <div key={device.id} className="row between" style={{ borderBottom: "1px solid var(--border)", padding: "6px 0" }}>
                    <span className="small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "75%" }}>
                      {device.user_agent || "Unknown device"}
                    </span>
                    <button className="btn-ghost btn-sm" onClick={() => removeDevice(device.id)}>Remove</button>
                  </div>
                ))}
              </div>
            )}

            <div className="row" style={{ marginTop: 18 }}>
              <button className="btn-ghost" style={{ flex: 1 }} onClick={onClose} disabled={saving}>Close</button>
              <button className="btn" style={{ flex: 2 }} onClick={save} disabled={saving}>
                {saving ? "Saving..." : "Save settings"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
