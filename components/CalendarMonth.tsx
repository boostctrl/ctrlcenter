"use client";

import { useMemo } from "react";
import { useLocalePrefs } from "./PrefsProvider";
import { SiteLink } from "./SiteHref";
import { useRovingFocus } from "./useRovingFocus";
import { buildMonthGrid } from "@/lib/calendar";
import { SourceDot } from "./calendar/SourceDot";
import { dayHref, entriesByDay, formatDay, weekdayNames, type CalendarEntry, type CalendarSource } from "@/lib/calendar-page";

// The day flags use the visitor's effective time zone, which starts as the
// admin default so the first render matches SSR, then switches on mount (like
// AgendaList), so the tz-dependent bits are marked suppressHydrationWarning.
// `now` is passed in so the first render is pure. The calendar page's own
// month is components/calendar/MonthView.tsx (#839).

// As many as stand side by side under a day's number.
const DOTS = 4;

// Compact current-month grid for the home widget: day numbers with a dot for
// each source with something that day, in its colour, four at most (#1248),
// and under it which colour is which where there's more than one (#1476).
// Where the calendar page is theirs to open, each day opens on it, one Tab
// stop for them all, and the rest of the card opens the page.
export function MiniMonth({
  entries,
  sources,
  now,
  pageOpen = false,
  quiet = false,
}: {
  entries: CalendarEntry[];
  sources: CalendarSource[];
  now: number;
  pageOpen?: boolean;
  // Everything on it was read, so a month with nothing on says so.
  quiet?: boolean;
}) {
  const { timezone, weekStart } = useLocalePrefs();
  const rove = useRovingFocus<HTMLDivElement>({ grid: true, hint: "Arrow keys move between the days." });
  const grid = useMemo(() => buildMonthGrid(now, timezone, 0, weekStart), [now, timezone, weekStart]);
  // On each day it's on, so a week away marks all seven.
  const byDay = useMemo(() => {
    const cells = grid.weeks.flat();
    return entriesByDay(entries, sources, timezone, cells[0].iso, cells[cells.length - 1].iso, now);
  }, [entries, sources, timezone, grid, now]);

  const by = new Map(sources.map((s) => [s.id, s]));
  const marked = new Set([...byDay.values()].flat().map((e) => e.source));
  const key = sources.filter((s) => marked.has(s.id));

  return (
    <div className="flex flex-col gap-2">
      <p className="mb-1 text-sm font-semibold tracking-tight text-ink-80" suppressHydrationWarning>
        {pageOpen ? (
          // Over the whole card, its padding too, and under the days.
          <SiteLink
            href="/calendar"
            className="card-wash outline-none after:absolute after:inset-[calc(-1*var(--card-pad,1.5rem))] after:rounded-[var(--surface-radius)] after:transition-colors hover:after:bg-fg/[0.03] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-[color:var(--scene-from)]"
          >
            {grid.label}
          </SiteLink>
        ) : (
          grid.label
        )}
      </p>
      <div {...(pageOpen ? { role: "group", "aria-label": `Days of ${grid.label}`, ...rove.props } : {})} className="grid grid-cols-7 gap-1">
        {pageOpen && rove.hint}
        {weekdayNames(weekStart).map((d) => (
          <div
            key={d}
            aria-hidden
            className="text-center text-[0.65rem] font-medium tracking-wide text-ink-45 section-label"
          >
            {d[0]}
          </div>
        ))}
        {grid.weeks.flat().map((cell) => {
          const entries = byDay.get(cell.iso) ?? [];
          const on = [...new Set(entries.map((e) => e.source))].slice(0, DOTS);
          const count = entries.length === 0 ? "" : entries.length === 1 ? ", 1 event" : `, ${entries.length} events`;
          const box = "relative flex aspect-square max-h-14 w-full items-center justify-center";
          const inside = (
            <>
              <span aria-hidden={pageOpen || undefined}
                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs ${
                  cell.isToday
                    ? "bg-[color:var(--accent-from)] font-semibold text-[color:var(--accent-fg)] forced-color-adjust-none"
                    : cell.inMonth
                      ? "text-ink-75"
                      : "text-ink-40"
                }`}
              >
                {cell.day}
              </span>
              <span className="sr-only">
                {pageOpen && formatDay(cell.iso)}
                {count}
              </span>
              {on.length > 0 && (
                <span className="absolute bottom-0 flex gap-0.5" aria-hidden>
                  {on.map((id) => (
                    <SourceDot key={id} source={by.get(id)} className="h-1 w-1" />
                  ))}
                </span>
              )}
            </>
          );
          return pageOpen ? (
            <SiteLink
              key={cell.iso}
              href={dayHref(cell.iso)}
              // Forty-two pages it would read ahead of being asked for.
              prefetch={false}
              data-rove-item=""
              aria-current={cell.isToday ? "date" : undefined}
              suppressHydrationWarning
              className={`accent-focus rounded-lg outline-none hover:bg-fg/[0.06] ${box}`}
            >
              {inside}
            </SiteLink>
          ) : (
            <div key={cell.iso} suppressHydrationWarning className={box}>
              {inside}
            </div>
          );
        })}
      </div>
      {key.length > 1 && (
        <ul aria-label="Which color is which" className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-60" suppressHydrationWarning>
          {key.map((s) => (
            <li key={s.id} className="flex min-w-0 items-center gap-1.5">
              <SourceDot source={s} className="h-1.5 w-1.5" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{s.label}</span>
            </li>
          ))}
        </ul>
      )}
      {quiet && marked.size === 0 && (
        <p className="mt-1 text-xs text-ink-60" suppressHydrationWarning>
          Nothing on this month.
        </p>
      )}
    </div>
  );
}
