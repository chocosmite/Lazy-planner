# Lazy Planner — Frontend

React + TypeScript frontend for the Lazy Planner weekly scheduler, built from the
spec in `docs/build-req.md`. It is a standalone app in this repository; the C++
solver in the parent directory is not modified.

## Status

By default the app calls the backend (`POST /api/planner/solve`, `GET /api/planner/health`), which runs the
C++ solver; see `../backend/README.md`. From the repo root, `npm run dev` starts both. Set `VITE_USE_MOCK=true`
to use the clearly labelled mock service (`src/api/mockScheduler.ts`) when developing the UI without a backend.
The app contains no scheduling logic of its own.

## Stack

- React 19 + TypeScript (strict), Vite 7
- Tailwind CSS 4, small local UI primitives (`src/components/ui`)
- Zustand for state, React Router for navigation
- React Hook Form + Zod for task form validation
- Recharts for analytics charts

Deliberately absent: scheduling logic in the app. The only place that produces a
schedule is `src/api/mockScheduler.ts`, which is mock scaffolding, not the
solver. The real service boundary is `src/api/plannerClient.ts`, which talks to
the backend and maps the C++ JSON contract.

## Scripts

```
npm install
npm run dev       # http://localhost:5173
npm run typecheck # tsc --noEmit
npm run build     # typecheck + production build into dist/
npm run preview   # serve the production build
```

## Environment

Copy `.env.example` to `.env`:

```
VITE_USE_MOCK=false         # default: real C++ solver via the backend; true = mock only
VITE_API_URL=http://localhost:8787   # backend base URL when not mocking
```

## Structure

```
src/
  api/
    plannerClient.ts       HTTP client for the real backend (timeout, error codes)
    mockScheduler.ts       MOCK greedy placement, never claims OPTIMAL
    index.ts               service selection between mock and backend
  store/plannerStore.ts    tasks, busy events, week/mode, result, generate flow
  features/
    dashboard/             overview, stats, upcoming tasks, plan summary
    tasks/                 task list, search/filter/sort, add/edit form, delete confirm
    planning/              configuration, busy events, calendar, generate + result
    analytics/             score charts, metrics, scheduled table
  components/
    WeekCalendar.tsx       7-day grid with busy blocks and task blocks
    ResultPanel.tsx        status, score split, utilization, lists, diagnostics
    ui/                    button, badge, card, dialog, fields
  types/                   C++ wire contract (planner.ts) and app models (task.ts)
  lib/                     date/minutes helpers and request validation
  mocks/seed.ts            initial demo data (mirrors examples/test_input.json)
```

Wire contract: request and response fields match `src/serializer.cpp` in the C++
repo. The C++ serializer omits `errors`, `warnings` and `diagnostics` when empty
and never emits `week_start`, so those are optional in `types/planner.ts`.

## Verified in this build

Dev server at `localhost:5173`, exercised end to end:

- Add task (dialog submits, list updates, closes), edit task (prefilled, saves),
  delete task (confirmation dialog, dependency references stripped), add busy event.
- Generate schedule with the mock: FEASIBLE, 4 scheduled / 2 unscheduled on the
  seeded week, score and utilization shown, unscheduled reasons listed.
- Impossible mandatory task (9000 minutes): INFEASIBLE panel, mandatory NOT
  satisfied, validator failed, all 7 tasks listed unscheduled, task list intact.
- Calendar labels verified against time-of-day after fixing an off-by-12h bug for
  Tuesday/Wednesday events.
- Analytics with a result: charts and scheduled table render.
- Form validation blocks a deadline that leaves less time than the duration.

Two real bugs were found and fixed during that pass: the dialog footer sat
outside the `<form>` so the submit button never submitted, and the duration
input used `step={15}` so 90 minutes was a native-validation-invalid value.

## Known limitations

- Mock service only; no backend, so `solver_runtime_ms` is always 0 and status is
  FEASIBLE rather than a solver verdict.
- No persistence: tasks and busy events live in memory and reset on reload.
- No drag-and-drop rescheduling, no busy-event editing beyond add/delete, no
  authentication, no mobile-specific navigation (sidebar collapses but there is
  no bottom nav).
- The 960 KB bundle is not code-split; routes could be lazy-loaded.
