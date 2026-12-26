import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { usePlannerStore } from "../../store/plannerStore";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import { CheckIcon } from "../../components/icons";
import { formatDuration, formatShort, formatTime, datetimeToMinutes } from "../../lib/dates";
import { groupToday, replanStamp, timeStats } from "../../lib/today";
import { cn } from "../../lib/utils";
import type { SolverScheduledTask } from "../../types/planner";

export function TodayPage() {
  const tasks = usePlannerStore((s) => s.tasks);
  const result = usePlannerStore((s) => s.result);
  const weekStart = usePlannerStore((s) => s.weekStart);
  const completeTask = usePlannerStore((s) => s.completeTask);
  const reopenTask = usePlannerStore((s) => s.reopenTask);
  const setActualMinutes = usePlannerStore((s) => s.setActualMinutes);
  const setPlanStart = usePlannerStore((s) => s.setPlanStart);
  const generate = usePlannerStore((s) => s.generateSchedule);
  const navigate = useNavigate();

  const now = new Date();
  const groups = useMemo(() => groupToday(result?.scheduled_tasks ?? [], tasks, now), [result, tasks]); // eslint-disable-line react-hooks/exhaustive-deps
  const stats = timeStats(groups.today, tasks);
  const byId = new Map(tasks.map((t) => [t.id, t]));

  const replan = () => {
    setPlanStart(replanStamp(new Date(), weekStart));
    void generate();
    navigate("/plan");
  };

  const row = (s: SolverScheduledTask, late = false) => {
    const task = byId.get(s.id);
    const done = Boolean(task?.done);
    const planned = task?.duration_minutes ?? 0;
    const start = datetimeToMinutes(weekStart, s.start) ?? 0;
    const end = datetimeToMinutes(weekStart, s.end) ?? 0;
    return (
      <li key={s.id} className={cn("flex flex-wrap items-center gap-3 py-3", done && "bg-emerald-50/40")}>
        <button
          type="button"
          aria-pressed={done}
          aria-label={`${done ? "Reopen" : "Mark done"} ${s.title ?? s.id}`}
          onClick={() => (done ? reopenTask(s.id) : completeTask(s.id))}
          className={cn(
            "grid h-10 w-10 shrink-0 place-items-center rounded-full border-2",
            done ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 text-transparent hover:border-emerald-600 hover:text-emerald-600",
          )}
        >
          <CheckIcon className="h-5 w-5" />
        </button>
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-sm font-medium text-slate-900", done && "text-slate-500 line-through")}>
            {s.title ?? s.id}
          </span>
          <span className="block text-xs text-slate-500">
            {late ? `${formatShort(s.start.slice(0, 10))} · ` : ""}
            {formatTime(start % 1440)}–{formatTime(end % 1440)} · planned {formatDuration(planned)}
          </span>
        </span>
        <span className="flex items-center gap-1.5">
          {s.mandatory ? <Badge tone="rose">mandatory</Badge> : null}
          {s.worker && s.worker !== "self" ? <Badge tone="violet">{s.worker_id ?? s.worker}</Badge> : null}
        </span>
        {done ? (
          <label className="flex items-center gap-2 text-xs text-slate-600">
            Took
            <input
              type="number"
              min={1}
              max={1440}
              step={5}
              value={task?.actual_minutes ?? planned}
              onChange={(e) => setActualMinutes(s.id, Number(e.target.value) || planned)}
              className="h-9 w-20 rounded-md border border-line px-2 text-sm"
              aria-label={`Minutes ${s.title ?? s.id} really took`}
            />
            min
          </label>
        ) : null}
      </li>
    );
  };

  const hasPlan = (result?.scheduled_tasks.length ?? 0) > 0;
  const dateLine = now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Today</h1>
        <p className="mt-1 text-sm text-slate-500">{dateLine}. Tick tasks off as you finish them and note how long they really took.</p>
      </div>

      {!hasPlan ? (
        <Card>
          <p className="py-6 text-center text-sm text-slate-500">
            There is no plan yet. <Link to="/plan" className="font-medium text-brand-700 underline">Generate one on the Planning page</Link>.
          </p>
        </Card>
      ) : (
        <>
          {groups.behind.length > 0 ? (
            <Card className="border-amber-300">
              <CardHeader>
                <CardTitle>Behind schedule</CardTitle>
                <CardDescription>
                  {groups.behind.length} planned {groups.behind.length === 1 ? "task is" : "tasks are"} past their slot and not done.
                </CardDescription>
              </CardHeader>
              <ul className="divide-y divide-line">{groups.behind.map((s) => row(s, true))}</ul>
              <Button className="mt-3" onClick={replan}>Re-plan the rest from now</Button>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Today</CardTitle>
              <CardDescription>
                {groups.today.length === 0
                  ? "Nothing is planned for today."
                  : `${stats.done} of ${stats.total} done${
                      stats.done > 0
                        ? ` · planned ${formatDuration(stats.plannedMinutes)}, actually ${formatDuration(stats.actualMinutes)}`
                        : ""
                    }`}
              </CardDescription>
            </CardHeader>
            {groups.today.length > 0 ? <ul className="divide-y divide-line">{groups.today.map((s) => row(s))}</ul> : null}
          </Card>

          {groups.next ? (
            <Card>
              <CardHeader>
                <CardTitle>Coming up: {formatShort(groups.next.date)}</CardTitle>
                <CardDescription>{groups.next.tasks.length} tasks planned</CardDescription>
              </CardHeader>
              <ul className="divide-y divide-line">{groups.next.tasks.map((s) => row(s))}</ul>
            </Card>
          ) : null}

          <p className="text-xs text-slate-500">
            Done tasks are left out the next time you generate a plan. Use "Re-plan" when the day went differently than planned.
          </p>
        </>
      )}
    </div>
  );
}
