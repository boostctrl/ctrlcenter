"use client";

import { memo, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  formatBarLabel,
  sinceWhen,
  timelineSummary,
  uptimeWords,
  barSpan,
  barsSince,
  type StatusRangeKey,
  type AppStatus,
  type AppUptime,
  type BarPoint,
  type CheckType,
  type StatusTone,
  type StatusUptime,
  type UptimeBar,
} from "@/lib/status";
import { formatInZone, formatRangeInZone, timeOpts, withZone, type TimeFormat } from "@/lib/datetime";
import { stateOf, type State } from "@/lib/status-style";
import { addressPort, checkPort } from "@/lib/check-port";
import { useViewerZone } from "./PrefsProvider";
import { useNow } from "./useNow";

// Shared display primitives for the status pages: the uptime heartbeat strip,
// the live-state dot, and the small time/format helpers the /status rows and
// the per-service detail page (#150) both render. Extracted from StatusPage
// when the detail page became the second consumer.

// What a check actually contacts, for the status detail's "Target" row
// (#898, #902): the full address (credentials stripped) for HTTP, keyword
// and JSON checks, which request it; the host and the port the check picks
// (lib/check-port.ts) for TCP, DNS and TLS, leaving out DNS's 53 and TLS's
// 443; the host alone for ping, which has no port; and nothing for a push
// check, which contacts nothing.
export function checkTarget(url: string, type: string, port?: number | null): string {
  if (type === "push") return "";
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (type === "http" || type === "keyword" || type === "json") {
    u.username = "";
    u.password = "";
    return u.toString();
  }
  if (type === "icmp") return u.hostname;
  const at = checkPort(type as CheckType, port, addressPort(url));
  if (at === null) return u.host;
  return (type === "dns" && at === 53) || (type === "tls" && at === 443) ? u.hostname : `${u.hostname}:${at}`;
}

// Display host (no scheme/path) for an app URL; falls back to the raw string.
export function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

// Whole units, counted down as downDuration counts, so "Checked 3m ago"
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
export function instantLabel(from: number, timeZone: string, tag = "", format: TimeFormat = "12h"): string {
  return withZone(
    formatInZone(new Date(from), timeZone, { month: "short", day: "numeric", ...timeOpts(format) }),
    tag
  );
}

// From one instant to another, the day said once when it's the same:
// "Dec 22, 21:35 – 22:01" (#1260). The zone as instantLabel names it.
export function rangeLabel(from: number, to: number, timeZone: string, tag = "", format: TimeFormat = "12h"): string {
  return withZone(formatRangeInZone(new Date(from), new Date(to), timeZone, { month: "short", day: "numeric", ...timeOpts(format) }), tag);
}

// Since when what's down has been, after a status summary's words (#819):
// the Status page's and a board's status line say it alike, from the
// poller's marks (downSince). "since 12:40 PM, for 12m" of one app down,
// or of several that went in the same check; "Old NAS the longest,
// since …" of the one down longest of several; "the first since …" where
// several went first, together (#819's second try-out: one of them was
// named, at random). The time alone for today, as the wall says it, and
// a time and a duration each kept on one line.
export function downSinceLine(
  went: { since: number; name: string | null; all: boolean } | null,
  now: number,
  timeZone: string,
  tag = "",
  format: TimeFormat = "12h"
): string | null {
  if (!went) return null;
  const when = `since ${withZone(sinceWhen(went.since, now, timeZone, {}, format), tag)}, for\u00a0${downDuration(went.since, now).replace(/ /g, "\u00a0")}`;
  return went.all ? when : went.name ? `${went.name} the longest, ${when}` : `the first ${when}`;
}

// A state's dot, on every page: up is solid, and down and maintenance are hollow
// rings, so it reads by its shape as well as its color (#273, #1332).
export const STATE_DOT: Record<State, string> = {
  up: "bg-status-up",
  warning: "bg-status-warning-mark",
  maintenance: "border-2 border-status-info",
  down: "border-2 border-status-down",
};

// A status summary's dot, by its tone (statusSummary): a warning amber, as
// on a tile (#819's second try-out: green beside an amber tile).
export const TONE_DOT: Record<StatusTone, string> = {
  checking: "bg-fg/25",
  down: STATE_DOT.down,
  incident: "bg-status-warning-mark",
  maintenance: STATE_DOT.maintenance,
  warning: "bg-status-warning-mark",
  up: "bg-status-up",
};

// A maintenance bar (#293) is neutral: the downtime was planned.
const MAINT_BAR = "bg-status-info/60";

export function uptimeColor(u: number | null): string {
  // No-data bars read as clearly empty slots (much fainter than any colored
  // "has-data" bar) so gaps don't get mistaken for a red "down" reading.
  if (u == null) return "bg-fg/[0.06]";
  if (u >= 99.5) return "bg-status-up/80"; // perfect
  if (u >= 95) return "bg-status-up/55"; // a few blips
  if (u >= 75) return "bg-status-warning-mark/70"; // degraded
  if (u >= 50) return "bg-orange-500/80"; // heavily degraded
  return "bg-status-down/75"; // mostly down
}

const barColor = (p: Pick<BarPoint, "uptime" | "maint">): string => (p.maint ? MAINT_BAR : uptimeColor(p.uptime));
const cardColor = (bar: UptimeBar): string => (bar === "maint" ? MAINT_BAR : uptimeColor(bar));

export function StateDot({ status }: { status: AppStatus | undefined }) {
  const state = stateOf(status);
  return (
    <span className="relative flex h-2.5 w-2.5 shrink-0">
      {state === "up" && (
        <span className="absolute inline-flex h-full w-full motion-safe:animate-ping rounded-full bg-status-up/60" />
      )}
      <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${state ? STATE_DOT[state] : "bg-fg/25"}`} />
    </span>
  );
}

// A bar what an app's check asks changed in (#1196): what the check before it
// found on the left, what it has found since on the right, and a line
// between, a little taller than the strip.
export function SplitBar({ before, after, line = "-inset-y-1" }: { before: ReactNode; after: ReactNode; line?: string }) {
  return (
    <>
      {before}
      <span aria-hidden data-check-changed className={`pointer-events-none absolute left-1/2 z-10 w-px -translate-x-1/2 rounded-full bg-fg/80 sm:w-0.5 ${line}`} />
      {after}
    </>
  );
}
export const changedBars = (points: readonly Pick<BarPoint, "changed">[]): number[] => points.flatMap((p, i) => (p.changed === undefined ? [] : [i]));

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
  points: read,
  timeZone,
  zoneTag = "",
  range,
  uptimePct,
  since = null,
  detail = false,
  focusable = true,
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
  // A Tab stop of its own, for the arrow keys' bar-by-bar readout. The
  // status list's strips aren't (#917: each row was two stops, its link and
  // its strip): the row opens the app's page, whose strip is.
  focusable?: boolean;
}) {
  // The bucket the keyboard/tap traversal is currently on, or null when idle.
  // One active index per strip (not per bar) keeps the strip a single tab stop:
  // arrows move this index, its bar shows a focus ring, and its detail is
  // announced/shown below. Cleared on Escape or blur.
  const [active, setActive] = useState<number | null>(null);
  const { timeFormat } = useViewerZone();
  // Where the spoken worst window must end (#769).
  const now = useNow(60_000);
  const points = barsSince(read, range, since);
  if (points.length === 0) return null;
  // Each bar covers this slice of the range's window. Passed to formatBarLabel
  // so a sub-day bucket reads as a range ("Jul 7, 5:54 – 6:42 PM") and a bar
  // of several days as its dates ("Oct 10 – 12", the 90d strip, #401); a
  // single day stays a single date.
  const bucketMs = barSpan(points, range);
  // The detail line for one bar — the same text the mouse tooltip shows, reused
  // for the traversal's live region and its visible readout so keyboard, touch,
  // and screen-reader users all get exactly what a hover reveals.
  const bucketLabel = (p: BarPoint) =>
    `${reading(p)}${p.changed === undefined ? "" : ` · check changed ${instantLabel(p.changed, timeZone, zoneTag, timeFormat)}${p.before?.uptime == null ? "" : `, ${uptimeWords(p.before.uptime)} up before`}`}`;
  const reading = (p: BarPoint) =>
    p.maint
      ? `${formatBarLabel(p.at, timeZone, bucketMs, zoneTag, undefined, timeFormat)}: maintenance`
      : p.uptime == null
        ? `${formatBarLabel(p.at, timeZone, bucketMs, zoneTag, undefined, timeFormat)}: no data`
        : `${formatBarLabel(p.at, timeZone, bucketMs, zoneTag, undefined, timeFormat)}: ${uptimeWords(p.uptime)} up${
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
        aria-label={timelineSummary(points, timeZone, range, uptimePct, zoneTag, { from: since, to: now }, timeFormat)}
        {...(focusable
          ? { tabIndex: 0, onKeyDown, onBlur: () => setActive(null) }
          : // A tapped bar's readout goes when the pointer does.
            { onMouseLeave: () => setActive(null) })}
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
            className={`min-w-0 flex-1 rounded-full ${p.before ? "relative flex" : barColor(p)}${
              active === i ? " ring-2 ring-fg/70" : ""
            }`}
          >
            {p.before && (
              <SplitBar
                before={<span className={`flex-1 rounded-l-full ${barColor(p.before)}`} />}
                after={<span className={`flex-1 rounded-r-full ${barColor(p)}`} />}
              />
            )}
          </span>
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
        className={`text-xs text-ink-45 even-figures ${
          active == null ? "sr-only" : ""
        }`}
      >
        {active == null ? "" : bucketLabel(points[active])}
      </p>
    </div>
  );
});

// A status card's strip (#1227): one window's bars from /api/status/uptime,
// small. It's drawn for the eye alone: the row it's in says the uptime, and
// opens the app's page, whose strip reads bar by bar. Memoized as the one
// above is.
export const UptimeStrip = memo(function UptimeStrip({
  bars,
  from,
  barMs,
  since,
  changed,
  timeZone,
  zoneTag = "",
  className = "",
}: Pick<AppUptime, "bars" | "since" | "changed"> &
  Pick<StatusUptime, "from" | "barMs"> & {
    timeZone: string;
    zoneTag?: string;
    className?: string;
  }) {
  const { timeFormat } = useViewerZone();
  const now = useNow(60_000);
  const label = (bar: UptimeBar, i: number) => {
    const at = new Date(from + i * barMs).toISOString().slice(0, 16);
    // `since` is the figure's, later than the bars before a change (#1196).
    const when = formatBarLabel(at, timeZone, barMs, zoneTag, { from: changed === undefined ? since : null, to: now }, timeFormat);
    return `${when}: ${bar === "maint" ? "maintenance" : bar === null ? "no data" : `${uptimeWords(bar)} up`}`;
  };
  return (
    <span aria-hidden data-uptime-strip className={`h-5 items-stretch gap-[2px] ${className}`}>
      {bars.map((bar, i) => {
        const split = changed?.find((c) => c.bar === i);
        return split ? (
          <span key={i} title={`${label(bar, i)} · check changed`} className="relative flex min-w-0 flex-1 rounded-full">
            <SplitBar
              before={<span className={`flex-1 rounded-l-full ${cardColor(split.before)}`} />}
              after={<span className={`flex-1 rounded-r-full ${cardColor(bar)}`} />}
            />
          </span>
        ) : (
          <span key={i} title={label(bar, i)} className={`min-w-0 flex-1 rounded-full ${cardColor(bar)}`} />
        );
      })}
    </span>
  );
});
