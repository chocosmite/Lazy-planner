/**
 * Service selection. The frontend never runs the solver itself.
 *
 * Default (VITE_USE_MOCK unset or "false"): plannerClient, which POSTs to the backend that runs the
 * compiled C++ solver (see docs/solver-connect.md).
 */

import { solveMock, type MockRequest } from "./mockScheduler";
import { solveWithApi, healthWithApi } from "./plannerClient";
import type { PlanResult, SolverRequest, SolverResponse } from "../types/planner";

export type ServiceMode = "mock" | "backend";

export interface PlannerService {
  solve(request: SolverRequest): Promise<PlanResult>;
  health(): Promise<{ status: string; solver_available: boolean; backend: string }>;
  mode: ServiceMode;
}

const normalize = (response: SolverResponse): PlanResult => ({
  ...response,
  errors: response.errors ?? [],
  warnings: response.warnings ?? [],
  diagnostics: response.diagnostics ?? [],
});

// The real solver is the default. The mock is opt-in only: VITE_USE_MOCK=true.
const useMock = import.meta.env.VITE_USE_MOCK === "true";

export const plannerService: PlannerService = {
  mode: useMock ? "mock" : "backend",
  async solve(request: SolverRequest): Promise<PlanResult> {
    if (useMock) {
      // The mock expects the same wire shape; the cast is contained here.
      return normalize(solveMock(request as unknown as MockRequest));
    }
    return solveWithApi(request);
  },
  async health() {
    if (useMock) return { status: "ok", solver_available: true, backend: "mock" };
    try {
      const health = await healthWithApi();
      return { ...health, backend: "backend" };
    } catch {
      return { status: "unavailable", solver_available: false, backend: "backend" };
    }
  },
};
