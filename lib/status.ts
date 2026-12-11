// Shared types + helpers for app reachability checks. The /api/status endpoint
// pings each app URL and returns a StatusResponse; the dashboard dots, the
// dashboard health pill, and the /status page all consume it.

import { formatInZone, formatRangeInZone, withZone } from "./datetime";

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
};

// A real outage: down and not under maintenance.
export function isOutage(s: Pick<AppStatus, "up" | "maintenance">): boolean {
  return !s.up && !s.maintenance;
}

// A status keyed by the app id it belongs to.
export type StatusResult = AppStatus & { id: string };

// The /api/status payload. `checkedAt` is when the (cached) results were
// produced, so clients can show an accurate "last checked" time.
export type StatusResponse = { checkedAt: number; results: StatusResult[] };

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

// The warning's words: shown on the status page and in the alert, so they say
// what a visitor can follow and nothing about settings.
export const gatewayWarning = (code: number): string => `Its proxy answered HTTP ${code}: the app behind it isn't responding`;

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
  d30: LatencyStat | null;
  d90: LatencyStat | null;
};

// The time ranges offered by the /status page toggle (and the admin-configurable
// default). Keys map to UptimeWindows fields. Shared so the toggle, the schema
// enum, and the admin picker stay in sync.
export const STATUS_RANGES = [
  { key: "h1", label: "1h" },
  { key: "d1", label: "24h" },
  { key: "d30", label: "30d" },
  { key: "d90", label: "90d" },
] as const;
export type StatusRangeKey = (typeof STATUS_RANGES)[number]["key"];
export const STATUS_RANGE_KEYS = STATUS_RANGES.map((r) => r.key) as [
  StatusRangeKey,
  ...StatusRangeKey[],
];

// The window length in milliseconds each range's toggle covers, keyed like
// STATUS_RANGES. It lives beside the ranges on purpose: the /status page reads
// it both to know a range's span and to decide whether an app's history is too
// short to actually back that range's uptime % (the "since …" coverage note in
// StatusPage). Keeping the durations here means the toggle and that annotation
// can never disagree about how long "90d" is.
export const STATUS_RANGE_MS: Record<StatusRangeKey, number> = {
  h1: 60 * 60 * 1000, // 1 hour
  d1: 24 * 60 * 60 * 1000, // 24 hours
  d30: 30 * 24 * 60 * 60 * 1000, // 30 days
  d90: 90 * 24 * 60 * 60 * 1000, // 90 days
};

// Every timeline renders this many bars, whatever the range: the server buckets
// each range's window into the same fixed count so all four views draw an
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
export type BarPoint = { at: string; uptime: number | null; ms: number | null; maint?: boolean };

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
  within?: { from?: number | null; to?: number }
): string {
  // Single poll: `YYYY-MM-DDThh:mm` → local date + time.
  if (at.length >= 16) {
    const opts: Intl.DateTimeFormatOptions = {
      month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true,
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
        month: "short", day: "numeric", hour: "numeric", hour12: true,
      }),
      tag
    );
  }
  // Daily bucket: a calendar date — prettify it without shifting the zone.
  const day = new Date(`${at}T00:00:00Z`);
  const dateOpts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
  const days = spanMs && spanMs > 0 ? Math.round(spanMs / STATUS_RANGE_MS.d1) : 1;
  if (days > 1) {
    return formatRangeInZone(
      day,
      new Date(day.getTime() + (days - 1) * STATUS_RANGE_MS.d1),
      "UTC",
      dateOpts
    );
  }
  return formatInZone(day, "UTC", dateOpts);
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
  within?: { from?: number | null; to?: number }
): string {
  const rangeLabel = STATUS_RANGES.find((r) => r.key === range)?.label ?? "";
  const withData = points.filter(
    (p): p is BarPoint & { uptime: number } => p.uptime != null
  );
  if (withData.length === 0) {
    return `${rangeLabel} uptime timeline: no data yet`;
  }
  const avg = withData.reduce((sum, p) => sum + p.uptime, 0) / withData.length;
  const pct = windowPct ?? avg;
  const worst = withData.reduce((w, p) => (p.uptime < w.uptime ? p : w));
  // Bucket width from the strip actually given: the row strips are
  // TIMELINE_BARS long but the detail page's large graph is DETAIL_BARS, and
  // the worst-bucket callout must span what its bar really covers.
  const bucketMs = STATUS_RANGE_MS[range] / points.length;
  const worstLabel = formatBarLabel(worst.at, timeZone, bucketMs, tag, within);
  return `${rangeLabel} uptime timeline: ${pct.toFixed(1)}% up, worst ${worstLabel} at ${worst.uptime.toFixed(1)}% up`;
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
  tag = ""
): string {
  if (range === "h1")
    return withZone(formatInZone(new Date(sinceMs), timeZone, { hour: "numeric", minute: "2-digit", hour12: true }), tag);
  return formatInZone(new Date(sinceMs), timeZone, { month: "short", day: "numeric" });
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
  // by resampling the raw ring (1h) or the hourly buckets (24h/30d/90d) into
  // equal time buckets — see fixedBars* in status-history/aggregate.ts.
  series: Record<StatusRangeKey, BarPoint[]>;
  // Epoch ms of the app's oldest recorded sample, or null when it has none. It
  // lets the client say how far back the data actually goes when a range asks
  // for a longer window than exists: an app watched five minutes otherwise
  // shows "100.0%" over 90d — a figure typographically identical to one with 90
  // days behind it, claiming a window it doesn't cover. See oldestSampleMs in
  // status-history/aggregate.ts.
  since: number | null;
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
  // Why its check got no answer (#666), from its first failed check that said.
  reason?: string;
};

// The /api/status/history/[id] payload (#150): the same fields as the row's
// AppHistory — series at the detail resolution (DETAIL_BARS) — plus the
// derived outage log.
export type AppDetail = AppHistory & { outages: OutageEntry[] };
export type StatusDetailResponse = { generatedAt: number; app: AppDetail };

// The summary line for the status banner / dashboard pill. Names the single down
// service; collapses to "Multiple services down" beyond one. An incident
// announcement in force (#767) is the headline while nothing shown is
// down: it told of an outage under "All systems operational".
export function statusMessage(
  downNames: string[],
  total: number,
  maintenanceNames: string[] = [],
  incidents: string[] = []
): string {
  if (total === 0) return "Checking services…";
  if (downNames.length === 0) {
    if (incidents.length === 1) return incidents[0] || "Incident in progress";
    if (incidents.length > 1) return "Incidents in progress";
    if (maintenanceNames.length === 1) return `${maintenanceNames[0]} is under maintenance`;
    if (maintenanceNames.length > 1) return "Maintenance in progress";
    return "All systems operational";
  }
  if (downNames.length === 1) return `${downNames[0]} is down`;
  return "Multiple services down";
}

// A sign-in page's answer: the service is there, behind its login.
const SIGN_IN_CODES: ReadonlySet<number> = new Set([401, 403]);

// The last answer in the household's words (#803): what a member or a visitor
// reads, where an admin reads the code and the reason that are the clue to
// fixing it. The words never contradict the dot: a sign-in page reads
// "Working, behind a sign-in" only when the check counts it as up, and "Asks
// for a sign-in" in red when the check was set to count it as down.
export function inPlainWords(s: AppStatus | undefined): string {
  if (!s) return "Checking";
  if (s.pending) return "Waiting for its first check";
  if (s.maintenance) return "Under maintenance";
  if (s.up) return s.status != null && SIGN_IN_CODES.has(s.status) ? "Working, behind a sign-in" : "Working";
  if (s.status != null) return SIGN_IN_CODES.has(s.status) ? "Asks for a sign-in" : "Not working";
  return reasonInPlainWords(s.reason);
}

// Why a check got no answer, in the household's words (#803): it didn't
// answer in time, it couldn't be reached at all, or it answered wrong (a
// certificate, a DNS name, a push job that didn't check in).
export function reasonInPlainWords(reason: string | undefined): string {
  if (!reason) return "Not working";
  if (/^Timed out/.test(reason)) return "Not responding";
  if (/^(Name not found|DNS server|Connection|Host unreachable|Network unreachable|Port not allowed)/.test(reason)) return "Unreachable";
  return "Not working";
}
