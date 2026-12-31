import type { History } from "@/lib/monitor-history";
import type { ChartColor } from "../kit";
import { OVER, type HistoryChart, type Mark } from "../kit/timeline";
import { diskHeat } from "../unraid-words";

// A NAS's disks on one chart (#1444), as its page lists them: `metric` is
// each one's line in what's recorded (lib/disk-metric.ts), and `temperature`
// what it is now. `asleep`: why it has none, where the NAS says so, and left
// out where it doesn't, or the disk isn't there. `color`: the one it has
// elsewhere on the page.
type Warm = { metric: string; label: string; temperature: number | null; ssd: boolean; asleep?: boolean; color?: ChartColor };

// More lines than this can't be told apart, and the hot ones are those worth
// a look: the rest are a sentence under it.
const LINES = 5;
const COLORS = [1, 2, 3, 4, 5] as const satisfies ChartColor[];
const TITLE = "Disk temperatures";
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
// order they're given in, so a line keeps its own as they change places. Where
// no disk gave one, that's said in the chart's place (#1530): it just wasn't
// there while they were all asleep.
export function diskChart(disks: Warm[], history: History | null): HistoryChart[] {
  const read = disks.flatMap((d) => {
    const values = (history?.series[d.metric] ?? []).filter((v): v is number => v !== null);
    const peak = Math.max(...values, d.temperature ?? 0, history?.peaks?.[d.metric]?.value ?? 0);
    return values.length > 0 ? [{ ...d, low: Math.min(...values), peak }] : [];
  });
  if (read.length === 0) {
    // Before what's recorded has come, or the first reading of them has.
    if (!history || disks.length === 0 || disks.some((d) => d.temperature !== null)) return [];
    const known = disks.filter((d) => d.asleep !== undefined);
    const asleep = known.length > 0 && known.every((d) => d.asleep) ? (known.length === 1 ? "The disk is spun down, and gave no temperature" : "All the disks are spun down, and gave no temperature") : "No disk gave a temperature";
    return [{ title: TITLE, metrics: [], format: degrees, none: `${asleep} in ${OVER[history.range]}.` }];
  }
  const hottest = new Set([...read].sort((a, b) => b.peak - a.peak).slice(0, LINES));
  const others = read.filter((d) => !hottest.has(d));
  const drawn = read.filter((d) => hottest.has(d));
  const free = COLORS.filter((c) => !drawn.some((d) => d.color === c));
  const lines = drawn.map((d) => ({ ...d, color: d.color ?? free.shift()! })).sort((a, b) => (b.temperature ?? 0) - (a.temperature ?? 0) || b.peak - a.peak);
  const [low, high] = [degrees(Math.min(...others.map((d) => d.low))), degrees(Math.max(...others.map((d) => d.peak)))];
  return [
    {
      title: TITLE,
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

// The same for a NAS that hasn't answered since its address was changed, so
// what disks it has isn't known. What's recorded names none (lib/disk-metric.ts).
export function unnamedDisks(nas: string, history: History | null): HistoryChart[] {
  if (!Object.keys(history?.series ?? {}).some((k) => k.startsWith("disk-"))) return [];
  return [{ title: TITLE, metrics: [], format: degrees, none: `They’re back once ${nas} answers and says which disk is which.` }];
}
