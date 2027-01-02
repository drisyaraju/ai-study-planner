import { useCallback, useEffect, useRef, useState } from "react";
import { apiPost, apiPostKeepalive } from "../services/api";
import {
  CLAIM_KEY, CUSTOM_LIMITS, CUSTOM_PRESET_INDEX, MIN_AUTOSAVE_SECONDS, PRESETS, STORAGE_KEY,
  catchUp, clampMinutes, defaultState, durationsFor, normalizeState, normalizeTask,
} from "../utils/pomodoro";

let audioCtx = null;

function getAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  } catch (e) {
    return null;
  }
}

function playChime(kind) {
  const ctx = getAudio();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + 0.02;
    const notes = kind === "study" ? [880, 1108, 1318] : [1318, 987];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t = start + i * 0.22;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  } catch (e) {
    // sound is optional
  }
}

function requestNotifyPermission() {
  try {
    if (typeof Notification === "undefined") return;
    if (Notification.permission === "default") {
      const result = Notification.requestPermission();
      if (result && typeof result.catch === "function") result.catch(() => {});
    }
  } catch (e) {
    // notifications are optional
  }
}

function sendNotification(title, body) {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    // eslint-disable-next-line no-new
    new Notification(title, { body, tag: "adaptive-study-pomodoro" });
  } catch (e) {
    // notifications are optional
  }
}

function readStored() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    return normalizeState(JSON.parse(raw));
  } catch (e) {
    return defaultState();
  }
}

function writeStored(state) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    // storage may be blocked; the timer still works in memory
  }
}

function clearStored() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch (e) {
    // ignore
  }
}

function roundHours(seconds) {
  return Math.max(0.01, Math.round((seconds / 3600) * 100) / 100);
}

function sessionPayload(seconds, task) {
  const hours = roundHours(seconds);
  return {
    subject: (task && task.subject) || "General study",
    exam: (task && task.exam) || "",
    planned_hours: hours,
    completed_hours: hours,
    self_rating: 3,
    session_type: (task && task.type) || "study",
    duration_minutes: Math.max(1, Math.round(seconds / 60)),
  };
}

export default function usePomodoro({ activeTask }) {
  const [state, setState] = useState(readStored);
  const stateRef = useRef(state);
  const [notice, setNotice] = useState(null);
  const noticeTimer = useRef(null);

  const commit = useCallback((next, { persist = true } = {}) => {
    stateRef.current = next;
    if (persist) writeStored(next);
    setState(next);
  }, []);

  const dismissNotice = useCallback(() => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = null;
    setNotice(null);
  }, []);

  const showNotice = useCallback((text, tone = "info") => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice({ text, tone });
    noticeTimer.current = setTimeout(() => {
      noticeTimer.current = null;
      setNotice(null);
    }, 12000);
  }, []);

  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);

  const persistFocus = useCallback(async (seconds, task, { restoreOnError = true } = {}) => {
    if (!(seconds >= 1)) return true;
    try {
      await apiPost("/sessions", sessionPayload(seconds, task));
      return true;
    } catch (e) {
      if (restoreOnError) {
        commit({ ...stateRef.current, unsavedSeconds: stateRef.current.unsavedSeconds + seconds });
        showNotice(`Could not save your focus time: ${e.message}`, "error");
      }
      return false;
    }
  }, [commit, showNotice]);

  const handleFinished = useCallback((finished) => {
    if (finished.ended === "study") {
      playChime("study");
      sendNotification("Study block complete", "Good work. Time for a break.");
      const seconds = finished.savedSeconds;
      const task = stateRef.current.task;

      // Only one open tab saves the block and shows the alert.
      let claimed = true;
      try {
        if (window.localStorage.getItem(CLAIM_KEY) === finished.claimId) claimed = false;
        else window.localStorage.setItem(CLAIM_KEY, finished.claimId);
      } catch (e) {
        claimed = true;
      }
      if (!claimed) return;

      commit({ ...stateRef.current, unsavedSeconds: 0 });
      if (seconds >= 1) {
        const hours = roundHours(seconds);
        showNotice(`Study block complete. Saved ${hours}h of focus time. Time for a break.`);
        persistFocus(seconds, task).then((ok) => {
          if (ok) showNotice(`Study block complete. Saved ${hours}h of focus time. Time for a break.`);
        });
      } else {
        showNotice("Study block complete. Time for a break.");
      }
    } else {
      playChime("break");
      sendNotification("Break is over", "Start your next study block when you are ready.");
      showNotice("Break is over. Start your next study block when you are ready.");
    }
  }, [commit, persistFocus, showNotice]);

  const tick = useCallback(() => {
    const cur = stateRef.current;
    const { state: next, finished } = catchUp(cur, Date.now());
    if (next === cur) return;
    commit(next);
    if (finished) handleFinished(finished);
  }, [commit, handleFinished]);

  // One shared ticker for the whole app. It keeps running across page changes
  // and is re-synced when the browser tab becomes visible again.
  useEffect(() => {
    const id = setInterval(tick, 500);
    const onVisible = () => { if (document.visibilityState === "visible") tick(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", tick);
    tick();
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", tick);
    };
  }, [tick]);

  // Keep several open app tabs on the same timer state.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== STORAGE_KEY) return;
      const next = readStored();
      stateRef.current = next;
      setState(next);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Remember the task the focus time belongs to (and keep it after reload).
  useEffect(() => {
    const task = normalizeTask(activeTask);
    if (!task) return;
    const cur = stateRef.current;
    if (JSON.stringify(cur.task) === JSON.stringify(task)) return;
    commit({ ...cur, task });
  }, [activeTask, commit]);

  // Save unsaved focus time when the page is closed or reloaded mid-block.
  useEffect(() => {
    const onPageHide = () => {
      const cur = stateRef.current;
      if (cur.unsavedSeconds < MIN_AUTOSAVE_SECONDS) return;
      const seconds = cur.unsavedSeconds;
      const task = cur.task;
      stateRef.current = { ...cur, unsavedSeconds: 0 };
      writeStored(stateRef.current);
      apiPostKeepalive("/sessions", sessionPayload(seconds, task));
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, []);

  const toggle = useCallback(() => {
    const cur = stateRef.current;
    const now = Date.now();
    if (cur.running) {
      const { state: next, finished } = catchUp(cur, now);
      if (finished) {
        commit(next);
        handleFinished(finished);
        return;
      }
      commit({ ...next, running: false, endAt: null, lastTickAt: now });
      return;
    }
    getAudio();
    requestNotifyPermission();
    const d = durationsFor(cur.presetIndex, cur);
    const remaining = cur.remaining > 0 ? cur.remaining : d[cur.phase];
    commit({ ...cur, running: true, endAt: now + remaining * 1000, remaining, lastTickAt: now });
  }, [commit, handleFinished]);

  // Pause only. Used when the stopwatch starts, so the two timers never run together.
  const pause = useCallback(() => {
    const cur = stateRef.current;
    if (!cur.running) return;
    const now = Date.now();
    const { state: next, finished } = catchUp(cur, now);
    if (finished) {
      commit(next);
      handleFinished(finished);
      return;
    }
    commit({ ...next, running: false, endAt: null, lastTickAt: now });
  }, [commit, handleFinished]);

  const reset = useCallback(() => {
    const cur = stateRef.current;
    const seconds = cur.unsavedSeconds;
    const task = cur.task;
    commit({
      ...defaultState(),
      presetIndex: cur.presetIndex,
      customStudy: cur.customStudy,
      customShortBreak: cur.customShortBreak,
      task: cur.task,
      lastTickAt: Date.now(),
    });
    if (seconds >= MIN_AUTOSAVE_SECONDS) {
      showNotice(`Saved ${roundHours(seconds)}h of focus time.`);
      persistFocus(seconds, task);
    }
  }, [commit, persistFocus, showNotice]);

  const switchPreset = useCallback((index) => {
    if (!PRESETS[index]) return;
    const cur = stateRef.current;
    const seconds = cur.unsavedSeconds;
    const task = cur.task;
    const d = durationsFor(index, cur);
    commit({
      ...defaultState(),
      presetIndex: index,
      customStudy: cur.customStudy,
      customShortBreak: cur.customShortBreak,
      task: cur.task,
      remaining: d.study,
      lastTickAt: Date.now(),
    });
    if (seconds >= MIN_AUTOSAVE_SECONDS) {
      showNotice(`Saved ${roundHours(seconds)}h of focus time.`);
      persistFocus(seconds, task);
    }
  }, [commit, persistFocus, showNotice]);

  // Set the Custom preset lengths (minutes). If the timer has not started its
  // first block yet, the new length shows on the clock right away.
  const setCustom = useCallback((study, shortBreak) => {
    const cur = stateRef.current;
    const next = {
      ...cur,
      customStudy: clampMinutes(study, ...CUSTOM_LIMITS.study, cur.customStudy),
      customShortBreak: clampMinutes(shortBreak, ...CUSTOM_LIMITS.shortBreak, cur.customShortBreak),
    };
    const d = durationsFor(cur.presetIndex, next);
    if (cur.presetIndex === CUSTOM_PRESET_INDEX && !cur.running && cur.focusSeconds < 1 && cur.phase === "study") {
      next.remaining = d.study;
    }
    commit(next);
  }, [commit]);

  // Called after a manual "Complete & log session" so the same time is not saved twice.
  const markLogged = useCallback(() => {
    const cur = stateRef.current;
    commit({ ...cur, focusSeconds: 0, unsavedSeconds: 0, task: null });
  }, [commit]);

  // Called on logout: save any unsaved focus time, then stop and clear the timer.
  const stopAndSave = useCallback(() => {
    const cur = stateRef.current;
    const seconds = cur.unsavedSeconds;
    const task = cur.task;
    stateRef.current = defaultState();
    clearStored();
    setState(defaultState());
    if (seconds >= MIN_AUTOSAVE_SECONDS) {
      persistFocus(seconds, task, { restoreOnError: false });
    }
  }, [persistFocus]);

  const preset = PRESETS[state.presetIndex] || PRESETS[0];
  const durations = durationsFor(state.presetIndex, state);
  const timeLeft = state.remaining;
  const progress = Math.max(0, Math.min(1, 1 - timeLeft / durations[state.phase]));
  const started = state.running || timeLeft < durations[state.phase] || state.focusSeconds > 0;

  return {
    state,
    preset,
    durations,
    timeLeft,
    running: state.running,
    phase: state.phase,
    completedBlocks: state.completedBlocks,
    focusSeconds: state.focusSeconds,
    progress,
    started,
    toggle,
    pause,
    reset,
    switchPreset,
    setCustom,
    markLogged,
    stopAndSave,
    notice,
    dismissNotice,
  };
}
