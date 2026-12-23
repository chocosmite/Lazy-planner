// Compiles the C++17 solver from ../src into bin/lazy_planner(.exe).
import { spawnSync } from "node:child_process";
import { readdirSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const srcDir = path.join(root, "src");
const exe = path.join(root, "backend", "bin", process.platform === "win32" ? "lazy_planner.exe" : "lazy_planner");
const sources = readdirSync(srcDir).filter((f) => f.endsWith(".cpp")).map((f) => path.join(srcDir, f));

mkdirSync(path.dirname(exe), { recursive: true });
const cxx = process.env.CXX ?? "g++";
const args = ["-std=c++17", "-O2", "-I", path.join(root, "include"), ...sources, "-o", exe];
const r = spawnSync(cxx, args, { stdio: "inherit" });
if (r.error) {
  console.error(`Could not run ${cxx}: ${r.error.message}. Set CXX to a C++17 compiler.`);
  process.exit(1);
}
if (r.status !== 0) process.exit(r.status ?? 1);
console.log(`Built ${exe}`);
