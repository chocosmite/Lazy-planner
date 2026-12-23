// Comparison with a state-of-the-art reference: Lazy Planner's C++ solver vs Google OR-Tools CP-SAT.
//
//   node scripts/compare_cpsat.mjs --python <python with ortools> [--limit 5000] [--seeds 3] [--sizes 20,30,45,60] [--workers 8]
//
// TEST/BENCHMARK ONLY: CP-SAT is a reference, never used by the product (AGENTS.md: no external solver API).
// Both get the same wall-clock budget on identical generated weeks. Every CP-SAT plan is re-checked here against the
// hard rules (busy events, gaps, deadlines, dependencies) so a modelling slip cannot flatter the reference.
import { spawnSync } from "node:child_process";
import { writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generate } from "./lib/instances.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const exe = path.join(root, "backend", "bin", process.platform === "win32" ? "lazy_planner.exe" : "lazy_planner");
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : d; };
const PY = arg("python", "python");
const LIMIT = Number(arg("limit", 5000));
const SEEDS = Number(arg("seeds", 3));
const SIZES = arg("sizes", "20,30,45,60").split(",").map(Number);
const WORKERS = Number(arg("workers", 8));
const OUT = arg("out", path.join(root, "docs", "benchmark-cpsat.md"));
if (!existsSync(exe)) { console.error("Build the solver first (npm run build:solver)."); process.exit(1); }

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "–");
const mins = (ws, s) => Math.round((new Date(s) - new Date(ws + "T00:00")) / 60000);

function ours(instance, objective) {
  const r = spawnSync(exe, ["--compact"], { input: JSON.stringify({ ...instance, objective, time_limit_ms: LIMIT }), encoding: "utf8", maxBuffer: 1 << 26 });
  return JSON.parse(r.stdout);
}
function cpsat(instance, objective, workers) {
  const r = spawnSync(PY, [path.join(root, "scripts", "cpsat_reference.py")], { input: JSON.stringify({ instance, objective, time_limit_s: LIMIT / 1000, workers }), encoding: "utf8", maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}
/** Independent re-check of a CP-SAT plan against the product's hard rules. */
function violations(instance, plan, gap) {
  const by = new Map(instance.tasks.map((t) => [t.id, t]));
  const at = new Map(plan.map((p) => [p.id, p]));
  const bad = [];
  const own = plan.filter((p) => p.who === "self").sort((a, b) => a.start - b.start);
  for (let i = 1; i < own.length; i++) if (own[i].start < own[i - 1].end + gap) bad.push("gap " + own[i].id);
  for (const b of instance.busy_events) {
    const bs = mins(instance.week_start, b.start), be = mins(instance.week_start, b.end);
    for (const p of own) if (p.start < be && p.end > bs) bad.push("busy " + p.id);
  }
  for (const p of plan) {
    const t = by.get(p.id);
    if (t.deadline && p.end > mins(instance.week_start, t.deadline)) bad.push("deadline " + p.id);
    if (p.end > 10080) bad.push("horizon " + p.id);
    for (const d of t.dependencies) { const q = at.get(d); if (!q || q.end > p.start) bad.push("dep " + p.id); }
  }
  for (const t of instance.tasks) if (t.mandatory && !at.has(t.id)) bad.push("mandatory " + t.id);
  return bad;
}

const lines = [];
const log = (s = "") => { console.log(s); lines.push(s); };
log("# Comparison with a state-of-the-art solver (Google OR-Tools CP-SAT)");
log();
log(`Identical generated weeks (see \`scripts/lib/instances.mjs\`), normal mode (10 min gap), **${LIMIT} ms** wall-clock for every solver, ${SEEDS} seeds per size. The same objective is computed for both: score − cost weight × cost − finish weight × finish hours (higher is better).`);
log(`- **Lazy Planner**: the default pipeline (greedy → Branch & Bound → ALNS), single thread, custom C++17.`);
log(`- **CP-SAT 1 thread / ${WORKERS} threads**: a reference model with optional intervals (\`NoOverlap\`), run by \`scripts/cpsat_reference.py\`. Reference only, never part of the product.`);
log(`- **Bound** is CP-SAT's best proven upper bound at the deadline; the gap column is how far Lazy Planner's plan is below it (0% would be proven optimal).`);
log("- Every CP-SAT plan is re-checked against the hard rules; any violation would be listed below.");
log();
let totalBad = 0;
for (const [objective, label] of [["score", "Best score (own time only)"], ["min_cost", "Minimize cost (hiring)"], ["fastest", "Fastest completion (hiring)"]]) {
  log(`## ${label}`);
  log();
  log(`| Tasks | Lazy Planner | CP-SAT 1 thr | CP-SAT ${WORKERS} thr | vs CP-SAT 1 thr | vs CP-SAT ${WORKERS} thr | CP-SAT bound | Gap to bound (ours / CP-SAT ${WORKERS}) | Proven optimal (ours / CP-SAT ${WORKERS}) |`);
  log("|---:|---:|---:|---:|---:|---:|---:|:---:|:---:|");
  for (const n of SIZES) {
    const rows = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      const inst = generate(n, seed);
      const a = ours(inst, objective);
      if (["INFEASIBLE", "INVALID_INPUT", "TIMEOUT"].includes(a.status)) continue;
      const c1 = cpsat(inst, objective, 1);
      const cw = cpsat(inst, objective, WORKERS);
      for (const c of [c1, cw]) if (c.plan) { const v = violations(inst, c.plan, 10); if (v.length) { totalBad++; log(`> VIOLATION n=${n} seed=${seed}: ${v.slice(0, 3).join(", ")}`); } }
      rows.push({ a: a.objective_value, ao: a.status === "OPTIMAL", c1: c1.objective ?? NaN, cw: cw.objective ?? NaN, co: cw.status === "OPTIMAL", bound: cw.bound ?? NaN });
    }
    if (!rows.length) { log(`| ${n} | (all infeasible) | | | | | | | |`); continue; }
    const m = (k) => mean(rows.map((r) => r[k]).filter(Number.isFinite));
    const pct = (x, y) => (Number.isFinite(x) && y !== 0 ? `${x - y >= -0.0005 ? "+" : ""}${(((x - y) / Math.abs(y)) * 100 + 0).toFixed(1).replace("-0.0", "0.0")}%` : "–");
    const gap = (x, b) => (Number.isFinite(b) && b !== 0 ? `${Math.max(0, ((b - x) / Math.abs(b)) * 100).toFixed(1)}%` : "–");
    const bound = Math.min(...rows.map((r) => r.bound).filter(Number.isFinite).concat([Infinity])) === Infinity ? NaN : m("bound");
    log(`| ${n} | ${f1(m("a"))} | ${f1(m("c1"))} | ${f1(m("cw"))} | ${pct(m("a"), m("c1"))} | ${pct(m("a"), m("cw"))} | ${f1(bound)} | ${gap(m("a"), bound)} / ${gap(m("cw"), bound)} | ${rows.filter((r) => r.ao).length}/${rows.length} / ${rows.filter((r) => r.co).length}/${rows.length} |`);
  }
  log();
}
log(totalBad === 0 ? "All CP-SAT plans passed the hard-rule re-check, so the reference model is equivalent to the product rules." : `**${totalBad} CP-SAT plan(s) violated a hard rule; see the notes above.**`);
writeFileSync(OUT, lines.join("\n") + "\n");
console.log(`\nWritten to ${OUT}`);
