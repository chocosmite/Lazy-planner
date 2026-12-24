/** Wire contract of the C++ solver (src/serializer.cpp, src/validator.cpp). Field names are unchanged. */

export type SolverStatus = "OPTIMAL" | "FEASIBLE" | "INFEASIBLE" | "TIMEOUT" | "INVALID_INPUT";

export interface SolverRequest {
  week_start: string;
  mode: "lazy" | "normal" | "tryhard" | "hard";
  /** Minutes of idle time between consecutive own tasks (0-240). Replaces the mode preset when given. */
  break_minutes?: number;
  mandatory_priority_threshold?: number;
  time_limit_ms?: number;
  /** "score" (default, no hiring), "min_cost" or "fastest". Weights default per objective. */
  objective?: "score" | "min_cost" | "fastest";
  cost_weight?: number;
  time_weight?: number;
  /** Cost units per hour of hired work. */
  hire_rates?: { human?: number; bot?: number };
  /** Most hired humans / bots working at once; missing or null = no limit, 0 = none. */
  hire_limits?: { human?: number | null; bot?: number | null };
  /** Nothing is scheduled before this moment (re-planning from now). */
  plan_start?: string;
  alns?: boolean;
  seed?: number;
  busy_events: { id: string; title?: string; start: string; end: string }[];
  tasks: {
    id: string;
    title?: string;
    duration_minutes: number;
    priority: number;
    mandatory?: boolean;
    earliest_start?: string;
    deadline?: string;
    dependencies?: string[];
    /** Workers this task may be delegated to. */
    hire?: ("human" | "bot")[];
    /** Pins the task to exactly this start on your own time (mandatory, cannot move). */
    fixed_start?: string;
  }[];
}

export interface SolverResponse {
  status: SolverStatus;
  score: number;
  scheduled_tasks: unknown[];
  unscheduled_tasks: unknown[];
  [key: string]: unknown;
}

export type ApiErrorCode =
  | "INVALID_REQUEST"
  | "SOLVER_NOT_FOUND"
  | "SOLVER_TIMEOUT"
  | "SOLVER_EXIT"
  | "SOLVER_BAD_OUTPUT"
  | "CLIENT_DISCONNECTED"
  | "INTERNAL";

export class PlannerError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    message: string,
    public readonly httpStatus: number,
    public readonly details?: string,
  ) {
    super(message);
  }
}
