import { create } from "zustand";
import { plannerService } from "../api";
import { buildSolverRequest, validatePlannerInput } from "../lib/taskValidation";
import { SEED_MODE, SEED_WEEK_START, seedBusyEvents, seedTasks } from "../mocks/seed";
import type { PlanResult } from "../types/planner";
import type { SavedData, SavedSet } from "../types/saves";
import { builtinScenarios } from "../mocks/scenarios";
import { cloneData, loadUserSaves, newSaveId, persistUserSaves } from "../lib/savedSets";
import { DEFAULT_HIRE_RATES, MODE_BREAK_MINUTES, type BusyEvent, type Objective, type PlanningMode, type Task } from "../types/task";

export type SolveStatus = "idle" | "solving" | "error";

interface PlannerState {
  tasks: Task[];
  busyEvents: BusyEvent[];
  weekStart: string;
  mode: PlanningMode;
  mandatoryPriorityThreshold: number;
  /** Minutes between consecutive tasks. Presets set it; it can then be tuned freely. */
  breakMinutes: number;
  objective: Objective;
  costWeight: number | null;
  timeWeight: number | null;
  humanRate: number;
  botRate: number;
  /** Most hired humans / bots working at the same time; null = no limit. */
  maxHumans: number | null;
  maxBots: number | null;
  /** Nothing is scheduled before this moment (YYYY-MM-DDTHH:mm); null = plan the whole week. */
  planStart: string | null;
  serviceMode: "mock" | "backend";
  result: PlanResult | null;
  solveStatus: SolveStatus;
  error: string | null;

  /** User saves first, then the built-in test scenarios. */
  saves: SavedSet[];
  loadSeed: () => void;
  saveCurrent: (name: string, description?: string) => SavedSet | null;
  loadSave: (id: string) => boolean;
  /** Replaces a user save's contents with the current tasks and settings (name and id are kept). */
  overwriteSave: (id: string) => SavedSet | null;
  deleteSave: (id: string) => void;
  renameSave: (id: string, name: string) => void;
  addTask: (task: Task) => void;
  updateTask: (id: string, changes: Partial<Task>) => void;
  deleteTask: (id: string) => void;
  /** Removes every task (busy events and settings stay). */
  clearTasks: () => void;
  addBusyEvent: (event: BusyEvent) => void;
  removeBusyEvent: (id: string) => void;
  setWeekStart: (weekStart: string) => void;
  setMode: (mode: PlanningMode) => void;
  setBreakMinutes: (minutes: number) => void;
  setObjective: (objective: Objective) => void;
  setCostWeight: (weight: number | null) => void;
  setTimeWeight: (weight: number | null) => void;
  setHireRate: (worker: "human" | "bot", rate: number) => void;
  /** Most hired individuals of this kind working at once; null = no limit. */
  setMaxWorkers: (worker: "human" | "bot", limit: number | null) => void;
  setMandatoryPriorityThreshold: (threshold: number) => void;
  setPlanStart: (value: string | null) => void;
  /** Pins a scheduled task of yours to its current slot so a re-plan keeps it there. */
  lockTask: (id: string) => void;
  unlockTask: (id: string) => void;
  setTaskDone: (id: string, done: boolean) => void;
  clearResult: () => void;
  generateSchedule: () => Promise<void>;
}

export const usePlannerStore = create<PlannerState>((set, get) => ({
  tasks: seedTasks(),
  busyEvents: seedBusyEvents(),
  weekStart: SEED_WEEK_START,
  mode: SEED_MODE,
  mandatoryPriorityThreshold: 0,
  breakMinutes: MODE_BREAK_MINUTES[SEED_MODE],
  objective: "score",
  costWeight: null,
  timeWeight: null,
  humanRate: DEFAULT_HIRE_RATES.human,
  botRate: DEFAULT_HIRE_RATES.bot,
  maxHumans: null,
  maxBots: null,
  planStart: null,
  serviceMode: plannerService.mode,
  result: null,
  solveStatus: "idle",
  error: null,
  saves: [...loadUserSaves(), ...builtinScenarios()],

  saveCurrent: (name, description) => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const state = get();
    const data: SavedData = cloneData({
      tasks: state.tasks,
      busyEvents: state.busyEvents,
      weekStart: state.weekStart,
      mode: state.mode,
      breakMinutes: state.breakMinutes,
      mandatoryPriorityThreshold: state.mandatoryPriorityThreshold,
      objective: state.objective,
      costWeight: state.costWeight,
      timeWeight: state.timeWeight,
      humanRate: state.humanRate,
      botRate: state.botRate,
      maxHumans: state.maxHumans,
      maxBots: state.maxBots,
    });
    const save: SavedSet = {
      id: newSaveId(),
      name: trimmed.slice(0, 80),
      ...(description?.trim() ? { description: description.trim().slice(0, 200) } : {}),
      createdAt: new Date().toISOString(),
      data,
    };
    const user = [save, ...state.saves.filter((s) => !s.builtin)];
    persistUserSaves(user);
    set({ saves: [...user, ...state.saves.filter((s) => s.builtin)] });
    return save;
  },

  overwriteSave: (id) => {
    const state = get();
    const old = state.saves.find((s) => s.id === id);
    if (!old || old.builtin) return null;
    const data: SavedData = cloneData({
      tasks: state.tasks,
      busyEvents: state.busyEvents,
      weekStart: state.weekStart,
      mode: state.mode,
      breakMinutes: state.breakMinutes,
      mandatoryPriorityThreshold: state.mandatoryPriorityThreshold,
      objective: state.objective,
      costWeight: state.costWeight,
      timeWeight: state.timeWeight,
      humanRate: state.humanRate,
      botRate: state.botRate,
      maxHumans: state.maxHumans,
      maxBots: state.maxBots,
    });
    const updated: SavedSet = { ...old, data, createdAt: new Date().toISOString() };
    const saves = state.saves.map((s) => (s.id === id ? updated : s));
    persistUserSaves(saves);
    set({ saves });
    return updated;
  },

  loadSave: (id) => {
    const found = get().saves.find((s) => s.id === id);
    if (!found) return false;
    const data = cloneData(found.data);
    set({ ...data, maxHumans: data.maxHumans ?? null, maxBots: data.maxBots ?? null, result: null, solveStatus: "idle", error: null });
    return true;
  },

  deleteSave: (id) => {
    const state = get();
    if (state.saves.find((s) => s.id === id)?.builtin) return;
    const user = state.saves.filter((s) => !s.builtin && s.id !== id);
    persistUserSaves(user);
    set({ saves: [...user, ...state.saves.filter((s) => s.builtin)] });
  },

  renameSave: (id, name) => {
    const trimmed = name.trim();
    const state = get();
    if (!trimmed || state.saves.find((s) => s.id === id)?.builtin) return;
    const saves = state.saves.map((s) => (s.id === id ? { ...s, name: trimmed.slice(0, 80) } : s));
    persistUserSaves(saves);
    set({ saves });
  },

  loadSeed: () =>
    set({
      tasks: seedTasks(),
      busyEvents: seedBusyEvents(),
      weekStart: SEED_WEEK_START,
      mode: SEED_MODE,
      mandatoryPriorityThreshold: 0,
      breakMinutes: MODE_BREAK_MINUTES[SEED_MODE],
      objective: "score",
      costWeight: null,
      timeWeight: null,
      humanRate: DEFAULT_HIRE_RATES.human,
      botRate: DEFAULT_HIRE_RATES.bot,
      maxHumans: null,
      maxBots: null,
      result: null,
      solveStatus: "idle",
      error: null,
    }),

  addTask: (task) => set((state) => ({ tasks: [...state.tasks, task] })),

  updateTask: (id, changes) =>
    set((state) => ({
      tasks: state.tasks.map((task) => (task.id === id ? { ...task, ...changes } : task)),
    })),

  deleteTask: (id) =>
    set((state) => ({
      // Remove references so the remaining graph stays a valid DAG.
      tasks: state.tasks
        .filter((task) => task.id !== id)
        .map((task) =>
          task.dependencies.includes(id)
            ? { ...task, dependencies: task.dependencies.filter((dep) => dep !== id) }
            : task,
        ),
      result: null,
    })),

  clearTasks: () => set({ tasks: [], result: null, solveStatus: "idle", error: null }),

  setWeekStart: (weekStart) => set({ weekStart, result: null }),
  setMode: (mode) => set({ mode, breakMinutes: MODE_BREAK_MINUTES[mode], result: null }),
  setBreakMinutes: (minutes) => set({ breakMinutes: Math.max(0, Math.min(240, Math.round(minutes) || 0)), result: null }),
  setObjective: (objective) => set({ objective, costWeight: null, timeWeight: null, result: null }),
  setCostWeight: (weight) => set({ costWeight: weight, result: null }),
  setTimeWeight: (weight) => set({ timeWeight: weight, result: null }),
  setHireRate: (worker, rate) =>
    set(worker === "human" ? { humanRate: Math.max(0, rate), result: null } : { botRate: Math.max(0, rate), result: null }),
  setMaxWorkers: (worker, limit) => {
    const value = limit === null ? null : Math.max(0, Math.min(1000, Math.round(limit)));
    set(worker === "human" ? { maxHumans: value, result: null } : { maxBots: value, result: null });
  },
  setMandatoryPriorityThreshold: (threshold) =>
    set({ mandatoryPriorityThreshold: threshold, result: null }),
  setPlanStart: (value) => set({ planStart: value || null, result: null }),
  lockTask: (id) => {
    const placed = get().result?.scheduled_tasks.find((t) => t.id === id);
    if (!placed || (placed.worker && placed.worker !== "self")) return;
    set((state) => ({ tasks: state.tasks.map((t) => (t.id === id ? { ...t, fixed_start: placed.start } : t)) }));
  },
  unlockTask: (id) =>
    set((state) => ({ tasks: state.tasks.map((t) => (t.id === id ? { ...t, fixed_start: undefined } : t)) })),
  setTaskDone: (id, done) =>
    set((state) => ({ tasks: state.tasks.map((t) => (t.id === id ? { ...t, done, fixed_start: done ? undefined : t.fixed_start } : t)), result: null })),

  addBusyEvent: (event) =>
    set((state) => ({ busyEvents: [...state.busyEvents, event], result: null })),

  removeBusyEvent: (id) =>
    set((state) => ({ busyEvents: state.busyEvents.filter((b) => b.id !== id), result: null })),
  clearResult: () => set({ result: null, error: null, solveStatus: "idle" }),

  generateSchedule: async () => {
    const { tasks, busyEvents, weekStart, mode, mandatoryPriorityThreshold } = get();
    const { breakMinutes, objective, costWeight, timeWeight, humanRate, botRate, maxHumans, maxBots, planStart } = get();

    const issues = validatePlannerInput(tasks, busyEvents, weekStart, mode);
    if (issues.length > 0) {
      set({ solveStatus: "error", error: issues.map((issue) => issue.message).join(" ") });
      return;
    }

    set({ solveStatus: "solving", error: null });

    try {
      const request = buildSolverRequest(tasks, busyEvents, weekStart, {
        mode,
        breakMinutes,
        threshold: mandatoryPriorityThreshold,
        objective,
        costWeight,
        timeWeight,
        humanRate,
        botRate,
        maxHumans,
        maxBots,
        planStart,
      });
      const result = await plannerService.solve(request);
      set({ result, solveStatus: "idle" });
    } catch (caught) {
      const message =
        typeof caught === "object" && caught !== null && "message" in caught && typeof caught.message === "string"
          ? caught.message
          : "The planner failed with an unknown error.";
      // Keep tasks and config intact so the user can fix and retry.
      set({ solveStatus: "error", error: message, result: null });
    }
  },
}));
