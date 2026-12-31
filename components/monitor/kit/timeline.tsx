"use client";

// Charts over time (#530): a line chart of the readings CtrlCenter recorded,
// and the panel that fetches them for an integration's page with a choice of
// the last hour or the last day. The chart answers a hover, a finger or the
// arrow keys with every series' value at that moment, and says what it shows
// to a screen reader.
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { History, HistoryRange, Peak } from "@/lib/monitor-history";
import { usePolling } from "@/components/usePolling";
import { useMonitorIntegration, useMonitorStale } from "../actions";
import { hasMoved } from "../glances";
import { chartColor, type ChartColor } from "./charts";
import { Pill, Section } from "./layout";
import { clock, daysFrom } from "./time";
import type { Tone } from "./tone";
import { useViewerZone } from "@/components/PrefsProvider";
import { useRovingFocus } from "@/components/useRovingFocus";

// `now`: the figure the page shows beside the chart, where it has one. The
// legend says it, and the line ends at it, rather than the last reading
// recorded, which is up to a minute or two old, and lagged the page's cards
// after an action ("Waiting 3" beside a card saying 2, #868). Null where it has
// none now, however lately it had, and `none` says why: "spun down". `peak`: its
// highest reading, where the values are averages of them. `mark`: what's to be
// said of a figure that's too high, as the page's own list has it.
export type TimeSeries = {
  label: string;
  color: ChartColor;
  values: (number | null)[];
  now?: number | null;
  none?: string;
  peak?: Peak;
  mark?: (v: number) => Mark | undefined;
};
export type Mark = { tone: Tone; says: string };

// A figure no longer recorded has none now (#1138): its last, however old,
// read as the current one. A reading or two missed is only that.
const RECENT = 3;
const endingNow = ({ values, now }: TimeSeries): (number | null)[] => {
  const last = values.findLastIndex((v) => v !== null);
  return now == null || last < values.length - RECENT ? values : values.map((v, i) => (i === last ? now : v));
};

const W = 600;
const H = 160;

// A round top for the scale: 1, 2 or 5 times a power of ten, in the units
// shown, so a byte rate's scale reads 10 MiB/s, not 9.5 (its units step by
// 1024), and one of seconds goes by minutes, hours and days: "1h 23m, 41m, 0"
// was a scale to 5,000. One of degrees starts above zero (degreesFrom).
type Steps = "binary" | "time" | "degrees";
const HOUR = 3_600;
const TIMES = [60, 120, 300, 600, 1_200, 1_800, HOUR, 2 * HOUR, 4 * HOUR, 6 * HOUR, 12 * HOUR, 24 * HOUR];
function niceMax(v: number, steps?: Steps): number {
  if (v <= 0) return steps === "time" ? TIMES[0] : 1;
  if (steps === "time") return TIMES.find((t) => t >= v) ?? niceMax(v / (24 * HOUR)) * 24 * HOUR;
  const binary = steps === "binary";
  const unit = binary ? 1024 ** Math.max(0, Math.floor(Math.log(v) / Math.log(1024))) : 1;
  const m = v / unit;
  // "1 TiB", not "1000 GiB", which took two lines beside the chart.
  if (binary && m > 500) return 1024 * unit;
  const p = 10 ** Math.floor(Math.log10(m));
  return ([1, 2, 5, 10].find((k) => k * p >= m) ?? 10) * p * unit;
}

// A scale of temperatures goes by tens around what it shows, at least twenty
// apart: from zero, disks between 33 and 47°C were one band across the middle.
function degreesFrom(values: number[]): [number, number] {
  const low = Math.max(0, Math.floor(Math.min(...values) / 10) * 10);
  return [low, Math.max(low + 20, Math.ceil(Math.max(...values) / 10) * 10)];
}

// Whether a scale's middle reads as half its top, both in one unit.
function saysHalf(middle: string, top: string): boolean {
  const [[m, unit], [t, of]] = [middle, top].map((s) => [Number.parseFloat(s.replace(/,/g, "")), s.replace(/^[\d.,]+/, "")] as const);
  return unit !== of || Math.abs(t - 2 * m) < 1e-6 * t;
}

// The line through a series, broken where nothing was recorded.
function linePath(values: (number | null)[], [low, max]: [number, number]): string {
  const step = values.length > 1 ? W / (values.length - 1) : W;
  let d = "";
  let pen = false;
  values.forEach((v, i) => {
    if (v === null) {
      pen = false;
      return;
    }
    const x = (i * step).toFixed(1);
    const y = (H - ((v - low) / (max - low)) * H).toFixed(1);
    d += `${pen ? "L" : "M"}${x},${y}`;
    pen = true;
  });
  return d;
}

// The readings with none on either side, each of them a dot, as a line needs
// two: a disk awake for a quarter of an hour of the day (#1444).
function lonePath(values: (number | null)[], scale: [number, number]): string {
  const none = (i: number) => (values[i] ?? null) === null;
  return linePath(
    values.map((v, i) => (none(i - 1) && none(i + 1) ? v : null)),
    scale
  ).replace(/(?<=\d)(?=M|$)/g, "h0");
}

// The area under the first series, a run at a time.
function areaPath(values: (number | null)[], max: number): string {
  const step = values.length > 1 ? W / (values.length - 1) : W;
  const runs: [number, number][] = [];
  let start = -1;
  values.forEach((v, i) => {
    if (v !== null && start < 0) start = i;
    if ((v === null || i === values.length - 1) && start >= 0) {
      runs.push([start, v === null ? i - 1 : i]);
      start = -1;
    }
  });
  return runs
    .map(([a, b]) => {
      const pts = values.slice(a, b + 1).map((v, k) => `${((a + k) * step).toFixed(1)},${(H - ((v ?? 0) / max) * H).toFixed(1)}`);
      return `M${(a * step).toFixed(1)},${H}L${pts.join("L")}L${(b * step).toFixed(1)},${H}Z`;
    })
    .join("");
}

// How far a finger goes sideways before it's reading the chart and not
// scrolling the page, and how long it rests on it to.
const DRAG_PX = 8;
const HOLD_MS = 150;

// Which reading is being pointed at, of `count`: by a mouse while it's over the
// chart, and by a finger that taps it, rests on it or goes along it (the tablet
// and the phone had no way to). A finger going up or down scrolls the page as
// anywhere else, which the browser takes over (`touch-action`), and what a
// finger found stays, for it to be out of the way, until it taps elsewhere.
function usePointed(count: number) {
  const [pointed, setPointed] = useState<{ i: number; touch: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const finger = useRef<{ x: number; y: number; reads: boolean; held?: ReturnType<typeof setTimeout> } | null>(null);
  const pick = (x: number, touch: boolean) => {
    const { left, width } = box.current!.getBoundingClientRect();
    setPointed({ i: Math.min(count - 1, Math.max(0, Math.round(((x - left) / width) * (count - 1)))), touch });
  };
  const lift = () => {
    clearTimeout(finger.current?.held);
    finger.current = null;
  };
  useEffect(() => lift, []);
  const touched = pointed?.touch === true;
  useEffect(() => {
    if (!touched) return;
    // Lifted, and not pressed: a scroll ends with neither.
    const elsewhere = (e: globalThis.PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setPointed(null);
    };
    document.addEventListener("pointerup", elsewhere);
    return () => document.removeEventListener("pointerup", elsewhere);
  }, [touched]);
  type E = PointerEvent<HTMLDivElement>;
  const props = {
    ref: box,
    onPointerDown: (e: E) => {
      if (e.pointerType !== "touch" || !e.isPrimary) return;
      const { clientX: x, clientY: y } = e;
      lift();
      const held = setTimeout(() => {
        if (finger.current) finger.current.reads = true;
        pick(x, true);
      }, HOLD_MS);
      finger.current = { x, y, reads: false, held };
    },
    onPointerMove: (e: E) => {
      if (e.pointerType !== "touch") return pick(e.clientX, false);
      const f = finger.current;
      if (!f || !e.isPrimary) return;
      const [across, along] = [Math.abs(e.clientX - f.x), Math.abs(e.clientY - f.y)];
      if (!f.reads && (across < DRAG_PX || across < along)) return;
      clearTimeout(f.held);
      f.reads = true;
      pick(e.clientX, true);
    },
    onPointerUp: (e: E) => {
      if (finger.current && e.isPrimary) pick(e.clientX, true);
      lift();
    },
    // The browser is scrolling the page with it.
    onPointerCancel: lift,
    onPointerLeave: (e: E) => {
      if (e.pointerType !== "touch") setPointed(null);
    },
    onBlur: () => setPointed(null),
  };
  return { pointed, setPointed, props };
}

export function LineChart({
  at,
  series: given,
  format,
  label,
  steps,
  averaged = false,
  begun = false,
  stale = false,
}: {
  at: number[];
  series: TimeSeries[];
  format: (v: number) => string;
  // Each value is the average of a step's readings, and says so.
  averaged?: boolean;
  // The rest of what's recorded is under way, so one reading here is all there
  // was, not the first.
  begun?: boolean;
  // The service isn't answering: the line stops where it did, and no figure is
  // how it is now.
  stale?: boolean;
  // The values are bytes, shown in 1024 steps, seconds, shown as time, or
  // degrees, whose scale starts where they do.
  steps?: Steps;
  // What the chart shows, for a screen reader.
  label: string;
}) {
  const { pointed, setPointed, props: pointing } = usePointed(at.length);
  const hover = pointed?.i ?? null;
  const id = useId();
  // The viewer's zone, named where it isn't the site's (#752): on the
  // readout, and once on the axis.
  const { timezone, zoneTag, timeFormat } = useViewerZone();
  const series = given.map((s) => (stale ? { ...s, now: null, none: undefined } : s)).map((s) => ({ ...s, values: endingNow(s) }));
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const [low, max] = steps === "degrees" && all.length > 0 ? degreesFrom(all) : [0, niceMax(Math.max(...all, 0), steps)];
  const points = Math.max(...series.map((s) => s.values.filter((v) => v !== null).length), 0);
  const latest = (s: TimeSeries) => (s.now === undefined ? (s.values.slice(-RECENT).findLast((v) => v !== null) ?? null) : s.now);
  const marked = (s: TimeSeries) => (latest(s) === null ? undefined : s.mark?.(latest(s)!));
  // The middle isn't said where the format would round it: a scale to 1 read
  // "1, 1, 0", and one to 0.5% "0.5%, 0.3%, 0".
  const middle = low > 0 || saysHalf(format(max / 2), format(max)) ? format((low + max) / 2) : "";
  const drawn = (s: TimeSeries) => Math.max(...s.values.filter((v): v is number => v !== null), 0);
  const peak = (s: TimeSeries) => Math.max(drawn(s), s.now ?? 0, s.peak?.value ?? 0);
  // One the line falls short of by more than the eye takes for its height is
  // said under it, with when it was.
  const above = (s: TimeSeries) => (s.peak && s.peak.value - drawn(s) > 0.1 * (max - low) ? s.peak : null);
  // "Yesterday 11:45 PM": just after midnight, a day's first half is
  // yesterday's (#1444).
  const yesterday = (t: number) => daysFrom(t, at[at.length - 1], timezone) < 0;
  const summary = series
    .map((s) => {
      if (latest(s) !== null) return `${s.label} now ${[format(latest(s)!), marked(s)?.says, `peak ${format(peak(s))}`].filter(Boolean).join(", ")}`;
      return `${s.label}: ${s.values.some((v) => v !== null) ? `${s.none ?? "none now"}, peak ${format(peak(s))}` : "no readings"}`;
    })
    .join("; ");

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const last = at.length - 1;
    const to = e.key === "Home" ? 0 : e.key === "End" ? last : (hover ?? last) + (e.key === "ArrowRight" ? 1 : -1);
    setPointed({ i: Math.min(last, Math.max(0, to)), touch: false });
  };

  if (points < (begun ? 1 : 2)) {
    return (
      <p className="flex h-40 items-center justify-center px-6 text-center text-sm text-ink-50">
        Collecting readings. The chart fills in as CtrlCenter records one a minute.
      </p>
    );
  }
  const left = hover === null ? 0 : (hover / Math.max(1, at.length - 1)) * 100;
  // Clear of the finger, and of the edge of a phone.
  const side = pointed?.touch ? (left > 45 ? "-translate-x-[calc(100%+26px)]" : "translate-x-[26px]") : left > 60 ? "-translate-x-[calc(100%+10px)]" : "translate-x-2.5";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-3">
        {/* The scale: the top and the middle, over where it starts, which is
            zero but for degrees. */}
        <div aria-hidden className="flex h-40 w-14 shrink-0 flex-col justify-between text-right text-[11px] tabular-nums text-ink-45">
          <span>{format(max)}</span>
          <span>{middle}</span>
          <span>{low > 0 ? format(low) : "0"}</span>
        </div>
        <div className="relative h-40 min-w-0 flex-1">
          <div
            role="img"
            aria-label={`${label}${averaged ? ", in 15-minute averages" : ""}: ${summary}`}
            aria-describedby={hover !== null ? `${id}-tip` : undefined}
            tabIndex={0}
            {...pointing}
            onKeyDown={onKey}
            className="absolute inset-0 cursor-crosshair touch-pan-y touch-pinch-zoom rounded-sm select-none"
          >
            <svg aria-hidden viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
              {[0, 0.5, 1].map((f) => (
                <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" className="text-fg/10" />
              ))}
              {/* An area is an amount, and says so only from zero. */}
              {low === 0 && <path d={areaPath(series[0].values, max)} fill={chartColor(series[0].color)} opacity="0.12" />}
              {series.map((s) => (
                <g key={s.label} fill="none" stroke={chartColor(s.color)} strokeLinejoin="round" strokeLinecap="round">
                  <path d={linePath(s.values, [low, max])} strokeWidth="2" vectorEffect="non-scaling-stroke" />
                  <path d={lonePath(s.values, [low, max])} strokeWidth="7" vectorEffect="non-scaling-stroke" />
                </g>
              ))}
            </svg>
          </div>
          {/* Beside the image, not in it, so the tooltip is read out as the
              arrow keys move it. */}
          {hover !== null && (
            <>
              <span aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-fg/30" style={{ left: `${left}%` }} />
              {series.map((s) => {
                const v = s.values[hover];
                return v === null ? null : (
                  <span
                    key={s.label}
                    aria-hidden
                    className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rounded-full ring-2 ring-[var(--background)] forced-color-adjust-none"
                    style={{ left: `${left}%`, bottom: `${((v - low) / (max - low)) * 100}%`, background: chartColor(s.color) }}
                  />
                );
              })}
              <div
                id={`${id}-tip`}
                role="status"
                className={`pointer-events-none absolute top-0 z-10 min-w-36 rounded-lg border border-fg/10 bg-[var(--background)] px-3 py-2 text-xs shadow-lg ${side}`}
                style={{ left: `${left}%` }}
              >
                <p className="mb-1 font-medium text-ink-70">
                  {yesterday(at[hover]) && "Yesterday "}
                  {clock(at[hover], timezone, zoneTag, timeFormat)}
                </p>
                {series.map((s) => (
                  <p key={s.label} className="flex items-center gap-2 text-ink-60">
                    <span aria-hidden className="h-2 w-2 rounded-full forced-color-adjust-none" style={{ background: chartColor(s.color) }} />
                    <span className="flex-1">{s.label}</span>
                    <span className="font-medium tabular-nums text-ink-90">{s.values[hover] === null ? "–" : format(s.values[hover]!)}</span>
                  </p>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] gap-3 pl-[4.25rem] text-[11px] text-ink-45">
        <span>
          {yesterday(at[0]) && "Yesterday "}
          <span className="whitespace-nowrap">{clock(at[0], timezone, zoneTag, timeFormat)}</span>
        </span>
        <span>{clock(at[Math.floor(at.length / 2)], timezone, "", timeFormat)}</span>
        <span className="text-right">Now</span>
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 pl-[4.25rem] text-xs text-ink-60">
        {series.map((s) => (
          <li key={s.label} className="inline-flex items-center gap-2">
            <span aria-hidden className="h-0.5 w-3 rounded-full forced-color-adjust-none" style={{ background: chartColor(s.color) }} />
            {s.label}
            {marked(s) ? (
              <Pill tone={marked(s)!.tone}>
                {format(latest(s)!)}, {marked(s)!.says}
              </Pill>
            ) : latest(s) !== null ? (
              <span className="font-medium tabular-nums text-ink-85">{format(latest(s)!)}</span>
            ) : (
              !stale && s.values.some((v) => v !== null) && <span className="text-ink-50">{s.none ?? "none now"}</span>
            )}
            {above(s) && (
              <span className="text-ink-50">
                peak {format(above(s)!.value)}
                {yesterday(above(s)!.at) ? " yesterday " : " at "}
                {clock(above(s)!.at, timezone, "", timeFormat)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export type HistoryChart = {
  title: string;
  // `now`: the page's own figure for it, for the legend (#868). `changed`: what
  // it did where it hardly moved, in words, or null for nothing
  // (MovingCharts): from what to what, left out.
  metrics: (Omit<TimeSeries, "values" | "peak"> & { key: string; changed?: (values: number[]) => string | null })[];
  format: (v: number) => string;
  steps?: Steps;
  // Drawn also when nothing on it moved, or it has one reading, as how its
  // lines stand to each other is what it's for.
  always?: boolean;
  // A line under it.
  note?: string;
  // Why it has no readings, in place of the chart (MovingCharts): it has no
  // metrics then.
  none?: string;
};

// The time a range is of, in a sentence.
export const OVER: Record<HistoryRange, string> = { hour: "the last hour", day: "the last 24 hours" };

// The panel an integration's recorded history is shown in, for the last hour
// or the last day, refreshed each minute while the page is open: `children`
// draws what came back, null until it has. `opens`: the range it starts on.
// The day of one added moments ago holds a reading or none, so until there are
// two the hour is shown, which fills first. `kept`: it's of one that isn't
// there now, so without readings to draw there's nothing to say.
export function HistoryPanel({
  title = "Over time",
  opens = "hour",
  kept = false,
  children,
}: {
  title?: string;
  opens?: HistoryRange;
  kept?: boolean;
  children: (history: History | null, range: HistoryRange) => ReactNode;
}) {
  const integration = useMonitorIntegration();
  const [picked, setPicked] = useState<HistoryRange | null>(null);
  const [early, setEarly] = useState(false);
  const range = picked ?? (early ? "hour" : opens);
  const [history, setHistory] = useState<History | null>(null);
  const [drawable, setDrawable] = useState(false);
  const load = useCallback(
    async (signal: AbortSignal) => {
      try {
        const res = await fetch(`/api/monitor/${encodeURIComponent(integration)}/history?range=${range}`, { signal });
        if (!res.ok) return;
        const next = (await res.json()) as History;
        if (signal.aborted) return;
        const some = Object.values(next.series).some((v) => v.filter((n) => n !== null).length > 1);
        if (some) setDrawable(true);
        if (range === "day" && picked === null && !some) setEarly(true);
        else setHistory(next);
      } catch {
        // The next poll tries again.
      }
    },
    [integration, range, picked]
  );
  usePolling(load, 60_000);
  // One Tab stop for Hour and 24 hours, on the one shown, and the arrows
  // between them (#1087), as ChipGroup's.
  const rangeRove = useRovingFocus();
  if (kept && !drawable) return null;

  return (
    <Section
      title={title}
      description={range === "hour" ? "The last hour, a reading a minute." : "The last 24 hours, each point the average of 15 minutes."}
      actions={
        <div role="group" aria-label="Time range" {...rangeRove.props} className="flex items-center gap-1 text-xs">
          {rangeRove.hint}
          {(["hour", "day"] as const).map((r) => (
            <button
              key={r}
              type="button"
              data-rove-item
              aria-pressed={range === r}
              onClick={() => setPicked(r)}
              className={`marks-chosen rounded-full px-2.5 py-1 transition-colors ${
                range === r ? "bg-fg/10 font-medium text-ink-90" : "text-ink-55 hover:text-ink-85"
              }`}
            >
              {r === "hour" ? "Hour" : "24 hours"}
            </button>
          ))}
        </div>
      }
    >
      {children(history && history.range === range ? history : null, range)}
    </Section>
  );
}

// Charts side by side where there's room for two, each under its title when
// there's more than one. `titled`: under it even when it's alone.
export function ChartGrid({ charts, history, titled = false }: { charts: HistoryChart[]; history: History | null; titled?: boolean }) {
  const stale = useMonitorStale();
  const begun = Object.values(history?.series ?? {}).some((values) => values.filter((v) => v !== null).length > 1);
  return (
    <div className={`grid gap-x-8 gap-y-6 ${charts.length > 1 ? "lg:grid-cols-2" : ""}`}>
      {charts.map((c) => (
        // An odd one out has the row: beside it was half a card of nothing.
        <div key={c.title} className={`flex min-w-0 flex-col gap-3 ${charts.length > 1 ? "lg:last:odd:col-span-2" : ""}`}>
          {(titled || charts.length > 1) && <h3 className="text-sm font-medium text-ink-70">{c.title}</h3>}
          {c.none ? (
            <p className="text-sm text-ink-60">{c.none}</p>
          ) : history ? (
            <LineChart
              label={c.title}
              at={history.at}
              format={c.format}
              steps={c.steps}
              averaged={history.range === "day"}
              begun={begun && c.always}
              stale={stale}
              series={c.metrics.map(({ key, label, color, now, none, mark }) => ({
                ...{ label, color, now, none, mark },
                values: history.series[key] ?? history.at.map(() => null),
                peak: history.peaks?.[key],
              }))}
            />
          ) : (
            <p className="flex h-40 items-center justify-center text-sm text-ink-50">Loading…</p>
          )}
          {history && c.note && <p className="pl-[4.25rem] text-xs text-ink-60">{c.note}</p>}
        </div>
      ))}
    </div>
  );
}

// An integration's recorded history as one or more charts.
export function HistoryCharts({ charts, title }: { charts: HistoryChart[]; title?: string }) {
  return <HistoryPanel title={title}>{(history) => <ChartGrid charts={charts} history={history} />}</HistoryPanel>;
}

// The day's charts (#844). A figure that hardly moved is a line of text and
// not a chart: most of what a service counts (films, folders, checks) stays
// put for days, and five flat lines said nothing five times. `charts`: those
// there could be, by what was recorded, which is null until it's here. `none`:
// what to say, to end in "in the last 24 hours", where it gave none of what
// they're for: that nothing moved is said of what was read.
export function MovingCharts({ charts, none, kept }: { charts: (history: History | null) => HistoryChart[]; none?: (history: History) => string | null; kept?: boolean }) {
  return (
    <HistoryPanel opens="day" kept={kept}>
      {(history, range) => {
        const all = charts(history);
        const values = ({ key }: Metric) => (history?.series[key] ?? []).filter((v): v is number => v !== null);
        const recorded = all.filter((c) => c.metrics.some((m) => values(m).length > (c.always ? 0 : 1)));
        const unsaid = history && none?.(history);
        // None yet: one chart says they're being collected.
        if (!history || (recorded.length === 0 && !unsaid)) return <ChartGrid charts={all.slice(0, 1)} history={history} />;
        const moving = all.filter((c) => (c.none ? !unsaid : recorded.includes(c) && (c.always || c.metrics.some((m) => hasMoved(values(m))))));
        const still = recorded.filter((c) => !moving.includes(c)).flatMap((c) => stillOf(c, values));
        const over = OVER[range];
        const first = all.some((c) => c.metrics.some((m) => values(m).length === 1));
        return (
          <div className="flex flex-col gap-6">
            {moving.length > 0 && <ChartGrid charts={moving} history={history} titled />}
            {unsaid && (
              <p className="text-sm text-ink-60">
                {unsaid} in {over}.
              </p>
            )}
            <Still figures={still} over={over} alone={moving.length === 0 && !unsaid} first={first} />
          </div>
        );
      }}
    </HistoryPanel>
  );
}
type Metric = HistoryChart["metrics"][number];

// "between 87% and 88%", or null for one that says the same all along. Which
// came first isn't said: "91% to 92%" read as filling up.
export const fromTo =
  (format: (v: number) => string) =>
  (values: number[]): string | null => {
    const [low, high] = [format(Math.min(...values)), format(Math.max(...values))];
    return low === high ? null : `between ${low} and ${high}`;
  };

// What the figures of a chart that isn't drawn did. One that held all along is
// said beside one that didn't, as they'd be on the chart: with its CPU named, a
// quiet Unraid's memory seemed to be missing (#1530).
function stillOf(c: HistoryChart, values: (m: Metric) => number[]): { label: string; by: string | null }[] {
  const figures = c.metrics.filter((m) => values(m).length > 1).map((m) => ({ m, label: m.label, by: (m.changed ?? fromTo(c.format))(values(m)) }));
  const changed = figures.some((f) => f.by !== null);
  return figures.map(({ m, label, by }) => ({ label, by: by ?? (changed && !m.changed ? `at ${c.format(values(m)[0])}` : null) }));
}

// The figures that hardly moved, each with what little it changed by: those
// that didn't at all are on the page above, as they are. `first`: there's one
// with a single reading so far.
function Still({ figures, over, alone, first }: { figures: { label: string; by: string | null }[]; over: string; alone: boolean; first: boolean }) {
  const changed = figures.filter((f) => f.by !== null);
  if (changed.length === 0) return alone ? <p className="text-sm text-ink-60">{first ? "Collecting readings. The charts fill in as CtrlCenter records one a minute." : `Nothing moved in ${over}.`}</p> : null;
  return (
    <div className={alone ? "" : "border-t border-fg/[0.07] pt-4"}>
      <h3 className="text-sm font-medium text-ink-70">{alone ? `Nothing moved much in ${over}` : `Hardly moved in ${over}`}</h3>
      <dl className="mt-2 flex flex-col gap-x-8 gap-y-1.5 text-sm sm:flex-row sm:flex-wrap">
        {changed.map(({ label, by }) => (
          <div key={label} className="flex min-w-0 items-baseline justify-between gap-3">
            <dt className="min-w-0 text-ink-60 [overflow-wrap:anywhere]">{label}</dt>
            <dd className="shrink-0 tabular-nums text-ink-85">{by}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
