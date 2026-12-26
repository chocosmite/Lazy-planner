import type { SolverScheduledTask } from "../types/planner";
import type { Task } from "../types/task";
import { toDateString } from "./dates";

export interface TodayGroups {
  /** Planned to be finished before now (earlier today or on a past day) and not marked done. */
  behind: SolverScheduledTask[];
  /** Planned for today and not yet behind (done ones included, so the day reads as a whole). */
  today: SolverScheduledTask[];
  /** First later day that has tasks, when there is nothing left to show today. */
  next: { date: string; tasks: SolverScheduledTask[] } | null;
}

/** Local "YYYY-MM-DDTHH:mm" for a Date. */
export function stampOf(d: Date): string {
  return `${toDateString(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

const byStart = (a: SolverScheduledTask, b: SolverScheduledTask) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id);

export function groupToday(scheduled: SolverScheduledTask[], tasks: Task[], now: Date): TodayGroups {
  const nowStamp = stampOf(now);
  const today = toDateString(now);
  const doneIds = new Set(tasks.filter((t) => t.done).map((t) => t.id));
  const sorted = [...scheduled].sort(byStart);

  const behind = sorted.filter((s) => s.end <= nowStamp && !doneIds.has(s.id));
  const behindIds = new Set(behind.map((s) => s.id));
  const todays = sorted.filter((s) => s.start.slice(0, 10) === today && !behindIds.has(s.id));
  const later = sorted.filter((s) => s.start.slice(0, 10) > today);
  const nextDate = later[0]?.start.slice(0, 10);
  const next = todays.length === 0 && nextDate ? { date: nextDate, tasks: later.filter((s) => s.start.slice(0, 10) === nextDate) } : null;
  return { behind, today: todays, next };
}

export interface TimeStats {
  done: number;
  total: number;
  plannedMinutes: number;
  actualMinutes: number;
}

/** Planned versus actual minutes over the finished tasks in `list`. */
export function timeStats(list: SolverScheduledTask[], tasks: Task[]): TimeStats {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  let done = 0, planned = 0, actual = 0;
  for (const s of list) {
    const t = byId.get(s.id);
    if (!t?.done) continue;
    done += 1;
    planned += t.duration_minutes;
    actual += t.actual_minutes ?? t.duration_minutes;
  }
  return { done, total: list.length, plannedMinutes: planned, actualMinutes: actual };
}

/** The moment to re-plan from: now rounded up to 5 minutes, or null when now is outside the window. */
export function replanStamp(now: Date, weekStart: string): string | null {
  const d = new Date(now);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  const stamp = stampOf(d);
  const first = `${weekStart}T00:00`;
  return stamp > first ? stamp : null;
}
