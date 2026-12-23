// Benchmark: greedy baseline vs Branch & Bound alone vs Branch & Bound + ALNS, on generated weeks.
//
//   node scripts/benchmark.mjs [--limit 3000] [--seeds 5] [--sizes 20,30,45,60,80] [--out docs/benchmark.md]
//
// Every run uses the real solver executable (backend/bin/lazy_planner) with the same total time limit, so
// "B&B" and "B&B + ALNS" get exactly the same budget. The greedy baseline is the first depth-first dive of the search
// (reported by the solver itself). Every schedule is also checked by the solver's independent validator.
import { spawnSync } from "node:child_process";
import { writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const exe = path.join(root, "backend", "bin", process.platform === "win32" ? "lazy_planner.exe" : "lazy_planner");
if (!existsSync(exe)) {
  console.error("Solver not built. Run: npm run build:solver --prefix backend");
  process.exit(1);
}

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const LIMIT = Number(arg("limit", 3000));
const SEEDS = Number(arg("seeds", 5));
const SIZES = arg("sizes", "20,30,45,60,80").split(",").map(Number);
const OUT = arg("out", path.join(root, "docs", "benchmark.md"));

// ---- deterministic instance generator ---------------------------------------------------------------------------
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pad = (n) => String(n).padStart(2, "0");
function at(day, hour, minute = 0) {
  const b = new Date("2026-12-07T00:00:00");
  b.setDate(b.getDate() + day);
  return `${b.getFullYear()}-${pad(b.getMonth() + 1)}-${pad(b.getDate())}T${pad(hour)}:${pad(minute)}`;
}

/** A week with nights busy (22:00-08:00) and about `load` x the free time worth of tasks. */
function generate(n, seed, load = 1.3, mandatoryRate = 0.06) {
  const r = rng(seed * 7919 + n);
  const pick = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  const free = 7 * 14 * 60;
  const avg = Math.min(240, Math.max(20, Math.round((free * load) / n / 15) * 15));
  const tasks = [];
  for (let i = 0; i < n; i++) {
    const duration = Math.max(15, Math.round((avg * (0.4 + 1.2 * r())) / 15) * 15);
    const task = { id: `t${i}`, title: `Task ${i}`, duration_minutes: duration, priority: pick(1, 5), mandatory: r() < mandatoryRate, dependencies: [] };
    if (r() < 0.3) task.deadline = at(pick(1, 6), 22);
    if (i > 0 && r() < 0.25) task.dependencies.push(`t${pick(Math.max(0, i - 6), i - 1)}`);
    if (r() < 0.5) task.hire = r() < 0.3 ? ["human", "bot"] : ["bot"];
    tasks.push(task);
  }
  const busy = [{ id: "n-start", title: "Night", start: at(0, 0), end: at(0, 8) }];
  for (let d = 0; d < 6; d++) busy.push({ id: `n${d}`, title: "Night", start: at(d, 22), end: at(d + 1, 8) });
  busy.push({ id: "n6", title: "Night", start: at(6, 22), end: at(6, 23, 59) });
  return { week_start: "2026-12-07", mode: "normal", busy_events: busy, tasks };
}

function solve(instance, extra) {
  const res = spawnSync(exe, ["--compact"], { input: JSON.stringify({ ...instance, time_limit_ms: LIMIT, ...extra }), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) throw new Error(`solver exited ${res.status}: ${res.stderr}`);
  const out = JSON.parse(res.stdout);
  const greedy = (out.diagnostics ?? []).map((d) => /Greedy baseline objective (-?[\d.]+)/.exec(d)).find(Boolean);
  return { ...out, greedy_objective: greedy ? Number(greedy[1]) : null };
}

// ---- scenarios ---------------------------------------------------------------------------------------------------
const SCENARIOS = [
  { name: "Best score (own time only)", extra: { objective: "score" } },
  { name: "Fastest completion (hiring)", extra: { objective: "fastest" } },
  { name: "Minimize cost (hiring)", extra: { objective: "min_cost" } },
];

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "–");
const pct = (a, b) => (b !== 0 && Number.isFinite(a) && Number.isFinite(b) ? `${(((a - b) / Math.abs(b)) * 100).toFixed(1)}%` : "–");

const lines = [];
const log = (s = "") => { console.log(s); lines.push(s); };

log("# Benchmark: greedy vs Branch & Bound vs Branch & Bound + ALNS");
log();
log(`Generated weeks (nights busy, about 130% of the free time in tasks, 6% mandatory, 30% with deadlines, 25% with a dependency, half hireable), ${SEEDS} seeds per size, normal mode (10 min gap).`);
log(`Every solver run gets the same total budget of **${LIMIT} ms**. "Greedy" is the first depth-first dive of the search, "B&B" is the exact search alone (\`alns:false\`), "B&B + ALNS" is the default pipeline (60% B&B, then ALNS).`);
log("Objective value = score − cost weight × cost − finish weight × finish hours (equal to the plain score for \"Best score\"). Higher is better.");
log();

let allValid = true;
for (const scenario of SCENARIOS) {
  log(`## ${scenario.name}`);
  log();
  log("| Tasks | Greedy | B&B | B&B + ALNS | ALNS vs greedy | ALNS vs B&B | Proven optimal (B&B / +ALNS) | Cost (B&B → +ALNS) | Time ms (B&B / +ALNS) |");
  log("|---:|---:|---:|---:|---:|---:|:---:|:---:|:---:|");
  const totals = { g: [], b: [], a: [] };
  for (const n of SIZES) {
    const rows = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      const instance = generate(n, seed);
      const bb = solve(instance, { ...scenario.extra, alns: false });
      const al = solve(instance, { ...scenario.extra, alns: true });
      for (const o of [bb, al]) {
        if (o.status === "INFEASIBLE" || o.status === "INVALID_INPUT" || o.status === "TIMEOUT") continue;
        if (!o.validator_passed || !o.mandatory_satisfied) allValid = false;
      }
      if (["INFEASIBLE", "INVALID_INPUT", "TIMEOUT"].includes(bb.status) || ["INFEASIBLE", "INVALID_INPUT", "TIMEOUT"].includes(al.status)) continue;
      rows.push({ g: bb.greedy_objective ?? al.greedy_objective ?? NaN, b: bb.objective_value, a: al.objective_value, bs: bb.status, as: al.status, bc: bb.total_cost, ac: al.total_cost, bt: bb.solver_runtime_ms, at: al.solver_runtime_ms });
    }
    if (rows.length === 0) { log(`| ${n} | (all ${SEEDS} generated weeks infeasible) | | | | | | | |`); continue; }
    const g = mean(rows.map((x) => x.g).filter(Number.isFinite));
    const b = mean(rows.map((x) => x.b));
    const a = mean(rows.map((x) => x.a));
    totals.g.push(g); totals.b.push(b); totals.a.push(a);
    const opt = (key) => rows.filter((x) => x[key] === "OPTIMAL").length;
    const dg = a - g, db = a - b;
    log(
      `| ${n} | ${f1(g)} | ${f1(b)} | ${f1(a)} | ${dg >= 0 ? "+" : ""}${f1(dg)} (${pct(a, g)}) | ${db >= 0 ? "+" : ""}${f1(db)} (${pct(a, b)}) | ${opt("bs")}/${rows.length} · ${opt("as")}/${rows.length} | ${f1(mean(rows.map((x) => x.bc)))} → ${f1(mean(rows.map((x) => x.ac)))} | ${Math.round(mean(rows.map((x) => x.bt)))} / ${Math.round(mean(rows.map((x) => x.at)))} |`,
    );
  }
  log();
  if (totals.a.length) {
    log(`Average over sizes: greedy ${f1(mean(totals.g))}, B&B ${f1(mean(totals.b))}, B&B + ALNS ${f1(mean(totals.a))} (ALNS vs greedy ${pct(mean(totals.a), mean(totals.g))}, vs B&B ${pct(mean(totals.a), mean(totals.b))}).`);
    log();
  }
}

// ---- best-effort cases: mandatory tasks that cannot all fit -----------------------------------------------------------
// Heavy weeks (about 200% load, 60% of the tasks mandatory) where no schedule can keep every mandatory task. Before the
// best-effort mode the solver returned nothing for these. Greedy = the solver's first search dives (1 ms budget, no ALNS).
const BE_SIZES = SIZES.filter((n) => n >= 30);
log("## Best-effort plans (no schedule can keep every mandatory task)");
log();
log(`Own time only (objective "score"). Weeks are generated at about 200% load with 60% mandatory tasks and kept only when the solver reports a best-effort plan (all mandatory tasks cannot fit). Before best-effort mode, every one of these returned **no schedule at all** (0 mandatory kept, score 0).`);
log("Order of value: keep as many mandatory tasks (by score) as possible, then fill the rest by score. \"Mandatory kept\" is the share of the mandatory score that made it into the plan.");
log();
log("The plan is ranked by mandatory score kept first, so that is the headline comparison; total score (mandatory + optional) is shown for reference and can differ in the other direction.");
log();
log("| Tasks | Cases | Mandatory tasks | Mandatory tasks kept (greedy / B&B / +ALNS) | Mandatory score kept (greedy / B&B / +ALNS) | ALNS vs greedy (mandatory score) | ALNS vs B&B (mandatory score) | Total score (greedy / B&B / +ALNS) |");
log("|---:|---:|---:|:---:|:---:|:---:|:---:|:---:|");
const beTotals = { g: [], b: [], a: [] };
for (const n of BE_SIZES) {
  const rows = [];
  let tried = 0;
  for (let seed = 1; seed <= SEEDS * 3 && rows.length < SEEDS; seed++) {
    tried++;
    const instance = generate(n, seed, 2.0, 0.6);
    const al = solve(instance, { objective: "score", alns: true });
    if (!al.best_effort) continue;  // this week happened to be satisfiable
    const bb = solve(instance, { objective: "score", alns: false });
    const gr = solve(instance, { objective: "score", alns: false, time_limit_ms: 1 });
    for (const o of [gr, bb, al]) if (!o.validator_passed) allValid = false;
    const mandatoryTotal = (o) => o.scheduled_tasks.filter((t) => t.mandatory).length + o.unscheduled_tasks.filter((t) => t.mandatory).length;
    const kept = (o) => o.scheduled_tasks.filter((t) => t.mandatory).length;
    const mandScore = (o) => o.mandatory_score;
    const totalMand = mandatoryTotal(al);
    rows.push({ total: totalMand, gk: kept(gr), bk: kept(bb), ak: kept(al), gm: mandScore(gr), bm: mandScore(bb), am: mandScore(al), gs: gr.score, bs: bb.score, as: al.score });
  }
  if (rows.length === 0) { log(`| ${n} | 0 of ${tried} | (no infeasible weeks generated) | | | | | | | |`); continue; }
  const m = (k) => mean(rows.map((x) => x[k]));
  const keptCell = (k) => `${f1(m(k))} (${((m(k) / m("total")) * 100).toFixed(0)}%)`;
  beTotals.g.push(m("gm")); beTotals.b.push(m("bm")); beTotals.a.push(m("am"));
  const dg = m("am") - m("gm"), db = m("am") - m("bm");
  log(
    `| ${n} | ${rows.length} | ${f1(m("total"))} | ${keptCell("gk")} / ${keptCell("bk")} / ${keptCell("ak")} | ${f1(m("gm"))} / ${f1(m("bm"))} / ${f1(m("am"))} | ${dg >= 0 ? "+" : ""}${f1(dg)} (${pct(m("am"), m("gm"))}) | ${db >= 0 ? "+" : ""}${f1(db)} (${pct(m("am"), m("bm"))}) | ${f1(m("gs"))} / ${f1(m("bs"))} / ${f1(m("as"))} |`,
  );
}
log();
if (beTotals.a.length) {
  log(`Average mandatory score kept over sizes: greedy ${f1(mean(beTotals.g))}, B&B ${f1(mean(beTotals.b))}, B&B + ALNS ${f1(mean(beTotals.a))} (ALNS vs greedy ${pct(mean(beTotals.a), mean(beTotals.g))}, vs B&B ${pct(mean(beTotals.a), mean(beTotals.b))}). The previous behaviour kept 0 on every one of these weeks.`);
  log();
}

log(allValid ? "All schedules passed the independent validator (every hard constraint). In the first three sections every mandatory task was kept; best-effort plans deliberately leave out the mandatory tasks counted above." : "**WARNING: some schedules failed validation.**");
log();
writeFileSync(OUT, lines.join("\n") + "\n");
console.log(`\nWritten to ${OUT}`);
