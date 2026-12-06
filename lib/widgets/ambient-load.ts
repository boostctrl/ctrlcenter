// The server's half of a kiosk's ambient view (#649): what the board shows,
// read for the view. Only the parts it shows are fetched: the weather, and
// its calendars from today to well past this week. The rest of the board's
// widgets (feeds, system stats, integrations) aren't drawn, so they cost
// nothing here.

import { asCalendar, fetchCalendarRange } from "../calendar-fetch";
import { getCalendarAuth } from "../config";
import { fetchWeather } from "../weather";
import { DAY_MS, type CalendarEvent } from "../calendar";
import { ambientParts, type AmbientCountdown, type AmbientData } from "../ambient";
import type { LayoutWidget } from "../layout";
import type { Settings, WidgetInstance } from "../schema";

// How far ahead the calendars are read: this week, and what's coming up past
// it.
const AHEAD_MS = 60 * DAY_MS;
// What the page carries at most: a busy shared calendar has thousands.
const MAX_EVENTS = 300;

export async function loadAmbient({
  settings,
  widgets,
  instances,
  statusEnabled,
  now,
}: {
  settings: Settings;
  // The board's rows this visitor sees.
  widgets: LayoutWidget[];
  instances: WidgetInstance[];
  statusEnabled: boolean;
  now: Date;
}): Promise<AmbientData> {
  const parts = ambientParts(widgets);
  const t = now.getTime();
  const byId = new Map(instances.map((i) => [i.id, i]));
  const weather = parts.weather && settings.weather.enabled;

  const calendars = parts.calendars
    .map((id) => byId.get(id))
    .filter((c): c is Extract<WidgetInstance, { type: "calendar" }> => c?.type === "calendar" && c.url.trim() !== "");

  const [initialWeather, lists] = await Promise.all([
    weather ? fetchWeather(settings.weather.latitude, settings.weather.longitude, settings.weather.units) : null,
    Promise.all(
      calendars.map(async (cal) => {
        const auth = await getCalendarAuth(cal.id);
        // From a day back, so an event on since yesterday is still read.
        return asCalendar(cal.id, () => fetchCalendarRange(cal.url, t - DAY_MS, t + AHEAD_MS, auth));
      })
    ),
  ]);

  // The board's calendars as one, an event two of them share listed once.
  const seen = new Set<string>();
  const events: CalendarEvent[] = [];
  for (const e of lists.flat().sort((a, b) => a.start - b.start)) {
    const key = `${e.start}|${e.allDay}|${e.summary}`;
    if (seen.has(key)) continue;
    seen.add(key);
    events.push(e);
    if (events.length >= MAX_EVENTS) break;
  }

  const countdowns: AmbientCountdown[] = parts.countdowns.flatMap((id) => {
    const c = byId.get(id);
    return c?.type === "countdown" ? c.items.map(({ label, date }) => ({ label, date })) : [];
  });

  return {
    now: t,
    weather,
    initialWeather: initialWeather ?? null,
    status: parts.status && statusEnabled,
    // A calendar on the board with no address yet is no calendar.
    events: calendars.length > 0 ? events : null,
    countdowns,
    favorites: parts.favorites,
  };
}
