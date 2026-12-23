# Task: Integrate React + Vite Frontend with Existing C++ Lazy Planner Solver

## 1. Objective

Integrate the existing React + Vite frontend with the standalone C++ Lazy Planner solver.

The current C++ solver is implemented in a single `main.cpp` file and already supports:
- JSON input.
- JSON output.
- Reading input from stdin or an input file.
- Writing output to stdout or an output file.
- Compact JSON output.

Build a backend bridge that allows the React frontend to send planning requests and receive scheduling results from the C++ executable.

**This task is strictly about integration. Do not redesign the UI or rewrite the scheduling algorithm.**

## 2. First: Inspect the Existing Project

Before making changes:

1. Inspect the complete frontend project structure.
2. Identify the existing task data models and TypeScript interfaces.
3. Identify the task creation, editing, and deletion flows.
4. Identify the planning configuration components.
5. Identify the calendar and schedule visualization components.
6. Inspect the existing C++ solver source code and its actual JSON input/output format.
7. Identify the current package manager and development scripts.

Do not assume that the frontend follows a particular architecture.

Do not duplicate existing functionality.

Do not replace existing components unless necessary.

## 3. Backend Implementation

Use Node.js + Express + TypeScript unless the repository already has a backend framework that should be reused.

Create a backend service responsible for executing the C++ solver.

Suggested structure:

backend/
├── src/
│   ├── routes/
│   │   └── planner.routes.ts
│   ├── controllers/
│   │   └── planner.controller.ts
│   ├── services/
│   │   └── solver.service.ts
│   ├── types/
│   │   └── planner.types.ts
│   ├── config/
│   │   └── solver.config.ts
│   └── server.ts
├── bin/
│   └── lazy_planner.exe
└── package.json

Adapt this structure to the existing repository when appropriate.

### Solver Execution

The backend must:

1. Receive a planning request from React.
2. Validate the request.
3. Serialize the request into JSON.
4. Execute the compiled C++ solver using Node.js `child_process.spawn`.
5. Send JSON through the solver's stdin.
6. Collect stdout and stderr separately.
7. Parse stdout as JSON.
8. Validate the returned JSON structure.
9. Return the solver result to React.

Use argument arrays rather than shell command concatenation.

Do not construct executable commands from user-provided input.

Use a configurable executable path.

Do not write temporary input/output files unless absolutely necessary.

Do not treat stderr output as successful JSON output.

Handle:
- Executable not found.
- Compilation failure.
- Non-zero exit code.
- Invalid JSON output.
- Solver timeout.
- Process termination.
- Invalid request.
- Unexpected solver errors.

Make sure child processes are terminated when the request times out or the client disconnects.

## 4. API Design

Implement the following endpoints:

### POST /api/planner/solve

Receives a planning request and executes the solver.

Request and response formats MUST follow the actual C++ solver implementation.

Do not invent or silently rename JSON fields.

### GET /api/planner/health

Returns backend health and solver availability.

Example:

{
  "status": "ok",
  "solver_available": true
}

The health endpoint must check whether the configured executable exists and is accessible.

## 5. Frontend Integration

Connect the existing React application to the backend.

Requirements:

- Create or reuse a dedicated API service.
- Keep API calls outside UI components.
- Use the existing TypeScript models whenever possible.
- Add request and response interfaces based on the actual C++ JSON schema.
- Use environment variables for the backend API URL.
- Configure Vite development proxy if appropriate.

The planning flow should work as follows:

1. User creates or edits tasks.
2. User configures planning settings.
3. User clicks Generate Schedule.
4. React collects the current planning data.
5. React sends the request to the backend.
6. Backend executes the C++ solver.
7. Backend returns the JSON result.
8. React updates the schedule visualization.
9. React displays score, solver status, scheduled tasks, and unscheduled tasks.

## 6. UI Behavior

Preserve the current UI design.

Only modify existing components where integration requires it.

Implement:

- Loading state while the solver is running.
- Disable repeated Generate Schedule submissions while a request is active.
- Display meaningful error messages.
- Display solver execution time.
- Display scheduled and unscheduled tasks.
- Preserve the user's task data when solver execution fails.
- Allow the user to generate a new schedule after editing tasks.

Do not create fake solver results in production mode.

Mock data may remain available for frontend development, but it must be clearly separated from the real solver service.

## 7. C++ Solver Requirements

Do not modify the optimization algorithm.

Preserve the existing C++ solver's JSON input/output contract.

Compile the solver using the appropriate compiler and standard based on the source code.

For example:

g++ -std=c++17 -O2 main.cpp -o lazy_planner

Do not assume C++17 if the source code requires a different standard.

Verify that the executable can:
- Receive JSON from stdin.
- Return valid JSON through stdout.
- Handle invalid input.
- Execute successfully from the backend process.

If the solver source needs minor integration fixes, explain them and make only the necessary changes.

## 8. Testing

Perform end-to-end integration tests.

Test cases:

1. Valid planning request.
2. Empty task list.
3. Multiple tasks.
4. Mandatory and optional tasks.
5. Invalid task data.
6. Invalid JSON response.
7. Missing solver executable.
8. Solver timeout.
9. Backend unavailable.
10. Repeated planning requests.

Verify that the returned schedule is displayed correctly in the existing UI.

Do not mark tests as passed without actually executing them.

## 9. Development Experience

Provide scripts to run the frontend and backend conveniently.

For example:

Frontend:
npm run dev

Backend:
npm run dev

Solver:
Compiled automatically during backend setup or through a dedicated build script.

Document the required environment variables and setup instructions.

## 10. Constraints

- Do not redesign the frontend.
- Do not replace the existing UI framework.
- Do not rewrite the C++ solver.
- Do not move scheduling logic into JavaScript.
- Do not hardcode sample results into production flows.
- Do not silently change the JSON contract.
- Do not introduce unnecessary dependencies.
- Preserve existing project functionality.
- Keep frontend, backend, and solver loosely coupled.

## 11. Final Deliverables

After implementation, provide:

1. Summary of inspected architecture.
2. Files created and modified.
3. Backend API documentation.
4. Actual request/response JSON examples.
5. Build and run instructions.
6. Integration test results.
7. Known limitations and remaining issues.

Start by inspecting the existing repository. Implement incrementally, test each integration layer, and avoid unnecessary changes.