import { useCallback, useEffect, useRef, useState } from "react";
import { apiPost, apiPostKeepalive } from "../services/api";
import { MIN_AUTOSAVE_SECONDS } from "../utils/pomodoro";

// Stopwatch state lives in App so the header chip can show it on every page.
// All time math uses wall-clock timestamps so the count stays correct when the
// page is in the background or reloaded.

const STOPWATCH_KEY = "adaptive_study_stopwatch";

function defaultStopwatch() {
  return { running: false, startedAt: 0, elapsed: 0, syncedSeconds: 0, laps: [], task: null };
}

function normalizeTask(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    subject: String(raw.subject || ""),
    exam: String(raw.exam || ""),
    hours: Number(raw.hours) || 0,
    type: raw.type === "revision" ? "revision" : "study",
  };
}

function readStopwatch() {
  const base = defaultStopwatch();
  try {
    const raw = window.localStorage.getItem(STOPWATCH_KEY);
    if (!raw) return base;
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return base;
    const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
    const running = Boolean(data.running) && num(data.startedAt) > 0;
    const elapsed = num(data.elapsed);
    const laps = Array.isArray(data.laps)
      ? data.laps.filter((v) => typeof v === "number" && Number.isFinite(v) && v > 0).sort((a, b) => a - b)
      : [];
    return {
      running,
      startedAt: running ? data.startedAt : 0,
      elapsed,
      syncedSeconds: Math.min(num(data.syncedSeconds), elapsed),
      laps,
      task: normalizeTask(data.task),
    };
  } catch (e) {
    return base;
  }
}

function writeStopwatch(sw) {
  try {
    window.localStorage.setItem(STOPWATCH_KEY, JSON.stringify(sw));
  } catch (e) {
    // storage may be blocked; the stopwatch still works in memory
  }
}

export function formatStopwatch(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60).toString().padStart(2, "0");
  const s = (safe % 60).toString().padStart(2, "0");
  return h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;
}

function autoPayload(seconds, task) {
  return {
    seconds: Math.max(1, Math.round(seconds)),
    subject: (task && task.subject) || "General study",
    exam: (task && task.exam) || "",
    session_type: (task && task.type) || "study",
  };
}

// Total seconds counted so far, including the current run.
function totalFor(sw, now) {
  return sw.running ? sw.elapsed + Math.max(0, (now - sw.startedAt) / 1000) : sw.elapsed;
}

export default function useStopwatch({ activeTask } = {}) {
  const [sw, setSw] = useState(readStopwatch);
  const [now, setNow] = useState(() => Date.now());
  const savingRef = useRef(false);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    const onVisible = () => { if (document.visibilityState === "visible") setNow(Date.now()); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  // Keep several open app tabs on the same stopwatch state.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== STOPWATCH_KEY) return;
      setSw(readStopwatch());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const update = useCallback((next) => {
    writeStopwatch(next);
    setSw(next);
  }, []);

  // Remember the task the focus time belongs to (and keep it after reload).
  useEffect(() => {
    const task = normalizeTask(activeTask);
    if (!task) return;
    const cur = readStopwatch();
    if (JSON.stringify(cur.task) === JSON.stringify(task)) return;
    update({ ...cur, task });
  }, [activeTask, update]);

  const elapsed = totalFor(sw, now);

  // Save the new seconds since the last save to one auto-saved session today.
  const saveDelta = useCallback(async (seconds) => {
    if (savingRef.current) return;
    const cur = readStopwatch();
    const delta = Math.floor(seconds);
    if (delta < 1) return;
    savingRef.current = true;
    const before = cur.syncedSeconds;
    update({ ...cur, syncedSeconds: before + delta });
    try {
      await apiPost("/sessions/autosave", autoPayload(delta, cur.task));
    } catch (e) {
      // Put the time back as unsaved so the next tick tries again.
      const latest = readStopwatch();
      update({ ...latest, syncedSeconds: Math.min(latest.syncedSeconds, before) });
    } finally {
      savingRef.current = false;
    }
  }, [update]);

  // Auto-save every minute while the stopwatch runs, so long runs are safe.
  useEffect(() => {
    if (!sw.running) return;
    const unsaved = Math.floor(elapsed) - sw.syncedSeconds;
    if (unsaved >= MIN_AUTOSAVE_SECONDS) saveDelta(unsaved);
  }, [elapsed, sw.running, sw.syncedSeconds, saveDelta]);

  // Save unsaved time when the page closes or reloads mid-run.
  useEffect(() => {
    const onPageHide = () => {
      const cur = readStopwatch();
      if (!cur.running) return;
      const total = totalFor(cur, Date.now());
      const unsaved = Math.floor(total - cur.syncedSeconds);
      if (unsaved < MIN_AUTOSAVE_SECONDS) return;
      writeStopwatch({ ...cur, syncedSeconds: cur.syncedSeconds + unsaved });
      apiPostKeepalive("/sessions/autosave", autoPayload(unsaved, cur.task));
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, []);

  const toggle = useCallback(() => {
    const current = Date.now();
    const cur = readStopwatch();
    const total = totalFor(cur, current);
    if (cur.running) update({ ...cur, running: false, startedAt: 0, elapsed: total });
    else update({ ...cur, running: true, startedAt: current, elapsed: total });
  }, [update]);

  // Pause only. Used when the Pomodoro timer starts, so the two never run together.
  const pause = useCallback(() => {
    const current = Date.now();
    const cur = readStopwatch();
    if (!cur.running) return;
    update({ ...cur, running: false, startedAt: 0, elapsed: totalFor(cur, current) });
  }, [update]);

  // Mark a lap at the current time without stopping the stopwatch.
  const lap = useCallback(() => {
    const current = Date.now();
    const cur = readStopwatch();
    const total = Math.floor(totalFor(cur, current));
    const last = cur.laps.length ? cur.laps[cur.laps.length - 1] : 0;
    if (total - last < 1) return;
    update({
      ...cur,
      running: cur.running,
      startedAt: cur.running ? current : 0,
      elapsed: cur.running ? totalFor(cur, current) : cur.elapsed,
      laps: [...cur.laps, total],
    });
  }, [update]);

  const reset = useCallback(() => {
    const cur = readStopwatch();
    update({ ...defaultStopwatch(), task: cur.task });
  }, [update]);

  // Called on logout: save unsaved time, then stop and clear the stopwatch.
  const stopAndSave = useCallback(() => {
    const cur = readStopwatch();
    if (cur.running) {
      const unsaved = Math.floor(totalFor(cur, Date.now()) - cur.syncedSeconds);
      if (unsaved >= MIN_AUTOSAVE_SECONDS) {
        apiPostKeepalive("/sessions/autosave", autoPayload(unsaved, cur.task));
      }
    }
    update(defaultStopwatch());
  }, [update]);

  const wholeElapsed = Math.floor(elapsed);
  return {
    running: sw.running,
    elapsed: wholeElapsed,
    started: sw.running || wholeElapsed > 0 || sw.laps.length > 0,
    laps: sw.laps,
    syncedSeconds: sw.syncedSeconds,
    toggle,
    pause,
    lap,
    reset,
    stopAndSave,
  };
}
