import type { PlanSnapshot } from "../types/history";
import type { PlanResult } from "../types/planner";
import { isObj, readJson, safeStorage, writeJson } from "./storage";
import { looksLikeData } from "./workspace";

const KEY = "lazy-planner.history.v1";
export const MAX_SNAPSHOTS = 30;

export function loadHistory(storage: Pick<Storage, "getItem"> | undefined = safeStorage()): PlanSnapshot[] {
  const raw = readJson(KEY, storage);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (s): s is PlanSnapshot =>
        isObj(s) &&
        typeof s.id === "string" &&
        typeof s.createdAt === "string" &&
        looksLikeData(s.data) &&
        isObj(s.result) &&
        Array.isArray((s.result as Record<string, unknown>).scheduled_tasks),
    )
    .slice(0, MAX_SNAPSHOTS);
}

/** Stores the newest MAX_SNAPSHOTS; when the browser quota is hit, drops the oldest until it fits. */
export function persistHistory(history: PlanSnapshot[], storage: Pick<Storage, "setItem"> | undefined = safeStorage()): PlanSnapshot[] {
  let kept = history.slice(0, MAX_SNAPSHOTS);
  while (kept.length > 0 && !writeJson(KEY, kept, storage)) kept = kept.slice(0, -1);
  return kept;
}

export function newSnapshotId(): string {
  return `plan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Only real plans are worth keeping: not rejected input, and something was actually placed or explained. */
export function worthKeeping(result: PlanResult): boolean {
  return result.status !== "INVALID_INPUT" && (result.scheduled_tasks.length > 0 || result.unscheduled_tasks.length > 0);
}

export interface SnapshotDelta {
  score: number;
  scheduled: number;
  utilization: number;
}

/** What changed from `older` to `newer`. */
export function compareSnapshots(newer: PlanSnapshot, older: PlanSnapshot): SnapshotDelta {
  return {
    score: newer.result.score - older.result.score,
    scheduled: newer.result.scheduled_tasks.length - older.result.scheduled_tasks.length,
    utilization: newer.result.time_utilization - older.result.time_utilization,
  };
}
