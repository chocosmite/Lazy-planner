import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/server.js";
import { runSolver, solverAvailable } from "../src/services/solver.service.js";
import { PlannerError, type SolverRequest } from "../src/types/planner.types.js";

const fake = path.join(path.dirname(fileURLToPath(import.meta.url)), "fake-solver.mjs");
const base: SolverRequest = {
  week_start: "2026-12-07",
  mode: "normal",
  busy_events: [{ id: "b1", title: "Class", start: "2026-12-07T08:00", end: "2026-12-07T11:00" }],
  tasks: [
    { id: "m", title: "Mandatory", duration_minutes: 120, priority: 5, mandatory: true, dependencies: [] },
    { id: "o1", title: "Optional 1", duration_minutes: 60, priority: 3, mandatory: false, dependencies: [] },
    { id: "o2", title: "Optional 2", duration_minutes: 30, priority: 2, mandatory: false, dependencies: ["o1"] },
  ],
};

let server: Server;
let url: string;
before(async () => {
  assert.ok(await solverAvailable(), "solver must be built first: npm run build:solver");
  server = createApp().listen(0);
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/planner`;
});
after(() => server.close());

const post = (body: unknown) => fetch(`${url}/solve`, { method: "POST", headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
const rejects = (p: Promise<unknown>, code: string) =>
  assert.rejects(p, (e: unknown) => e instanceof PlannerError && e.code === code);

test("11 hiring, objective and custom gap fields reach the solver", async () => {
  const request: SolverRequest = {
    ...base,
    mode: "hard",
    break_minutes: 25,
    objective: "fastest",
    time_weight: 1,
    cost_weight: 0.05,
    hire_rates: { human: 20, bot: 6 },
    busy_events: [],
    tasks: [
      { id: "a", title: "A", duration_minutes: 120, priority: 3, mandatory: true, dependencies: [], hire: ["bot"] },
      { id: "b", title: "B", duration_minutes: 120, priority: 3, mandatory: true, dependencies: [], hire: ["human", "bot"] },
    ],
  };
  const r = await post(request);
  assert.equal(r.status, 200);
  const out = (await r.json()) as Record<string, any>;
  assert.equal(out.validator_passed, true);
  assert.equal(out.break_minutes, 25);
  assert.ok(out.hired_minutes > 0, "fastest objective hires to run tasks in parallel");
  // Hiring is billed at the cheaper allowed rate: 2 h of bot work = 12.
  const hired = out.scheduled_tasks.filter((t: any) => t.worker !== "self");
  assert.ok(hired.length >= 1);
  assert.ok(hired.every((t: any) => t.worker === "bot" && t.cost === 12));
  // Each hired individual has an id and their own timeline.
  assert.ok(hired.every((t: any) => /^bot-\d+$/.test(t.worker_id)));
  assert.equal(out.hired_workers.length, new Set(hired.map((t: any) => t.worker_id)).size);
  assert.equal(out.total_cost, hired.length * 12);
});

test("11b invalid objective is reported by the solver as INVALID_INPUT", async () => {
  const r = await post({ ...base, objective: "cheapest" });
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as { status: string }).status, "INVALID_INPUT");
});

test("11c hire_limits cap the hired team and are validated by the solver", async () => {
  const request = {
    ...base,
    objective: "fastest",
    time_weight: 1,
    cost_weight: 0,
    hire_limits: { human: 1, bot: 0 },
    busy_events: [{ id: "all", title: "Busy", start: "2026-12-07T00:00", end: "2026-12-14T00:00" }],
    tasks: [0, 1, 2].map((k) => ({ id: "t" + k, title: "T", duration_minutes: 60, priority: 3, mandatory: false, dependencies: [], hire: ["human", "bot"] })),
  };
  const out = (await (await post(request)).json()) as Record<string, any>;
  assert.equal(out.validator_passed, true);
  assert.equal(out.hired_workers.length, 1, "one human at a time, no bots");
  assert.equal(out.hired_workers[0].type, "human");
  assert.equal(out.finish_minute, 180, "three one-hour tasks one after the other");
  const bad = (await (await post({ ...request, hire_limits: { human: -2 } })).json()) as { status: string };
  assert.equal(bad.status, "INVALID_INPUT");
});

test("health reports solver available", async () => {
  const r = await fetch(`${url}/health`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { status: "ok", solver_available: true, solver_timeout_ms: 15000 });
});
test("1 valid request", async () => {
  const r = await post(base);
  assert.equal(r.status, 200);
  const j = (await r.json()) as any;
  assert.ok(["OPTIMAL", "FEASIBLE"].includes(j.status));
  assert.equal(j.validator_passed, true);
  assert.ok(j.scheduled_tasks.length >= 1);
});
test("2 empty task list", async () => {
  const j = (await (await post({ ...base, tasks: [] })).json()) as any;
  assert.equal(j.scheduled_tasks.length, 0);
  assert.notEqual(j.status, "INVALID_INPUT");
});
test("3/4 multiple tasks, mandatory scheduled, deps respected", async () => {
  const j = (await (await post(base)).json()) as any;
  assert.equal(j.mandatory_satisfied, true);
  assert.ok(j.scheduled_tasks.some((t: any) => t.id === "m" && t.mandatory));
  const o1 = j.scheduled_tasks.find((t: any) => t.id === "o1"), o2 = j.scheduled_tasks.find((t: any) => t.id === "o2");
  if (o1 && o2) assert.ok(o1.end <= o2.start);
  for (const t of j.scheduled_tasks) assert.ok(!(t.start < "2026-12-07T11:00" && t.end > "2026-12-07T08:00"), "overlaps busy event");
});
test("5 invalid task data is passed through as INVALID_INPUT", async () => {
  const j = (await (await post({ ...base, tasks: [{ id: "x", duration_minutes: -5, priority: 9 }] })).json()) as any;
  assert.equal(j.status, "INVALID_INPUT");
  assert.ok(j.errors.length > 0);
});
test("5b malformed request shape / JSON rejected with 400", async () => {
  assert.equal((await post({ mode: "normal" })).status, 400);
  assert.equal((await post({ ...base, mode: "turbo" })).status, 400);
  assert.equal((await post("{not json")).status, 400);
});
test("6 invalid JSON from solver", async () => {
  await rejects(runSolver(base, { solverPath: process.execPath, args: [fake, "badjson"] }), "SOLVER_BAD_OUTPUT");
  await rejects(runSolver(base, { solverPath: process.execPath, args: [fake, "badshape"] }), "SOLVER_BAD_OUTPUT");
});
test("6b non-zero exit keeps stderr out of the result", async () => {
  await assert.rejects(runSolver(base, { solverPath: process.execPath, args: [fake, "exit3"] }), (e: any) => e.code === "SOLVER_EXIT" && e.details === "boom");
});
test("7 missing solver executable", async () => {
  await rejects(runSolver(base, { solverPath: path.join(path.dirname(fake), "nope.exe") }), "SOLVER_NOT_FOUND");
});
test("8 solver timeout kills the process", async () => {
  const t = Date.now();
  await rejects(runSolver(base, { solverPath: process.execPath, args: [fake, "hang"], timeoutMs: 300 }), "SOLVER_TIMEOUT");
  assert.ok(Date.now() - t < 3000);
});
test("8b client disconnect aborts solver", async () => {
  const ac = new AbortController();
  const p = runSolver(base, { solverPath: process.execPath, args: [fake, "hang"], signal: ac.signal });
  setTimeout(() => ac.abort(), 100);
  await rejects(p, "CLIENT_DISCONNECTED");
});
test("10 repeated and concurrent requests", async () => {
  const rs = await Promise.all(Array.from({ length: 10 }, () => post(base)));
  const js = (await Promise.all(rs.map((r) => r.json()))) as any[];
  assert.ok(js.every((j) => j.score === js[0].score));
});
