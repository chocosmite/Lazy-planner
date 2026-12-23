// Deterministic instance generator shared by the benchmark scripts.
// ---- deterministic instance generator ---------------------------------------------------------------------------
export function rng(seed) {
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
export function at(day, hour, minute = 0) {
  const b = new Date("2026-12-07T00:00:00");
  b.setDate(b.getDate() + day);
  return `${b.getFullYear()}-${pad(b.getMonth() + 1)}-${pad(b.getDate())}T${pad(hour)}:${pad(minute)}`;
}

/** A week with nights busy (22:00-08:00) and about `load` x the free time worth of tasks. */
export function generate(n, seed, load = 1.3, mandatoryRate = 0.06) {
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

