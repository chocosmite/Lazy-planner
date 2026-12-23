import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(here, "..", "..");
const defaultExe = path.join(backendRoot, "bin", process.platform === "win32" ? "lazy_planner.exe" : "lazy_planner");

const int = (value: string | undefined, fallback: number): number => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

export const config = {
  port: int(process.env.PORT, 8787),
  solverPath: process.env.SOLVER_PATH ? path.resolve(process.env.SOLVER_PATH) : defaultExe,
  solverTimeoutMs: int(process.env.SOLVER_TIMEOUT_MS, 15_000),
  maxBodyKb: int(process.env.MAX_BODY_KB, 512),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
};
