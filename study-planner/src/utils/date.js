// Local-date helpers. Never use toISOString() for calendar dates:
// it converts local time to UTC and can shift the day.

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function toLocalDateStr(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayStr() {
  return toLocalDateStr(new Date());
}

export function parseLocalDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function addDays(iso, days) {
  const date = parseLocalDate(iso);
  date.setDate(date.getDate() + days);
  return toLocalDateStr(date);
}

export function daysBetween(fromIso, toIso) {
  const from = parseLocalDate(fromIso);
  const to = parseLocalDate(toIso);
  return Math.round((to - from) / 86400000);
}

export function weekdayIndex(iso) {
  // Monday = 0 ... Sunday = 6
  return (parseLocalDate(iso).getDay() + 6) % 7;
}

export function formatDate(iso, options = { month: "short", day: "numeric" }) {
  return parseLocalDate(iso).toLocaleDateString("en-GB", options);
}

export function formatLongDate(iso) {
  return formatDate(iso, { weekday: "long", month: "long", day: "numeric" });
}

export function monthMatrix(year, month) {
  // Returns weeks starting on Monday; empty strings for padding days.
  const first = new Date(year, month, 1);
  const startOffset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push(toLocalDateStr(new Date(year, month, day)));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
