"use client";

import Link from "next/link";
import { useId } from "react";
import { STATE_DOT, type ServiceState } from "./state";
import type { GlanceVisual } from "./glances";
import { DayStrip, SegmentBar, SegmentKey, Sparkline } from "./kit/charts";
import { TONE_DOT } from "./kit/tone";

// One service's complication on the Monitor face (#208, #223, #226): a compact
// clickable tile with a headline on the left — a ring gauge where a real
// proportion exists, otherwise a plain number badge — a status dot + label and
// one to three stat lines on the right, and a *purposeful* visual (a query
// sparkline, a next-7-days strip, or a request breakdown bar) where the service
// has one. A configured service links to its detail page; an unused one dims and
// links to Settings, so the face keeps its shape whether one service or all nine
// are running. Purely presentational — the content comes from the glance.

// One that leads nowhere doesn't rise under a pointer, as what can be pressed
// does (#1169).
const STILL =
  "[--surface-lift:0px] [--surface-bg-hover:var(--surface-bg)] [--surface-border-hover:var(--surface-border)] [--surface-shadow-hover:var(--surface-shadow)]";

export default function Complication({
  label,
  state,
  href,
  fill = false,
  bare = false,
  center,
  caption,
  ring,
  arc,
  alert,
  calm,
  warn,
  low,
  unsure,
  lines,
  visual,
  needs = "Needs fixing",
}: {
  label: string;
  state: ServiceState;
  // Where the tile leads; without one it's a plain tile (a public board tile,
  // #301).
  href?: string;
  // Fill its container (a board's grid cell) instead of sizing itself for
  // the Monitor face's flex rows.
  fill?: boolean;
  // Just the content: no card of its own, for a card that frames it with
  // more (the Integrations page's, with its Open and Configure, #586).
  bare?: boolean;
  center: string;
  caption: string;
  // 0..1 gauge fill; omitted → a plain number badge (no decorative ring).
  ring?: number;
  // What the ring's arc is the share of, as a line keyed to its color.
  arc?: string;
  alert?: boolean;
  // An alert whose headline is the good number, so it isn't drawn red
  // (#755).
  calm?: boolean;
  // Its trouble is all amber, worth a look (#804): an amber dot that says so.
  warn?: boolean;
  // A ring that's low, a battery's: amber, or red where something's wrong,
  // even with a headline that's otherwise calm (#1419).
  low?: boolean;
  // Its service doesn't say what the headline is: no green dot over a dash.
  unsure?: boolean;
  lines: string[];
  visual?: GlanceVisual;
  // What a red one says beside its name.
  needs?: string;
}) {
  const dim = state === "disabled" || state === "unconfigured";
  const labelId = useId();
  // Worth a look reads as stale does, amber; red and stale say it first.
  const amber = warn && !alert && state === "live";
  // A red tile's dot is red too, so what needs fixing never looks calmer
  // than what's worth a look (#804). A calm one's too (#916): its headline
  // stays its own colour, but a lighter integration reporting a problem
  // kept a green dot beside it.
  const red = !!alert && state === "live";
  // In-use tiles flow up to three per row on wide screens (two on tablets, one
  // on phones) and grow to fill, so a group of five lays out as a clean 3 + 2.
  // An off / not-set-up tile stays a compact chip that doesn't grow, so a
  // service you aren't using (e.g. Portainer) collapses out of the way instead
  // of claiming an equal slot. It recedes through the surface (no fill, no
  // shadow, dashed edge) rather than whole-tile opacity, which dragged its text
  // down to ~1.6:1 contrast (#273).
  const sizing = fill
    ? "w-full"
    : dim
      ? "grow-0 basis-60"
      : "grow basis-full off-small:basis-[calc(50%-0.375rem)] off-tablet:basis-[calc(33.333%-0.5rem)]";
  // Bare, it fills the card's height, so the card's Open and Configure sit
  // at its foot and line up across a row whatever the cards beside it hold
  // (#878).
  const className = bare
    ? "flex min-h-[6.5rem] w-full flex-1 items-center gap-4 p-4"
    : `glass-card flex min-h-[7rem] items-center gap-4 p-4 ${sizing} ${
        dim ? "[--surface-bg:transparent] [--surface-border-style:dashed] [--surface-shadow:0_0_transparent]" : ""
      } ${href ? "" : STILL}`;
  // The name and lines come first in the markup and the gauge is drawn
  // before them, so a screen reader announces the service before its
  // numbers: "Portainer, 2 stopped …, 13 running" (#518).
  const body = (
    <>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {/* The state's word goes under the name when both don't fit,
            and a name too long for the tile goes on to a second line: cut
            ("SEEDBOX DELUGE …", #1173), its rest was in a tooltip a touch
            screen never shows (#1187). */}
        <span className="flex items-start gap-1.5">
          <span
            aria-hidden
            className={`mt-[0.33rem] h-1.5 w-1.5 shrink-0 rounded-full ${red ? TONE_DOT.down : amber ? TONE_DOT.warn : unsure && state === "live" ? STATE_DOT.disabled : STATE_DOT[state]}`}
          />
          {/* What's before each of the two is drawn in its own left padding,
              which is out of sight at the start of a line: the word has its
              dot beside the name, and none under it. */}
          <span className="min-w-0 flex-1 overflow-x-clip">
            <span className="-ml-4 flex flex-wrap">
              <span id={labelId} className="card-lead min-w-0 max-w-full pl-4 [overflow-wrap:anywhere] text-[11px] font-medium tracking-wide text-ink-40 section-label">
                {label}
              </span>
              {/* The dot's amber alone doesn't say it (#518). */}
              {state === "stale" && <StateWord ink="text-status-warning">Stale</StateWord>}
              {amber && <StateWord ink="text-status-warning">Worth a look</StateWord>}
              {/* Nor the red one, in the Monitor's word for it (#1173). */}
              {red && <StateWord ink="text-status-down">{needs}</StateWord>}
            </span>
          </span>
        </span>
        {lines.map((text, i) => (
          <span
            key={i}
            // Two lines on a phone rather than one cut short (#772), and on
            // any screen that's touched, which never shows the tooltip with
            // the rest (#1355). Why it
            // can't be reached is said whole, at any width (#916: "Use a
            // status page's address, …/st…" ended there, with the rest only
            // in a tooltip).
            className={`${
              state === "unreachable" ? "[overflow-wrap:anywhere]" : "on-small:line-clamp-2 on-small:[overflow-wrap:anywhere] off-small:pointer-coarse:line-clamp-2 off-small:pointer-coarse:[overflow-wrap:anywhere] off-small:not-pointer-coarse:truncate"
            } ${lineInk(i === 0)}`}
            title={text}
          >
            {text}
          </span>
        ))}
        {arc && (
          <span className={`flex items-center gap-1.5 ${lineInk(lines.length === 0)}`}>
            <span aria-hidden className={`h-2 w-2 shrink-0 rounded-[2px] ${ARC_KEY[arcTone(state, alert && !calm)]}`} />
            <span className="min-w-0">{arc}</span>
          </span>
        )}
        {visual && <Visual visual={visual} />}
      </div>
      <span className="order-first flex shrink-0">
        {ring !== undefined ? (
          <Gauge state={state} center={center} caption={caption} ring={ring} alert={alert && (low || !calm)} low={low} />
        ) : (
          <NumberBadge center={center} caption={caption} alert={alert && !calm} />
        )}
      </span>
    </>
  );
  // A plain tile (a board's, signed out) is a group under its name, so a
  // screen reader meets each one apart (#916: eight tiles side by side were
  // one run of text). A link is one already, and a bare one is framed by
  // its card.
  return href ? (
    <Link href={href} className={className}>
      {body}
    </Link>
  ) : bare ? (
    <div className={className}>{body}</div>
  ) : (
    <div role="group" aria-labelledby={labelId} className={className}>
      {body}
    </div>
  );
}

function StateWord({ ink, children }: { ink: string; children: string }) {
  return (
    // Under the name on the narrowest tile it takes a second line, where its
    // end was cut off (#1386).
    <span className={`relative pl-4 text-[11px] font-medium tracking-wide section-label ${ink}`}>
      <span aria-hidden className="absolute inset-y-0 left-0 w-4 text-center text-ink-40">
        {" "}·
      </span>
      {" "}
      {children}
    </span>
  );
}

// The first of a tile's lines is its headline.
const lineInk = (first: boolean) => (first ? "text-sm font-semibold text-ink-90" : "text-xs text-ink-45");

// The arc's color, and its key's: red for trouble, amber for a last reading,
// else the accent.
type ArcTone = "down" | "warn" | "accent";
const arcTone = (state: ServiceState, alert?: boolean): ArcTone => (alert ? "down" : state === "stale" ? "warn" : "accent");
const ARC_STROKE: Record<ArcTone, string> = { down: "stroke-status-down", warn: "stroke-status-warning", accent: "stroke-[var(--accent-from)]" };
const ARC_KEY: Record<ArcTone, string> = { down: "bg-status-down", warn: "bg-status-warning", accent: "bg-[var(--accent-from)]" };

// What a dial's figure counts, under it: a caption that wraps at its
// spaces rather than running past its column ("Mbps download", #878). In
// its own case and at 10px (#1173): uppercased, a unit read "MB/S DOWN"
// beside "Up 257 KiB/s", and capitals fit the ring's 64px column only at
// the 7px nobody could read ("DOWNLOADING" takes 73px at 9px, 57 in its
// own case at 10).
// As wide as its longest word, so a wide font cuts none ("downloading" in
// Orbitron, #1267), and at least the readout's own width. Beside a tall
// figure it keeps its height: squeezed, it lost the tails of its second
// line's letters ("guests running").
function Caption({ children }: { children: string }) {
  return (
    <span className="mt-1 line-clamp-2 w-min min-w-full shrink-0 text-center text-[10px] leading-tight font-medium text-ink-45">
      {children}
    </span>
  );
}

// The ring gauge: a track circle under a fill arc, with the center token in
// it and its caption under it. Inside, the caption had the ring's narrow
// middle to itself and was clipped there ("DOWNLOADIN", #870, #936); under
// it, it has the column's whole width. r = 15.9155 makes the circumference ≈
// 100, so the fill dash array is simply `${percent} 100`. The arc uses
// currentColor so its tone (accent / amber / red) is set by a single
// text-color class.
function Gauge({
  state,
  center,
  caption,
  ring,
  alert,
  low,
}: {
  state: ServiceState;
  center: string;
  caption: string;
  ring: number;
  alert?: boolean;
  low?: boolean;
}) {
  const pct = Math.min(100, Math.max(0, ring * 100));
  const tone = ARC_STROKE[low && !alert ? "warn" : arcTone(state, alert)];
  return (
    // A 64px column, which a theme's large text would be cut by: the
    // figure and its caption hold their sizes (`type-hold`, #824).
    <span className="type-hold flex min-w-16 shrink-0 flex-col items-center">
      <span className="relative inline-flex h-16 w-16 items-center justify-center">
        {/* Drawn only: its number and caption are read out (#1168). */}
        <svg aria-hidden viewBox="0 0 36 36" className="absolute inset-0 h-full w-full -rotate-90">
          <circle
            cx="18"
            cy="18"
            r="15.9155"
            fill="none"
            className="text-fg/10"
            stroke="currentColor"
            strokeWidth="2.5"
          />
          <circle
            cx="18"
            cy="18"
            r="15.9155"
            fill="none"
            className={`chart-motion ${tone}`}
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={`${pct} 100`}
          />
        </svg>
        <span className="relative max-w-[3.25rem] truncate text-[15px] leading-none font-bold text-ink-90">{center}</span>
      </span>
      {caption && <Caption>{caption}</Caption>}
    </span>
  );
}

// The plain number badge for a count service (no measured proportion): a bold
// figure over its caption, in the same footprint as the gauge's ring so
// readouts align.
function NumberBadge({
  center,
  caption,
  alert,
}: {
  center: string;
  caption: string;
  alert?: boolean;
}) {
  // A longer figure is set smaller, so it fits the badge whole: four wide
  // digits at the full size overran it ("6318" read "63…", #1131). Those
  // sizes are worked out for the text's font, so the figure stays in it
  // under a theme with a font for numbers (#824), as the ring's does: a
  // wide one cut "58k" to "5…".
  const size = center.length >= 5 ? "text-xl" : center.length === 4 ? "text-2xl" : "text-3xl";
  return (
    // A figure wider than the badge still widens it rather than lose a digit:
    // Orbitron's four do (#1267). The name beside it gives way.
    <span className="type-hold flex h-16 min-w-16 shrink-0 flex-col items-center justify-center leading-none">
      <span
        className={`whitespace-nowrap ${size} font-bold ${alert ? "text-status-down" : "text-ink-90"}`}
      >
        {center}
      </span>
      {caption && <Caption>{caption}</Caption>}
    </span>
  );
}

function Visual({ visual }: { visual: GlanceVisual }) {
  // What the line is of (#1355): nothing said AdGuard's was its queries.
  if (visual.kind === "spark")
    return (
      <>
        <Sparkline data={visual.values} points={visual.values.length} className="mt-1.5 h-4 w-full" />
        <span className="text-[11px] leading-4 text-ink-45">{visual.said}</span>
      </>
    );
  if (visual.kind === "days") return <DayStrip values={visual.values} days={visual.days} className="mt-1.5 h-5 gap-1" />;
  // Its key under it, so its colours say what they are (#1173).
  return (
    <>
      <SegmentBar parts={visual.parts} className="mt-2 h-1.5" />
      <SegmentKey parts={visual.parts} said={visual.said} label="Requests" className="mt-1" />
    </>
  );
}
