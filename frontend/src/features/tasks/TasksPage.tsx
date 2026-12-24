import { useMemo, useState } from "react";
import { usePlannerStore } from "../../store/plannerStore";
import type { Task } from "../../types/task";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { Card } from "../../components/ui/card";
import { Dialog } from "../../components/ui/dialog";
import { Input, Select } from "../../components/ui/fields";
import { PlusIcon, TrashIcon, PencilIcon, CheckIcon, LockIcon } from "../../components/icons";
import { SavedSetsCard } from "./SavedSetsCard";
import { TaskForm, type TaskFormPayload } from "./TaskForm";
import { formatDuration, formatShort } from "../../lib/dates";

type Filter = "all" | "mandatory" | "optional";
type Sort = "priority" | "duration" | "title" | "deadline";

export function TasksPage() {
  const tasks = usePlannerStore((state) => state.tasks);
  const addTask = usePlannerStore((state) => state.addTask);
  const updateTask = usePlannerStore((state) => state.updateTask);
  const deleteTask = usePlannerStore((state) => state.deleteTask);
  const clearTasks = usePlannerStore((state) => state.clearTasks);
  const unlockTask = usePlannerStore((state) => state.unlockTask);
  const setTaskDone = usePlannerStore((state) => state.setTaskDone);
  const weekStart = usePlannerStore((state) => state.weekStart);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("priority");
  const [deleting, setDeleting] = useState<Task | null>(null);
  const [clearing, setClearing] = useState(false);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = tasks.filter((task) => {
      if (filter === "mandatory" && !task.mandatory) return false;
      if (filter === "optional" && task.mandatory) return false;
      if (!query) return true;
      return task.title.toLowerCase().includes(query) || task.id.toLowerCase().includes(query);
    });

    const sorted = [...filtered];
    switch (sort) {
      case "priority":
        sorted.sort((a, b) => b.priority - a.priority || a.duration_minutes - b.duration_minutes);
        break;
      case "duration":
        sorted.sort((a, b) => b.duration_minutes - a.duration_minutes || b.priority - a.priority);
        break;
      case "title":
        sorted.sort((a, b) => a.title.localeCompare(b.title));
        break;
      case "deadline":
        sorted.sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999"));
        break;
    }
    return sorted;
  }, [tasks, search, filter, sort]);

  const openCreate = () => {
    setEditing(null);
    setOpen(true);
  };

  const openEdit = (task: Task) => {
    setEditing(task);
    setOpen(true);
  };

  const handleSubmit = (values: TaskFormPayload) => {
    const payload = {
      title: values.title,
      description: values.description,
      duration_minutes: values.duration_minutes,
      priority: values.priority,
      mandatory: values.mandatory,
      earliest_start: values.earliest_start,
      deadline: values.deadline,
      dependencies: values.dependencies,
      hire: values.hire,
    };

    if (editing) {
      updateTask(editing.id, payload);
    } else {
      addTask({
        id: `task-${Date.now().toString(36)}`,
        ...payload,
        dependencies: [...payload.dependencies],
        hire: [...payload.hire],
      });
    }
    setOpen(false);
    setEditing(null);
  };

  const handleDelete = () => {
    if (deleting) deleteTask(deleting.id);
    setDeleting(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Tasks</h1>
          <p className="mt-1 text-sm text-slate-500">
            {tasks.length} tasks · {tasks.filter((t) => t.mandatory).length} mandatory · week of{" "}
            {formatShort(weekStart)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="danger" onClick={() => setClearing(true)} disabled={tasks.length === 0}>
            <TrashIcon className="h-4 w-4" />
            Remove all
          </Button>
          <Button onClick={openCreate}>
            <PlusIcon className="h-4 w-4" />
            Add task
          </Button>
        </div>
      </div>

      <SavedSetsCard />

      <Card>
        <div className="grid gap-3 md:grid-cols-[1fr_auto_auto_auto] md:items-center">
          <div>
            <label className="label" htmlFor="task-search">
              Search
            </label>
            <Input
              id="task-search"
              placeholder="Title or id"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="task-filter">
              Filter
            </label>
            <Select id="task-filter" value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
              <option value="all">All tasks</option>
              <option value="mandatory">Mandatory</option>
              <option value="optional">Optional</option>
            </Select>
          </div>
          <div>
            <label className="label" htmlFor="task-sort">
              Sort
            </label>
            <Select id="task-sort" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
              <option value="priority">Priority</option>
              <option value="duration">Duration</option>
              <option value="deadline">Deadline</option>
              <option value="title">Title</option>
            </Select>
          </div>
          <div className="flex items-end justify-end md:pb-0">
            <p className="text-xs text-slate-500">
              Showing {visible.length} of {tasks.length}
            </p>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-mist text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Task</th>
                <th className="px-4 py-2 font-medium">Priority</th>
                <th className="px-4 py-2 font-medium">Type</th>
                <th className="px-4 py-2 font-medium">Duration</th>
                <th className="px-4 py-2 font-medium">Window</th>
                <th className="px-4 py-2 font-medium">Depends on</th>
                <th className="px-4 py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visible.map((task) => (
                <tr key={task.id} className="hover:bg-mist/60">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{task.title}</p>
                    {task.description ? (
                      <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">{task.description}</p>
                    ) : null}
                    <p className="mt-0.5 text-[11px] text-slate-500">{task.id}</p>
                    {task.done ? <Badge tone="green">Done</Badge> : null}
                    {task.fixed_start ? <Badge tone="brand">Locked {task.fixed_start.slice(5, 16).replace("T", " ")}</Badge> : null}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={task.priority >= 4 ? "brand" : task.priority === 3 ? "violet" : "neutral"}>
                      P{task.priority}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    {task.mandatory ? (
                      <Badge tone="rose">Mandatory</Badge>
                    ) : (
                      <Badge tone="neutral">Optional</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{formatDuration(task.duration_minutes)}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {task.earliest_start || task.deadline ? (
                      <>
                        {task.earliest_start ? formatShort(task.earliest_start.slice(0, 10)) : "Any day"}
                        {task.earliest_start && task.deadline ? " → " : ""}
                        {task.deadline ? formatShort(task.deadline.slice(0, 10)) : ""}
                      </>
                    ) : (
                      <span className="text-slate-400">Any time</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {task.dependencies.length ? task.dependencies.join(", ") : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      {task.fixed_start ? (
                        <Button variant="ghost" size="icon" aria-label={`Unlock ${task.title}`} title="Unlock" onClick={() => unlockTask(task.id)}>
                          <LockIcon className="h-4 w-4" />
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`${task.done ? "Reopen" : "Mark done"} ${task.title}`}
                        title={task.done ? "Reopen" : "Mark done"}
                        aria-pressed={Boolean(task.done)}
                        onClick={() => setTaskDone(task.id, !task.done)}
                      >
                        <CheckIcon className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon" aria-label={`Edit ${task.title}`} onClick={() => openEdit(task)}>
                        <PencilIcon className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${task.title}`}
                        onClick={() => setDeleting(task)}
                      >
                        <TrashIcon className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                    No tasks match the current search and filters.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Card>

      <TaskForm
        open={open}
        task={editing}
        allTasks={tasks}
        weekStart={weekStart}
        onClose={() => {
          setOpen(false);
          setEditing(null);
        }}
        onSubmit={handleSubmit}
      />

      <Dialog
        open={clearing}
        onClose={() => setClearing(false)}
        title="Remove all tasks?"
        description={`All ${tasks.length} tasks will be removed from the planner.`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setClearing(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                clearTasks();
                setClearing(false);
              }}
            >
              Remove all
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-700">
          Busy events and settings stay. Use "Save current set as" above first if you may want these tasks back; saved sets
          are not affected.
        </p>
      </Dialog>

      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Delete task?"
        description={deleting ? `"${deleting.title}" will be removed. Any dependent tasks will have this dependency removed.` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleDelete}>
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-700">
          This only changes your local task list. Nothing is sent to a solver until you generate a schedule.
        </p>
      </Dialog>
    </div>
  );
}
