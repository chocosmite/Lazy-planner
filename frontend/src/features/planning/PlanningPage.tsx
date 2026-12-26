import { expandBusyEvents, describeDays, WEEKDAY_NAMES, WEEKDAYS_ONLY, WEEKEND_ONLY, EVERY_DAY } from "../../lib/recurrence";
import { cn } from "../../lib/utils";
import { useEffect, useMemo, useState } from "react";
import { usePlannerStore } from "../../store/plannerStore";
import {
  MAX_BREAK_MINUTES,
  MODE_BREAK_MINUTES,
  MODE_LABELS,
  OBJECTIVE_DEFAULT_WEIGHTS,
  OBJECTIVE_HINTS,
  OBJECTIVE_LABELS,
  type Objective,
  type PlanningMode,
} from "../../types/task";
import { validatePlannerInput } from "../../lib/taskValidation";
import { addDays, formatShort, todayString } from "../../lib/dates";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import { Input, Select } from "../../components/ui/fields";
import { GanttChart } from "../../components/GanttChart";
import { ResultPanel, VerdictStrip } from "../../components/ResultPanel";
import { AlertIcon, PlayIcon, PlusIcon, TrashIcon } from "../../components/icons";

const MODES: PlanningMode[] = ["lazy", "normal", "tryhard"];
const OBJECTIVES: Objective[] = ["score", "min_cost", "fastest"];

/** Number input that keeps an empty field as null (meaning "use the solver default"). */
function parseOptional(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function PlanningPage() {
  const tasks = usePlannerStore((state) => state.tasks);
  const busyEvents = usePlannerStore((state) => state.busyEvents);
  const weekStart = usePlannerStore((state) => state.weekStart);
  const mode = usePlannerStore((state) => state.mode);
  const threshold = usePlannerStore((state) => state.mandatoryPriorityThreshold);
  const result = usePlannerStore((state) => state.result);
  const solveStatus = usePlannerStore((state) => state.solveStatus);
  const error = usePlannerStore((state) => state.error);
  const serviceMode = usePlannerStore((state) => state.serviceMode);
  const setWeekStart = usePlannerStore((state) => state.setWeekStart);
  const setMode = usePlannerStore((state) => state.setMode);
  const breakMinutes = usePlannerStore((state) => state.breakMinutes);
  const setBreakMinutes = usePlannerStore((state) => state.setBreakMinutes);
  const objective = usePlannerStore((state) => state.objective);
  const setObjective = usePlannerStore((state) => state.setObjective);
  const costWeight = usePlannerStore((state) => state.costWeight);
  const timeWeight = usePlannerStore((state) => state.timeWeight);
  const setCostWeight = usePlannerStore((state) => state.setCostWeight);
  const setTimeWeight = usePlannerStore((state) => state.setTimeWeight);
  const humanRate = usePlannerStore((state) => state.humanRate);
  const botRate = usePlannerStore((state) => state.botRate);
  const setHireRate = usePlannerStore((state) => state.setHireRate);
  const maxHumans = usePlannerStore((state) => state.maxHumans);
  const maxBots = usePlannerStore((state) => state.maxBots);
  const setMaxWorkers = usePlannerStore((state) => state.setMaxWorkers);
  const setThreshold = usePlannerStore((state) => state.setMandatoryPriorityThreshold);
  const planStart = usePlannerStore((state) => state.planStart);
  const loadSeed = usePlannerStore((state) => state.loadSeed);
  const setPlanStart = usePlannerStore((state) => state.setPlanStart);
  const lockTask = usePlannerStore((state) => state.lockTask);
  const unlockTask = usePlannerStore((state) => state.unlockTask);
  const setTaskDone = usePlannerStore((state) => state.setTaskDone);
  const generateSchedule = usePlannerStore((state) => state.generateSchedule);
  const addBusyEvent = usePlannerStore((state) => state.addBusyEvent);
  const removeBusyEvent = usePlannerStore((state) => state.removeBusyEvent);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyTitle, setBusyTitle] = useState("");
  const [busyStart, setBusyStart] = useState("");
  const [busyEnd, setBusyEnd] = useState("");
  const [busyError, setBusyError] = useState<string | null>(null);
  // Weekly events: pick weekdays and a time range instead of a calendar date.
  const [busyWeekly, setBusyWeekly] = useState(false);
  const [busyDays, setBusyDays] = useState<number[]>(WEEKDAYS_ONLY);
  const [busyFrom, setBusyFrom] = useState("09:00");
  const [busyTo, setBusyTo] = useState("17:00");
  const plannedBusy = useMemo(() => expandBusyEvents(busyEvents, weekStart), [busyEvents, weekStart]);

  const issues = useMemo(
    () => validatePlannerInput(tasks, busyEvents, weekStart, mode),
    [tasks, busyEvents, weekStart, mode],
  );

  useEffect(() => {
    setSelectedId(null);
  }, [weekStart, mode, threshold, breakMinutes, objective]);

  const addBusy = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!busyTitle.trim()) {
      setBusyError("Give the busy event a title.");
      return;
    }
    if (busyWeekly) {
      if (busyDays.length === 0) {
        setBusyError("Pick at least one weekday.");
        return;
      }
      if (!busyFrom || !busyTo || busyFrom === busyTo) {
        setBusyError("Give a start and an end time that differ.");
        return;
      }
      addBusyEvent({
        id: `busy-${Date.now().toString(36)}`,
        title: busyTitle.trim(),
        start: `${weekStart}T${busyFrom}`,
        end: `${weekStart}T${busyTo}`,
        repeat: { days: [...busyDays].sort((a, b) => a - b), start: busyFrom, end: busyTo },
      });
      setBusyTitle("");
      setBusyError(null);
      return;
    }
    if (!busyStart || !busyEnd) {
      setBusyError("Both start and end are required.");
      return;
    }
    if (busyEnd <= busyStart) {
      setBusyError("End must be after start.");
      return;
    }
    addBusyEvent({
      id: `busy-${Date.now().toString(36)}`,
      title: busyTitle.trim(),
      start: busyStart,
      end: busyEnd,
    });
    setBusyTitle("");
    setBusyStart("");
    setBusyEnd("");
    setBusyError(null);
  };

  const scheduled = result?.scheduled_tasks ?? [];
  const lockedIds = useMemo(() => new Set(tasks.filter((t) => t.fixed_start).map((t) => t.id)), [tasks]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Planning</h1>
        <p className="mt-1 text-sm text-slate-500">
          Choose the week and mode, keep busy events fixed, then generate a schedule.
        </p>
        {addDays(weekStart, 7) <= todayString() ? (
          <p className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            This saved week is already over.
            <Button type="button" variant="secondary" onClick={() => loadSeed()}>
              Start a fresh week from tomorrow
            </Button>
          </p>
        ) : null}
      </div>

      <div className="space-y-4">
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Card>
            <CardHeader>
              <CardTitle>Configuration</CardTitle>
              <CardDescription>Settings apply the next time you generate a schedule.</CardDescription>
            </CardHeader>

            <div className="grid items-start gap-4 md:grid-cols-2">
              <div>
                <label className="label" htmlFor="week-start">
                  Planning starts (7 days)
                </label>
                <Input
                  id="week-start"
                  type="date"
                  value={weekStart}
                  onChange={(event) => setWeekStart(event.target.value)}
                />
                <label className="label mt-3" htmlFor="plan-start">
                  Plan from (optional)
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    id="plan-start"
                    type="datetime-local"
                    value={planStart ?? ""}
                    onChange={(event) => setPlanStart(event.target.value || null)}
                  />
                  {planStart ? (
                    <Button type="button" variant="secondary" onClick={() => setPlanStart(null)}>
                      Clear
                    </Button>
                  ) : null}
                </div>
                <p className="hint">Nothing is scheduled before this moment. Use it to re-plan the rest of the week.</p>
              </div>

              <div>
                <span className="label">Gap between tasks</span>
                <div className="grid grid-cols-3 gap-2">
                  {MODES.map((option) => {
                    const active = mode === option && breakMinutes === MODE_BREAK_MINUTES[option];
                    return (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setMode(option)}
                        aria-pressed={active}
                        className={
                          active
                            ? "rounded-lg border border-brand-400 bg-brand-50 p-2 text-left"
                            : "rounded-lg border border-line p-2 text-left hover:bg-mist"
                        }
                      >
                        <span className="block text-xs font-semibold text-slate-800">{MODE_LABELS[option]}</span>
                        <span className="mt-0.5 block text-[11px] text-slate-500">
                          {MODE_BREAK_MINUTES[option]} min
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="range"
                    aria-label="Gap between tasks in minutes"
                    min={0}
                    max={60}
                    step={5}
                    value={Math.min(breakMinutes, 60)}
                    onChange={(event) => setBreakMinutes(Number(event.target.value))}
                    className="min-w-0 flex-1"
                  />
                  <Input
                    id="break-minutes"
                    aria-label="Gap between tasks (minutes)"
                    type="number"
                    min={0}
                    max={MAX_BREAK_MINUTES}
                    step={1}
                    value={breakMinutes}
                    onChange={(event) => setBreakMinutes(Number(event.target.value))}
                    className="w-20"
                  />
                  <span className="text-xs text-slate-500">min</span>
                </div>
                <p className="hint">
                  {mode === "tryhard" ? "Hard" : MODE_LABELS[mode]} preset is {MODE_BREAK_MINUTES[mode]} min
                  {breakMinutes === MODE_BREAK_MINUTES[mode] ? "." : `; you are using a custom ${breakMinutes} min gap.`}
                </p>
              </div>

              <div>
                <label className="label" htmlFor="objective">
                  Objective
                </label>
                <Select
                  id="objective"
                  value={objective}
                  onChange={(event) => setObjective(event.target.value as Objective)}
                >
                  {OBJECTIVES.map((option) => (
                    <option key={option} value={option}>
                      {OBJECTIVE_LABELS[option]}
                    </option>
                  ))}
                </Select>
                <p className="hint">{OBJECTIVE_HINTS[objective]}</p>
                {objective !== "score" && !tasks.some((task) => (task.hire?.length ?? 0) > 0) ? (
                  <p className="mt-1 text-xs text-amber-700" role="note">
                    No task is marked "Can be hired out", so nothing will be hired. Tick Human or Bot on a task in the Tasks tab.
                  </p>
                ) : null}
              </div>

              <div>
                <label className="label" htmlFor="mandatory-threshold">
                  Mandatory threshold
                </label>
                <Select
                  id="mandatory-threshold"
                  value={String(threshold)}
                  onChange={(event) => setThreshold(Number(event.target.value))}
                >
                  <option value="0">Off (manual only)</option>
                  <option value="3">Priority 3 and above</option>
                  <option value="4">Priority 4 and above</option>
                  <option value="5">Priority 5 only</option>
                </Select>
                <p className="hint">
                  Promotes tasks with this priority or higher to mandatory before solving.
                </p>
              </div>

              {objective !== "score" ? (
                <div className="space-y-4 rounded-lg border border-line bg-mist p-3 md:col-span-2">
                  <fieldset>
                    <legend className="text-sm font-semibold text-slate-800">Your hired team</legend>
                    <p className="hint mt-0.5">
                      Only tasks marked "Can be hired out" are delegated. Hired people and bots work at the same time as you.
                    </p>
                    <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      <div>
                        <label className="label" htmlFor="human-rate">
                          Human rate (per hour)
                        </label>
                        <Input
                          id="human-rate"
                          type="number"
                          min={0}
                          step={0.5}
                          value={humanRate}
                          onChange={(event) => setHireRate("human", Number(event.target.value))}
                        />
                      </div>
                      <div>
                        <label className="label" htmlFor="bot-rate">
                          Bot rate (per hour)
                        </label>
                        <Input
                          id="bot-rate"
                          type="number"
                          min={0}
                          step={0.5}
                          value={botRate}
                          onChange={(event) => setHireRate("bot", Number(event.target.value))}
                        />
                      </div>
                      <div>
                        <label className="label" htmlFor="max-humans">
                          Humans at once (max)
                        </label>
                        <Input
                          id="max-humans"
                          type="number"
                          min={0}
                          step={1}
                          placeholder="No limit"
                          value={maxHumans ?? ""}
                          onChange={(event) => setMaxWorkers("human", parseOptional(event.target.value))}
                        />
                      </div>
                      <div>
                        <label className="label" htmlFor="max-bots">
                          Bots at once (max)
                        </label>
                        <Input
                          id="max-bots"
                          type="number"
                          min={0}
                          step={1}
                          placeholder="No limit"
                          value={maxBots ?? ""}
                          onChange={(event) => setMaxWorkers("bot", parseOptional(event.target.value))}
                        />
                      </div>
                    </div>
                    <p className="hint mt-1.5">
                      Humans: {maxHumans === null ? "no limit" : maxHumans === 0 ? "none" : `up to ${maxHumans}`} · Bots:{" "}
                      {maxBots === null ? "no limit" : maxBots === 0 ? "none" : `up to ${maxBots}`}. Leave a box empty for no limit, 0 for none.
                    </p>
                  </fieldset>

                  <details className="group rounded-lg border border-line bg-surface">
                    <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium text-slate-800">
                      Fine-tune the trade-off
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        defaults: cost {OBJECTIVE_DEFAULT_WEIGHTS[objective].cost}, speed {OBJECTIVE_DEFAULT_WEIGHTS[objective].time}
                      </span>
                    </summary>
                    <div className="grid gap-3 border-t border-line p-3 sm:grid-cols-2">
                      <div>
                        <label className="label" htmlFor="cost-weight">
                          How much to avoid spending
                        </label>
                        <Input
                          id="cost-weight"
                          type="number"
                          min={0}
                          step={0.05}
                          placeholder={`Default ${OBJECTIVE_DEFAULT_WEIGHTS[objective].cost}`}
                          value={costWeight ?? ""}
                          onChange={(event) => setCostWeight(parseOptional(event.target.value))}
                        />
                        <p className="hint">Each unit of cost costs this many score points. Higher means fewer hires.</p>
                      </div>
                      <div>
                        <label className="label" htmlFor="time-weight">
                          How much to finish early
                        </label>
                        <Input
                          id="time-weight"
                          type="number"
                          min={0}
                          step={0.1}
                          placeholder={`Default ${OBJECTIVE_DEFAULT_WEIGHTS[objective].time}`}
                          value={timeWeight ?? ""}
                          onChange={(event) => setTimeWeight(parseOptional(event.target.value))}
                        />
                        <p className="hint">Each hour until the last task ends costs this many score points. Higher means more hires.</p>
                      </div>
                    </div>
                  </details>
                </div>
              ) : null}

              <Button
                className="w-full md:col-span-2"
                onClick={() => void generateSchedule()}
                disabled={solveStatus === "solving" || tasks.length === 0}
              >
                {solveStatus === "solving" ? (
                  <>
                    <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    Solving…
                  </>
                ) : (
                  <>
                    <PlayIcon className="h-4 w-4" />
                    Generate schedule
                  </>
                )}
              </Button>
            </div>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Busy events</CardTitle>
              <CardDescription>Fixed commitments tasks must not overlap.</CardDescription>
            </CardHeader>

            {busyEvents.length === 0 ? (
              <p className="py-2 text-sm text-slate-500">No busy events yet.</p>
            ) : (
              <ul className="max-h-52 divide-y divide-line overflow-y-auto pr-1">
                {busyEvents.map((event) => (
                  <li key={event.id} className="flex items-start justify-between gap-2 py-2">
                    <span className="min-w-0">
                      <span className="block truncate text-sm text-slate-800">{event.title}</span>
                      <span className="block text-xs text-slate-500">
                        {event.repeat
                          ? `${describeDays(event.repeat.days)} · ${event.repeat.start}–${event.repeat.end}`
                          : `${formatShort(event.start.slice(0, 10))} · ${event.start.slice(11)}–${event.end.slice(11)}`}
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove busy event ${event.title}`}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      onClick={() => removeBusyEvent(event.id)}
                    >
                      <TrashIcon className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <form className="mt-3 space-y-2 border-t border-line pt-3" onSubmit={addBusy}>
              <div>
                <label className="label" htmlFor="busy-title">
                  Title
                </label>
                <Input
                  id="busy-title"
                  placeholder="e.g. Doctor appointment"
                  value={busyTitle}
                  onChange={(event) => setBusyTitle(event.target.value)}
                />
              </div>
              <div role="group" aria-label="When it happens" className="flex gap-1 rounded-md bg-mist p-0.5 text-xs">
                {[
                  { weekly: false, label: "On a date" },
                  { weekly: true, label: "Every week" },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    aria-pressed={busyWeekly === opt.weekly}
                    onClick={() => setBusyWeekly(opt.weekly)}
                    className={cn(
                      "flex-1 rounded px-2 py-1.5 font-medium",
                      busyWeekly === opt.weekly ? "bg-surface text-brand-800 shadow-sm" : "text-slate-600",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {busyWeekly ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Weekdays">
                    {WEEKDAY_NAMES.map((name, day) => (
                      <button
                        key={name}
                        type="button"
                        aria-pressed={busyDays.includes(day)}
                        onClick={() => setBusyDays((d) => (d.includes(day) ? d.filter((x) => x !== day) : [...d, day]))}
                        className={cn(
                          "h-9 min-w-[2.6rem] rounded-md border px-2 text-xs font-medium",
                          busyDays.includes(day) ? "border-brand-400 bg-brand-100 text-brand-800" : "border-line text-slate-600 hover:bg-mist",
                        )}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-3 text-xs">
                    <button type="button" className="text-brand-700 underline" onClick={() => setBusyDays(WEEKDAYS_ONLY)}>Weekdays</button>
                    <button type="button" className="text-brand-700 underline" onClick={() => setBusyDays(WEEKEND_ONLY)}>Weekend</button>
                    <button type="button" className="text-brand-700 underline" onClick={() => setBusyDays(EVERY_DAY)}>Every day</button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="label" htmlFor="busy-from">From</label>
                      <Input id="busy-from" type="time" value={busyFrom} onChange={(e) => setBusyFrom(e.target.value)} />
                    </div>
                    <div>
                      <label className="label" htmlFor="busy-to">To</label>
                      <Input id="busy-to" type="time" value={busyTo} onChange={(e) => setBusyTo(e.target.value)} />
                    </div>
                  </div>
                  <p className="hint">If it ends before it starts, it runs overnight (22:00 to 08:00).</p>
                </div>
              ) : null}
              <div className={cn("grid grid-cols-2 gap-2", busyWeekly && "hidden")}>
                <div>
                  <label className="label" htmlFor="busy-start">
                    Start
                  </label>
                  <Input
                    id="busy-start"
                    type="datetime-local"
                    value={busyStart}
                    onChange={(event) => setBusyStart(event.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="busy-end">
                    End
                  </label>
                  <Input
                    id="busy-end"
                    type="datetime-local"
                    value={busyEnd}
                    onChange={(event) => setBusyEnd(event.target.value)}
                  />
                </div>
              </div>
              {busyError ? <p className="field-error">{busyError}</p> : null}
              <Button type="submit" variant="secondary" className="w-full">
                <PlusIcon className="h-4 w-4" />
                Add busy event
              </Button>
            </form>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          {result ? <VerdictStrip result={result} /> : null}
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-3">
              <div>
                <CardTitle>Schedule (Gantt)</CardTitle>
                <CardDescription>
                  {tasks.length} tasks · {plannedBusy.length} busy blocks · {breakMinutes} min gap · {OBJECTIVE_LABELS[objective]}
                </CardDescription>
              </div>
              {serviceMode === "mock" ? <Badge tone="amber">Mock planner</Badge> : null}
            </CardHeader>
            <GanttChart
              weekStart={weekStart}
              busyEvents={plannedBusy}
              scheduled={scheduled}
              tasks={tasks}
              breakMinutes={breakMinutes}
              finishMinute={result?.finish_minute}
              selectedId={selectedId}
              onSelect={setSelectedId}
              planStart={planStart}
            />
          </Card>

          {error ? (
            <div className="flex gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
              <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-medium">The planner could not run</p>
                <p className="mt-0.5 text-xs">{error}</p>
                <p className="mt-1 text-xs">Your tasks and settings were kept. Fix the issue and try again.</p>
              </div>
            </div>
          ) : null}

          {issues.length > 0 ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-medium">Fix these before generating</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                {issues.slice(0, 5).map((issue) => (
                  <li key={issue.message}>{issue.message}</li>
                ))}
                {issues.length > 5 ? <li>…and {issues.length - 5} more</li> : null}
              </ul>
            </div>
          ) : null}

          {result ? (
            <ResultPanel
              result={result}
              serviceMode={serviceMode}
              selectedId={selectedId}
              onSelectTask={setSelectedId}
              explain={{ weekStart, tasks, busyEvents: plannedBusy, scheduled, breakMinutes, planStart }}
              lockedIds={lockedIds}
              onToggleLock={(id) => (lockedIds.has(id) ? unlockTask(id) : lockTask(id))}
              onDone={(id) => setTaskDone(id, true)}
            />
          ) : (
            <Card>
              <div className="py-8 text-center">
                <p className="text-sm font-medium text-slate-800">No schedule yet</p>
                <p className="mt-1 text-sm text-slate-500">
                  Generate a schedule to see tasks placed on the Gantt chart and any tasks that did not fit.
                </p>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
