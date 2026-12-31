import type { History } from "@/lib/monitor-history";
import type { ChartColor } from "../kit";
import type { HistoryChart, Mark } from "../kit/timeline";
import { diskHeat } from "../unraid-words";

// A NAS's disks on one chart (#1444), as its page lists them: `metric` is
// each one's line in what's recorded (lib/disk-metric.ts), and `temperature`
// what it is now. `asleep`: why it has none, where the NAS says so. `color`:
// the one it has elsewhere on the page.
type Warm = { metric: string; label: string; temperature: number | null; ssd: boolean; asleep?: boolean; color?: ChartColor };

// More lines than this can't be told apart, and the hot ones are those worth
// a look: the rest are a sentence under it.
const LINES = 5;
const COLORS = [1, 2, 3, 4, 5] as const satisfies ChartColor[];
const degrees = (v: number) => `${Math.round(v)}°C`;

// Too warm by the rule its list goes by, in a word as well as its colour.
const markOf =
  (ssd: boolean) =>
  (temperature: number): Mark | undefined => {
    const { tone } = diskHeat({ temperature, ssd });
    return tone && { tone, says: tone === "down" ? "hot" : "warm" };
  };

// Whether a NAS gave neither how busy it is, recorded by `keys`, nor any disk's
// temperature, in the time shown or `now`.
export const gaveNone = (history: History, keys: string[], now: (number | null | undefined)[]): boolean =>
  now.every((v) => v == null) && !Object.keys(history.series).some((k) => keys.includes(k) || k.startsWith("disk-"));

// Its disks' temperatures over the time shown: the five that ran hottest, by
// how warm they are now, and what the others kept between. A colour goes by the
// order they're given in, so a line keeps its own as they change places. None
// where no disk gave one.
export function diskChart(disks: Warm[], history: History | null): HistoryChart[] {
  const read = disks.flatMap((d) => {
    const values = (history?.series[d.metric] ?? []).filter((v): v is number => v !== null);
    const peak = Math.max(...values, d.temperature ?? 0, history?.peaks?.[d.metric]?.value ?? 0);
    return values.length > 0 ? [{ ...d, low: Math.min(...values), peak }] : [];
  });
  if (read.length === 0) return [];
  const hottest = new Set([...read].sort((a, b) => b.peak - a.peak).slice(0, LINES));
  const others = read.filter((d) => !hottest.has(d));
  const drawn = read.filter((d) => hottest.has(d));
  const free = COLORS.filter((c) => !drawn.some((d) => d.color === c));
  const lines = drawn.map((d) => ({ ...d, color: d.color ?? free.shift()! })).sort((a, b) => (b.temperature ?? 0) - (a.temperature ?? 0) || b.peak - a.peak);
  const [low, high] = [degrees(Math.min(...others.map((d) => d.low))), degrees(Math.max(...others.map((d) => d.peak)))];
  return [
    {
      title: "Disk temperatures",
      metrics: lines.map((d) => ({ key: d.metric, label: d.label, color: d.color, now: d.temperature, none: d.asleep ? "spun down" : "none now", mark: markOf(d.ssd) })),
      format: degrees,
      steps: "degrees",
      always: true,
      ...(others.length > 0
        ? { note: `The ${LINES} hottest of the ${read.length} disks that gave a temperature. ${others.length === 1 ? "The other" : `The other ${others.length}`} stayed ${low === high ? `at ${low}` : `between ${low.replace("°C", "")} and ${high}`}.` }
        : {}),
    },
  ];
}
