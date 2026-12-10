"use client";

import { memo, useState, type KeyboardEvent } from "react";
import {
  formatBarLabel,
  timelineSummary,
  STATUS_RANGE_MS,
  type StatusRangeKey,
  type AppStatus,
  type BarPoint,
} from "@/lib/status";
import { formatInZone, withZone } from "@/lib/datetime";
import { useNow } from "./useNow";

// Shared display primitives for the status pages: the uptime heartbeat strip,
// the live-state dot, and the small time/format helpers the /status rows and
// the per-service detail page (#150) both render. Extracted from StatusPage
// when the detail page became the second consumer.

// Display host (no scheme/path) for an app URL; falls back to the raw string.
// What a check actually contacts, for the status detail's "Target" row: the
// full URL (credentials stripped) for HTTP/keyword checks, which request it.
// DNS ignores the web port; TCP uses its configured, URL or scheme port (#898).
export function checkTarget(url: string, type: string, port?: number | null): string {
  if (type === "dns" || type === "tcp") {
    try {
      const u = new URL(url);
      const checkPort = type === "dns"
        ? port ?? 53
        : port ?? (u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80);
      return type === "dns" && checkPort === 53
        ? u.hostname
        : `${u.hostname}:${checkPort}`;
    } catch {
      return url;
    }
  }
  if (type !== "http" && type !== "keyword") return host(url);
  try {
    const u = new URL(url);
    u.username = "";
    u.password = "";
    return u.toString();
  } catch {
    return url;
  }
}

export function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

// Whole units, counted down as downDuration counts, so "Updated 3m ago"
// never reads as longer than an outage "for 3m" that began before it (#771).
function span(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86_400)}d`;
}

// How long ago: "3m ago". A server's time a little ahead of this clock
// reads as "just now".
export function relativeTime(from: number, now: number): string {
  const ms = Math.max(0, now - from);
  return ms < 5000 ? "just now" : `${span(ms)} ago`;
}

// How long until a time still to come, as a token's expiry: "in 2d".
export function timeUntil(to: number, now: number): string {
  const ms = Math.max(0, to - now);
  return ms < 5000 ? "now" : `in ${span(ms)}`;
}

// How long an outage has run, compact by scale so it fits a tight detail line:
// minutes under an hour ("3m"), hours+minutes under a day ("1h 12m"),
// days+hours beyond ("2d 4h").
export function downDuration(from: number, now: number): string {
  const mins = Math.max(0, Math.floor((now - from) / 60_000));
  if (mins < 1) return "<1m"; // "for 0m" would read like a bug
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m`;
  return `${Math.floor(hrs / 24)}d ${hrs % 24}h`;
}

// Absolute instant as date + clock time ("Jul 4, 5:04 PM") in the visitor's
// zone — outage starts/ends on both status pages — with the zone named
// after it where that isn't the site's (`tag`, #747). An unreadable zone
// reads as UTC, as formatSince's does in lib/status.ts.
export function instantLabel(from: number, timeZone: string, tag = ""): string {
  return withZone(
    formatInZone(new Date(from), timeZone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true }),
    tag
  );
}

// A maintenance bar (#293) is neutral: the downtime was planned.
const MAINT_BAR = "bg-status-info/60";

export function uptimeColor(u: number | null): string {
  // No-data bars read as clearly empty slots (much fainter than any colored
  // "has-data" bar) so gaps don't get mistaken for a red "down" reading.
  if (u == null) return "bg-fg/[0.06]";
  if (u >= 99.5) return "bg-status-up/80"; // perfect
  if (u >= 95) return "bg-status-up/55"; // a few blips
  if (u >= 75) return "bg-status-warning/70"; // degraded
  if (u >= 50) return "bg-orange-500/80"; // heavily degraded
  return "bg-status-down/75"; // mostly down
}

export function StateDot({ status }: { status: AppStatus | undefined }) {
  const warn = Boolean(status?.up && status.warning);
  const cls = !status
    ? "bg-fg/25"
    : warn
      ? "bg-status-warning"
      : status.up
        ? "bg-status-up"
        : status.maintenance
          ? "bg-status-info"
          : "bg-status-down";
  return (
    <span className="relative flex h-2.5 w-2.5 shrink-0">
      {status?.up && !warn && (
        <span className="absolute inline-flex h-full w-full motion-safe:animate-ping rounded-full bg-status-up/60" />
      )}
      <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${cls}`} />
    </span>
  );
}

// Uptime heartbeat timeline (Atlassian Statuspage / UptimeRobot style). The
// server resamples every range into a fixed number of bars per strip — the
// row strips are TIMELINE_BARS long, the detail page's large graph DETAIL_BARS
// — so a strip is the same length with equally-sized pills whatever range is
// selected. Bars share the width evenly (flex-1) and fill the row. Tooltips
// read in the visitor's time zone (see formatBarLabel), matching the rest of
// the app.
//
// Memoized: the pages re-render every 10s for their "now" tick, but a strip's
// props only change on the 30s poll — without memo each tick would rebuild
// every strip's tooltip labels, the aria summary, and their Intl formatters
// for identical output.
export const StatusTimeline = memo(function StatusTimeline({
  points,
  timeZone,
  zoneTag = "",
  range,
  uptimePct,
  since = null,
  detail = false,
}: {
  points: BarPoint[];
  timeZone: string;
  // The zone's name for a label with a clock time, where the visitor's
  // zone isn't the site's (#747).
  zoneTag?: string;
  // The range the strip is showing. Sets each bucket's width so a sub-day
  // bucket's tooltip labels the interval it spans, not a single instant.
  range: StatusRangeKey;
  // The displayed windowed uptime %, quoted in the strip's spoken summary so a
  // screen reader hears the same figure the page shows (the bucket-mean
  // fallback can drift a few tenths from it).
  uptimePct: number | null;
  // When the app's history begins, so the spoken worst window starts no
  // earlier, nor ends after now (#769).
  since?: number | null;
  // The detail page's large-graph variant: a taller strip, and hairline gaps
  // below sm so its 90 bars still fit a phone's width.
  detail?: boolean;
}) {
  // The bucket the keyboard/tap traversal is currently on, or null when idle.
  // One active index per strip (not per bar) keeps the strip a single tab stop:
  // arrows move this index, its bar shows a focus ring, and its detail is
  // announced/shown below. Cleared on Escape or blur.
  const [active, setActive] = useState<number | null>(null);
  // Where the spoken worst window must end (#769).
  const now = useNow(60_000);
  if (points.length === 0) return null;
  // Each bar covers this slice of the range's window. Passed to formatBarLabel
  // so a sub-day bucket reads as a range ("Jul 7, 5:54 – 6:42 PM") and a bar
  // of several days as its dates ("Oct 10 – 12", the 90d strip, #401); a
  // single day stays a single date.
  const bucketMs = STATUS_RANGE_MS[range] / points.length;
  // The detail line for one bar — the same text the mouse tooltip shows, reused
  // for the traversal's live region and its visible readout so keyboard, touch,
  // and screen-reader users all get exactly what a hover reveals.
  const bucketLabel = (p: BarPoint) =>
    p.maint
      ? `${formatBarLabel(p.at, timeZone, bucketMs, zoneTag)}: maintenance`
      : p.uptime == null
        ? `${formatBarLabel(p.at, timeZone, bucketMs, zoneTag)}: no data`
        : `${formatBarLabel(p.at, timeZone, bucketMs, zoneTag)}: ${p.uptime.toFixed(1)}% up${
          // Append the bar's average latency when it recorded any up
          // check; omitted for bars with no latency sample.
          p.ms == null ? "" : ` · avg ${p.ms}ms`
        }`;
  // Arrow/Home/End move the active bucket; Escape clears it. One tab stop per
  // strip, chart-library style — the bars themselves never become tab stops.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    let next: number | null;
    if (e.key === "ArrowRight")
      next = active == null ? 0 : Math.min(points.length - 1, active + 1);
    else if (e.key === "ArrowLeft")
      next = active == null ? points.length - 1 : Math.max(0, active - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = points.length - 1;
    else if (e.key === "Escape") {
      if (active == null) return;
      e.preventDefault();
      setActive(null);
      return;
    } else return;
    e.preventDefault();
    setActive(next);
  };
  return (
    <div className="flex flex-col gap-1">
      {/* The strip is one tab stop with a whole-strip text alternative
          (timelineSummary) for screen readers; per-bucket detail comes from the
          arrow-key traversal below, not from dozens of focusable bars. */}
      <div
        role="img"
        aria-label={timelineSummary(points, timeZone, range, uptimePct, zoneTag, { from: since, to: now })}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
        className={`accent-focus flex items-stretch rounded-md border border-transparent outline-none ${
          detail ? "h-10 gap-px sm:h-12 sm:gap-[3px]" : "h-7 gap-[3px]"
        }`}
      >
        {points.map((p, i) => (
          // Position-unique key: bars are a fixed positional sequence, and two
          // buckets can share a minute-level `at`. A bare `p.at` key then
          // duplicates, corrupting reconciliation so a stale bar from the previous
          // range (e.g. 1h) lingers at the far end when switching views.
          <span
            key={`${p.at}-${i}`}
            title={bucketLabel(p)}
            // Tapping a bar is the touch path: it sets the active bucket (and
            // focuses the strip), surfacing the same label a hover would.
            onClick={() => setActive(i)}
            className={`min-w-0 flex-1 rounded-full ${p.maint ? MAINT_BAR : uptimeColor(p.uptime)}${
              active === i ? " ring-2 ring-fg/70" : ""
            }`}
          />
        ))}
        {/* The strip is history only — no trailing live "now" cell. #113 added
            one (an active outage can average down to invisibility on long
            ranges), but whatever its shape it read as part of the data it
            wasn't part of (#137, then #141: removed). "Down right now" still
            shows on the row: the StateDot, the red detail line ("Unreachable
            for 23m" — which is also what screen readers get), and the ring. */}
      </div>
      {/* The active bucket's detail: announced (aria-live) and shown near the
          strip while traversing. Always mounted so the live region is stable;
          collapses to sr-only empty text when idle, so it reserves no space and
          says nothing until a bucket is picked. */}
      <p
        aria-live="polite"
        className={`text-xs text-ink-45 tabular-nums ${
          active == null ? "sr-only" : ""
        }`}
      >
        {active == null ? "" : bucketLabel(points[active])}
      </p>
    </div>
  );
});
