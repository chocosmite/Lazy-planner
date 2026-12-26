import type { PlanResult } from "./planner";
import type { SavedData } from "./saves";

/** One generated plan, kept with the inputs that produced it so it can be viewed or restored later. */
export interface PlanSnapshot {
  id: string;
  createdAt: string; // ISO
  /** Moment the plan was planned from, if the user set one (YYYY-MM-DDTHH:mm). */
  planStart: string | null;
  data: SavedData;
  result: PlanResult;
}
