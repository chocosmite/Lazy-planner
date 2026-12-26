import { lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Dashboard } from "./features/dashboard/Dashboard";

// Everything except the landing page is loaded on demand. Analytics pulls in the charts library and Tasks pulls in
// the form/validation libraries, so neither is downloaded until the user opens that page.
const TasksPage = lazy(() => import("./features/tasks/TasksPage").then((m) => ({ default: m.TasksPage })));
const PlanningPage = lazy(() => import("./features/planning/PlanningPage").then((m) => ({ default: m.PlanningPage })));
const TodayPage = lazy(() => import("./features/today/TodayPage").then((m) => ({ default: m.TodayPage })));
const HistoryPage = lazy(() => import("./features/history/HistoryPage").then((m) => ({ default: m.HistoryPage })));
const Analytics = lazy(() => import("./features/analytics/Analytics").then((m) => ({ default: m.Analytics })));

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="today" element={<TodayPage />} />
          <Route path="tasks" element={<TasksPage />} />
          <Route path="plan" element={<PlanningPage />} />
          <Route path="history" element={<HistoryPage />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
