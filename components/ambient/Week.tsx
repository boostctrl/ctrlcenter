"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { AMBIENT_DAY_EVENTS, WEEK_NAME, type AmbientDay, type AmbientForecastDay } from "@/lib/ambient";
import { weatherCodeLabel, weatherCodeToIcon } from "@/lib/weather";

// The week on the ambient view (#847): the next seven days, each with its
// forecast and its events. On a tablet on its side they run across, a
// column a day; upright, and on a phone, down, a row a day. A quiet week is
// then a week of weather, not an empty box.

// How the week is set to fit its box, the same for every day. `cap` is how
// many events a day lists: as many as the page carries, and the rest are
// counted ("2 more"); at none, a day says how many it has. `lines` is how
// many lines an event's name may run to. `dense` sets a week with the stage
// to itself (`large`) at its ordinary size, not its larger one.
//
// It starts from the most of each and gives up, while it doesn't fit, what
// costs the reader least (#883: a busy week showed one event a day and "9
// more" over an empty third of the screen): the larger print first, then a
// long name's third and second lines, and only then an event. All of
// everything wherever nothing can be measured.
type Fit = { cap: number; lines: 1 | 2 | 3; dense: boolean };
const MOST: Fit = { cap: AMBIENT_DAY_EVENTS, lines: 3, dense: false };

function useFit(list: RefObject<HTMLElement | null>, key: string, large: boolean): Fit {
  const [state, setState] = useState({ ...MOST, key });
  // A different week starts again from the most.
  const { cap, lines, dense } = state.key === key ? state : MOST;
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const fit = () => {
      if (el.scrollHeight <= el.clientHeight + 1) return;
      if (large && !dense) setState({ ...MOST, dense: true, key });
      else if (lines > 1) setState({ cap, lines: lines === 3 ? 2 : 1, dense, key });
      else if (cap > 0) setState({ cap: cap - 1, lines, dense, key });
    };
    fit();
  }, [list, cap, lines, dense, large, key]);
  useLayoutEffect(() => {
    // The room it has is the stage's to give, whose size the week's own
    // doesn't change: when that changes, either way, start again.
    const room = list.current?.closest("[data-ambient-stage]");
    if (!room || typeof ResizeObserver === "undefined") return;
    const again = () => setState((was) => (was.cap === MOST.cap && was.lines === MOST.lines && !was.dense && was.key === key ? was : { ...MOST, key }));
    const observer = new ResizeObserver(again);
    observer.observe(room);
    // The rows change height once the fonts are in.
    void document.fonts?.ready.then(again);
    return () => observer.disconnect();
  }, [list, key]);
  return { cap, lines, dense };
}

// An event's name: in a row (upright) on up to three lines of its own; in a
// column (on its side) the time runs into it, on three lines between them.
const NAME_LINES = { 3: "wall-tall:line-clamp-3", 2: "wall-tall:line-clamp-2", 1: "wall-tall:line-clamp-1" };
// Across, a row of one line stays a row, its name cut beside its time: a
// clamp of one would push a name that doesn't fit beside the time onto
// the line it hides, leaving only "8 AM…".
const EVENT_LINES = { 3: "wall-wide:line-clamp-3", 2: "wall-wide:line-clamp-2", 1: "" };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Every size inside is in ems of the list's own, so one class sets how
// large the week reads: larger when it has the stage to itself. Upright,
// where a day has a row to itself, it shares the stage at the size the
// panels' text starts from (--amb-text).
const SIZE = {
  shared: "text-[clamp(0.95rem,2.3vmin,1.35rem)] wall-tall:text-[clamp(1rem,2.5vmin,1.45rem)] wall-wide:text-[clamp(0.9rem,2.1vmin,1.25rem)]",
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
  const { cap, lines, dense } = useFit(list, `${large}|${current ? 1 : 0}|${days.map((d) => `${d.iso}:${d.events.length}:${forecast.has(d.iso) ? 1 : 0}`).join()}`, large);
  return (
    <section
      aria-label={WEEK_NAME}
      data-ambient-week
      className="glass-card flex min-w-0 flex-col [--surface-lift:0px] wall:min-h-0"
    >
      {/* The size is the list's, not the card's: a card eases every change
          (.glass-card), and a size on its way from one to the other can't
          be measured for what fits. */}
      <ul ref={list} className={`m-[0.6em] flex flex-col wall:min-h-0 wall:overflow-hidden wall-wide:grid wall-wide:grid-cols-7 ${large && !dense ? SIZE.alone : SIZE.shared}`}>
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
                // What isn't listed is counted under the events, where it
                // takes none of a long name's room (#883). In a row whose
                // names are down to a line each, at their side, to leave
                // the line it would take for another event.
                <div
                  className={`flex min-w-0 flex-1 flex-col gap-[0.3em] leading-snug wall-wide:flex-none ${
                    lines === 1 ? "wall-tall:flex-row wall-tall:items-end wall-tall:justify-between wall-tall:gap-[1em]" : ""
                  }`}
                >
                  {listed.length > 0 && (
                    <ul className={`flex min-w-0 flex-col gap-[0.3em] ${lines === 1 ? "wall-tall:flex-1" : ""}`}>
                      {listed.map((e, n) => (
                        // One that takes the day is marked by its edge.
                        <li
                          key={n}
                          data-event
                          className={`flex gap-[0.7em] ${EVENT_LINES[lines]} ${e.time ? "" : "border-l-2 border-[var(--accent-from)] pl-[0.5em]"}`}
                        >
                          <span className={`w-[4.4em] shrink-0 whitespace-nowrap text-ink-60 tabular-nums wall-wide:mr-[0.4em] wall-wide:w-auto wall-wide:text-[0.88em] ${e.time ? "" : "wall-wide:sr-only"}`}>
                            {e.time || "All day"}
                          </span>{" "}
                          <span className={`min-w-0 [overflow-wrap:anywhere] text-ink-90 ${NAME_LINES[lines]} ${lines === 1 ? "wall-wide:truncate" : ""}`}>{e.summary}</span>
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
