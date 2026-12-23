import { Link } from "react-router-dom";
import { usePlannerStore } from "../../store/plannerStore";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import { CalendarIcon, PlusIcon, SparkIcon } from "../../components/icons";
import { formatDuration, formatShort } from "../../lib/dates";

export function Dashboard() {
  const tasks = usePlannerStore((state) => state.tasks);
  const busyEvents = usePlannerStore((state) => state.busyEvents);
  const result = usePlannerStore((state) => state.result);
  const weekStart = usePlannerStore((state) => state.weekStart);
  const mode = usePlannerStore((state) => state.mode);

  const mandatory = tasks.filter((task) => task.mandatory).length;
  const scheduledIds = new Set(result?.scheduled_tasks.map((task) => task.id) ?? []);
  const scheduledCount = tasks.filter((task) => scheduledIds.has(task.id)).length;
  const unscheduledCount = tasks.length - scheduledCount;

  const upcoming = [...tasks]
    .sort((a, b) => {
      const aTime = a.earliest_start ?? a.deadline ?? "9999-12-31T23:59";
      const bTime = b.earliest_start ?? b.deadline ?? "9999-12-31T23:59";
      return aTime.localeCompare(bTime);
    })
    .slice(0, 5);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Overview</h1>
          <p className="mt-1 text-sm text-slate-500">
            Week of {formatShort(weekStart)} · {mode} mode · {busyEvents.length} busy blocks
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/plan">
            <Button variant="secondary">
              <CalendarIcon className="h-4 w-4" />
              Planning
            </Button>
          </Link>
          <Link to="/tasks">
            <Button>
              <PlusIcon className="h-4 w-4" />
              Add task
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">Tasks</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{tasks.length}</p>
          <p className="mt-1 text-xs text-slate-500">
            {mandatory} mandatory · {tasks.length - mandatory} optional
          </p>
        </Card>
        <Card>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">Scheduled</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">
            {result ? scheduledCount : 0}
            <span className="text-sm font-normal text-slate-400"> / {tasks.length}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {result ? `${result.total_scheduled_minutes} minutes allocated` : "Generate a schedule to see placement"}
          </p>
        </Card>
        <Card>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">Unscheduled</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">
            {result ? unscheduledCount : 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {result && result.unscheduled_tasks.some((task) => task.mandatory)
              ? "Includes mandatory tasks that did not fit"
              : "Optional tasks that did not fit"}
          </p>
        </Card>
        <Card>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">Score</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">
            {result ? result.score.toFixed(2) : "—"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {result
              ? `${result.mandatory_score.toFixed(2)} mandatory · ${result.optional_score.toFixed(2)} optional`
              : "Available after the first plan"}
          </p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Upcoming tasks</CardTitle>
            <CardDescription>Soonest earliest start or deadline first.</CardDescription>
          </CardHeader>
          {upcoming.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">No tasks yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {upcoming.map((task) => (
                <li key={task.id} className="flex items-start justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-800">{task.title}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      {task.earliest_start ? `From ${formatShort(task.earliest_start.slice(0, 10))} ${task.earliest_start.slice(11)}` : "No earliest start"}
                      {task.deadline ? ` · due ${formatShort(task.deadline.slice(0, 10))} ${task.deadline.slice(11)}` : ""}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {task.mandatory ? <Badge tone="rose">Mandatory</Badge> : <Badge tone="neutral">Optional</Badge>}
                    <Badge tone="neutral">P{task.priority}</Badge>
                    <span className="w-10 text-right text-xs text-slate-500">
                      {formatDuration(task.duration_minutes)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2 border-t border-line pt-2">
            <Link to="/tasks" className="text-xs font-medium text-brand-700 hover:underline">
              Manage tasks →
            </Link>
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Plan summary</CardTitle>
            <CardDescription>
              {result ? "Latest generated schedule" : "Nothing generated yet"}
            </CardDescription>
          </CardHeader>
          {result ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg bg-mist p-3">
                  <p className="text-[11px] uppercase tracking-wide text-slate-500">Status</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">{result.status}</p>
                </div>
                <div className="rounded-lg bg-mist p-3">
                  <p className="text-[11px] uppercase tracking-wide text-slate-500">Utilization</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {(result.time_utilization * 100).toFixed(1)}%
                  </p>
                </div>
                <div className="rounded-lg bg-mist p-3">
                  <p className="text-[11px] uppercase tracking-wide text-slate-500">Mandatory</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {result.mandatory_satisfied ? "Satisfied" : "Not satisfied"}
                  </p>
                </div>
                <div className="rounded-lg bg-mist p-3">
                  <p className="text-[11px] uppercase tracking-wide text-slate-500">Validator</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {result.validator_passed ? "Passed" : "Failed"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <SparkIcon className="h-3.5 w-3.5 text-brand-600" />
                <span>
                  {result.scheduled_tasks.length} scheduled · {result.unscheduled_tasks.length} unscheduled ·{" "}
                  {result.solver_runtime_ms} ms solver time
                </span>
              </div>
              <Link to="/plan">
                <Button variant="secondary" className="w-full">
                  Open planning
                </Button>
              </Link>
            </div>
          ) : (
            <div className="py-2 text-center">
              <p className="text-sm text-slate-500">
                Generate a schedule to see score, utilization and unscheduled tasks.
              </p>
              <Link to="/plan">
                <Button className="mt-3">Go to planning</Button>
              </Link>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
