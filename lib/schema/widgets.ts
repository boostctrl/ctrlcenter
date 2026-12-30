// Site-wide weather settings, and the content of the calendar, countdown,
// world clocks, system stats and notes widgets (each a widget instance since
// 3.0, lib/schema/instances.ts).
import { z } from "zod";
import { secretFields } from "./meta";
import { patchOf } from "./input";
import { lenientArray, writtenAs } from "./shared";
import { isCalendarDate } from "../datetime";

// Where the weather is for until someone picks a place.
export const DEFAULT_WEATHER_PLACE = { latitude: 38.9072, longitude: -77.0369, name: "Washington, District of Columbia, US" };

export const weatherSchema = z.object({
  enabled: z.boolean().default(true),
  latitude: z.number().default(DEFAULT_WEATHER_PLACE.latitude),
  longitude: z.number().default(DEFAULT_WEATHER_PLACE.longitude),
  // The place's name, as picked in setup's or General's city search (#741),
  // shown with the weather so it says where it is for. Empty for one set by
  // coordinates, or kept from before 3.6: the weather then names no place.
  place: z.string().trim().max(80).default(""),
  units: z.enum(["imperial", "metric"]).default("imperial"),
  // Whether a visitor's browser asks ipwho.is for a rough location from its
  // IP address on a first visit (#404). On by default, as it always was;
  // off, visitors start at the default location until they set their own.
  ipLocation: z.boolean().default(true),
});

// The name the weather goes by: the one picked, or the default's while the
// coordinates are still the default's (#762), so a new install's weather
// says where it's for. Other coordinates without a name stay unnamed.
export function weatherPlace(w: { latitude: number; longitude: number; place?: string }): string {
  return w.place || (placeChosen(w) ? "" : DEFAULT_WEATHER_PLACE.name);
}
// Whether anyone has picked a place (#1261).
export const placeChosen = (w: { latitude: number; longitude: number; place?: string }): boolean =>
  !!w.place || w.latitude !== DEFAULT_WEATHER_PLACE.latitude || w.longitude !== DEFAULT_WEATHER_PLACE.longitude;

// Agenda widget fed by a published iCal (.ics) URL. Stored leniently; the URL is
// validated on the admin path. No `enabled` flag since 3.0 (#297): the widget
// shows while its layout row does, and an empty URL shows nothing.
// What a calendar's card can show beside its calendar (#1224): what the
// calendar page shows beside them all.
export const CALENDAR_EXTRAS = ["holidays", "notices", "countdowns", "episodes", "movies"] as const;
export type CalendarExtra = (typeof CALENDAR_EXTRAS)[number];

export const calendarSchema = z.object({
  // What the card is headed (#1224), and what the calendar page calls it
  // (#839), on its chip and in an event's details: "Family", "Bins". Left
  // out, "Upcoming" on the card, and there the feed's own name, or "Calendar".
  // Optional, so a widget saved without it (by 3.7 or a script) still saves.
  // A longer one is cut, not dropped for "Calendar" (#1150).
  name: z.string().trim().overwrite((s) => s.slice(0, 40).trimEnd()).optional().catch(undefined),
  // A Google "secret address" or a share link is a credential itself (#380):
  // a backup without secrets blanks it, and a restore takes it back from the
  // instance. A visitor's page never carries it (lib/widgets/public.ts), and
  // config.yaml holds it encrypted (#889).
  url: z.string().default("").register(secretFields, { redact: "blank", exportOnly: true, atRest: true }),
  count: z.number().int().min(1).max(20).default(5),
  // The home-page widget's default view: the upcoming-events agenda (default) or a
  // compact month grid that links through to /calendar. The /calendar page itself
  // defaults to the month view regardless.
  homeView: z.enum(["agenda", "month"]).default("agenda"),
  // Hide the home-page card entirely when there are no events to show (instead of
  // an empty "No upcoming events" card). The dedicated /calendar page still
  // renders its own state.
  hideWhenEmpty: z.boolean().default(false),
  // What it shows beside the calendar's own events, each only to the people
  // the calendar page shows it to. One it doesn't know drops only itself.
  sources: lenientArray(z.enum(CALENDAR_EXTRAS))
    .default(["holidays", "notices"])
    .transform((list) => CALENDAR_EXTRAS.filter((k) => list.includes(k))),
  // Optional Basic-auth credentials for a private CalDAV/WebDAV calendar (e.g. a
  // Nextcloud DAV URL). The password can also come from CTRLCENTER_CALDAV_PASS.
  username: z.string().default("").register(secretFields, { redact: "blank" }),
  password: z.string().default("").register(secretFields, { redact: "blank", credential: true }),
});
export type CalendarConfig = z.infer<typeof calendarSchema>;

// Countdown widget: labeled dates rendered as "in N days" rows. Stored
// leniently (a half-typed row never fails the config load): a date that isn't
// a real YYYY-MM-DD day, like 2026-13-01, is stored empty (#390), and rows
// without a date are ignored at render time.
//
// The date keeps a preprocess from the js-yaml 4 days, when an unquoted
// `date: 2026-09-01` in a hand-edited file parsed as a JS Date and a plain
// z.string() would fail the WHOLE config load. js-yaml 5's core schema keeps
// it a string, but a Date from any other source still folds back to the
// calendar date (UTC midnight, so the ISO slice is that same date); anything
// else non-string degrades to an empty date rather than an error.
export const countdownItemSchema = z.object({
  label: z.string().default(""),
  date: z.preprocess(
    (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v),
    z
      .string()
      .catch("")
      .default("")
      .transform((d) => (isCalendarDate(d) ? d.trim() : ""))
  ).register(writtenAs, { as: z.string().regex(/^(?:\d{4}-\d{2}-\d{2})?$/) }),
});
export const countdownSchema = z.object({
  title: z.string().default("Countdown"),
  // One bad row drops only itself, not the widget (#459).
  items: lenientArray(countdownItemSchema).default([]),
});
export type CountdownConfig = z.infer<typeof countdownSchema>;

// World-clocks widget: labeled IANA time zones rendered as live clocks. Stored
// leniently (a half-typed row never fails the config load); rows without a
// valid time zone are ignored at render time (lib/datetime isValidTimeZone).
export const worldClockItemSchema = z.object({
  label: z.string().default(""),
  timeZone: z.string().default(""),
});
export const worldClocksSchema = z.object({
  title: z.string().default("World clocks"),
  items: lenientArray(worldClockItemSchema).default([]),
});
export type WorldClocksConfig = z.infer<typeof worldClocksSchema>;

// Cap on admin-configured extra disk rows for the System Stats widget (the
// default data-dir row rides on top). Each is one statfs per render — bounded
// like MAX_FEED_URLS, a guard against a hand-edited config fanning the
// collector out. Lives here (not lib/system-stats.ts) because the collector
// imports lib/config, which imports this file — the constant would cycle.
export const MAX_STAT_DISKS = 8;

// The rows a System stats card can have (#1234), in their order on it, and
// those it always had, which it has unless it's set otherwise.
export const STAT_PARTS = ["cpu", "load", "temperature", "memory", "disks", "network", "uptime"] as const;
export type StatPart = (typeof STAT_PARTS)[number];
const FIRST_STAT_PARTS: StatPart[] = ["cpu", "memory", "disks"];

// System Stats widget: CPU / memory / disk usage of the machine (or container)
// running the app. The metrics themselves come from lib/system-stats.ts at
// render time; the config carries only the card title and the admin's extra
// disk rows (the data volume is always one of them). Stored leniently (a half-typed
// row never fails the config load); rows with a blank path are skipped at
// collection time, and unmountable paths are skipped per-row.
export const systemStatsDiskSchema = z.object({
  label: z.string().default(""),
  path: z.string().default(""),
});
export const systemStatsSchema = z.object({
  title: z.string().default("System stats"),
  parts: lenientArray(z.enum(STAT_PARTS)).optional().default([...FIRST_STAT_PARTS]),
  disks: lenientArray(systemStatsDiskSchema).default([]),
});
export type SystemStatsConfig = z.infer<typeof systemStatsSchema>;

// The Notes widget's content: a title and a markdown body (safe subset,
// rendered by lib/markdown.ts — never as raw HTML). No `enabled` flag: the
// widget's layout `hidden` flag governs visibility, and an empty body renders
// nothing. Stored leniently so a hand-edited file always parses.
export const notesSchema = z.object({
  title: z.string().default("Notes"),
  content: z.string().default(""),
});
export type NotesConfig = z.infer<typeof notesSchema>;

// Admin input, derived from the stored schemas above (lib/schema/input.ts).
// Each is a patch: the settings PUT deep-merges it, so only sent keys change.

// Coordinates are bounded on input; the stored schema stays lenient.
export const weatherUpdateSchema = patchOf(weatherSchema).extend({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});
