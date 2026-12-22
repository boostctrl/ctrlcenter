"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { formatDay, relativeDay } from "@/lib/calendar-page";
import { buttonClasses } from "@/lib/buttons";
import { DayForecast, EntryRow, MoonMark, shownOnly, useCalendar } from "./parts";
import { TODAY_LISTED } from "./TodayHeader";

// How many days with something on the agenda lists, and how many more each
// press of Show more adds.
const AGENDA_DAYS = 14;

// The agenda (#839): what's on from a day onward, day by day. The days the
// forecast reaches are listed with their weather whether or not anything is
// on, so with no events at all it's still the week ahead; today is always
// listed, so the list starts from where the reader is.
export default function AgendaView({ from }: { from: string }) {
  const { data, byDay, today, hiding } = useCalendar();
  const [extra, setExtra] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  const listed = new Set([...byDay.keys(), ...Object.keys(data.weather?.days ?? {}), today]);
  const all = [...listed].filter((d) => d >= from && d <= data.to).sort();
  const days = all.slice(0, AGENDA_DAYS + extra);
  const left = all.length - days.length;

  if (all.length === 0) {
    return (
      <div className="glass-card p-6">
        <p className="text-sm text-ink-60" suppressHydrationWarning>
          Nothing on from {formatDay(from)} to {formatDay(data.to, { month: "long", day: "numeric" })}
          {shownOnly(hiding)}.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Two days across a wide screen, read row by row, so the agenda
          doesn't leave half the page empty (#1150). */}
      <ol ref={list} className="grid gap-3 lg:grid-cols-2">
        {days.map((d) => {
          const entries = byDay.get(d) ?? [];
          const beside = relativeDay(d, today);
          const near = beside === "Today" || beside === "Tomorrow";
          // Today's header at the top of the page lists today in full when
          // it's short: the agenda says so rather than listing it again,
          // which on a phone was today twice before anything else (#1150).
          const above = d === today && entries.length > 0 && entries.length <= TODAY_LISTED;
          return (
            <li key={d} className="glass-card p-4" suppressHydrationWarning>
              <div className="flex items-baseline justify-between gap-3 px-2 pb-1">
                <h3 data-day-heading={d} tabIndex={-1} className="text-sm font-semibold" suppressHydrationWarning>
                  {near ? (
                    <>
                      {beside}
                      <span className="sr-only">,</span> <span className="font-normal text-ink-60">{formatDay(d)}</span>
                    </>
                  ) : (
                    formatDay(d)
                  )}
                </h3>
                <span className="flex items-center gap-2 text-xs">
                  <MoonMark day={d} />
                  <DayForecast day={d} low />
                </span>
              </div>
              {above ? (
                <p className="px-2 pt-1 text-sm text-ink-60">
                  {entries.length === 1 ? "One thing on today, at the top of the page." : `${entries.length} things on today, at the top of the page.`}
                </p>
              ) : entries.length > 0 ? (
                <ul className="flex flex-col">
                  {entries.map((e) => (
                    <li key={e.id}>
                      <EntryRow entry={e} day={d} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-2 pt-1 text-sm text-ink-60">{d === today ? "Nothing on today" : "Nothing on"}
                  {shownOnly(hiding)}.</p>
              )}
            </li>
          );
        })}
      </ol>
      {left > 0 && (
        <button
          type="button"
          onClick={() => {
            // The focus goes to the first day it adds: the button may go.
            const first = days.length;
            flushSync(() => setExtra((n) => n + AGENDA_DAYS));
            list.current?.querySelectorAll<HTMLElement>("[data-day-heading]")[first]?.focus();
          }}
          className={`${buttonClasses("ghost", "md", { tall: true })} self-start`}
        >
          Show more
        </button>
      )}
    </div>
  );
}
