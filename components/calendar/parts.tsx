"use client";

import { createContext, useContext, type MouseEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { clock, entryOver, headerEntries, entryTimeOn, sunClock, type CalendarEntry, type CalendarPageData, type CalendarSource } from "@/lib/calendar-page";
import { type TimeFormat } from "@/lib/datetime";
import { MOON_PHASES } from "@/lib/moon";
import { footPadding } from "@/components/inSight";
import RainChance from "@/components/RainChance";
import { temperatureIn, weatherCodeLabel, weatherCodeToIcon, type Units } from "@/lib/weather";
import MoonGlyph from "./MoonGlyph";
import { SourceDot, sourceColor } from "./SourceDot";

export { SourceDot, sourceColor };

// What every part of the calendar page (#839) reads: the page's data, the
// reader's zone, today and units, the entries on show by their days, and
// how to open one's details.
export type CalendarShared = {
  data: CalendarPageData;
  sources: ReadonlyMap<string, CalendarSource>;
  byDay: ReadonlyMap<string, CalendarEntry[]>;
  timezone: string;
  timeFormat: TimeFormat;
  today: string;
  now: number;
  units: Units;
  open: (entry: CalendarEntry) => void;
  // The place the forecast is for, where that's the reader's own and the rest
  // of the page's sky is over the site's (#1476).
  weatherFor?: string;
  // Whether any source's chip is off: a day with nothing on says it's
  // nothing among those shown (`shownOnly`).
  hiding: boolean;
  // What's on those that are off, by its days (`LeftOut`), and how to put
  // some of them back.
  leftOut: ReadonlyMap<string, CalendarEntry[]>;
  show: (sources: readonly string[]) => void;
};

const Shared = createContext<CalendarShared | null>(null);
export const CalendarProvider = Shared.Provider;
export function useCalendar(): CalendarShared {
  const value = useContext(Shared);
  if (!value) throw new Error("useCalendar outside the calendar page");
  return value;
}

// " among the calendars shown", where a chip hides some.
export const shownOnly = (hiding: boolean) => (hiding ? " among the calendars shown" : "");

// "2 more from Family and Work, which are switched off here.": what the chips
// leave out of a day, said in its own card (#1476), as the reader may have
// switched them off weeks ago. `listed`: whether the card has something on
// that day to be more than.
export function LeftOut({ day, listed, className = "" }: { day: string; listed: boolean; className?: string }) {
  const { data, leftOut, show } = useCalendar();
  const out = leftOut.get(day) ?? [];
  if (out.length === 0) return null;
  const from = data.sources.filter((s) => out.some((e) => e.source === s.id));
  const names = from.map((s) => s.label);
  // The button goes with what it shows: the keyboard goes on from the day it's
  // under, which stays where it was while the page's header grows above it. A
  // day longer than the screen shows its name again, for whoever pressed a key.
  const press = (e: MouseEvent<HTMLElement>) => {
    const card = e.currentTarget.closest<HTMLElement>("[data-day-card], [data-today-card]");
    const was = card?.getBoundingClientRect().top ?? 0;
    flushSync(() => show(from.map((s) => s.id)));
    if (!card) return;
    window.scrollBy(0, card.getBoundingClientRect().top - was);
    const heading = card.querySelector<HTMLElement>("[data-day-heading], [data-today-heading]");
    focusStill(heading);
    if (e.detail === 0) heading?.scrollIntoView({ block: "nearest" });
  };
  return (
    <p className={`flex flex-wrap items-center gap-x-3 text-sm text-ink-60 ${className}`}>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {listed ? `${out.length} more` : out.length === 1 ? "1 thing" : `${out.length} things`} from {names.length < 2 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`}, which{" "}
        {names.length === 1 ? "is" : "are"} switched off here.
      </span>
      <button type="button" onClick={press} className="font-medium text-ink-90 underline underline-offset-2 hover:text-ink-70 on-phone:min-h-11 pointer-coarse:min-h-11">
        Show {names.length === 1 ? "it" : "them"}
      </button>
    </p>
  );
}

// Give the focus to the first element matching `selector` that's on screen
// (until the page knows its screen it lays out a phone's views and a wider
// screen's), else the first at all.
export function focusFirst(selector: string, within: ParentNode = document): void {
  const all = [...within.querySelectorAll<HTMLElement>(selector)];
  (all.find((el) => el.getClientRects().length > 0) ?? all[0])?.focus();
}

// The day's list as its heading's focus is given it, without the jump a
// browser makes to what it focuses: it took the month's name away (#1476).
export function focusStill(el: HTMLElement | null | undefined): void {
  el?.focus({ preventScroll: true });
}

// A day's card onto the screen, where it's off it or under a phone's bottom
// bar: smoothly, unless motion is off, on the device or in the site's look,
// or it's to be there from the start (`at once`).
export function bringIntoView(card: HTMLElement, atOnce = false): void {
  const box = card.getBoundingClientRect();
  const bar = document.querySelector("[data-bottom-bar]")?.getBoundingClientRect().height ?? 0;
  if (box.top >= 0 && box.bottom <= window.innerHeight - bar) return;
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off";
  card.style.scrollMarginBottom = `${Math.max(0, bar + 12 - footPadding())}px`;
  card.scrollIntoView({ block: "nearest", behavior: atOnce ? "instant" : still ? "auto" : "smooth" });
}

// A temperature in the reader's units, from the site's.
export function useDegrees(): (value: number) => string {
  const { data, units } = useCalendar();
  const from = data.weather?.units ?? units;
  return (value) => `${Math.round(temperatureIn(value, from, units))}°`;
}

// A day's forecast, where the forecast reaches it: the sky and the high,
// and the low and the chance of rain where there's room.
export function DayForecast({ day, low = false, rain = false, className = "" }: { day: string; low?: boolean; rain?: boolean; className?: string }) {
  const { data } = useCalendar();
  const degrees = useDegrees();
  const w = data.weather?.days[day];
  if (!w) return null;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap tabular-nums ${className}`}>
      <span className="wx-icon" aria-hidden>
        {weatherCodeToIcon(w.code)}
      </span>
      <span className="sr-only">{weatherCodeLabel(w.code)}, high </span>
      <span className="text-ink-80">{degrees(w.max)}</span>
      {low && (
        <>
          <span className="sr-only">, low </span>
          <span className="text-ink-50">{degrees(w.min)}</span>
        </>
      )}
      {rain && w.precip !== null && (
        <>
          <span className="sr-only">, </span>
          <RainChance chance={w.precip} className="ms-1" />
        </>
      )}
    </span>
  );
}

// The moon on a day it's new, full or at a quarter: its glyph, named. Other
// days draw nothing here (the day's own panel names every day's moon).
// `named`: with its name in words, where there's room.
export function MoonMark({ day, size = 14, named = false }: { day: string; size?: number; named?: boolean }) {
  const { data } = useCalendar();
  const moon = data.moon[day];
  if (!moon || moon[0] % 2 !== 0) return null;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={named ? undefined : MOON_PHASES[moon[0]]}>
      <MoonGlyph phase={moon[0]} lit={moon[1]} southern={data.southern} size={size} />
      <span className={named ? "text-ink-60" : "sr-only"}>{MOON_PHASES[moon[0]]}</span>
    </span>
  );
}

// The sun's times on a day, by the clock of the place it rises and sets
// over, and that clock's name where it isn't the reader's (#1150), or not the
// place's own: "Chicago".
export function useSunTimes(): (day: string) => { rise: string; set: string; zone: string } | null {
  const { data, timezone, timeFormat } = useCalendar();
  return (day) => {
    const sun = data.sun[day];
    if (!sun || typeof sun === "string") return null;
    return { rise: clock(sun[0], data.placeZone, timeFormat), set: clock(sun[1], data.placeZone, timeFormat), zone: sunClock(data, timezone) };
  };
}

// How many of today's entries the header lists before it counts the rest,
// and which they are.
const TODAY_LISTED = 4;
export function useHeaderEntries(): CalendarEntry[] {
  const { byDay, today, now, timezone } = useCalendar();
  return headerEntries(byDay.get(today) ?? [], TODAY_LISTED, now, timezone);
}

// Where a view would list today again under the header that lists it: that
// it's up there, and whether the rest follow (#1150).
export function TodayAbove({ rest, className = "" }: { rest: number; className?: string }) {
  const above = useHeaderEntries().length;
  if (above === 0) return null;
  return (
    <p className={`text-sm text-ink-60 ${className}`} suppressHydrationWarning>
      {rest > 0
        ? `${above} of today's are at the top of the page; the rest:`
        : above === 1
          ? "One thing on today, at the top of the page."
          : `${above} things on today, at the top of the page.`}
    </p>
  );
}

// An entry on a row: its time on that day, its source's colour, and what it
// is. Pressed, it opens its details. `narrow`: in a column too slim for the
// time beside the title (a week's seven on a wide screen), the time goes
// over the title there, and its few words take two lines.
export function EntryRow({ entry, day, narrow = false }: { entry: CalendarEntry; day: string; narrow?: boolean }) {
  const { sources, timezone, timeFormat, now, open } = useCalendar();
  const source = sources.get(entry.source);
  const over = entryOver(entry, now, timezone);
  const time = entryTimeOn(entry, day, timezone, timeFormat);
  // A time is a number, in the theme's font for them (#824); "All day"
  // is words, and keeps the text's.
  const figures = /\d/.test(time) ? "tabular-nums" : "";
  // One that's over is set back a step, in inks that still read (#273):
  // fading the row whole took its smaller words under AA.
  const title = over ? "text-ink-60" : "text-ink-90";
  const small = over ? "text-ink-50" : "text-ink-60";
  return (
    <button
      type="button"
      onClick={() => open(entry)}
      className={`flex min-h-11 w-full items-stretch gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-fg/[0.06] ${narrow ? "lg:gap-2 lg:px-1 xl:px-2" : ""}`}
    >
      {/* Read out as one line: "3:00 PM, Dentist, High Street, Family". */}
      <span className="sr-only" suppressHydrationWarning>
        {time},{" "}
      </span>
      <span aria-hidden className={`w-[4.25rem] shrink-0 pt-0.5 text-xs ${figures} ${small} ${narrow ? "lg:hidden" : ""}`} suppressHydrationWarning>
        {time}
      </span>
      <span aria-hidden className={`w-1 shrink-0 rounded-full forced-color-adjust-none ${over ? "opacity-50" : ""}`} style={{ background: sourceColor(source) }} />
      <span className="min-w-0 flex-1">
        {narrow && (
          <span className={`hidden text-xs lg:block ${figures} ${small}`} aria-hidden suppressHydrationWarning>
            {time}
          </span>
        )}
        <span className={`block text-sm [overflow-wrap:anywhere] ${title}`}>{entry.title}</span>
        {(entry.detail || entry.where) && (
          <span className={`text-xs ${narrow ? "line-clamp-2 [overflow-wrap:anywhere]" : "block truncate"} ${over ? "text-ink-50" : "text-ink-55"}`}>
            <span className="sr-only">, </span>
            {[entry.detail, entry.where].filter(Boolean).join(" · ")}
          </span>
        )}
        <span className="sr-only">, {source?.label}</span>
      </span>
    </button>
  );
}

// A heading for a card's part, in the page's one small-heading style.
export function PartHeading({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h3 id={id} className="text-xs font-semibold tracking-[0.16em] text-ink-55 section-label">
      {children}
    </h3>
  );
}
