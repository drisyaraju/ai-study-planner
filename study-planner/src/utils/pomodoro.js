// Pure Pomodoro timer helpers. All time math uses wall-clock timestamps so the
// timer stays correct when the page is in the background or reloaded.

export const PRESETS = [
  { label: "Classic", study: 25, shortBreak: 5, longBreak: 15 },
  { label: "Short", study: 15, shortBreak: 3, longBreak: 10 },
  { label: "Deep Work", study: 50, shortBreak: 10, longBreak: 20 },
  { label: "Custom", study: 30, shortBreak: 5, longBreak: 15 },
];

// Index of the Custom preset in PRESETS.
export const CUSTOM_PRESET_INDEX = PRESETS.length - 1;
export const CUSTOM_LIMITS = { study: [1, 180], shortBreak: [1, 60] };

export const STORAGE_KEY = "adaptive_study_pomodoro";
export const CLAIM_KEY = "adaptive_study_pomodoro_claim";
// Focus time below this many seconds is not saved on its own.
export const MIN_AUTOSAVE_SECONDS = 60;

export function clampMinutes(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// `custom` holds the Custom preset lengths in minutes: { customStudy, customShortBreak }.
export function durationsFor(presetIndex, custom) {
  const p = PRESETS[presetIndex] || PRESETS[0];
  if (presetIndex === CUSTOM_PRESET_INDEX) {
    const def = PRESETS[CUSTOM_PRESET_INDEX];
    const studyMin = clampMinutes(custom && custom.customStudy, ...CUSTOM_LIMITS.study, def.study);
    const shortMin = clampMinutes(custom && custom.customShortBreak, ...CUSTOM_LIMITS.shortBreak, def.shortBreak);
    return {
      study: studyMin * 60,
      shortBreak: shortMin * 60,
      longBreak: Math.min(60, shortMin * 3) * 60,
    };
  }
  return { study: p.study * 60, shortBreak: p.shortBreak * 60, longBreak: p.longBreak * 60 };
}

export function defaultState() {
  return {
    presetIndex: 0,
    phase: "study",
    running: false,
    endAt: null,
    remaining: PRESETS[0].study * 60,
    lastTickAt: 0,
    completedBlocks: 0,
    focusSeconds: 0,
    unsavedSeconds: 0,
    customStudy: PRESETS[CUSTOM_PRESET_INDEX].study,
    customShortBreak: PRESETS[CUSTOM_PRESET_INDEX].shortBreak,
    task: null,
  };
}

export function normalizeTask(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    subject: String(raw.subject || ""),
    exam: String(raw.exam || ""),
    hours: Number(raw.hours) || 0,
    type: raw.type === "revision" ? "revision" : "study",
  };
}

export function normalizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== "object") return base;
  const num = (v, fallback) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback);
  const presetIndex = Number.isInteger(raw.presetIndex) && PRESETS[raw.presetIndex] ? raw.presetIndex : 0;
  const customStudy = clampMinutes(raw.customStudy, ...CUSTOM_LIMITS.study, PRESETS[CUSTOM_PRESET_INDEX].study);
  const customShortBreak = clampMinutes(raw.customShortBreak, ...CUSTOM_LIMITS.shortBreak, PRESETS[CUSTOM_PRESET_INDEX].shortBreak);
  const d = durationsFor(presetIndex, { customStudy, customShortBreak });
  const phase = ["study", "shortBreak", "longBreak"].includes(raw.phase) ? raw.phase : "study";
  const endAt = typeof raw.endAt === "number" && Number.isFinite(raw.endAt) ? raw.endAt : null;
  const running = Boolean(raw.running) && endAt !== null;
  const remaining = Math.min(d[phase], num(raw.remaining, d[phase]));
  const focusSeconds = num(raw.focusSeconds, 0);
  return {
    presetIndex,
    phase,
    running,
    endAt: running ? endAt : null,
    remaining,
    lastTickAt: num(raw.lastTickAt, 0),
    completedBlocks: Math.floor(num(raw.completedBlocks, 0)),
    focusSeconds,
    unsavedSeconds: Math.min(num(raw.unsavedSeconds, 0), focusSeconds),
    customStudy,
    customShortBreak,
    task: normalizeTask(raw.task),
  };
}

export function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60).toString().padStart(2, "0");
  const s = (safe % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

/**
 * Advance a timer state to `now`.
 * Returns { state, finished }.
 *  - `state` is the same object when nothing changed (timer paused).
 *  - `finished` is null, or { ended, nextPhase, savedSeconds, completedBlocks, claimId }
 *    when a phase reached zero. The next phase is ready but not running.
 */
export function catchUp(state, now) {
  if (!state.running || state.endAt === null) return { state, finished: null };

  const from = state.lastTickAt > 0 && state.lastTickAt <= now ? state.lastTickAt : Math.min(now, state.endAt);
  const until = Math.min(now, state.endAt);
  const elapsedSec = Math.max(0, until - from) / 1000;

  let focusSeconds = state.focusSeconds;
  let unsavedSeconds = state.unsavedSeconds;
  let completedBlocks = state.completedBlocks;

  if (state.phase === "study") {
    focusSeconds += elapsedSec;
    unsavedSeconds += elapsedSec;
  }

  const leftMs = state.endAt - now;
  if (leftMs > 0) {
    return {
      state: {
        ...state,
        lastTickAt: now,
        remaining: Math.ceil(leftMs / 1000),
        focusSeconds,
        unsavedSeconds,
      },
      finished: null,
    };
  }

  const ended = state.phase;
  const d = durationsFor(state.presetIndex, state);
  const savedSeconds = ended === "study" ? unsavedSeconds : 0;
  if (ended === "study") completedBlocks += 1;
  const nextPhase = ended === "study"
    ? (completedBlocks % 4 === 0 ? "longBreak" : "shortBreak")
    : "study";

  return {
    state: {
      ...state,
      phase: nextPhase,
      running: false,
      endAt: null,
      remaining: d[nextPhase],
      lastTickAt: now,
      focusSeconds,
      unsavedSeconds,
      completedBlocks,
    },
    finished: {
      ended,
      nextPhase,
      savedSeconds,
      completedBlocks,
      claimId: `${state.endAt}`,
    },
  };
}
