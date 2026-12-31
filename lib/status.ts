// Shared types + helpers for app reachability checks. The /api/status endpoint
// pings each app URL and returns a StatusResponse; the dashboard dots, the
// dashboard health pill, and the /status page all consume it.

import { daysBetween, formatInZone, formatRangeInZone, isValidTimeZone, timeOpts, withZone, type TimeFormat } from "./datetime";
import { addressPort, checkPort } from "./check-port";
import { isHttpReason } from "./check-failure";
import { checkedUrl } from "./urls";
import type { AppItem } from "./schema";

// One app's reachability: `up` is false only on a network error or timeout (a
// reachable host that answers 401/403/5xx still counts as up). `status` is the
// HTTP code when reachable, `ms` the round-trip time.
export type AppStatus = {
  up: boolean;
  status: number | null;
  ms: number;
  // Up, but with something to fix (#294): a TLS certificate near expiry, or a
  // proxy's 502 or 504 passing an "Any response" check (#667). Counts as up
  // for uptime and alerts; shown amber with this text.
  warning?: string;
  // Down, but inside a maintenance window for this app (#293): shown as "Under
  // maintenance" in a neutral colour, not as an outage.
  maintenance?: boolean;
  // Up, inside such a window (#1486): its card says so, and everything that
  // counts has it up. Not sent to a visitor (forVisitor).
  planned?: boolean;
  // Down with no answer, and why (#666): "Name not found", "Connection
  // refused", "Timed out after 5s". Only ever from the fixed list in
  // check-failure.ts, so it is safe on a public page and in an alert.
  reason?: string;
  // Nothing was timed (#766): a push check makes no request, so its `ms` is
  // no latency, and is kept out of the latency figures.
  untimed?: boolean;
  // Neither up nor down yet (#766): a push app nothing has pinged, within
  // its first interval. Not recorded, published or alerted on, so pages
  // show it as waiting for its first check.
  pending?: boolean;
  // When the outage it's in began, as the poller marked it (AppHistory's
  // downSince): only in /api/status's answer, and only for one that's down
  // (#819: the wall and the Status page's summary said what was down, not
  // since when).
  downSince?: number;
  // The last answer in the household's words, in place of the code and the
  // reason (#1183): what anyone but an admin is sent (forHousehold).
  answer?: string;
};

// What a check depends on, as a string: equal signatures mean a stored result
// still describes the app as configured now (#278). Here, not beside the
// checks, so the admin's pages can tell a saved change to how an app is
// checked from one that leaves it be (#895).
export function checkSignature(
  app: Pick<AppItem, "url" | "expectStatus" | "checkType" | "port" | "keyword"> &
    Partial<Pick<AppItem, "jsonQuery" | "dnsName" | "certWarnDays" | "checkUrl">>
): string {
  return JSON.stringify([
    // An app that moved and is checked where it was is checked the same.
    checkedUrl(app),
    app.expectStatus,
    app.checkType,
    app.port,
    app.keyword,
    app.jsonQuery,
    // Only when set, so a stored result from before #780 still matches.
    ...(app.dnsName?.trim() ? [app.dnsName.trim()] : []),
    app.certWarnDays,
  ]);
}

// How long an app's last check took (#1231), "142 ms": null before the first
// has come, while it's down, and where nothing is timed.
export const tookWords = (s: AppStatus | undefined): string | null => (s?.up && !s.pending && !s.untimed ? `${s.ms} ms` : null);

// What a check asks, as a string: another one means its results from before
// answer another question, which the history marks (#1196). Only what its
// kind of check uses, so a new certificate warning, or a keyword kept from a
// check since switched, changes nothing. It's stored (hashed) between runs,
// so a new part goes in only when it's set: otherwise an upgrade would mark
// every app.
export function checkQuestion(
  app: Pick<AppItem, "url"> & Partial<Pick<AppItem, "expectStatus" | "checkType" | "port" | "keyword" | "jsonQuery" | "dnsName" | "checkUrl">>
): string {
  const type = app.checkType ?? "http";
  const address = checkedUrl(app).trim();
  // As the check reads them: a slash or a space more asks the same thing.
  if (type === "push") return JSON.stringify([type]);
  if (type === "http" || type === "keyword" || type === "json") {
    const looksFor = type === "keyword" ? app.keyword?.trim().toLowerCase() : type === "json" ? app.jsonQuery?.trim() : "";
    let url = address;
    try {
      url = new URL(url).href;
    } catch {
      // Not an address: as it's written.
    }
    return JSON.stringify([type, url, (app.expectStatus ?? "").trim(), looksFor ?? ""]);
  }
  let host = address;
  try {
    host = new URL(host).hostname;
  } catch {
    // Not an address: as it's written.
  }
  const name = type === "dns" ? (app.dnsName ?? "").trim() : "";
  return JSON.stringify([type, host, checkPort(type, app.port, addressPort(address)), ...(name ? [name] : [])]);
}

// A real outage: down and not under maintenance.
export function isOutage(s: Pick<AppStatus, "up" | "maintenance">): boolean {
  return !s.up && !s.maintenance;
}

// A status keyed by the app id it belongs to.
// `checkedAt` is when it was checked, as apps are each at their own interval;
// a push check has none, being worked out as it's asked for.
export type StatusResult = AppStatus & { id: string; checkedAt?: number };

// The /api/status payload. `checkedAt` is when the oldest of the results came
// in; `latestCheck` says when the newest did.
// `nextCheckAt` is when the first of them is due again, for one who asks
// before then (#1395); without it, none is on a schedule.
// `planned`: the apps in a maintenance window that no check answers for, as
// one that isn't monitored (#1527), for an account that can see them.
// `integrations`: what's wrong with those, for a signed-in admin (#916).
export type StatusResponse = { checkedAt: number; nextCheckAt?: number; results: StatusResult[]; planned?: string[]; integrations?: StatusTrouble };

// How many integrations have something wrong, the name where it's one, and
// whether they're broken, don't answer, or are some of each
// (lib/status-trouble.ts).
export type StatusTrouble = { count: number; name?: string; how: "broken" | "silent" | "both" };
const TROUBLE_WORDS = { broken: ["needs fixing", "need fixing"], silent: ["isn't answering", "aren't answering"], both: ["needs a look", "need a look"] };
export const troubleWords = ({ count, name, how }: StatusTrouble): string => `${name ?? `${count}\u00a0integrations`} ${TROUBLE_WORDS[how][count === 1 ? 0 : 1]}`;

// When anything was last checked, for a page of them all: with the oldest, an
// outage under a minute old was on a page "Checked 3m ago" (#1403).
export function latestCheck(s: StatusResponse): number {
  return Math.max(s.checkedAt, ...s.results.flatMap((r) => r.checkedAt ?? []));
}

// What asking again says, when the statuses are as they were (#1395): a
// visitor's Refresh reads them again and starts no check.
export function upToDateWords(nextCheckAt: number | undefined, now: number): string {
  if (nextCheckAt === undefined) return "Up to date.";
  const minutes = Math.round((nextCheckAt - now) / 60_000);
  const when = minutes < 1 ? "in less than a minute" : `in about ${minutes} minute${minutes === 1 ? "" : "s"}`;
  return `Up to date. The next check is ${when}.`;
}

export type StatusSummary = {
  up: number;
  down: number;
  maintenance: number;
  total: number;
  allUp: boolean;
};

// Roll a set of per-app results up into overall counts for the summary banner
// and dashboard pill. Takes anything carrying an `up` flag. Empty input is
// treated as "nothing to report" (not all up), so a pre-first-poll page doesn't
// flash "all systems operational". An app down for maintenance (#293) counts
// apart, and doesn't break "all up".
export function summarize(results: { up: boolean; maintenance?: boolean }[]): StatusSummary {
  const total = results.length;
  const up = results.filter((r) => r.up).length;
  const maintenance = results.filter((r) => !r.up && r.maintenance).length;
  const down = total - up - maintenance;
  return { up, down, maintenance, total, allUp: total > 0 && down === 0 };
}

// Whether an HTTP status code satisfies an app's `expectStatus` spec — a comma
// list of codes and inclusive ranges, e.g. "200-299, 301, 401". An empty/blank
// spec matches anything (any reachable host counts as up).
export function matchesStatus(code: number, spec: string): boolean {
  const trimmed = spec.trim();
  if (!trimmed) return true;
  return trimmed.split(",").some((tokenRaw) => {
    const token = tokenRaw.trim();
    if (!token) return false;
    const range = /^(\d{3})\s*-\s*(\d{3})$/.exec(token);
    if (range) {
      const lo = Number(range[1]);
      const hi = Number(range[2]);
      return code >= Math.min(lo, hi) && code <= Math.max(lo, hi);
    }
    return /^\d{3}$/.test(token) && Number(token) === code;
  });
}

// A reverse proxy's own answer for an app behind it that didn't respond
// (#667): 502 Bad Gateway, 504 Gateway Timeout. 503 is left out: apps send it
// themselves for maintenance, so it would be noise.
const GATEWAY_CODES = new Set([502, 504]);

// An HTTP check on "Any response" that passed on one of those. It counts as up,
// as the admin chose, but the app behind the proxy isn't answering, so it
// carries a warning and the admin's pages point at the fix.
export function passingOnGateway(
  app: { checkType?: string; expectStatus?: string },
  s: Pick<AppStatus, "up" | "status"> | null | undefined
): boolean {
  return (
    Boolean(s?.up) &&
    (app.checkType ?? "http") === "http" &&
    !(app.expectStatus ?? "").trim() &&
    s?.status != null &&
    GATEWAY_CODES.has(s.status)
  );
}

// An HTTP check down on a sign-in page's answer (401 or 403): the app is there,
// and "2xx & 3xx + sign-in" counts it as up (#1400).
export function downOnSignIn(app: { checkType?: string }, s: Pick<AppStatus, "up" | "status"> | null | undefined): boolean {
  return s?.up === false && (app.checkType ?? "http") === "http" && (s.status === 401 || s.status === 403);
}

// The warning's words: shown on the status page and in the alert, so they say
// what a visitor can follow and nothing about settings.
export const gatewayWarning = (code: number): string => `Its proxy answered HTTP ${code}: the app behind it isn't responding`;
// And without the proxy's code, which is an admin's clue as a check's is.
const warningInPlainWords = (warning: string): string => warning.replace(/^Its proxy answered HTTP \d+: the app behind it/, "The app behind its proxy");

// The ways an app's reachability can be checked. `http` (and `keyword`, which
// also matches the response body) speak HTTP and honour `expectStatus`; `tcp`,
// `dns`, and `icmp` derive their target host from the app URL. Shared so the
// schema enum, the checker, and the admin picker stay in sync.
export const CHECK_TYPES = [
  { key: "http", label: "HTTP" },
  { key: "tcp", label: "TCP port" },
  { key: "keyword", label: "Keyword" },
  { key: "dns", label: "DNS" },
  { key: "icmp", label: "Ping (ICMP)" },
  { key: "json", label: "JSON query" },
  { key: "push", label: "Push (heartbeat)" },
  { key: "tls", label: "TLS certificate" },
] as const;
export type CheckType = (typeof CHECK_TYPES)[number]["key"];

// What the DNS check asks the server at the app's address to resolve when
// the app names nothing (`dnsName`): a stable, guaranteed-registered name any
// recursive resolver answers, so it measures whether the server answers
// rather than whether one record exists (#700). An app's own `dnsName`
// checks that name instead, and is down when the server can't resolve it
// (#780).
export const DNS_PROBE_NAME = "example.com";

// A name a DNS check can ask for (#780): letters, digits and hyphens in dot-
// separated labels of up to 63, 253 in all, and an optional final dot, such
// as home.lan or nas.example.com. Shared by the schema, the check and the
// admin's field, which says what's wrong with one that isn't.
export const DNS_NAME_MAX = 253;
export function dnsNameProblem(v: string): string | null {
  const name = v.endsWith(".") ? v.slice(0, -1) : v;
  if (!name) return "A name to look up is a host name, like home.lan.";
  // An address isn't a name: asked for, it never resolves. No top-level
  // name is all digits, so that rules out every IPv4 address too.
  const labels = name.split(".");
  if (name.includes(":") || /^\d+$/.test(labels[labels.length - 1])) {
    return "That's an address. Enter the name that should resolve to it, like home.lan.";
  }
  if (/^[a-z]+:\/\//i.test(name) || name.includes("/")) return "Enter the name alone, without http:// or a path, like home.lan.";
  if (/\s/.test(name)) return "A name has no spaces: home.lan, not home lan.";
  if (name.length > DNS_NAME_MAX) return `A name is at most ${DNS_NAME_MAX} characters.`;
  if (labels.some((l) => l === "")) return "A name has no empty part: one dot between each, like nas.home.lan.";
  if (labels.some((l) => l.length > 63)) return "Each part of a name, between the dots, is at most 63 characters.";
  if (labels.some((l) => /[^a-z0-9_-]/i.test(l))) {
    return "A name uses only letters a to z, digits and hyphens. For an accented name, enter its xn-- form.";
  }
  if (labels.some((l) => l.startsWith("-") || l.endsWith("-"))) return "A part of a name doesn't start or end with a hyphen.";
  return null;
}
export const isDnsName = (v: string): boolean => dnsNameProblem(v) === null;
export const CHECK_TYPE_KEYS = CHECK_TYPES.map((c) => c.key) as [
  CheckType,
  ...CheckType[],
];

// --- Uptime history (the background poller + /api/status/history) ---

// Uptime percentage (0–100) over a window, or null when there's no data for it.
export type UptimeWindows = {
  h1: number | null;
  d1: number | null;
  d7: number | null;
  d30: number | null;
  d90: number | null;
};

// Latency (round-trip `ms`) rolled up over a window. `avg` and `max` are whole
// milliseconds. Only *up* checks contribute — a down check's `ms` is its
// time-to-failure (usually the full request timeout) and would drag the average
// up toward that ceiling, so those samples are dropped when recording (see
// recordResults in status-history/store.ts).
export type LatencyStat = { avg: number; max: number };

// The same set of windows as UptimeWindows, but for latency; null where a window
// has no up-check samples (server was off, app didn't exist yet, or the app was
// down the whole time). Parallel to UptimeWindows so the /status page reads the
// two with the same range key.
export type LatencyWindows = {
  h1: LatencyStat | null;
  d1: LatencyStat | null;
  d7: LatencyStat | null;
  d30: LatencyStat | null;
  d90: LatencyStat | null;
};

// The time ranges offered by the /status page toggle (and the admin-configurable
// default). Keys map to UptimeWindows fields. Shared so the toggle, the schema
// enum, and the admin picker stay in sync.
export const STATUS_RANGES = [
  { key: "h1", label: "1h" },
  { key: "d1", label: "24h" },
  { key: "d7", label: "7d" },
  { key: "d30", label: "30d" },
  { key: "d90", label: "90d" },
] as const;
export type StatusRangeKey = (typeof STATUS_RANGES)[number]["key"];
export const STATUS_RANGE_KEYS = STATUS_RANGES.map((r) => r.key) as [
  StatusRangeKey,
  ...StatusRangeKey[],
];

// The range an address asks for (`?range=`), by its label or its key: a
// badge's, and the page a status card's row opens (#1256). Null when it's
// none of them, and the reader's own default holds.
export const askedRange = (asked: string | string[] | null | undefined): StatusRangeKey | null =>
  STATUS_RANGES.find((r) => r.key === asked || r.label === asked)?.key ?? null;

// The window length in milliseconds each range's toggle covers, keyed like
// STATUS_RANGES. It lives beside the ranges on purpose: the /status page reads
// it both to know a range's span and to decide whether an app's history is too
// short to actually back that range's uptime % (the "since …" coverage note in
// StatusPage). Keeping the durations here means the toggle and that annotation
// can never disagree about how long "90d" is.
export const STATUS_RANGE_MS: Record<StatusRangeKey, number> = {
  h1: 60 * 60 * 1000, // 1 hour
  d1: 24 * 60 * 60 * 1000, // 24 hours
  d7: 7 * 24 * 60 * 60 * 1000, // 7 days
  d30: 30 * 24 * 60 * 60 * 1000, // 30 days
  d90: 90 * 24 * 60 * 60 * 1000, // 90 days
};

// The windows a board's status card gives uptime over (#1227), each with its
// strip of bars: an hour each over a day, 7 over a week, 30 over a month.
// Each is among the Status page's own too, which its rows open (#1256).
export const CARD_RANGES = [
  { key: "d1", label: "24 hours", ms: STATUS_RANGE_MS.d1 },
  { key: "d7", label: "7 days", ms: STATUS_RANGE_MS.d7 },
  { key: "d30", label: "30 days", ms: STATUS_RANGE_MS.d30 },
] as const satisfies readonly { key: StatusRangeKey; label: string; ms: number }[];
export type CardRangeKey = (typeof CARD_RANGES)[number]["key"];
export const CARD_RANGE_KEYS = CARD_RANGES.map((r) => r.key) as [CardRangeKey, ...CardRangeKey[]];
export const cardRange = (key: CardRangeKey) => CARD_RANGES.find((r) => r.key === key)!;
export const CARD_BARS = 24;
// How many apps its list has room for; the rest are on the Status page, and
// what's down is never among them, being first.
export const STATUS_LISTED = 12;

// Every timeline renders this many bars, whatever the range: the server buckets
// each range's window into the same fixed count so every view draws an
// identically-sized heartbeat strip instead of a different length (and pill
// size) per range. The pills are flex-1 within a fixed-width strip, so this
// count sets how many/how wide the pills are without changing the strip's
// footprint — fewer, wider pills read more cleanly than a dense comb.
export const TIMELINE_BARS = 30;

// The per-service detail page's large graph resolution (#150): the full-width
// canvas affords finer buckets than the row strip's 30 — 90 on the 24h view is
// a 16-minute bucket. Same fixed-count-per-range rule as TIMELINE_BARS.
export const DETAIL_BARS = 90;

// One bar in a timeline: uptime % for that bucket, or null if nothing was
// recorded (server off, or before this app existed). `at` is `YYYY-MM-DD` for a
// daily bar, `YYYY-MM-DDThh` for an hourly one, or `YYYY-MM-DDThh:mm` for a
// single recent poll. The last two are UTC instants (produced via
// toISOString); a daily bar's date is a calendar day in the zone the history
// was requested for — the day-scale strips are aligned to that zone's
// midnights (#401), and a bar of several days carries its first date.
// `ms` is the average up-check latency for that bucket, or null when the bucket
// has no up-check samples (empty, or down the whole time) — see fixedBars* in
// status-history/aggregate.ts.
// `maint` marks a bar that holds maintenance downtime (#293) and no real
// downtime: it's drawn in a neutral colour rather than by its uptime.
export type BarPoint = { at: string; uptime: number | null; ms: number | null; maint?: boolean; changed?: number; before?: Pick<BarPoint, "uptime" | "ms" | "maint"> };

// Format a BarPoint's `at` for the timeline tooltip in the visitor's time zone,
// so the status page reads in the same zone as the rest of the app instead of
// UTC. The minute/hour bars are real instants and are converted to local time; a
// daily bar is already a calendar date in the visitor's zone (the server
// aligned it there, #401) and is shown as-is. Falls back to UTC if the zone
// is invalid.
//
// `spanMs` is the bucket's width: a sub-day bucket spans a real interval (48
// minutes on the 24h view), so passing its width labels the whole RANGE ("Jul
// 7, 5:54 – 6:42 PM") instead of implying an instant. A daily bar of several
// days (the 90d row strip's are three) shows the dates it covers, last day
// inclusive ("Oct 10 – 12"); a single day stays a single date.
//
// `tag` names the zone after a label with a clock time in it, where the
// visitor's zone isn't the site's (#747); a date alone goes without.
//
// `within` narrows a sub-day range to the instants there's data for (#769):
// from the first check, up to now. A bar before the first check in its hour
// takes the hour's ratio, so the worst bar could name a window that began
// before anything was checked, or that ends in the future.
export function formatBarLabel(
  at: string,
  timeZone: string,
  spanMs?: number,
  tag = "",
  within?: { from?: number | null; to?: number },
  format: TimeFormat = "12h"
): string {
  // Single poll: `YYYY-MM-DDThh:mm` → local date + time.
  if (at.length >= 16) {
    const opts: Intl.DateTimeFormatOptions = {
      month: "short", day: "numeric", ...timeOpts(format),
    };
    const start = new Date(`${at}:00Z`);
    // With a bucket width, show the range it covers instead of an instant.
    if (spanMs && spanMs > 0) {
      let from = start.getTime();
      let to = from + spanMs;
      if (within?.from != null && within.from > from && within.from < to) from = within.from;
      if (within?.to != null && within.to < to && within.to > from) to = within.to;
      return withZone(formatRangeInZone(new Date(from), new Date(to), timeZone, opts), tag);
    }
    return withZone(formatInZone(start, timeZone, opts), tag);
  }
  // Hourly bucket: `YYYY-MM-DDThh` → local date + hour.
  if (at.includes("T")) {
    return withZone(
      formatInZone(new Date(`${at}:00:00Z`), timeZone, {
        month: "short", day: "numeric", ...(format === "24h" ? timeOpts(format) : { hour: "numeric", hour12: true }),
      }),
      tag
    );
  }
  // Daily bucket: a calendar date — prettify it without shifting the zone.
  const day = new Date(`${at}T00:00:00Z`);
  const dateOpts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
  const days = spanMs && spanMs > 0 ? Math.round(spanMs / STATUS_RANGE_MS.d1) : 1;
  let first = day.getTime();
  let last = first + (days - 1) * STATUS_RANGE_MS.d1;
  // A bar of several days narrowed to the days there's data for (#875): a
  // 90d bar for a check added today said "Dec 6 – 8".
  if (within?.from != null) {
    const from = calendarDay(within.from, timeZone);
    if (from > first && from <= last) first = from;
  }
  if (within?.to != null) {
    const to = calendarDay(within.to, timeZone);
    if (to < last && to >= first) last = to;
  }
  if (last > first) return formatRangeInZone(new Date(first), new Date(last), "UTC", dateOpts);
  return formatInZone(new Date(first), "UTC", dateOpts);
}

// An instant's calendar day in a zone, as a UTC midnight, to compare with a
// daily bar's date.
function calendarDay(ms: number, timeZone: string): number {
  const [m, d, y] = formatInZone(new Date(ms), timeZone, { year: "numeric", month: "2-digit", day: "2-digit" }).split("/");
  return Date.UTC(Number(y), Number(m) - 1, Number(d));
}

// How long each bar of a strip lasts: its range's window shared out. A 24h
// or a 7d strip starts on the hour its figure counts from (#1258), up to an
// hour short of the whole window, so its bars go by their own starts.
export function barSpan(points: readonly Pick<BarPoint, "at">[], range: StatusRangeKey): number {
  const even = STATUS_RANGE_MS[range] / points.length;
  if ((range !== "d1" && range !== "d7") || points.length < 2) return even;
  const start = (p: Pick<BarPoint, "at">) => Date.parse(`${p.at}:00Z`);
  const own = (start(points[points.length - 1]) - start(points[0])) / (points.length - 1);
  return own > 0 ? own : even;
}

// A strip without the bars that were over before the app's first check. A bar
// shorter than an hour takes its hour's ratio, so in an app's first day one
// said it was down, or up, at a time nothing had checked it yet.
export function barsSince(points: BarPoint[], range: StatusRangeKey, first: number | null | undefined): BarPoint[] {
  if (!first || points.length === 0 || points[0].at.length < 16) return points;
  const span = barSpan(points, range);
  const over = (p: BarPoint) => Date.parse(`${p.at}:00Z`) + span <= first;
  return over(points[0]) ? points.map((p) => (over(p) && (p.uptime !== null || p.maint) ? { at: p.at, uptime: null, ms: null } : p)) : points;
}

// Build the timeline strip's screen-reader summary from its bars, so the whole
// heartbeat carries one spoken text alternative (an `aria-label` on the
// `role="img"` strip) instead of thirty silent, mouse-only tooltips — see the
// Timeline in StatusPage. Calls out the strip's worst bucket by the time range
// it spans, reusing formatBarLabel so the callout reads in the visitor's zone
// like every other timeline label. Live up/down is NOT part of the summary:
// the strip is history only (#141), and the row's detail line ("Unreachable
// for 23m") already announces the live state. The all-empty strip (no bucket
// has data) is described plainly rather than as a fabricated 0%.
//
// `windowPct` is the row's displayed windowed uptime % — pass it so the spoken
// figure matches the number rendered beside the strip exactly. The fallback (a
// plain mean of the data-bearing buckets) weighs every bucket equally whatever
// its sample count, so it can drift a few tenths from the windowed figure and
// a screen-reader user would hear two slightly different numbers for one row.
export function timelineSummary(
  points: BarPoint[],
  timeZone: string,
  range: StatusRangeKey,
  windowPct?: number | null,
  tag = "",
  // The first check and now (#769), to keep the worst window within them.
  within?: { from?: number | null; to?: number },
  format: TimeFormat = "12h"
): string {
  const rangeLabel = STATUS_RANGES.find((r) => r.key === range)?.label ?? "";
  const last = points.findLastIndex((p) => p.changed !== undefined);
  const change = last >= 0 ? `, check changed ${withZone(formatInZone(new Date(points[last].changed!), timeZone, { month: "short", day: "numeric", ...timeOpts(format) }), tag)}` : "";
  const withData = points.filter(
    (p): p is BarPoint & { uptime: number } => p.uptime != null
  );
  if (withData.length === 0) {
    return `${rangeLabel} uptime timeline: ${last >= 0 ? "no uptime yet" : "no data yet"}${change}`;
  }
  // Since its check last changed (#1196), as the figure is.
  const after = withData.filter((p) => points.indexOf(p) >= last);
  const read = last >= 0 ? after : withData;
  if (read.length === 0) return `${rangeLabel} uptime timeline: no uptime yet${change}`;
  const avg = read.reduce((sum, p) => sum + p.uptime, 0) / read.length;
  const pct = windowPct ?? avg;
  const worst = read.reduce((w, p) => (p.uptime < w.uptime ? p : w));
  // Bucket width from the strip actually given: the row strips are
  // TIMELINE_BARS long but the detail page's large graph is DETAIL_BARS, and
  // the worst-bucket callout must span what its bar really covers.
  const bucketMs = barSpan(points, range);
  // Never missed since: no bar is the worst.
  if (last >= 0 && worst.uptime === 100) return `${rangeLabel} uptime timeline: ${uptimeWords(pct)} up${change}`;
  const worstLabel = formatBarLabel(worst.at, timeZone, bucketMs, tag, within, format);
  return `${rangeLabel} uptime timeline: ${uptimeWords(pct)} up, worst ${worstLabel} at ${uptimeWords(worst.uptime)} up${change}`;
}

// An uptime as it's written, to a tenth: "99.2%". 100% is only for an app
// that never missed a check: 99.97% was rounded up to it.
export function uptimeWords(uptime: number | null): string {
  if (uptime === null) return "—";
  return `${(uptime < 100 ? Math.min(uptime, 99.9) : uptime).toFixed(1)}%`;
}

// Format the instant an app's recorded history actually begins, for the
// "since …" note the /status page shows under a range's uptime % when the data
// doesn't reach back far enough to fill the selected window (see StatusPage). A
// day-scale range wants a calendar day — "Jul 4" — while the 1h range, whose
// whole window is an hour, wants a clock time — "5:04 PM". Formatted in the
// visitor's zone like formatBarLabel, falling back to UTC when the zone is
// invalid.
// `tag` names the zone after the 1h range's clock time (#747), as
// formatBarLabel's does.
export function formatSince(
  sinceMs: number,
  timeZone: string,
  range: StatusRangeKey,
  tag = "",
  format: TimeFormat = "12h"
): string {
  if (range === "h1") return withZone(formatInZone(new Date(sinceMs), timeZone, timeOpts(format)), tag);
  return formatInZone(new Date(sinceMs), timeZone, { month: "short", day: "numeric" });
}

// What an app's figures for a range count from, when that's later than the
// range begins: "check changed Dec 24", where what its check asks changed in
// it (#1196), or "since Dec 24", where its history is more than a twentieth
// short of it (#112). Null when they cover the range.
export function countsFrom(
  h: Pick<AppHistory, "since" | "changed">,
  range: StatusRangeKey,
  now: number,
  timeZone: string,
  tag = "",
  format: TimeFormat = "12h"
): string | null {
  const start = now - STATUS_RANGE_MS[range];
  // The time and its AM kept together, as a phone's tile is narrow.
  const say = (at: number) => formatSince(at, timeZone, range, tag, format).replace(/ (?=[AP]M\b)/, "\u00a0");
  if (h.changed != null && h.changed > start) return `check changed ${say(h.changed)}`;
  return h.since != null && h.since - start > STATUS_RANGE_MS[range] * 0.05 ? `since ${say(h.since)}` : null;
}

export type AppHistory = {
  id: string;
  uptime: UptimeWindows;
  // Average/max round-trip latency per window, parallel to `uptime` and keyed
  // the same way, so the /status page reads a range's uptime % and latency with
  // one key. Null per window where there were no up-check samples.
  latency: LatencyWindows;
  // One fixed-length bar strip per range (each TIMELINE_BARS long), so switching
  // ranges swaps the data under a strip that keeps its size. Built server-side
  // by resampling the raw ring (1h) or the hourly buckets (the rest) into
  // equal time buckets — see fixedBars* in status-history/aggregate.ts.
  series: Record<StatusRangeKey, BarPoint[]>;
  // Epoch ms of the app's oldest recorded sample, or null when it has none. It
  // lets the client say how far back the data actually goes when a range asks
  // for a longer window than exists: an app watched five minutes otherwise
  // shows "100.0%" over 90d — a figure typographically identical to one with 90
  // days behind it, claiming a window it doesn't cover. See oldestSampleMs in
  // status-history/aggregate.ts.
  since: number | null;
  // When what its check asks last changed (#1196), or null when it hasn't in
  // the history kept: the uptime and latency count from then, while `series`
  // has every result.
  changed: number | null;
  // Epoch ms of the poller-observed start of the app's *current* outage, or null
  // when the app was up at the last poll. The row's live dot and detail come
  // from the on-demand /api/status check while the strip and uptime % come from
  // the background poller, so during an outage the two can contradict each other
  // (a red "Unreachable" beside a still-green strip); this lets the page answer
  // "how long has it been down?" straight from the poller's own view. Marked at
  // the transition into down and held there, so it's the outage's start, not the
  // latest down poll — see recordResults in status-history/store.ts.
  downSince: number | null;
};

// The /api/status/history payload.
export type StatusHistory = { generatedAt: number; apps: AppHistory[] };

// The /api/status/uptime payload (#1227): what a board's status card draws,
// one window's uptime and strip per app. A board asks every minute, and the
// history above is every window of every app, so this is only the window
// asked for, a bar a number: its uptime, null with nothing recorded, or
// "maint" for maintenance and no real downtime. The bars run from `from`,
// `barMs` each, the last one the hour it is now.
export type UptimeBar = number | null | "maint";
// `changed`: the bars its check changed in (#1196), each with what it read
// before that; `uptime` and `since` count from the last change.
export type AppUptime = { id: string; uptime: number | null; since: number | null; bars: UptimeBar[]; changed?: { bar: number; before: UptimeBar }[] };
export type StatusUptime = { range: CardRangeKey; from: number; barMs: number; apps: AppUptime[] };

// One entry in the detail page's outage log: a period the recorded history
// shows the app down. `startMs`/`endMs` bound the period (endMs null while the
// outage is ongoing); `downMs` estimates the downtime inside it (an
// hour-bucket period can contain partial downtime). `exact` says whether the
// bounds come from poll-resolution data (the recent ring / the persisted
// outage mark) or are hour-granular bucket bounds — the log labels the latter
// as approximate rather than implying to-the-minute knowledge it doesn't have.
export type OutageEntry = {
  startMs: number;
  endMs: number | null;
  downMs: number;
  exact: boolean;
  // Present only on entries backed by a first-class outage record (#175).
  // Recorded entries are the ones an admin can annotate (#176) — the note API
  // anchors on the app id + `startMs` — so the client keys its edit
  // affordance off this flag rather than guessing from `exact`.
  recorded?: boolean;
  // The admin's incident note for a recorded outage ("planned maintenance",
  // "ISP fault", …), shown to every visitor who can see the app.
  note?: string;
  // Why its check failed (#666), from its first failed check that said; an
  // HTTP code (#1343) for admins alone.
  reason?: string;
};

// The /api/status/history/[id] payload (#150): the same fields as the row's
// AppHistory — series at the detail resolution (DETAIL_BARS) — plus the
// derived outage log.
export type AppDetail = AppHistory & { outages: OutageEntry[] };
export type StatusDetailResponse = { generatedAt: number; app: AppDetail };

// Names in a line (#917): "Plex", "Plex and Old NAS", "Plex, Old NAS and
// Grafana", and past three "Plex, Old NAS and 2 more".
export function listNames(names: string[]): string {
  if (names.length > 3) return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

// --- What a status summary says (#917, #767, #819) ---
// The wall screen's ring, a board's status line and the Status page say it
// alike, from here (the second try-out of #819: they named a different
// first app, and only the wall named a warning or said everything was
// down). What's down comes first, then an incident in force, then
// maintenance, then a warning, else all's well.

// The words: who (`names`) and what happened to them (`verb`, kept on one
// line). Each way of saying it is kept to those that fit in `most`
// characters: the list, its first name and how many more ("Grafana and 3
// more are down"), and how many ("3 apps are down"), which is always there.
// Every summary shows the first that fits. The wall's ring holds two lines
// (STATUS_WORDS_MOST), and takes the next where the first still runs past
// them in the font on show; a board's status line and the Status page have
// the room for the list itself, as they had (#917: the review of #819's
// second round found them saying "2 apps are down" of two ordinary names),
// so they name the same app first and still agree with the wall. One
// name too long for them stands cut short on a line of its own, with what
// happened to it whole under it (`cut`): in two lines under the ring, a
// long list was cut where the lines ended ("Grafana, Mealie and … are
// down"), a long name mid-word, and "are down" with them (#819's try-out
// and its review). `one` and `many` say what happened, for one name and
// for more, and `every` what's said where it happened to every app there
// is, two or more ("Everything is down": seventeen down read "Plex,
// Jellyfin and 15 more").
export type StatusWords = { names: string; verb: string; cut?: boolean };
// Two lines of the ring's words in the default font hold some 40
// characters; less, for a wider one and a name that breaks badly.
export const STATUS_WORDS_MOST = 30;
export const wordsText = (w: StatusWords): string => `${w.names} ${w.verb}`.trim();
// How long what an app is for may be, to be said beside its name.
const WHAT_MOST = 32;
export function namedWords(
  names: readonly string[],
  total: number,
  { one, many, every }: { one: string; many: string; every?: string },
  most = Infinity
): StatusWords[] {
  if (names.length === 0) return [];
  if (names.length === 1) {
    const whole = { names: names[0], verb: one };
    return wordsText(whole).length <= most ? [whole, { ...whole, cut: true }] : [{ ...whole, cut: true }];
  }
  if (every && names.length === total) return [{ names: every, verb: "" }];
  // "2 more" and "3 apps" are kept on one line, as the verb is.
  const forms = [listNames([...names]), `${names[0]} and ${names.length - 1}\u00a0more`, `${names.length}\u00a0apps`].map((n) => ({ names: n, verb: many }));
  return forms.filter((w, i) => wordsText(w).length <= most || i === forms.length - 1);
}

const incidentWords = (incidents: readonly string[]) => (incidents.length === 1 ? incidents[0] || "Incident in progress" : "Incidents in progress");

// With no app there at all for whoever is looking, nothing is being checked:
// it's an incident, or that.
export const NO_APPS = "No apps to show here";
export const emptySummary = (incidents: readonly string[]): { tone: StatusTone; text: string } =>
  incidents.length > 0 ? { tone: "incident", text: incidentWords(incidents) } : { tone: "checking", text: NO_APPS };

// The summary's tone, which its mark takes (a dot, the ring's count), and
// its words. "checking" before anything is known.
export type StatusTone = "checking" | "down" | "incident" | "maintenance" | "warning" | "up";
export function statusSummary(
  // `what`: what it's for, as its tile says under the name, for a summary away
  // from the tiles. Said of one app down alone, where there's room: whoever
  // reads "Old NAS is down" off the kitchen's wall may not know what that is.
  apps: readonly { name: string; what?: string; status: AppStatus }[],
  incidents: readonly string[] = [],
  most = Infinity,
  // These are some of the apps the viewer could see (a status card's filter,
  // #1227): what they are is said of them alone, never of everything. An
  // incident the admin posted is still for every line, as in the header.
  some = false
): { tone: StatusTone; forms: StatusWords[] } {
  const total = apps.length;
  const all = total === 2 ? "Both apps" : `All ${total}\u00a0apps`;
  const said = (text: string): StatusWords[] => [{ names: text, verb: "" }];
  if (total === 0) return { tone: "checking", forms: said(CHECKING_WORDS) };
  const named = (pick: (s: AppStatus) => boolean) => apps.filter((a) => pick(a.status)).map((a) => a.name);
  const down = named(isOutage);
  if (down.length > 0) {
    const forms = namedWords(down, total, { one: "is down", many: "are down", every: some ? `${all} are down` : "Everything is down" }, most);
    const what = down.length === 1 ? (apps.find((a) => isOutage(a.status))?.what?.trim() ?? "") : "";
    const whole = { names: `${down[0]} (${what})`, verb: "is down" };
    return { tone: "down", forms: what && what.length <= WHAT_MOST && wordsText(whole).length <= most ? [whole, ...forms] : forms };
  }
  if (incidents.length > 0) return { tone: "incident", forms: said(incidentWords(incidents)) };
  // What isn't down is said smaller on the wall (0.8em), so more of it fits.
  const smaller = Math.floor(most / 0.8);
  const maintenance = named((s) => Boolean(s.maintenance));
  if (maintenance.length > 0) return { tone: "maintenance", forms: namedWords(maintenance, total, { one: "is under maintenance", many: "are under maintenance" }, smaller) };
  // Up with a warning (a proxy's 502 passed on, a certificate near its
  // end): amber on a tile, so not "All systems operational" (#819's
  // review). A check's warning reaches a visitor's tiles and the Status
  // page: #935 kept an integration's health off public tiles, not this.
  const warned = named((s) => s.up && Boolean(s.warning));
  if (warned.length > 0) return { tone: "warning", forms: namedWords(warned, total, { one: "needs a look", many: "need a look" }, smaller) };
  if (some) return { tone: "up", forms: total === 1 ? namedWords([apps[0].name], total, { one: "is up", many: "are up" }, smaller) : said(`${all} are up`) };
  return { tone: "up", forms: said("All systems operational") };
}

// A status card's list (#1227): what's down first, then what's under
// maintenance, then what needs a look, as the summary above puts them; each
// lot, and the rest, in the site's order.
export function outagesFirst<T extends { id: string }>(apps: readonly T[], statuses: ReadonlyMap<string, AppStatus>): T[] {
  const rank = ({ id }: T) => {
    const s = statuses.get(id);
    if (!s || s.pending) return 3;
    return isOutage(s) ? 0 : s.maintenance ? 1 : s.up && s.warning ? 2 : 3;
  };
  return [...apps].sort((a, b) => rank(a) - rank(b));
}

// Since when what's down has been, from the poller's marks (#819), said of
// one app, or of several that went in the same check, never of several
// that didn't (the review of #819: "The first down since" was given to
// all). `all`: every app down went then, so a time alone says it. `name`:
// the one down longest of several, named; null where several share the
// first check, or it's the only one down, which the words over it name.
// Null where none is marked.
export const SAME_CHECK_MS = 60_000;
export function downSince(down: readonly { name: string; downSince?: number }[]): { since: number; name: string | null; all: boolean } | null {
  const marked = down.filter((d): d is { name: string; downSince: number } => typeof d.downSince === "number");
  if (marked.length === 0) return null;
  const since = Math.min(...marked.map((d) => d.downSince));
  const first = marked.filter((d) => d.downSince - since < SAME_CHECK_MS);
  const all = first.length === down.length;
  return { since, name: !all && first.length === 1 ? first[0].name : null, all };
}

// When, for "since": the time alone on the day it went (#819's second
// try-out: "Dec 17, 12:40 PM" for today), the day and the time within the
// week, by the calendar's days (the review of #819: by the hours gone, a
// clock put back made "Thursday" a week ago), else the date. A time and
// its AM or PM are kept on one line. `short`: the day as "Wed", for the
// wall's ring, whose line holds "since Wednesday 11:59 PM" only just.
export function sinceWhen(from: number, now: number, zone: string, { short = false }: { short?: boolean } = {}, format: TimeFormat = "12h"): string {
  const timeZone = isValidTimeZone(zone) ? zone : "UTC";
  const time = formatInZone(new Date(from), timeZone, timeOpts(format)).replace(/\s/g, "\u00a0");
  const days = -daysBetween(now, from, timeZone);
  if (days === 0) return time;
  if (days > 0 && days < 7) return `${formatInZone(new Date(from), timeZone, { weekday: short ? "short" : "long" })} ${time}`;
  return formatInZone(new Date(from), timeZone, { month: "short", day: "numeric" }).replace(/\s/g, "\u00a0");
}

// When something's due, the other way: the time today, the day and the time
// in the week ahead, else the date and the time.
function dueWhen(at: number, now: number, zone: string, format: TimeFormat): string {
  const timeZone = isValidTimeZone(zone) ? zone : "UTC";
  const time = formatInZone(new Date(at), timeZone, timeOpts(format)).replace(/\s/g, "\u00a0");
  const days = daysBetween(now, at, timeZone);
  if (days === 0) return time;
  const day = days > 0 && days < 7 ? formatInZone(new Date(at), timeZone, { weekday: "long" }) : formatInZone(new Date(at), timeZone, { month: "short", day: "numeric" }).replace(/\s/g, "\u00a0");
  return `${day}, ${time}`;
}

const GRACE = ", with a minute’s grace";

// A push check's last ping and the next, for an admin (#1192): "Last ping
// 2:00 AM" and "Next due Thursday, 2:00 AM", or once it's overdue, "Was due".
// Before its first, "No ping yet" and when it counts as down; from then on its
// state says the first. An overdue one says it had a minute more (pushOverdue),
// as "Was due 9:17" stood beside "Down since 9:19" (#1479).
export function pushWords(
  { last, due }: { last: number | null; due: number },
  now: number,
  zone: string,
  format: TimeFormat = "12h"
): { last: string | null; next: string; late: boolean } {
  const late = due < now;
  if (last === null) return { last: late ? null : "No ping yet", next: late ? `Was due by ${dueWhen(due, now, zone, format)}${GRACE}` : `Counts as down after ${dueWhen(due, now, zone, format)}`, late };
  return { last: `Last ping ${dueWhen(last, now, zone, format)}`, next: late ? `Was due ${dueWhen(due, now, zone, format)}${GRACE}` : `Next due ${dueWhen(due, now, zone, format)}`, late };
}

// The wall's line under the ring's words (#819): "since 6:17 AM", "since
// Wed 11:59 PM".
export function downSinceWords(from: number, now: number, timeZone: string, format: TimeFormat = "12h"): string {
  return `since ${sinceWhen(from, now, timeZone, { short: true }, format)}`;
}

// The wall's line in place of since when, once what the ring shows is old
// news (#819's second try-out): when it was last checked, the time alone
// that day, else the day alone, in the line's room (the review of #819:
// "Not checked since Wednesday 11:59 PM" was cut mid-word).
export function lastCheckedWords(at: number, now: number, zone: string, format: TimeFormat = "12h"): string {
  const timeZone = isValidTimeZone(zone) ? zone : "UTC";
  const days = -daysBetween(now, at, timeZone);
  if (days === 0) return `Last checked ${sinceWhen(at, now, timeZone, {}, format)}`;
  if (days > 0 && days < 7) return `Last checked ${formatInZone(new Date(at), timeZone, { weekday: "short" })}`;
  return `Last checked ${sinceWhen(at, now, timeZone, {}, format)}`;
}

// The one name for an app with no reading yet (#873, #917): a push app
// waiting for its first ping, which /api/status answers nothing for, and a
// check that hasn't run. Every page says it the same way.
export const WAITING_WORDS = "Waiting for its first check";
// And of what's about several, none with one yet (#1227).
export const waitingWords = (apps: number): string => (apps === 1 ? WAITING_WORDS : "Waiting for their first check");

// Before the first answer of all.
export const CHECKING_WORDS = "Checking services…";

// And when /api/status itself has given no answer: nothing is known of any app.
export const CANT_CHECK_WORDS = "Can’t check the apps right now";

// A sign-in page's answer: the service is there, behind its login.
const SIGN_IN_CODES: ReadonlySet<number> = new Set([401, 403]);
const ASKS_SIGN_IN = "Asks for its own sign-in";

// The last answer in the household's words (#803): what a member or a visitor
// reads, where an admin reads the code and the reason that are the clue to
// fixing it. The words never contradict the dot: a sign-in page reads
// "Working, at its own sign-in page" only when the check counts it as up, and "Asks
// for a sign-in" in red when the check was set to count it as down.
export function inPlainWords(s: AppStatus | undefined): string {
  if (!s) return "Checking";
  if (s.pending) return WAITING_WORDS;
  if (s.maintenance) return "Under maintenance";
  if (s.answer) return s.answer;
  if (s.up) return s.status != null && SIGN_IN_CODES.has(s.status) ? "Working, at its own sign-in page" : "Working";
  if (s.status != null) return SIGN_IN_CODES.has(s.status) ? ASKS_SIGN_IN : "Not working";
  return reasonInPlainWords(s.reason);
}

// Why a check got no answer, in the household's words (#803): it didn't
// answer in time, it couldn't be reached at all, or it answered wrong (a
// certificate, a DNS name, a push job that didn't check in).
// Its own words come back as they are, so what's been put so already can be
// again.
export function reasonInPlainWords(reason: string | undefined): string {
  if (!reason) return "Not working";
  if (reason === ASKS_SIGN_IN) return reason;
  if (/^(Timed out|Not responding$)/.test(reason)) return "Not responding";
  if (/^(Name not found|DNS server|Connection|Host unreachable|Network unreachable|Port not allowed|Unreachable$)/.test(reason)) return "Unreachable";
  return "Not working";
}

// The same of a check that's being told of (a member's notification), whose
// reason is an HTTP code when it had an answer.
export function downInPlainWords(reason: string): string {
  return isHttpReason(reason) ? inPlainWords({ up: false, status: Number(reason.slice(5)), ms: 0 }) : reasonInPlainWords(reason);
}

// A check as anyone but an admin is sent it (#1183): whether the app is up,
// since when it isn't, how long it took, and the last answer in words. The
// code and the reason say what the app is and where it runs, so they stay
// here rather than being sent and not shown. Done again, it changes nothing:
// a page under View as asks as the admin, and puts what it gets so itself.
export function forHousehold<T extends AppStatus>(s: T): T {
  if (s.answer !== undefined) return s;
  const sent: T = { ...s, status: null, answer: inPlainWords(s) };
  delete sent.reason;
  if (sent.warning) sent.warning = warningInPlainWords(sent.warning);
  return sent;
}

// And as a visitor is. Which apps a maintenance window holds is told to an
// account that can see them (its notifications, its API token); a visitor
// reads the window's own words on the Status page, and sees which app it was
// once that's down.
export function forVisitor<T extends AppStatus>(s: T): T {
  const sent = { ...forHousehold(s) };
  delete sent.planned;
  return sent;
}

// An outage as they're sent it: why in the same words, and nothing where the
// check got an HTTP code (#1343).
export function outageForHousehold<T extends { reason?: string }>(o: T): T {
  const { reason, ...rest } = o;
  return (reason === undefined || isHttpReason(reason) ? rest : { ...rest, reason: reasonInPlainWords(reason) }) as T;
}

// An interval in the largest whole unit it is (#873): "5 min", "hour",
// "day", "2 days", "week", for "Every …".
export function intervalWords(minutes: number): string {
  const units: [number, string][] = [
    [7 * 24 * 60, "week"],
    [24 * 60, "day"],
    [60, "hour"],
  ];
  for (const [size, unit] of units) {
    if (minutes >= size && minutes % size === 0) {
      const n = minutes / size;
      return n === 1 ? unit : `${n} ${unit}s`;
    }
  }
  return `${minutes} min`;
}
