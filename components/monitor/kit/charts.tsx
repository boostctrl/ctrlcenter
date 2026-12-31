// The small charts the Monitor draws (#508): a line over time, a strip of
// day bars, a bar split into parts, and a usage meter. The dashboard tiles
// and the integration pages share them; each takes its size and spacing
// from the caller. All decorative: the numbers beside them are the content.
import type { SegmentTone } from "../glances";
import { TONE_FILL, type Tone } from "./tone";

// A line through the last `points` values, scaled to the largest, with an
// optional soft fill under it. `whole`: drawn as part of all `points`, so a few
// minutes of an hour end at its right edge rather than fill it (#1482).
export function Sparkline({
  data,
  className = "h-4 w-full",
  points = 32,
  area = false,
  whole = false,
}: {
  data: number[];
  className?: string;
  points?: number;
  area?: boolean;
  whole?: boolean;
}) {
  const pts = data.slice(-points);
  const max = Math.max(...pts, 1);
  const w = 100;
  const h = 18;
  const across = whole ? Math.max(points, pts.length) : pts.length;
  const step = across > 1 ? w / (across - 1) : w;
  const from = (across - pts.length) * step;
  // A unit in from the top and the foot: at its highest and at zero, half the
  // line's width was cut off at the picture's edge.
  const coords = pts.map((v, i) => `${(from + i * step).toFixed(1)},${(h - 1 - (v / max) * (h - 2)).toFixed(1)}`);
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      aria-hidden
      className={`text-[var(--accent-from)] ${className}`}
    >
      {area && pts.length > 1 && (
        <polygon points={`${from.toFixed(1)},${h} ${coords.join(" ")} ${w},${h}`} fill="currentColor" opacity="0.12" />
      )}
      <polyline
        points={coords.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

// One bar per day, oldest first; an empty day is a short stub. `days`: each
// one's weekday ("Mon"), its initial under its bar, where nothing else says
// they're days (#1187), and in words for a screen reader, which had the
// week's total alone (#1355). The last is today, in stronger ink.
export function DayStrip({ values, days, className = "h-5 gap-1" }: { values: number[]; days?: string[]; className?: string }) {
  const max = Math.max(...values, 1);
  const bars = (
    <div aria-hidden className={`flex items-end ${className}`}>
      {values.map((v, i) => (
        <span
          key={i}
          className={`chart-motion flex-1 rounded-sm ${v > 0 ? "bg-[var(--accent-from)]" : "bg-fg/15"}`}
          style={{ height: `${v > 0 ? Math.max(20, (v / max) * 100) : 12}%` }}
        />
      ))}
    </div>
  );
  if (!days) return bars;
  const busy = values.flatMap((v, i) => (v > 0 && days[i] ? [`${v} ${i === days.length - 1 ? "today" : days[i]}`] : []));
  return (
    <>
      {bars}
      {busy.length > 0 && <span className="sr-only"> By day: {busy.join(", ")}. </span>}
      {/* As tall before the days are known, which is once the page has
          loaded on the Monitor. */}
      <div aria-hidden className="type-hold mt-1 flex h-3 gap-1 text-[10px] leading-3">
        {days.map((day, i) => (
          <span key={i} className={`flex-1 text-center ${i === days.length - 1 ? "font-semibold text-ink-70" : "text-ink-45"}`}>
            {day.charAt(0)}
          </span>
        ))}
      </div>
    </>
  );
}

const SEGMENT_BG: Record<SegmentTone, string> = {
  pending: "bg-status-warning-mark/80",
  processing: "bg-status-info/70",
  available: "bg-status-up/70",
  declined: "bg-fg/30 forced-color-adjust-none",
  failed: "bg-status-down/70",
  closed: "bg-fg/30 forced-color-adjust-none",
};

// What each of a split bar's colours is (#1173: nothing said which was
// waiting, processing or available), with its count: drawn parts only, in
// the bar's order. Words, so a screen reader has the bar's figures too.
// `said`: the part whose count is in large beside it, which only a screen
// reader, coming to it after the key, is told here (#1355).
const SEGMENT_WORD: Record<SegmentTone, string> = {
  pending: "waiting",
  processing: "processing",
  available: "available",
  declined: "declined",
  failed: "failed",
  closed: "closed",
};

export function SegmentKey({
  parts,
  said,
  label,
  className = "",
}: {
  parts: { value: number; tone: SegmentTone }[];
  said?: SegmentTone;
  // What the parts are of, for a screen reader: "Requests".
  label: string;
  className?: string;
}) {
  const shown = parts.filter((p) => p.value > 0);
  if (shown.length === 0) return null;
  return (
    // No aria-label: on an admin's tile, a link, it would stand in for the
    // counts in the link's name. The list's own text says what it is.
    <ul data-key={label} className={`flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] leading-4 text-ink-45 ${className}`}>
      {shown.map((p) => (
        <li key={p.tone} className="flex items-center gap-1 whitespace-nowrap">
          <span aria-hidden className={`h-2 w-2 shrink-0 rounded-[2px] ${SEGMENT_BG[p.tone]}`} />
          {/* One locale, the server's and the browser's alike (a hydration
              mismatch otherwise). */}
          <span>
            <span className={p.tone === said ? "sr-only" : undefined}>{p.value.toLocaleString("en-US")} </span>
            {SEGMENT_WORD[p.tone]}
          </span>
        </li>
      ))}
    </ul>
  );
}

// A bar split by share: requests pending, processing and available.
export function SegmentBar({
  parts,
  className = "h-1.5",
}: {
  parts: { value: number; tone: SegmentTone }[];
  className?: string;
}) {
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  return (
    <div aria-hidden className={`flex w-full overflow-hidden rounded-full bg-fg/10 ${className}`}>
      {total > 0 &&
        parts.map(
          (p, i) =>
            p.value > 0 && (
              <span key={i} className={`chart-motion ${SEGMENT_BG[p.tone]}`} style={{ width: `${(p.value / total) * 100}%` }} />
            )
        )}
    </div>
  );
}

// How full something is, 0–1, in a tone (the accent when none is given).
export function UsageBar({ ratio, tone, className = "h-1.5" }: { ratio: number; tone?: Tone; className?: string }) {
  const pct = Math.min(100, Math.max(0, ratio * 100));
  return (
    <div aria-hidden className={`w-full overflow-hidden rounded-full bg-fg/10 ${className}`}>
      <div
        className={`chart-motion h-full rounded-full forced-color-adjust-none ${tone ? TONE_FILL[tone] : ""}`}
        style={{
          width: `${pct}%`,
          ...(tone ? {} : { backgroundImage: "linear-gradient(to right, var(--accent-from), var(--accent-to))" }),
        }}
      />
    </div>
  );
}

// --- The larger charts (stage E): parts of a whole and counts over time.
// Each part is named in a legend with its figure, so color is never the
// only cue, and its mark carries a tooltip. ---

// A series' color: one of the five chart hues, in the order given (the
// color follows the entry, never its rank), or a status tone for a state.
export type ChartColor = 1 | 2 | 3 | 4 | 5 | Tone;
const TONE_VAR: Record<Tone, string> = {
  up: "var(--status-up)",
  warn: "var(--status-warning-mark)",
  down: "var(--status-down)",
  info: "var(--status-info)",
  muted: "color-mix(in srgb, var(--fg) 28%, transparent)",
};
export const chartColor = (c: ChartColor): string => (typeof c === "number" ? `var(--chart-${c})` : TONE_VAR[c]);

export type ChartPart = { label: string; value: number; color: ChartColor; display?: string };

// The legend: a swatch, the name, the figure and its share. A name too long
// for the room beside a donut wraps, rather than losing the words that say
// which part it is ("Unaired …", #877); the swatch and the figures stay on
// its first line.
export function Legend({ parts, share = true }: { parts: ChartPart[]; share?: boolean }) {
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  return (
    <ul className="flex min-w-0 flex-col gap-2 text-sm leading-5">
      {parts.map((p) => (
        <li key={p.label} className="flex min-w-0 items-start gap-2.5">
          <span aria-hidden className="flex h-5 shrink-0 items-center">
            <span className="h-2.5 w-2.5 rounded-[3px] forced-color-adjust-none" style={{ background: chartColor(p.color) }} />
          </span>
          <span className="min-w-0 flex-1 text-ink-70 [overflow-wrap:anywhere]">{p.label}</span>
          <span className="shrink-0 font-medium tabular-nums text-ink-90">{p.display ?? p.value.toLocaleString("en-US")}</span>
          {share && (
            <span className="w-10 shrink-0 text-right text-xs leading-5 tabular-nums text-ink-50">
              {total > 0 ? `${Math.round((p.value / total) * 100)}%` : "–"}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

// A donut: the parts of one whole around its total, beside their legend.
// Parts of nothing draw an empty ring.
export function Donut({
  parts,
  center,
  caption,
  label,
}: {
  parts: ChartPart[];
  // The figure in the middle and the word under it.
  center: string;
  caption: string;
  // What the chart shows, for a screen reader.
  label: string;
}) {
  const R = 42;
  const C = 2 * Math.PI * R;
  const shown = parts.filter((p) => p.value > 0);
  const total = shown.reduce((sum, p) => sum + p.value, 0);
  const gap = shown.length > 1 ? 2.5 : 0;
  // Each arc starts where the ones before it end.
  const starts = shown.map((_, i) => shown.slice(0, i).reduce((sum, p) => sum + (p.value / total) * C, 0));
  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-5">
      <div
        role="img"
        aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.display ?? p.value}`).join(", ")}`}
        className="relative mx-auto h-40 w-40 shrink-0"
      >
        <svg aria-hidden viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle cx="50" cy="50" r={R} fill="none" stroke="currentColor" strokeWidth="11" className="text-fg/[0.08]" />
          {shown.map((p, i) => {
            const len = (p.value / total) * C;
            return (
              <circle
                key={p.label}
                cx="50"
                cy="50"
                r={R}
                fill="none"
                stroke={chartColor(p.color)}
                strokeWidth="11"
                strokeDasharray={`${Math.max(0.5, len - gap).toFixed(2)} ${(C - Math.max(0.5, len - gap)).toFixed(2)}`}
                strokeDashoffset={(-starts[i] - gap / 2).toFixed(2)}
                className="chart-motion"
              >
                <title>{`${p.label}: ${p.display ?? p.value.toLocaleString("en-US")}`}</title>
              </circle>
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="text-2xl font-bold tracking-tight tabular-nums text-ink-90">{center}</span>
          <span className="mt-1.5 text-[10px] font-semibold tracking-[0.14em] text-ink-50 section-label">{caption}</span>
        </div>
      </div>
      <div className="min-w-[11rem] flex-1">
        <Legend parts={parts} />
      </div>
    </div>
  );
}

// Bars over time: one column per slot (a day, an hour), each stacked from
// its series, over quiet slot labels. The tallest column sets the scale.
export function BarChart({
  slots,
  series,
  label,
  className = "h-44",
}: {
  slots: { label: string; values: number[] }[];
  series: { label: string; color: ChartColor }[];
  label: string;
  className?: string;
}) {
  const totals = slots.map((s) => s.values.reduce((a, b) => a + b, 0));
  const max = Math.max(...totals, 1);
  const sums = series.map((_, i) => slots.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
  return (
    <div className="flex flex-col gap-4">
      <div
        role="img"
        aria-label={`${label}: ${series.map((s, i) => `${sums[i]} ${s.label}`).join(", ")}`}
        className={`flex items-stretch gap-2 ${className}`}
      >
        {slots.map((slot, i) => (
          <div key={i} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
            <span className="text-[11px] tabular-nums text-ink-50">{totals[i] > 0 ? totals[i] : ""}</span>
            <div
              className="flex w-full max-w-14 flex-1 flex-col-reverse gap-0.5 border-b border-fg/15"
              title={`${slot.label}: ${series.map((s, k) => `${slot.values[k] ?? 0} ${s.label}`).join(", ")}`}
            >
              {series.map(
                (s, k) =>
                  (slot.values[k] ?? 0) > 0 && (
                    <span
                      key={s.label}
                      className={`chart-motion forced-color-adjust-none ${k === series.length - 1 || !slot.values.slice(k + 1).some((v) => v > 0) ? "rounded-t-[4px]" : ""}`}
                      style={{ height: `${((slot.values[k] ?? 0) / max) * 100}%`, background: chartColor(s.color) }}
                    />
                  )
              )}
            </div>
            {/* A line of its height with none in it too, or its bars stand lower
                than the others, over their dates. */}
            <span className="truncate text-[11px] text-ink-50">{slot.label || "\u00a0"}</span>
          </div>
        ))}
      </div>
      {series.length > 1 && (
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-60">
          {series.map((s, i) => (
            <li key={s.label} className="inline-flex items-center gap-2">
              <span aria-hidden className="h-2.5 w-2.5 rounded-[3px] forced-color-adjust-none" style={{ background: chartColor(s.color) }} />
              {s.label}
              <span className="font-medium tabular-nums text-ink-85">{sums[i]}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
