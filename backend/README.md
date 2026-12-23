# Lazy Planner — Backend bridge

Express + TypeScript service that runs the standalone C++17 solver (`../src`) and returns its JSON to the frontend.
No scheduling logic lives here. The solver's JSON contract is passed through unchanged.

## Setup

```
cd backend
npm install
npm run build:solver   # g++ -std=c++17 -O2 ../src/*.cpp -> bin/lazy_planner(.exe); set CXX to override the compiler
npm run dev            # http://localhost:8787
npm test               # needs the solver built; 12 integration tests
```

Everything at once from the repo root (installs deps and builds the solver if missing, then starts
backend :8787 and frontend :5173, using the real solver by default):

```
npm run dev
```

The frontend only uses the mock when `VITE_USE_MOCK=true`.

## Environment variables (see `.env.example`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | 8787 | API port |
| `SOLVER_PATH` | `bin/lazy_planner(.exe)` | Solver executable |
| `SOLVER_TIMEOUT_MS` | 15000 | Solver is killed after this long |
| `MAX_BODY_KB` | 512 | Request body limit |
| `CORS_ORIGIN` | http://localhost:5173 | Extra allowed origin; any `localhost`/`127.0.0.1` origin is also allowed |

## API

### `GET /api/planner/health`
`200 {"status":"ok","solver_available":true,"solver_timeout_ms":15000}`; `503` with `"status":"degraded","solver_available":false` if the executable is missing.

### `POST /api/planner/solve`
Body = solver input (see `../AGENTS.md` Appendix A and `frontend/src/types/planner.ts`). The backend checks only the shape
(`week_start` string, `mode` lazy|normal|tryhard, `tasks`/`busy_events` arrays); the solver does the semantic validation.
Response = solver output unchanged, including `status: "INVALID_INPUT"` with `errors` for bad task data (HTTP 200).

Backend errors: `{"code","message","details?"}`

| HTTP | code | Cause |
| --- | --- | --- |
| 400 / 413 | `INVALID_REQUEST` | Malformed JSON, wrong shape, body or list too large |
| 499 | `CLIENT_DISCONNECTED` | Client went away; solver killed |
| 502 | `SOLVER_EXIT` / `SOLVER_BAD_OUTPUT` | Non-zero exit (stderr in `details`), non-JSON or wrong-shape stdout |
| 503 | `SOLVER_NOT_FOUND` | Executable missing or not startable |
| 504 | `SOLVER_TIMEOUT` | Exceeded `SOLVER_TIMEOUT_MS`; solver killed |

The solver is started with `spawn` (no shell), a fixed argument array and the request on stdin; stderr is never parsed as output.
