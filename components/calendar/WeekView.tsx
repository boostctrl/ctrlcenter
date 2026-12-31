"use client";

import { useId, useState } from "react";
import { useLocalePrefs } from "@/components/PrefsProvider";
import { formatDay, weekOf } from "@/lib/calendar-page";
import { buttonClasses } from "@/lib/buttons";
import RainChance from "@/components/RainChance";
import { DayForecast, EntryRow, LeftOut, MoonMark, TodayAbove, shownOnly, useCalendar, useHeaderEntries, useSunTimes } from "./parts";

// The week (#839): its seven days side by side on a wide screen and a
// tablet on its side, one under another on a narrower one. Each has all
// that's on it, its forecast where the forecast reaches, the moon at its
// quarters and the sun's times. One under another, this week starts from
// today, with its earlier days behind a button, and what the page's header
// lists isn't listed again under it (#1150). The day it was opened on, or
// picked in the month (`picked`), is outlined, as the month has it.
export default function WeekView({ day, picked }: { day: string; picked: string | null }) {
  const { data, byDay, today, hiding } = useCalendar();
  const header = useHeaderEntries();
  const timesOn = useSunTimes();
  const listId = useId();
  const [earlier, setEarlier] = useState(false);
  const { weekStart } = useLocalePrefs();
  const week = weekOf(day, weekStart);
  const zone = week.map((d) => timesOn(d)?.zone).find(Boolean);
  const behind = week.includes(today) ? week.filter((d) => d < today) : [];
  return (
    <div className="flex flex-col gap-3">
      {behind.length > 0 && (
        <button
          type="button"
          aria-expanded={earlier}
          aria-controls={listId}
          onClick={() => setEarlier((v) => !v)}
          className={`${buttonClasses("ghost", "md", { onPage: true })} self-start lg:hidden`}
        >
          Earlier this week
        </button>
      )}
      <ol id={listId} className="grid grid-cols-1 gap-3 lg:grid-cols-7 lg:gap-2 xl:gap-3">
        {week.map((d) => {
          const entries = byDay.get(d) ?? [];
          const isToday = d === today;
          const times = timesOn(d);
          const folded = !earlier && behind.includes(d);
          const above = isToday ? header : [];
          const rain = data.weather?.days[d]?.precip;
          return (
            <li
              key={d}
              data-day-card={d}
              aria-current={isToday ? "date" : undefined}
              className={`glass-card flex min-w-0 flex-col gap-2 p-3 lg:min-h-[18rem] lg:p-2 xl:p-3 ${d === picked ? "outline-2 outline-fg/50" : ""} ${
                folded ? "max-lg:hidden" : "sm:max-lg:grid sm:max-lg:grid-cols-[14rem_minmax(0,1fr)] sm:max-lg:grid-rows-[auto_1fr] sm:max-lg:gap-x-6"
              }`}
              suppressHydrationWarning
            >
              <div className="flex items-center justify-between gap-x-2 px-2 lg:max-xl:flex-col lg:max-xl:items-start lg:max-xl:px-1">
                <h3 data-day-heading={d} tabIndex={-1} className="flex items-center gap-2 text-sm font-semibold" suppressHydrationWarning>
                  <span aria-hidden className="text-ink-60">
                    {formatDay(d, { weekday: "short" })}
                  </span>
                  <span
                    aria-hidden
                    suppressHydrationWarning
                    className={`flex h-8 min-w-8 items-center justify-center rounded-full px-1 text-base tabular-nums ${
                      isToday ? "bg-[color:var(--accent-from)] text-[color:var(--accent-fg)] forced-color-adjust-none" : ""
                    }`}
                  >
                    {Number(d.slice(8))}
                  </span>
                  <span className="sr-only">
                    {isToday ? "Today, " : ""}
                    {formatDay(d)}
                  </span>
                </h3>
                <span className="flex min-w-0 items-center gap-2 text-xs lg:max-xl:h-5">
                  <MoonMark day={d} />
                  {/* The low and the rain, too, where a day has the page's
                      width. */}
                  <DayForecast day={d} low rain className="lg:hidden" />
                  <DayForecast day={d} className="max-lg:hidden" />
                </span>
              </div>
              <div className="min-w-0 flex-1 sm:max-lg:row-span-2">
                {isToday && <TodayAbove rest={entries.length - above.length} className="px-2 pt-1 lg:hidden" />}
                {entries.length > 0 ? (
                  <ul className="flex flex-col">
                    {entries.map((e) => (
                      <li key={e.id} className={above.includes(e) ? "max-lg:hidden" : undefined}>
                        <EntryRow entry={e} day={d} narrow />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-2 py-1 text-sm text-ink-55 lg:max-xl:px-1">Nothing on{shownOnly(hiding)}.</p>
                )}
                <LeftOut day={d} listed={entries.length > 0} className="px-2 pt-1 lg:text-xs lg:max-xl:px-1" />
              </div>
              {/* No room for it beside the high in a column. */}
              {rain != null && <RainChance chance={rain} className="px-2 text-xs max-lg:hidden lg:max-xl:px-1" />}
              {/* Said in full: "Sun 7:10 AM" under a day reads as Sunday. */}
              {times && (
                <p className="flex flex-wrap gap-x-2 self-start px-2 text-xs even-figures text-ink-55 lg:max-xl:px-1">
                  <span className="whitespace-nowrap">Sunrise {times.rise}</span>
                  <span className="whitespace-nowrap">
                    <span className="sr-only">, </span>Sunset {times.set}
                  </span>
                </p>
              )}
            </li>
          );
        })}
      </ol>
      {zone && (
        <p className="on-page text-xs text-ink-60" suppressHydrationWarning>
          Sunrise and sunset are in {zone} time.
        </p>
      )}
    </div>
  );
}
