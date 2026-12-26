export type PlanningMode = "lazy" | "normal" | "tryhard";
export type HireWorker = "human" | "bot";
/** score = no hiring; min_cost / fastest trade score against cost or finish time. */
export type Objective = "score" | "min_cost" | "fastest";

export const OBJECTIVE_LABELS: Record<Objective, string> = {
  score: "Best score",
  min_cost: "Minimize cost",
  fastest: "Fastest completion",
};

export const OBJECTIVE_HINTS: Record<Objective, string> = {
  score: "Only your own time. Hiring is not used.",
  min_cost: "Hire only when the score gained is worth the cost.",
  fastest: "Hire to run tasks in parallel and finish sooner.",
};

/** Solver defaults for the objective weights, shown as placeholders. */
export const OBJECTIVE_DEFAULT_WEIGHTS: Record<Objective, { cost: number; time: number }> = {
  score: { cost: 0, time: 0 },
  min_cost: { cost: 0.5, time: 0 },
  fastest: { cost: 0.05, time: 1 },
};

export const DEFAULT_HIRE_RATES = { human: 12, bot: 4 };
export const MAX_BREAK_MINUTES = 240;

export interface Task {
  id: string;
  title: string;
  /** Free text description, UI only; not sent to the solver. */
  description?: string;
  duration_minutes: number;
  priority: number; // 1-5
  mandatory: boolean;
  /** YYYY-MM-DDTHH:mm, local to the planning week. */
  earliest_start?: string;
  deadline?: string;
  dependencies: string[];
  /** Workers this task may be delegated to; empty or missing means only you can do it. */
  hire?: HireWorker[];
  /** Locked: pinned to exactly this start (YYYY-MM-DDTHH:mm) on your own time. */
  fixed_start?: string;
  /** Already done: left out of the next plan and no longer blocks its dependants. */
  done?: boolean;
  /** Minutes it really took (set when marking done); the plan used duration_minutes. */
  actual_minutes?: number;
}

export interface BusyEvent {
  id: string;
  title: string;
  /** For a weekly event these are placeholders; the real times come from `repeat`. */
  start: string;
  end: string;
  /** Weekly event: repeats on these weekdays (0 = Monday ... 6 = Sunday) at these local times (HH:mm). */
  repeat?: { days: number[]; start: string; end: string };
}

export interface PlanningConfig {
  week_start: string; // YYYY-MM-DD (Monday)
  mode: PlanningMode;
  /** 0 disables priority-based mandatory promotion. */
  mandatory_priority_threshold: number;
}

export interface NewTaskInput {
  title: string;
  description?: string;
  duration_minutes: number;
  priority: number;
  mandatory: boolean;
  earliest_start?: string;
  deadline?: string;
  dependencies: string[];
  hire?: HireWorker[];
}

export const MODE_BREAK_MINUTES: Record<PlanningMode, number> = {
  lazy: 20,
  normal: 10,
  tryhard: 5,
};

export const MODE_LABELS: Record<PlanningMode, string> = {
  lazy: "Lazy",
  normal: "Normal",
  tryhard: "Hard",
};

export const MODE_HINTS: Record<PlanningMode, string> = {
  lazy: "20 minute gaps between tasks",
  normal: "10 minute gaps between tasks",
  tryhard: "5 minute gaps between tasks",
};
