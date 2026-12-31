"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { formatDay, relativeDay } from "@/lib/calendar-page";
import { buttonClasses } from "@/lib/buttons";
import { DayForecast, EntryRow, LeftOut, MoonMark, TodayAbove, shownOnly, useCalendar, useHeaderEntries } from "./parts";

// How many days with something on the agenda lists, and how many more each
// press of Show more adds.
const AGENDA_DAYS = 14;

// "Friday, January 1", its month and number kept together: a phone's line broke
// between them.
function DayLine({ day }: { day: string }) {
  const [weekday, date] = formatDay(day).split(", ");
  return (
    <>
      {weekday}, <span className="whitespace-nowrap">{date}</span>
    </>
  );
}

// The agenda (#839): what's on from a day onward, day by day. The days the
// forecast reaches are listed with their weather whether or not anything is
// on, so with no events at all it's still the week ahead; today is always
// listed, so the list starts from where the reader is, and so is a day it was
// opened on (`picked`), which can have nothing on it.
export default function AgendaView({ from, picked }: { from: string; picked: string | null }) {
  const { data, byDay, today, hiding } = useCalendar();
  const [extra, setExtra] = useState(0);
  const header = useHeaderEntries();
  const list = useRef<HTMLOListElement>(null);
  const listed = new Set([...byDay.keys(), ...Object.keys(data.weather?.days ?? {}), today, ...(picked ? [picked] : [])]);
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
      {/* One day under another. From a tablet up, a day's date is beside
          what's on it, which runs two across a wide screen, so neither the
          page nor a card is left half empty (#1150). */}
      <ol ref={list} className="flex flex-col gap-3">
        {days.map((d) => {
          const entries = byDay.get(d) ?? [];
          const beside = relativeDay(d, today);
          const near = beside === "Today" || beside === "Tomorrow";
          // Today's header at the top of the page lists today in full when
          // it's short: the agenda says so rather than listing it again,
          // which on a phone was today twice before anything else (#1150).
          // A longer day lists here only what the header doesn't.
          const above = d === today ? header.length : 0;
          const rest = above ? entries.filter((e) => !header.includes(e)) : entries;
          return (
            <li key={d} data-day-card={d} className="glass-card p-4 md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:gap-x-6 lg:grid-cols-[17rem_minmax(0,1fr)]" suppressHydrationWarning>
              {/* The day's name gives way first, down to a word a line.
                  Past that the moon and the forecast go under it, rather
                  than push the page sideways (320px, large text in a wide
                  font: #824): the name counts for its narrowest when the
                  row decides, and takes what's left beside them. */}
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5 px-2 pb-1 md:flex-col md:flex-nowrap md:justify-start md:pt-2">
                <h3 data-day-heading={d} tabIndex={-1} className="text-sm font-semibold max-md:min-w-min max-md:flex-1" suppressHydrationWarning>
                  {near ? (
                    <>
                      {beside}
                      <span className="sr-only">,</span> <span className="font-normal text-ink-60 md:block"><DayLine day={d} /></span>
                    </>
                  ) : (
                    <DayLine day={d} />
                  )}
                </h3>
                <span className="flex max-w-full shrink-0 flex-wrap items-center gap-x-2 text-xs empty:hidden">
                  <MoonMark day={d} named />
                  <DayForecast day={d} low rain />
                </span>
              </div>
              <div className="min-w-0">
                {above > 0 && <TodayAbove rest={rest.length} className="px-2 pt-1 md:pt-2" />}
                {rest.length > 0 ? (
                  <ul className="flex flex-col lg:grid lg:grid-cols-2 lg:gap-x-6">
                    {rest.map((e) => (
                      <li key={e.id}>
                        <EntryRow entry={e} day={d} />
                      </li>
                    ))}
                  </ul>
                ) : above > 0 ? null : (
                  <p className="px-2 pt-1 text-sm text-ink-60 md:pt-2">{d === today ? "Nothing on today" : "Nothing on"}
                    {shownOnly(hiding)}.</p>
                )}
                <LeftOut day={d} listed={entries.length > 0} className="px-2 pt-1" />
              </div>
            </li>
          );
        })}
      </ol>
      {left === 0 && (
        <p className="on-page text-sm text-ink-60">Nothing more to {formatDay(data.to, { month: "long", day: "numeric", year: "numeric" })}, as far as the calendar goes.</p>
      )}
      {left > 0 && (
        <button
          type="button"
          onClick={() => {
            // The focus goes to the first day it adds: the button may go.
            const first = days.length;
            flushSync(() => setExtra((n) => n + AGENDA_DAYS));
            list.current?.querySelectorAll<HTMLElement>("[data-day-heading]")[first]?.focus();
          }}
          className={`${buttonClasses("ghost", "md", { onPage: true })} self-start`}
        >
          Show more
        </button>
      )}
    </div>
  );
}
