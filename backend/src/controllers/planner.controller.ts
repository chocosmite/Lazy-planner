import type { Request, Response } from "express";
import { config } from "../config/solver.config.js";
import { runSolver, solverAvailable } from "../services/solver.service.js";
import { PlannerError, type SolverRequest } from "../types/planner.types.js";

const MODES = new Set(["lazy", "normal", "tryhard", "hard"]);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Shape check only. Semantic validation (priority range, DAG, overlaps, dates) is owned by the solver,
 * whose INVALID_INPUT response is passed through unchanged.
 */
export function validateRequest(body: unknown): SolverRequest {
  if (!isObj(body)) throw new PlannerError("INVALID_REQUEST", "Request body must be a JSON object.", 400);
  if (typeof body.week_start !== "string") throw new PlannerError("INVALID_REQUEST", "'week_start' must be a string (YYYY-MM-DD).", 400);
  if (typeof body.mode !== "string" || !MODES.has(body.mode)) throw new PlannerError("INVALID_REQUEST", "'mode' must be lazy, normal, tryhard or hard.", 400);
  if (!Array.isArray(body.tasks) || !body.tasks.every(isObj)) throw new PlannerError("INVALID_REQUEST", "'tasks' must be an array of objects.", 400);
  if (!Array.isArray(body.busy_events) || !body.busy_events.every(isObj)) throw new PlannerError("INVALID_REQUEST", "'busy_events' must be an array of objects.", 400);
  if (body.tasks.length > 500 || body.busy_events.length > 500) throw new PlannerError("INVALID_REQUEST", "Too many tasks or busy events (max 500 each).", 413);
  return body as unknown as SolverRequest;
}

export async function solve(req: Request, res: Response): Promise<void> {
  const request = validateRequest(req.body);
  const abort = new AbortController();
  res.on("close", () => { if (!res.writableEnded) abort.abort(); });
  const result = await runSolver(request, { signal: abort.signal });
  res.json(result);
}

export async function health(_req: Request, res: Response): Promise<void> {
  const available = await solverAvailable();
  res.status(available ? 200 : 503).json({ status: available ? "ok" : "degraded", solver_available: available, solver_timeout_ms: config.solverTimeoutMs });
}
