import type { PlanResult } from "../types/planner";
import type { SavedData } from "../types/saves";
import { isObj, readJson, safeStorage, writeJson } from "./storage";

const KEY = "lazy-planner.workspace.v1";

/** The live planning setup that is restored when the app is opened again. */
export interface Workspace {
  data: SavedData;
  planStart: string | null;
  result: PlanResult | null;
}

export function looksLikeData(v: unknown): v is SavedData {
  return (
    isObj(v) &&
    Array.isArray(v.tasks) &&
    v.tasks.every((t) => isObj(t) && typeof t.id === "string" && typeof t.duration_minutes === "number") &&
    Array.isArray(v.busyEvents) &&
    typeof v.weekStart === "string" &&
    typeof v.mode === "string" &&
    typeof v.breakMinutes === "number" &&
    typeof v.objective === "string"
  );
}

export function loadWorkspace(storage: Pick<Storage, "getItem"> | undefined = safeStorage()): Workspace | null {
  const raw = readJson(KEY, storage);
  if (!isObj(raw) || !looksLikeData(raw.data)) return null;
  const result = isObj(raw.result) && Array.isArray(raw.result.scheduled_tasks) ? (raw.result as unknown as PlanResult) : null;
  return { data: raw.data, planStart: typeof raw.planStart === "string" ? raw.planStart : null, result };
}

export function persistWorkspace(ws: Workspace, storage: Pick<Storage, "setItem"> | undefined = safeStorage()): boolean {
  return writeJson(KEY, ws, storage);
}

export function clearWorkspace(storage: Pick<Storage, "removeItem"> | undefined = safeStorage()): void {
  try {
    storage?.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
