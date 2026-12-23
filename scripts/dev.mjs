// One command for local development: builds the solver if missing, installs deps if missing,
// then runs the backend (port 8787) and the frontend (port 5173) together. Ctrl+C stops both.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backend = path.join(root, "backend");
const frontend = path.join(root, "frontend");
const exe = path.join(backend, "bin", process.platform === "win32" ? "lazy_planner.exe" : "lazy_planner");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function run(cwd, args) {
  const r = spawnSync(npm, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

for (const dir of [backend, frontend]) {
  if (!existsSync(path.join(dir, "node_modules"))) run(dir, ["install"]);
}
if (!existsSync(exe)) run(backend, ["run", "build:solver"]);

const children = [];
function start(name, cwd, color) {
  const child = spawn(npm, ["run", "dev"], { cwd, shell: process.platform === "win32", env: { ...process.env, VITE_USE_MOCK: "false" } });
  const tag = `\x1b[${color}m[${name}]\x1b[0m `;
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (d) => process.stdout.write(String(d).split(/\r?\n/).filter(Boolean).map((l) => tag + l).join("\n") + "\n"));
  }
  child.on("exit", (code) => { console.log(`${tag}exited (${code})`); shutdown(code ?? 0); });
  children.push(child);
}

let closing = false;
function shutdown(code) {
  if (closing) return;
  closing = true;
  for (const c of children) {
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore" });
    else c.kill("SIGTERM");
  }
  process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

start("backend", backend, 36);
start("frontend", frontend, 35);
console.log("Lazy Planner: open http://localhost:5173 (real C++ solver; Ctrl+C stops both)");
