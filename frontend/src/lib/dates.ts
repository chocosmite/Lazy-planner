export const MINUTES_PER_DAY = 1440;
export const HORIZON_MINUTES = 7 * MINUTES_PER_DAY;

/** Monday of the week containing `date` (local time), as YYYY-MM-DD. */
export function toMonday(date: Date): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0 = Sunday
  d.setDate(d.getDate() - (day === 0 ? 6 : day));
  return toDateString(d);
}

export function toDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** The day after today (local clock): the planning window opens here. */
export function tomorrowString(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return toDateString(d);
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Weekday name of the day that is `minutes` after the start of the plan (which may begin on any weekday). */
export function weekdayAt(weekStart: string, minutes: number): string {
  const d = parseDateOnly(weekStart);
  d.setDate(d.getDate() + Math.min(6, Math.max(0, Math.floor(minutes / MINUTES_PER_DAY))));
  return WEEKDAYS[d.getDay()];
}

export function todayString(): string {
  return toDateString(new Date());
}

export function parseDateOnly(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function addDays(isoDate: string, days: number): string {
  const d = parseDateOnly(isoDate);
  d.setDate(d.getDate() + days);
  return toDateString(d);
}

export function formatLong(isoDate: string): string {
  return parseDateOnly(isoDate).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

export function formatShort(isoDate: string): string {
  return parseDateOnly(isoDate).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatTime(minutes: number): string {
  const clamped = Math.max(0, Math.min(HORIZON_MINUTES, minutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${ampm}`;
}

export function formatTimeShort(minutes: number): string {
  const clamped = Math.max(0, Math.min(HORIZON_MINUTES - 1, minutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, "0")}m`;
}

/**
 * Converts "YYYY-MM-DDTHH:mm" to minutes from week start (Monday 00:00).
 * Returns null when the string is malformed or falls outside the 7-day horizon.
 */
export function datetimeToMinutes(weekStart: string, value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const start = parseDateOnly(weekStart);
  const target = new Date(y, mo - 1, d, h, mi, 0, 0);
  const minutes = Math.round((target.getTime() - start.getTime()) / 60000);
  if (!Number.isFinite(minutes)) return null;
  if (minutes < 0 || minutes >= HORIZON_MINUTES) return null;
  return minutes;
}

export function minutesToDateTime(weekStart: string, minutes: number): string {
  const start = parseDateOnly(weekStart);
  const date = new Date(start.getTime() + minutes * 60000);
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  return `${toDateString(date)}T${hh}:${mm}`;
}

export function todayIsoDate(): string {
  return toDateString(new Date());
}

export function isWeekStartValid(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = parseDateOnly(value);
  return toDateString(d) === value;
}
