import type { PlanResult, PlannerApiError, SolverRequest } from "../types/planner";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8787";
const DEFAULT_TIMEOUT_MS = 20_000;

const STATUSES = new Set(["OPTIMAL", "FEASIBLE", "INFEASIBLE", "TIMEOUT", "INVALID_INPUT"]);

function fail(code: PlannerApiError["code"], message: string): PlannerApiError {
  return { message, code };
}

function normalizeResponse(body: unknown): PlanResult {
  if (typeof body !== "object" || body === null) {
    throw fail("BAD_RESPONSE", "Solver returned a non-JSON object.");
  }
  const candidate = body as Record<string, unknown>;
  if (typeof candidate.status !== "string" || !STATUSES.has(candidate.status)) {
    throw fail("BAD_RESPONSE", "Solver response is missing a recognized 'status' field.");
  }
  if (!Array.isArray(candidate.scheduled_tasks) || !Array.isArray(candidate.unscheduled_tasks)) {
    throw fail("BAD_RESPONSE", "Solver response is missing scheduled_tasks/unscheduled_tasks arrays.");
  }
  if (typeof candidate.score !== "number") {
    throw fail("BAD_RESPONSE", "Solver response is missing a numeric 'score'.");
  }

  const result = candidate as unknown as PlanResult;
  return {
    ...result,
    errors: Array.isArray(result.errors) ? result.errors : [],
    warnings: Array.isArray(result.warnings) ? result.warnings : [],
    diagnostics: Array.isArray(result.diagnostics) ? result.diagnostics : [],
  };
}

export async function solveWithApi(
  request: SolverRequest,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<PlanResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${API_BASE}/api/planner/solve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal: controller.signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw fail(
        "SOLVER_EXIT",
        `Solver exited with HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ""}`,
      );
    }

    const body: unknown = await response.json();
    return normalizeResponse(body);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw fail("TIMEOUT", `Solver did not answer within ${Math.round(timeoutMs / 1000)}s.`);
    }
    if (error instanceof Error && "code" in error && (error as PlannerApiError).code) {
      throw error as PlannerApiError;
    }
    throw fail("NETWORK", `Could not reach the planner backend at ${API_BASE}. Is it running?`);
  } finally {
    clearTimeout(timer);
  }
}

export async function healthWithApi(): Promise<{ status: string; solver_available: boolean }> {
  const response = await fetch(`${API_BASE}/api/planner/health`, { signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error(`health endpoint returned HTTP ${response.status}`);
  return (await response.json()) as { status: string; solver_available: boolean };
}
