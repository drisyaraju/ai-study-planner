import { useCallback, useEffect, useState } from "react";

// Stopwatch state lives in App so the header chip can show it on every page.
// All time math uses wall-clock timestamps so the count stays correct when the
// page is in the background or reloaded.

const STOPWATCH_KEY = "adaptive_study_stopwatch";

function readStopwatch() {
  try {
    const raw = window.localStorage.getItem(STOPWATCH_KEY);
    if (!raw) return { running: false, startedAt: 0, elapsed: 0 };
    const data = JSON.parse(raw);
    const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
    const running = Boolean(data.running) && num(data.startedAt) > 0;
    return { running, startedAt: running ? data.startedAt : 0, elapsed: num(data.elapsed) };
  } catch (e) {
    return { running: false, startedAt: 0, elapsed: 0 };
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

export default function useStopwatch() {
  const [sw, setSw] = useState(readStopwatch);
  const [now, setNow] = useState(() => Date.now());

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

  const elapsed = sw.running ? sw.elapsed + Math.max(0, (now - sw.startedAt) / 1000) : sw.elapsed;

  const toggle = useCallback(() => {
    const current = Date.now();
    const cur = readStopwatch();
    const total = cur.running ? cur.elapsed + Math.max(0, (current - cur.startedAt) / 1000) : cur.elapsed;
    if (cur.running) update({ running: false, startedAt: 0, elapsed: total });
    else update({ running: true, startedAt: current, elapsed: total });
  }, [update]);

  const reset = useCallback(() => update({ running: false, startedAt: 0, elapsed: 0 }), [update]);

  const wholeElapsed = Math.floor(elapsed);
  return { running: sw.running, elapsed: wholeElapsed, started: sw.running || wholeElapsed > 0, toggle, reset };
}
