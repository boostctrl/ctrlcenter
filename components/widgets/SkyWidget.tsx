"use client";

import MoonGlyph from "../calendar/MoonGlyph";
import SunGlyph from "../calendar/SunGlyph";
import { useLocalePrefs } from "../PrefsProvider";
import SectionTitle from "../SectionTitle";
import { SiteLink } from "../SiteHref";
import CardScroll from "./CardScroll";
import { useMinute } from "../useMinute";
import DayChip from "./DayChip";
import { clock, dayLength } from "@/lib/calendar-page";
import { dayKeyAt } from "@/lib/calendar";
import type { TimeFormat } from "@/lib/datetime";
import { MOON_PHASES } from "@/lib/moon";
import { holidaysAhead, nextMoonWords, skyShown, skyTitle, skyWhere, type SkyData } from "@/lib/sky";
import type { SkyPart } from "@/lib/schema";

// A card for the sky and the days (#1229): sunrise, sunset and the day's
// length, the moon, and the next public holidays. The day is the reader's
// and the sun's times are by the clock of the site's place, as on the
// calendar page.
//
// It's laid out by the card's own width: one under another, then the holidays
// beside the sun and the moon, then all three side by side.
export default function SkyWidget({
  sky,
  parts,
  title,
  initialNow,
  pageOpen = true,
  showTitle = true,
}: {
  sky: SkyData;
  parts: readonly SkyPart[];
  title: string;
  // The server's request instant (ISO), for the first render's day.
  initialNow: string;
  // Whether the calendar page is theirs to open (#1183).
  pageOpen?: boolean;
  showTitle?: boolean;
}) {
  const { timezone, timeFormat, location } = useLocalePrefs();
  const today = dayKeyAt(useMinute(Date.parse(initialNow)), timezone);
  const shown = skyShown(sky, parts);
  // The weather beside it can be of a place of the reader's own.
  const place = sky.place || (location.isDefault ? "" : "The site's location");
  const has = (part: SkyPart) => shown.includes(part);
  const both = has("sun") && has("moon");
  const above = has("sun") || has("moon");
  const holidays = has("holidays") ? holidaysAhead(sky.holidays, today) : [];
  return (
    <section>
      {showTitle && (
        <SectionTitle
          action={
            pageOpen && <SiteLink
              href="/calendar"
              className="inline-flex shrink-0 items-center text-xs text-ink-45 transition-colors hover:text-ink-80 on-phone:min-h-11 on-phone:text-sm off-phone:pointer-coarse:-my-3.5 off-phone:pointer-coarse:min-h-11"
            >
              View calendar
            </SiteLink>
          }
        >
          {title.trim() || skyTitle(shown)}
        </SectionTitle>
      )}
      <div className="glass-card @container flex flex-col p-6">
        <CardScroll className="flex flex-col">
          {/* Fills a card made taller than it needs, in the middle of it. */}
          <div
            className={`grid shrink-0 grow content-center items-center gap-5 @min-[34rem]:gap-x-8 ${
              above && holidays.length > 0 ? `@min-[34rem]:grid-cols-2 ${both ? "@min-[56rem]:grid-cols-3" : ""}` : ""
            }`}
          >
            {above && (
              <div className={`grid items-center gap-5 ${both ? (holidays.length > 0 ? "@min-[56rem]:col-span-2 @min-[56rem]:grid-cols-2 @min-[56rem]:gap-x-8" : "@min-[34rem]:grid-cols-2 @min-[34rem]:gap-x-8") : ""}`}>
                {has("sun") && <Sun sky={{ ...sky, place }} today={today} timezone={timezone} timeFormat={timeFormat} />}
                {has("moon") && <Moon sky={sky} today={today} />}
              </div>
            )}
            {holidays.length > 0 && (
              <ul aria-label="Public holidays" className={`divide-y divide-fg/10 ${above ? "border-t border-fg/10 pt-3 @min-[34rem]:border-t-0 @min-[34rem]:border-l @min-[34rem]:pt-0 @min-[34rem]:pl-8" : ""}`}>
                {/* The chip goes under the name where there's no room beside it. */}
                {holidays.map((h) => (
                  <li key={`${h.date}-${h.name}`} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0 @max-[13rem]:flex-col @max-[13rem]:items-start @max-[13rem]:gap-1">
                    <div className="min-w-0">
                      <p className="text-sm [overflow-wrap:anywhere] text-ink-90">{h.name}</p>
                      <p className="text-xs text-ink-55">{h.when}</p>
                    </div>
                    <DayChip days={h.days} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardScroll>
      </div>
    </section>
  );
}

function Sun({ sky, today, timezone, timeFormat }: { sky: SkyData; today: string; timezone: string; timeFormat: TimeFormat }) {
  const sun = sky.sun[today];
  if (!sun) return null;
  const where = skyWhere(sky, timezone, typeof sun !== "string");
  return (
    <div className="flex min-w-0 items-center gap-4 @max-[13rem]:gap-3">
      <SunGlyph className="@max-[11rem]:hidden" />
      <div className="min-w-0 flex-1">
        {typeof sun === "string" ? (
          <p className="text-sm font-medium text-ink-90">{dayLength(sun)}</p>
        ) : (
          <>
            <dl className="flex flex-wrap gap-x-6 gap-y-1">
              {(["Sunrise", "Sunset"] as const).map((name, i) => (
                <div key={name} className="flex flex-col">
                  <dt className="text-xs text-ink-60">{name}</dt>
                  <dd className="text-lg leading-tight font-semibold whitespace-nowrap tabular-nums">{clock(sun[i], sky.placeZone, timeFormat)}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-1 text-xs text-ink-60">{dayLength(sun)} of daylight</p>
          </>
        )}
        {where && (
          <p className="truncate text-xs text-ink-55" title={where}>
            {where}
          </p>
        )}
      </div>
    </div>
  );
}

function Moon({ sky, today }: { sky: SkyData; today: string }) {
  const moon = sky.moon[today];
  if (!moon) return null;
  const next = nextMoonWords(sky.moons, today, sky.placeZone);
  return (
    <div className="flex min-w-0 items-center gap-4 @max-[13rem]:gap-3">
      <MoonGlyph phase={moon[0]} lit={moon[1]} southern={sky.southern} size={36} className="@max-[11rem]:hidden" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink-90">
          {MOON_PHASES[moon[0]]}
          <span className="font-normal text-ink-60">
            , <span className="whitespace-nowrap">{moon[1]}% lit</span>
          </span>
        </p>
        {next && <p className="text-xs text-ink-60">{next}</p>}
      </div>
    </div>
  );
}
