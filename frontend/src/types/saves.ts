import type { BusyEvent, Objective, PlanningMode, Task } from "./task";

/** Everything needed to restore a planning setup: the tasks, the fixed busy blocks and every planner setting. */
export interface SavedData {
  tasks: Task[];
  busyEvents: BusyEvent[];
  weekStart: string;
  mode: PlanningMode;
  breakMinutes: number;
  mandatoryPriorityThreshold: number;
  objective: Objective;
  costWeight: number | null;
  timeWeight: number | null;
  humanRate: number;
  botRate: number;
}

/** What the real solver is expected to do with a built-in scenario (checked by tests/scenarios.test.ts). */
export interface ScenarioExpectation {
  statuses: ("OPTIMAL" | "FEASIBLE" | "INFEASIBLE" | "TIMEOUT")[];
  bestEffort?: boolean;
  minScheduled?: number;
  maxScheduled?: number;
  /** Total hiring cost must be zero / positive. */
  hired?: boolean;
}

export interface SavedSet {
  id: string;
  name: string;
  description?: string;
  createdAt: string; // ISO
  /** Built-in test scenarios cannot be deleted or renamed. */
  builtin?: boolean;
  data: SavedData;
  expect?: ScenarioExpectation;
}
