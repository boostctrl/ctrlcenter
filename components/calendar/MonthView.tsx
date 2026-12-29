"use client";

import { useRef, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { canPage, entryTimeOn, formatDay, monthKeyDay, monthWeeks, weekKeyDay, weekdayNames, type CalendarEntry } from "@/lib/calendar-page";
import { footPadding } from "@/components/inSight";
import { useLocalePrefs } from "@/components/PrefsProvider";
import { useRovingFocus } from "@/components/useRovingFocus";
import DayPanel from "./DayPanel";
import { DayForecast, MoonMark, SourceDot, useCalendar } from "./parts";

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
  panel.style.scrollMarginBottom = `${Math.max(0, bar + 12 - footPadding())}px`;
  panel.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
}
// How many entries a day's cell names before it counts the rest.
const CELL_LISTED = 3;

// The month (#839): a grid of its days, each with what's on it, the
// forecast where it reaches and the moon at its quarters, and one day in
// full beside it. The grid is one Tab stop: the arrow keys move between its
// days, on into the months either side, Page Up and Page Down go a month at a
// time, and Enter picks a day, whose entries are then the buttons that follow.
// On a phone a cell is the day and a dot for each of its first few entries,
// and the day picked is listed under the grid.
export default function MonthView({
  month,
  picked,
  onPick,
  onTurn,
}: {
  month: string;
  picked: string | null;
  onPick: (day: string) => void;
  // Turn the page to another month's day, and put the focus on it; or pick
  // it there, with the focus on its list.
  onTurn: (day: string, pick?: boolean) => void;
}) {
  const { data, byDay, today, sources, open, timezone, timeFormat } = useCalendar();
  const rove = useRovingFocus<HTMLDivElement>({ grid: true, hint: "Arrow keys move between the days, Home and End to the week's ends, Page Up and Page Down between months." });
  const { weekStart } = useLocalePrefs();
  const weeks = monthWeeks(month, weekStart);
  const inMonth = (day: string) => day.slice(0, 7) === month.slice(0, 7);
  // The day in full: the one picked, else today when it's in this month,
  // else the month's first.
  const selected = picked && inMonth(picked) ? picked : inMonth(today) ? today : month;
  const panel = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);

  // A key that leaves the month turns the page; within it, the arrows are the
  // roving focus's. At the calendar's ends it stays, and the page doesn't
  // scroll instead.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = (e.target as HTMLElement).dataset.calendarDay;
    const plain = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
    const end = from && plain ? weekKeyDay(e.key, from, weekStart) : null;
    if (end) {
      e.preventDefault();
      grid.current?.querySelector<HTMLElement>(`[data-calendar-day="${end}"]`)?.focus();
      return;
    }
    const to = from && plain ? monthKeyDay(e.key, from) : null;
    if (!to || inMonth(to)) return rove.props.onKeyDown(e);
    e.preventDefault();
    if (canTurn(to)) onTurn(to);
  };

  const canTurn = (to: string) => canPage("month", month, to < month ? -1 : 1, data.from, data.to);
  const count = (n: number) => (n === 0 ? "" : n === 1 ? ", 1 event" : `, ${n} events`);
  // Two of the same name on a day are told apart by their times (#1244).
  const chip = (e: CalendarEntry, day: string, twice: boolean) => (
    <li key={e.id} className="min-w-0">
      {/* Reached from the day's own list by the keyboard, so a month isn't
          a hundred Tab stops. */}
      <button
        type="button"
        tabIndex={-1}
        onClick={() => open(e)}
        title={[e.title, e.detail].filter(Boolean).join(", ")}
        className="flex w-full min-w-0 items-start gap-1.5 rounded px-1.5 py-0.5 text-left text-xs leading-tight text-ink-80 transition-colors hover:bg-fg/10 @max-[5.5rem]:gap-1 @max-[5.5rem]:px-0"
      >
        {/* Two lines before a title is cut: a tablet's cells are a few
            words wide (#1150). A word is broken only when it can't fit a
            line of its own, and the day's panel goes beside the month
            only where its cells stay wide enough for that to be rare. */}
        <SourceDot source={sources.get(e.source)} className="mt-[0.3em] h-1.5 w-1.5" />
        <span className="line-clamp-2 min-w-0 hyphens-auto break-words" suppressHydrationWarning>
          {twice && !e.allDay && <span className="text-ink-60">{entryTimeOn(e, day, timezone, timeFormat)} </span>}
          {e.title}
        </span>
      </button>
    </li>
  );

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div ref={grid} className="glass-card p-2 sm:p-4 xl:self-start">
        <div role="group" aria-label={formatDay(month, { month: "long", year: "numeric" })} {...rove.props} onKeyDown={onKeyDown} className="grid grid-cols-7 sm:gap-1">
          {rove.hint}
          {weekdayNames(weekStart).map((d) => (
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
                className={`relative flex min-w-0 flex-col gap-1 rounded-lg max-sm:aspect-square sm:@container sm:min-h-[6.5rem] sm:border sm:p-1.5 ${
                  within ? "sm:border-fg/5 sm:bg-fg/[0.03]" : "sm:border-transparent"
                } ${isSelected ? "sm:border-fg/30 sm:bg-fg/[0.07]" : ""}`}
              >
                <div className="flex items-center justify-between gap-1 max-sm:h-full type-cell">
                  <button
                    type="button"
                    {...(within ? { "data-rove-item": "" } : { tabIndex: -1 })}
                    data-calendar-day={day}
                    disabled={!within && !canTurn(day)}
                    aria-pressed={isSelected}
                    aria-current={isToday ? "date" : undefined}
                    aria-label={`${formatDay(day)}${count(entries.length)}`}
                    onClick={() => {
                      // A day of the month before or after turns to it.
                      if (!within) return onTurn(day, true);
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
                    <span className={`flex h-1.5 items-center gap-0.5 sm:hidden ${within ? "" : "opacity-50"}`} aria-hidden>
                      {entries.slice(0, CELL_LISTED).map((e) => <SourceDot key={e.id} source={sources.get(e.source)} className="h-1.5 w-1.5" />)}
                    </span>
                  </button>
                  {/* A small tablet's cell has no room for both: the forecast
                      stays, and the moon's phase is in the day in full. The
                      smallest, a phone's on its side, keep its degrees. */}
                  {within && (
                    <span className="hidden items-center gap-1.5 text-[0.7rem] sm:flex @max-[5.5rem]:[&>:not(:last-child)]:hidden @max-[4rem]:[&_.wx-icon]:hidden">
                      <MoonMark day={day} size={13} />
                      <DayForecast day={day} />
                    </span>
                  )}
                </div>
                {/* The days either side of the month have theirs too: New
                    Year's Day isn't blank at December's end (#1150). */}
                {entries.length > 0 && (
                  <ul className="hidden min-w-0 flex-col gap-0.5 sm:flex type-cell" suppressHydrationWarning>
                    {entries.slice(0, CELL_LISTED).map((e) => chip(e, day, entries.some((o) => o !== e && o.title === e.title)))}
                    {/* Past the last month there is, a day can't be opened. */}
                    {entries.length > CELL_LISTED && !within && !canTurn(day) && (
                      <li className="px-1.5 py-0.5 text-xs text-ink-60 @max-[5.5rem]:px-0">+{entries.length - CELL_LISTED} more</li>
                    )}
                    {entries.length > CELL_LISTED && (within || canTurn(day)) && (
                      <li>
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            if (!within) return onTurn(day, true);
                            // To the day in full, where the rest are.
                            flushSync(() => onPick(day));
                            panel.current?.querySelector<HTMLElement>("[data-day-heading]")?.focus();
                          }}
                          className="rounded px-1.5 py-0.5 text-xs text-ink-60 hover:bg-fg/10 hover:text-ink-90 @max-[5.5rem]:px-0"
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

      <div ref={panel} className="glass-card p-5 xl:self-start">
        <DayPanel day={selected} brief={picked === null} />
      </div>
    </div>
  );
}
