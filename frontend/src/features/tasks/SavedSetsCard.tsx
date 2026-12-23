import { useMemo, useState } from "react";
import { usePlannerStore } from "../../store/plannerStore";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import { Input } from "../../components/ui/fields";
import { PlusIcon, TrashIcon } from "../../components/icons";
import { OBJECTIVE_LABELS } from "../../types/task";
import type { SavedSet } from "../../types/saves";

function summary(save: SavedSet): string {
  const d = save.data;
  const hireable = d.tasks.filter((t) => (t.hire?.length ?? 0) > 0).length;
  return [
    `${d.tasks.length} tasks`,
    `${d.busyEvents.length} busy`,
    `${d.breakMinutes} min gap`,
    OBJECTIVE_LABELS[d.objective],
    hireable > 0 ? `${hireable} hireable` : null,
    d.maxHumans != null ? `max ${d.maxHumans} human${d.maxHumans === 1 ? "" : "s"}` : null,
    d.maxBots != null ? `max ${d.maxBots} bot${d.maxBots === 1 ? "" : "s"}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Save the current tasks and settings under a name, and reload any save or built-in test scenario later. */
export function SavedSetsCard() {
  const saves = usePlannerStore((state) => state.saves);
  const saveCurrent = usePlannerStore((state) => state.saveCurrent);
  const loadSave = usePlannerStore((state) => state.loadSave);
  const overwriteSave = usePlannerStore((state) => state.overwriteSave);
  const deleteSave = usePlannerStore((state) => state.deleteSave);
  const renameSave = usePlannerStore((state) => state.renameSave);
  const taskCount = usePlannerStore((state) => state.tasks.length);

  const [name, setName] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const mine = useMemo(() => saves.filter((s) => !s.builtin), [saves]);
  const builtin = useMemo(() => saves.filter((s) => s.builtin), [saves]);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const saved = saveCurrent(name);
    if (!saved) {
      setMessage("Give the save a name.");
      return;
    }
    setMessage(`Saved “${saved.name}” (${saved.data.tasks.length} tasks).`);
    setName("");
  };

  const load = (save: SavedSet) => {
    if (loadSave(save.id)) setMessage(`Loaded “${save.name}”. Generate a schedule to solve it.`);
  };

  const renderRow = (save: SavedSet) => (
    <li key={save.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
      <div className="min-w-0 flex-1">
        {renaming?.id === save.id ? (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              renameSave(save.id, renaming.value);
              setRenaming(null);
            }}
          >
            <Input
              aria-label={`New name for ${save.name}`}
              value={renaming.value}
              onChange={(event) => setRenaming({ id: save.id, value: event.target.value })}
              autoFocus
            />
            <Button type="submit" variant="secondary">
              Save
            </Button>
          </form>
        ) : (
          <>
            <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <span className="truncate">{save.name}</span>
              {save.builtin ? <Badge tone="violet">test</Badge> : null}
            </span>
            <span className="block text-xs text-slate-500">{summary(save)}</span>
            {save.description ? <span className="mt-0.5 block text-xs text-slate-400">{save.description}</span> : null}
            {!save.builtin ? (
              <span className="block text-[11px] text-slate-400">Saved {new Date(save.createdAt).toLocaleString()}</span>
            ) : null}
          </>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button type="button" variant="secondary" onClick={() => load(save)} aria-label={`Load ${save.name}`}>
          Load
        </Button>
        {!save.builtin ? (
          <>
            {confirmOverwrite === save.id ? (
              <button
                type="button"
                className="rounded bg-amber-500 px-2 py-1 text-xs text-white"
                onClick={() => {
                  const updated = overwriteSave(save.id);
                  setConfirmOverwrite(null);
                  if (updated) setMessage(`Overwrote “${updated.name}” with the current set (${updated.data.tasks.length} tasks).`);
                }}
                aria-label={`Confirm overwrite ${save.name}`}
              >
                Overwrite?
              </button>
            ) : (
              <Button
                type="button"
                variant="secondary"
                onClick={() => setConfirmOverwrite(save.id)}
                aria-label={`Save current set over ${save.name}`}
              >
                Save
              </Button>
            )}
            <button
              type="button"
              className="rounded px-2 py-1 text-xs text-slate-500 hover:bg-mist"
              onClick={() => setRenaming({ id: save.id, value: save.name })}
              aria-label={`Rename ${save.name}`}
            >
              Rename
            </button>
            {confirmDelete === save.id ? (
              <button
                type="button"
                className="rounded bg-rose-600 px-2 py-1 text-xs text-white"
                onClick={() => {
                  deleteSave(save.id);
                  setConfirmDelete(null);
                }}
                aria-label={`Confirm delete ${save.name}`}
              >
                Delete?
              </button>
            ) : (
              <button
                type="button"
                className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                onClick={() => setConfirmDelete(save.id)}
                aria-label={`Delete ${save.name}`}
              >
                <TrashIcon className="h-4 w-4" />
              </button>
            )}
          </>
        ) : null}
      </div>
    </li>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Saved task sets</CardTitle>
        <CardDescription>
          Save the current tasks, busy events and settings, then reload them later. Saves stay in this browser. The test
          scenarios below mirror the solver tests.
        </CardDescription>
      </CardHeader>

      <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
        <div className="min-w-[200px] flex-1">
          <label className="label" htmlFor="save-name">
            Save current set as
          </label>
          <Input
            id="save-name"
            placeholder={`e.g. Exam week (${taskCount} tasks)`}
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={taskCount === 0}>
          <PlusIcon className="h-4 w-4" />
          Save
        </Button>
      </form>
      {message ? (
        <p className="mt-2 text-xs text-slate-600" role="status">
          {message}
        </p>
      ) : null}

      <div className="mt-3 max-h-80 overflow-y-auto pr-1">
        <p className="label">Your saves ({mine.length})</p>
        {mine.length === 0 ? (
          <p className="py-2 text-sm text-slate-500">Nothing saved yet.</p>
        ) : (
          <ul className="divide-y divide-line">{mine.map(renderRow)}</ul>
        )}
        <p className="label mt-3">Test scenarios ({builtin.length})</p>
        <ul className="divide-y divide-line">{builtin.map(renderRow)}</ul>
      </div>
    </Card>
  );
}
