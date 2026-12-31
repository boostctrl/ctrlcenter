"use client";

import { useId } from "react";
import { dayLength, formatDay, missingWords, relativeDay } from "@/lib/calendar-page";
import { MOON_PHASES } from "@/lib/moon";
import { unitSymbol, weatherCodeLabel, weatherCodeToIcon } from "@/lib/weather";
import { SiteLink } from "@/components/SiteHref";
import MoonGlyph from "./MoonGlyph";
import SunGlyph from "./SunGlyph";
import { EntryRow, LeftOut, PartHeading, shownOnly, useCalendar, useDegrees, useHeaderEntries, useSunTimes } from "./parts";

// The page's header for today (#839): the date set large, what's on, and
// the sky over the site's place: the weather, the sun's rising and setting,
// and the moon. All of it is there with no calendar at all.
export default function TodayHeader({ onSeeToday }: { onSeeToday: () => void }) {
  const { data, byDay, today, units, hiding, weatherFor } = useCalendar();
  const degrees = useDegrees();
  const headingId = useId();
  const entries = byDay.get(today) ?? [];
  const listed = useHeaderEntries();
  const more = entries.length - listed.length;

  // With nothing on today, the next day something is, and the first of it.
  const nextDay = entries.length === 0 ? [...byDay.keys()].filter((d) => d > today).sort()[0] : undefined;
  const next = nextDay ? { day: nextDay, entry: byDay.get(nextDay)![0] } : undefined;

  // A calendar that couldn't be read, or hasn't answered, said here too:
  // today's list without it isn't the whole of today.
  const missing = missingWords(data.sources);
  const sun = data.sun[today];
  const times = useSunTimes()(today);
  const moon = data.moon[today];
  const weather = data.weather;
  const todayWeather = weather?.days[today];
  // The next full moon or new moon, whichever comes first.
  const nextMoon = data.nextMoons.full < data.nextMoons.new ? { name: "Full moon", at: data.nextMoons.full } : { name: "New moon", at: data.nextMoons.new };
  const nextMoonDay = new Intl.DateTimeFormat("en-US", { timeZone: data.placeZone, weekday: "long", month: "long", day: "numeric" }).format(new Date(nextMoon.at));

  return (
    // One column that keeps the page's width: left to itself it grew to its
    // longest line, the place's name, and took both cards past a phone's
    // edge instead of cutting the name short.
    <section aria-labelledby={headingId} className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <div data-today-card className="glass-card relative overflow-hidden p-6 lg:col-span-2">
        {/* A wash of the theme's accent behind the date, as the weather
            page's hero has behind the temperature. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(90% 120% at 0% 0%, color-mix(in srgb, var(--accent-from) 18%, transparent), transparent 62%)" }}
        />
        <div className="relative flex flex-col gap-6 md:flex-row md:gap-10">
          {/* Said as a date; drawn as a weekday over its month and a large
              numeral, "December 17" as the rest of the page writes a date,
              and the year under them. */}
          <h2 id={headingId} data-today-heading tabIndex={-1} className="shrink-0" aria-label={formatDay(today, { weekday: "long", month: "long", day: "numeric", year: "numeric" })} suppressHydrationWarning>
            <time dateTime={today} className="flex flex-col" suppressHydrationWarning>
              <span className="type-heading text-lg font-medium text-ink-70" suppressHydrationWarning>
                {formatDay(today, { weekday: "long" })}
              </span>
              {/* The numeral goes under its month where they don't fit
                  side by side: a 320px phone with large text or a wide
                  font, where it ran past the card (#824, #1267). */}
              <span className="flex flex-wrap items-baseline gap-x-3">
                <span className="type-heading text-2xl leading-tight font-semibold" suppressHydrationWarning>
                  {formatDay(today, { month: "long" })}
                </span>
                <span className="type-heading text-7xl leading-none font-bold tracking-tight tabular-nums sm:text-8xl" suppressHydrationWarning>
                  {Number(today.slice(8))}
                </span>
              </span>
              <span className="text-base text-ink-55" suppressHydrationWarning>
                {today.slice(0, 4)}
              </span>
            </time>
          </h2>

          <div className="min-w-0 flex-1 md:border-l md:border-fg/10 md:pl-8">
            <PartHeading>On today</PartHeading>
            {missing && <p role="status" className="mt-2 text-sm text-ink-70">{missing}</p>}
            {entries.length > 0 ? (
              <>
                <ul className="-mx-2 mt-2 flex flex-col">
                  {listed.map((e) => (
                    <li key={e.id}>
                      <EntryRow entry={e} day={today} />
                    </li>
                  ))}
                </ul>
                {more > 0 && (
                  <button
                    type="button"
                    onClick={onSeeToday}
                    className="mt-1 -ml-2 flex min-h-11 items-center rounded-lg px-2 text-sm text-ink-60 underline underline-offset-2 hover:text-ink-90 md:min-h-0 md:py-1"
                  >
                    {more === 1 ? "And 1 more today" : `And ${more} more today`}
                  </button>
                )}
              </>
            ) : (
              <div className="mt-3 flex flex-col gap-1 text-sm">
                <p className="text-ink-70">Nothing on today{shownOnly(hiding)}.</p>
                {next && (
                  <p className="text-ink-55" suppressHydrationWarning>
                    Next: <span className="text-ink-80">{next.entry.title}</span>, {relativeDay(next.day, today) === "Tomorrow" ? "tomorrow" : formatDay(next.day)}
                  </p>
                )}
              </div>
            )}
            <LeftOut day={today} listed={entries.length > 0} className="mt-3" />
          </div>
        </div>
      </div>

      <div className="glass-card flex flex-col divide-y divide-fg/10 px-5 py-2">
        {weather?.now && (
          <SiteLink href="/weather" className="group flex min-h-11 items-center gap-4 py-3">
            <span className="wx-icon text-4xl leading-none" aria-hidden>
              {weatherCodeToIcon(weather.now.code, weather.now.isDay)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-2xl leading-tight font-semibold tabular-nums">
                {degrees(weather.now.temperature).replace("°", unitSymbol(units))}
              </span>
              <span className="block text-sm text-ink-60">
                {weatherCodeLabel(weather.now.code)}
                {todayWeather && (
                  <>
                    , <span className="sr-only">high </span>
                    {degrees(todayWeather.max)} / <span className="sr-only">low </span>
                    {degrees(todayWeather.min)}
                  </>
                )}
              </span>
              {weatherFor && <span className="block truncate text-xs text-ink-55">{weatherFor}</span>}
            </span>
            <span className="text-xs text-ink-60 underline underline-offset-2 group-hover:text-ink-90">Forecast</span>
          </SiteLink>
        )}

        <div className="flex items-center gap-4 py-3">
          <SunGlyph />
          <div className="min-w-0 flex-1 text-sm">
            {times ? (
              // Each keeps its line: a narrow card wrapped "PM" by itself.
              // The times are numbers, in the theme's font for them, as
              // they are in the day's panel (#824); their names are words.
              <p className="flex flex-wrap gap-x-4 even-figures">
                <span className="whitespace-nowrap">
                  <span className="text-ink-55">Sunrise</span> <span className="font-medium tabular-nums">{times.rise}</span>
                </span>{" "}
                <span className="whitespace-nowrap">
                  <span className="text-ink-55">Sunset</span> <span className="font-medium tabular-nums">{times.set}</span>
                </span>
              </p>
            ) : null}
            {sun && <p className="text-ink-60">{typeof sun === "string" ? dayLength(sun) : `${dayLength(sun)} of daylight`}</p>}
            {(data.place || times?.zone || weatherFor) && (
              <p className="truncate text-xs text-ink-55" suppressHydrationWarning>
                {/* Beside a forecast for the reader's own place, the sun's
                    says where it is even with no name to give (#1476). */}
                {[data.place === times?.zone ? "" : data.place || (weatherFor ? "The site's location" : ""), times?.zone && `${times.zone} time`].filter(Boolean).join(", ")}
              </p>
            )}
          </div>
        </div>

        {moon && (
          <div className="flex items-center gap-4 py-3">
            <MoonGlyph phase={moon[0]} lit={moon[1]} southern={data.southern} size={36} />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">
                {MOON_PHASES[moon[0]]}
                <span className="font-normal text-ink-55">, {moon[1]}% lit</span>
              </p>
              <p className="text-ink-60">
                {nextMoon.name} on {nextMoonDay}
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
