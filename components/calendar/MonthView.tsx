"use client";

import { useRef } from "react";
import { flushSync } from "react-dom";
import { formatDay, monthWeeks, type CalendarEntry } from "@/lib/calendar-page";
import { useRovingFocus } from "@/components/useRovingFocus";
import DayPanel from "./DayPanel";
import { DayForecast, MoonMark, SourceDot, useCalendar } from "./parts";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// Under the grid (a phone's, a narrow window's), the day picked can be out
// of sight, or under a phone's bottom bar: it's brought into view, smoothly
// unless motion is off, on the device or in the site's look. Beside the
// grid it's in view already.
function bringIntoView(panel: HTMLElement | null, grid: HTMLElement | null) {
  if (!panel || !grid) return;
  const box = panel.getBoundingClientRect();
  if (box.top < grid.getBoundingClientRect().bottom - 1) return;
  const bar = document.querySelector("[data-bottom-bar]")?.getBoundingClientRect().height ?? 0;
  if (box.top >= 0 && box.bottom <= window.innerHeight - bar) return;
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off";
  panel.style.scrollMarginBottom = `${bar + 12}px`;
  panel.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
}
// How many entries a day's cell names before it counts the rest.
const CELL_LISTED = 3;

// The month (#839): a grid of its days, each with what's on it, the
// forecast where it reaches and the moon at its quarters, and one day in
// full beside it. The grid is one Tab stop: the arrow keys move between its
// days and Enter picks one, whose entries are then the buttons that follow.
// On a phone a cell is the day and a dot for each of its first few entries,
// and the day picked is listed under the grid.
export default function MonthView({ month, picked, onPick }: { month: string; picked: string | null; onPick: (day: string) => void }) {
  const { byDay, today, sources, open } = useCalendar();
  const rove = useRovingFocus<HTMLDivElement>({ grid: true, hint: "Arrow keys move between the days." });
  const weeks = monthWeeks(month);
  const inMonth = (day: string) => day.slice(0, 7) === month.slice(0, 7);
  // The day in full: the one picked, else today when it's in this month,
  // else the month's first.
  const selected = picked && inMonth(picked) ? picked : inMonth(today) ? today : month;
  const panel = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);

  const count = (n: number) => (n === 0 ? "" : n === 1 ? ", 1 event" : `, ${n} events`);
  const chip = (e: CalendarEntry) => (
    <li key={e.id} className="min-w-0">
      {/* Reached from the day's own list by the keyboard, so a month isn't
          a hundred Tab stops. */}
      <button
        type="button"
        tabIndex={-1}
        onClick={() => open(e)}
        title={e.title}
        className="flex w-full min-w-0 items-start gap-1.5 rounded px-1.5 py-0.5 text-left text-xs leading-tight text-ink-80 transition-colors hover:bg-fg/10"
      >
        {/* Two lines before a title is cut: a tablet's cells are a few
            words wide (#1150). */}
        <SourceDot source={sources.get(e.source)} className="mt-[0.3em] h-1.5 w-1.5" />
        <span className="line-clamp-2 min-w-0 hyphens-auto [overflow-wrap:anywhere]">{e.title}</span>
      </button>
    </li>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div ref={grid} className="glass-card p-2 sm:p-4">
        <div role="group" aria-label={formatDay(month, { month: "long", year: "numeric" })} {...rove.props} className="grid grid-cols-7 sm:gap-1">
          {rove.hint}
          {WEEKDAYS.map((d) => (
            <div key={d} className="pb-1 text-center text-xs font-medium text-ink-55" aria-hidden>
              <span className="hidden sm:inline">{d.slice(0, 3)}</span>
              <span className="sm:hidden">{d[0]}</span>
            </div>
          ))}
          {weeks.flat().map((day) => {
            const entries = byDay.get(day) ?? [];
            const isToday = day === today;
            const isSelected = day === selected;
            const within = inMonth(day);
            return (
              <div
                key={day}
                className={`relative flex min-w-0 flex-col gap-1 rounded-lg max-sm:aspect-square sm:min-h-[6.5rem] sm:border sm:p-1.5 ${
                  within ? "sm:border-fg/5 sm:bg-fg/[0.03]" : "sm:border-transparent"
                } ${isSelected ? "sm:border-fg/30 sm:bg-fg/[0.07]" : ""}`}
              >
                <div className="flex items-center justify-between gap-1 max-sm:h-full">
                  <button
                    type="button"
                    data-rove-item
                    data-calendar-day={day}
                    disabled={!within}
                    aria-pressed={isSelected}
                    aria-current={isToday ? "date" : undefined}
                    aria-label={`${formatDay(day)}${count(entries.length)}`}
                    onClick={() => {
                      flushSync(() => onPick(day));
                      bringIntoView(panel.current, grid.current);
                    }}
                    suppressHydrationWarning
                    className="flex flex-col items-center justify-center gap-1 rounded-lg -outline-offset-2 disabled:cursor-default max-sm:h-full max-sm:w-full sm:h-7 sm:w-7 sm:rounded-full"
                  >
                    <span
                      suppressHydrationWarning
                      className={`flex h-7 w-7 items-center justify-center rounded-full text-xs tabular-nums ${
                        isToday
                          ? "bg-[color:var(--accent-from)] font-semibold text-[color:var(--accent-fg)]"
                          : isSelected
                            ? "bg-fg/15 font-semibold text-fg sm:bg-transparent"
                            : within
                              ? "text-ink-80"
                              : "text-ink-40"
                      } ${isSelected && isToday ? "max-sm:ring-2 max-sm:ring-[color:var(--scene-from)] max-sm:ring-offset-2 max-sm:ring-offset-[var(--background)]" : ""}`}
                    >
                      {Number(day.slice(8))}
                    </span>
                    {/* A phone's cell: a dot an entry, in its source's colour. */}
                    <span className="flex h-1.5 items-center gap-0.5 sm:hidden" aria-hidden>
                      {within && entries.slice(0, CELL_LISTED).map((e) => <SourceDot key={e.id} source={sources.get(e.source)} className="h-1.5 w-1.5" />)}
                    </span>
                  </button>
                  {within && (
                    <span className="hidden items-center gap-1.5 text-[0.7rem] sm:flex">
                      <MoonMark day={day} size={13} />
                      <DayForecast day={day} />
                    </span>
                  )}
                </div>
                {within && entries.length > 0 && (
                  <ul className="hidden min-w-0 flex-col gap-0.5 sm:flex" suppressHydrationWarning>
                    {entries.slice(0, CELL_LISTED).map(chip)}
                    {entries.length > CELL_LISTED && (
                      <li>
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            // To the day in full, where the rest are.
                            flushSync(() => onPick(day));
                            panel.current?.querySelector<HTMLElement>("[data-day-heading]")?.focus();
                          }}
                          className="rounded px-1.5 py-0.5 text-xs text-ink-60 hover:bg-fg/10 hover:text-ink-90"
                        >
                          +{entries.length - CELL_LISTED} more
                        </button>
                      </li>
                    )}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div ref={panel} className="glass-card p-5 lg:self-start">
        <DayPanel day={selected} />
      </div>
    </div>
  );
}
