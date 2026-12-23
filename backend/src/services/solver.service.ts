import { spawn } from "node:child_process";
import { access, constants } from "node:fs/promises";
import { config } from "../config/solver.config.js";
import { PlannerError, type SolverRequest, type SolverResponse } from "../types/planner.types.js";

const STATUSES = new Set(["OPTIMAL", "FEASIBLE", "INFEASIBLE", "TIMEOUT", "INVALID_INPUT"]);
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;

export async function solverAvailable(solverPath = config.solverPath): Promise<boolean> {
  try {
    await access(solverPath, process.platform === "win32" ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function validateSolverOutput(value: unknown): SolverResponse {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new PlannerError("SOLVER_BAD_OUTPUT", "Solver returned JSON that is not an object.", 502);
  }
  const o = value as Record<string, unknown>;
  if (typeof o.status !== "string" || !STATUSES.has(o.status)) {
    throw new PlannerError("SOLVER_BAD_OUTPUT", "Solver output has no recognized 'status'.", 502);
  }
  if (typeof o.score !== "number" || !Array.isArray(o.scheduled_tasks) || !Array.isArray(o.unscheduled_tasks)) {
    throw new PlannerError("SOLVER_BAD_OUTPUT", "Solver output is missing score/scheduled_tasks/unscheduled_tasks.", 502);
  }
  return o as SolverResponse;
}

export interface RunOptions {
  solverPath?: string;
  timeoutMs?: number;
  /** Aborting kills the child process (client disconnected). */
  signal?: AbortSignal;
  /** Fixed argument array; overridable only by code (tests), never by request data. */
  args?: string[];
}

/** Runs the solver with the request on stdin. Arguments are a fixed array; no user input reaches the command line. */
export async function runSolver(request: SolverRequest, opts: RunOptions = {}): Promise<SolverResponse> {
  const solverPath = opts.solverPath ?? config.solverPath;
  const timeoutMs = opts.timeoutMs ?? config.solverTimeoutMs;

  if (!(await solverAvailable(solverPath))) {
    throw new PlannerError("SOLVER_NOT_FOUND", "Solver executable was not found. Run 'npm run build:solver' in backend/.", 503, solverPath);
  }

  return new Promise<SolverResponse>((resolve, reject) => {
    const child = spawn(solverPath, opts.args ?? ["--compact"], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true, shell: false });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let outBytes = 0;
    let settled = false;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      fn();
    };
    const kill = () => {
      if (child.exitCode === null && !child.killed) child.kill("SIGKILL");
    };
    const timer = setTimeout(() => {
      kill();
      finish(() => reject(new PlannerError("SOLVER_TIMEOUT", `Solver did not finish within ${timeoutMs} ms and was terminated.`, 504)));
    }, timeoutMs);
    const onAbort = () => {
      kill();
      finish(() => reject(new PlannerError("CLIENT_DISCONNECTED", "Client disconnected; solver terminated.", 499)));
    };
    if (opts.signal?.aborted) return onAbort();
    opts.signal?.addEventListener("abort", onAbort, { once: true });

    child.on("error", (e: NodeJS.ErrnoException) => {
      const code = e.code === "ENOENT" || e.code === "EACCES" ? "SOLVER_NOT_FOUND" : "INTERNAL";
      finish(() => reject(new PlannerError(code, `Could not start solver: ${e.message}`, code === "INTERNAL" ? 500 : 503, solverPath)));
    });
    child.stdout.on("data", (b: Buffer) => {
      outBytes += b.length;
      if (outBytes > MAX_OUTPUT_BYTES) {
        kill();
        finish(() => reject(new PlannerError("SOLVER_BAD_OUTPUT", "Solver output exceeded the size limit.", 502)));
        return;
      }
      out.push(b);
    });
    child.stderr.on("data", (b: Buffer) => err.push(b));
    child.stdin.on("error", () => { /* solver exited before reading; reported via close */ });

    child.on("close", (code, signal) => {
      const stderr = Buffer.concat(err).toString("utf8").trim();
      const stdout = Buffer.concat(out).toString("utf8");
      finish(() => {
        if (code !== 0) {
          const how = signal ? `was terminated by ${signal}` : `exited with code ${code}`;
          return reject(new PlannerError("SOLVER_EXIT", `Solver ${how}.`, 502, stderr.slice(0, 500)));
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(stdout);
        } catch {
          return reject(new PlannerError("SOLVER_BAD_OUTPUT", "Solver output was not valid JSON.", 502, (stderr || stdout).slice(0, 300)));
        }
        try {
          resolve(validateSolverOutput(parsed));
        } catch (e) {
          reject(e);
        }
      });
    });

    child.stdin.end(JSON.stringify(request));
  });
}
