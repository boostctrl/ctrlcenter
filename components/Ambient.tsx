"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useLocalePrefs } from "./PrefsProvider";
import { useActiveIncidents, useStatuses } from "./StatusProvider";
import { useLiveForecast } from "./useLiveWeather";
import Foot, { offeredApps } from "./ambient/Favorites";
import Week from "./ambient/Week";
import { Stage, Turning, useAtTurn, useHeldAs, useReady, type StagePanel } from "./ambient/turns";
import { ComingUpPanel, NewsPanel, NotePanel, NumbersPanel } from "./ambient/panels";
import {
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
  type AmbientPanel,
} from "@/lib/ambient";
import { dayKeyAt } from "@/lib/calendar";
import { formatInZone, isValidTimeZone } from "@/lib/datetime";
import { isOutage, statusMessage } from "@/lib/status";
import { placeName, unitSymbol, weatherCodeLabel, weatherCodeToIcon, type Units } from "@/lib/weather";
import type { AppItem } from "@/lib/schema";

// A kiosk's ambient view (#649, #847): the board on a wall tablet, read from
// across a room, in place of its own layout. A large clock with the world
// clocks, the weather and a status ring beside it; the week as seven days,
// each with its forecast and its events; the rest of the board as panels
// that share the screen and take turns (./ambient/turns); and its
// favorites, large. Each where the board has it (lib/ambient.ts): what the
// board shows is on the screen, no box is empty, and the screen is full.
// Sizes follow the screen's shorter side, so a tablet either way round
// fills the same; the clock's row on a tablet on its side follows its width
// too (--amb-u), so the four of them share one row on a 4:3 screen (#892).
// Kiosk wraps it: the pointer hides, the screen stays on, it drifts and
// dims at night.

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

// What the view makes of what it's given: the week, the panels, and how
// the screen is laid out for them.
function read(data: AmbientData, forecast: AmbientForecast | null, now: number, timezone: string) {
  // The week: its events where the board has a calendar that can be read,
  // its forecast where it shows the weather. With neither, there's no week
  // to draw, and a quiet one says so under the date instead of in a box.
  // One whose calendar hasn't answered yet is drawn, saying so, in the room
  // its events will take (#892: it looked quiet, and everything under it
  // moved when they came).
  const days = ambientWeek(data.events ?? [], now, timezone);
  const daily = new Map((forecast?.daily ?? NO_DAYS).map((d) => [d.date, d]));
  const busy = days.some((d) => d.events.length > 0);
  const reading = data.eventsPending === true;
  const hasWeek = busy || reading || days.some((d) => daily.has(d.iso));
  const quiet = data.events !== null && !data.eventsUnsure && !reading && !hasWeek;

  const coming = ambientComingUp(data.events, data.countdowns, now, timezone);
  // The panels with something in them, or on its way. Coming up with
  // nothing in it is `leaving`: it's drawn only where it stood while its
  // calendar was being read, and until the next turn (the stage's to say,
  // #904), so the panels beside it don't move the moment the calendar
  // answers.
  const filled = data.panels.filter((p) => p.kind !== "numbers" || p.items.length > 0);
  const leaving = (p: AmbientPanel) => p.kind === "comingUp" && coming.length === 0 && !reading;
  const staying = filled.filter((p) => !leaving(p)).length;
  const stage = hasWeek || staying > 0;
  // Little on the board (#904: one with only an empty calendar was a small
  // clock in the middle of a blank screen): no panels, and nothing on the
  // week, or no week. What there is then fills the screen: the clock is set
  // large (--amb-cu, in the stylesheet), in the middle of the screen where
  // it's all there is ("clock"), and a week of weather takes the room under
  // it ("week"). Not while a calendar is still being read: most have
  // something on, and the board is then an ordinary one ("full").
  const bare = staying === 0 && !busy && !reading;
  const layout = !bare ? ("full" as const) : stage ? ("week" as const) : ("clock" as const);
  return { days, daily, busy, reading, hasWeek, quiet, coming, filled, leaving, staying, stage, bare, layout };
}

export default function Ambient(props: { data: AmbientData; apps: AppItem[] }) {
  // One clock for everything on the view that takes turns, and one hold for
  // all of it. The view reads it too: how it's laid out changes at a turn.
  return (
    <Turning>
      <View {...props} />
    </Turning>
  );
}

function View({ data: latest, apps }: { data: AmbientData; apps: AppItem[] }) {
  const { timezone } = useLocalePrefs();
  const minute = useMinute(latest.now);
  const { time, period } = clockParts(minute, timezone);
  const date = formatInZone(new Date(minute), timezone, { weekday: "long", month: "long", day: "numeric" });
  const live = useLiveForecast(latest.initialForecast, latest.weather);
  const { location, units } = live;

  // How the screen is laid out follows what's on the board, and what's on
  // it can change after the page is up: a slow calendar answers with
  // nothing on, one that couldn't be read turns up events, the forecast
  // comes. While something takes turns, that waits for the next turn, as
  // the week's height does, and the view is drawn from what it had until
  // then (useAtTurn); with nothing turning it's laid out anew in the same
  // step as what came, once and not twice. And while the screen is held,
  // what comes waits for the hold to be let go (useHeldAs, #905). The clock
  // itself never waits.
  // The minute the panels read ages by is held too: a headline's "9
  // minutes ago" turning "10" re-fits its panel under a hold.
  const shown = useHeldAs({ data: latest, forecast: live.forecast, minute });
  const given = { data: shown.data, forecast: shown.forecast, now: minute };
  const fresh = read(shown.data, shown.forecast, minute, timezone);
  const from = useAtTurn(fresh.layout, given);
  const { data, forecast, now } = from;
  const { days, daily, busy, reading, hasWeek, quiet, coming, filled, leaving, staying, stage, bare, layout } =
    from === given ? fresh : read(data, forecast, now, timezone);

  // Each panel by a name of its own. Those that stay are named first, so
  // one that's leaving takes no name from them.
  const named = [...filled.filter((p) => !leaving(p)), ...filled.filter(leaving)];
  const names = new Map(uniqueNames(named.map(panelName), [WEEK_NAME]).map((name, i) => [named[i].id, name]));
  const panels: StagePanel[] = filled.map((p) => {
    const label = names.get(p.id) ?? panelName(p);
    switch (p.kind) {
      case "news":
        return { id: p.id, node: <NewsPanel id={p.id} label={label} title={p.title} items={p.items} now={shown.minute} pending={p.pending} /> };
      case "comingUp":
        return { id: p.id, leaving: leaving(p), node: <ComingUpPanel id={p.id} label={label} items={coming} pending={reading} /> };
      case "note":
        return { id: p.id, node: <NotePanel id={p.id} label={label} title={p.title} content={p.content} /> };
      case "numbers":
        return { id: p.id, node: <NumbersPanel id={p.id} label={label} items={p.items} /> };
    }
  });

  // The parts beside the clock, each with its place kept from the first
  // render (#883): the ring and the weather used to arrive after the page,
  // and push everything under them down. On a tablet on its side they share
  // the clock's row, and never wrap out of it (#892: on a 4:3 screen the
  // ring fell to a row of its own, with a quarter of the screen empty
  // beside it): what's long in it is cut short instead. Upright there are
  // two rows: the clock with one of them at the far side (the ring, else
  // the weather, else the world clocks), and the rest under it, spread the
  // same way. They used to wrap as they came, and huddle at the left of a
  // row of their own. On a board with little on it the clock has the first
  // row to itself upright, as wide as the screen, and they all go under it.
  const parts = [
    data.status ? <StatusRing key="ring" apps={apps} /> : null,
    data.weather ? <Weather key="weather" current={forecast?.current ?? null} place={placeName(location)} units={units} /> : null,
    data.clocks.length > 0 ? <WorldClocks key="zones" clocks={data.clocks} now={minute} home={timezone} /> : null,
  ].filter((part) => part !== null);
  const [beside, ...under] = bare ? [null, ...parts] : parts;
  // With nothing beside it over a stage, the clock's row was the clock in
  // one corner of it (#905, on a board with only a note). The date then
  // stands across from the time, larger, so the row is the two of them.
  const lone = stage && !bare && parts.length === 0;
  const ready = useReady();
  // Over a stage the header is spread across the top, in the rows above.
  // With no stage the clock is the page: in the middle of it, or of what
  // the favorites leave, with a row to itself on any screen and the rest
  // in a row under it.
  const rows = stage
    ? {
        all: "justify-between wall-wide:flex-nowrap wall-wide:gap-x-[calc(3*var(--amb-u))]",
        first: "contents wall-tall:flex wall-tall:w-full wall-tall:items-center wall-tall:justify-between wall-tall:gap-x-[4vmin]",
        under: "contents wall-tall:flex wall-tall:w-full wall-tall:flex-wrap wall-tall:items-center wall-tall:justify-between wall-tall:gap-x-[4vmin] wall-tall:gap-y-[2.5vmin]",
      }
    : {
        all: "justify-center",
        first: "flex w-full justify-center",
        under: "flex w-full flex-wrap items-center justify-center gap-x-[6vmin] gap-y-[2.5vmin]",
      };
  // What the stylesheet sizes the clock by on such a board: how many parts
  // share its row on a tablet on its side, and where it's the page, how
  // much of the screen's height the rest takes, in hundredths of its
  // shorter side: the row under it, the favorites where there are apps to
  // pin (with none the foot draws nothing), a line for each thing that
  // can't be read (which is set by the clock's size there, #905: it was
  // small print under a clock a third of the screen tall).
  const offers = offeredApps(apps, data.favorites, data.favoriteIds).length > 0;
  const sizing = bare
    ? ({ "--amb-beside": parts.length, "--amb-rest": (parts.length > 0 ? 22 : 0) + (offers ? 19 : 0) + 8 * data.troubles.length } as CSSProperties)
    : undefined;

  return (
    // On a wall, the screen and no more: what doesn't fit takes its turn,
    // not a scroll. On a phone it scrolls.
    <div
      data-ambient-bare={layout === "full" ? undefined : layout}
      // Measured, with its fonts in: the stage and the foot are shown from
      // now (the stylesheet keeps them out of sight until then).
      data-ambient-ready={ready ? "" : undefined}
      style={sizing}
      className="ambient flex min-h-dvh flex-col gap-[var(--amb-gap)] p-[4vmin] wall:h-dvh wall:min-h-0 wall:p-[3vmin]"
    >
      <header className={`flex flex-col gap-y-[1.5vmin] ${stage ? "" : "flex-1 justify-center"}`}>
        <div className={`flex flex-wrap items-center gap-x-[calc(4*var(--amb-u))] gap-y-[2.5vmin] ${rows.all}`}>
          <div className={rows.first}>
            <div
              data-ambient-clock={lone ? "lone" : ""}
              className={`wall-wide:shrink-0 ${stage ? "" : "text-center"} ${lone ? "wall:flex wall:min-w-0 wall:flex-1 wall:items-baseline wall:justify-between wall:gap-x-[4vmin]" : ""}`}
            >
              <p className={`flex shrink-0 items-baseline gap-[calc(1.5*var(--amb-cu))] leading-none font-semibold tracking-tight ${stage ? "" : "justify-center"}`}>
                <span className="text-[length:clamp(4.5rem,calc(13*var(--amb-cu)),calc(10rem*var(--amb-most)))] tabular-nums">{time}</span>
                <span className="text-[length:clamp(1.25rem,calc(4.5*var(--amb-cu)),calc(2.75rem*var(--amb-most)))] font-medium text-ink-60">{period}</span>
              </p>
              <div className={lone ? "wall:min-w-0 wall:text-right" : ""}>
                <p
                  className={`mt-[calc(1.5*var(--amb-cu))] leading-tight text-ink-70 ${
                    lone
                      ? "text-[length:clamp(1.25rem,calc(3.5*var(--amb-cu)),2rem)] wall:mt-0 wall-wide:text-[length:clamp(1.5rem,calc(5.2*var(--amb-u)),3.75rem)]"
                      : "text-[length:clamp(1.25rem,calc(3.5*var(--amb-cu)),calc(2rem*var(--amb-most)))]"
                  }`}
                >
                  {date}
                </p>
                {/* As large as the date: it's what the screen has to say
                    about the week (#892: it was small print under it). And
                    no louder (#947: darker and bolder, it read as the
                    headline over the date). */}
                {quiet && (
                  <p className="mt-[calc(0.8*var(--amb-cu))] text-[length:clamp(1.25rem,calc(3.5*var(--amb-cu)),calc(2rem*var(--amb-most)))] leading-tight text-ink-70">
                    Nothing on this week
                  </p>
                )}
              </div>
            </div>
            {beside}
          </div>
          {under.length > 0 && <div className={rows.under}>{under}</div>}
        </div>
        {data.troubles.length > 0 && (
          // Said, not left as an empty box or as "nothing on": in a line of
          // their own under the clock's row, so they move nothing in it
          // (#883: under the date, they pushed the world clocks out of line).
          <ul className={`flex w-full flex-wrap gap-x-[4vmin] gap-y-[0.8vmin] ${stage ? "" : "justify-center"}`}>
            {data.troubles.map((trouble) => (
              <li
                key={trouble}
                data-ambient-trouble
                className="flex items-baseline gap-[1vmin] text-[length:clamp(1rem,max(2.6vmin,calc(1.9*var(--amb-cu))),calc(1.5rem*var(--amb-most)))] leading-tight text-ink-80"
              >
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
        <Stage
          week={
            hasWeek
              ? (large, held) => <Week days={days} forecast={daily} current={forecast?.current} large={large} reading={reading} held={held} fill={bare} />
              : null
          }
          weekKey={days.map((d) => `${d.iso}:${d.events.length}`).join()}
          weekBusiest={Math.max(0, ...days.map((d) => d.events.length))}
          quiet={!busy && !reading}
          reserve={reading}
          fill={bare}
          panels={panels}
        />
      )}
      <Foot
        apps={apps}
        favorites={data.favorites}
        among={data.favoriteIds}
        leftOut={data.leftOut}
        marks={data.appStatus}
        // Panels mostly take turns, and what's still being read may yet: a
        // calendar or a feed that has never answered, whose place says so.
        // Not whatever is slow (`late`): what has answered before is on the
        // page, and a source that's slow every time would have the foot
        // wait for ever (#904).
        mayTurn={staying > 0}
        reading={reading || data.panels.some((p) => p.kind === "news" && p.pending === true)}
      />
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
// its day where that isn't the day here. In the clock's row on a tablet on
// its side, a long name gives way before the row runs out.
function WorldClocks({ clocks, now, home }: { clocks: AmbientData["clocks"]; now: number; home: string }) {
  const today = dayKeyAt(now, home);
  return (
    <ul
      aria-label="World clocks"
      className={`grid min-w-0 grid-flow-col gap-x-[3vmin] gap-y-[calc(0.8*var(--amb-u))] text-[length:clamp(1rem,calc(2.6*var(--amb-u)),1.5rem)] leading-tight wall-wide:auto-cols-[minmax(0,1fr)] ${PLACE.zones} ${ZONE_ROWS[Math.min(clocks.length, 6)]} ${
        // Five or six in the height of the clock: a little smaller, and closer.
        clocks.length > 4 ? "wall-wide:gap-y-[calc(0.5*var(--amb-u))] wall-wide:text-[length:clamp(0.95rem,calc(2.3*var(--amb-u)),1.35rem)] wall-wide:leading-[1.2]" : ""
      }`}
    >
      {clocks.map((clock, i) => {
        const { time, period } = clockParts(now, clock.timeZone);
        const elsewhere = dayKeyAt(now, clock.timeZone) !== today;
        return (
          <li key={i} className="flex min-w-0 items-baseline justify-between gap-[calc(2.5*var(--amb-u))]">
            <span className="max-w-[9em] min-w-0 truncate text-ink-70">{clock.label}</span>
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
    <div
      data-ambient-weather={current ? "known" : "waiting"}
      className={`flex min-w-0 items-center gap-[calc(2.5*var(--amb-u))] ${PLACE.weather} ${current ? "" : "invisible"}`}
      aria-hidden={current ? undefined : true}
    >
      <span className="wx-icon shrink-0 text-[length:clamp(2.75rem,calc(8*var(--amb-u)),5rem)] leading-none" aria-hidden>
        {current ? weatherCodeToIcon(current.code, current.isDay) : weatherCodeToIcon(0)}
      </span>
      <div className="min-w-0">
        <p className="text-[length:clamp(2.25rem,calc(8*var(--amb-u)),5rem)] leading-none font-semibold tabular-nums">
          {current ? Math.round(current.temperature) : "00"}
          {unitSymbol(units)}
        </p>
        <p className="mt-[calc(1*var(--amb-u))] line-clamp-2 max-w-[16em] text-[length:clamp(0.95rem,calc(2.4*var(--amb-u)),1.3rem)] leading-tight text-ink-60">
          {[sky, place].filter(Boolean).join(" · ") || " "}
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
    // On a phone the words stand beside the ring, so its row is the two of
    // them (#905: the ring sat under the world clocks with nothing beside
    // it); on a wall, under it.
    <div data-ambient-ring={known ? "known" : "waiting"} className={`flex shrink-0 items-center gap-[3vmin] wall:flex-col wall:gap-[calc(1.2*var(--amb-u))] ${PLACE.ring}`}>
      <div className="relative size-[clamp(5rem,calc(13*var(--amb-u)),8.75rem)] shrink-0">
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
            <span className="text-[length:clamp(1.4rem,calc(4.3*var(--amb-u)),2.9rem)] font-semibold tabular-nums">{counts.up + counts.warning}</span>
            {/* As large as the ring holds under its figure (#905: 12px). */}
            <span data-ambient-up className="mt-[calc(0.4*var(--amb-u))] text-[length:clamp(0.8rem,calc(1.85*var(--amb-u)),1.25rem)] font-medium whitespace-nowrap text-ink-70">
              of {counts.total} up
            </span>
          </p>
        )}
      </div>
      <p className="max-w-[12.5em] text-[length:clamp(0.95rem,calc(2.4*var(--amb-u)),1.3rem)] leading-tight font-medium wall:h-[2.5em] wall:w-[12.5em] wall:text-center">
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
