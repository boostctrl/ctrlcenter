"use client";

import { useId } from "react";
import { dayLength, formatDay, missingWords, relativeDay } from "@/lib/calendar-page";
import { MOON_PHASES } from "@/lib/moon";
import { unitSymbol, weatherCodeLabel, weatherCodeToIcon } from "@/lib/weather";
import { SiteLink } from "@/components/SiteHref";
import MoonGlyph from "./MoonGlyph";
import { EntryRow, PartHeading, shownOnly, sunTimes, useCalendar, useDegrees } from "./parts";

// How many of today's entries the header lists before it counts the rest.
export const TODAY_LISTED = 4;

// The page's header for today (#839): the date set large, what's on, and
// the sky over the site's place: the weather, the sun's rising and setting,
// and the moon. All of it is there with no calendar at all.
export default function TodayHeader({ onSeeToday }: { onSeeToday: () => void }) {
  const { data, byDay, today, units, hiding } = useCalendar();
  const degrees = useDegrees();
  const headingId = useId();
  const entries = byDay.get(today) ?? [];
  const listed = entries.slice(0, TODAY_LISTED);
  const more = entries.length - listed.length;

  // With nothing on today, the next day something is, and the first of it.
  const nextDay = entries.length === 0 ? [...byDay.keys()].filter((d) => d > today).sort()[0] : undefined;
  const next = nextDay ? { day: nextDay, entry: byDay.get(nextDay)![0] } : undefined;

  // A calendar that couldn't be read, or hasn't answered, said here too:
  // today's list without it isn't the whole of today.
  const missing = missingWords(data.sources);
  const sun = data.sun[today];
  const times = sunTimes(data, today);
  const moon = data.moon[today];
  const weather = data.weather;
  const todayWeather = weather?.days[today];
  // The next full moon or new moon, whichever comes first.
  const nextMoon = data.nextMoons.full < data.nextMoons.new ? { name: "Full moon", at: data.nextMoons.full } : { name: "New moon", at: data.nextMoons.new };
  const nextMoonDay = new Intl.DateTimeFormat("en-US", { timeZone: data.placeZone, weekday: "long", month: "long", day: "numeric" }).format(new Date(nextMoon.at));

  return (
    <section aria-labelledby={headingId} className="grid gap-4 lg:grid-cols-3">
      <div className="glass-card relative overflow-hidden p-6 lg:col-span-2">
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
          <h2 id={headingId} className="shrink-0" aria-label={formatDay(today, { weekday: "long", month: "long", day: "numeric", year: "numeric" })} suppressHydrationWarning>
            <time dateTime={today} className="flex flex-col" suppressHydrationWarning>
              <span className="text-lg font-medium text-ink-70" suppressHydrationWarning>
                {formatDay(today, { weekday: "long" })}
              </span>
              <span className="flex items-baseline gap-3">
                <span className="text-2xl leading-tight font-semibold" suppressHydrationWarning>
                  {formatDay(today, { month: "long" })}
                </span>
                <span className="text-7xl leading-none font-bold tracking-tight tabular-nums sm:text-8xl" suppressHydrationWarning>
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
            {missing && <p className="mt-2 text-sm text-ink-70">{missing}</p>}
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
                    className="mt-1 flex min-h-11 items-center rounded-lg px-2 text-sm text-ink-60 underline underline-offset-2 hover:text-ink-90 md:min-h-0 md:py-1"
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
            </span>
            <span className="text-xs text-ink-60 underline underline-offset-2 group-hover:text-ink-90">Forecast</span>
          </SiteLink>
        )}

        <div className="flex items-center gap-4 py-3">
          <SunGlyph />
          <div className="min-w-0 flex-1 text-sm">
            {times ? (
              <p className="tabular-nums">
                <span className="text-ink-55">Sunrise</span> <span className="font-medium">{times.rise}</span>
                <span className="mx-2 text-ink-40" aria-hidden>
                  /
                </span>
                <span className="text-ink-55">Sunset</span> <span className="font-medium">{times.set}</span>
              </p>
            ) : null}
            {sun && <p className="text-ink-60">{typeof sun === "string" ? dayLength(sun) : `${dayLength(sun)} of daylight`}</p>}
            {data.place && <p className="truncate text-xs text-ink-55">{data.place}</p>}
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

// The sun over a horizon, drawn in the theme's accent.
function SunGlyph() {
  return (
    <svg viewBox="0 0 36 36" width="36" height="36" className="shrink-0" aria-hidden fill="none" stroke="var(--scene-from)" strokeWidth="2" strokeLinecap="round">
      <path d="M9 25a9 9 0 0 1 18 0" />
      <path d="M3 25h30M18 6v4M6.5 11.5l2.8 2.8M29.5 11.5l-2.8 2.8M9 30h18" />
    </svg>
  );
}
