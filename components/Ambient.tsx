"use client";

import { useEffect, useState } from "react";
import Icon from "./Icon";
import { useFavorites, useLocalePrefs } from "./PrefsProvider";
import { useActiveIncidents, useStatuses } from "./StatusProvider";
import { useLiveForecast } from "./useLiveWeather";
import Week from "./ambient/Week";
import { Stage, type StagePanel } from "./ambient/turns";
import { ComingUpPanel, NewsPanel, NotePanel, NumbersPanel } from "./ambient/panels";
import {
  AMBIENT_FAVORITES,
  WEEK_NAME,
  ambientComingUp,
  ambientWeek,
  panelName,
  ringArcs,
  ringCounts,
  uniqueNames,
  type AmbientData,
  type AmbientForecast,
  type AmbientForecastDay,
} from "@/lib/ambient";
import { dayKeyAt } from "@/lib/calendar";
import { formatInZone, isValidTimeZone } from "@/lib/datetime";
import { isOutage, statusMessage } from "@/lib/status";
import { placeName, unitSymbol, weatherCodeLabel, weatherCodeToIcon, type Units } from "@/lib/weather";
import { boardApps, type AppItem } from "@/lib/schema";

// A kiosk's ambient view (#649, #847): the board on a wall tablet, read from
// across a room, in place of its own layout. A large clock with the world
// clocks, the weather and a status ring beside it; the week as seven days,
// each with its forecast and its events; the rest of the board as panels
// that share the screen and take turns (./ambient/turns); and its
// favorites, large. Each where the board has it (lib/ambient.ts): what the
// board shows is on the screen, no box is empty, and the screen is full.
// Sizes follow the screen's shorter side, so a tablet either way round
// fills the same. Kiosk wraps it: the pointer hides, the screen stays on,
// it drifts and dims at night.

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

const NO_DAYS: AmbientForecastDay[] = [];

// Where a part beside the clock goes in the row they share on a tablet on
// its side, and on a phone: the world clocks, the weather, then the ring.
// Upright they're placed as they come (the header, below).
const PLACE = {
  zones: "order-1 wall-tall:order-none",
  weather: "order-2 wall-tall:order-none",
  ring: "order-3 wall-tall:order-none",
};

export default function Ambient({ data, apps }: { data: AmbientData; apps: AppItem[] }) {
  const { timezone } = useLocalePrefs();
  const now = useMinute(data.now);
  const { time, period } = clockParts(now, timezone);
  const date = formatInZone(new Date(now), timezone, { weekday: "long", month: "long", day: "numeric" });
  const { forecast, location, units } = useLiveForecast(data.initialForecast, data.weather);

  // The week: its events where the board has a calendar that can be read,
  // its forecast where it shows the weather. With neither, there's no week
  // to draw, and a quiet one says so under the date instead of in a box.
  const days = ambientWeek(data.events ?? [], now, timezone);
  const daily = new Map((forecast?.daily ?? NO_DAYS).map((d) => [d.date, d]));
  const busy = days.some((d) => d.events.length > 0);
  const hasWeek = busy || days.some((d) => daily.has(d.iso));
  const quiet = data.events !== null && !data.eventsUnsure && !hasWeek;

  const coming = ambientComingUp(data.events, data.countdowns, now, timezone);
  // The panels with something in them, each by a name of its own.
  const filled = data.panels.filter((p) => (p.kind === "comingUp" ? coming.length > 0 : p.kind === "numbers" ? p.items.length > 0 : true));
  const names = uniqueNames(filled.map(panelName), [WEEK_NAME]);
  const panels: StagePanel[] = filled.map((p, i) => {
    const label = names[i];
    switch (p.kind) {
      case "news":
        return { id: p.id, node: <NewsPanel id={p.id} label={label} title={p.title} items={p.items} now={now} /> };
      case "comingUp":
        return { id: p.id, node: <ComingUpPanel id={p.id} label={label} items={coming} /> };
      case "note":
        return { id: p.id, node: <NotePanel id={p.id} label={label} title={p.title} content={p.content} /> };
      case "numbers":
        return { id: p.id, node: <NumbersPanel id={p.id} label={label} items={p.items} /> };
    }
  });
  const stage = hasWeek || panels.length > 0;

  // The parts beside the clock, each with its place kept from the first
  // render (#883): the ring and the weather used to arrive after the page,
  // and push everything under them down. On a tablet on its side they share
  // the clock's row. Upright there are two rows: the clock with one of them
  // at the far side (the ring, else the weather, else the world clocks),
  // and the rest under it, spread the same way. They used to wrap as they
  // came, and huddle at the left of a row of their own.
  const [beside, ...under] = [
    data.status ? <StatusRing key="ring" apps={apps} /> : null,
    data.weather ? <Weather key="weather" current={forecast?.current ?? null} place={placeName(location)} units={units} /> : null,
    data.clocks.length > 0 ? <WorldClocks key="zones" clocks={data.clocks} now={now} home={timezone} /> : null,
  ].filter((part) => part !== null);
  // With nothing else on the board, the clock is the page, in its middle.
  const only = !stage && !data.favorites;

  return (
    // On a wall, the screen and no more: what doesn't fit takes its turn,
    // not a scroll. On a phone it scrolls.
    <div className="ambient flex min-h-dvh flex-col gap-[var(--amb-gap)] p-[4vmin] wall:h-dvh wall:min-h-0 wall:p-[3vmin]">
      <header className={`flex flex-wrap items-center gap-x-[4vmin] gap-y-[2.5vmin] ${only ? "my-auto justify-center" : "justify-between"}`}>
        <div className={`contents wall-tall:flex wall-tall:w-full wall-tall:items-center wall-tall:gap-x-[4vmin] ${only ? "wall-tall:justify-center" : "wall-tall:justify-between"}`}>
          <div>
            <p className="flex items-baseline gap-[1.5vmin] leading-none font-semibold tracking-tight">
              <span className="text-[clamp(4.5rem,13vmin,10rem)] tabular-nums">{time}</span>
              <span className="text-[clamp(1.25rem,4.5vmin,2.75rem)] font-medium text-ink-60">{period}</span>
            </p>
            <p className="mt-[1.5vmin] text-[clamp(1.25rem,3.5vmin,2rem)] leading-tight text-ink-70">{date}</p>
            {quiet && <p className="mt-[1vmin] text-[clamp(1rem,2.6vmin,1.5rem)] text-ink-60">Nothing on this week</p>}
          </div>
          {beside}
        </div>
        {under.length > 0 && (
          <div
            className={`contents wall-tall:flex wall-tall:w-full wall-tall:flex-wrap wall-tall:items-center wall-tall:gap-x-[4vmin] wall-tall:gap-y-[2.5vmin] ${
              only ? "wall-tall:justify-center" : "wall-tall:justify-between"
            }`}
          >
            {under}
          </div>
        )}
        {data.troubles.length > 0 && (
          // Said, not left as an empty box or as "nothing on": in a line of
          // their own under the clock's row, so they move nothing in it
          // (#883: under the date, they pushed the world clocks out of line).
          <ul className="order-last flex w-full flex-wrap gap-x-[4vmin] gap-y-[0.8vmin]">
            {data.troubles.map((trouble) => (
              <li key={trouble} data-ambient-trouble className="flex items-baseline gap-[1vmin] text-[clamp(1rem,2.6vmin,1.5rem)] leading-tight text-ink-80">
                <span aria-hidden className="font-bold text-status-warning">
                  !
                </span>
                {trouble}
              </li>
            ))}
          </ul>
        )}
      </header>

      {stage && (
        <Stage week={hasWeek ? (large) => <Week days={days} forecast={daily} current={forecast?.current} large={large} /> : null} quiet={!busy} panels={panels} />
      )}

      {data.favorites && <Favorites apps={apps} among={data.favoriteIds} />}
    </div>
  );
}

// How the world clocks are laid out, by how many there are. On a tablet on
// its side, one under another, so six are no wider than one and the clock's
// row never needs a second (#883); upright and on a phone, in threes side
// by side.
const ZONE_ROWS = [
  "",
  "grid-rows-1",
  "grid-rows-2",
  "grid-rows-3",
  "grid-rows-2 wall-wide:grid-rows-4",
  "grid-rows-3 wall-wide:grid-rows-5",
  "grid-rows-3 wall-wide:grid-rows-6",
];

// The board's world clocks, beside the large one: each place's time, and
// its day where that isn't the day here.
function WorldClocks({ clocks, now, home }: { clocks: AmbientData["clocks"]; now: number; home: string }) {
  const today = dayKeyAt(now, home);
  return (
    <ul
      aria-label="World clocks"
      className={`grid grid-flow-col gap-x-[3vmin] gap-y-[0.8vmin] text-[clamp(1rem,2.6vmin,1.5rem)] leading-tight ${PLACE.zones} ${ZONE_ROWS[Math.min(clocks.length, 6)]} ${
        // Five or six in the height of the clock: a little smaller, and closer.
        clocks.length > 4 ? "wall-wide:gap-y-[0.5vmin] wall-wide:text-[clamp(0.95rem,2.3vmin,1.35rem)] wall-wide:leading-[1.2]" : ""
      }`}
    >
      {clocks.map((clock, i) => {
        const { time, period } = clockParts(now, clock.timeZone);
        const elsewhere = dayKeyAt(now, clock.timeZone) !== today;
        return (
          <li key={i} className="flex items-baseline justify-between gap-[2.5vmin]">
            <span className="max-w-[9em] truncate text-ink-70">{clock.label}</span>
            <span className="shrink-0 font-semibold tabular-nums">
              {time} <span className="text-[0.8em] font-medium text-ink-60">{period}</span>
              {elsewhere && <span className="ml-[0.5em] text-[0.8em] font-medium text-ink-60">{formatInZone(new Date(now), clock.timeZone, { weekday: "short" })}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// The weather, large: the visitor's own place and units, kept current. Its
// place is kept while the reading is still on its way.
function Weather({ current, place, units }: { current: AmbientForecast["current"] | null; place: string; units: Units }) {
  // A code it has no words for says nothing.
  const sky = current ? weatherCodeLabel(current.code).replace("—", "") : "";
  return (
    <div data-ambient-weather={current ? "known" : "waiting"} className={`flex items-center gap-[2.5vmin] ${PLACE.weather} ${current ? "" : "invisible"}`} aria-hidden={current ? undefined : true}>
      <span className="wx-icon text-[clamp(2.75rem,8vmin,5rem)] leading-none" aria-hidden>
        {current ? weatherCodeToIcon(current.code, current.isDay) : weatherCodeToIcon(0)}
      </span>
      <div>
        <p className="text-[clamp(2.25rem,8vmin,5rem)] leading-none font-semibold tabular-nums">
          {current ? Math.round(current.temperature) : "00"}
          {unitSymbol(units)}
        </p>
        <p className="mt-[1vmin] line-clamp-2 max-w-[16em] text-[clamp(0.95rem,2.4vmin,1.3rem)] leading-tight text-ink-60">{[sky, place].filter(Boolean).join(" · ") || " "}</p>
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
// under it. Its place is there from the first render, the ring empty until
// the first poll answers: it never shows "all up" before it knows, and
// arriving, it moves nothing (#883: it pushed the week and the panels down
// a fifth of the screen). Two lines under it, whatever it says, for the
// same reason.
function StatusRing({ apps }: { apps: AppItem[] }) {
  const statuses = useStatuses();
  const incidents = useActiveIncidents();
  const monitored = statuses ? apps.filter((a) => statuses.has(a.id)) : [];
  const known = monitored.length > 0;
  const counts = ringCounts(monitored.map((a) => statuses!.get(a.id)!));
  const down = monitored.filter((a) => isOutage(statuses!.get(a.id)!)).map((a) => a.name);
  const maintenance = monitored.filter((a) => statuses!.get(a.id)!.maintenance).map((a) => a.name);
  const message = known ? statusMessage(down, monitored.length, maintenance, incidents) : "";
  return (
    <div data-ambient-ring={known ? "known" : "waiting"} className={`flex flex-col items-center gap-[1.2vmin] ${PLACE.ring}`}>
      <div className="relative size-[clamp(4.5rem,12vmin,7.5rem)]">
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
        {known && (
          <p className="absolute inset-0 flex flex-col items-center justify-center leading-none">
            <span className="text-[clamp(1.3rem,4vmin,2.4rem)] font-semibold tabular-nums">{counts.up + counts.warning}</span>
            <span className="mt-[0.5vmin] text-[clamp(0.7rem,1.5vmin,0.85rem)] text-ink-60">of {counts.total} up</span>
          </p>
        )}
      </div>
      <p className="h-[2.5em] w-[12.5em] text-center text-[clamp(0.9rem,2.4vmin,1.3rem)] leading-tight font-medium">
        {/* The names take the second line; without them the words may. */}
        <span className={down.length > 1 ? "block truncate" : "line-clamp-2"}>{message}</span>
        {down.length > 1 && <span className="block truncate text-[0.85em] font-normal text-ink-60">{listNames(down)}</span>}
      </p>
    </div>
  );
}

// "Plex, Old NAS and 2 more".
function listNames(names: string[]): string {
  if (names.length <= 3) return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

// The favorites pinned on this tablet, large, to open from the wall: what
// stands in for the board's apps and bookmarks, which are for pressing.
// `among` holds them to the apps the board's own cards show, where it has
// no favorites row.
function Favorites({ apps, among }: { apps: AppItem[]; among?: string[] }) {
  const { favorites } = useFavorites();
  const allowed = among ? new Set(among) : null;
  const byId = new Map(boardApps(apps).map((a) => [a.id, a]));
  const pinned = favorites
    .map((id) => byId.get(id))
    .filter((a): a is AppItem => a !== undefined && (allowed === null || allowed.has(a.id)))
    .slice(0, AMBIENT_FAVORITES);
  if (pinned.length === 0)
    // The board has apps, and none is pinned here: say how to have them,
    // rather than leave them missing without a word (try-out of #847).
    return allowed && allowed.size > 0 ? (
      <p className="mt-auto text-center text-[clamp(0.85rem,1.9vmin,1.05rem)] text-ink-60">
        Pin this board&apos;s apps as favorites on this tablet to open them from here.
      </p>
    ) : null;
  return (
    <nav aria-label="Favorites" className="mt-auto">
      <ul className="flex flex-wrap justify-center gap-x-[min(3vmin,2vw)] gap-y-[2vmin]">
        {pinned.map((app) => (
          <li key={app.id}>
            <a
              href={app.url}
              target="_blank"
              rel="noreferrer"
              className="flex w-[clamp(5.5rem,min(14vmin,13.5vw),8.5rem)] flex-col items-center gap-[0.8vmin] rounded-2xl p-1 text-center"
            >
              <span className="flex size-[clamp(3.5rem,9vmin,5.5rem)] items-center justify-center rounded-[28%] bg-fg/5 ring-1 ring-fg/10" aria-hidden>
                <Icon icon={app.icon} name={app.name} size={48} className="size-[58%]" />
              </span>
              <span className="line-clamp-2 w-full text-[clamp(0.85rem,1.9vmin,1.05rem)] leading-tight font-semibold break-words text-ink-90">{app.name}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
