"use client";

import { SiteLink } from "../SiteHref";
import { Loading } from "../kit/states";
import CardScroll from "./CardScroll";
import Rain from "../RainChance";
import { useCardForecast } from "../useLiveWeather";
import { useMinute } from "../useMinute";
import { useLocalePrefs } from "../PrefsProvider";
import { formatInZone } from "@/lib/datetime";
import {
  cardForecastAt,
  clockThere,
  hourLabel,
  placeLine,
  placeName,
  readingFrom,
  unitSymbol,
  weatherCodeLabel,
  weatherCodeToIcon,
  type CardDay,
  type CardForecast,
  type HourPoint,
} from "@/lib/weather";
import type { InstanceOf } from "@/lib/schema";

// A weather card (#1226): the weather now, with today's high and low, and
// under it the next hours or the days from today, as it's set: the days have
// today's high and low then (#1252). All of it is
// the forecast the /weather page shows, which the card opens. Each weather
// card refetches it every ten minutes, those for one place together.
//
// It's laid out by the card's own width. From 42rem, where a calendar's card
// goes wide too, it has the hours and the days, whichever is chosen: six hours beside the days, and both beside the
// weather now from 64rem; twelve over the days, and beside them from 64rem.
export default function WeatherWidget({
  initial,
  initialNow,
  show,
  hours,
  days,
}: {
  initial: CardForecast | null;
  // The server's request instant (ISO), for the first render's clock.
  initialNow: string;
} & Pick<InstanceOf<"weather">, "show" | "hours" | "days">) {
  const { forecast: read, waiting, failed, location, units } = useCardForecast(initial);
  // What's past by the place's clock goes, on a board left open too.
  const now = useMinute(Date.parse(initialNow));
  const { timezone, timeFormat } = useLocalePrefs();
  const own = read && cardForecastAt(read, now);
  // How old it is, where a newer one couldn't be had.
  const from = own && failed ? readingFrom(read, now, timeFormat) : null;
  // Until it's come, its room: the rest of the board stays where it is.
  const forecast = own ?? (waiting && cardForecastAt(waiting, now));
  const unseen = own ? "" : "invisible";
  const place = placeName(location);
  const ahead = forecast && show !== "now";
  // Whose clock the hours are by, where it isn't the reader's.
  const there = ahead ? clockThere(now, forecast.utcOffsetSeconds, timezone, timeFormat) : null;
  const six = hours === 6;
  // One of the two where there's no room for both.
  const only = (kind: "hours" | "days") => (show === kind ? "" : "hidden @min-[42rem]:block");

  return (
    // A section and its card, which scrolls at a height it's been given
    // (.widget-sized); what's in it fills one taller than it needs.
    <section>
      <div className="glass-card @container flex w-full flex-col [--scroll-pad:0px]">
        <CardScroll className="flex flex-col">
          <div className={`card-part relative flex shrink-0 grow flex-col justify-center gap-4 px-4 pt-3 pb-4 @min-[22rem]:px-5 ${ahead && six ? "@min-[64rem]:grid @min-[64rem]:grid-cols-[minmax(17rem,1fr)_minmax(0,3fr)] @min-[64rem]:content-center @min-[64rem]:items-center @min-[64rem]:gap-6" : ""}`}>
            {/* The link covers the card, so the whole of it opens the page, and
                is named by the weather now alone. */}
            <SiteLink
              href="/weather"
              title="View forecast"
              className="card-wash flex flex-col gap-2 outline-none after:absolute after:inset-0 after:rounded-[var(--surface-radius)] after:transition-colors hover:after:bg-fg/[0.03] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-[color:var(--scene-from)]"
            >
              {(place || there) && (
                <span className="flex max-w-full min-w-0 items-center gap-1 text-xs leading-4 tracking-wide text-ink-50" title={placeLine(location) || undefined}>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="flex-none" aria-hidden>
                    <path d="M12 21.5s7-6 7-11.5a7 7 0 1 0-14 0c0 5.5 7 11.5 7 11.5zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" />
                  </svg>
                  {place && <span className="min-w-0 truncate">{place}</span>}
                  {there && (
                    <span className={`flex-none whitespace-nowrap tabular-nums ${unseen}`}>
                      {place && "· "}
                      {there} there
                    </span>
                  )}
                </span>
              )}
              {forecast ? (
                <span className="relative block">
                  {!own && <Loading what="the weather" live={false} rows={2} className="absolute inset-0" />}
                  <Now {...forecast.current} today={show === "days" ? undefined : forecast.daily[0]} daysWide={Boolean(ahead)} unit={unitSymbol(units)} beside={Boolean(ahead) && six} from={from} className={unseen} />
                </span>
              ) : (
                <span className="flex min-h-11 flex-col justify-center text-sm text-ink-60">
                  {failed || read ? "Couldn't load the weather." : <Loading what="the weather" live={false} rows={2} />}
                </span>
              )}
            </SiteLink>
            {ahead && (
              <div className={`flex flex-col gap-3 border-t border-fg/10 pt-3 ${unseen} ${six ? SIX : TWELVE}`}>
                {/* A list's name, not a landmark's: a board can have several. */}
                <div className={`@container ${only("hours")}`}>
                  <ul aria-label="Next hours" className={`grid gap-y-3 ${HOUR_COLS[hours]}`}>
                    {/* The first is this hour, which the weather now stands for. */}
                    {forecast.hourly.slice(1, 1 + hours).map((h) => (
                      <Hour key={h.time} {...h} />
                    ))}
                  </ul>
                </div>
                <div className={`@container border-fg/10 ${only("days")} ${six ? SIX_DAYS : TWELVE_DAYS}`}>
                  <ul aria-label="Days from today" className={`grid gap-y-1.5 ${days === 7 ? "@min-[16.5rem]:grid-cols-7" : days === 5 ? "@min-[14.5rem]:grid-cols-5" : "@min-[14.5rem]:grid-cols-3"}`}>
                    {forecast.daily.slice(0, days).map((d, i) => (
                      <Day key={d.date} {...d} today={i === 0} tight={days === 7} />
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        </CardScroll>
      </div>
    </section>
  );
}

// Where the hours and the days go, and the line between them. Complete class
// strings here and below, so Tailwind's extractor keeps them.
const SIX = "@min-[42rem]:grid @min-[42rem]:grid-cols-2 @min-[42rem]:gap-5 @min-[64rem]:border-t-0 @min-[64rem]:border-l @min-[64rem]:pt-0 @min-[64rem]:pl-5";
const SIX_DAYS = "@min-[42rem]:border-l @min-[42rem]:pl-5";
const TWELVE = "@min-[64rem]:grid @min-[64rem]:grid-cols-[2fr_1fr] @min-[64rem]:gap-5";
const TWELVE_DAYS = "@min-[42rem]:border-t @min-[42rem]:pt-3 @min-[64rem]:border-t-0 @min-[64rem]:border-l @min-[64rem]:pt-0 @min-[64rem]:pl-5";
// How many across, by the room the row itself has.
const HOUR_COLS: Record<6 | 12, string> = {
  6: "grid-cols-2 @min-[8rem]:grid-cols-3 @min-[14.5rem]:grid-cols-6",
  12: "grid-cols-2 @min-[8rem]:grid-cols-3 @min-[14.5rem]:grid-cols-6 @min-[34rem]:grid-cols-12",
};

function Now({ temperature, humidity, code, isDay, feelsLike, today, daysWide, unit, beside, from, className }: CardForecast["current"] & { today?: CardDay; daysWide: boolean; unit: string; beside: boolean; from: string | null; className: string }) {
  return (
    <span className={`flex flex-col gap-x-2 gap-y-2 @min-[16rem]:flex-row @min-[16rem]:items-center @min-[16rem]:justify-between ${className}`}>
      {/* Closer on a card just wide enough, for 104°F beside its high and low. */}
      <span className="flex min-w-0 items-center gap-3 @max-[18.5rem]:gap-2">
        <span className="wx-icon text-4xl @max-[18.5rem]:text-3xl" aria-hidden>
          {weatherCodeToIcon(code, isDay)}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="card-lead text-2xl leading-tight font-semibold tabular-nums">
            {Math.round(temperature)}
            {unit}
          </span>
          <span className="text-xs text-ink-70">{weatherCodeLabel(code)}</span>
        </span>
      </span>
      {/* In a line where it's wide, but for beside what's ahead. */}
      <span
        className={`flex flex-none flex-col text-xs text-ink-60 even-figures @min-[16rem]:text-right @min-[42rem]:flex-row @min-[42rem]:gap-8 @min-[42rem]:text-sm ${
          beside ? "@min-[64rem]:flex-col @min-[64rem]:gap-0 @min-[64rem]:text-xs" : ""
        }`}
      >
        {today && (
          <span className={daysWide ? "@min-[42rem]:hidden" : ""}>
            High {Math.round(today.max)}° · Low {Math.round(today.min)}°
          </span>
        )}
        {feelsLike !== null && <span>Feels like {Math.round(feelsLike)}°</span>}
        {humidity !== null && <span>{Math.round(humidity)}% humidity</span>}
        {/* In the place of those two, which a forecast hasn't. */}
        {from && <span className="max-w-36">Forecast from {from}</span>}
      </span>
    </span>
  );
}

function Hour({ time, temperature, code, isDay, precipProbability }: HourPoint) {
  const { timeFormat } = useLocalePrefs();
  const label = hourLabel(time, timeFormat);
  // Midnight has the name of the day it starts, as those after it are
  // tomorrow's (#1252: "11 PM", "12 AM", "1 AM", with nothing between).
  const midnight = time.slice(11, 13) === "00";
  const day = (weekday: "short" | "long") => formatInZone(new Date(`${time.slice(0, 10)}T12:00:00Z`), "UTC", { weekday });
  return (
    <li className="flex flex-col items-center gap-1 text-center">
      {midnight ? (
        <span className="text-xs whitespace-nowrap text-ink-90" title={`${label} on ${day("long")}`}>
          <span aria-hidden>{day("short")}</span>
          <span className="sr-only">
            {label} on {day("long")}
          </span>
        </span>
      ) : (
        <span className="text-xs whitespace-nowrap text-ink-60">{label}</span>
      )}
      <span className="wx-icon text-xl leading-7" aria-hidden>
        {weatherCodeToIcon(code, isDay)}
      </span>
      <span className="sr-only">{weatherCodeLabel(code)}</span>
      <span className="text-sm font-medium tabular-nums">{Math.round(temperature)}°</span>
      {precipProbability > 0 && (
        // Smaller where six share a narrow row: "100%" ran into the next.
        // Each size under a variant, with the theme's text size written in
        // (#824): a bare `text-[11px]` is restated in app/globals.css over
        // any variant's.
        <Rain chance={precipProbability} className="@max-[17rem]:gap-px @max-[17rem]:text-[length:calc(10px*var(--text-grow))] @min-[17rem]:text-[length:calc(11px*var(--text-grow))]" drop="size-[9px] @max-[17rem]:size-[7px]" />
      )}
    </li>
  );
}

// A line of its own on a narrow card, else a column: seven need more room.
function Day({ date, code, max, min, precipProbabilityMax: rain, today, tight }: CardDay & { today: boolean; tight: boolean }) {
  const column = tight ? "@min-[16.5rem]:flex-col @min-[16.5rem]:gap-1 @min-[16.5rem]:text-center" : "@min-[14.5rem]:flex-col @min-[14.5rem]:gap-1 @min-[14.5rem]:text-center";
  return (
    <li className={`flex flex-wrap items-center gap-x-2 @min-[8rem]:flex-nowrap ${column}`}>
      {/* The day and its rain: the one over the other in a line, so the line
          is no wider, and at the column's head and foot in a column. */}
      <span className={`flex w-full grow items-center justify-between gap-x-2 @min-[8rem]:w-auto @min-[8rem]:flex-col @min-[8rem]:items-start ${tight ? "@min-[16.5rem]:contents" : "@min-[14.5rem]:contents"}`}>
        <span className={`text-xs whitespace-nowrap ${today ? "text-ink-90" : "text-ink-60"}`}>
          {today ? "Today" : formatInZone(new Date(`${date}T12:00:00Z`), "UTC", { weekday: "short" })}
        </span>
        {/* Smaller where seven share a narrow row, as the hours' is. */}
        {rain !== null && (
          <Rain
            chance={rain}
            className={
              tight
                ? "@max-[20rem]:gap-px @max-[20rem]:text-[length:calc(10px*var(--text-grow))] @min-[16.5rem]:order-last @min-[20rem]:text-[length:calc(11px*var(--text-grow))]"
                : "text-[length:calc(11px*var(--text-grow))] @min-[14.5rem]:order-last"
            }
            drop={tight ? "size-[9px] @max-[20rem]:size-[7px]" : undefined}
          />
        )}
      </span>
      <span className="wx-icon text-xl leading-7" aria-hidden>
        {weatherCodeToIcon(code)}
      </span>
      <span className="sr-only">{weatherCodeLabel(code)}</span>
      <span className="text-sm font-medium tabular-nums">
        <span className="sr-only">High </span>
        {Math.round(max)}°
      </span>
      <span className="text-xs tabular-nums text-ink-55">
        <span className="sr-only">Low </span>
        {Math.round(min)}°
      </span>
    </li>
  );
}
