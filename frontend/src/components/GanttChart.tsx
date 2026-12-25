import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { BusyEvent, Task } from "../types/task";
import type { SolverScheduledTask } from "../types/planner";
import { addDays, datetimeToMinutes, formatDuration, formatTime, parseDateOnly, toDateString } from "../lib/dates";
import { cn } from "../lib/utils";
import { explainScheduled } from "../lib/explain";

const LABEL_W = 188;
const ROW_H = 34;
const BAR_H = 24;
const HEADER_H = 44;
const SECTION_H = 24;
const MINUTES_PER_DAY = 1440;
const DAYS = 7;

/** Pixels per minute for each zoom level. */
const ZOOMS = [
  { id: "week", label: "Week", ppm: 0.12 },
  { id: "day", label: "Day", ppm: 0.3 },
  { id: "detail", label: "Detail", ppm: 0.75 },
] as const;
type ZoomId = (typeof ZOOMS)[number]["id"];

const TASK_TONES: Record<number, string> = {
  5: "bg-rose-100 border-rose-300 text-rose-900",
  4: "bg-brand-50 border-brand-300 text-brand-900",
  3: "bg-violet-50 border-violet-300 text-violet-900",
  2: "bg-amber-50 border-amber-300 text-amber-900",
  1: "bg-slate-100 border-slate-300 text-slate-800",
};

type Who = "self" | "human" | "bot";
type Link = "pred" | "succ" | null;

interface Item {
  task: SolverScheduledTask;
  start: number;
  end: number;
  who: Who;
}

interface GanttChartProps {
  weekStart: string;
  busyEvents: BusyEvent[];
  scheduled: SolverScheduledTask[];
  /** Used only for dependency highlighting and links. */
  tasks: Task[];
  breakMinutes: number;
  /** End of the last task (minutes from week start) from the solver, drawn as a finish marker. */
  finishMinute?: number;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Planning start, only used to explain why a block sits where it does. */
  planStart?: string | null;
}

const WHO_LABEL: Record<Who, string> = { self: "You", human: "Human", bot: "Bot" };

const WHO_STYLE: Record<Who, string> = {
  self: "",
  human: "outline outline-2 outline-offset-0 outline-emerald-500",
  bot: "outline outline-2 outline-dashed outline-offset-0 outline-sky-500",
};

export function GanttChart({
  weekStart,
  busyEvents,
  scheduled,
  tasks,
  breakMinutes,
  finishMinute,
  selectedId,
  onSelect,
  planStart,
}: GanttChartProps) {
  const [zoom, setZoom] = useState<ZoomId>("week");
  // Hover card: the id is state (re-renders the card); the pointer position is written straight to the element.
  const [hoverId, setHoverId] = useState<string | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const placeTip = () => {
    const tip = tipRef.current;
    if (!tip) return;
    const margin = 12;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = pointer.current.x + 14;
    let y = pointer.current.y + 16;
    if (x + w > window.innerWidth - margin) x = Math.max(margin, pointer.current.x - w - 14);
    if (y + h > window.innerHeight - margin) y = Math.max(margin, pointer.current.y - h - 12);
    tip.style.transform = `translate(${x}px, ${y}px)`;
  };
  const onPointerMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>("[data-task-id]");
    pointer.current = { x: event.clientX, y: event.clientY };
    const id = el?.dataset.taskId ?? null;
    setHoverId((prev) => (prev === id ? prev : id));
    placeTip();
  };
  useLayoutEffect(placeTip, [hoverId]);
  const ppm = ZOOMS.find((z) => z.id === zoom)?.ppm ?? 0.12;
  const trackW = DAYS * MINUTES_PER_DAY * ppm;

  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => addDays(weekStart, i)), [weekStart]);

  const busy = useMemo(
    () =>
      busyEvents
        .map((event) => ({
          event,
          start: datetimeToMinutes(weekStart, event.start),
          end: datetimeToMinutes(weekStart, event.end),
        }))
        .filter((b): b is { event: BusyEvent; start: number; end: number } => b.start !== null && b.end !== null),
    [busyEvents, weekStart],
  );

  const items: Item[] = useMemo(
    () =>
      scheduled
        .map((task) => ({
          task,
          start: datetimeToMinutes(weekStart, task.start),
          end: datetimeToMinutes(weekStart, task.end),
          who: (task.worker ?? "self") as Who,
        }))
        .filter((i): i is Item => i.start !== null && i.end !== null)
        .sort((a, b) => a.start - b.start || a.task.id.localeCompare(b.task.id)),
    [scheduled, weekStart],
  );

  // Timelines: one row for you, then one row per hired individual (Human 1, Human 2, Bot 1, ...). Tasks on a row never
  // overlap. Results without worker ids (older solver) fall back to packing overlapping hired tasks into rows.
  const lanes = useMemo(() => {
    const result: { key: string; who: Who; label: string; items: Item[] }[] = [
      { key: "self", who: "self", label: "You", items: items.filter((i) => i.who === "self") },
    ];
    for (const who of ["human", "bot"] as const) {
      const hired = items.filter((i) => i.who === who);
      const byId = new Map<string, Item[]>();
      const packed: Item[][] = [];
      for (const item of hired) {
        if (item.task.worker_id) {
          byId.set(item.task.worker_id, [...(byId.get(item.task.worker_id) ?? []), item]);
        } else {
          const row = packed.find((r) => r[r.length - 1].end <= item.start);
          if (row) row.push(item);
          else packed.push([item]);
        }
      }
      const ids = [...byId.keys()].sort((a, b) => Number(a.split("-")[1]) - Number(b.split("-")[1]));
      ids.forEach((id) => result.push({ key: id, who, label: `${WHO_LABEL[who]} ${id.split("-")[1]}`, items: byId.get(id)! }));
      packed.forEach((row, index) => result.push({ key: `${who}-p${index}`, who, label: `${WHO_LABEL[who]} ${index + 1}`, items: row }));
    }
    return result;
  }, [items]);

  const laneRowCount = lanes.length;
  const laneHeight = laneRowCount * ROW_H;
  const laneTop = SECTION_H;
  const taskHeadTop = laneTop + laneHeight;
  const taskTop = taskHeadTop + SECTION_H;
  const bodyHeight = taskTop + items.length * ROW_H + 8;

  const rowOf = useMemo(() => new Map(items.map((item, index) => [item.task.id, index])), [items]);
  const itemById = useMemo(() => new Map(items.map((item) => [item.task.id, item])), [items]);

  // Dependency links of the selected task (only drawn for it, to keep the chart readable).
  const links = useMemo(() => {
    const map = new Map<string, Link>();
    const selected = selectedId ? tasks.find((t) => t.id === selectedId) : undefined;
    if (!selected) return { map, edges: [] as { from: string; to: string }[] };
    const edges: { from: string; to: string }[] = [];
    for (const dep of selected.dependencies) {
      if (itemById.has(dep) && itemById.has(selected.id)) {
        map.set(dep, "pred");
        edges.push({ from: dep, to: selected.id });
      }
    }
    for (const other of tasks) {
      if (other.dependencies.includes(selected.id) && itemById.has(other.id) && itemById.has(selected.id)) {
        map.set(other.id, "succ");
        edges.push({ from: selected.id, to: other.id });
      }
    }
    return { map, edges };
  }, [selectedId, tasks, itemById]);

  const today = toDateString(new Date());
  const hourStep = 6 * 60 * ppm;
  const gridStyle = {
    backgroundImage: [
      `repeating-linear-gradient(to right, rgb(203 213 225) 0 1px, transparent 1px ${MINUTES_PER_DAY * ppm}px)`,
      `repeating-linear-gradient(to right, rgb(226 232 240) 0 1px, transparent 1px ${hourStep}px)`,
    ].join(","),
  };

  const selectedItem = selectedId ? itemById.get(selectedId) : undefined;

  const hoverItem = hoverId ? itemById.get(hoverId) : undefined;
  const hoverTask = hoverItem ? tasks.find((t) => t.id === hoverItem.task.id) : undefined;
  const hoverDeps = hoverTask ? hoverTask.dependencies.map((d) => tasks.find((t) => t.id === d)?.title ?? d) : [];
  const hoverWhy = hoverItem ? explainScheduled(hoverItem.task, { weekStart, tasks, busyEvents, scheduled, breakMinutes, planStart }) : null;
  const dayLabel = (m: number) => ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][Math.min(6, Math.floor(m / MINUTES_PER_DAY))];

  const totals = useMemo(() => {
    let own = 0;
    let hired = 0;
    for (const item of items) (item.who === "self" ? (own += item.end - item.start) : (hired += item.end - item.start));
    return { own, hired };
  }, [items]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-mist px-3 py-2 text-xs text-slate-600">
        <span className="font-medium text-slate-700">Zoom</span>
        {ZOOMS.map((z) => (
          <button
            key={z.id}
            type="button"
            aria-pressed={zoom === z.id}
            onClick={() => setZoom(z.id)}
            className={cn(
              "min-h-7 rounded-md border px-2.5 py-1",
              zoom === z.id ? "border-brand-400 bg-brand-50 text-brand-800" : "border-line bg-surface hover:bg-white",
            )}
          >
            {z.label}
          </button>
        ))}
        {selectedItem ? (
          <span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-800" role="status">
            {selectedItem.task.mandatory ? "★ " : ""}
            {selectedItem.task.title ?? selectedItem.task.id} · {formatTime(selectedItem.start % MINUTES_PER_DAY)}–
            {formatTime(selectedItem.end % MINUTES_PER_DAY)} · {WHO_LABEL[selectedItem.who]}
          </span>
        ) : null}
        <span className="ml-auto">
          Your time {formatDuration(totals.own)}
          {totals.hired > 0 ? ` · hired ${formatDuration(totals.hired)}` : ""}
        </span>
      </div>

      <div
        className="max-h-[520px] overflow-auto rounded-b-lg border-b border-line bg-surface"
        data-testid="gantt-scroll"
        onMouseMove={onPointerMove}
        onMouseLeave={() => setHoverId(null)}
      >
        <div className="relative" style={{ width: LABEL_W + trackW }}>
          {/* Sticky time axis */}
          <div className="sticky top-0 z-30 flex border-b border-line bg-surface" style={{ height: HEADER_H }}>
            <div
              className="sticky left-0 z-40 flex shrink-0 items-end border-r border-line bg-surface px-2 pb-1 text-xs text-slate-500"
              style={{ width: LABEL_W }}
            >
              Resource / task
            </div>
            <div className="flex" style={{ width: trackW }}>
              {days.map((day) => {
                const isToday = day === today;
                return (
                  <div
                    key={day}
                    className={cn("relative border-r border-line", isToday && "bg-brand-50")}
                    style={{ width: MINUTES_PER_DAY * ppm }}
                  >
                    <p className="px-1.5 pt-0.5 text-xs font-semibold text-slate-700">
                      {parseDateOnly(day).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}
                    </p>
                    {[0, 6, 12, 18].map((hour) => (
                      <span
                        key={hour}
                        className="absolute bottom-0.5 text-[11px] text-slate-500"
                        style={{ left: hour * 60 * ppm + 3 }}
                      >
                        {String(hour).padStart(2, "0")}:00
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Body */}
          <div className="relative" style={{ height: bodyHeight }}>
            {/* grid + busy bands + finish marker, aligned with the track area */}
            <div className="pointer-events-none absolute top-0" style={{ left: LABEL_W, width: trackW, height: bodyHeight }}>
              <div className="absolute inset-0" style={gridStyle} />
              {busy.map(({ event, start, end }) => (
                <div
                  key={event.id}
                  className="absolute top-0 bottom-0 border-x border-dashed border-slate-300"
                  style={{
                    left: Math.max(0, start) * ppm,
                    width: Math.max(1, (Math.min(end, DAYS * MINUTES_PER_DAY) - Math.max(0, start)) * ppm),
                    backgroundImage:
                      "repeating-linear-gradient(135deg, rgba(148,163,184,0.28) 0 5px, rgba(148,163,184,0.10) 5px 10px)",
                  }}
                  title={`${event.title} · ${formatTime(start % MINUTES_PER_DAY)}–${formatTime(end % MINUTES_PER_DAY)}`}
                />
              ))}
              {finishMinute !== undefined && finishMinute > 0 ? (
                <div
                  className="absolute top-0 bottom-0 z-10 border-l-2 border-brand-500"
                  style={{ left: finishMinute * ppm }}
                >
                  <span className="absolute left-1 top-0.5 whitespace-nowrap rounded bg-brand-500 px-1 text-[10px] font-medium text-white">
                    Finish {formatTime(finishMinute % MINUTES_PER_DAY)}
                  </span>
                </div>
              ) : null}
            </div>

            {/* Resource lanes */}
            <SectionTitle top={0} text="Who does what" />
            {lanes.map((lane, laneIndex) => {
              const top = laneTop + laneIndex * ROW_H;
              const minutes = lane.items.reduce((sum, item) => sum + (item.end - item.start), 0);
              return (
                    <Row key={lane.key} top={top}>
                      <RowLabel>
                        <span className="font-medium text-slate-800">{lane.label}</span>
                        <span className="ml-1 text-[10px] text-slate-400">
                          {lane.who === "self" ? `${lane.items.length} tasks` : `hired · ${lane.items.length} · ${Math.round(minutes / 6) / 10}h`}
                        </span>
                      </RowLabel>
                      {lane.items.map((item) => (
                        <Bar
                          key={item.task.id}
                          item={item}
                          ppm={ppm}
                          selected={item.task.id === selectedId}
                          link={links.map.get(item.task.id) ?? null}
                          onSelect={onSelect}
                          compact
                        />
                      ))}
                    </Row>
              );
            })}

            {/* Per-task rows */}
            <SectionTitle top={taskHeadTop} text={`Tasks (${items.length})`} />
            {items.map((item, index) => (
              <Row key={item.task.id} top={taskTop + index * ROW_H} striped={index % 2 === 1}>
                <RowLabel>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => onSelect?.(item.task.id)}
                    className={cn(
                      "block w-full truncate text-left text-xs",
                      item.task.id === selectedId ? "font-semibold text-brand-700" : "text-slate-700 hover:text-slate-900",
                    )}
                    title={item.task.title ?? item.task.id}
                  >
                    {item.task.mandatory ? "★ " : ""}
                    {item.task.title ?? item.task.id}
                  </button>
                </RowLabel>
                <Bar
                  item={item}
                  ppm={ppm}
                  selected={item.task.id === selectedId}
                  link={links.map.get(item.task.id) ?? null}
                  onSelect={onSelect}
                />
              </Row>
            ))}

            {/* Dependency links for the selected task */}
            {links.edges.length > 0 ? (
              <svg
                className="pointer-events-none absolute top-0 z-20"
                style={{ left: LABEL_W, width: trackW, height: bodyHeight }}
              >
                {links.edges.map((edge) => {
                  const from = itemById.get(edge.from);
                  const to = itemById.get(edge.to);
                  const fromRow = rowOf.get(edge.from);
                  const toRow = rowOf.get(edge.to);
                  if (!from || !to || fromRow === undefined || toRow === undefined) return null;
                  const x1 = from.end * ppm;
                  const x2 = to.start * ppm;
                  const y1 = taskTop + fromRow * ROW_H + ROW_H / 2;
                  const y2 = taskTop + toRow * ROW_H + ROW_H / 2;
                  return (
                    <g key={`${edge.from}-${edge.to}`} stroke="rgb(217 119 6)" fill="none" strokeWidth={1.5}>
                      <path d={`M ${x1} ${y1} H ${x1 + 6} V ${y2} H ${Math.max(x1 + 6, x2)}`} />
                      <circle cx={x2} cy={y2} r={3} fill="rgb(217 119 6)" stroke="none" />
                      <title>{`${edge.from} must finish before ${edge.to}`}</title>
                    </g>
                  );
                })}
              </svg>
            ) : null}
          </div>
        </div>
      </div>

      {hoverItem ? (
        <div
          ref={tipRef}
          role="tooltip"
          className="pointer-events-none fixed left-0 top-0 z-50 w-72 rounded-lg border border-line bg-surface p-3 text-xs text-slate-700 shadow-lg"
          style={{ transform: "translate(-9999px, 0)" }}
        >
          <p className="text-sm font-semibold text-slate-900">
            {hoverItem.task.mandatory ? "★ " : ""}
            {hoverItem.task.title ?? hoverItem.task.id}
          </p>
          <p className="mt-0.5">
            {dayLabel(hoverItem.start)} · {formatTime(hoverItem.start % MINUTES_PER_DAY)}–{formatTime(hoverItem.end % MINUTES_PER_DAY)} ·{" "}
            {formatDuration(hoverItem.end - hoverItem.start)}
          </p>
          <p className="mt-1">
            {hoverItem.who === "self"
              ? "Done by you"
              : `Done by ${hoverItem.task.worker_id ?? WHO_LABEL[hoverItem.who]} (cost ${(hoverItem.task.cost ?? 0).toFixed(2)})`}
            {" · "}Priority {hoverItem.task.priority} · score {hoverItem.task.score.toFixed(2)}
            {hoverItem.task.mandatory ? " · mandatory" : ""}
          </p>
          {hoverDeps.length > 0 ? <p className="mt-1">After: {hoverDeps.join(", ")}</p> : null}
          {hoverWhy ? <p className="mt-2 border-t border-line pt-2 text-slate-600">{hoverWhy}</p> : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 border-t border-line bg-mist px-3 py-2 text-xs text-slate-600">
        <Legend color="bg-rose-100 border-rose-300" label="Priority 5" />
        <Legend color="bg-brand-50 border-brand-300" label="Priority 4" />
        <Legend color="bg-violet-50 border-violet-300" label="Priority 3" />
        <Legend color="bg-amber-50 border-amber-300" label="Priority 2" />
        <Legend color="bg-slate-100 border-slate-300" label="Priority 1" />
        <Legend color="bg-slate-200 border-slate-300" label="Busy" dashed />
        <Legend color="bg-emerald-400 border-emerald-400" label="Rest between your tasks" />
        <Legend color="bg-white border-emerald-500" label="Hired human" />
        <Legend color="bg-white border-sky-500" label="Hired bot" dashed />
        <span className="ml-auto">Minimum gap between your tasks: {breakMinutes} min. Select a task to see its dependencies.</span>
      </div>
    </div>
  );
}

function SectionTitle({ top, text }: { top: number; text: string }) {
  return (
    <div className="absolute left-0 flex" style={{ top, height: SECTION_H, width: "100%" }}>
      <div
        className="sticky left-0 z-20 flex shrink-0 items-center border-r border-line bg-surface px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500"
        style={{ width: LABEL_W, height: SECTION_H }}
      >
        {text}
      </div>
    </div>
  );
}

function Row({ top, striped, children }: { top: number; striped?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("absolute left-0 flex", striped && "bg-slate-50/60")} style={{ top, height: ROW_H, width: "100%" }}>
      {children}
    </div>
  );
}

function RowLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="sticky left-0 z-20 flex shrink-0 items-center overflow-hidden border-r border-line bg-surface px-2 text-xs"
      style={{ width: LABEL_W, height: ROW_H }}
    >
      {children}
    </div>
  );
}

const Bar = memo(function Bar({
  item,
  ppm,
  selected,
  link,
  onSelect,
  compact,
}: {
  item: Item;
  ppm: number;
  selected: boolean;
  link: Link;
  onSelect?: (id: string) => void;
  compact?: boolean;
}) {
  const { task, start, end, who } = item;
  const width = Math.max(3, (end - start) * ppm);
  const label = task.title ?? task.id;
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={`${label}, ${formatTime(start % MINUTES_PER_DAY)} to ${formatTime(end % MINUTES_PER_DAY)}, ${WHO_LABEL[who]}`}
      onClick={() => onSelect?.(task.id)}
      className={cn(
        "absolute z-10 overflow-hidden whitespace-nowrap rounded-sm border px-1.5 text-left text-xs leading-none",
        TASK_TONES[task.priority] ?? TASK_TONES[3],
        WHO_STYLE[who],
        task.mandatory && "font-semibold",
        link === "pred" && "ring-2 ring-amber-500",
        link === "succ" && "ring-2 ring-emerald-500",
        selected && "z-20 ring-2 ring-brand-500",
      )}
      style={{ left: LABEL_W + start * ppm, top: (ROW_H - BAR_H) / 2, width, height: BAR_H }}
      data-task-id={task.id}
    >
      {compact ? (width >= 64 ? label : null) : width >= 104 ? `${formatTime(start % MINUTES_PER_DAY)}–${formatTime(end % MINUTES_PER_DAY)}` : null}
    </button>
  );
});

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn("h-3 w-3 rounded border-2", color, dashed && "border-dashed")} />
      {label}
    </span>
  );
}
