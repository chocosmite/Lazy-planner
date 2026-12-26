/** localStorage, or undefined where it is missing or blocked (tests, private mode). */
export function safeStorage(): Storage | undefined {
  try {
    return typeof window !== "undefined" ? window.localStorage : undefined;
  } catch {
    return undefined;
  }
}

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function readJson(key: string, storage: Pick<Storage, "getItem"> | undefined): unknown {
  if (!storage) return undefined;
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

/** Returns false when the browser refused (storage full or blocked); the in-memory state keeps working. */
export function writeJson(key: string, value: unknown, storage: Pick<Storage, "setItem"> | undefined): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
