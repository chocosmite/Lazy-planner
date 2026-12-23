import type { SavedData, SavedSet } from "../types/saves";

const STORAGE_KEY = "lazy-planner.saved-sets.v1";
const MAX_SAVES = 50;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** True for objects shaped like SavedData. A corrupt or hand-edited entry is skipped instead of crashing the app. */
function looksLikeData(v: unknown): v is SavedData {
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

export function loadUserSaves(storage: Pick<Storage, "getItem"> | undefined = safeStorage()): SavedSet[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is SavedSet => isObj(s) && typeof s.id === "string" && typeof s.name === "string" && looksLikeData(s.data))
      .map((s) => ({ ...s, builtin: false }))
      .slice(0, MAX_SAVES);
  } catch {
    return [];
  }
}

export function persistUserSaves(saves: SavedSet[], storage: Pick<Storage, "setItem"> | undefined = safeStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(saves.filter((s) => !s.builtin).slice(0, MAX_SAVES)));
  } catch {
    // Storage full or blocked (private mode): the in-memory list still works for this session.
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof window !== "undefined" ? window.localStorage : undefined;
  } catch {
    return undefined;
  }
}

/** Deep copy so a loaded or saved set never shares arrays with live planner state. */
export function cloneData(data: SavedData): SavedData {
  return JSON.parse(JSON.stringify(data)) as SavedData;
}

export function newSaveId(): string {
  return `save-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
