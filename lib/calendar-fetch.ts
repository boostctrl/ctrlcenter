// Server-side calendar fetching: the time-boxed, size-capped, cached ICS fetch
// behind the home-page agenda and the /calendar page, plus the admin "Test"
// probe. Split from lib/calendar.ts (pure parsing and display helpers) so the
// client components that format events never import network or secret code.
import { createHash } from "node:crypto";
import {
  eventOverAt,
  RECUR_WINDOW_MS,
  expandRecurring,
  parseICS,
  upcomingEvents,
  type CalendarEvent,
} from "./calendar";
import { readCapped, fetchWithTimeout } from "./fetch-body";
import { log, hostOf, errorReason } from "./log";
import { resolveSecret, withoutEnvSecrets } from "./secrets";
import { swrCache } from "./swr-cache";

const CAL_TIMEOUT_MS = 6000;
const CAL_CACHE_TTL_MS = 5 * 60_000;
// Cap the fetched body so a huge or malicious feed can't exhaust server memory —
// the fetch is reachable from anonymous home-page loads. Generous for ICS (real
// feeds are well under 1 MB).
const CAL_MAX_BYTES = 5 * 1024 * 1024;

// Parsed-event cache keyed by URL and credentials (see cacheKey), so the
// homepage (force-dynamic) doesn't make a blocking third-party request on every
// render. Stale-while-revalidate with one in-flight refetch per key and
// stale-on-failure (see lib/swr-cache.ts).
const calendars = swrCache<CalendarEvent[]>("calendar", CAL_CACHE_TTL_MS);

export type CalendarAuth = { username?: string; password?: string };

// CTRLCENTER_CALDAV_PASS belongs to one calendar: the one 2.x had, which the
// 3.0 migration made the instance with this id (#297). Every other calendar
// widget fetches with only its own stored credentials, so the env password is
// never sent to a host it wasn't set for.
export const ENV_CALENDAR_ID = "calendar";
export function asCalendar<T>(instanceId: string, fn: () => Promise<T>): Promise<T> {
  return instanceId === ENV_CALENDAR_ID ? fn() : withoutEnvSecrets(fn);
}

// Build the request headers, attaching Basic auth for a private calendar. The
// password may come from CTRLCENTER_CALDAV_PASS to keep it out of config.yaml.
function calendarHeaders(auth?: CalendarAuth): Record<string, string> {
  const headers: Record<string, string> = { Accept: "text/calendar, */*" };
  const user = auth?.username?.trim();
  if (user) {
    const pass = resolveSecret("CTRLCENTER_CALDAV_PASS", auth?.password ?? "");
    headers.Authorization =
      "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
  }
  return headers;
}

// A calendar's cache key: its URL, plus a digest of the credentials the request
// sends. Keyed by URL alone, a widget without credentials was served the events
// another widget had fetched with them (#461). A digest, so the credential
// itself never sits in the cache's keys.
function cacheKey(target: string, headers: Record<string, string>): string {
  const auth = headers.Authorization;
  if (!auth) return target;
  return `${target} ${createHash("sha256").update(auth).digest("hex")}`;
}

// GET a URL (time-boxed, size-capped) and return its ICS body, or a short reason
// it isn't usable — so callers can tell "served ICS" from a WebDAV collection /
// HTTP error / oversized body, and surface that to the admin.
async function getIcs(
  target: string,
  headers: HeadersInit
): Promise<{ text: string | null; error: string | null }> {
  try {
    const res = await fetchWithTimeout(target, { headers }, CAL_TIMEOUT_MS);
    if (!res.ok) return { text: null, error: `HTTP ${res.status}` };
    const text = await readCapped(res, CAL_MAX_BYTES);
    if (text === null) return { text: null, error: "Response too large" };
    if (!text.includes("BEGIN:VCALENDAR"))
      return { text: null, error: "Not an iCalendar feed" };
    return { text, error: null };
  } catch (e) {
    const aborted = e instanceof Error && e.name === "AbortError";
    log.warn("calendar fetch error", { host: hostOf(target), reason: errorReason(e) });
    return { text: null, error: aborted ? "Timed out" : "Couldn't connect" };
  }
}

// Request a calendar's ICS. A plain GET handles published .ics feeds; if that
// doesn't return ICS (a CalDAV/WebDAV *collection* URL serves an XML/HTML
// listing instead), retry with `?export`, which Nextcloud/ownCloud/Radicale/
// Baikal use to emit the collection as a single ICS. Keeps the first error if
// both attempts fail (usually the more informative one).
async function requestIcs(
  target: string,
  headers: HeadersInit
): Promise<{ text: string | null; error: string | null }> {
  const first = await getIcs(target, headers);
  if (first.text || /[?&]export(=|&|$)/i.test(target)) return first;
  const sep = target.includes("?") ? "&" : "?";
  const second = await getIcs(`${target}${sep}export`, headers);
  return second.text ? second : first;
}

// Fetch + parse a calendar's raw (unexpanded) VEVENTs, cached for a few minutes
// so repeated home/calendar renders don't each hit the third-party feed. Returns
// [] for a non-http(s) URL; on a fetch/parse failure serves the last good cache
// if there is one, else []. Never throws. `webcal://` URLs are normalized to
// https. Shared by fetchCalendar (upcoming) and fetchCalendarRange (month grid).
//
// Stale-while-revalidate: an existing entry — even one past its TTL — is served
// immediately with the refetch running behind the response; only a cold cache
// blocks the render on the third-party fetch (previously every lapsed TTL did).
async function loadParsedEvents(
  url: string,
  auth?: CalendarAuth
): Promise<CalendarEvent[]> {
  return (await readParsedEvents(url, auth)) ?? [];
}

// The same, telling a calendar that can't be read (null: an address that
// isn't http(s), or one that has never answered with a calendar) from one
// with nothing in it.
async function readParsedEvents(
  url: string,
  auth?: CalendarAuth
): Promise<CalendarEvent[] | null> {
  const target = url.trim().replace(/^webcal:\/\//i, "https://");
  if (!/^https?:\/\//i.test(target)) return null;
  // Only a successful ICS parse replaces the entry; a failure (undefined)
  // keeps serving the last good one.
  const headers = calendarHeaders(auth);
  const events = await calendars.get(cacheKey(target, headers), async () => {
    const { text } = await requestIcs(target, headers);
    return text ? parseICS(text) : undefined;
  });
  return events ?? null;
}

// Expand a parsed feed over a window, or [] if that fails. expandRecurring
// already drops a series that throws; this is the backstop that keeps the
// "never throws" below true end to end, since the widget loader and the
// /calendar page call these without a catch and one bad event in a feed used
// to break every page showing it (#381).
function expandSafely(
  events: CalendarEvent[],
  from: number,
  to: number
): CalendarEvent[] {
  try {
    return expandRecurring(events, from, to);
  } catch (e) {
    log.warn("calendar expand error", { reason: errorReason(e) });
    return [];
  }
}

// The next `count` upcoming events (recurring series expanded over the near
// window). Best-effort; never throws.
export async function fetchCalendar(
  url: string,
  count = 5,
  auth?: CalendarAuth
): Promise<CalendarEvent[]> {
  const now = Date.now();
  const events = await loadParsedEvents(url, auth);
  const expanded = expandSafely(events, now, now + RECUR_WINDOW_MS);
  return upcomingEvents(expanded, now, count);
}

// Every event overlapping [from, to] — past and future, no count cap — sorted by
// start. For the month grid, which shows a whole month rather than only what's
// next. Recurring series are expanded across the range. Best-effort; never throws.
export async function fetchCalendarRange(
  url: string,
  from: number,
  to: number,
  auth?: CalendarAuth
): Promise<CalendarEvent[]> {
  return (await readCalendarRange(url, from, to, auth)) ?? [];
}

// The same range, or null when the calendar can't be read, for a view that
// says so in place of "nothing on" (the kiosk's ambient view, #847). A
// calendar that answered once keeps its last good events while it's down.
// Never throws.
export async function readCalendarRange(
  url: string,
  from: number,
  to: number,
  auth?: CalendarAuth
): Promise<CalendarEvent[] | null> {
  const events = await readParsedEvents(url, auth);
  if (!events) return null;
  const expanded = expandSafely(events, from, to);
  return expanded
    .filter(
      // A day's slack for an all-day event, whose day ends in the reader's
      // zone (#849): the month grid places it by its date.
      (e) => eventOverAt(e) > from && e.start < to
    )
    .sort((a, b) => a.start - b.start);
}

// Fresh (uncached) reachability check for the admin: does the URL serve a parsable
// calendar, and how many upcoming events does it have? Returns a short error
// otherwise. Never throws.
export async function probeCalendar(
  url: string,
  auth?: CalendarAuth
): Promise<{ ok: boolean; count: number; error?: string }> {
  const target = url.trim().replace(/^webcal:\/\//i, "https://");
  if (!/^https?:\/\//i.test(target)) {
    return { ok: false, count: 0, error: "URL must start with http(s) or webcal" };
  }
  const { text, error } = await requestIcs(target, calendarHeaders(auth));
  if (!text) return { ok: false, count: 0, error: error ?? "Fetch failed" };
  let events: CalendarEvent[];
  try {
    events = parseICS(text);
  } catch (e) {
    log.warn("calendar parse error", { host: hostOf(target), reason: errorReason(e) });
    return { ok: false, count: 0, error: "Couldn't read the calendar" };
  }
  const now = Date.now();
  const upcoming = upcomingEvents(
    expandSafely(events, now, now + RECUR_WINDOW_MS),
    now,
    100
  );
  return { ok: true, count: upcoming.length };
}
