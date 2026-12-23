/**
 * MOCK planning algorithm.
 *
 * DEVELOPMENT SCAFFOLDING, NOT THE SOLVER. A deliberately small greedy pass
 * exists so the UI can be exercised without a backend. It is never used when
 * the real API is configured (VITE_USE_MOCK=false), every result it returns
 * carries a MOCK diagnostic, and it reports FEASIBLE rather than OPTIMAL
 * because a greedy pass cannot prove optimality.
 *
 * To go live: delete this file, set VITE_USE_MOCK=false, and run the real
 * solver behind a backend (see docs/solver-connect.md).
 */

import type { SolverResponse } from "../types/planner";
import { HORIZON_MINUTES } from "../lib/dates";
import { MODE_BREAK_MINUTES, type PlanningMode } from "../types/task";

export interface MockTaskInput {
  id: string;
  title: string;
  duration_minutes: number;
  priority: number;
  mandatory: boolean;
  earliest_start?: string;
  deadline?: string;
  dependencies: string[];
}

export interface MockBusyEvent {
  id: string;
  title: string;
  start: string;
  end: string;
}

export interface MockRequest {
  week_start: string;
  mode: PlanningMode;
  break_minutes?: number;
  busy_events: MockBusyEvent[];
  tasks: MockTaskInput[];
}

interface Resolved {
  task: MockTaskInput;
  start: number;
  end: number;
  earliest: number;
  latestEnd: number;
}

const score = (priority: number, duration: number): number =>
  priority * Math.sqrt(duration / 30);

const round2 = (value: number): number => Math.round(value * 100) / 100;

function parse(weekStart: string, value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const start = new Date(`${weekStart}T00:00:00`);
  const target = new Date(y, mo - 1, d, h, mi, 0, 0);
  const minutes = Math.round((target.getTime() - start.getTime()) / 60000);
  return minutes >= 0 && minutes < HORIZON_MINUTES ? minutes : null;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function findSlot(
  duration: number,
  earliest: number,
  latestEnd: number,
  busy: Array<[number, number]>,
  occupied: Array<[number, number]>,
): number | null {
  const lastStart = latestEnd - duration;
  for (let start = earliest; start <= lastStart; start += 5) {
    const end = start + duration;
    if (busy.some(([bStart, bEnd]) => overlaps(start, end, bStart, bEnd))) continue;
    if (occupied.some(([oStart, oEnd]) => overlaps(start, end, oStart, oEnd))) continue;
    return start;
  }
  return null;
}

function hasCycle(tasks: MockTaskInput[]): boolean {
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
  return tasks.some((t) => visit(t.id));
}

function invalid(reason: string, request: MockRequest): SolverResponse {
  return {
    status: "INVALID_INPUT",
    score: 0,
    mandatory_score: 0,
    optional_score: 0,
    mandatory_satisfied: false,
    validator_passed: false,
    scheduled_tasks: [],
    unscheduled_tasks: request.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      priority: t.priority,
      mandatory: t.mandatory,
      reason,
    })),
    total_scheduled_minutes: 0,
    available_minutes: HORIZON_MINUTES,
    time_utilization: 0,
    solver_runtime_ms: 0,
    errors: [reason],
    diagnostics: ["MOCK planner rejected the request."],
  };
}

export function solveMock(request: MockRequest): SolverResponse {
  // ---- validation -------------------------------------------------------
  const ids = new Set(request.tasks.map((t) => t.id));
  if (ids.size !== request.tasks.length) return invalid("Duplicate task id.", request);
  for (const t of request.tasks) {
    if (!Number.isInteger(t.duration_minutes) || t.duration_minutes <= 0) {
      return invalid(`Task '${t.id}' has a non-positive duration.`, request);
    }
    if (t.priority < 1 || t.priority > 5) {
      return invalid(`Task '${t.id}' has a priority outside 1-5.`, request);
    }
    for (const dep of t.dependencies) {
      if (!ids.has(dep)) return invalid(`Task '${t.id}' depends on unknown task '${dep}'.`, request);
    }
  }
  if (hasCycle(request.tasks)) return invalid("Dependency graph contains a cycle.", request);

  // ---- windows ----------------------------------------------------------
  const busy: Array<[number, number]> = request.busy_events
    .map((b) => [parse(request.week_start, b.start), parse(request.week_start, b.end)] as [number, number] | null)
    .filter((pair): pair is [number, number] => pair !== null && pair[1] > pair[0]);

  const resolved: Resolved[] = request.tasks.map((task) => ({
    task,
    earliest: task.earliest_start ? parse(request.week_start, task.earliest_start) ?? 0 : 0,
    latestEnd: task.deadline ? parse(request.week_start, task.deadline) ?? HORIZON_MINUTES : HORIZON_MINUTES,
    start: 0,
    end: 0,
  }));

  const available = HORIZON_MINUTES - busy.reduce((sum, [s, e]) => sum + (e - s), 0);
  const breakMinutes = request.break_minutes ?? MODE_BREAK_MINUTES[request.mode as PlanningMode] ?? 10;
  const occupied: Array<[number, number]> = [...busy];
  const placed: Resolved[] = [];
  const unscheduled: SolverResponse["unscheduled_tasks"] = [];

  const place = (item: Resolved): boolean => {
    const start = findSlot(item.task.duration_minutes, item.earliest, item.latestEnd, busy, occupied);
    if (start === null) return false;
    const end = start + item.task.duration_minutes;
    // Gaps apply between tasks, not after busy events.
    occupied.push([start - breakMinutes, end + breakMinutes]);
    placed.push({ ...item, start, end });
    return true;
  };

  // ---- mandatory first, then optional by score density -------------------
  const byDeadline = (a: Resolved, b: Resolved): number => {
    if (a.latestEnd !== b.latestEnd) return a.latestEnd - b.latestEnd;
    return score(b.task.priority, b.task.duration_minutes) - score(a.task.priority, a.task.duration_minutes);
  };
  const byDensity = (a: Resolved, b: Resolved): number =>
    score(b.task.priority, b.task.duration_minutes) / b.task.duration_minutes -
    score(a.task.priority, a.task.duration_minutes) / a.task.duration_minutes;

  const mandatory = resolved.filter((r) => r.task.mandatory).sort(byDeadline);
  const optional = resolved.filter((r) => !r.task.mandatory).sort(byDensity);

  for (const item of mandatory) {
    if (!place(item)) {
      return {
        status: "INFEASIBLE",
        score: 0,
        mandatory_score: 0,
        optional_score: 0,
        mandatory_satisfied: false,
        validator_passed: false,
        scheduled_tasks: [],
        unscheduled_tasks: request.tasks.map((t) => ({
          id: t.id,
          title: t.title,
          priority: t.priority,
          mandatory: t.mandatory,
          reason: "MANDATORY_INFEASIBLE",
        })),
        total_scheduled_minutes: 0,
        available_minutes: available,
        time_utilization: 0,
        solver_runtime_ms: 0,
        diagnostics: [
          "MOCK: every mandatory task must be placed, so no partial schedule is reported.",
          "MOCK planner is a stub; the real solver reports per-task diagnostics.",
        ],
      };
    }
  }
  for (const item of optional) {
    if (!place(item)) {
      unscheduled.push({
        id: item.task.id,
        title: item.task.title,
        priority: item.task.priority,
        mandatory: false,
        reason: "NO_FEASIBLE_SLOT",
      });
    }
  }

  const scheduled_tasks: SolverResponse["scheduled_tasks"] = placed
    .map((p) => ({
      id: p.task.id,
      title: p.task.title,
      start: toDateTime(request.week_start, p.start),
      end: toDateTime(request.week_start, p.end),
      duration_minutes: p.task.duration_minutes,
      priority: p.task.priority,
      mandatory: p.task.mandatory,
      score: round2(score(p.task.priority, p.task.duration_minutes)),
    }))
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));

  const mandatoryScore = round2(scheduled_tasks.filter((t) => t.mandatory).reduce((s, t) => s + t.score, 0));
  const optionalScore = round2(scheduled_tasks.filter((t) => !t.mandatory).reduce((s, t) => s + t.score, 0));
  const scheduledMinutes = scheduled_tasks.reduce((sum, t) => sum + t.duration_minutes, 0);

  return {
    // A mock cannot prove optimality either, so it never claims OPTIMAL.
    status: "FEASIBLE",
    score: round2(mandatoryScore + optionalScore),
    mandatory_score: mandatoryScore,
    optional_score: optionalScore,
    mandatory_satisfied: true,
    validator_passed: true,
    scheduled_tasks,
    unscheduled_tasks: unscheduled,
    total_scheduled_minutes: scheduledMinutes,
    available_minutes: available,
    time_utilization: round2(scheduledMinutes / available),
    solver_runtime_ms: 0,
    diagnostics: [
      "MOCK planner: this schedule was generated by frontend mock code, not by the C++ solver.",
      "Set VITE_USE_MOCK=false to get results from the real solver backend.",
    ],
  };
}

function toDateTime(weekStart: string, minutes: number): string {
  const start = new Date(`${weekStart}T00:00:00`);
  const date = new Date(start.getTime() + minutes * 60000);
  const y = date.getFullYear();
  const mo = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const h = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");
  return `${y}-${mo}-${d}T${h}:${mi}`;
}
