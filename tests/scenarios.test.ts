// Runs every built-in test scenario (frontend/src/mocks/scenarios.ts) through the real C++ solver and checks the
// documented expectation, and tests the save / load logic of "Saved task sets".
//   npm run test:scenarios
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { builtinScenarios } from "../frontend/src/mocks/scenarios.ts";
import { buildSolverRequest, validatePlannerInput } from "../frontend/src/lib/taskValidation.ts";
import { cloneData, loadUserSaves, persistUserSaves } from "../frontend/src/lib/savedSets.ts";
import type { SavedData, SavedSet } from "../frontend/src/types/saves.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const exe = path.join(root, "backend", "bin", process.platform === "win32" ? "lazy_planner.exe" : "lazy_planner");

function solve(data: SavedData, timeLimitMs = 2500): Record<string, any> {
  const request = {
    ...buildSolverRequest(data.tasks, data.busyEvents, data.weekStart, {
      mode: data.mode,
      breakMinutes: data.breakMinutes,
      threshold: data.mandatoryPriorityThreshold,
      objective: data.objective,
      costWeight: data.costWeight,
      timeWeight: data.timeWeight,
      humanRate: data.humanRate,
      botRate: data.botRate,
      maxHumans: data.maxHumans ?? null,
      maxBots: data.maxBots ?? null,
    }),
    time_limit_ms: timeLimitMs,
  };
  const res = spawnSync(exe, ["--compact"], { input: JSON.stringify(request), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  assert.equal(res.status, 0, `solver exited ${res.status}: ${res.stderr}`);
  return JSON.parse(res.stdout);
}

const scenarios = builtinScenarios();

test("there is a built-in scenario for every case the solver tests cover", () => {
  const ids = scenarios.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, "ids are unique");
  for (const wanted of ["dense", "dense-fastest", "dense-mincost", "dense-gap30", "overloaded", "chains", "best-effort-threshold", "best-effort-conflict", "hiring-rescue", "hire-none", "hire-human-only", "hire-bot-only", "hire-either", "hire-team-limit", "hire-no-bots"]) {
    assert.ok(ids.includes(`builtin-${wanted}`), `missing scenario ${wanted}`);
  }
  assert.ok(scenarios.every((s) => s.builtin && s.expect));
});

for (const scenario of scenarios) {
  test(`scenario "${scenario.name}" passes frontend validation and matches its expectation`, () => {
    const d = scenario.data;
    // The planner UI must accept the data, otherwise the Generate button would refuse it.
    const issues = validatePlannerInput(d.tasks, d.busyEvents, d.weekStart, d.mode);
    assert.deepEqual(issues, [], `frontend validation: ${issues.map((i) => i.message).join("; ")}`);

    const out = solve(d);
    const expect = scenario.expect!;
    assert.ok(expect.statuses.includes(out.status), `status ${out.status} not in ${expect.statuses.join("/")}`);
    assert.equal(out.validator_passed, true, "independent validator");
    assert.equal(out.best_effort === true, expect.bestEffort === true, "best-effort flag");
    if (expect.bestEffort) {
      assert.equal(out.mandatory_satisfied, false);
      assert.ok(out.warnings.some((w: string) => w.includes("best-effort")), "a warning is given");
    } else {
      assert.equal(out.mandatory_satisfied, true);
    }
    if (expect.minScheduled !== undefined) assert.ok(out.scheduled_tasks.length >= expect.minScheduled, `scheduled ${out.scheduled_tasks.length} < ${expect.minScheduled}`);
    if (expect.maxScheduled !== undefined) assert.ok(out.scheduled_tasks.length <= expect.maxScheduled, `scheduled ${out.scheduled_tasks.length} > ${expect.maxScheduled}`);
    if (expect.hired === true) assert.ok(out.hired_minutes > 0 && out.total_cost > 0, "something was hired");
    if (expect.hired === false) assert.equal(out.hired_minutes, 0);
    if (expect.onlyKinds) {
      for (const t of out.scheduled_tasks.filter((x: any) => x.worker !== "self")) assert.ok(expect.onlyKinds.includes(t.worker), `${t.id} hired as ${t.worker}`);
    }
    const team = (kind: string) => (out.hired_workers ?? []).filter((w: any) => w.type === kind).length;
    if (expect.maxHiredHumans !== undefined) assert.ok(team("human") <= expect.maxHiredHumans, `${team("human")} humans`);
    if (expect.maxHiredBots !== undefined) assert.ok(team("bot") <= expect.maxHiredBots, `${team("bot")} bots`);

    // Every hired individual has their own timeline: tasks sharing a worker id never overlap, and the team summary matches.
    const hiredTasks = out.scheduled_tasks.filter((t: any) => t.worker !== "self");
    const byWorker = new Map<string, any[]>();
    for (const t of hiredTasks) {
      assert.ok(typeof t.worker_id === "string" && t.worker_id.startsWith(`${t.worker}-`), `worker id on ${t.id}`);
      byWorker.set(t.worker_id, [...(byWorker.get(t.worker_id) ?? []), t]);
    }
    for (const list of byWorker.values()) {
      list.sort((a, b) => a.start.localeCompare(b.start));
      for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].end <= list[i].start, "one individual, one task at a time");
    }
    assert.deepEqual((out.hired_workers ?? []).map((w: any) => w.id).sort(), [...byWorker.keys()].sort());
    for (const w of out.hired_workers ?? []) assert.equal(w.tasks, byWorker.get(w.id)!.length);
  });
}

class FakeStorage {
  items = new Map<string, string>();
  getItem(key: string) { return this.items.get(key) ?? null; }
  setItem(key: string, value: string) { this.items.set(key, value); }
}

test("saves round-trip through storage; built-ins are never persisted", () => {
  const storage = new FakeStorage();
  const [dense, conflict] = scenarios as [SavedSet, SavedSet];
  const mine: SavedSet = { id: "save-1", name: "Exam week", createdAt: "2026-12-21T10:00:00.000Z", data: cloneData(conflict.data) };
  persistUserSaves([mine, dense], storage);
  const loaded = loadUserSaves(storage);
  assert.equal(loaded.length, 1, "built-in scenario was not stored");
  assert.equal(loaded[0]!.name, "Exam week");
  assert.deepEqual(loaded[0]!.data, conflict.data);
  assert.equal(loaded[0]!.builtin, false);
});

test("a loaded save solves exactly like the original data", () => {
  const storage = new FakeStorage();
  const original = scenarios.find((s) => s.id === "builtin-hiring-rescue")!;
  persistUserSaves([{ id: "save-2", name: "Rescue", createdAt: "2026-12-21T10:00:00.000Z", data: cloneData(original.data) }], storage);
  const restored = loadUserSaves(storage)[0]!;
  const a = solve(original.data);
  const b = solve(restored.data);
  assert.equal(b.status, a.status);
  assert.equal(b.score, a.score);
  assert.equal(b.total_cost, a.total_cost);
});

test("cloneData shares nothing with the source", () => {
  const source = scenarios[0]!.data;
  const copy = cloneData(source);
  copy.tasks[0]!.title = "changed";
  copy.busyEvents.pop();
  assert.notEqual(source.tasks[0]!.title, "changed");
  assert.notEqual(source.busyEvents.length, copy.busyEvents.length);
});

test("corrupt or hand-edited storage is ignored instead of crashing", () => {
  const storage = new FakeStorage();
  storage.setItem("lazy-planner.saved-sets.v1", "{not json");
  assert.deepEqual(loadUserSaves(storage), []);
  storage.setItem("lazy-planner.saved-sets.v1", JSON.stringify({ not: "an array" }));
  assert.deepEqual(loadUserSaves(storage), []);
  const good: SavedSet = { id: "ok", name: "Good", createdAt: "2026-12-21T10:00:00.000Z", data: cloneData(scenarios[0]!.data) };
  storage.setItem("lazy-planner.saved-sets.v1", JSON.stringify([good, { id: "bad", name: "No data" }, { id: 5 }, null, { ...good, id: "bad2", data: { tasks: "nope" } }]));
  const loaded = loadUserSaves(storage);
  assert.deepEqual(loaded.map((s) => s.id), ["ok"]);
  assert.deepEqual(loadUserSaves(undefined), []);
});

test("overloaded week: switching the objective makes the solver hire humans/bots", () => {
  const base = scenarios.find((s) => s.id === "builtin-overloaded")!.data;
  assert.ok(base.tasks.some((t) => (t.hire?.length ?? 0) > 0), "some tasks can be hired out");
  assert.equal(solve(base, 1500).hired_minutes, 0, "Best score never hires");
  for (const objective of ["fastest", "min_cost"] as const) {
    const out = solve({ ...base, objective }, 2500);
    assert.equal(out.validator_passed, true);
    assert.ok(out.hired_minutes > 0 && out.hired_workers.length > 0, `${objective} hires someone`);
  }
});

test("hiring rules are diverse: every dense task set mixes nobody / human only / bot only / either", () => {
  const rules = new Set(scenarios.find((s) => s.id === "builtin-dense")!.data.tasks.map((t) => (t.hire ?? []).join("+")));
  assert.deepEqual([...rules].sort(), ["", "bot", "bot+human", "human"].sort().map((r) => (r === "bot+human" ? "human+bot" : r)).sort());
});

test("team limits: a smaller team never finishes sooner, and individuals never exceed the limit", () => {
  const base = scenarios.find((s) => s.id === "builtin-hire-either")!.data;
  const finish = (maxHumans: number | null, maxBots: number | null) => {
    const out = solve({ ...base, maxHumans, maxBots }, 1500);
    assert.equal(out.validator_passed, true);
    assert.ok(maxHumans === null || out.hired_workers.filter((w: any) => w.type === "human").length <= maxHumans);
    assert.ok(maxBots === null || out.hired_workers.filter((w: any) => w.type === "bot").length <= maxBots);
    return out.objective_value as number;
  };
  const unlimited = finish(null, null);
  const none = finish(0, 0);
  assert.ok(unlimited >= none - 1e-6, "hiring never hurts the objective when it is allowed");
});

// ---- re-planning (locks, done, plan from) and explanations ------------------------------------------------------------
import { explainScheduled, explainUnscheduled, type ExplainContext } from "../frontend/src/lib/explain.ts";
import type { Task, BusyEvent } from "../frontend/src/types/task.ts";

function runRequest(request: Record<string, unknown>): Record<string, any> {
  const res = spawnSync(exe, ["--compact"], { input: JSON.stringify({ ...request, time_limit_ms: 1500 }), encoding: "utf8", maxBuffer: 1 << 26 });
  return JSON.parse(res.stdout);
}
const WEEK = "2026-12-07";
const replanSettings = { mode: "normal" as const, breakMinutes: 10, threshold: 0, objective: "score" as const, costWeight: null, timeWeight: null, humanRate: 12, botRate: 4 };
const mk = (id: string, minutes: number, priority: number, extra: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, duration_minutes: minutes, priority, mandatory: false, dependencies: [], ...extra,
});
const nights: BusyEvent[] = Array.from({ length: 7 }, (_, d) => ({
  id: `n${d}`, title: "Night",
  start: `2026-12-${String(7 + d).padStart(2, "0")}T00:00`, end: `2026-12-${String(7 + d).padStart(2, "0")}T08:00`,
}));

test("re-plan: a locked task keeps its slot, a done task disappears, plan_start blocks the past", () => {
  const tasks = [mk("a", 60, 5), mk("b", 90, 4), mk("c", 45, 3, { dependencies: ["a"] }), mk("d", 30, 2)];
  const first = runRequest(buildSolverRequest(tasks, nights, WEEK, replanSettings));
  const a1 = first.scheduled_tasks.find((t: any) => t.id === "a");
  assert.ok(a1);

  // Lock "a" where it is, finish "d", and plan only from Wednesday 12:00.
  const next = tasks.map((t) => (t.id === "a" ? { ...t, fixed_start: "2026-12-09T14:00" } : t.id === "d" ? { ...t, done: true } : t));
  const second = runRequest(buildSolverRequest(next, nights, WEEK, { ...replanSettings, planStart: "2026-12-09T12:00" }));
  assert.equal(second.validator_passed, true);
  const a2 = second.scheduled_tasks.find((t: any) => t.id === "a");
  assert.equal(a2.start, "2026-12-09T14:00");
  assert.ok(!second.scheduled_tasks.some((t: any) => t.id === "d"), "a done task is not planned again");
  for (const t of second.scheduled_tasks) assert.ok(t.start >= "2026-12-09T12:00", `${t.id} starts after the plan start`);
  void a1;
});

test("re-plan: a done prerequisite no longer blocks its dependants", () => {
  const tasks = [mk("p", 60, 5, { done: true }), mk("q", 60, 4, { dependencies: ["p"] })];
  const res = runRequest(buildSolverRequest(tasks, nights, WEEK, replanSettings));
  assert.notEqual(res.status, "INVALID_INPUT");
  assert.ok(res.scheduled_tasks.some((t: any) => t.id === "q"));
});

test("explanations: every placed task and every skipped task gets a reason", () => {
  // Far more work than the week holds, so some optional tasks are skipped.
  const tasks = Array.from({ length: 30 }, (_, i) => mk(`t${i}`, 240, 1 + (i % 5)));
  const res = runRequest(buildSolverRequest(tasks, nights, WEEK, replanSettings));
  const ctx: ExplainContext = { weekStart: WEEK, tasks, busyEvents: nights, scheduled: res.scheduled_tasks, breakMinutes: 10 };
  assert.ok(res.scheduled_tasks.length > 0 && res.unscheduled_tasks.length > 0);
  for (const st of res.scheduled_tasks) assert.ok(explainScheduled(st, ctx).length > 10, `placed ${st.id} is explained`);
  for (const u of res.unscheduled_tasks) {
    const why = explainUnscheduled(u, ctx);
    assert.ok(why && why.length > 10, `skipped ${u.id} is explained`);
  }
});

// ---- weekly (weekday-based) busy events -----------------------------------------------------------------------------
import { expandBusyEvents } from "../frontend/src/lib/recurrence.ts";

test("weekly busy events follow the real weekday of each date, including overnight and clipping", () => {
  // 2026-12-27 is a Sunday; the window runs Sun 27 Dec .. Sat 2 Jan.
  const start = "2026-12-27";
  const office = { id: "o", title: "Office", start: "", end: "", repeat: { days: [0, 1, 2, 3, 4], start: "09:00", end: "17:00" } };
  const out = expandBusyEvents([office], start);
  assert.equal(out.length, 5, "Mon-Fri inside a Sun-Sat window");
  assert.equal(out[0].start, "2026-12-28T09:00");
  assert.ok(out.every((e) => e.end.endsWith("T17:00")));

  const night = { id: "n", title: "Sleep", start: "", end: "", repeat: { days: [0, 1, 2, 3, 4, 5, 6], start: "22:00", end: "08:00" } };
  const nights = expandBusyEvents([night], start);
  assert.equal(nights[0].start, "2026-12-27T00:00", "the night before the window is clipped to its start");
  assert.equal(nights[0].end, "2026-12-27T08:00");
  assert.equal(nights[nights.length - 1].end, "2027-01-03T00:00", "the last night is clipped to the window end");

  const oneOff = { id: "x", title: "Dentist", start: "2026-12-30T10:00", end: "2026-12-30T11:00" };
  assert.deepEqual(expandBusyEvents([oneOff], start), [oneOff]);

  const res = runRequest(buildSolverRequest([mk("a", 60, 3)], [office, night], start, replanSettings));
  assert.notEqual(res.status, "INVALID_INPUT");
  assert.equal(res.validator_passed, true);
});

// ---- autosave and plan history ---------------------------------------------------------------------------------------
import { loadWorkspace, persistWorkspace } from "../frontend/src/lib/workspace.ts";
import { loadHistory, persistHistory, compareSnapshots, MAX_SNAPSHOTS } from "../frontend/src/lib/history.ts";

function memoryStorage(limit = Infinity) {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if ([...m.entries()].reduce((n, [key, val]) => n + (key === k ? 0 : val.length), 0) + v.length > limit) throw new Error("quota");
      m.set(k, v);
    },
    removeItem: (k: string) => void m.delete(k),
  };
}

function snapshotOf(i: number) {
  const data = { tasks: [mk("a", 60, 3)], busyEvents: [], weekStart: WEEK, mode: "normal" as const, breakMinutes: 10, mandatoryPriorityThreshold: 0, objective: "score" as const, costWeight: null, timeWeight: null, humanRate: 12, botRate: 4 };
  const result = runRequest(buildSolverRequest(data.tasks, [], WEEK, replanSettings)) as any;
  return { id: `s${i}`, createdAt: new Date(2026, 11, 20, 10, i).toISOString(), planStart: null, data, result };
}

test("autosave: the workspace survives a round trip and rejects garbage", () => {
  const storage = memoryStorage();
  assert.equal(loadWorkspace(storage), null);
  const s = snapshotOf(0);
  assert.equal(persistWorkspace({ data: s.data, planStart: "2026-12-08T09:00", result: s.result }, storage), true);
  const back = loadWorkspace(storage)!;
  assert.equal(back.planStart, "2026-12-08T09:00");
  assert.equal(back.data.tasks[0].id, "a");
  assert.equal(back.result?.scheduled_tasks.length, 1);
  storage.setItem("lazy-planner.workspace.v1", "{not json");
  assert.equal(loadWorkspace(storage), null);
  storage.setItem("lazy-planner.workspace.v1", JSON.stringify({ data: { tasks: "x" } }));
  assert.equal(loadWorkspace(storage), null);
});

test("history: newest first, capped, skips corrupt entries, survives a full quota, compares plans", () => {
  const storage = memoryStorage();
  const many = Array.from({ length: MAX_SNAPSHOTS + 5 }, (_, i) => snapshotOf(i));
  const kept = persistHistory(many, storage);
  assert.equal(kept.length, MAX_SNAPSHOTS);
  assert.equal(loadHistory(storage).length, MAX_SNAPSHOTS);

  storage.setItem("lazy-planner.history.v1", JSON.stringify([many[0], { id: "bad" }, 7]));
  assert.equal(loadHistory(storage).length, 1);

  const tiny = memoryStorage(JSON.stringify(many[0]).length * 3);
  const fitted = persistHistory(many.slice(0, 10), tiny);
  assert.ok(fitted.length >= 1 && fitted.length <= 3, `kept ${fitted.length} within the quota`);
  assert.equal(fitted[0].id, "s0", "the newest plan is the one that is kept");

  const better = { ...many[1], result: { ...many[1].result, score: many[1].result.score + 5 } };
  assert.equal(compareSnapshots(better, many[1]).score, 5);
});

// ---- today view -------------------------------------------------------------------------------------------------------
import { groupToday, timeStats, replanStamp } from "../frontend/src/lib/today.ts";

test("today view groups tasks, tracks actual time and picks a re-plan moment", () => {
  const sched = (id: string, start: string, end: string) => ({ id, title: id, start, end, priority: 3, mandatory: false, score: 1 }) as any;
  const tasks = [mk("old", 60, 3), mk("early", 30, 3, { done: true, actual_minutes: 45 }), mk("later", 60, 3), mk("tomorrow", 60, 3)];
  const now = new Date(2026, 11, 28, 12, 7); // Mon 28 Dec 12:07
  const list = [
    sched("old", "2026-12-27T09:00", "2026-12-27T10:00"), // yesterday, not done -> behind
    sched("early", "2026-12-28T08:00", "2026-12-28T08:30"), // today, done
    sched("later", "2026-12-28T15:00", "2026-12-28T16:00"), // today, upcoming
    sched("tomorrow", "2026-12-29T09:00", "2026-12-29T10:00"),
  ];
  const g = groupToday(list, tasks, now);
  assert.deepEqual(g.behind.map((s) => s.id), ["old"]);
  assert.deepEqual(g.today.map((s) => s.id), ["early", "later"]);
  assert.equal(g.next, null, "today has tasks, so no 'coming up' block");

  const stats = timeStats(g.today, tasks);
  assert.deepEqual([stats.done, stats.total, stats.plannedMinutes, stats.actualMinutes], [1, 2, 30, 45]);

  const empty = groupToday([sched("tomorrow", "2026-12-29T09:00", "2026-12-29T10:00")], tasks, now);
  assert.equal(empty.next?.date, "2026-12-29");

  assert.equal(replanStamp(now, "2026-12-27"), "2026-12-28T12:10");
  assert.equal(replanStamp(new Date(2026, 11, 20, 9, 0), "2026-12-27"), null, "before the window: plan the whole window");
});
