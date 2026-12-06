"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import Icon from "./Icon";
import { useFavorites, useLocalePrefs } from "./PrefsProvider";
import { useActiveIncidents, useStatuses } from "./StatusProvider";
import { useLiveWeather } from "./useLiveWeather";
import {
  AMBIENT_FAVORITES,
  ambientComingUp,
  ambientWeek,
  inDays,
  ringArcs,
  ringCounts,
  type AmbientData,
} from "@/lib/ambient";
import { formatInZone, isValidTimeZone } from "@/lib/datetime";
import { isOutage, statusMessage } from "@/lib/status";
import { placeName, unitSymbol, weatherCodeLabel, weatherCodeToIcon } from "@/lib/weather";
import { boardApps, type AppItem } from "@/lib/schema";

// A kiosk's ambient view (#649): the board on a wall tablet, read from across
// a room, in place of its own layout. A large clock and the weather, a status
// ring, this week and what's coming up, and the board's favorites, large,
// each where the board has it (lib/ambient.ts). Sizes follow the screen's
// shorter side, so a tablet either way round fills the same. Kiosk wraps it:
// the pointer hides, the screen stays on, it drifts and dims at night.

// The clock's minute: the server's at first, so the first render matches
// it; then the tablet's own, on the minute.
function useMinute(initial: number): number {
  const [now, setNow] = useState(initial);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(Date.now());
      timer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    };
    tick();
    return () => clearTimeout(timer);
  }, []);
  return now;
}

// "10:42" and "AM", apart, so the hour can be large and the period small.
function clockParts(now: number, tz: string): { time: string; period: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: isValidTimeZone(tz) ? tz : "UTC",
  }).formatToParts(new Date(now));
  return {
    time: parts
      .filter((p) => p.type !== "dayPeriod")
      .map((p) => p.value)
      .join("")
      .trim(),
    period: parts.find((p) => p.type === "dayPeriod")?.value ?? "",
  };
}

// How many of a list's [data-fit] rows fit in its box, in order. The rest
// stay in the layout, hidden, so a larger box shows them again, and the
// panel counts them. All of them until measured, and wherever nothing can
// be measured.
function useFit(ref: RefObject<HTMLElement | null>, key: string): number {
  const [fit, setFit] = useState(Infinity);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const bottom = el.getBoundingClientRect().bottom + 1;
      const rows = el.querySelectorAll<HTMLElement>("[data-fit]");
      let n = 0;
      while (n < rows.length && rows[n].getBoundingClientRect().bottom <= bottom) n++;
      setFit(n === rows.length ? Infinity : n);
    };
    measure();
    // The box changes with the screen, and with the count under it.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // The rows change height once the fonts are in.
    void document.fonts?.ready.then(measure);
    return () => observer.disconnect();
  }, [ref, key]);
  return fit;
}

const heading = "text-[clamp(0.8rem,1.9vmin,1.05rem)] font-bold tracking-[0.16em] text-ink-60 uppercase";

export default function Ambient({ data, apps }: { data: AmbientData; apps: AppItem[] }) {
  const { timezone } = useLocalePrefs();
  const now = useMinute(data.now);
  const { time, period } = clockParts(now, timezone);
  const date = formatInZone(new Date(now), timezone, { weekday: "long", month: "long", day: "numeric" });

  const weekRef = useRef<HTMLUListElement>(null);
  const comingRef = useRef<HTMLUListElement>(null);
  const week = data.events ? ambientWeek(data.events, now, timezone) : null;
  const coming = ambientComingUp(data.events, data.countdowns, now, timezone);
  const panels = Boolean(week) || coming.length > 0;

  // Each panel's rows in order, numbered for the fitting: an event, or a
  // day's "and N more" (which stands for N).
  let n = 0;
  const days = (week?.days ?? []).map((day) => ({
    ...day,
    rows: day.events.map((e) => ({ ...e, at: n++ })),
    moreAt: day.more > 0 ? n++ : -1,
  }));
  const weekKey = `${now}|${days.map((d) => `${d.iso}:${d.events.length}`).join()}`;
  const weekFit = useFit(weekRef, weekKey);
  const weekHidden =
    days.reduce((sum, d) => sum + d.rows.filter((r) => r.at >= weekFit).length + (d.moreAt >= weekFit ? d.more : 0), 0) + (week?.later ?? 0);
  const comingFit = useFit(comingRef, `${now}|${coming.length}`);
  const comingHidden = Math.max(0, coming.length - comingFit);
  const both = Boolean(week) && coming.length > 0;
  const shown = (at: number, fit: number) => (at < fit ? "" : "invisible");

  return (
    // From a tablet's width up, the screen and no more: what doesn't fit is
    // counted, not scrolled to. On a phone it scrolls.
    <div className="flex min-h-dvh flex-col gap-[3vmin] p-[4vmin] md:h-dvh md:min-h-0">
      <header
        className={`flex flex-wrap items-end justify-between gap-x-[6vmin] gap-y-[3vmin] ${panels || data.favorites ? "" : "my-auto justify-center"}`}
      >
        <div>
          <p className="flex items-baseline gap-[1.5vmin] leading-none font-semibold tracking-tight">
            <span className="text-[clamp(4.5rem,16vmin,12rem)] tabular-nums">{time}</span>
            <span className="text-[clamp(1.25rem,4.5vmin,2.75rem)] font-medium text-ink-60">{period}</span>
          </p>
          <p className="mt-[1.5vmin] text-[clamp(1.25rem,4vmin,2.25rem)] text-ink-70">{date}</p>
        </div>
        {(data.weather || data.status) && (
          <div className="flex flex-wrap items-end gap-x-[6vmin] gap-y-[3vmin]">
            {data.weather && <Weather data={data} />}
            {data.status && <StatusRing apps={apps} />}
          </div>
        )}
      </header>

      {panels && (
        <div
          className={`grid min-h-0 flex-1 gap-[3vmin] md:grid-rows-[minmax(0,1fr)] ${
            both ? "md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : "max-w-4xl"
          }`}
        >
          {week && (
            <section aria-labelledby="ambient-week" className="glass-card flex min-h-0 min-w-0 flex-col gap-[2vmin] p-[3vmin]">
              <h2 id="ambient-week" className={heading}>
                This week
              </h2>
              {days.length === 0 ? (
                <p className="text-[clamp(1rem,2.8vmin,1.5rem)] text-ink-60">Nothing on the calendar this week.</p>
              ) : (
                <ul ref={weekRef} className="flex min-h-0 flex-1 flex-col gap-[2vmin] overflow-hidden">
                  {days.map((day) => (
                    <li key={day.iso} className="flex flex-col gap-[1vmin]">
                      {/* A day shows when its first event does. */}
                      <p className={`flex items-baseline gap-[1.5vmin] ${shown(day.rows[0].at, weekFit)}`}>
                        <span className="text-[clamp(1.1rem,3.2vmin,1.75rem)] font-semibold">{day.label}</span>
                        <span className="text-[clamp(0.9rem,2.3vmin,1.25rem)] text-ink-50">{day.date}</span>
                      </p>
                      <ul className="flex flex-col gap-[0.6vmin]">
                        {day.rows.map((e) => (
                          <li
                            key={e.at}
                            data-fit
                            className={`flex items-baseline gap-[2.5vmin] text-[clamp(1rem,2.7vmin,1.5rem)] ${shown(e.at, weekFit)}`}
                          >
                            <span className="w-[5.2em] shrink-0 text-ink-60 tabular-nums">{e.time}</span>
                            <span className="min-w-0 truncate text-ink-90">{e.summary}</span>
                          </li>
                        ))}
                      </ul>
                      {day.moreAt >= 0 && (
                        <p data-fit className={`text-[clamp(0.9rem,2.3vmin,1.2rem)] text-ink-50 ${shown(day.moreAt, weekFit)}`}>
                          and {day.more} more
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {weekHidden > 0 && <p className="text-[clamp(0.9rem,2.3vmin,1.2rem)] text-ink-50">{weekHidden} more later this week</p>}
            </section>
          )}
          {coming.length > 0 && (
            <section aria-labelledby="ambient-coming" className="glass-card @container flex min-h-0 min-w-0 flex-col gap-[2vmin] p-[3vmin]">
              <h2 id="ambient-coming" className={heading}>
                Coming up
              </h2>
              <ul ref={comingRef} className="flex min-h-0 flex-1 flex-col gap-[2.2vmin] overflow-hidden">
                {coming.map((c, i) => (
                  // Side by side where the panel is wide; on a tablet upright,
                  // when how far off goes under the name.
                  <li
                    key={i}
                    data-fit
                    className={`flex flex-col @[22rem]:flex-row @[22rem]:items-baseline @[22rem]:justify-between @[22rem]:gap-[3vmin] ${shown(i, comingFit)}`}
                  >
                    <span className="min-w-0 truncate text-[clamp(1rem,2.8vmin,1.5rem)] text-ink-90">{c.label}</span>
                    <span className="shrink-0 @[22rem]:text-right">
                      <span className="text-[clamp(1rem,2.8vmin,1.5rem)] font-semibold tabular-nums @[22rem]:block">{inDays(c.days)}</span>
                      <span className="text-[clamp(0.8rem,2vmin,1.05rem)] text-ink-50 @[22rem]:block">
                        <span className="@[22rem]:hidden"> · </span>
                        {c.date}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              {comingHidden > 0 && <p className="text-[clamp(0.9rem,2.3vmin,1.2rem)] text-ink-50">and {comingHidden} more</p>}
            </section>
          )}
        </div>
      )}

      {data.favorites && <Favorites apps={apps} />}
    </div>
  );
}

// The weather, large: the visitor's own place and units, kept current.
function Weather({ data }: { data: AmbientData }) {
  const { weather, location, units } = useLiveWeather(data.initialWeather, data.weather);
  if (!weather) return null;
  const place = placeName(location);
  // A code it has no words for says nothing.
  const sky = weatherCodeLabel(weather.code).replace("—", "");
  return (
    <div className="flex items-center gap-[2.5vmin]">
      <span className="wx-icon text-[clamp(3rem,10vmin,6rem)] leading-none" aria-hidden>
        {weatherCodeToIcon(weather.code, weather.isDay)}
      </span>
      <div>
        <p className="text-[clamp(2.5rem,9vmin,5.5rem)] leading-none font-semibold tabular-nums">
          {Math.round(weather.temperature)}
          {unitSymbol(units)}
        </p>
        <p className="mt-[1vmin] text-[clamp(0.95rem,2.4vmin,1.3rem)] text-ink-60">
          {[sky, place].filter(Boolean).join(" · ")}
        </p>
      </div>
    </div>
  );
}

// The radius and stroke of the ring, in its 120-unit box, and the gap
// between its arcs.
const R = 52;
const STROKE = 10;
const CIRCUMFERENCE = 2 * Math.PI * R;
const GAP = 5;
const ARC_CLASS = {
  up: "stroke-status-up",
  warning: "stroke-status-warning",
  maintenance: "stroke-status-info",
  down: "stroke-status-down",
} as const;

// Status as a ring, in place of the status line: each state its share of
// the ring, the apps up counted in the middle, and the line's own words
// under it. Nothing until the first poll answers, so it never shows "all
// up" before it knows.
function StatusRing({ apps }: { apps: AppItem[] }) {
  const statuses = useStatuses();
  const incidents = useActiveIncidents();
  if (!statuses || statuses.size === 0) return null;
  const monitored = apps.filter((a) => statuses.has(a.id));
  if (monitored.length === 0) return null;
  const counts = ringCounts(monitored.map((a) => statuses.get(a.id)!));
  const down = monitored.filter((a) => isOutage(statuses.get(a.id)!)).map((a) => a.name);
  const maintenance = monitored.filter((a) => statuses.get(a.id)!.maintenance).map((a) => a.name);
  const message = statusMessage(down, monitored.length, maintenance, incidents);
  return (
    <div className="flex flex-col items-center gap-[1.5vmin]">
      <div className="relative size-[clamp(6.5rem,19vmin,10rem)]">
        <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden>
          <circle cx="60" cy="60" r={R} fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth={STROKE} />
          {ringArcs(counts, CIRCUMFERENCE, GAP).map((arc) => (
            <circle
              key={arc.tone}
              cx="60"
              cy="60"
              r={R}
              fill="none"
              strokeWidth={STROKE}
              strokeDasharray={`${arc.length} ${CIRCUMFERENCE}`}
              strokeDashoffset={-arc.offset}
              className={ARC_CLASS[arc.tone]}
            />
          ))}
        </svg>
        <p className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="text-[clamp(1.75rem,6vmin,3.25rem)] font-semibold tabular-nums">{counts.up + counts.warning}</span>
          <span className="mt-[0.8vmin] text-[clamp(0.75rem,1.9vmin,1rem)] text-ink-60">of {counts.total} up</span>
        </p>
      </div>
      <p className="max-w-[18rem] text-center text-[clamp(0.95rem,2.4vmin,1.3rem)] font-medium">
        {message}
        {down.length > 1 && <span className="block text-[0.85em] font-normal text-ink-60">{listNames(down)}</span>}
      </p>
    </div>
  );
}

// "Plex, Old NAS and 2 more".
function listNames(names: string[]): string {
  if (names.length <= 3) return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

// The favorites pinned on this tablet, large, to open from the wall.
function Favorites({ apps }: { apps: AppItem[] }) {
  const { favorites } = useFavorites();
  const byId = new Map(boardApps(apps).map((a) => [a.id, a]));
  const pinned = favorites
    .map((id) => byId.get(id))
    .filter((a): a is AppItem => a !== undefined)
    .slice(0, AMBIENT_FAVORITES);
  if (pinned.length === 0) return null;
  return (
    <nav aria-label="Favorites" className="mt-auto">
      <ul className="flex flex-wrap justify-center gap-x-[min(3vmin,2vw)] gap-y-[2vmin]">
        {pinned.map((app) => (
          <li key={app.id}>
            <a
              href={app.url}
              target="_blank"
              rel="noreferrer"
              className="flex w-[clamp(5.5rem,min(15vmin,13.5vw),9rem)] flex-col items-center gap-[1vmin] rounded-2xl p-1 text-center"
            >
              <span
                className="flex size-[clamp(3.75rem,10.5vmin,6.25rem)] items-center justify-center rounded-[28%] bg-fg/5 ring-1 ring-fg/10"
                aria-hidden
              >
                <Icon icon={app.icon} name={app.name} size={48} className="size-[58%]" />
              </span>
              <span className="line-clamp-2 w-full text-[clamp(0.85rem,2vmin,1.1rem)] leading-tight font-semibold break-words text-ink-90">
                {app.name}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
