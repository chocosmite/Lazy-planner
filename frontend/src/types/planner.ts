/**
 * Request/response contract of the C++ solver (src/serializer.cpp).
 *
 * The frontend never builds this shape by hand for the real service: plannerClient
 * maps frontend models into it. Field names match the solver output exactly.
 *
 * Note: the C++ serializer omits "errors", "warnings" and "diagnostics" when they
 * are empty, and never emits "week_start", so those fields are optional here.
 */

export type SolverStatus = "OPTIMAL" | "FEASIBLE" | "INFEASIBLE" | "TIMEOUT" | "INVALID_INPUT";

export interface SolverBusyEvent {
  id: string;
  title: string;
  start: string; // YYYY-MM-DDTHH:mm, minutes relative to week_start
  end: string;
}

export interface SolverTaskInput {
  id: string;
  title: string;
  duration_minutes: number;
  priority: number; // 1-5
  mandatory: boolean;
  earliest_start?: string;
  deadline?: string;
  dependencies: string[];
  hire?: ("human" | "bot")[];
}

export interface SolverRequest {
  week_start: string; // YYYY-MM-DD
  mode: "lazy" | "normal" | "tryhard";
  /** Optional: minutes between consecutive tasks (0-240); replaces the mode preset. */
  break_minutes?: number;
  objective?: "score" | "min_cost" | "fastest";
  cost_weight?: number;
  time_weight?: number;
  hire_rates?: { human?: number; bot?: number };
  /** Most hired humans / bots working at once; missing or null = no limit, 0 = none. */
  hire_limits?: { human?: number | null; bot?: number | null };
  /** Optional: 0 disables priority-based mandatory promotion. */
  mandatory_priority_threshold?: number;
  /** Optional, parsed by the solver but not enforced by the current greedy build. */
  time_limit_ms?: number;
  busy_events: SolverBusyEvent[];
  tasks: SolverTaskInput[];
}

export interface SolverScheduledTask {
  id: string;
  title?: string;
  start: string;
  end: string;
  duration_minutes: number;
  priority: number;
  mandatory: boolean;
  score: number;
  /** "self" (you) or the hired worker. Missing in mock results. */
  worker?: "self" | "human" | "bot";
  /** Which hired individual does it ("human-1", "bot-2"). Each individual has their own timeline. */
  worker_id?: string;
  cost?: number;
}

/** One hired individual and the work on their timeline. */
export interface HiredWorkerSummary {
  id: string;
  type: "human" | "bot";
  tasks: number;
  minutes: number;
  cost: number;
}

export interface SolverUnscheduledTask {
  id: string;
  title?: string;
  priority: number;
  mandatory: boolean;
  reason: string;
}

export interface SolverResponse {
  status: SolverStatus;
  score: number;
  mandatory_score: number;
  optional_score: number;
  mandatory_satisfied: boolean;
  validator_passed: boolean;
  /** True when no schedule keeps every mandatory task: the plan shown is the most valuable partial one. */
  best_effort?: boolean;
  scheduled_tasks: SolverScheduledTask[];
  unscheduled_tasks: SolverUnscheduledTask[];
  total_scheduled_minutes: number;
  available_minutes: number;
  time_utilization: number;
  solver_runtime_ms: number;
  nodes_explored?: number;
  total_cost?: number;
  objective_value?: number;
  hired_minutes?: number;
  hired_workers?: HiredWorkerSummary[];
  finish_minute?: number;
  break_minutes?: number;
  errors?: string[];
  warnings?: string[];
  diagnostics?: string[];
}

/** Normalized view used by components; fills optional arrays so they need no guards. */
export interface PlanResult extends SolverResponse {
  errors: string[];
  warnings: string[];
  diagnostics: string[];
}

export interface PlannerApiError {
  message: string;
  code: "TIMEOUT" | "NETWORK" | "BAD_RESPONSE" | "SOLVER_EXIT" | "UNAVAILABLE";
}
