import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePlannerStore } from "../../store/plannerStore";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import { GanttChart } from "../../components/GanttChart";
import { VerdictStrip } from "../../components/ResultPanel";
import { TrashIcon } from "../../components/icons";
import { compareSnapshots } from "../../lib/history";
import { expandBusyEvents } from "../../lib/recurrence";
import { addDays, formatShort } from "../../lib/dates";
import { cn } from "../../lib/utils";
import type { PlanSnapshot } from "../../types/history";
import { OBJECTIVE_LABELS } from "../../types/task";

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const signed = (n: number, digits = 2) => `${n > 0 ? "+" : ""}${n.toFixed(digits)}`;

export function HistoryPage() {
  const history = usePlannerStore((s) => s.history);
  const saves = usePlannerStore((s) => s.saves);
  const deleteSnapshot = usePlannerStore((s) => s.deleteSnapshot);
  const clearHistory = usePlannerStore((s) => s.clearHistory);
  const restoreSnapshot = usePlannerStore((s) => s.restoreSnapshot);
  const navigate = useNavigate();
  const [openId, setOpenId] = useState<string | null>(null);
  const [selectedTask, setSelectedTask] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const open = history.find((s) => s.id === openId) ?? history[0] ?? null;
  const previous = open ? history[history.findIndex((s) => s.id === open.id) + 1] : undefined;
  const delta = open && previous ? compareSnapshots(open, previous) : null;
  const busy = useMemo(() => (open ? expandBusyEvents(open.data.busyEvents, open.data.weekStart) : []), [open]);

  const exportAll = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), history, savedSets: saves.filter((s) => !s.builtin) }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lazy-planner-history-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">History</h1>
          <p className="mt-1 text-sm text-slate-500">
            Every plan you generate is kept in this browser, with the tasks and settings that produced it. Your current work is also saved automatically.
          </p>
        </div>
        {history.length > 0 ? (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={exportAll}>Export JSON</Button>
            {confirmClear ? (
              <Button variant="secondary" onClick={() => { clearHistory(); setConfirmClear(false); setOpenId(null); }}>
                Delete all {history.length}?
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => setConfirmClear(true)}>Clear history</Button>
            )}
          </div>
        ) : null}
      </div>

      {history.length === 0 ? (
        <Card>
          <p className="py-6 text-center text-sm text-slate-500">
            No plans yet. Generate a schedule on the Planning page and it will show up here.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <Card className="p-0">
            <ul className="max-h-[70vh] divide-y divide-line overflow-y-auto">
              {history.map((s, i) => (
                <li key={s.id}>
                  <button
                    type="button"
                    aria-pressed={open?.id === s.id}
                    onClick={() => { setOpenId(s.id); setSelectedTask(null); }}
                    className={cn("w-full px-4 py-3 text-left hover:bg-mist", open?.id === s.id && "bg-brand-50")}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-800">{when(s.createdAt)}</span>
                      <Badge tone={s.result.status === "OPTIMAL" ? "green" : s.result.status === "FEASIBLE" ? "brand" : "amber"}>
                        {s.result.status.toLowerCase()}
                      </Badge>
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      Week of {formatShort(s.data.weekStart)} · score {s.result.score.toFixed(1)} · {s.result.scheduled_tasks.length} placed
                      {s.result.unscheduled_tasks.length ? `, ${s.result.unscheduled_tasks.length} left out` : ""}
                    </span>
                    {i === 0 ? <span className="mt-0.5 block text-[11px] text-brand-700">Latest</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          {open ? <Detail snapshot={open} delta={delta} busy={busy} selected={selectedTask} onSelect={setSelectedTask}
            onRestore={() => { if (restoreSnapshot(open.id)) navigate("/plan"); }}
            onDelete={() => { deleteSnapshot(open.id); setOpenId(null); }} /> : null}
        </div>
      )}
    </div>
  );
}

function Detail({ snapshot, delta, busy, selected, onSelect, onRestore, onDelete }: {
  snapshot: PlanSnapshot;
  delta: ReturnType<typeof compareSnapshots> | null;
  busy: ReturnType<typeof expandBusyEvents>;
  selected: string | null;
  onSelect: (id: string) => void;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const { data, result } = snapshot;
  return (
    <div className="min-w-0 space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Plan from {when(snapshot.createdAt)}</CardTitle>
          <CardDescription>
            {formatShort(data.weekStart)} — {formatShort(addDays(data.weekStart, 6))} · {data.tasks.length} tasks · {busy.length} busy blocks ·{" "}
            {data.breakMinutes} min gap · {OBJECTIVE_LABELS[data.objective]}
          </CardDescription>
        </CardHeader>
        {delta ? (
          <p className="mb-3 text-sm text-slate-600">
            Compared with the plan before it: score {signed(delta.score)}, {signed(delta.scheduled, 0)} tasks placed, time used {signed(delta.utilization * 100, 1)} points.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button onClick={onRestore}>Restore these tasks and settings</Button>
          <Button variant="secondary" onClick={onDelete}>
            <TrashIcon className="h-4 w-4" /> Delete this plan
          </Button>
        </div>
      </Card>
      <VerdictStrip result={result} showLink={false} />
      <Card className="p-0">
        <GanttChart
          weekStart={data.weekStart}
          busyEvents={busy}
          scheduled={result.scheduled_tasks}
          tasks={data.tasks}
          breakMinutes={data.breakMinutes}
          finishMinute={result.finish_minute}
          selectedId={selected}
          onSelect={onSelect}
          planStart={snapshot.planStart}
        />
      </Card>
    </div>
  );
}
