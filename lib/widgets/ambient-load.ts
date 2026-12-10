// The server's half of a kiosk's ambient view (#649, #847): what the board
// shows, read for the view. Only the parts it shows are fetched: the
// forecast, its calendars from today to well past this week, its feeds, and
// the numbers of its integration tiles, API cards and system stats.
//
// A kiosk is a visitor's view, whoever is signed in. `widgets` are the rows
// a visitor gets (lib/board-rows.ts) and the numbers come through the
// board's own loaders, read as a visitor: the view carries what the board
// would, and no more. What a widget is fetched with (a calendar's address,
// feed URLs, an API card's request) stays here.
//
// Each source has a deadline (#883), so the clock never waits for one: the
// page is drawn with what has answered, and the kiosk asks again soon for
// what hadn't.

import { log, errorReason } from "../log";
import { asCalendar, readCalendarRange } from "../calendar-fetch";
import { getCalendarAuth } from "../config";
import { fetchFeeds } from "../feed";
import { fetchForecast } from "../weather";
import { DAY_MS, type CalendarEvent } from "../calendar";
import { isCalendarDate, isValidTimeZone, zoneName } from "../datetime";
import { appMatches } from "../groups";
import { globalSingleton } from "../singleton";
import {
  AMBIENT_CLOCKS,
  COMING_UP_ID,
  NUMBERS_ID,
  ambientParts,
  apiNumbers,
  statNumbers,
  tileNumber,
  type AmbientCountdown,
  type AmbientData,
  type AmbientNumber,
  type AmbientPanel,
} from "../ambient";
import type { LayoutWidget } from "../layout";
import { feedUrls, type AppItem, type InstanceOf, type Settings, type WidgetInstance } from "../schema";
import { loadApiViews, loadIntegrationTiles, loadSystemStats } from "./load";

// How far ahead the calendars are read: this week, and what's coming up past
// it.
const AHEAD_MS = 60 * DAY_MS;
// What the page carries at most: a busy shared calendar has thousands.
const MAX_EVENTS = 300;

// How long a source may take before the page goes without it (#883): a slow
// API card held the whole kiosk, the clock included, for six seconds, and a
// slow calendar for twelve. One on the same network answers well inside it.
export const SOURCE_DEADLINE_MS = 1_000;

// Each source's read still going, and what it last answered. On globalThis,
// as the caches are: module state forks per route bundle (lib/singleton.ts).
type Slot = { run?: Promise<void>; last?: { value: unknown } };
const slots = globalSingleton("__ctrlcenterAmbientSources", () => new Map<string, Slot>());
// Well past any board's widgets. Beyond it, what's kept of sources nothing
// is reading (a widget since edited or removed) is let go.
const MAX_SLOTS = 500;

// A source read against the deadline. `answer` is what it said: now, or the
// last time when it's `late` now, so a calendar that has answered before
// stays on the page while it's slow, and one that failed still says so.
// Undefined when it never has. A late read isn't dropped: it goes on, the
// next render joins it in place of starting another, and its answer is
// there for the render after.
async function inTime<T>(key: string, read: () => Promise<T>, ms: number): Promise<{ late: boolean; answer?: { value: T } }> {
  let slot = slots.get(key);
  if (!slot) {
    if (slots.size >= MAX_SLOTS) {
      for (const [k, s] of slots) if (!s.run) slots.delete(k);
    }
    slot = {};
    slots.set(key, slot);
  }
  const mine = slot;
  mine.run ??= Promise.resolve()
    .then(read)
    .then(
      (value) => {
        mine.last = { value };
      },
      // The readers answer null where they fail. One that throws leaves the
      // last answer standing, or, with none, counts as a failure, so it's
      // said rather than waited on for ever.
      (e: unknown) => {
        log.warn(`the ambient view couldn't read a source: ${errorReason(e)}`);
        mine.last ??= { value: null };
      }
    )
    .finally(() => {
      mine.run = undefined;
    });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = await Promise.race([
    mine.run.then(() => false),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(true), ms);
    }),
  ]);
  clearTimeout(timer);
  return { late, answer: mine.last as { value: T } | undefined };
}

// "Can't read the calendar", or how many of several.
function calendarTrouble(unread: number, of: number): string | null {
  if (unread === 0) return null;
  if (unread === of) return of === 1 ? "Can't read the calendar" : "Can't read the calendars";
  return unread === 1 ? "Can't read one of the calendars" : `Can't read ${unread} of the calendars`;
}

export async function loadAmbient({
  settings,
  widgets,
  instances,
  apps,
  statusEnabled,
  now,
  deadlineMs = SOURCE_DEADLINE_MS,
}: {
  settings: Settings;
  // The board's rows a visitor sees, and the widgets behind them.
  widgets: LayoutWidget[];
  instances: WidgetInstance[];
  // The apps a visitor sees.
  apps: AppItem[];
  statusEnabled: boolean;
  now: Date;
  // How long each source has to answer.
  deadlineMs?: number;
}): Promise<AmbientData> {
  const parts = ambientParts(widgets);
  const t = now.getTime();
  const byId = new Map(instances.map((i) => [i.id, i]));
  const of = <T extends WidgetInstance["type"]>(type: T, ids: string[]): InstanceOf<T>[] =>
    ids.map((id) => byId.get(id)).filter((w): w is InstanceOf<T> => w?.type === type);
  const weather = parts.weather && settings.weather.enabled;

  // A calendar or a feed on the board with no address yet is none.
  const calendars = of("calendar", parts.calendars).filter((c) => c.url.trim() !== "");
  const feeds = of("feed", parts.feeds).filter((f) => feedUrls(f).length > 0);
  // Never the admin's view: a kiosk shows what a visitor sees.
  const asVisitor = { settings, instances, widgets, isAdmin: false, now };

  // The widgets that become numbers, each read through the board's own
  // loader for its kind, on its own, so one that's slow holds up no other.
  type Numbered = InstanceOf<"systemStats"> | InstanceOf<"integration"> | InstanceOf<"api">;
  const numbered = widgets.flatMap((row) => {
    const w = row.hidden ? undefined : byId.get(row.id);
    return w && (w.type === "systemStats" || w.type === "integration" || w.type === "api") ? [{ row, w: w as Numbered }] : [];
  });
  const readNumbers = async (row: LayoutWidget, w: Numbered): Promise<AmbientNumber[]> => {
    const alone = { ...asVisitor, widgets: [row] };
    if (w.type === "systemStats") return statNumbers(w.title, (await loadSystemStats(alone)).systemStats[w.id] ?? null);
    if (w.type === "api") {
      const view = (await loadApiViews(alone)).apiViews?.[w.id];
      return view ? apiNumbers(w.title, view) : [];
    }
    const tile = (await loadIntegrationTiles(alone)).integrationTiles?.[w.id];
    return tile ? [tileNumber(tile)] : [];
  };

  // A source by what it's read with, so an edited widget is read afresh.
  const keyOf = (w: WidgetInstance) => `${w.type}|${JSON.stringify(w)}`;
  const { latitude, longitude, units } = settings.weather;
  const [forecastRead, calendarReads, feedReads, numberReads] = await Promise.all([
    // The same forecast the weather page reads, so the two share its cache.
    weather ? inTime(`forecast|${latitude}|${longitude}|${units}`, () => fetchForecast(latitude, longitude, units), deadlineMs) : null,
    Promise.all(
      calendars.map((cal) =>
        inTime(
          keyOf(cal),
          async () => {
            const auth = await getCalendarAuth(cal.id);
            // From a day back, so an event on since yesterday is still read.
            return asCalendar(cal.id, () => readCalendarRange(cal.url, t - DAY_MS, t + AHEAD_MS, auth));
          },
          deadlineMs
        )
      )
    ),
    // Each headline with its feed's name, a single feed's too (#883).
    Promise.all(feeds.map((f) => inTime(keyOf(f), () => fetchFeeds(feedUrls(f), f.count, { sources: "always" }), deadlineMs))),
    Promise.all(numbered.map(({ row, w }) => inTime(keyOf(w), () => readNumbers(row, w), deadlineMs))),
  ]);
  // What a source answered; one that's late is asked for again soon.
  let late = false;
  const said = <T>(read: { late: boolean; answer?: { value: T } }): { value: T } | undefined => {
    late ||= read.late;
    return read.answer;
  };
  const forecast = forecastRead ? (said(forecastRead)?.value ?? null) : null;
  const lists = calendarReads.map(said);
  const news = feedReads.map(said);
  const numbersOf = new Map(numbered.map(({ w }, i) => [w.id, said(numberReads[i])?.value ?? []]));

  // The board's calendars as one, an event two of them share listed once.
  // One that hasn't answered yet is neither read nor unreadable.
  const read = lists.flatMap((l) => (l?.value ? [l.value] : []));
  const seen = new Set<string>();
  const events: CalendarEvent[] = [];
  for (const e of read.flat().sort((a, b) => a.start - b.start)) {
    const key = `${e.start}|${e.allDay}|${e.summary}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // What the view draws of it, and nothing else it came with.
    events.push({ summary: e.summary, start: e.start, allDay: e.allDay, ...(e.end === undefined ? {} : { end: e.end }) });
    if (events.length >= MAX_EVENTS) break;
  }
  const troubles: string[] = [];
  const unread = calendarTrouble(lists.filter((l) => l && l.value === null).length, lists.length);
  if (unread) troubles.push(unread);

  const countdowns: AmbientCountdown[] = of("countdown", parts.countdowns).flatMap((c) => c.items.map(({ label, date }) => ({ label, date })));
  const clocks = of("worldClocks", parts.worldClocks)
    .flatMap((w) => w.items)
    .filter((i) => isValidTimeZone(i.timeZone.trim()))
    .slice(0, AMBIENT_CLOCKS)
    .map((i) => ({ label: i.label.trim() || zoneName(i.timeZone.trim()), timeZone: i.timeZone.trim() }));

  // The panels, in the board's order: a feed's headlines, a note, what's
  // coming up where the first calendar or countdown sits, and the numbers
  // together where the first of them sits.
  const panels: AmbientPanel[] = [];
  let numbers: AmbientNumber[] | null = null;
  let comingUp = false;
  for (const row of widgets) {
    const w = row.hidden ? undefined : byId.get(row.id);
    if (!w) continue;
    if (w.type === "feed") {
      const at = feeds.indexOf(w);
      if (at < 0) continue;
      // Not yet answered: its panel keeps its place and says it's being
      // read (#892: it came later, and everything beside it moved), with
      // no word about whether it can be.
      const answer = news[at];
      if (!answer) {
        panels.push({ kind: "news", id: w.id, title: w.title.trim() || "News", items: [], pending: true });
        continue;
      }
      const feed = answer.value;
      const title = w.title.trim() || feed?.title.trim() || "";
      if (!feed) troubles.push(`Can't read ${title || "the news"}`);
      // A feed that answers with no entries has nothing to show, which
      // isn't one that can't be read (#883): no panel, as no box is empty.
      else if (feed.items.length > 0)
        panels.push({
          kind: "news",
          id: w.id,
          title: title || "News",
          items: feed.items.map((i) => ({ title: i.title, at: i.publishedAt, ...(i.source ? { source: i.source } : {}) })),
        });
    } else if (w.type === "notes") {
      if (w.content.trim() !== "") panels.push({ kind: "note", id: w.id, title: w.title.trim(), content: w.content });
    } else if (w.type === "calendar" || w.type === "countdown") {
      const any = w.type === "calendar" ? calendars.includes(w) : w.items.some((i) => isCalendarDate(i.date));
      if (any && !comingUp) panels.push({ kind: "comingUp", id: COMING_UP_ID });
      comingUp ||= any;
    } else if (w.type === "systemStats" || w.type === "integration" || w.type === "api") {
      const items = numbersOf.get(w.id) ?? [];
      if (items.length === 0) continue;
      if (!numbers) {
        numbers = [];
        panels.push({ kind: "numbers", id: NUMBERS_ID, items: numbers });
      }
      numbers.push(...items);
    }
  }

  // Where favorites stand in for the board's apps cards, only the apps
  // those cards show are offered.
  const standIn = parts.favorites && parts.standIn ? of("apps", parts.standIn) : null;

  return {
    now: t,
    weather,
    initialForecast: forecast
      ? {
          current: { temperature: forecast.current.temperature, humidity: forecast.current.humidity, code: forecast.current.code, isDay: forecast.current.isDay },
          daily: forecast.daily.map(({ date, code, max, min }) => ({ date, code, max, min })),
        }
      : null,
    status: parts.status && statusEnabled,
    events: read.length > 0 ? events : null,
    ...(read.length > 0 && read.length < lists.length ? { eventsUnsure: true } : {}),
    // One that has never answered is still being read.
    ...(lists.some((l) => l === undefined) ? { eventsPending: true } : {}),
    // Once each: two untitled feeds that fail both say "Can't read the news".
    troubles: [...new Set(troubles)],
    ...(late ? { late: true } : {}),
    countdowns,
    clocks,
    panels,
    favorites: parts.favorites,
    ...(parts.favorites && statusEnabled ? { appStatus: true } : {}),
    ...(parts.favorites && parts.leftOut.length > 0 ? { leftOut: parts.leftOut } : {}),
    ...(standIn ? { favoriteIds: apps.filter((a) => standIn.some((w) => appMatches(a, w.filter))).map((a) => a.id) } : {}),
  };
}
