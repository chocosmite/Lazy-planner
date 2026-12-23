import { memo, type ReactNode } from "react";
import type { PlanResult, SolverScheduledTask } from "../types/planner";
import { Badge } from "./ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { AlertIcon, ClockIcon } from "./icons";
import { formatDuration, formatTime, parseDateOnly } from "../lib/dates";
import { cn } from "../lib/utils";

const REASON_TEXT: Record<string, string> = {
  NO_FEASIBLE_SLOT: "No free slot in the week",
  NO_FEASIBLE_SLOT_FOR_MANDATORY: "No free slot fits this mandatory task",
  MANDATORY_INFEASIBLE: "Not scheduled — a mandatory task is infeasible",
  NOT_SELECTED: "Skipped — other tasks score higher in the available time",
  DEPENDENCY_UNSCHEDULABLE: "A prerequisite can never be scheduled",
  DEPENDENCY_NOT_SCHEDULED: "Its prerequisite was not scheduled",
  MANDATORY_NOT_FITTED: "Mandatory, but it cannot fit together with the other mandatory tasks",
  WINDOW_OUT_OF_HORIZON: "Its time window is outside the planning week",
  WINDOW_TOO_SMALL_IN_HORIZON: "Its window is shorter than its duration",
  MANDATORY_INFEASIBLE_ALL: "Infeasible because a mandatory task is missing",
};

interface ResultPanelProps {
  result: PlanResult;
  serviceMode: "mock" | "backend";
  selectedId?: string | null;
  onSelectTask?: (id: string) => void;
}

export function ResultPanel({ result, serviceMode, selectedId, onSelectTask }: ResultPanelProps) {
  const bestEffort = result.best_effort === true;
  // A best-effort plan is shown as a warning with its schedule; only a result with nothing to show is a hard failure.
  const failed =
    !bestEffort && (result.status === "INFEASIBLE" || result.status === "INVALID_INPUT" || result.status === "TIMEOUT");
  const droppedMandatory = result.unscheduled_tasks.filter((task) => task.mandatory);
  const isMock = serviceMode === "mock" || result.diagnostics.some((d) => d.startsWith("MOCK"));

  return (
    <div className="space-y-4">
      {isMock ? (
        <div className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertIcon className="h-4 w-4 shrink-0" />
          <p>
            <span className="font-semibold">Mock planner.</span> This schedule was not produced by the C++
            solver. Configure the backend and set VITE_USE_MOCK=false for real results.
          </p>
        </div>
      ) : null}

      {bestEffort ? (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-semibold">
            <AlertIcon className="h-4 w-4 shrink-0" />
            Best-effort plan: not every mandatory task fits
          </p>
          <p className="mt-1 text-xs">
            {result.status === "TIMEOUT"
              ? "The time limit ran out before a plan with every mandatory task was found. "
              : "No schedule can satisfy all mandatory constraints. "}
            This is the most valuable plan found: it keeps as many mandatory tasks as possible first, then fills the
            remaining time. Loosen a deadline, shorten a task, remove a busy block, lower the gap, or allow hiring to fix it.
          </p>
          {droppedMandatory.length > 0 ? (
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs">
              {droppedMandatory.map((task) => (
                <li key={task.id}>
                  <span className="font-medium">{task.title ?? task.id}</span> not scheduled —{" "}
                  {REASON_TEXT[task.reason] ?? task.reason}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {failed ? (
        <Card className="border-rose-200 bg-rose-50/60">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-rose-900">
              <AlertIcon className="h-4 w-4" />
              {result.status === "TIMEOUT" ? "Solver timed out" : "No feasible schedule"}
            </CardTitle>
            <CardDescription>
              {result.status === "INFEASIBLE"
                ? "The solver could not satisfy the mandatory constraints. Your tasks and settings are unchanged."
                : "The planner rejected the request. Fix the issues below and try again."}
            </CardDescription>
          </CardHeader>
          <div className="space-y-2">
            {result.errors.map((error) => (
              <p key={error} className="text-sm text-rose-900">
                {error}
              </p>
            ))}
            {result.diagnostics.map((line) => (
              <p key={line} className="text-xs text-rose-800/80">
                {line}
              </p>
            ))}
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div>
            <CardTitle>Plan result</CardTitle>
            <CardDescription>
              {result.scheduled_tasks.length} scheduled · {result.unscheduled_tasks.length} unscheduled ·{" "}
              {formatDuration(result.total_scheduled_minutes)} scheduled
            </CardDescription>
          </div>
          <Badge
            tone={
              result.status === "OPTIMAL"
                ? "green"
                : result.best_effort
                  ? "amber"
                  : result.status === "FEASIBLE"
                    ? "brand"
                    : "rose"
            }
          >
            {result.best_effort ? `${result.status} · best effort` : result.status}
          </Badge>
        </CardHeader>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Score" value={result.score.toFixed(2)} />
          <Stat label="Mandatory score" value={result.mandatory_score.toFixed(2)} />
          <Stat label="Optional score" value={result.optional_score.toFixed(2)} />
          <Stat label="Solver time" value={`${result.solver_runtime_ms} ms`} icon={<ClockIcon className="h-3.5 w-3.5" />} />
        </div>

        {result.finish_minute !== undefined ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Hiring cost" value={(result.total_cost ?? 0).toFixed(2)} />
            <Stat label="Hired time" value={formatDuration(result.hired_minutes ?? 0)} />
            <Stat
              label="Hired team"
              value={(() => {
                const team = result.hired_workers ?? [];
                const humans = team.filter((w) => w.type === "human").length;
                const bots = team.length - humans;
                return team.length ? `${humans} human${humans === 1 ? "" : "s"} · ${bots} bot${bots === 1 ? "" : "s"}` : "none";
              })()}
            />
            <Stat
              label="Everything done by"
              value={result.scheduled_tasks.length ? `Day ${Math.floor(result.finish_minute / 1440) + 1} ${formatTime(result.finish_minute % 1440)}` : "—"}
            />
            <Stat label="Objective value" value={(result.objective_value ?? result.score).toFixed(2)} />
          </div>
        ) : null}

        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between text-xs text-slate-500">
            <span>Time utilization</span>
            <span>
              {result.time_utilization.toFixed(3)} · {result.total_scheduled_minutes} of{" "}
              {result.available_minutes} available minutes
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-brand-500"
              style={{ width: `${Math.min(100, result.time_utilization * 100)}%` }}
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <Badge tone={result.mandatory_satisfied ? "green" : "rose"}>
            {result.mandatory_satisfied ? "Mandatory satisfied" : "Mandatory NOT satisfied"}
          </Badge>
          <Badge tone={result.validator_passed ? "green" : "rose"}>
            {result.validator_passed ? "Validator passed" : "Validator failed"}
          </Badge>
          {result.status === "OPTIMAL" ? <Badge tone="violet">Optimality claimed</Badge> : null}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Scheduled</CardTitle>
            <CardDescription>Click a task to highlight it (and its dependencies) on the Gantt chart.</CardDescription>
          </CardHeader>
          {result.scheduled_tasks.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">Nothing scheduled.</p>
          ) : (
            <ul className="divide-y divide-line">
              {result.scheduled_tasks.map((task) => (
                <ScheduledRow key={task.id} task={task} selected={selectedId === task.id} onSelect={onSelectTask} />
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Unscheduled</CardTitle>
            <CardDescription>Optional tasks that did not fit, with the reason.</CardDescription>
          </CardHeader>
          {result.unscheduled_tasks.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              Every task was scheduled.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {result.unscheduled_tasks.map((task) => (
                <li key={task.id} className="py-2">
                  <span className="block truncate text-sm font-medium text-slate-800">
                    {task.title ?? task.id}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                    <Badge tone={task.mandatory ? "rose" : "neutral"}>
                      {task.mandatory ? "mandatory" : "optional"}
                    </Badge>
                    <span>{REASON_TEXT[task.reason] ?? task.reason}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {result.diagnostics.length > 0 ? (
            <div className="mt-3 border-t border-line pt-3">
              <p className="label mb-1">Diagnostics</p>
              <ul className="space-y-1 text-xs text-slate-500">
                {result.diagnostics.map((line) => (
                  <li key={line}>• {line}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>
      </div>

      {result.warnings.length > 0 ? (
        <Card>
          <CardTitle>Warnings</CardTitle>
          <ul className="mt-2 space-y-1 text-xs text-amber-800">
            {result.warnings.map((warning) => (
              <li key={warning}>• {warning}</li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}

const ScheduledRow = memo(function ScheduledRow({
  task,
  selected,
  onSelect,
}: {
  task: SolverScheduledTask;
  selected: boolean;
  onSelect?: (id: string) => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect?.(task.id)}
        className={cn(
          "flex w-full items-center justify-between gap-3 py-2 text-left hover:bg-mist",
          selected && "bg-brand-50",
        )}
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-slate-800">{task.title ?? task.id}</span>
          <span className="block text-xs text-slate-500">
            {formatShortDay(task.start)} · {formatTime(startMinutes(task.start))}–{formatTime(endMinutes(task.end))}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {task.worker && task.worker !== "self" ? (
            <Badge tone={task.worker === "human" ? "green" : "brand"}>
              {task.worker_id ?? task.worker} · {(task.cost ?? 0).toFixed(2)}
            </Badge>
          ) : null}
          {task.mandatory ? <Badge tone="rose">mandatory</Badge> : null}
          <Badge tone="neutral">P{task.priority}</Badge>
          <span className="w-10 text-right text-xs text-slate-500">{task.score.toFixed(2)}</span>
        </span>
      </button>
    </li>
  );
});

function Stat({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-mist p-3">
      <p className="flex items-center gap-1 text-[11px] uppercase tracking-wide text-slate-500">
        {icon}
        {label}
      </p>
      <p className="mt-1 text-lg font-semibold text-slate-900">{value}</p>
    </div>
  );
}

function startMinutes(value: string): number {
  const match = /T(\d{2}):(\d{2})$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
}

function endMinutes(value: string): number {
  return startMinutes(value);
}

function formatShortDay(value: string): string {
  const datePart = value.slice(0, 10);
  const date = parseDateOnly(datePart);
  return `${date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}`;
}
