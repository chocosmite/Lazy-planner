[Tiếng Việt](README.md) · **English**

# Lazy Planner

Lazy Planner plans your week. You list the tasks you want to do, the times you are busy, and how much rest you want
between tasks. A custom scheduling solver then picks which tasks to do and places them on a 7-day timeline so that the
plan scores as high as possible and never breaks a rule.

- **Solver:** custom C++17 engine, no external solver or API. It also runs on its own as a command-line tool.
- **Backend:** small Express + TypeScript service that runs the solver and returns its JSON.
- **Frontend:** React app with task editing, a Gantt chart, saved task sets and ready-made test scenarios.

The full product specification (in Vietnamese) is in [AGENTS.md](AGENTS.md).

## Features

### Scheduling

- **7-day horizon** with fixed busy events and tasks that cannot be split.
- **Task attributes:** duration, priority 1–5, mandatory or optional, optional earliest start and deadline, and
  dependencies (a task starts only after its prerequisites end). Dependency cycles are rejected.
- **Score:** `priority × sqrt(duration / 30)` per task. The solver maximises the score of the tasks it fits in.
- **Mandatory tasks are never dropped silently.** A mandatory threshold can promote every task at or above a priority,
  and prerequisites of mandatory tasks are promoted too.
- **Adjustable gap between tasks:** Lazy (20 min), Normal (10 min) and Hard (5 min) presets, or any value from 0 to 240
  minutes.

### Hiring humans and bots

- Mark a task **"Can be hired out"** to a human, a bot, or either.
- Hired work costs `hourly rate × duration` (defaults: human 12/h, bot 4/h, editable) and ignores your busy events.
- **Individual workers:** hired people are individuals (`human-1`, `human-2`, `bot-1`, …). They work in parallel, each
  does one task at a time, and each has their own timeline. The solver hires as few individuals as it needs.
- **Team limits:** cap how many humans and how many bots may work at the same time (blank = no limit, 0 = none). Tasks
  that allow both kinds fall back to the other kind when one is full or set to 0; a task waits for a free individual
  when its team is busy.
- **Hiring rules per task:** nobody (only you), humans only, bots only, or either.
- **Objectives:**
  - *Best score*: your own time only, no hiring.
  - *Minimize cost*: hire only when the score gained is worth the money.
  - *Fastest completion*: hire in parallel so the whole week finishes sooner.

  Each objective is a weighted trade-off between score, cost and finish time, and the weights can be changed.

### Search quality and honesty

- **Branch & Bound** with upper-bound pruning and a dominance memo, then an **ALNS** pass (Adaptive Large Neighborhood
  Search) that improves the best schedule when time runs out.
- **Honest status:** `OPTIMAL` only when optimality is proven. Otherwise `FEASIBLE` at the time limit, `INFEASIBLE`, or
  `INVALID_INPUT`.
- **Best-effort plan:** if no schedule can keep every mandatory task, the solver builds the most valuable partial plan,
  keeps as many mandatory tasks as it can, and warns about each one it left out.
- **Independent validator** re-checks every solution against all hard constraints before it is returned.

### Interface

- **Gantt chart** with zoom, busy-time shading, a row for you and one row per hired individual, a finish marker, and
  dependency links for the selected task.
- **Saved task sets** (Tasks tab): save, load, rename, overwrite and delete named sets of tasks and settings, kept in
  your browser, plus a **Remove all** button.
- **Built-in test scenarios** that mirror the solver tests: dense week, overloaded week, dependency chains, hiring, and
  best-effort cases.
- Results show status, score split, hiring cost, hired team, finish time, unscheduled tasks with reasons, and warnings.

## Installation

### Requirements

- **Node.js 20 or newer** (with npm)
- **A C++17 compiler**, `g++` 9 or newer (on Windows, MinGW-w64 / WinLibs; on Linux or macOS, GCC or Clang).
  Set the `CXX` environment variable to use another compiler.

### Run everything

```powershell
git clone https://github.com/chocosmite/Lazy-planner.git
cd Lazy-planner
npm run dev
```

`npm run dev` installs the dependencies, compiles the solver if it is missing, and starts both servers:

| Part | URL |
| --- | --- |
| Frontend | http://localhost:5173 |
| Backend API | http://localhost:8787 |

Stop both with Ctrl+C. If port 5173 is busy, run Vite yourself on another port:

```powershell
cd frontend
npx vite --port 5180 --strictPort
```

### Run each part separately

```powershell
# 1. Build the solver (writes backend/bin/lazy_planner.exe, or backend/bin/lazy_planner on Linux/macOS)
cd backend
npm install
npm run build:solver

# 2. Start the API on :8787
npm run dev

# 3. In another terminal, start the frontend
cd ../frontend
npm install
npm run dev
```

The frontend uses the real solver by default. To develop the UI without a backend, set `VITE_USE_MOCK=true` in
`frontend/.env.local` (the mock planner ignores hiring and objectives).

### Use the solver on its own

The solver is a plain command-line program that reads JSON and writes JSON.

```powershell
cd backend
npm run build:solver
.\bin\lazy_planner.exe --input ..\examples\sample_week.json --compact
```

Or build it with CMake, which also builds the unit tests:

```powershell
cmake -S . -B build -G Ninja
cmake --build build
.\build\lazy_planner_solver.exe --input examples\sample_week.json
```

Input and output formats are in [AGENTS.md](AGENTS.md) (Appendix A and B) and the examples are in
[examples/](examples/). Extra input fields beyond the appendix:

| Field | Meaning |
| --- | --- |
| `mode` | `lazy`, `normal`, `tryhard` (alias `hard`) |
| `break_minutes` | Gap between tasks, 0–240, overrides the mode preset |
| `objective` | `score` (default), `min_cost`, `fastest` |
| `cost_weight`, `time_weight` | Override the objective's default weights |
| `hire_rates` | `{"human": 12, "bot": 4}` hourly rates |
| `hire_limits` | `{"human": 2, "bot": 1}` most hired individuals working at once (omit or `null` = no limit, `0` = none) |
| `alns`, `seed` | Switch the ALNS pass on or off, and its random seed |
| task `hire` | `["human"]`, `["bot"]` or both |

Output adds `worker`, `worker_id`, `cost`, `hired_workers`, `total_cost`, `objective_value`, `finish_minute` and
`best_effort`. The backend passes the solver output through unchanged; see [backend/README.md](backend/README.md) for the
HTTP API and environment variables.

## Tests and benchmark

| Command | What it runs |
| --- | --- |
| `npm test` | Backend integration tests against the real solver |
| `npm run test:scenarios` | Every built-in scenario through the solver, plus the saved-set logic |
| `npm run benchmark` | Greedy vs Branch & Bound vs B&B + ALNS, written to [docs/benchmark.md](docs/benchmark.md) |

The solver's own unit tests (32) are in [tests/test_solver.cpp](tests/test_solver.cpp):

```powershell
g++ -std=c++17 -O2 -Iinclude (Get-ChildItem src\*.cpp | Where-Object Name -ne main.cpp).FullName tests\test_solver.cpp -o test_solver.exe
.\test_solver.exe
```

On the generated benchmark weeks (20–80 tasks, 2 s per run), B&B + ALNS scores about 9% higher than a greedy baseline
for *Best score*, 15% for *Fastest completion* and 25% for *Minimize cost*. Most large instances end as `FEASIBLE`, not
`OPTIMAL`, because optimality is not proven there. The report lists every size.

## Project layout

```
src/, include/     C++17 solver (parser, search, ALNS, validator, serializer)
tests/             Solver unit tests and the scenario tests
backend/           Express + TypeScript bridge, with integration tests
frontend/          React 19 + Vite + Tailwind app
scripts/           dev launcher and benchmark
docs/              Benchmark report and solver connection notes
examples/          Sample input files
```

## Limits

- The Branch & Bound bound is loose, so large weeks are rarely proven optimal within the time limit.
- Hired work ignores your busy events and gaps. Without team limits the number of individuals is unlimited.
- Saved task sets live in the browser's local storage, not on a server.

## Re-planning and explanations

- **Lock** a placed task (padlock button in the Scheduled list) to pin it to its current slot, **Done** (check button) to
  leave it out of the next plan, and set **Plan from** to treat everything before a moment as unavailable. Then generate
  again: the solver keeps locked tasks exactly where they are (`fixed_start` per task, `plan_start` for the plan).
- Click a placed task to see why it sits where it does; skipped tasks always say why (no free block that long, lower
  value per hour, broken gap or deadline, and so on).
- See [docs/bound-improvement.md](docs/bound-improvement.md) for the tighter optimality bound and
  [docs/benchmark-cpsat.md](docs/benchmark-cpsat.md) for the comparison with CP-SAT.
