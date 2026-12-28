"use client";

import { useMemo, type ReactNode } from "react";
import { useLocalePrefs } from "./PrefsProvider";
import { buildMonthGrid } from "@/lib/calendar";
import { entriesByDay, weekdayNames, type CalendarEntry, type CalendarSource } from "@/lib/calendar-page";

// The day flags use the visitor's effective time zone, which starts as the
// admin default so the first render matches SSR, then switches on mount (like
// AgendaList), so the tz-dependent bits are marked suppressHydrationWarning.
// `now` is passed in so the first render is pure. The calendar page's own
// month is components/calendar/MonthView.tsx (#839).

// Compact current-month grid for the home widget: day numbers with an accent dot
// on days that have events. Rendered inside a link to /calendar by CalendarWidget;
// `hint` is an optional right-aligned affordance in the header (e.g. "View calendar").
export function MiniMonth({
  entries,
  sources,
  now,
  hint,
}: {
  entries: CalendarEntry[];
  sources: CalendarSource[];
  now: number;
  hint?: ReactNode;
}) {
  const { timezone, weekStart } = useLocalePrefs();
  const grid = useMemo(() => buildMonthGrid(now, timezone, 0, weekStart), [now, timezone, weekStart]);
  // On each day it's on, so a week away marks all seven.
  const byDay = useMemo(() => {
    const cells = grid.weeks.flat();
    return entriesByDay(entries, sources, timezone, cells[0].iso, cells[cells.length - 1].iso, now);
  }, [entries, sources, timezone, grid, now]);

  return (
    <div className="flex flex-col gap-2">
      <div className="mb-1 flex items-center justify-between gap-4">
        <span
          className="text-sm font-semibold tracking-tight text-ink-80"
          suppressHydrationWarning
        >
          {grid.label}
        </span>
        {hint}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {weekdayNames(weekStart).map((d) => (
          <div
            key={d}
            className="text-center text-[0.65rem] font-medium tracking-wide text-ink-45 section-label"
          >
            {d[0]}
          </div>
        ))}
        {grid.weeks.flat().map((cell) => {
          const has = (byDay.get(cell.iso)?.length ?? 0) > 0;
          return (
            <div
              key={cell.iso}
              suppressHydrationWarning
              className="relative flex aspect-square max-h-14 w-full items-center justify-center"
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs ${
                  cell.isToday
                    ? "bg-[color:var(--accent-from)] font-semibold text-[color:var(--accent-fg)]"
                    : cell.inMonth
                      ? "text-ink-75"
                      : "text-ink-40"
                }`}
              >
                {cell.day}
              </span>
              {has && (
                <span
                  className="absolute bottom-0 h-1 w-1 rounded-full bg-[color:var(--accent-from)]"
                  aria-hidden
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
