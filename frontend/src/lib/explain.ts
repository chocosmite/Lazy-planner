import type { BusyEvent, Task } from "../types/task";
import type { SolverScheduledTask, SolverUnscheduledTask } from "../types/planner";
import { datetimeToMinutes, formatDuration, formatTime } from "./dates";

/** Everything needed to say, in plain words, why the solver placed or skipped a task. */
export interface ExplainContext {
  weekStart: string;
  tasks: Task[];
  busyEvents: BusyEvent[];
  scheduled: SolverScheduledTask[];
  breakMinutes: number;
  planStart?: string | null;
}

const HORIZON = 7 * 1440;
const mins = (weekStart: string, value: string): number => datetimeToMinutes(weekStart, value) ?? 0;
const clock = (m: number): string => `${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][Math.min(6, Math.floor(m / 1440))]} ${formatTime(m % 1440)}`;
const taskScore = (t: { priority: number; duration_minutes: number }): number => t.priority * Math.sqrt(t.duration_minutes / 30);

function titleOf(tasks: Task[], id: string): string {
  return tasks.find((t) => t.id === id)?.title ?? id;
}

/** Free blocks of your own time left after the busy events and the plan (breaks included). */
export function freeBlocks(ctx: ExplainContext): { start: number; end: number }[] {
  const taken: { start: number; end: number }[] = [];
  for (const b of ctx.busyEvents) taken.push({ start: mins(ctx.weekStart, b.start), end: mins(ctx.weekStart, b.end) });
  if (ctx.planStart) taken.push({ start: 0, end: mins(ctx.weekStart, ctx.planStart) });
  for (const s of ctx.scheduled) {
    if (s.worker && s.worker !== "self") continue;
    taken.push({ start: mins(ctx.weekStart, s.start) - ctx.breakMinutes, end: mins(ctx.weekStart, s.end) + ctx.breakMinutes });
  }
  taken.sort((a, b) => a.start - b.start);
  const blocks: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const t of taken) {
    if (t.start > cursor) blocks.push({ start: cursor, end: Math.min(t.start, HORIZON) });
    cursor = Math.max(cursor, t.end);
  }
  if (cursor < HORIZON) blocks.push({ start: cursor, end: HORIZON });
  return blocks.filter((b) => b.end > b.start);
}

export function explainScheduled(st: SolverScheduledTask, ctx: ExplainContext): string {
  const task = ctx.tasks.find((t) => t.id === st.id);
  const start = mins(ctx.weekStart, st.start);
  const end = mins(ctx.weekStart, st.end);
  const parts: string[] = [];

  if (st.worker && st.worker !== "self") {
    const who = st.worker_id ?? st.worker;
    parts.push(`Given to ${who} (cost ${(st.cost ?? 0).toFixed(2)}), so it runs alongside your own tasks and does not use your time.`);
  } else if (task?.fixed_start && task.fixed_start === st.start) {
    parts.push("You locked this task at this time, so it did not move.");
  } else {
    const own = ctx.scheduled
      .filter((s) => (!s.worker || s.worker === "self") && s.id !== st.id)
      .map((s) => ({ s, end: mins(ctx.weekStart, s.end), start: mins(ctx.weekStart, s.start) }));
    const prereq = (task?.dependencies ?? [])
      .map((d) => ctx.scheduled.find((s) => s.id === d))
      .filter((s): s is SolverScheduledTask => Boolean(s))
      .find((s) => mins(ctx.weekStart, s.end) === start);
    const busyEnding = ctx.busyEvents.find((b) => mins(ctx.weekStart, b.end) === start);
    const previous = own.filter((o) => o.end <= start).sort((a, b) => b.end - a.end)[0];
    if (task?.earliest_start && mins(ctx.weekStart, task.earliest_start) === start) {
      parts.push("It starts at its earliest allowed time.");
    } else if (prereq) {
      parts.push(`It starts as soon as its prerequisite "${titleOf(ctx.tasks, prereq.id)}" is finished.`);
    } else if (ctx.planStart && mins(ctx.weekStart, ctx.planStart) === start) {
      parts.push("It takes the first moment after the time you chose to plan from.");
    } else if (busyEnding) {
      parts.push(`It starts when "${busyEnding.title}" ends, the first free moment.`);
    } else if (previous && previous.end + ctx.breakMinutes === start) {
      parts.push(`It follows "${titleOf(ctx.tasks, previous.s.id)}" after the ${ctx.breakMinutes} min gap, the first free slot that fits.`);
    } else if (previous && previous.end + ctx.breakMinutes < start) {
      parts.push(`It sits later inside its free window: spare time there is shared out, so the gap before it is ${formatDuration(start - previous.end)}.`);
    } else {
      parts.push("It sits in the first free slot that fits its constraints.");
    }
  }
  if (task?.deadline) {
    const slack = mins(ctx.weekStart, task.deadline) - end;
    parts.push(`Due ${clock(mins(ctx.weekStart, task.deadline))}; it ends ${slack === 0 ? "exactly then" : `${formatDuration(slack)} earlier`}.`);
  }
  return parts.join(" ");
}

export function explainUnscheduled(u: SolverUnscheduledTask, ctx: ExplainContext): string | null {
  const task = ctx.tasks.find((t) => t.id === u.id);
  if (!task) return null;
  const blocks = freeBlocks(ctx);
  const es = task.earliest_start ? mins(ctx.weekStart, task.earliest_start) : 0;
  const dl = task.deadline ? mins(ctx.weekStart, task.deadline) : HORIZON;
  const inWindow = blocks
    .map((b) => Math.max(0, Math.min(b.end, dl) - Math.max(b.start, es)))
    .filter((n) => n > 0);
  const biggest = inWindow.length ? Math.max(...inWindow) : 0;
  const need = task.duration_minutes;

  if (u.reason === "NOT_SELECTED" || u.reason === "NO_FEASIBLE_SLOT") {
    if (biggest < need) {
      const where = task.earliest_start || task.deadline ? " inside its time window" : "";
      return `Needs ${formatDuration(need)} in one piece, but the largest free block left${where} is ${formatDuration(biggest)}.`;
    }
    const kept = ctx.scheduled
      .filter((s) => (!s.worker || s.worker === "self") && !s.mandatory)
      .map((s) => s.score / (mins(ctx.weekStart, s.end) - mins(ctx.weekStart, s.start)))
      .sort((a, b) => a - b)[0];
    const mine = taskScore(task) / need;
    if (kept !== undefined && mine > kept) {
      return `Worth ${(mine * 60).toFixed(1)} points per hour, more than the weakest task kept (${(kept * 60).toFixed(1)}), but placing it would have broken a deadline, dependency or gap, or lowered the total.`;
    }
    return `Worth ${(mine * 60).toFixed(1)} points per hour; the time went to tasks that earn more.`;
  }
  if (u.reason === "MANDATORY_NOT_FITTED") {
    return `Mandatory, but all mandatory tasks together need more than the free time. Biggest free block left: ${formatDuration(biggest)}.`;
  }
  return null;
}
