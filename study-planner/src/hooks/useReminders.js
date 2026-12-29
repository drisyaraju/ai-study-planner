import { useCallback, useEffect, useRef, useState } from "react";
import { apiGet, apiPost } from "../services/api";

const POLL_MS = 60000;
const SHOW_MS = 30000;

// Polls the server for due reminders while the app is open and shows them as
// in-app messages and browser notifications.
export default function useReminders({ enabled }) {
  const [notices, setNotices] = useState([]);
  const timersRef = useRef([]);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const dismiss = useCallback((id) => {
    setNotices((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const act = useCallback(async (id, key, path, body) => {
    setNotices((prev) => prev.filter((n) => n.id !== id));
    if (!key) return;
    try {
      await apiPost(path, body);
    } catch (e) {
      // the next poll will show the reminder again if the action failed
    }
  }, []);

  const snooze = useCallback(
    (id, key, minutes = 10) => act(id, key, "/reminders/snooze", { key, minutes }),
    [act]
  );

  const done = useCallback(
    (id, key) => act(id, key, "/reminders/done", { key }),
    [act]
  );

  useEffect(() => () => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;

    const poll = async () => {
      if (cancelled || !enabledRef.current) return;
      try {
        const result = await apiGet("/reminders/due");
        if (cancelled) return;
        const list = result.reminders || [];
        if (!list.length) return;
        const stamp = Date.now();
        const fresh = list.map((r, i) => ({
          id: `${r.key}:${stamp}:${i}`,
          key: r.key,
          title: r.title,
          body: r.body,
        }));
        setNotices((prev) => [...prev, ...fresh]);
        fresh.forEach((n) => {
          try {
            if (typeof Notification !== "undefined" && Notification.permission === "granted") {
              // eslint-disable-next-line no-new
              new Notification(n.title, { body: n.body, tag: n.key });
            }
          } catch (e) {
            // browser notification is optional
          }
          const timer = setTimeout(() => {
            setNotices((prev) => prev.filter((x) => x.id !== n.id));
          }, SHOW_MS);
          timersRef.current.push(timer);
        });
      } catch (e) {
        // try again on the next poll
      }
    };

    poll();
    const id = setInterval(poll, POLL_MS);
    const onFocus = () => poll();
    const onVisible = () => { if (document.visibilityState === "visible") poll(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled]);

  return { notices, dismiss, snooze, done };
}
