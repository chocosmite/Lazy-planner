import type { BusyEvent } from "../types/task";
import { HORIZON_MINUTES, parseDateOnly, toDateString } from "./dates";

/** Weekday numbers used by weekly busy events: 0 = Monday ... 6 = Sunday. */
export const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const WEEKDAYS_ONLY = [0, 1, 2, 3, 4];
export const WEEKEND_ONLY = [5, 6];
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];


function stamp(date: Date, hhmm: string): string {
  return `${toDateString(date)}T${hhmm}`;
}

/** "Every weekday" style label for a set of weekdays. */
export function describeDays(days: number[]): string {
  const key = [...new Set(days)].sort((a, b) => a - b).join(",");
  if (key === EVERY_DAY.join(",")) return "Every day";
  if (key === WEEKDAYS_ONLY.join(",")) return "Weekdays";
  if (key === WEEKEND_ONLY.join(",")) return "Weekend";
  return key.split(",").map((d) => WEEKDAY_NAMES[Number(d)]).join(", ");
}

/**
 * Turns weekly busy events (a set of weekdays plus a time range) into concrete events for the seven days
 * that start at `weekStart`. One-off events pass through unchanged. A range that ends at or before its
 * start runs overnight into the next day; pieces outside the planning window are clipped.
 */
export function expandBusyEvents(events: BusyEvent[], weekStart: string): BusyEvent[] {
  const out: BusyEvent[] = [];
  const first = parseDateOnly(weekStart);
  const limit = new Date(first);
  limit.setDate(limit.getDate() + HORIZON_MINUTES / 1440);
  const limitStamp = `${toDateString(limit)}T00:00`;
  const firstStamp = `${weekStart}T00:00`;

  for (const event of events) {
    if (!event.repeat) {
      out.push(event);
      continue;
    }
    const { days, start, end } = event.repeat;
    const overnight = end <= start;
    // k = -1 catches an overnight block that began the evening before the window opens.
    for (let k = -1; k < 7; k += 1) {
      const day = new Date(first);
      day.setDate(day.getDate() + k);
      const weekday = (day.getDay() + 6) % 7;
      if (!days.includes(weekday)) continue;
      const endDay = new Date(day);
      if (overnight) endDay.setDate(endDay.getDate() + 1);
      let s = stamp(day, start);
      let e = stamp(endDay, end);
      if (e <= firstStamp || s >= limitStamp) continue;
      if (s < firstStamp) s = firstStamp;
      if (e > limitStamp) e = limitStamp;
      if (e <= s) continue;
      out.push({ id: `${event.id}@${toDateString(day)}`, title: event.title, start: s, end: e });
    }
  }
  return out;
}

