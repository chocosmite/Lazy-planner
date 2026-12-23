import { DEFAULT_HIRE_RATES, MODE_BREAK_MINUTES, type BusyEvent, type Task } from "../types/task";
import type { SavedData, SavedSet } from "../types/saves";
import { HIRE_PATTERNS, SEED_MODE, SEED_WEEK_START, at, seedBusyEvents, seedTasks } from "./seed";

/**
 * Built-in test scenarios. They mirror the solver tests in tests/test_solver.cpp, so every case the tests exercise can be
 * loaded into the planner with one click. tests/scenarios.test.ts runs each one through the real solver and checks `expect`.
 */

const BUILTIN_CREATED_AT = "2026-12-21T00:00:00.000Z";

function base(overrides: Partial<SavedData>): SavedData {
  return {
    tasks: [],
    busyEvents: [],
    weekStart: SEED_WEEK_START,
    mode: SEED_MODE,
    breakMinutes: MODE_BREAK_MINUTES[SEED_MODE],
    mandatoryPriorityThreshold: 0,
    objective: "score",
    costWeight: null,
    timeWeight: null,
    humanRate: DEFAULT_HIRE_RATES.human,
    botRate: DEFAULT_HIRE_RATES.bot,
    maxHumans: null,
    maxBots: null,
    ...overrides,
  };
}

/** Deterministic pseudo random numbers so a scenario is identical on every load. */
function lcg(seed: number) {
  let state = seed >>> 0;
  return (lo: number, hi: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return lo + (state >>> 8) % (hi - lo + 1);
  };
}

/** Only Monday 08:00-09:40 is free: 100 minutes for the whole week. */
function singleSlotBusy(): BusyEvent[] {
  return [
    { id: "busy-before", title: "Busy", start: at(0, 0), end: at(0, 8) },
    { id: "busy-after", title: "Busy", start: at(0, 9, 40), end: at(6, 23, 59) },
  ];
}

function overloadedWeek(): Task[] {
  const rnd = lcg(2026);
  const freeMinutes = 7 * 14 * 60 - 1; // nights are busy; the last day ends one minute early
  const tasks: Task[] = [];
  let total = 0;
  let id = 0;
  while (total < (freeMinutes * 14) / 10) {
    const duration = 30 * rnd(1, 6);
    total += duration;
    const deadlineDay = rnd(0, 2) === 0 ? rnd(2, 7) : null;
    tasks.push({
      id: `o${id}`,
      title: `Task ${id + 1}`,
      duration_minutes: duration,
      priority: rnd(1, 5),
      mandatory: id < 4,
      dependencies: [],
      // All four hiring rules appear (nobody, human only, bot only, either), so changing the objective makes the solver hire.
      hire: HIRE_PATTERNS[id % 4].slice(),
      ...(deadlineDay !== null ? { deadline: deadlineDay < 7 ? at(deadlineDay, 0) : at(6, 23, 59) } : {}),
    });
    id += 1;
  }
  return tasks;
}

function dependencyChains(): Task[] {
  const tasks: Task[] = [];
  let id = 0;
  for (let chain = 0; chain < 6; chain += 1) {
    for (let k = 0; k < 5; k += 1) {
      tasks.push({
        id: `c${id}`,
        title: `Chain ${chain + 1} · step ${k + 1}`,
        duration_minutes: 150 + 30 * (k % 3),
        priority: 1 + (id % 5),
        mandatory: k === 4 && chain < 2,
        dependencies: k > 0 ? [`c${id - 1}`] : [],
        hire: HIRE_PATTERNS[id % 4].slice(),
      });
      id += 1;
    }
  }
  return tasks;
}

/** Gives every task the hiring rule picked by `rule` (indexes the four patterns: none, human, bot, either). */
function withHire(tasks: Task[], rule: (index: number) => number): Task[] {
  return tasks.map((task, index) => ({ ...task, hire: HIRE_PATTERNS[rule(index)].slice() }));
}

const mk = (id: string, name: string, description: string, data: SavedData, expect: SavedSet["expect"]): SavedSet => ({
  id: `builtin-${id}`,
  name,
  description,
  createdAt: BUILTIN_CREATED_AT,
  builtin: true,
  data,
  expect,
});

export function builtinScenarios(): SavedSet[] {
  const dense = () => base({ tasks: seedTasks(), busyEvents: seedBusyEvents() });
  return [
    mk(
      "dense",
      "Dense week · 49 tasks",
      "Varied durations, 35 dependency links, about 30 blank minutes a day. Everything fits and is proven optimal.",
      dense(),
      { statuses: ["OPTIMAL"], minScheduled: 49, maxScheduled: 49, hired: false },
    ),
    mk(
      "dense-fastest",
      "Dense week · Fastest completion (hiring)",
      "The dense week with bots and humans allowed on some tasks. Hiring runs tasks in parallel so the week ends sooner.",
      { ...dense(), objective: "fastest" },
      { statuses: ["FEASIBLE", "OPTIMAL"], hired: true },
    ),
    mk(
      "dense-mincost",
      "Dense week · Minimize cost (hiring)",
      "Same tasks; hiring is only worth it when the score gained beats the cost, so almost nothing is bought.",
      { ...dense(), objective: "min_cost" },
      { statuses: ["FEASIBLE", "OPTIMAL"], minScheduled: 45 },
    ),
    mk(
      "dense-gap30",
      "Dense week · 30 minute gap",
      "A custom 30 minute gap no longer fits a full day, so some tasks are left out.",
      { ...dense(), mode: "normal", breakMinutes: 30 },
      { statuses: ["OPTIMAL", "FEASIBLE"], maxScheduled: 48 },
    ),
    mk(
      "hire-none",
      "Hiring · nobody can be hired",
      "Fastest completion, but no task allows a human or a bot, so everything stays on your own time and nothing is hired.",
      { ...dense(), objective: "fastest", tasks: withHire(seedTasks(), () => 0) },
      { statuses: ["OPTIMAL"], hired: false },
    ),
    mk(
      "hire-human-only",
      "Hiring · humans only",
      "Fastest completion, every other task can only go to a human (no bots), so the hired team is humans.",
      { ...dense(), objective: "fastest", tasks: withHire(seedTasks(), (i) => (i % 2 === 0 ? 1 : 0)) },
      { statuses: ["FEASIBLE", "OPTIMAL"], hired: true, onlyKinds: ["human"] },
    ),
    mk(
      "hire-bot-only",
      "Hiring · bots only",
      "Fastest completion, every other task can only go to a bot (no humans), so the hired team is bots.",
      { ...dense(), objective: "fastest", tasks: withHire(seedTasks(), (i) => (i % 2 === 0 ? 2 : 0)) },
      { statuses: ["FEASIBLE", "OPTIMAL"], hired: true, onlyKinds: ["bot"] },
    ),
    mk(
      "hire-either",
      "Hiring · humans or bots",
      "Fastest completion, every other task allows either kind; the cheaper bot is used unless a limit forces a human.",
      { ...dense(), objective: "fastest", tasks: withHire(seedTasks(), (i) => (i % 2 === 0 ? 3 : 0)) },
      { statuses: ["FEASIBLE", "OPTIMAL"], hired: true },
    ),
    mk(
      "hire-team-limit",
      "Hiring · team of 1 human + 1 bot",
      "Mixed hiring rules, Fastest completion, at most 1 human and 1 bot working at the same time. Each hired individual has a timeline.",
      { ...dense(), objective: "fastest", maxHumans: 1, maxBots: 1 },
      { statuses: ["FEASIBLE", "OPTIMAL"], hired: true, maxHiredHumans: 1, maxHiredBots: 1 },
    ),
    mk(
      "hire-no-bots",
      "Hiring · bot limit 0 (humans only)",
      "Mixed hiring rules with the bot limit set to 0: tasks that allowed a bot go to a human or stay with you.",
      { ...dense(), objective: "fastest", maxBots: 0 },
      { statuses: ["FEASIBLE", "OPTIMAL"], hired: true, onlyKinds: ["human"], maxHiredBots: 0 },
    ),
    mk(
      "overloaded",
      "Overloaded week · about 78 tasks",
      "About 140% of the free time, some deadlines, 4 mandatory tasks, a mix of hiring rules (nobody, human only, bot only, either). Best score uses only your time; Minimize cost or Fastest completion also hires humans and bots.",
      base({
        tasks: overloadedWeek(),
        busyEvents: seedBusyEvents(),
        mode: "normal",
        breakMinutes: MODE_BREAK_MINUTES.normal,
      }),
      { statuses: ["FEASIBLE"], minScheduled: 30 },
    ),
    mk(
      "chains",
      "Dependency chains · 30 tasks",
      "Six chains of five tasks in Lazy mode, two chains mandatory. Every order and gap is checked by the validator.",
      base({
        tasks: dependencyChains(),
        busyEvents: seedBusyEvents(),
        mode: "lazy",
        breakMinutes: MODE_BREAK_MINUTES.lazy,
      }),
      { statuses: ["OPTIMAL", "FEASIBLE"], minScheduled: 10 },
    ),
    mk(
      "best-effort-threshold",
      "Best effort · Lazy mode, priority 4+ mandatory",
      "The threshold makes whole days mandatory; they do not fit with 20 minute gaps. Expect a warning and a partial plan.",
      { ...dense(), mode: "lazy", breakMinutes: MODE_BREAK_MINUTES.lazy, mandatoryPriorityThreshold: 4 },
      { statuses: ["INFEASIBLE"], bestEffort: true, minScheduled: 30 },
    ),
    mk(
      "best-effort-conflict",
      "Best effort · two mandatory tasks, one slot",
      "Only 100 minutes are free but two 90 minute tasks are mandatory. The more valuable one is kept, with a warning.",
      base({
        tasks: [
          { id: "a", title: "Mandatory A (priority 5)", duration_minutes: 90, priority: 5, mandatory: true, dependencies: [] },
          { id: "b", title: "Mandatory B (priority 2)", duration_minutes: 90, priority: 2, mandatory: true, dependencies: [] },
          { id: "c", title: "Optional C", duration_minutes: 10, priority: 5, mandatory: false, dependencies: [] },
        ],
        busyEvents: singleSlotBusy(),
      }),
      { statuses: ["INFEASIBLE"], bestEffort: true, minScheduled: 1, maxScheduled: 1 },
    ),
    mk(
      "hiring-rescue",
      "Hiring rescues a mandatory task",
      "Same single 100 minute slot, but task B can be hired out to a bot, so both mandatory tasks are done (Minimize cost).",
      base({
        tasks: [
          { id: "a", title: "Mandatory A", duration_minutes: 90, priority: 5, mandatory: true, dependencies: [] },
          { id: "b", title: "Mandatory B (bot allowed)", duration_minutes: 90, priority: 2, mandatory: true, dependencies: [], hire: ["bot"] },
        ],
        busyEvents: singleSlotBusy(),
        objective: "min_cost",
      }),
      { statuses: ["OPTIMAL"], minScheduled: 2, maxScheduled: 2, hired: true },
    ),
  ];
}
