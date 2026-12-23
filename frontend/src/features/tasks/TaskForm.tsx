import { useEffect, useMemo } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Dialog } from "../../components/ui/dialog";
import { Button } from "../../components/ui/button";
import { Input, Select, Textarea } from "../../components/ui/fields";
import type { Task } from "../../types/task";

const makeSchema = (weekStart: string) =>
  z
    .object({
      title: z.string().trim().min(1, "Title is required").max(120, "Keep the title under 120 characters"),
      description: z.string().trim().max(500, "Keep the description under 500 characters"),
      duration_minutes: z.number().int().positive("Duration must be a positive number of minutes"),
      priority: z.number().int().min(1, "Priority must be 1-5").max(5, "Priority must be 1-5"),
      mandatory: z.boolean(),
      earliest_start: z.string(),
      deadline: z.string(),
      dependencies: z.array(z.string()),
      hire: z.array(z.enum(["human", "bot"])),
    })
    .superRefine((value, ctx) => {
      if (value.earliest_start && value.deadline) {
        const es = toMinutes(value.earliest_start, weekStart);
        const dl = toMinutes(value.deadline, weekStart);
        if (es !== null && dl !== null && dl - es < value.duration_minutes) {
          ctx.addIssue({
            code: "custom",
            path: ["deadline"],
            message: "Deadline leaves less time than the task duration",
          });
        }
      }
      if (value.deadline && toMinutes(value.deadline, weekStart) === null) {
        ctx.addIssue({ code: "custom", path: ["deadline"], message: "Deadline must be inside the planning week" });
      }
      if (value.earliest_start && toMinutes(value.earliest_start, weekStart) === null) {
        ctx.addIssue({
          code: "custom",
          path: ["earliest_start"],
          message: "Earliest start must be inside the planning week",
        });
      }
    });

export type TaskFormValues = z.infer<ReturnType<typeof makeSchema>>;

export interface TaskFormPayload {
  title: string;
  description: string | undefined;
  duration_minutes: number;
  priority: number;
  mandatory: boolean;
  earliest_start?: string;
  deadline?: string;
  dependencies: string[];
  hire: ("human" | "bot")[];
}

interface TaskFormProps {
  open: boolean;
  onClose: () => void;
  task?: Task | null;
  allTasks: Task[];
  weekStart: string;
  onSubmit: (values: TaskFormPayload) => void;
}

function toMinutes(value: string, weekStart: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const base = new Date(`${weekStart}T00:00:00`).getTime();
  const target = new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
  const minutes = Math.round((target - base) / 60000);
  return minutes >= 0 && minutes < 10080 ? minutes : null;
}

export function TaskForm({ open, onClose, task, allTasks, weekStart, onSubmit }: TaskFormProps) {
  const schema = useMemo(() => makeSchema(weekStart), [weekStart]);

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<TaskFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: "",
      description: "",
      duration_minutes: 60,
      priority: 3,
      mandatory: false,
      earliest_start: "",
      deadline: "",
      dependencies: [],
      hire: [],
    },
  });

  useEffect(() => {
    if (!open) return;
    reset(
      task
        ? {
            title: task.title,
            description: task.description ?? "",
            duration_minutes: task.duration_minutes,
            priority: task.priority,
            mandatory: task.mandatory,
            earliest_start: task.earliest_start ?? "",
            deadline: task.deadline ?? "",
            dependencies: [...task.dependencies],
            hire: [...(task.hire ?? [])],
          }
        : {
            title: "",
            description: "",
            duration_minutes: 60,
            priority: 3,
            mandatory: false,
            earliest_start: "",
            deadline: "",
            dependencies: [],
            hire: [],
          },
    );
    // Only re-initialize when the dialog opens or a different task is edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task?.id]);

  const dependencyOptions = allTasks.filter((candidate) => candidate.id !== task?.id);

  const submit = (values: TaskFormValues) => {
    onSubmit({
      title: values.title.trim(),
      description: values.description.trim() || undefined,
      duration_minutes: values.duration_minutes,
      priority: values.priority,
      mandatory: values.mandatory,
      earliest_start: values.earliest_start || undefined,
      deadline: values.deadline || undefined,
      dependencies: values.dependencies,
      hire: values.hire,
    });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={task ? "Edit task" : "Add task"}
      description="Times are local to the planning week. Duration is in minutes."
      footer={null}
    >
      <form id="task-form" onSubmit={handleSubmit(submit)} className="space-y-4">
        <div>
          <label className="label" htmlFor="task-title">
            Title
          </label>
          <Input id="task-title" placeholder="e.g. Write project report" {...register("title")} />
          {errors.title ? <p className="field-error">{errors.title.message}</p> : null}
        </div>

        <div>
          <label className="label" htmlFor="task-description">
            Description (optional)
          </label>
          <Textarea
            id="task-description"
            rows={2}
            placeholder="Notes for this task"
            {...register("description")}
          />
          {errors.description ? <p className="field-error">{errors.description.message}</p> : null}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="task-duration">
              Duration (minutes)
            </label>
            <Input
              id="task-duration"
              type="number"
              min={1}
              step={1}
              {...register("duration_minutes", { valueAsNumber: true })}
            />
            {errors.duration_minutes ? (
              <p className="field-error">{errors.duration_minutes.message}</p>
            ) : null}
          </div>
          <div>
            <label className="label" htmlFor="task-priority">
              Priority (1-5)
            </label>
            <Select id="task-priority" {...register("priority", { valueAsNumber: true })}>
              <option value={5}>5 — Critical</option>
              <option value={4}>4 — High</option>
              <option value={3}>3 — Normal</option>
              <option value={2}>2 — Low</option>
              <option value={1}>1 — Whenever</option>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="task-earliest">
              Earliest start
            </label>
            <Input id="task-earliest" type="datetime-local" {...register("earliest_start")} />
            <p className="hint">Week starts {weekStart}. Leave empty to allow any time.</p>
            {errors.earliest_start ? (
              <p className="field-error">{errors.earliest_start.message}</p>
            ) : null}
          </div>
          <div>
            <label className="label" htmlFor="task-deadline">
              Deadline
            </label>
            <Input id="task-deadline" type="datetime-local" {...register("deadline")} />
            {errors.deadline ? <p className="field-error">{errors.deadline.message}</p> : null}
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="h-4 w-4 rounded border-line" {...register("mandatory")} />
          Mandatory task — must be scheduled
        </label>

        <div>
          <span className="label">Can be hired out</span>
          <Controller
            control={control}
            name="hire"
            render={({ field }) => (
              <div className="flex gap-4 rounded-lg border border-line p-2">
                {(["human", "bot"] as const).map((worker) => (
                  <label key={worker} className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={(field.value ?? []).includes(worker)}
                      onChange={(event) => {
                        const current = field.value ?? [];
                        field.onChange(
                          event.target.checked ? [...current, worker] : current.filter((w) => w !== worker),
                        );
                      }}
                    />
                    {worker === "human" ? "Human" : "Bot"}
                  </label>
                ))}
              </div>
            )}
          />
          <p className="hint">
            A hired worker does the task in parallel with you, for a cost proportional to its duration. Used only when the
            planning objective is not "Best score".
          </p>
        </div>

        <div>
          <span className="label">Dependencies (must finish first)</span>
          <Controller
            control={control}
            name="dependencies"
            render={({ field }) => (
              <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-line p-2">
                {dependencyOptions.length === 0 ? (
                  <p className="p-1 text-xs text-slate-500">No other tasks yet.</p>
                ) : (
                  dependencyOptions.map((candidate) => {
                    const checked = (field.value ?? []).includes(candidate.id);
                    return (
                      <label
                        key={candidate.id}
                        className="flex items-center gap-2 text-xs text-slate-700"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) => {
                            const current = field.value ?? [];
                            field.onChange(
                              event.target.checked
                                ? [...current, candidate.id]
                                : current.filter((id) => id !== candidate.id),
                            );
                          }}
                        />
                        {candidate.title}
                      </label>
                    );
                  })
                )}
              </div>
            )}
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">{task ? "Save changes" : "Add task"}</Button>
        </div>
      </form>
    </Dialog>
  );
}
