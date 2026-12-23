# Build Lazy Planner Frontend – React + TypeScript

## Objective
Build the frontend MVP for Lazy Planner, a personal task scheduling and optimization application.

The frontend must be independent of the scheduling algorithm. Initially, use mock data and mock API responses. The application will later connect to a backend that executes a standalone C++ scheduling solver.

## Tech Stack
- React + TypeScript
- Vite
- Tailwind CSS
- shadcn/ui
- React Router
- Zustand
- React Hook Form + Zod
- Recharts
- FullCalendar or a suitable custom calendar component

## Main Features

### 1. Dashboard
- Weekly overview.
- Total tasks and completed tasks.
- Upcoming tasks.
- Planning score.
- Time utilization.
- Quick navigation.

### 2. Task Management
- Create, edit, delete tasks.
- Task title and description.
- Duration and priority.
- Mandatory and optional tasks.
- Deadline and earliest start.
- Task dependencies.
- Completed status.
- Search, filter and sorting.

### 3. Planning Configuration
- Planning modes: Lazy, Normal, Tryhard.
- Weekly start date.
- Available time configuration.
- Task selection.
- Generate Schedule action.
- Loading and error states.

### 4. Schedule Visualization
- Weekly calendar.
- Time-block visualization.
- Scheduled and unscheduled tasks.
- Task details on click.
- Clear distinction between mandatory and optional tasks.
- Display solver status and validation status.

### 5. Analytics
- Total score.
- Mandatory score and optional score.
- Scheduled task count.
- Unscheduled task count.
- Time utilization.
- Solver runtime.

## Architecture Requirements
- Organize code by feature.
- Define shared TypeScript interfaces for all API request and response objects.
- Keep API calls in a dedicated service layer.
- Keep business logic out of UI components.
- Use Zustand for shared application state.
- Create a mock planner service that follows the same interface as the future real API service.
- Do not implement the scheduling algorithm in JavaScript or TypeScript.
- Do not hardcode solver behavior into components.
- Keep the frontend compatible with future C++ solver improvements.

## Development Strategy
1. Set up project structure and design system.
2. Build the application layout and routing.
3. Implement task management.
4. Implement planning configuration.
5. Implement calendar visualization.
6. Implement analytics.
7. Connect all screens using mock data.
8. Verify responsive behavior and application flows.

Build a cohesive, modern productivity application. Prioritize usability, consistency, maintainability, and clear separation of concerns.

Do not build the backend or modify the C++ solver in this phase.