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
import { SKY_HOLIDAYS, SKY_HOLIDAYS_MOST, holidaysAhead, nextMoonWords, skyShown, skyTitle, skyWhere, type SkyData } from "@/lib/sky";
import type { SkyPart } from "@/lib/schema";

// A card for the sky and the days (#1229): sunrise, sunset and the day's
// length, the moon, and the next public holidays. The day is the reader's
// and the sun's times are by the clock of the site's place, as on the
// calendar page.
//
// It's laid out by the card's own width: one under another, then the holidays
// beside the sun and the moon, then all three side by side.
//
// Given a height on a large screen it lists as many holidays as there's room
// for (#1261), where it only gained empty space: a fourth to a sixth, each from
// the height it's whole at, beside the sun and the moon or on its own, and
// under them.
const MORE_BESIDE = [
  "[@container_(min-width:34rem)_and_(min-height:12.5rem)]:flex",
  "[@container_(min-width:34rem)_and_(min-height:16rem)]:flex",
  "[@container_(min-width:34rem)_and_(min-height:19rem)]:flex",
];
const MORE_ALONE = ["[@container_(min-height:12.5rem)]:flex", "[@container_(min-height:16rem)]:flex", "[@container_(min-height:19rem)]:flex"];
const MORE_UNDER = ["[@container_(min-height:23.5rem)]:flex", "[@container_(min-height:27rem)]:flex", "[@container_(min-height:30rem)]:flex"];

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
  const holidays = has("holidays") ? holidaysAhead(sky.holidays, today, SKY_HOLIDAYS_MOST) : [];
  const more = (i: number) => (i < SKY_HOLIDAYS ? "flex" : `hidden ${above ? `${MORE_BESIDE[i - SKY_HOLIDAYS]} ${MORE_UNDER[i - SKY_HOLIDAYS]}` : MORE_ALONE[i - SKY_HOLIDAYS]}`);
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
      <div className="glass-card @container flex flex-col p-6 off-tablet:in-[.widget-sized]:[container-type:size]">
        <CardScroll className="flex flex-col">
          {/* Fills a card made taller than it needs, in the middle of it. */}
          <div
            className={`grid shrink-0 grow content-center items-center gap-5 @min-[34rem]:gap-x-8 ${
              above && holidays.length > 0 ? `@min-[34rem]:grid-cols-2 ${both ? "@min-[56rem]:grid-cols-3" : ""}` : ""
            }`}
          >
            {above && (
              // Wide enough for all three, each is larger, in the middle of its
              // own room (#1261): the sun and the moon were small at one end.
              <div data-rows className={`grid items-center gap-5 @min-[56rem]:justify-items-center ${both ? (holidays.length > 0 ? "@min-[56rem]:col-span-2 @min-[56rem]:grid-cols-2 @min-[56rem]:gap-x-8" : "@min-[34rem]:grid-cols-2 @min-[34rem]:gap-x-8") : ""}`}>
                {has("sun") && <Sun sky={{ ...sky, place }} today={today} timezone={timezone} timeFormat={timeFormat} />}
                {has("moon") && <Moon sky={sky} today={today} />}
              </div>
            )}
            {holidays.length > 0 && (
              <ul data-rows aria-label="Public holidays" className={above ? "border-t border-fg/10 pt-3 @min-[34rem]:border-t-0 @min-[34rem]:border-l @min-[34rem]:pt-0 @min-[34rem]:pl-8" : undefined}>
                {/* The chip goes under the name where there's no room beside it. */}
                {holidays.map((h, i) => (
                  <li key={`${h.date}-${h.name}`} className={`${more(i)} items-center justify-between gap-3 not-first:mt-2 not-first:border-t not-first:border-fg/10 not-first:pt-2 @max-[13rem]:flex-col @max-[13rem]:items-start @max-[13rem]:gap-1`}>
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
      <SunGlyph className="@max-[11rem]:hidden @min-[56rem]:size-14" />
      <div className="min-w-0 flex-1">
        {typeof sun === "string" ? (
          <p className="text-sm font-medium text-ink-90 @min-[56rem]:text-lg">{dayLength(sun)}</p>
        ) : (
          <>
            <dl className="flex flex-wrap gap-x-6 gap-y-1">
              {(["Sunrise", "Sunset"] as const).map((name, i) => (
                <div key={name} className="flex flex-col">
                  <dt className="text-xs text-ink-60 @min-[56rem]:text-sm">{name}</dt>
                  <dd className="text-lg leading-tight font-semibold whitespace-nowrap tabular-nums @min-[56rem]:text-2xl">{clock(sun[i], sky.placeZone, timeFormat)}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-1 text-xs text-ink-60 @min-[56rem]:text-sm">{dayLength(sun)} of daylight</p>
          </>
        )}
        {where && (
          <p className="truncate text-xs text-ink-55 @min-[56rem]:text-sm" title={where}>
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
      <MoonGlyph phase={moon[0]} lit={moon[1]} southern={sky.southern} size={36} className="@max-[11rem]:hidden @min-[56rem]:size-14" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink-90 @min-[56rem]:text-lg">
          {MOON_PHASES[moon[0]]}
          <span className="font-normal text-ink-60">
            , <span className="whitespace-nowrap">{moon[1]}% lit</span>
          </span>
        </p>
        {next && <p className="text-xs text-ink-60 @min-[56rem]:text-sm">{next}</p>}
      </div>
    </div>
  );
}
