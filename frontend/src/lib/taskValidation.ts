import { expandBusyEvents } from "./recurrence";
import type { BusyEvent, Objective, PlanningMode, Task } from "../types/task";
import type { SolverRequest } from "../types/planner";

export interface ValidationIssue {
  message: string;
}

const MINUTES_PER_DAY = 1440;

function toMinutes(weekStart: string, value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const start = new Date(`${weekStart}T00:00:00`);
  const target = new Date(y, mo - 1, d, h, mi, 0, 0);
  const minutes = Math.round((target.getTime() - start.getTime()) / 60000);
  return minutes >= 0 && minutes < MINUTES_PER_DAY * 7 ? minutes : null;
}

function findCycle(tasks: Task[]): string | null {
  const ids = new Set(tasks.map((t) => t.id));
  const state = new Map<string, 0 | 1 | 2>();
  const deps = (id: string): string[] =>
    tasks.find((t) => t.id === id)?.dependencies.filter((d) => ids.has(d)) ?? [];

  const visit = (id: string): boolean => {
    const current = state.get(id) ?? 0;
    if (current === 1) return true;
    if (current === 2) return false;
    state.set(id, 1);
    for (const next of deps(id)) if (visit(next)) return true;
    state.set(id, 2);
    return false;
  };
  return tasks.some((t) => visit(t.id)) ? "Dependency graph contains a cycle." : null;
}

export function validatePlannerInput(
  tasks: Task[],
  busyEvents: BusyEvent[],
  weekStart: string,
  _mode: PlanningMode,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) {
    issues.push({ message: "Week start must be a date in YYYY-MM-DD form." });
  }
  if (tasks.length === 0) {
    issues.push({ message: "Add at least one task before generating a schedule." });
  }

  const ids = new Set(tasks.map((t) => t.id));
  tasks.forEach((task, index) => {
    const where = `tasks[${index}]${task.title ? ` ('${task.title}')` : ""}`;
    if (!task.title.trim()) issues.push({ message: `${where}: title is required.` });
    if (!Number.isInteger(task.duration_minutes) || task.duration_minutes <= 0) {
      issues.push({ message: `${where}: duration must be a positive number of minutes.` });
    }
    if (task.priority < 1 || task.priority > 5) {
      issues.push({ message: `${where}: priority must be between 1 and 5.` });
    }
    for (const dep of task.dependencies) {
      if (!ids.has(dep)) issues.push({ message: `${where}: depends on unknown task '${dep}'.` });
    }
    if (task.earliest_start && toMinutes(weekStart, task.earliest_start) === null) {
      issues.push({ message: `${where}: earliest_start must be inside the planning week.` });
    }
    if (task.deadline && toMinutes(weekStart, task.deadline) === null) {
      issues.push({ message: `${where}: deadline must be inside the planning week.` });
    }
    if (task.earliest_start && task.deadline) {
      const es = toMinutes(weekStart, task.earliest_start);
      const dl = toMinutes(weekStart, task.deadline);
      if (es !== null && dl !== null && dl - es < task.duration_minutes) {
        issues.push({
          message: `${where}: deadline leaves less time than the task duration between earliest start and deadline.`,
        });
      }
    }
  });

  if (new Set(tasks.map((t) => t.id)).size !== tasks.length) {
    issues.push({ message: "Task ids must be unique." });
  }

  for (const busy of expandBusyEvents(busyEvents, weekStart)) {
    const start = toMinutes(weekStart, busy.start);
    const end = toMinutes(weekStart, busy.end);
    if (start === null || end === null) {
      issues.push({ message: `Busy event '${busy.id}': times must be inside the planning week.` });
    } else if (end <= start) {
      issues.push({ message: `Busy event '${busy.id}': end must be after start.` });
    }
  }

  const cycle = findCycle(tasks);
  if (cycle) issues.push({ message: cycle });

  return issues;
}

export interface PlanSettings {
  mode: PlanningMode;
  breakMinutes: number;
  threshold: number;
  objective: Objective;
  /** null keeps the solver's default weight for the objective. */
  costWeight: number | null;
  timeWeight: number | null;
  humanRate: number;
  botRate: number;
  /** Most hired humans / bots working at once; null or missing = no limit. */
  maxHumans?: number | null;
  maxBots?: number | null;
  /** Nothing is scheduled before this moment; null or missing = plan the whole week. */
  planStart?: string | null;
}

export function buildSolverRequest(
  tasks: Task[],
  busyEvents: BusyEvent[],
  weekStart: string,
  settings: PlanSettings,
): SolverRequest {
  const { mode, breakMinutes, threshold, objective, costWeight, timeWeight, humanRate, botRate } = settings;
  // Finished tasks are left out and stop blocking whatever depended on them.
  const doneIds = new Set(tasks.filter((t) => t.done).map((t) => t.id));
  const open = tasks.filter((t) => !t.done);
  return {
    week_start: weekStart,
    mode,
    break_minutes: breakMinutes,
    mandatory_priority_threshold: threshold,
    objective,
    ...(costWeight !== null ? { cost_weight: costWeight } : {}),
    ...(timeWeight !== null ? { time_weight: timeWeight } : {}),
    hire_rates: { human: humanRate, bot: botRate },
    ...(settings.maxHumans != null || settings.maxBots != null
      ? { hire_limits: { human: settings.maxHumans ?? null, bot: settings.maxBots ?? null } }
      : {}),
    ...(settings.planStart ? { plan_start: settings.planStart } : {}),
    busy_events: expandBusyEvents(busyEvents, weekStart).map((b) => ({ id: b.id, title: b.title, start: b.start, end: b.end })),
    tasks: open.map((t) => ({
      id: t.id,
      title: t.title,
      duration_minutes: t.duration_minutes,
      priority: t.priority,
      mandatory: t.mandatory,
      ...(t.earliest_start ? { earliest_start: t.earliest_start } : {}),
      ...(t.deadline ? { deadline: t.deadline } : {}),
      dependencies: t.dependencies.filter((d) => !doneIds.has(d)),
      ...(t.hire && t.hire.length > 0 ? { hire: [...t.hire] } : {}),
      ...(t.fixed_start ? { fixed_start: t.fixed_start } : {}),
    })),
  };
}
