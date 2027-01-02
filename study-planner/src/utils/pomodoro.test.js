import { CUSTOM_PRESET_INDEX, catchUp, defaultState, durationsFor, formatClock, normalizeState } from "./pomodoro";

function runningState(now, phase = "study", presetIndex = 0) {
  const d = durationsFor(presetIndex);
  return {
    ...defaultState(),
    presetIndex,
    phase,
    running: true,
    remaining: d[phase],
    endAt: now + d[phase] * 1000,
    lastTickAt: now,
  };
}

test("running study phase adds focus time and reduces remaining", () => {
  const now = 1_000_000;
  const start = runningState(now);
  const { state, finished } = catchUp(start, now + 10_000);
  expect(finished).toBeNull();
  expect(state.running).toBe(true);
  expect(state.focusSeconds).toBe(10);
  expect(state.unsavedSeconds).toBe(10);
  expect(state.remaining).toBe(25 * 60 - 10);
});

test("paused timer does not change", () => {
  const start = { ...defaultState(), remaining: 300 };
  const result = catchUp(start, Date.now());
  expect(result.state).toBe(start);
  expect(result.finished).toBeNull();
});

test("study block end switches to short break and reports focus time to save", () => {
  const now = 1_000_000;
  const start = runningState(now);
  const { state, finished } = catchUp(start, now + 25 * 60 * 1000 + 500);
  expect(finished).not.toBeNull();
  expect(finished.ended).toBe("study");
  expect(finished.nextPhase).toBe("shortBreak");
  expect(finished.savedSeconds).toBe(25 * 60);
  expect(finished.completedBlocks).toBe(1);
  expect(state.running).toBe(false);
  expect(state.phase).toBe("shortBreak");
  expect(state.remaining).toBe(5 * 60);
  expect(state.focusSeconds).toBe(25 * 60);
});

test("the fourth study block goes to a long break", () => {
  const now = 1_000_000;
  const start = { ...runningState(now), completedBlocks: 3 };
  const { state, finished } = catchUp(start, now + 25 * 60 * 1000);
  expect(finished.nextPhase).toBe("longBreak");
  expect(state.phase).toBe("longBreak");
  expect(state.remaining).toBe(15 * 60);
});

test("break end returns to study without reporting saved time", () => {
  const now = 1_000_000;
  const start = runningState(now, "shortBreak");
  const { state, finished } = catchUp(start, now + 5 * 60 * 1000 + 1);
  expect(finished.ended).toBe("shortBreak");
  expect(finished.nextPhase).toBe("study");
  expect(finished.savedSeconds).toBe(0);
  expect(state.phase).toBe("study");
  expect(state.running).toBe(false);
  expect(state.remaining).toBe(25 * 60);
});

test("time while the tab was hidden is counted up to the block end only", () => {
  const now = 1_000_000;
  const start = runningState(now);
  const { state, finished } = catchUp(start, now + 3 * 60 * 60 * 1000);
  expect(finished.savedSeconds).toBe(25 * 60);
  expect(state.focusSeconds).toBe(25 * 60);
});

test("normalizeState repairs bad values and keeps the task", () => {
  const state = normalizeState({
    presetIndex: 9, phase: "nope", running: true, endAt: null, remaining: -5,
    focusSeconds: 100, unsavedSeconds: 500, task: { subject: "Math", hours: "2" },
  });
  expect(state.presetIndex).toBe(0);
  expect(state.phase).toBe("study");
  expect(state.running).toBe(false);
  expect(state.remaining).toBe(25 * 60);
  expect(state.unsavedSeconds).toBe(100);
  expect(state.task.subject).toBe("Math");
  expect(state.task.type).toBe("study");
});

test("formatClock pads minutes and seconds", () => {
  expect(formatClock(0)).toBe("00:00");
  expect(formatClock(65)).toBe("01:05");
  expect(formatClock(25 * 60)).toBe("25:00");
});

test("custom preset uses the user's focus and break minutes", () => {
  expect(durationsFor(CUSTOM_PRESET_INDEX, { customStudy: 40, customShortBreak: 8 })).toEqual({
    study: 40 * 60, shortBreak: 8 * 60, longBreak: 24 * 60,
  });
  // Values outside the limits are clamped.
  expect(durationsFor(CUSTOM_PRESET_INDEX, { customStudy: 999, customShortBreak: 0 })).toEqual({
    study: 180 * 60, shortBreak: 1 * 60, longBreak: 3 * 60,
  });
  // Other presets ignore the custom values.
  expect(durationsFor(0, { customStudy: 40, customShortBreak: 8 })).toEqual({
    study: 25 * 60, shortBreak: 5 * 60, longBreak: 15 * 60,
  });
});

test("normalizeState keeps valid custom lengths", () => {
  const state = normalizeState({ presetIndex: CUSTOM_PRESET_INDEX, customStudy: 45, customShortBreak: 10 });
  expect(state.presetIndex).toBe(CUSTOM_PRESET_INDEX);
  expect(state.customStudy).toBe(45);
  expect(state.customShortBreak).toBe(10);
  expect(state.remaining).toBe(45 * 60);
});
