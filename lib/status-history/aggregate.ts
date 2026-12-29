// Pure aggregation helpers for the uptime history (#290 split): hourly
// buckets and raw readings in, uptime %, latency, fixed-width bar strips and
// the outage log out. No state, no I/O — unit-tested directly.
import type {
  BarPoint,
  UptimeWindows,
  LatencyStat,
  LatencyWindows,
  OutageEntry,
} from "../status";

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
export const MIN_MS = 60_000;
export const RETENTION_HOURS = 90 * 24;
export const RECENT_KEEP_MS = 90 * MIN_MS; // ring of raw readings kept for the 1h view
export const RECENT_VIEW_MS = 60 * MIN_MS; // window the 1h view / h1 % actually show

// One hour's tally for one app. `up`/`down` count checks; the three `ms*` fields
// are the latency accumulators (average = msSum / msCount, plus a running max).
// `msCount` is tracked separately rather than reused from `up` on purpose:
// buckets recorded before this feature shipped carry an `up` tally but zero
// latency samples, so dividing `msSum` by `up` would divide by checks that never
// contributed and understate the average across the upgrade boundary. Only up
// checks feed the latency accumulators (see recordResults), so on fully-recorded
// hours msCount == up anyway.
//
// `maint` counts down checks inside a maintenance window (#293): kept apart
// from `down` so they never lower uptime, and so the bar can show them.
export type Bucket = {
  hour: number;
  up: number;
  down: number;
  maint?: number;
  msCount: number;
  msSum: number;
  msMax: number;
};

// Epoch *hour number* for a timestamp (ms).
export function hourOf(ts: number): number {
  return Math.floor(ts / HOUR_MS);
}

// One wall-clock formatter per zone: a day-scale strip asks for ninety-odd
// dates and midnights per request, and building a formatter each time costs
// more than the formatting.
const wallFormatters = new Map<string, Intl.DateTimeFormat>();
function wallFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = wallFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    wallFormatters.set(timeZone, f);
  }
  return f;
}

// The wall-clock fields of an instant in a zone.
function wallFields(ms: number, timeZone: string): Record<string, number> {
  const o: Record<string, number> = {};
  for (const p of wallFormatter(timeZone).formatToParts(new Date(ms)))
    if (p.type !== "literal") o[p.type] = Number(p.value);
  return o;
}

// "YYYY-MM-DD" calendar date for an instant (ms), in the given time zone, so the
// daily timeline groups by the visitor's local day rather than the UTC day.
export function localDayStr(ms: number, timeZone: string): string {
  const w = wallFields(ms, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${w.year}-${pad(w.month)}-${pad(w.day)}`;
}

// The zone's UTC offset (ms) at an instant: its wall clock read as UTC, minus
// the instant.
function zoneOffset(ms: number, timeZone: string): number {
  const w = wallFields(ms, timeZone);
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - ms;
}

// The instant (ms) the local day containing `ms` begins in `timeZone`: its
// calendar date's midnight, settled against the zone's offset in two passes
// so a DST change on the day lands on the right side (lib/calendar's
// zonedToUtc does the same for event times). Where the clocks jump forward
// at midnight (America/Santiago), that midnight never shows: the passes
// settle on the later offset and land just before the jump, on the day
// before. The day then begins where the jump ends, which is midnight read
// with the earlier offset (#475).
export function dayStartInZone(ms: number, timeZone: string): number {
  const w = wallFields(ms, timeZone);
  const guess = Date.UTC(w.year, w.month - 1, w.day);
  const start = guess - zoneOffset(guess - zoneOffset(guess, timeZone), timeZone);
  if (wallFields(start, timeZone).day === w.day) return start;
  return guess - zoneOffset(start, timeZone);
}

// The bar edges of a day-scale strip (#401): `bars` bars over the last `days`
// calendar days in `timeZone`, the last bar ending at the coming midnight so
// it is today so far, the one before it yesterday, and so on. The 30d row
// strip is thirty whole days; with more bars than days each day is split
// evenly (the detail page's 30d view is thirds of a day), with fewer, a bar
// spans whole days (the 90d row strip is thirty three-day bars). Days are
// walked midnight to midnight, so a 23- or 25-hour DST day keeps its bar.
// Returns bars + 1 instants, oldest first.
export function dayAlignedEdges(
  now: number,
  timeZone: string,
  days: number,
  bars: number
): number[] {
  // Midnights from `days - 1` days ago through tomorrow's: days + 1 of them.
  // Stepping from a midnight by half a day lands inside the neighbouring
  // day whatever its length, and that day's start is the next midnight.
  const midnights = [dayStartInZone(dayStartInZone(now, timeZone) + 36 * HOUR_MS, timeZone)];
  for (let i = 0; i < days; i++) {
    midnights.unshift(dayStartInZone(midnights[0] - 12 * HOUR_MS, timeZone));
  }
  if (bars % days === 0) {
    const per = bars / days;
    const edges: number[] = [];
    for (let d = 0; d < days; d++) {
      const len = midnights[d + 1] - midnights[d];
      for (let k = 0; k < per; k++) edges.push(midnights[d] + (len * k) / per);
    }
    edges.push(midnights[days]);
    return edges;
  }
  if (days % bars === 0) {
    const per = days / bars;
    return midnights.filter((_, i) => i % per === 0);
  }
  // Neither divides the other: equal spans over the same window.
  const span = (midnights[days] - midnights[0]) / bars;
  return Array.from({ length: bars + 1 }, (_, i) => midnights[0] + i * span);
}

// `YYYY-MM-DDThh:mm` for a sub-day bar's `at` (a UTC instant; formatBarLabel
// converts it to the visitor's zone).
export function minuteStr(ts: number): string {
  return new Date(ts).toISOString().slice(0, 16);
}

// One raw reading: timestamp (ms) + whether the app was up. `ms` is the
// round-trip latency, stamped on up readings only (a down reading's ms is
// time-to-failure, excluded from latency the same way it is in the buckets);
// undefined on down readings and on pre-upgrade entries loaded from an old file.
// `maint` marks a down reading inside a maintenance window (#293), which
// counts neither for nor against uptime.
export type Reading = { t: number; up: boolean; ms?: number; maint?: boolean };

// One completed outage as the poller recorded it (#175): the exact down- and
// up-transition instants (ms). Written at the moment of recovery from the
// persisted `downSince` mark, so the pair stays poll-exact at any age instead
// of degrading to hour-bucket bounds when the recent ring ages it out. The
// start instant doubles as the outage's stable identity (with the app id) —
// which is what the admin's incident `note` (#176) anchors to.
// `reason`: why its check failed (#666), from the first failed check that said.
export type RecordedOutage = { start: number; end: number; note?: string; reason?: string };

// Where what an app's check asks changed (#1196): the instant, and the tally
// of the checks since then in that same hour, which its bucket mixes with the
// ones before. The results before it are kept; the figures count from the
// last one (sinceCheckChanged).
export type CheckChange = { at: number } & Omit<Bucket, "hour">;

// The samples an app's figures count: all of them, or those since its check
// last changed, so a 0.0% the old check earned isn't shown beside a green dot
// the new one did.
export function sinceCheckChanged(
  buckets: Bucket[],
  readings: Reading[],
  change: CheckChange | undefined
): { buckets: Bucket[]; readings: Reading[] } {
  if (!change) return { buckets, readings };
  const { at, ...tally } = change;
  const hour = hourOf(at);
  const own = tally.up + tally.down + (tally.maint ?? 0) > 0 ? [{ hour, ...tally }] : [];
  return { buckets: [...own, ...buckets.filter((b) => b.hour > hour)], readings: readings.filter((r) => r.t >= at) };
}

// The same samples a stretch at a time: those before the first change, then
// those from each change to the next, the last being what the figures count.
// An hour with a change in it goes to each by its own tally, and what's left
// of it to the stretch it began in.
export function stretches(buckets: Bucket[], readings: Reading[], changes: readonly CheckChange[]): { buckets: Bucket[]; readings: Reading[] }[] {
  return Array.from({ length: changes.length + 1 }, (_, k) => {
    const from: CheckChange | undefined = changes[k - 1];
    const to: CheckChange | undefined = changes[k];
    const start = sinceCheckChanged(buckets, readings, from);
    if (!to) return start;
    const last = hourOf(to.at);
    return {
      readings: start.readings.filter((r) => r.t < to.at),
      buckets: start.buckets
        .filter((b) => b.hour <= last)
        .map((b) => {
          // A stretch within the hour has its own tally already.
          if (b.hour < last || (from && hourOf(from.at) === last)) return b;
          const later = changes.filter((c) => hourOf(c.at) === last);
          const less = (key: "up" | "down" | "maint" | "msCount" | "msSum") => Math.max(0, (b[key] ?? 0) - later.reduce((sum, c) => sum + (c[key] ?? 0), 0));
          return { ...b, up: less("up"), down: less("down"), maint: less("maint"), msCount: less("msCount"), msSum: less("msSum") };
        }),
    };
  });
}

// A strip's bars, each drawn from one check's results alone (#1196): a bar a
// change is in has those since, says when it was, and carries what came
// earlier in it (`before`), for it to be drawn in two halves with a line
// between. `edges` as barsFromBuckets has; `bars` draws the strip from one
// stretch.
export function barsByCheck(
  parts: readonly { buckets: Bucket[]; readings: Reading[] }[],
  changes: readonly Pick<CheckChange, "at">[],
  edges: readonly number[],
  bars: (part: { buckets: Bucket[]; readings: Reading[] }) => BarPoint[]
): BarPoint[] {
  const drawn = new Map<number, BarPoint[]>();
  const of = (k: number) => {
    let points = drawn.get(k);
    if (!points) drawn.set(k, (points = bars(parts[k])));
    return points;
  };
  const earlier = (k: number) => bars({ buckets: parts.slice(0, k).flatMap((p) => p.buckets), readings: parts.slice(0, k).flatMap((p) => p.readings) });
  return Array.from({ length: edges.length - 1 }, (_, i) => {
    const k = changes.filter((c) => c.at < edges[i + 1]).length;
    const at = changes[k - 1]?.at;
    const p = of(k)[i];
    if (at === undefined || at < edges[i]) return p;
    const { uptime, ms, maint } = earlier(k)[i];
    return { ...p, changed: at, before: { uptime, ms, ...(maint ? { maint } : {}) } };
  });
}

// Resample raw readings into `bars` equal time buckets over [startMs, endMs),
// oldest → newest, for the 1h view. A reading is a step, not a point: between
// polls the service state is known well enough for display, so each reading
// holds until the next one (capped at `holdMs` so a poller outage still reads
// as a gap). Buckets weight overlapping readings by covered time; a bucket no
// reading reaches is null (empty, not down). Without the hold, any poll
// cadence coarser than the bucket width — the shipped default is 5 min against
// 2-min buckets — rendered an alternating comb of filled and empty pills that
// looked like flapping (#108). Every range uses the same bucket count so the
// strip keeps its size.
export function fixedBarsFromReadings(
  readings: Reading[],
  startMs: number,
  endMs: number,
  bars: number,
  holdMs: number
): BarPoint[] {
  const span = (endMs - startMs) / bars;
  // `msWsum`/`msWtime` are the overlap-weighted latency numerator/denominator:
  // each up reading that carries an ms contributes ms × overlap, so a bar's
  // latency is the time-weighted average of the readings covering it. Readings
  // without an ms (down, or old entries) contribute to neither, so they don't
  // pull the average.
  const acc = Array.from({ length: bars }, () => ({
    up: 0,
    total: 0,
    maint: 0,
    msWsum: 0,
    msWtime: 0,
  }));
  // The ring is appended chronologically; sort defensively since the step span
  // of each reading is derived from its successor.
  const sorted = [...readings].sort((a, b) => a.t - b.t);
  for (let k = 0; k < sorted.length; k++) {
    const r = sorted[k];
    const next = sorted[k + 1];
    // The reading covers [r.t, next poll), capped at holdMs; clip to the window.
    // A reading from before the window can still cover its opening buckets.
    const lo = Math.max(r.t, startMs);
    const hi = Math.min(next ? next.t : endMs, r.t + holdMs, endMs);
    if (hi <= lo) continue;
    for (let i = Math.max(0, Math.floor((lo - startMs) / span)); i < bars; i++) {
      const bStart = startMs + i * span;
      if (bStart >= hi) break;
      const overlap = Math.min(bStart + span, hi) - Math.max(bStart, lo);
      if (overlap <= 0) continue;
      if (r.maint) {
        acc[i].maint += overlap;
        continue;
      }
      acc[i].total += overlap;
      if (r.up) acc[i].up += overlap;
      if (r.up && r.ms != null) {
        acc[i].msWsum += r.ms * overlap;
        acc[i].msWtime += overlap;
      }
    }
  }
  return acc.map((a, i) =>
    withMaint(
      {
        at: minuteStr(startMs + i * span),
        uptime: a.total === 0 ? null : (a.up / a.total) * 100,
        ms: a.msWtime === 0 ? null : Math.round(a.msWsum / a.msWtime),
      },
      a.maint > 0 && a.up === a.total
    )
  );
}

// Resample hourly up/down buckets into `bars` equal time buckets over
// [startMs, endMs), weighting each hour by how much of it overlaps a bucket.
// One rule covers both directions: wide ranges (a bucket spans many hours) sum
// the hours inside it, while a sub-hour bucket takes its covering hour's ratio
// unchanged — so every bucket is filled (no gaps) whatever the range. `atOf`
// stamps each bucket's label instant. Uptime is null where no hour had data.
export function fixedBarsFromBuckets(
  buckets: Bucket[],
  startMs: number,
  endMs: number,
  bars: number,
  atOf: (ms: number) => string
): BarPoint[] {
  const span = (endMs - startMs) / bars;
  return barsFromBuckets(
    buckets,
    Array.from({ length: bars + 1 }, (_, i) => (i === bars ? endMs : startMs + i * span)),
    atOf
  );
}

// The same resampling over bars of any widths: `edges` holds the bars + 1
// boundaries, oldest first (dayAlignedEdges builds the calendar-day ones).
export function barsFromBuckets(
  buckets: Bucket[],
  edges: number[],
  atOf: (ms: number) => string
): BarPoint[] {
  const bars = edges.length - 1;
  const startMs = edges[0];
  const endMs = edges[bars];
  const acc = Array.from({ length: bars }, () => ({
    up: 0,
    down: 0,
    maint: 0,
    msCount: 0,
    msSum: 0,
  }));
  for (const b of buckets) {
    const hStart = b.hour * HOUR_MS;
    const lo = Math.max(hStart, startMs);
    const hi = Math.min(hStart + HOUR_MS, endMs);
    if (hi <= lo) continue; // hour outside the window
    for (let i = firstBarAt(edges, lo); i < bars; i++) {
      const bStart = edges[i];
      if (bStart >= hi) break;
      const overlap = Math.min(edges[i + 1], hi) - Math.max(bStart, lo);
      if (overlap <= 0) continue;
      const w = overlap / HOUR_MS;
      acc[i].up += b.up * w;
      acc[i].down += b.down * w;
      acc[i].maint += (b.maint ?? 0) * w;
      // Latency rides along with the same hour-overlap weight as up/down. The
      // weight cancels in the msSum/msCount ratio within a single hour and
      // correctly blends the ratios when a bar straddles several hours.
      acc[i].msCount += b.msCount * w;
      acc[i].msSum += b.msSum * w;
    }
  }
  return acc.map((a, i) => {
    const total = a.up + a.down;
    return withMaint(
      {
        at: atOf(edges[i]),
        uptime: total === 0 ? null : (a.up / total) * 100,
        ms: a.msCount === 0 ? null : Math.round(a.msSum / a.msCount),
      },
      a.maint > 0 && a.down === 0
    );
  });
}

// Index of the last bar starting at or before `ms` (binary search over the
// ascending edges), so an hour's loop starts at the bar it first overlaps.
function firstBarAt(edges: number[], ms: number): number {
  let lo = 0;
  let hi = edges.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (edges[mid] <= ms) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// A bar with maintenance downtime and no real downtime is a maintenance bar
// (#293); real downtime in the same bar wins, since that's the news.
function withMaint(p: BarPoint, maint: boolean): BarPoint {
  return maint ? { ...p, maint: true } : p;
}

// Uptime % (0–100) across readings at/after `sinceMs`, or null if none.
export function recentPct(readings: Reading[], sinceMs: number): number | null {
  let up = 0;
  let total = 0;
  for (const r of readings) {
    if (r.t < sinceMs || r.maint) continue;
    total++;
    if (r.up) up++;
  }
  return total === 0 ? null : (up / total) * 100;
}

// Uptime % (0–100) across buckets at or after `sinceHour`, or null if no samples.
export function uptimePct(buckets: Bucket[], sinceHour: number): number | null {
  let up = 0;
  let total = 0;
  for (const b of buckets) {
    if (b.hour < sinceHour) continue;
    up += b.up;
    total += b.up + b.down;
  }
  return total === 0 ? null : (up / total) * 100;
}

// Average/max latency across buckets at or after `sinceHour`, or null when no
// hour in the window carries a latency sample. The average uses `msCount` (the
// count of up checks that actually contributed an ms), NOT `up`, so a window
// that spans the upgrade boundary — pre-upgrade hours have up tallies but
// msCount 0 — averages only the hours that recorded latency instead of diluting
// the sum with checks that never sampled it.
export function latencyOverBuckets(
  buckets: Bucket[],
  sinceHour: number
): LatencyStat | null {
  let count = 0;
  let sum = 0;
  let max = 0;
  for (const b of buckets) {
    if (b.hour < sinceHour) continue;
    count += b.msCount;
    sum += b.msSum;
    if (b.msMax > max) max = b.msMax;
  }
  return count === 0 ? null : { avg: Math.round(sum / count), max: Math.round(max) };
}

// Average/max latency across the raw recent ring at/after `sinceMs`, or null if
// none. Mirrors recentPct but over up readings only — a down reading (or an old
// entry) has no ms and is skipped, so its time-to-failure never distorts the
// average.
export function recentLatency(
  readings: Reading[],
  sinceMs: number
): LatencyStat | null {
  let count = 0;
  let sum = 0;
  let max = 0;
  for (const r of readings) {
    if (r.t < sinceMs) continue;
    if (!r.up || r.ms == null) continue;
    count++;
    sum += r.ms;
    if (r.ms > max) max = r.ms;
  }
  return count === 0 ? null : { avg: Math.round(sum / count), max: Math.round(max) };
}

// Epoch ms of the app's oldest recorded sample across both stores, or null when
// it has none. The hourly buckets and the raw recent ring are independent, so
// the oldest is the min of a bucket's start instant (its hour × HOUR_MS) and a
// recent reading's `t`. The client compares this to a range's window start to
// tell whether the recorded history actually reaches back far enough to back
// the range's uptime %, and if not, how far back it really goes (the "since …"
// note on the /status page). It's all already in memory, so this is a plain
// min over what getHistory already builds.
export function oldestSampleMs(
  buckets: Bucket[],
  readings: Reading[]
): number | null {
  let oldestBucketHour: number | null = null;
  for (const b of buckets) {
    if (oldestBucketHour === null || b.hour < oldestBucketHour)
      oldestBucketHour = b.hour;
  }
  let oldestReading: number | null = null;
  for (const r of readings) {
    if (oldestReading === null || r.t < oldestReading) oldestReading = r.t;
  }
  if (oldestBucketHour === null) return oldestReading;
  // A bucket only knows its hour, so its start instant overstates coverage by
  // up to an hour — which on the 1h range can claim the whole window a
  // minutes-old app doesn't have. When the ring's oldest reading falls in that
  // same hour it's the sample that opened the bucket (or at worst a later one,
  // erring toward claiming less), so prefer the exact instant.
  if (oldestReading !== null && hourOf(oldestReading) <= oldestBucketHour)
    return oldestReading;
  return oldestBucketHour * HOUR_MS;
}

// Derive the detail page's outage log (#150) from the recorded history.
// Sources with different resolutions, stitched newest-wins:
//
// - The ONGOING outage comes from `downSinceMs` (the poller's persisted mark —
//   exact, and it can pre-date everything else). Recorded data at/after it is
//   the same outage and is not re-listed.
// - Completed outages come from `recorded` (#175): the exact transition pairs
//   the poller persisted at each recovery. Exact at any age.
// - Both fallbacks below exist only for history from before recording began —
//   pre-upgrade files — so they are clipped to strictly-before the first
//   recorded outage (they'd re-derive the same outages otherwise):
//   - Completed outages inside the recent ring's coverage are poll-exact: a
//     run of consecutive down readings, ended by the next up reading.
//   - Older outages come from the hourly buckets: a run of consecutive hours
//     each containing downtime. Bounds are hour-granular (`exact: false`) and
//     `downMs` is estimated from the down-check count × the poll interval. An
//     hour with no bucket at all breaks a run — the server wasn't watching,
//     and an unwatched gap must not be presented as one long outage.
//
// A final merge pass joins adjacent entries closer than the poll hold (a
// boundary artifact where one real outage straddles the ring/bucket seam), and
// the list is returned newest-first, capped at `maxEntries`.
export function extractOutages(
  recorded: RecordedOutage[],
  buckets: Bucket[],
  readings: Reading[],
  downSinceMs: number | null,
  now: number,
  intervalMinutes: number,
  maxEntries = 20
): OutageEntry[] {
  const holdMs = 2 * intervalMinutes * MIN_MS;
  const sorted = [...readings].sort((a, b) => a.t - b.t);
  const ringStart = sorted.length > 0 ? sorted[0].t : null;
  // Everything from the ongoing outage's start onward belongs to its single
  // entry; historical runs are clipped to strictly-before it.
  const historyEnd = downSinceMs ?? Infinity;
  const entries: OutageEntry[] = [];

  // Recorded outages (poll-exact at any age). Retention is enforced here as
  // well as at record/load time so a long-running server's in-memory records
  // age out on the same 90-day horizon as the buckets they sit beside.
  const retentionCutoff = now - RETENTION_HOURS * HOUR_MS;
  const recSorted = recorded
    .filter((o) => o.end >= retentionCutoff && o.start < historyEnd)
    .sort((a, b) => a.start - b.start);
  const firstRecordedMs = recSorted.length > 0 ? recSorted[0].start : Infinity;
  for (const o of recSorted) {
    const entry: OutageEntry = {
      startMs: o.start,
      endMs: o.end,
      downMs: o.end - o.start,
      exact: true,
      recorded: true,
    };
    if (o.note != null) entry.note = o.note;
    if (o.reason) entry.reason = o.reason;
    entries.push(entry);
  }

  // Ring runs (poll-exact), clipped to before recording began — a completed
  // run the poller observed after that is already a recorded entry, and
  // re-listing it would double the outage in the merge pass. A run that
  // reaches the ring's end without an observed recovery is the current
  // outage — represented by the downSince entry below when the mark exists,
  // or as ongoing from its first down reading when it doesn't (an old history
  // file without the mark).
  let runStart: number | null = null;
  for (const r of sorted) {
    if (r.maint) continue; // maintenance is not an outage (#293)
    if (!r.up && runStart === null) runStart = r.t;
    if (r.up && runStart !== null) {
      if (runStart < historyEnd && runStart < firstRecordedMs) {
        entries.push({
          startMs: runStart,
          endMs: r.t,
          downMs: r.t - runStart,
          exact: true,
        });
      }
      runStart = null;
    }
  }
  if (runStart !== null && downSinceMs === null) {
    entries.push({ startMs: runStart, endMs: null, downMs: now - runStart, exact: true });
  }

  // Bucket runs (hour-granular), only for hours neither the ring nor the
  // recorded entries already cover — and never past the ongoing outage's
  // start.
  const bucketCutoffHour = Math.min(
    ringStart !== null ? hourOf(ringStart) : Infinity,
    downSinceMs !== null ? hourOf(downSinceMs) : Infinity,
    firstRecordedMs !== Infinity ? hourOf(firstRecordedMs) : Infinity
  );
  const downHours = buckets
    .filter((b) => b.down > 0 && b.hour < bucketCutoffHour)
    .sort((a, b) => a.hour - b.hour);
  let run: { first: number; last: number; downChecks: number } | null = null;
  const flushRun = () => {
    if (!run) return;
    const startMs = run.first * HOUR_MS;
    const endMs = (run.last + 1) * HOUR_MS;
    entries.push({
      startMs,
      endMs,
      downMs: Math.min(run.downChecks * intervalMinutes * MIN_MS, endMs - startMs),
      exact: false,
    });
    run = null;
  };
  for (const b of downHours) {
    if (run && b.hour === run.last + 1) {
      run.last = b.hour;
      run.downChecks += b.down;
    } else {
      flushRun();
      run = { first: b.hour, last: b.hour, downChecks: b.down };
    }
  }
  flushRun();

  // The ongoing outage, from the persisted mark (exact even when it started
  // before the ring's oldest reading).
  if (downSinceMs !== null) {
    entries.push({
      startMs: downSinceMs,
      endMs: null,
      downMs: now - downSinceMs,
      exact: true,
    });
  }

  // Merge adjacent entries closer than the poll hold: one real outage can
  // straddle the bucket/ring seam and arrive here as two touching runs.
  // Recorded entries never take part — a recorded pair is one whole outage by
  // construction (the poller saw an up between two records, so two records
  // are two real outages), and each must stay its own row so its identity
  // (startMs) remains addressable for incident notes (#176).
  entries.sort((a, b) => a.startMs - b.startMs);
  const merged: OutageEntry[] = [];
  for (const e of entries) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      !prev.recorded &&
      !e.recorded &&
      prev.endMs !== null &&
      e.startMs - prev.endMs <= holdMs
    ) {
      prev.endMs = e.endMs;
      prev.downMs += e.downMs;
      prev.exact = prev.exact && e.exact;
    } else {
      merged.push({ ...e });
    }
  }
  return merged.reverse().slice(0, maxEntries);
}

// The first hour a window of `hours` counts. The hour it is now is the last, so
// a day is 24 hourly tallies: starting from `nowHour - 24` counted 25 (#1258),
// and an outage in the one too many left a figure below 100% beside a history
// that was all green.
export const windowStart = (nowHour: number, hours: number): number => nowHour - hours + 1;

// Day-scale windows from the hourly buckets. `h1` is added at read time from the
// raw recent ring (see getHistory), since the buckets are only hourly.
export function dayWindows(
  buckets: Bucket[],
  nowHour: number
): Omit<UptimeWindows, "h1"> {
  return {
    d1: uptimePct(buckets, windowStart(nowHour, 24)),
    d7: uptimePct(buckets, windowStart(nowHour, 24 * 7)),
    d30: uptimePct(buckets, windowStart(nowHour, 24 * 30)),
    d90: uptimePct(buckets, windowStart(nowHour, 24 * 90)),
  };
}

// Latency counterpart of dayWindows, over the same day-scale cutoffs. `h1` comes
// from the recent ring in getHistory.
export function latencyDayWindows(
  buckets: Bucket[],
  nowHour: number
): Omit<LatencyWindows, "h1"> {
  return {
    d1: latencyOverBuckets(buckets, windowStart(nowHour, 24)),
    d7: latencyOverBuckets(buckets, windowStart(nowHour, 24 * 7)),
    d30: latencyOverBuckets(buckets, windowStart(nowHour, 24 * 30)),
    d90: latencyOverBuckets(buckets, windowStart(nowHour, 24 * 90)),
  };
}
