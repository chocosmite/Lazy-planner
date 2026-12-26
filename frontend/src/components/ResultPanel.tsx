import { memo } from "react";
import type { PlanResult, SolverScheduledTask } from "../types/planner";
import { Badge } from "./ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { AlertIcon, CheckIcon, LockIcon } from "./icons";
import { explainScheduled, explainUnscheduled, type ExplainContext } from "../lib/explain";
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

type VerdictTone = "good" | "ok" | "warn" | "bad";

const VERDICT_STYLE: Record<VerdictTone, string> = {
  good: "border-emerald-300 bg-emerald-50 text-emerald-950",
  ok: "border-brand-200 bg-brand-50 text-brand-900",
  warn: "border-amber-300 bg-amber-50 text-amber-950",
  bad: "border-rose-300 bg-rose-50 text-rose-950",
};

function describeVerdict(result: PlanResult): { tone: VerdictTone; title: string; detail: string } {
  const dropped = result.unscheduled_tasks.filter((t) => t.mandatory).length;
  if (result.best_effort) {
    return {
      tone: "warn",
      title: "Not everything fits",
      detail: `${dropped} mandatory task${dropped === 1 ? "" : "s"} could not be placed. This is the most valuable plan found.`,
    };
  }
  if (result.status === "OPTIMAL") {
    return { tone: "good", title: "Proven best plan", detail: "No better plan exists under your settings." };
  }
  if (result.status === "FEASIBLE") {
    return {
      tone: "ok",
      title: "Valid plan, not proven best",
      detail: "The solver ran out of time before it could prove nothing better exists. A better plan may exist.",
    };
  }
  if (result.status === "TIMEOUT") {
    return { tone: "bad", title: "No plan found in time", detail: "The time limit ran out before any valid plan was found." };
  }
  if (result.status === "INFEASIBLE") {
    return { tone: "bad", title: "No plan can satisfy your mandatory tasks", detail: "Loosen a deadline, shorten a task or remove a busy block." };
  }
  return { tone: "bad", title: "The planner rejected the request", detail: result.errors[0] ?? "Fix the highlighted input and try again." };
}

/** Headline answer to "will my plan work, and can I trust it?" — shown right under Generate. */
export function VerdictStrip({ result, showLink = true }: { result: PlanResult; showLink?: boolean }) {
  const verdict = describeVerdict(result);
  const total = result.scheduled_tasks.length + result.unscheduled_tasks.length;
  const hired = result.finish_minute !== undefined && (result.total_cost ?? 0) > 0;
  const hasPlan = result.scheduled_tasks.length > 0;
  return (
    <section
      aria-live="polite"
      aria-label="Plan verdict"
      className={cn("rounded-xl border p-4", VERDICT_STYLE[verdict.tone])}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-xl">
          <p className="text-lg font-semibold leading-snug">{verdict.title}</p>
          <p className="mt-0.5 text-sm opacity-90">{verdict.detail}</p>
        </div>
        {hasPlan ? (
          <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <div>
              <dt className="text-xs opacity-80">Tasks placed</dt>
              <dd className="text-base font-semibold">
                {result.scheduled_tasks.length} of {total}
              </dd>
            </div>
            <div>
              <dt className="text-xs opacity-80">Mandatory</dt>
              <dd className="text-base font-semibold">{result.mandatory_satisfied ? "All placed" : "Some missing"}</dd>
            </div>
            <div>
              <dt className="text-xs opacity-80">Independent check</dt>
              <dd className="text-base font-semibold">{result.validator_passed ? "Passed" : "Failed"}</dd>
            </div>
            {result.finish_minute !== undefined ? (
              <div>
                <dt className="text-xs opacity-80">Everything done by</dt>
                <dd className="text-base font-semibold">
                  Day {Math.floor(result.finish_minute / 1440) + 1} {formatTime(result.finish_minute % 1440)}
                </dd>
              </div>
            ) : null}
            {hired ? (
              <div>
                <dt className="text-xs opacity-80">Hiring cost</dt>
                <dd className="text-base font-semibold">{(result.total_cost ?? 0).toFixed(2)}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span>
          Solver status: <span className="font-semibold">{result.status}</span>
        </span>
        {result.warnings.length > 0 ? (
          <span>
            {result.warnings.length} warning{result.warnings.length === 1 ? "" : "s"}
          </span>
        ) : null}
        {showLink ? (
          <a href="#plan-result" className="ml-auto font-medium underline underline-offset-2">
            See full result
          </a>
        ) : null}
      </div>
    </section>
  );
}

interface ResultPanelProps {
  result: PlanResult;
  serviceMode: "mock" | "backend";
  selectedId?: string | null;
  onSelectTask?: (id: string) => void;
  /** Explanations need the inputs behind the plan. */
  explain?: ExplainContext;
  /** Ids of tasks pinned to their slot; the buttons are hidden when the handlers are missing. */
  lockedIds?: Set<string>;
  onToggleLock?: (id: string) => void;
  onDone?: (id: string) => void;
}

export function ResultPanel({ result, serviceMode, selectedId, onSelectTask, explain, lockedIds, onToggleLock, onDone }: ResultPanelProps) {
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

      <Card id="plan-result" className="scroll-mt-16">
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

        <div className="grid gap-x-8 gap-y-4 md:grid-cols-[auto_1fr]">
          <div>
            <p className="text-xs text-slate-500">Plan score</p>
            <p className="text-3xl font-semibold tabular-nums text-slate-900">{result.score.toFixed(2)}</p>
            <p className="mt-0.5 text-xs text-slate-500">
              Priority and length of every task placed. Higher is better.
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
            <Fact label="From mandatory tasks" value={result.mandatory_score.toFixed(2)} />
            <Fact label="From optional tasks" value={result.optional_score.toFixed(2)} />
            <Fact label="Solved in" value={`${result.solver_runtime_ms} ms`} />
            {result.finish_minute !== undefined ? (
              <>
                <Fact
                  label="Everything done by"
                  value={result.scheduled_tasks.length ? `Day ${Math.floor(result.finish_minute / 1440) + 1} ${formatTime(result.finish_minute % 1440)}` : "—"}
                />
                <Fact label="Hiring cost" value={(result.total_cost ?? 0).toFixed(2)} />
                <Fact label="Hired time" value={formatDuration(result.hired_minutes ?? 0)} />
                <Fact
                  label="Hired team"
                  value={(() => {
                    const team = result.hired_workers ?? [];
                    const humans = team.filter((w) => w.type === "human").length;
                    const bots = team.length - humans;
                    return team.length ? `${humans} human${humans === 1 ? "" : "s"} · ${bots} bot${bots === 1 ? "" : "s"}` : "none";
                  })()}
                />
                <Fact
                  label="Trade-off value"
                  value={(result.objective_value ?? result.score).toFixed(2)}
                  hint="Score minus the weighted cost and finish time; what the solver maximised."
                />
              </>
            ) : null}
          </dl>
        </div>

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
                <ScheduledRow
                  key={task.id}
                  task={task}
                  selected={selectedId === task.id}
                  onSelect={onSelectTask}
                  why={selectedId === task.id && explain ? explainScheduled(task, explain) : null}
                  locked={lockedIds?.has(task.id) ?? false}
                  onToggleLock={onToggleLock}
                  onDone={onDone}
                />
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
                  {explain && explainUnscheduled(task, explain) ? (
                    <span className="mt-1 block text-xs text-slate-600">{explainUnscheduled(task, explain)}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {result.diagnostics.length > 0 ? (
            <details className="mt-3 border-t border-line pt-3">
              <summary className="cursor-pointer select-none text-sm font-medium text-slate-700">Solver details</summary>
              <p className="mt-2 text-xs text-slate-500">
                FEASIBLE means a valid plan was found but not proven best; OPTIMAL means nothing better exists. Branch &amp; Bound
                searches for the best plan; ALNS improves it by repeatedly re-planning parts of it.
              </p>
              <ul className="mt-2 space-y-1 text-xs text-slate-600">
                {result.diagnostics.map((line) => (
                  <li key={line}>• {line}</li>
                ))}
              </ul>
            </details>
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
  why,
  locked,
  onToggleLock,
  onDone,
}: {
  task: SolverScheduledTask;
  selected: boolean;
  onSelect?: (id: string) => void;
  why: string | null;
  locked: boolean;
  onToggleLock?: (id: string) => void;
  onDone?: (id: string) => void;
}) {
  const own = !task.worker || task.worker === "self";
  return (
    <li className={cn(selected && "bg-brand-50")}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onSelect?.(task.id)}
          aria-pressed={selected}
          className="flex min-w-0 flex-1 items-center justify-between gap-3 py-2 text-left hover:bg-mist"
        >
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-slate-800">
              {locked ? <LockIcon className="mr-1 inline h-3.5 w-3.5 text-brand-700" aria-label="Locked" /> : null}
              {task.title ?? task.id}
            </span>
            <span className="block text-xs text-slate-500">
              {formatShortDay(task.start)} · {formatTime(startMinutes(task.start))}–{formatTime(endMinutes(task.end))}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {!own ? (
              <Badge tone={task.worker === "human" ? "green" : "brand"}>
                {task.worker_id ?? task.worker} · {(task.cost ?? 0).toFixed(2)}
              </Badge>
            ) : null}
            {task.mandatory ? <Badge tone="rose">mandatory</Badge> : null}
            <Badge tone="neutral">P{task.priority}</Badge>
            <span className="w-10 text-right text-xs text-slate-500">{task.score.toFixed(2)}</span>
          </span>
        </button>
        {own && onToggleLock ? (
          <button
            type="button"
            onClick={() => onToggleLock(task.id)}
            aria-pressed={locked}
            aria-label={`${locked ? "Unlock" : "Lock"} ${task.title ?? task.id} ${locked ? "so it can move" : "at this time"}`}
            title={locked ? "Locked at this time. Click to unlock." : "Lock at this time for the next plan"}
            className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-md border", locked ? "border-brand-400 bg-brand-100 text-brand-800" : "border-line text-slate-500 hover:bg-mist")}
          >
            <LockIcon className="h-4 w-4" />
          </button>
        ) : null}
        {onDone ? (
          <button
            type="button"
            onClick={() => onDone(task.id)}
            aria-label={`Mark ${task.title ?? task.id} as done`}
            title="Mark as done: left out of the next plan"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-line text-slate-500 hover:bg-mist"
          >
            <CheckIcon className="h-4 w-4" />
          </button>
        ) : null}
      </div>
      {why ? <p className="pb-2 pr-2 text-xs text-slate-600">{why}</p> : null}
    </li>
  );
});

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div title={hint}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-base font-semibold tabular-nums text-slate-900">{value}</dd>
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
