import { tomorrowString, weekdayAt } from "../lib/dates";
import type { BusyEvent, HireWorker, PlanningMode, Task } from "../types/task";

/**
 * Default data: the "dense" scenario used by the solver's stress test
 * (tests/test_solver.cpp, test_dense_perfect_packing).
 *
 * 49 tasks, seven per day, each limited to its own day's 08:00-22:00 window. Nights (22:00-08:00) are busy.
 * Precedence inside each day: slot 2 needs 1, slot 3 needs 2 (chain of three), slot 5 needs 4, and slot 7 needs both
 * slots 5 and 6. Durations vary from 25 to 200 minutes and differ every day. Task minutes per day are 780 of 840 free; with
 * Tryhard's 5 minute breaks everything fits and about 30 minutes per day stay blank.
 * In Lazy or Normal mode the breaks no longer fit and the solver has to drop the lowest-value tasks, which makes
 * this a good scenario for comparing modes.
 */

/** The planning window opens tomorrow, by the real clock, and runs seven days. */
export const SEED_WEEK_START = tomorrowString();
export const SEED_MODE: PlanningMode = "tryhard";

export const HIRE_PATTERNS: HireWorker[][] = [[], ["human"], ["bot"], ["human", "bot"]];

/** Varied durations per day (minutes). Each day sums to 780, leaving ~30 blank minutes after 6 breaks of 5. */
const DAY_DURATIONS: number[][] = [
  [150, 45, 120, 90, 60, 180, 135],
  [30, 105, 165, 75, 140, 95, 170],
  [60, 60, 200, 45, 115, 130, 170],
  [90, 35, 150, 110, 80, 190, 125],
  [25, 125, 100, 160, 55, 145, 170],
  [75, 180, 40, 130, 105, 70, 180],
  [120, 85, 155, 50, 95, 175, 100],
];

const pad = (n: number) => String(n).padStart(2, "0");

/** Local datetime string for `day` (0 = week start) at hh:mm. Handles the day count rolling past the week start. */
export function at(day: number, hour: number, minute = 0): string {
  const base = new Date(`${SEED_WEEK_START}T00:00:00`);
  base.setDate(base.getDate() + day);
  return `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}T${pad(hour)}:${pad(minute)}`;
}

export function seedTasks(): Task[] {
  const tasks: Task[] = [];
  let id = 0;
  for (let day = 0; day < 7; day += 1) {
    const firstId = id;
    DAY_DURATIONS[day].forEach((duration, slot) => {
      const dependencies: string[] = [];
      if (slot === 1 || slot === 2 || slot === 4) dependencies.push(`t${id - 1}`);
      if (slot === 6) dependencies.push(`t${firstId + 4}`, `t${firstId + 5}`);
      tasks.push({
        id: `t${id}`,
        title: `${weekdayAt(SEED_WEEK_START, day * 1440)} task ${slot + 1}`,
        duration_minutes: duration,
        priority: 1 + (id % 5),
        mandatory: id % 11 === 0,
        earliest_start: at(day, 8),
        deadline: at(day, 22),
        dependencies,
        // Hiring rules cycle through all four cases: nobody (you only), human only, bot only, or either.
        // Only used when the objective isn't "Best score".
        hire: HIRE_PATTERNS[id % 4],
      });
      id += 1;
    });
  }
  return tasks;
}

export function seedBusyEvents(): BusyEvent[] {
  const events: BusyEvent[] = [{ id: "night-0-start", title: "Night", start: at(0, 0), end: at(0, 8) }];
  for (let day = 0; day < 6; day += 1) {
    events.push({ id: `night-${day}`, title: "Night", start: at(day, 22), end: at(day + 1, 8) });
  }
  events.push({ id: "night-6", title: "Night", start: at(6, 22), end: at(6, 23, 59) });
  return events;
}
