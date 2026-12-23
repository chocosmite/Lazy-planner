import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { usePlannerStore } from "../../store/plannerStore";
import { Badge } from "../../components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { formatTime, parseDateOnly } from "../../lib/dates";

export function Analytics() {
  const result = usePlannerStore((state) => state.result);
  const serviceMode = usePlannerStore((state) => state.serviceMode);

  if (!result) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold text-slate-900">Analytics</h1>
        <Card>
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-slate-800">No plan to analyse</p>
            <p className="mt-1 text-sm text-slate-500">
              Generate a schedule to see score breakdowns, utilization and task metrics.
            </p>
            <Link to="/plan">
              <Button className="mt-4">Go to planning</Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const byPriority = [5, 4, 3, 2, 1].map((priority) => {
    const tasks = result.scheduled_tasks.filter((task) => task.priority === priority);
    return {
      priority: `P${priority}`,
      score: Number(tasks.reduce((sum, task) => sum + task.score, 0).toFixed(2)),
      tasks: tasks.length,
    };
  });

  const split = [
    { name: "Mandatory", value: result.mandatory_score },
    { name: "Optional", value: result.optional_score },
  ];

  const scheduled = [...result.scheduled_tasks].sort((a, b) => a.start.localeCompare(b.start));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Analytics</h1>
          <p className="mt-1 text-sm text-slate-500">
            Metrics for the latest plan · {serviceMode === "mock" ? "mock planner" : "C++ solver"}
          </p>
        </div>
        <Badge tone={serviceMode === "mock" ? "amber" : "green"}>
          {serviceMode === "mock" ? "Mock data" : "Solver output"}
        </Badge>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">Total score</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{result.score.toFixed(2)}</p>
          <p className="mt-1 text-xs text-slate-500">
            {result.mandatory_score.toFixed(2)} + {result.optional_score.toFixed(2)}
          </p>
        </Card>
        <Card>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">Time utilization</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">
            {(result.time_utilization * 100).toFixed(1)}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {result.total_scheduled_minutes} of {result.available_minutes} available minutes
          </p>
        </Card>
        <Card>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">Tasks</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">
            {result.scheduled_tasks.length}
            <span className="text-sm font-normal text-slate-400"> / {result.scheduled_tasks.length + result.unscheduled_tasks.length}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {result.unscheduled_tasks.length} unscheduled
          </p>
        </Card>
        <Card>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">Solver time</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{result.solver_runtime_ms} ms</p>
          <p className="mt-1 text-xs text-slate-500">
            {result.status} · validator {result.validator_passed ? "passed" : "failed"}
          </p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Score by priority</CardTitle>
            <CardDescription>Scheduled task score per priority level.</CardDescription>
          </CardHeader>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byPriority}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="priority" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="score" fill="#6366f1" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Score split</CardTitle>
            <CardDescription>Mandatory versus optional contribution.</CardDescription>
          </CardHeader>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={split} dataKey="value" nameKey="name" innerRadius="45%" outerRadius="80%">
                  {split.map((entry) => (
                    <Cell key={entry.name} fill={entry.name === "Mandatory" ? "#e11d48" : "#6366f1"} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Scheduled tasks</CardTitle>
          <CardDescription>Chronological order of the latest plan.</CardDescription>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-mist text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">Start</th>
                <th className="px-3 py-2 font-medium">End</th>
                <th className="px-3 py-2 font-medium">Task</th>
                <th className="px-3 py-2 font-medium">Priority</th>
                <th className="px-3 py-2 font-medium">Type</th>
                <th className="px-3 py-2 font-medium">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {scheduled.map((task) => (
                <tr key={task.id}>
                  <td className="px-3 py-2 text-slate-700">
                    {parseDateOnly(task.start.slice(0, 10)).toLocaleDateString(undefined, {
                      weekday: "short",
                      day: "2-digit",
                      month: "short",
                    })}{" "}
                    {formatTime(
                      Number(task.start.slice(11, 13)) * 60 + Number(task.start.slice(14, 16)),
                    )}
                  </td>
                  <td className="px-3 py-2 text-slate-700">
                    {formatTime(Number(task.end.slice(11, 13)) * 60 + Number(task.end.slice(14, 16)))}
                  </td>
                  <td className="px-3 py-2 font-medium text-slate-900">{task.title ?? task.id}</td>
                  <td className="px-3 py-2">
                    <Badge tone={task.priority >= 4 ? "brand" : "neutral"}>P{task.priority}</Badge>
                  </td>
                  <td className="px-3 py-2">
                    {task.mandatory ? <Badge tone="rose">Mandatory</Badge> : <Badge tone="neutral">Optional</Badge>}
                  </td>
                  <td className="px-3 py-2 text-slate-700">{task.score.toFixed(2)}</td>
                </tr>
              ))}
              {scheduled.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                    No tasks scheduled.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Unscheduled:{" "}
          {result.unscheduled_tasks.length
            ? result.unscheduled_tasks.map((task) => task.title ?? task.id).join(", ")
            : "none"}
        </p>
      </Card>
    </div>
  );
}
