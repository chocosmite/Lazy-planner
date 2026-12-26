# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People with more to do than a week allows: students, professionals, freelancers, and anyone with too many tasks. There is no single persona; the user is whoever sits down to plan the coming week.

They arrive with a pile of tasks (duration, priority, optional deadline or earliest start, dependencies, some mandatory) and a set of fixed commitments (classes, meetings, nights). The job is to get a week plan they can trust without hand-fitting every block, then to live with that plan day by day: tick tasks off, note how long they really took, and re-plan when the day goes differently.

## Product Purpose

Lazy Planner builds a 7-day plan. A custom C++17 solver chooses which tasks to do and when, maximising a score (`priority x sqrt(duration / 30)`) while never breaking a hard rule: the horizon, busy events, non-overlap, earliest start, deadlines, dependencies and the chosen gap between tasks. The user can also let some tasks be hired out to humans or bots (cost proportional to time, optional team limits) to save their own time or finish sooner.

Success: the user declares a week of tasks and busy time, chooses a gap style and objective, and gets back a validated schedule shown on a Gantt chart, together with the tasks that did not fit and the score, each with a plain-language reason. The plan stays useful after it is made: the app remembers the user's work, keeps a history of past plans, and supports a daily loop (done, actual time, re-plan). The UI is a presentation and interaction layer; the solver is the decision core and runs independently of the UI.

## Positioning

A solver that decides, and never lies about it. It selects and places tasks rather than just displaying a calendar, and it is honest about the result: mandatory tasks are never dropped silently, `OPTIMAL` is reported only when optimality is proven (otherwise `FEASIBLE` at the time limit), hard constraints are never broken to raise the score, and every plan is re-checked by an independent validator. When no plan can keep every mandatory task it returns the best partial plan with a warning instead of nothing.

## Operating Context

- Weekly planning sessions: edit tasks and busy events (one-off by date, or repeating weekly by weekday), pick a gap (Lazy / Normal / Hard), pick an objective (Best score, Minimize cost, Fastest completion), generate, read the Gantt chart (hover a block for its details and why it sits there) and the unscheduled list, adjust, regenerate.
- The planning window opens tomorrow by the real clock and runs 7 days; it may start on any weekday.
- Daily loop: the Today page lists today's planned tasks, lets the user mark them done with the minutes they really took, shows what is behind schedule and offers "Re-plan the rest from now". Placed tasks can be locked in their slot and "Plan from" blocks everything before a chosen moment; done tasks are left out of the next plan.
- Memory: tasks, busy events, settings and the last plan are autosaved in the browser; every generated plan is kept (newest 30) on the History page, which can compare with the previous plan, restore the inputs, delete, and export JSON.
- A custom C++17 CLI solver speaks JSON; an Express + TypeScript bridge runs it; a React frontend presents it (Overview, Today, Tasks, Planning, History and Analytics screens).
- Task sets can be saved, reloaded, renamed, overwritten and cleared; built-in test scenarios mirror the solver tests.
- Runs locally (`npm run dev`: frontend on 5173, backend on 8787); all user data lives in the browser (localStorage).

## Capabilities and Constraints

- 7-day planning horizon, fixed busy events, tasks of fixed duration that cannot be split, priority 1 to 5.
- Mandatory and optional tasks, deadline, earliest start, dependencies (no cycles), mandatory priority threshold with dependency closure.
- Re-planning inputs: `fixed_start` per task pins a task to its slot (treated as mandatory, never hired) and `plan_start` per request blocks the past; a lock that contradicts its deadline is invalid input.
- Task time windows by weekday (for example "weekends only") are not supported by the solver; weekday-based planning applies only to busy events.
- Adjustable gap between tasks (0 to 240 minutes) with presets Lazy (20), Normal (10) and Hard (5; wire value `tryhard`).
- Hiring: per task, nobody / human only / bot only / either; hourly rates (default human 12, bot 4); hired people are individuals (`human-1`, `bot-2`), each with a timeline of one task at a time; optional limits on how many humans and bots work at once.
- Objectives are weighted trade-offs between score, cost and finish time. Search is Branch and Bound (with a bound that counts hired value as free, nests capacity by deadline, charges gaps and bounds finish time) plus ALNS; small weeks (about 16 tasks for Fastest and Minimize cost, 22 for Best score) are usually proven `OPTIMAL`, larger ones end `FEASIBLE`. Statuses are `OPTIMAL`, `FEASIBLE`, `INFEASIBLE`, `TIMEOUT`, `INVALID_INPUT`.
- No external solver or API: the solver is custom C++17 (a project requirement from the specification, `AGENTS.md`, written in Vietnamese).
- UI must show status, score, unscheduled tasks with reasons and warnings (transparency principle). The solver must stay usable and testable without the frontend.
- Data is per browser: no accounts, no sync across devices (Export JSON on the History page is the backup). Logged actual times are stored but not yet used to improve estimates.
- Not decided: accessibility standard, authentication or server-side persistence, any pricing or business model. Mobile has a bottom navigation bar but no dedicated mobile design pass.

## Brand Commitments

- The name is **Lazy Planner**.
- The gap labels **Lazy / Normal / Hard** are fixed wording (Hard is the display name for the `tryhard` mode).
- Voice: plain, direct and honest about uncertainty; no invented guarantees.

## Evidence on Hand

- `docs/benchmark.md`: measured results of greedy vs Branch and Bound vs Branch and Bound + ALNS on generated weeks (20 to 80 tasks).
- `docs/benchmark-cpsat.md`: comparison with Google CP-SAT as a test-only reference (CP-SAT is never part of the product); `docs/bound-improvement.md`: effect of the tighter optimality bound.
- `examples/` sample weeks and the specification's JSON appendices.
- Built-in test scenarios in the app (dense week, overloaded week, dependency chains, hiring rules, best-effort cases).
- No testimonials, user research, pricing or deployment evidence exists; do not fabricate any.

## Product Principles

1. Never silently drop a mandatory task: say what was left out and why.
2. Report certainty honestly: `OPTIMAL` only when proven, otherwise `FEASIBLE`.
3. Never break a hard constraint to raise the score.
4. Be transparent: always show status, score, hired cost and unscheduled tasks.
5. The solver decides; the interface presents and lets the user steer.

## Accessibility & Inclusion

No accessibility standard has been set. Undecided; record rather than assume.
