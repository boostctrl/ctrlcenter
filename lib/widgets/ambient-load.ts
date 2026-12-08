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

import { asCalendar, readCalendarRange } from "../calendar-fetch";
import { getCalendarAuth } from "../config";
import { fetchFeeds } from "../feed";
import { fetchForecast } from "../weather";
import { DAY_MS, type CalendarEvent } from "../calendar";
import { isCalendarDate, isValidTimeZone, zoneName } from "../datetime";
import { appMatches } from "../groups";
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
}: {
  settings: Settings;
  // The board's rows a visitor sees, and the widgets behind them.
  widgets: LayoutWidget[];
  instances: WidgetInstance[];
  // The apps a visitor sees.
  apps: AppItem[];
  statusEnabled: boolean;
  now: Date;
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

  const [forecast, lists, news, stats, api, tiles] = await Promise.all([
    // The same forecast the weather page reads, so the two share its cache.
    weather ? fetchForecast(settings.weather.latitude, settings.weather.longitude, settings.weather.units) : null,
    Promise.all(
      calendars.map(async (cal) => {
        const auth = await getCalendarAuth(cal.id);
        // From a day back, so an event on since yesterday is still read.
        return asCalendar(cal.id, () => readCalendarRange(cal.url, t - DAY_MS, t + AHEAD_MS, auth));
      })
    ),
    Promise.all(feeds.map((f) => fetchFeeds(feedUrls(f), f.count))),
    loadSystemStats(asVisitor),
    loadApiViews(asVisitor),
    loadIntegrationTiles(asVisitor),
  ]);

  // The board's calendars as one, an event two of them share listed once.
  const read = lists.filter((l): l is CalendarEvent[] => l !== null);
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
  const unread = calendarTrouble(lists.length - read.length, lists.length);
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
      const feed = news[at];
      const title = w.title.trim() || feed?.title.trim() || "";
      if (!feed || feed.items.length === 0) troubles.push(`Can't read ${title || "the news"}`);
      else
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
      const tile = tiles.integrationTiles?.[w.id];
      const view = api.apiViews?.[w.id];
      const items =
        w.type === "systemStats"
          ? statNumbers(w.title, stats.systemStats[w.id] ?? null)
          : w.type === "api"
            ? view
              ? apiNumbers(w.title, view)
              : []
            : tile
              ? [tileNumber(tile)]
              : [];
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
    // Once each: two untitled feeds that fail both say "Can't read the news".
    troubles: [...new Set(troubles)],
    countdowns,
    clocks,
    panels,
    favorites: parts.favorites,
    ...(standIn ? { favoriteIds: apps.filter((a) => standIn.some((w) => appMatches(a, w.filter))).map((a) => a.id) } : {}),
  };
}
