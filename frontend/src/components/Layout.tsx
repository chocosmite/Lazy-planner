import { Suspense } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { CalendarIcon, GridIcon, ListIcon, SparkIcon } from "./icons";
import { cn } from "../lib/utils";
import { addDays, formatShort } from "../lib/dates";
import { usePlannerStore } from "../store/plannerStore";
import { MODE_LABELS } from "../types/task";

const navItems = [
  { to: "/", label: "Overview", icon: GridIcon },
  { to: "/tasks", label: "Tasks", icon: ListIcon },
  { to: "/plan", label: "Planning", icon: CalendarIcon },
  { to: "/analytics", label: "Analytics", icon: SparkIcon },
];

export function Layout() {
  const weekStart = usePlannerStore((state) => state.weekStart);
  const mode = usePlannerStore((state) => state.mode);
  const serviceMode = usePlannerStore((state) => state.serviceMode);

  return (
    <div className="flex min-h-full">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-line bg-surface p-4 md:flex">
        <div className="mb-6 flex items-center gap-2 px-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white">
            <SparkIcon className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-semibold text-slate-900">Lazy Planner</p>
            <p className="text-[11px] text-slate-500">Weekly planner</p>
          </div>
        </div>

        <nav aria-label="Sidebar" className="flex-1 space-y-1">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                  isActive ? "bg-brand-50 font-medium text-brand-700" : "text-slate-600 hover:bg-mist",
                )
              }
            >
              <Icon className="h-4 w-4" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-4 rounded-lg border border-line bg-mist p-3 text-xs text-slate-500">
          <p className="font-medium text-slate-700">Planning week</p>
          <p className="mt-1">{formatShort(weekStart)} → {formatShort(addDays(weekStart, 6))}</p>
          <p className="mt-1">Mode: {MODE_LABELS[mode]}</p>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-line bg-surface/90 px-6 py-3 backdrop-blur">
          <div className="flex items-center gap-2 md:hidden">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-600 text-white">
              <SparkIcon className="h-3.5 w-3.5" />
            </span>
            <span className="text-sm font-semibold text-slate-900">Lazy Planner</span>
          </div>

          <div className="hidden text-sm text-slate-500 md:block">
            {formatShort(weekStart)} — {formatShort(addDays(weekStart, 6))}
          </div>

          <div className="flex items-center gap-2">
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-xs font-medium",
                serviceMode === "mock"
                  ? "bg-amber-50 text-amber-800"
                  : "bg-emerald-50 text-emerald-700",
              )}
            >
              {serviceMode === "mock" ? "MOCK planner" : "C++ solver"}
            </span>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:px-6 md:pb-6">
          <Suspense fallback={<p className="py-10 text-center text-sm text-slate-400">Loading…</p>}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-line bg-surface md:hidden"
      >
        {navItems.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            className={({ isActive }) =>
              cn(
                "flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs",
                isActive ? "font-semibold text-brand-700" : "text-slate-600",
              )
            }
          >
            <Icon className="h-5 w-5" />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
