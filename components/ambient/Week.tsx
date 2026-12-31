"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { AMBIENT_DAY_LISTED, WEEK_NAME, evenPages, refitWeek, weekAtMost, type AmbientDay, type AmbientForecastDay, type WeekFit } from "@/lib/ambient";
import { weatherCodeLabel, weatherCodeToIcon } from "@/lib/weather";
import RainChance from "../RainChance";
import { WEEK_ID, pageAt, useTurn, useWall } from "./turns";

// The week on the ambient view (#847): the next seven days, each with its
// forecast and its events. On a tablet on its side they run across, a
// column a day; upright, and on a phone, down, a row a day. A quiet week is
// then a week of weather, not an empty box.

// How the week is set to fit its box. Each day lists so many of its events
// at a time, and turns pages through the rest (#892: it listed what fitted
// and counted the rest, "8 more", for ever); `lines` is how many lines an
// event may run to. `dense` sets a week with the stage to itself (`large`)
// at its ordinary size, not its larger one, and `snug` its rows closer.
//
// It starts from the most of each. What's measured of it as drawn decides
// what's drawn next (refitWeek in lib/ambient.ts), until it's settled: a
// step down while it doesn't fit, what costs the reader least first; back
// up where paging its events has left room; and a line more for a long
// name in a column with room under it. All of everything wherever nothing
// can be measured.
//
// Each step is drawn before the next is measured, all before the screen is
// painted, so there's an end to them whatever the measures say: refitWeek
// settles by itself, and past FIT_STEPS_MOST the week stays as it is.
const FIT_STEPS_MOST = 30;

// In a column, a name breaks between its words, and a word only where it's
// wider than the column: hyphenated, so the words that would fit on a line
// of their own aren't (#947: "Quarterly res-idents' asso-ciation", with
// room for each). Which names have such a word is measured first, once for
// each week and each size of its box (`long`, their events' `data-event`).
type Fitting = WeekFit & { key: string; round: number; steps: number; long?: readonly string[] };

function useFit(list: RefObject<HTMLElement | null>, key: string, counts: number[], large: boolean): WeekFit & { long?: readonly string[] } {
  const [state, setState] = useState<Fitting>(() => ({ ...weekAtMost(counts.length), key, round: 0, steps: 0 }));
  // A different week starts again from the most.
  if (state.key !== key) setState({ ...weekAtMost(counts.length), key, round: state.round, steps: 0 });
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || state.key !== key || state.steps >= FIT_STEPS_MOST) return;
    const fit = () => {
      // On its side each day is a column with a box of its own. Upright,
      // and wherever it can't be told, the days are rows that share one.
      const across = getComputedStyle(el).display === "grid";
      if (across && state.long === undefined) {
        // Unhyphenated, a word wider than its column runs past its side.
        const long = [...el.querySelectorAll<HTMLElement>("[data-event]")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.dataset.event ?? "");
        setState({ ...state, long, steps: state.steps + 1 });
        return;
      }
      const box = el.getBoundingClientRect();
      const days = [...el.children];
      const over = across ? days.map((day) => (day.lastElementChild?.getBoundingClientRect().bottom ?? 0) > box.bottom + 1) : counts.map(() => el.scrollHeight > el.clientHeight + 1);
      // In a column that fits, how many more lines there's room for under
      // its events, where a name there is cut short.
      let room: number[] | undefined;
      if (across && !over.some(Boolean)) {
        const line = parseFloat(getComputedStyle(el).fontSize) * LEADING;
        room = days.map((day, d) => {
          const last = day.lastElementChild;
          if (!last || counts[d] === 0 || ![...day.querySelectorAll("[data-event]")].some((e) => e.scrollHeight > e.clientHeight + 1)) return 0;
          return Math.floor((box.bottom - parseFloat(getComputedStyle(day).paddingBottom) - last.getBoundingClientRect().bottom) / line);
        });
      }
      const next = refitWeek(state, { counts, over, room, across, large });
      if (next) setState({ ...next, key, round: state.round, steps: state.steps + 1, long: state.long });
    };
    fit();
    // `counts` is told by the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, state, large, key]);
  useLayoutEffect(() => {
    // The room it has is the stage's to give, whose size the week's own
    // doesn't change: when that changes, either way, start again. From the
    // most, and measured again even when it was there already (#892: a
    // stage that shrank under a week at its most left its last days cut
    // off).
    const room = list.current?.closest("[data-ambient-stage]");
    if (!room || typeof ResizeObserver === "undefined") return;
    const again = () => setState((was) => ({ ...weekAtMost(was.days.length), key: was.key, round: was.round + 1, steps: 0 }));
    const observer = new ResizeObserver(again);
    observer.observe(room);
    // The rows change height once the fonts are in.
    void document.fonts?.ready.then(again);
    return () => observer.disconnect();
  }, [list]);
  return state.key === key ? state : weekAtMost(counts.length);
}

// An event's line height, in ems of the list's size (leading-snug).
const LEADING = 1.375;
// The room over and under a day's row: half an em, and less upright where
// the week is `snug`.
const ROW_ROOM = { plain: "py-[0.5em]", snug: "py-[0.5em] wall-tall:py-[0.28em]" };
// A week still being read stands as tall as an ordinary one, so nothing
// under it moves when its events come (#904: it kept the most a week could
// take, half the screen, with one small line in it). An ordinary week has a
// day with two things on and one with a long name. Where that stands:
// - on a tablet on its side, in its fullest day's column, three lines
//   (LEADING each) and the gap between two: kept under today's name, where
//   the week says it's being read (4.425em there, not here);
// - upright, where a day's name and forecast stand 1.49em tall beside its
//   events, what those two days' events take over that: two lines and a
//   gap (3.05em), and the long name's lines (2.75em on two, 4.125 on
//   three). Shared between the seven rows as room over and under each. The
//   name's lines are the week's own (`lines`), so on a stage too short for
//   them it gives up what a week of events would: its room between rows,
//   then a line. A hair under that (a pixel in all), so a week that would
//   just fit isn't taken for one that doesn't;
// - on a phone, where every event is a line under its day's name, eight
//   lines on five of the days, less the one that says it's being read,
//   shared the same way.
// `plain` and `snug`, each by how many lines a name may run to.
const READING_ROOM = {
  plain: ["", "py-[1.31em] wall-tall:py-[0.608em]", "py-[1.31em] wall-tall:py-[0.698em]", "py-[1.31em] wall-tall:py-[0.797em]"],
  snug: ["", "py-[1.31em] wall-tall:py-[0.388em]", "py-[1.31em] wall-tall:py-[0.478em]", "py-[1.31em] wall-tall:py-[0.577em]"],
};
// An event's name in a row (upright): on up to three lines of its own.
// Down to one, it runs to the end of its row before it's cut (#905: a clamp
// of one line stopped at the last whole word, "Quarterly residents'…", with
// a third of the row empty after it).
const NAME_LINES = ["", "wall-tall:truncate", "wall-tall:line-clamp-2", "wall-tall:line-clamp-3"];
// In a column (on its side) the time runs into the name, on so many lines
// between them. A row of one line stays a row, its name cut beside its
// time: a clamp of one would push a name that doesn't fit beside the time
// onto the line it hides, leaving only "8 AM…".
const EVENT_LINES = [
  "",
  "",
  "wall-wide:line-clamp-2",
  "wall-wide:line-clamp-3",
  "wall-wide:line-clamp-4",
  "wall-wide:line-clamp-5",
  "wall-wide:line-clamp-6",
  "wall-wide:line-clamp-7",
  "wall-wide:line-clamp-8",
];

// Every size inside is in ems of the list's own, so one class sets how
// large the week reads: larger when it has the stage to itself. Upright,
// where a day has a row to itself, it shares the stage at the size the
// panels' text starts from (--amb-text). On its side a day is a seventh of
// the width, so its text follows the width too: as large as a panel's on a
// wide screen (#892: 20px on one read from across a room), and what a
// column holds a few words of on a tablet. Never under the least a panel's
// text is set at (#905: on a small tablet an event's name was 15px and its
// time 13).
const SIZE = {
  shared: "text-[clamp(0.95rem,2.3vmin,1.35rem)] wall-tall:text-[clamp(1.0625rem,2.5vmin,2rem)] wall-wide:text-[clamp(1.0625rem,min(2.5vmin,1.7vw),2rem)]",
  alone: "text-[clamp(1.05rem,2.8vmin,1.65rem)] wall-tall:text-[clamp(1.0625rem,2.8vmin,2.3rem)] wall-wide:text-[clamp(1.0625rem,min(3vmin,1.7vw),2.4rem)]",
};

// On a small tablet on its side a column is narrower than a forecast at that
// size, "61° 44°" and its picture, whose low ran into the next day's: there
// it follows the width, as the columns do, and goes under that least size.
const FORECAST_FITS = "wall-wide:gap-[0.3em] wall-wide:text-[min(1.05em,1.85vw)]";

// A day's name: the weekday in full where there's a row for it. In a column
// its short form shows, and the full one is still what a screen reader
// says. So too upright, beside the chance of rain (`tight`): in full, the two
// took a word's room from every event's name. Then the day of the month, except
// today's.
function DayName({ day, today, tight = false, className = "" }: { day: AmbientDay; today: boolean; tight?: boolean; className?: string }) {
  return (
    <p className={`flex min-w-0 items-baseline gap-[0.4em] text-[1.14em] leading-tight ${today ? "font-bold" : "font-semibold"} ${className}`}>
      {day.label === day.short ? (
        <span>{day.label}</span>
      ) : (
        <>
          <span className={`truncate wall-wide:sr-only ${tight ? "wall-tall:sr-only" : ""}`}>{day.label}</span>
          <span aria-hidden className={`hidden wall-wide:inline ${tight ? "wall-tall:inline" : ""}`}>
            {day.short}
          </span>
        </>
      )}
      {!today && (
        // The day of the month is part of a date, in the text's font: in
        // a theme's wide font for numbers it cut the day's name short
        // (#824: "Wednes… 23").
        <span className="shrink-0 text-[0.85em] font-normal text-ink-60 even-figures">
          <span className="sr-only">{day.date}</span>
          <span aria-hidden>{day.dayOfMonth}</span>
        </span>
      )}
    </p>
  );
}

// A day's sky in words.
const wordsOf = (code: number) => weatherCodeLabel(code).replace("—", "").trim();

// A day's chance of rain or snow (#1476), from where that's worth an umbrella:
// a drop and its share, as the weather card has it.
const RAIN_SAID = 20;
const isWet = (weather: AmbientForecastDay | undefined) => (weather?.precipProbabilityMax ?? 0) >= RAIN_SAID;
const Rain = ({ weather, className = "" }: { weather: AmbientForecastDay | undefined; className?: string }) =>
  isWet(weather) ? (
    <span className={`shrink-0 leading-tight ${className}`}>
      <RainChance chance={weather!.precipProbabilityMax!} drop="size-[0.65em]" />
    </span>
  ) : null;

// A day of a week of weather that has the stage to itself (#904): its name,
// its sky as a picture and in words, and its high and low. In a row
// upright and on a phone, the words between the name and the figures; in a
// column on a tablet on its side, the figures one over the other and the
// words last. The chance of rain is under the figures in a row, as high as two
// lines of words, and under the words in a column. `now` is today's where the
// forecast has no day for it, and `wet` whether any day of the week has rain
// to say.
function WeatherDay({
  day,
  today,
  weather,
  now,
  wet,
  frame,
}: {
  day: AmbientDay;
  today: boolean;
  wet: boolean;
  weather?: AmbientForecastDay;
  now?: { code: number; temperature: number; isDay: boolean };
  frame: string;
}) {
  const sky = weather ?? now;
  // A code there are no words for says nothing: its line's room is kept,
  // with no empty line in it for a screen reader to stop at.
  const words = sky ? wordsOf(sky.code) : "";
  // In a column the words have two lines' room, whatever a day has, and the
  // rain one where a day has any, so each day's stand level with its
  // neighbours'.
  const wordsRoom = `min-w-0 flex-1 text-[0.9em] leading-tight wall-wide:order-last wall-wide:flex wall-wide:max-w-full wall-wide:flex-none wall-wide:flex-col wall-wide:items-center ${wet ? "wall-wide:min-h-[3.75em]" : "wall-wide:min-h-[2.5em]"}`;
  // In rows the names, the pictures and the figures each stand in a column
  // of their own, down the week: as wide as "Wednesday 16", and "100°".
  // To the pixel on a phone, where the size is one size; a little over on
  // a tablet upright, where it follows the screen and a fraction of a pixel
  // short cut the name to "Wednesd…".
  const figure = "w-[2.1em] text-[1.1em] text-end wall-wide:w-auto";
  // Upright the rows share the card's height, whose seventh holds two lines
  // and the least room over and under them (wall-tall:py-[0.2em]).
  return (
    <li
      data-day={day.iso}
      className={`flex min-w-0 flex-1 items-center gap-x-[0.5em] border-fg/10 px-[0.65em] py-[0.45em] wall:gap-x-[0.7em] wall-tall:py-[0.2em] wall-wide:flex-col wall-wide:justify-evenly wall-wide:gap-y-[0.2em] wall-wide:px-[0.3em] wall-wide:py-[0.5em] wall-wide:text-center ${frame}`}
    >
      <DayName day={day} today={today} className="w-[7.2em] shrink-0 wall-tall:w-[7.7em] wall-wide:w-auto wall-wide:max-w-full wall-wide:justify-center" />
      {sky && (
        <>
          <span className="wx-icon ambient-week-icon w-[1.1em] shrink-0 text-center leading-none wall-wide:w-auto" aria-hidden>
            {weather ? weatherCodeToIcon(weather.code) : weatherCodeToIcon(sky.code, now?.isDay)}
          </span>
          {words || isWet(weather) ? (
            <div className={wordsRoom}>
              {words && <p className="line-clamp-2 min-w-0 text-ink-60 wall-wide:max-w-full">{words}</p>}
              <Rain weather={weather} className="hidden wall-wide:block" />
            </div>
          ) : (
            <span aria-hidden data-ambient-wordless className={wordsRoom} />
          )}
          {/* In a column the figures have two figures' room, as the words
              have two lines'. */}
          <div className="flex shrink-0 flex-col items-end gap-[0.1em]">
            <p className="flex items-baseline gap-[0.4em] leading-none tabular-nums wall-wide:min-h-[3.35em] wall-wide:flex-col wall-wide:items-center wall-wide:gap-[0.15em]">
              <span className="sr-only">{weather ? "high" : "now"}</span>
              <span className={`font-semibold wall-wide:text-[1.9em] ${figure}`}>{Math.round(weather ? weather.max : now!.temperature)}°</span>
              {weather ? (
                <>
                  <span className="sr-only">low</span>
                  <span className={`text-ink-60 wall-wide:text-[1.3em] ${figure}`}>{Math.round(weather.min)}°</span>
                </>
              ) : (
                // The reading now has no low: its place is kept in a row, so
                // the figure stands under the highs.
                <span aria-hidden className={`wall-wide:hidden ${figure}`} />
              )}
            </p>
            <Rain weather={weather} className="text-[0.9em] wall-wide:hidden" />
          </div>
        </>
      )}
    </li>
  );
}

export default function Week({
  days,
  forecast,
  current,
  large = false,
  reading: what = null,
  held = false,
  fill = false,
}: {
  days: AmbientDay[];
  forecast: ReadonlyMap<string, AmbientForecastDay>;
  // The reading now, for today where the forecast has no day for it: its
  // days are the place's own, which late in the evening, or with the tablet
  // in another zone, can start a day after the tablet's.
  current?: { code: number; temperature: number; isDay: boolean };
  // It has the stage to itself: nothing under it, or it's its turn.
  large?: boolean;
  // Its calendar hasn't answered yet: it says so, where today's events will
  // be, and stands as tall as an ordinary week (#904: it kept the most a
  // week could take, half the screen, with one small line in it). What's
  // being read: "the calendar", or "one of the calendars" where the others
  // have answered, whose events it lists meanwhile (#903).
  reading?: string | null;
  // Its events are in, and its box is as tall as it stood without them
  // (#926): it's fitted to that, and again if that's let go.
  held?: boolean;
  // A week of weather with the whole stage: its days fill it.
  fill?: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const reading = what !== null;
  const counts = days.map((d) => d.events.length);
  // Fitted anew for other events, or other names: what's long isn't the same.
  const names = days.map((d) => d.events.map((e) => `${e.summary} ${e.detail ?? ""}`).join("\n")).join("\n\n");
  const wet = days.some((d) => isWet(forecast.get(d.iso)));
  const fit = useFit(list, `${large}|${held}|${fill}|${wet}|${current ? 1 : 0}|${days.map((d) => `${d.iso}:${d.events.length}:${forecast.has(d.iso) ? 1 : 0}`).join()}|${names}`, counts, large);
  // Each day's events a page at a time, as many to a page as to any other.
  const pages = days.map((day, i) => evenPages(day.events.length, fit.days[i]?.listed ?? AMBIENT_DAY_LISTED));
  // The days turn together, each through its own; the stage keeps the week
  // on show until the fullest has been through. Off a wall every event is
  // listed and nothing turns, so it has the one page to speak of: a phone
  // with a full day isn't to tick, or to take the week for crowded.
  const wall = useWall();
  const longest = wall ? Math.max(1, ...pages.map((p) => p.length)) : 1;
  const { turn } = useTurn(WEEK_ID, longest);
  const size = large && !fit.dense ? SIZE.alone : SIZE.shared;
  // A week with nothing on, upright, where a day is a row as wide as the
  // screen: each day's sky is said in words after its picture, and its high
  // and low stand at the far end of the row, the figures in columns down
  // the week (#905: the forecasts filled the left third of the box, and the
  // rest was blank).
  const skies = !reading && counts.every((n) => n === 0);
  const sky = {
    // One or the other: two templates in one class list are settled by the
    // stylesheet's order, not this one's.
    row: skies ? "wall-tall:w-full wall-tall:grid-cols-[9em_minmax(0,1fr)]" : "wall-tall:grid-cols-[minmax(0,1fr)_auto]",
    line: skies ? "wall-tall:w-full wall-tall:gap-[0.6em]" : "",
    figure: skies ? "wall-tall:w-[2.3em] wall-tall:text-end" : "",
  };
  const words = (code: number) =>
    skies ? (
      // For the eye: a screen reader is told the sky beside it.
      // (With a line's own height: cut to one line, a tight one loses the
      // tails of its letters.)
      <span aria-hidden className="hidden min-w-0 flex-1 truncate text-[0.95em] leading-[1.35] text-ink-60 wall-tall:block">
        {wordsOf(code)}
      </span>
    ) : null;
  return (
    <section
      aria-label={WEEK_NAME}
      data-ambient-week
      className={`glass-card flex min-w-0 flex-col [--surface-lift:0px] wall:min-h-0 wall:flex-1 ${fill ? "ambient-week-fill flex-1" : ""}`}
    >
      {/* The size is the list's, not the card's: a card eases every change
          (.glass-card), and a size on its way from one to the other can't
          be measured for what fits. A week of weather that fills the stage
          takes its size from the card (.ambient-week-days, in the
          stylesheet). */}
      <ul
        ref={list}
        data-fill={fill ? "" : undefined}
        // On its side it's as tall as its card, which may be taller than its
        // days need (the stage gives a week with something on a fair share
        // of it): a long name then has the lines that leaves it, and the
        // rules between the days run the card's height.
        className={`ambient-week-days m-[0.6em] flex flex-col wall:min-h-0 wall:overflow-hidden wall-wide:grid wall-wide:grid-cols-7 ${fill ? "flex-1" : `wall-wide:flex-1 ${size}`}`}
      >
        {days.map((day, i) => {
          const weather = forecast.get(day.iso);
          const now = i === 0 && !weather ? current : undefined;
          // Today stands out; the days after it are ruled apart. In columns
          // every day has the rule's width, seen or not, so each is as wide
          // as the next (#947: "Appointment 25" broke in the five ruled
          // columns and not in the first two, a pixel wider).
          const frame =
            i === 0
              ? "rounded-[var(--surface-radius-inner)] bg-fg/[0.06] wall-wide:border-l wall-wide:border-transparent"
              : i === 1
                ? "wall-wide:border-l wall-wide:border-transparent"
                : "border-t wall-wide:border-t-0 wall-wide:border-l";
          if (fill) return <WeatherDay key={day.iso} day={day} today={i === 0} wet={wet} weather={weather} now={now} frame={frame} />;
          const lines = fit.days[i]?.lines ?? 3;
          const turns = wall && pages[i].length > 1;
          const at = turns ? pageAt(turn, pages[i].length, longest) : 0;
          const total = day.events.length + day.more;
          // Which of its events are on show, "3–4 of 10". Under them in a
          // column. In a row, under the day's name, where it takes none of
          // their room; unless they're down to one line in all, where a
          // line under the name would be a line more: then at their side.
          const count = ([from, to]: [number, number]) => `${from + 1 === to ? to : `${from + 1}–${to}`} of ${total}`;
          const aside = lines === 1 && pages[i].every(([from, to]) => to - from === 1);
          return (
            <li
              key={day.iso}
              data-day={day.iso}
              className={`flex min-w-0 flex-col gap-x-[1.2em] gap-y-[0.35em] border-fg/10 px-[0.65em] wall:flex-row wall-wide:flex-col wall-wide:px-[0.5em] wall-wide:py-[0.4em] ${
                reading ? READING_ROOM[fit.snug ? "snug" : "plain"][Math.max(1, Math.min(lines, 3))] : ROW_ROOM[fit.snug ? "snug" : "plain"]
              } ${frame}`}
            >
              <div
                className={`flex shrink-0 items-baseline justify-between gap-x-[0.6em] gap-y-[0.15em] wall:w-[15.5em] wall-tall:grid wall-tall:content-start wall-wide:w-auto wall-wide:flex-col wall-wide:items-start wall-wide:justify-start wall-wide:gap-[0.3em] ${sky.row}`}
              >
                {/* The rain stands at the end of the name's line, beside the
                    forecast in a row and over it in a column, so no day is
                    taller for it. Where the line hasn't the room, in a theme's
                    wide font, it goes to a second one, which isn't shown. */}
                <div className="-mb-[0.2em] flex h-[1.625em] w-full min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-[0.4em] gap-y-[1em] overflow-hidden wall-wide:flex-none">
                  <DayName day={day} today={i === 0} tight={wet && !skies} />
                  <Rain weather={weather} className={`text-[0.9em] ${skies ? "wall-tall:hidden" : ""}`} />
                </div>
                {weather && (
                  <p className={`flex shrink-0 items-center gap-[0.4em] text-[1.05em] leading-none ${FORECAST_FITS} ${sky.line}`}>
                    <span className="wx-icon text-[1.25em]" aria-hidden>
                      {weatherCodeToIcon(weather.code)}
                    </span>
                    {words(weather.code)}
                    {skies && <Rain weather={weather} className="hidden wall-tall:block" />}
                    <span className="sr-only">{weatherCodeLabel(weather.code).replace("—", "")}, high</span>
                    <span className={`font-semibold tabular-nums ${sky.figure}`}>{Math.round(weather.max)}°</span>
                    <span className="sr-only">low</span>
                    <span className={`text-ink-60 tabular-nums ${sky.figure}`}>{Math.round(weather.min)}°</span>
                  </p>
                )}
                {now && (
                  <p className={`flex shrink-0 items-center gap-[0.4em] text-[1.05em] leading-none ${FORECAST_FITS} ${sky.line}`}>
                    <span className="wx-icon text-[1.25em]" aria-hidden>
                      {weatherCodeToIcon(now.code, now.isDay)}
                    </span>
                    {words(now.code)}
                    <span className="sr-only">{weatherCodeLabel(now.code).replace("—", "")}, now</span>
                    <span className={`font-semibold tabular-nums ${sky.figure}`}>{Math.round(now.temperature)}°</span>
                    {/* The reading now has no low: its place is kept, so
                        the figure stands under the highs. */}
                    {skies && <span aria-hidden className={`hidden wall-tall:block ${sky.figure}`} />}
                  </p>
                )}
                {turns && !aside && (
                  // For the eye: a screen reader has every page.
                  <p aria-hidden data-week-count className="col-span-2 hidden text-[0.88em] leading-tight whitespace-nowrap text-ink-60 even-figures wall-tall:block">
                    {count(pages[i][at])}
                  </p>
                )}
              </div>
              {day.events.length > 0 && (
                // Its pages lie over each other on a wall, so the day is as
                // tall as its tallest and nothing moves as they turn; the
                // one on show is seen, and the rest are still there for a
                // screen reader. Off a wall they're listed one after
                // another: every event, and the page scrolls.
                <div className="flex min-w-0 flex-1 flex-col gap-[0.3em] leading-snug wall:grid wall:grid-cols-[minmax(0,1fr)] wall-wide:flex-none">
                  {pages[i].map(([from, to], k) => (
                    <div
                      key={k}
                      data-week-page={turns ? (k === at ? "on" : "off") : undefined}
                      className={`ambient-turn flex min-w-0 flex-col gap-[0.3em] wall:col-start-1 wall:row-start-1 ${k === at ? "" : "wall:pointer-events-none wall:opacity-0"} ${
                        aside ? "wall-tall:flex-row wall-tall:items-end wall-tall:justify-between wall-tall:gap-[1em]" : ""
                      }`}
                    >
                      <ul className={`flex min-w-0 flex-col gap-[0.3em] ${aside ? "wall-tall:flex-1" : ""}`}>
                        {day.events.slice(from, to).map((e, n) => (
                          // One that takes the day is marked by its edge,
                          // which hangs outside the column so its name
                          // starts where the others do (#892), in the colour
                          // the calendar page has for where it's from.
                          <li
                            key={n}
                            data-event={`${i}:${from + n}`}
                            className={`flex gap-[0.7em] ${EVENT_LINES[lines]} ${e.time ? "" : "-ml-[calc(0.32em+2px)] border-l-2 border-[var(--accent-from)] pl-[0.32em]"}`}
                            style={!e.time && e.color ? { borderColor: `var(--cal-${e.color})` } : undefined}
                          >
                            <span className={`min-w-[4.4em] shrink-0 whitespace-nowrap text-ink-60 wall-wide:mr-[0.4em] wall-wide:min-w-0 wall-wide:text-[0.88em] ${e.time ? "tabular-nums" : "wall-wide:sr-only"}`}>
                              {e.time || "All day"}
                            </span>{" "}
                            <span
                              className={`min-w-0 [overflow-wrap:anywhere] text-ink-90 ${fit.long?.includes(`${i}:${from + n}`) ? "wall-wide:hyphens-auto" : "wall-wide:[overflow-wrap:normal]"} ${e.detail && lines === 1 ? "wall-tall:flex wall-tall:flex-1" : NAME_LINES[Math.min(lines, 3)]} ${lines === 1 ? "wall-wide:truncate" : ""}`}
                            >
                              {/* On one line, what it is gives way first,
                                  down to the room "S02E03" takes, and then
                                  the name (#1400: "Rout… · maintenance").
                                  In as few words as say it: "digital
                                  release" left "Paper Har…" (#1248). A dot
                                  between them, as a cut leaves a gap a
                                  comma can't follow. */}
                              {e.detail && lines === 1 ? <span className="wall-tall:truncate">{e.summary}</span> : e.summary}
                              {e.detail && (
                                <span className={`text-ink-60 ${lines === 1 ? "wall-tall:ml-[0.3em] wall-tall:min-w-[4.5em] wall-tall:shrink-[99] wall-tall:truncate" : ""}`}>
                                  {lines === 1 ? " · " : ", "}
                                  {lines === 1 ? e.detail.replace("digital release", "digital") : e.detail}
                                </span>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {turns && (
                        <p aria-hidden data-week-count className={`hidden shrink-0 text-[0.88em] whitespace-nowrap text-ink-60 even-figures wall-wide:block ${aside ? "wall-tall:block" : ""}`}>
                          {count([from, to])}
                        </p>
                      )}
                    </div>
                  ))}
                  {/* More than the page carries: said, and on a wall counted
                      in the pages' "of". */}
                  {day.more > 0 && <p className="text-[0.88em] whitespace-nowrap text-ink-60 wall:sr-only">{day.more} more</p>}
                </div>
              )}
              {reading && i === 0 && (
                // Said where today's events will be, with the room a column's
                // take under it (READING_ROOM, above).
                <p data-ambient-reading className="min-w-0 flex-1 leading-snug text-ink-60 wall-wide:min-h-[4.425em] wall-wide:flex-none">
                  Reading {what}…
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
