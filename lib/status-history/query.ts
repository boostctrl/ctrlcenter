// The uptime history's read side (#290 split): the /api/status/history
// payloads, aggregated from the store at request time.
import { TIMELINE_BARS, DETAIL_BARS, CARD_BARS, cardRange } from "../status";
import type { StatusHistory, AppHistory, AppDetail, OutageEntry, CardRangeKey, StatusUptime, BarPoint, UptimeBar } from "../status";
import {
  HOUR_MS,
  MIN_MS,
  RECENT_VIEW_MS,
  hourOf,
  localDayStr,
  minuteStr,
  recentPct,
  recentLatency,
  dayWindows,
  latencyDayWindows,
  windowStart,
  uptimePct,
  fixedBarsFromReadings,
  fixedBarsFromBuckets,
  barsFromBuckets,
  dayAlignedEdges,
  oldestSampleMs,
  extractOutages,
  type sinceCheckChanged,
  stretches,
  barsByCheck,
  type CheckChange,
} from "./aggregate";
import { appData, checkChanges, currentOutageReason, currentOutageStart, recordedOutages } from "./store";

// The 30d and 90d strips' bar edges: the visitor's calendar days (#401), the
// last bar being today so far. They depend only on the request, so a payload
// of many apps computes them once.
type DayEdges = { d30: number[]; d90: number[] };
function dayEdgesFor(now: number, timeZone: string, bars: number): DayEdges {
  return {
    d30: dayAlignedEdges(now, timeZone, 30, bars),
    d90: dayAlignedEdges(now, timeZone, 90, bars),
  };
}

// One app's history payload: uptime/latency windows (h1 from the raw ring, the
// rest from the hourly buckets) plus one `bars`-long strip per range. The 1h
// strip is a rolling window ending now, and the 24h and 7d ones run to now
// from the hour their figures count from (#1258), so neither the strip nor the
// figure has an outage the other leaves out. The 30d and 90d strips are whole calendar days in `timeZone`
// (#401), so a bar reads as the date it is labelled with — a rolling 24 h span
// labelled by its start date put an outage at 08:00 on the 12th under the
// 11th. `intervalMinutes` is the poller cadence: a 1h reading holds for up to
// twice that, so normal polling paints a continuous strip while a stalled
// poller still shows a gap.
function appHistory(
  id: string,
  now: number,
  timeZone: string,
  intervalMinutes: number,
  bars: number,
  dayEdges: DayEdges,
  asked?: string
): AppHistory {
  const nowHour = hourOf(now);
  const recentSince = now - RECENT_VIEW_MS;
  const holdMs = 2 * intervalMinutes * MIN_MS;
  const dayAt = (ms: number) => localDayStr(ms, timeZone);
  // A bar of one or more whole days is labelled by its (first) calendar date;
  // a slice of a day — the detail page's 30d bars are thirds — by its start
  // instant, which the client shows as a time range like the 24h bars.
  const dayLabel = (days: number) => (bars <= days ? dayAt : minuteStr);
  const { buckets, readings } = appData(id);
  const changes = checkChanges(id, now, asked);
  // The figures count from the last change to its check (#1196), and each bar
  // is one check's.
  const parts = stretches(buckets, readings, changes);
  const counted = parts[changes.length];
  const even = (from: number) => Array.from({ length: bars + 1 }, (_, i) => from + (i * (now - from)) / bars);
  const hourly = (hours: number) => {
    const from = windowStart(nowHour, hours) * HOUR_MS;
    return barsByCheck(parts, changes, even(from), (p) => fixedBarsFromBuckets(p.buckets, from, now, bars, minuteStr));
  };
  return {
    id,
    uptime: {
      h1: recentPct(counted.readings, recentSince),
      ...dayWindows(counted.buckets, nowHour),
    },
    // Latency windows parallel to `uptime`: h1 from the recent ring over the
    // same RECENT_VIEW_MS window, the day scales from the hourly buckets.
    latency: {
      h1: recentLatency(counted.readings, recentSince),
      ...latencyDayWindows(counted.buckets, nowHour),
    },
    series: {
      h1: barsByCheck(parts, changes, even(recentSince), (p) => fixedBarsFromReadings(p.readings, recentSince, now, bars, holdMs)),
      d1: hourly(24),
      d7: hourly(24 * 7),
      d30: barsByCheck(parts, changes, dayEdges.d30, (p) => barsFromBuckets(p.buckets, dayEdges.d30, dayLabel(30))),
      d90: barsByCheck(parts, changes, dayEdges.d90, (p) => barsFromBuckets(p.buckets, dayEdges.d90, dayLabel(90))),
    },
    // How far back this app's data actually reaches, so the client can flag an
    // uptime % that covers less range than its toggle claims (see AppHistory).
    since: oldestSampleMs(buckets, readings),
    changed: changes.at(-1)?.at ?? null,
    // Start of this app's current outage as the poller sees it, or null when
    // it was up at the last poll — the page turns this into "Down for 23m".
    downSince: currentOutageStart(id),
  };
}

// Read history for the given app ids (preserving order) as the API payload.
// Every strip is TIMELINE_BARS long — the 1h view resamples the raw ring, the
// day-scale views resample the hourly buckets — so every range draws an
// identically-sized heartbeat.
// `intervalMinutes` may vary per app (#292). `asked`: what each is checked for
// now, for one changed since its last round (checkChanges).
export function getHistory(
  ids: string[],
  timeZone = "UTC",
  intervalMinutes: number | ((id: string) => number) = 5,
  asked?: (id: string) => string | undefined
): StatusHistory {
  const now = Date.now();
  const intervalOf = typeof intervalMinutes === "function" ? intervalMinutes : () => intervalMinutes;
  const dayEdges = dayEdgesFor(now, timeZone, TIMELINE_BARS);
  return {
    generatedAt: now,
    apps: ids.map((id) => appHistory(id, now, timeZone, intervalOf(id), TIMELINE_BARS, dayEdges, asked?.(id))),
  };
}

// Since when what's counted reaches: from the change, as the Status page says,
// not the first check after it, which came a moment later.
function countedSince({ buckets, readings }: ReturnType<typeof sinceCheckChanged>, change: CheckChange | undefined): number | null {
  const oldest = oldestSampleMs(buckets, readings);
  return oldest !== null && change ? change.at : oldest;
}

const barOf = (b: Pick<BarPoint, "uptime" | "maint">): UptimeBar => (b.maint ? "maint" : b.uptime === null ? null : Math.round(b.uptime * 10) / 10);

// One window for a board's status card (#1227). The bars start and end on the
// hour, so over a day each is one hour's checks, and the one it is now is
// the last. `asked` as getHistory's.
export function getUptime(ids: string[], range: CardRangeKey, asked?: (id: string) => string | undefined): StatusUptime {
  const { ms } = cardRange(range);
  const barMs = ms / CARD_BARS;
  const firstHour = windowStart(hourOf(Date.now()), ms / HOUR_MS);
  const from = firstHour * HOUR_MS;
  const edges = Array.from({ length: CARD_BARS + 1 }, (_, i) => from + i * barMs);
  return {
    range,
    from,
    barMs,
    apps: ids.map((id) => {
      const { buckets, readings } = appData(id);
      const changes = checkChanges(id, Date.now(), asked?.(id));
      const change = changes.at(-1);
      const parts = stretches(buckets, readings, changes);
      const counted = parts[changes.length];
      const points = barsByCheck(parts, changes, edges, (p) => barsFromBuckets(p.buckets, edges, minuteStr));
      const changed = points.flatMap((p, i) => (p.before ? [{ bar: i, before: barOf(p.before) }] : []));
      return {
        id,
        // The Status page's own figure for the same window.
        uptime: uptimePct(counted.buckets, firstHour),
        since: countedSince(counted, change),
        ...(changed.length > 0 ? { changed } : {}),
        bars: points.map(barOf),
      };
    }),
  };
}

// One app's detail payload (#150): the same history shape at the detail
// page's higher resolution, plus the derived outage log. Visibility is the
// caller's job — the API route 404s ids the caller may not see.
export function getAppDetail(
  id: string,
  timeZone = "UTC",
  intervalMinutes = 5,
  asked?: string
): AppDetail {
  const now = Date.now();
  const { buckets, readings } = appData(id);
  return {
    ...appHistory(
      id,
      now,
      timeZone,
      intervalMinutes,
      DETAIL_BARS,
      dayEdgesFor(now, timeZone, DETAIL_BARS),
      asked
    ),
    outages: withOpenReason(
      extractOutages(recordedOutages(id), buckets, readings, currentOutageStart(id), now, intervalMinutes),
      currentOutageReason(id)
    ),
  };
}

// The open outage says why its check is failing too (#666).
function withOpenReason(entries: OutageEntry[], reason: string | null): OutageEntry[] {
  return reason ? entries.map((e) => (e.endMs === null ? { ...e, reason } : e)) : entries;
}
