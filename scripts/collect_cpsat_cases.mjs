// Collects per-instance results of Lazy Planner (default greedy -> B&B -> ALNS pipeline) and CP-SAT for a chart.
//   node scripts/collect_cpsat_cases.mjs --python <python with ortools> [--limit 5000] [--seeds 6] [--sizes 20,30,45,60,80] [--workers 8]
// Output: docs/cpsat-cases.json (one record per instance and objective). TEST/BENCHMARK ONLY.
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
const SEEDS = Number(arg("seeds", 6));
const SIZES = arg("sizes", "20,30,45,60,80").split(",").map(Number);
const WORKERS = Number(arg("workers", 8));
const OUT = arg("out", path.join(root, "docs", "cpsat-cases.json"));
if (!existsSync(exe)) { console.error("Build the solver first."); process.exit(1); }

const ours = (inst, objective) => JSON.parse(spawnSync(exe, ["--compact"], { input: JSON.stringify({ ...inst, objective, time_limit_ms: LIMIT }), encoding: "utf8", maxBuffer: 1 << 26 }).stdout);
const cpsat = (instance, objective) => {
  const r = spawnSync(PY, [path.join(root, "scripts", "cpsat_reference.py")], { input: JSON.stringify({ instance, objective, time_limit_s: LIMIT / 1000, workers: WORKERS }), encoding: "utf8", maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
};

const records = [];
for (const objective of ["score", "min_cost", "fastest"]) {
  for (const tasks of SIZES) {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const inst = generate(tasks, seed);
      const a = ours(inst, objective);
      if (["INFEASIBLE", "INVALID_INPUT", "TIMEOUT"].includes(a.status)) continue;
      const c = cpsat(inst, objective);
      records.push({ objective, tasks, seed, ours: a.objective_value, oursStatus: a.status, cpsat: c.objective ?? null, cpsatStatus: c.status, bound: c.bound ?? null });
      console.log(objective, tasks, seed, a.objective_value, c.objective);
    }
  }
}
writeFileSync(OUT, JSON.stringify({ limitMs: LIMIT, workers: WORKERS, seeds: SEEDS, records }, null, 1));
console.log("written", OUT, records.length);
