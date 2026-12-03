"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useLocalePrefs } from "./PrefsProvider";
import { buildMonthGrid, bucketByDay, eventWhen, type CalendarEvent } from "@/lib/calendar";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MAX_CHIPS = 3;

// Day buckets and the today flag use the visitor's effective time zone — it
// starts as the admin default so the first render matches SSR, then switches on
// mount (like AgendaList), so the tz-dependent bits are marked
// suppressHydrationWarning. `now` is passed in so the first render is pure.

// Interactive month grid for the /calendar page. Navigation is clamped to
// [minOffset, maxOffset] — the span of months the server pre-fetched events for.
export default function CalendarMonth({
  events,
  now,
  minOffset = -1,
  maxOffset = 3,
}: {
  events: CalendarEvent[];
  now: number;
  minOffset?: number;
  maxOffset?: number;
}) {
  const { timezone } = useLocalePrefs();
  const [offset, setOffset] = useState(0);
  const grid = useMemo(
    () => buildMonthGrid(now, timezone, offset),
    [now, timezone, offset]
  );
  const byDay = useMemo(() => bucketByDay(events, timezone), [events, timezone]);
  // On a phone the cells are too narrow for names (#645): each shows dots,
  // and the day pressed lists its events under the grid. Today's, to start,
  // or a month's first day once another month is shown.
  const [picked, setPicked] = useState<string | null>(null);
  const cells = grid.weeks.flat();
  const selected =
    picked && cells.some((c) => c.iso === picked && c.inMonth)
      ? picked
      : (cells.find((c) => c.isToday && c.inMonth) ?? cells.find((c) => c.inMonth))!.iso;
  const selectedEvents = byDay.get(selected) ?? [];

  const navBtn =
    "flex h-8 w-8 items-center justify-center rounded-lg border border-fg/10 bg-fg/[0.04] text-lg text-ink-70 transition-colors hover:bg-fg/10 disabled:cursor-not-allowed disabled:opacity-30";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h2
          className="text-lg font-semibold tracking-tight"
          suppressHydrationWarning
        >
          {grid.label}
        </h2>
        <div className="flex items-center gap-1.5">
          {offset !== 0 && (
            <button
              type="button"
              onClick={() => setOffset(0)}
              className="rounded-lg border border-fg/10 bg-fg/[0.04] px-3 py-1.5 text-xs text-ink-70 transition-colors hover:bg-fg/10"
            >
              Today
            </button>
          )}
          <button
            type="button"
            aria-label="Previous month"
            disabled={offset <= minOffset}
            onClick={() => setOffset((o) => Math.max(minOffset, o - 1))}
            className={navBtn}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Next month"
            disabled={offset >= maxOffset}
            onClick={() => setOffset((o) => Math.min(maxOffset, o + 1))}
            className={navBtn}
          >
            ›
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1">
        {WEEKDAYS.map((d) => (
          <div
            key={d}
            className="pb-1 text-center text-xs font-medium tracking-wide text-ink-40 uppercase"
          >
            <span className="hidden sm:inline">{d}</span>
            <span className="sm:hidden">{d[0]}</span>
          </div>
        ))}
        {cells.map((cell) => {
          const dayEvents = byDay.get(cell.iso) ?? [];
          const isSelected = cell.iso === selected;
          return (
            <div
              key={cell.iso}
              suppressHydrationWarning
              className={`flex flex-col gap-1 rounded-lg border border-fg/5 max-sm:aspect-square max-sm:border-0 sm:min-h-[6rem] sm:p-1.5 ${
                cell.inMonth ? "bg-fg/[0.03]" : "bg-transparent"
              }`}
            >
              {/* A phone's cell: the day and a dot an event, up to three,
                  pressed to list them below. */}
              <button
                type="button"
                disabled={!cell.inMonth}
                aria-pressed={isSelected}
                aria-label={`${dayLabel(cell.iso)}${dayEvents.length ? `, ${dayEvents.length === 1 ? "1 event" : `${dayEvents.length} events`}` : ""}`}
                onClick={() => setPicked(cell.iso)}
                className="accent-focus flex h-full w-full flex-col items-center justify-center gap-1 rounded-lg outline-none disabled:cursor-default sm:hidden"
                suppressHydrationWarning
              >
                <span
                  suppressHydrationWarning
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-xs ${
                    cell.isToday
                      ? "bg-[color:var(--accent-from)] font-semibold text-[color:var(--accent-fg)]"
                      : isSelected
                        ? "bg-fg/15 font-semibold text-fg"
                        : cell.inMonth
                          ? "text-ink-75"
                          : "text-ink-40"
                  } ${isSelected && cell.isToday ? "ring-2 ring-[color:var(--accent-from)] ring-offset-2 ring-offset-[var(--background)]" : ""}`}
                >
                  {cell.day}
                </span>
                <span className="flex h-1 gap-0.5" aria-hidden>
                  {dayEvents.slice(0, MAX_CHIPS).map((_, i) => (
                    <span key={i} className="h-1 w-1 rounded-full bg-[color:var(--accent-from)]" />
                  ))}
                </span>
              </button>
              <span
                suppressHydrationWarning
                className={`hidden h-6 w-6 items-center justify-center self-start rounded-full text-xs sm:flex ${
                  cell.isToday
                    ? "bg-[color:var(--accent-from)] font-semibold text-[color:var(--accent-fg)]"
                    : cell.inMonth
                      ? "text-ink-70"
                      : "text-ink-40"
                }`}
              >
                {cell.day}
              </span>
              <ul className="hidden min-w-0 flex-col gap-0.5 sm:flex" suppressHydrationWarning>
                {dayEvents.slice(0, MAX_CHIPS).map((e, i) => (
                  <li
                    key={i}
                    title={e.summary}
                    className="flex items-center gap-1 rounded bg-fg/[0.06] px-1.5 py-0.5 text-[0.7rem] leading-tight text-ink-80"
                  >
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--accent-from)]"
                      aria-hidden
                    />
                    <span className="truncate">{e.summary}</span>
                  </li>
                ))}
                {dayEvents.length > MAX_CHIPS && (
                  <li className="px-1 text-[0.7rem] text-ink-45">
                    +{dayEvents.length - MAX_CHIPS} more
                  </li>
                )}
              </ul>
            </div>
          );
        })}
      </div>

      {/* The pressed day's events, on a phone. */}
      <section aria-live="polite" className="border-t border-fg/10 pt-4 sm:hidden" suppressHydrationWarning>
        <h3 className="mb-3 text-sm font-semibold text-ink-90" suppressHydrationWarning>
          {dayLabel(selected)}
        </h3>
        {selectedEvents.length === 0 ? (
          <p className="text-sm text-ink-55">Nothing on this day.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {selectedEvents.map((e, i) => (
              <li key={i} className="flex items-baseline gap-3">
                <span className="w-20 shrink-0 text-xs text-ink-55 tabular-nums" suppressHydrationWarning>
                  {eventWhen(e, timezone, now).time}
                </span>
                <span className="min-w-0">
                  <span className="block break-words text-sm text-ink-90">{e.summary}</span>
                  {e.location && <span className="block truncate text-xs text-ink-45">{e.location}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// A day by its ISO date, written out: "Thursday, December 3". The date is
// the calendar's own, so it's formatted as UTC, never shifted by a zone.
function dayLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });
}

// Compact current-month grid for the home widget: day numbers with an accent dot
// on days that have events. Rendered inside a link to /calendar by CalendarWidget;
// `hint` is an optional right-aligned affordance in the header (e.g. "View calendar").
export function MiniMonth({
  events,
  now,
  hint,
}: {
  events: CalendarEvent[];
  now: number;
  hint?: ReactNode;
}) {
  const { timezone } = useLocalePrefs();
  const grid = useMemo(() => buildMonthGrid(now, timezone, 0), [now, timezone]);
  const byDay = useMemo(() => bucketByDay(events, timezone), [events, timezone]);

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
        {WEEKDAYS.map((d) => (
          <div
            key={d}
            className="text-center text-[0.65rem] font-medium tracking-wide text-ink-45 uppercase"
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
              className="relative flex aspect-square items-center justify-center"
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
              {has && !cell.isToday && (
                <span
                  className="absolute bottom-0.5 h-1 w-1 rounded-full bg-[color:var(--accent-from)]"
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
