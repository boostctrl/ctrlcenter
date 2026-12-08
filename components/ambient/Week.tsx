"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { AMBIENT_DAY_EVENTS, WEEK_NAME, type AmbientDay, type AmbientForecastDay } from "@/lib/ambient";
import { weatherCodeLabel, weatherCodeToIcon } from "@/lib/weather";

// The week on the ambient view (#847): the next seven days, each with its
// forecast and its events. On a tablet on its side they run across, a
// column a day; upright, and on a phone, down, a row a day. A quiet week is
// then a week of weather, not an empty box.

// How many events a day lists, the same for every day: as many as the page
// carries, then one fewer until the week fits its box, and the rest are
// counted ("2 more"). At none, a day says how many it has. All of them
// wherever nothing can be measured.
function useCap(list: RefObject<HTMLElement | null>, key: string): number {
  const [state, setState] = useState({ cap: AMBIENT_DAY_EVENTS, key });
  // A different week starts again from the most.
  const cap = state.key === key ? state.cap : AMBIENT_DAY_EVENTS;
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const fit = () => {
      if (cap > 0 && el.scrollHeight > el.clientHeight + 1) setState({ cap: cap - 1, key });
    };
    fit();
  }, [list, cap, key]);
  useLayoutEffect(() => {
    // The room it has is the stage's to give, whose size the week's own
    // doesn't change: when that changes, either way, start again.
    const room = list.current?.closest("[data-ambient-stage]");
    if (!room || typeof ResizeObserver === "undefined") return;
    const again = () => setState((was) => (was.cap === AMBIENT_DAY_EVENTS && was.key === key ? was : { cap: AMBIENT_DAY_EVENTS, key }));
    const observer = new ResizeObserver(again);
    observer.observe(room);
    // The rows change height once the fonts are in.
    void document.fonts?.ready.then(again);
    return () => observer.disconnect();
  }, [list, key]);
  return cap;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Every size inside is in ems of the card's own, so one class sets how
// large the week reads: larger when it has the stage to itself.
const SIZE = {
  shared: "text-[clamp(0.95rem,2.3vmin,1.35rem)] wall-wide:text-[clamp(0.9rem,2.1vmin,1.25rem)]",
  alone: "text-[clamp(1.05rem,2.8vmin,1.65rem)] wall-wide:text-[clamp(1rem,2.6vmin,1.55rem)]",
};

export default function Week({
  days,
  forecast,
  current,
  large = false,
}: {
  days: AmbientDay[];
  forecast: ReadonlyMap<string, AmbientForecastDay>;
  // The reading now, for today where the forecast has no day for it: its
  // days are the place's own, which late in the evening, or with the tablet
  // in another zone, can start a day after the tablet's.
  current?: { code: number; temperature: number; isDay: boolean };
  // It has the stage to itself: nothing under it, or it's its turn.
  large?: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const cap = useCap(list, `${large}|${current ? 1 : 0}|${days.map((d) => `${d.iso}:${d.events.length}:${forecast.has(d.iso) ? 1 : 0}`).join()}`);
  return (
    <section
      aria-label={WEEK_NAME}
      data-ambient-week
      className={`glass-card flex min-w-0 flex-col p-[0.6em] [--surface-lift:0px] wall:min-h-0 ${large ? SIZE.alone : SIZE.shared}`}
    >
      <ul ref={list} className="flex flex-col wall:min-h-0 wall:overflow-hidden wall-wide:grid wall-wide:grid-cols-7">
        {days.map((day, i) => {
          const weather = forecast.get(day.iso);
          const now = i === 0 && !weather ? current : undefined;
          const listed = day.events.slice(0, cap);
          const rest = day.events.length - listed.length + day.more;
          // Today stands out; the days after it are ruled apart.
          const frame = i === 0 ? "rounded-[0.7em] bg-fg/[0.06]" : i === 1 ? "" : "border-t wall-wide:border-t-0 wall-wide:border-l";
          return (
            <li
              key={day.iso}
              data-day={day.iso}
              className={`flex min-w-0 flex-col gap-x-[1.2em] gap-y-[0.35em] border-fg/10 px-[0.65em] py-[0.5em] wall:flex-row wall-wide:flex-col wall-wide:py-[0.4em] ${frame}`}
            >
              <div className="flex shrink-0 items-baseline justify-between gap-[0.6em] wall:w-[14.5em] wall-wide:w-auto wall-wide:flex-col wall-wide:items-start wall-wide:justify-start wall-wide:gap-[0.3em]">
                <p className={`flex min-w-0 items-baseline gap-[0.4em] text-[1.14em] leading-tight ${i === 0 ? "font-bold" : "font-semibold"}`}>
                  {/* The weekday in full where there's a row for it. In a
                      column its short form shows, and the full one is still
                      what a screen reader says. */}
                  {day.label === day.short ? (
                    <span>{day.label}</span>
                  ) : (
                    <>
                      <span className="truncate wall-wide:sr-only">{day.label}</span>
                      <span aria-hidden className="hidden wall-wide:inline">
                        {day.short}
                      </span>
                    </>
                  )}
                  {i > 0 && (
                    <span className="shrink-0 text-[0.85em] font-normal text-ink-60 tabular-nums">
                      <span className="sr-only">{day.date}</span>
                      <span aria-hidden>{day.dayOfMonth}</span>
                    </span>
                  )}
                </p>
                {weather && (
                  <p className="flex shrink-0 items-center gap-[0.4em] text-[1.05em] leading-none tabular-nums">
                    <span className="wx-icon text-[1.25em]" aria-hidden>
                      {weatherCodeToIcon(weather.code)}
                    </span>
                    <span className="sr-only">{weatherCodeLabel(weather.code).replace("—", "")}, high</span>
                    <span className="font-semibold">{Math.round(weather.max)}°</span>
                    <span className="sr-only">low</span>
                    <span className="text-ink-60">{Math.round(weather.min)}°</span>
                  </p>
                )}
                {now && (
                  <p className="flex shrink-0 items-center gap-[0.4em] text-[1.05em] leading-none tabular-nums">
                    <span className="wx-icon text-[1.25em]" aria-hidden>
                      {weatherCodeToIcon(now.code, now.isDay)}
                    </span>
                    <span className="sr-only">{weatherCodeLabel(now.code).replace("—", "")}, now</span>
                    <span className="font-semibold">{Math.round(now.temperature)}°</span>
                  </p>
                )}
              </div>
              {(listed.length > 0 || rest > 0) && (
                // In a row, what isn't listed is counted beside the events;
                // in a column and on a phone, under them.
                <div className="flex min-w-0 flex-1 flex-col gap-[0.3em] leading-snug wall-tall:flex-row wall-tall:items-baseline wall-tall:justify-between wall-tall:gap-[1em] wall-wide:flex-none">
                  {listed.length > 0 && (
                    <ul className="flex min-w-0 flex-col gap-[0.3em]">
                      {listed.map((e, n) => (
                        // In a column, the time runs into the name, on two
                        // lines at most; in a row the name has two lines of
                        // its own. One that takes the day is marked by its
                        // edge.
                        <li
                          key={n}
                          data-event
                          className={`flex gap-[0.7em] wall-wide:line-clamp-2 ${e.time ? "" : "border-l-2 border-[var(--accent-from)] pl-[0.5em]"}`}
                        >
                          <span className={`w-[4.4em] shrink-0 whitespace-nowrap text-ink-60 tabular-nums wall-wide:mr-[0.4em] wall-wide:w-auto wall-wide:text-[0.88em] ${e.time ? "" : "wall-wide:sr-only"}`}>
                            {e.time || "All day"}
                          </span>{" "}
                          <span className="min-w-0 [overflow-wrap:anywhere] text-ink-90 wall-tall:line-clamp-2">{e.summary}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {rest > 0 && <p className="shrink-0 text-[0.88em] whitespace-nowrap text-ink-60">{listed.length > 0 ? `${rest} more` : plural(rest, "event")}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
