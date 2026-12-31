import type { History } from "@/lib/monitor-history";
import type { ChartColor } from "../kit";
import type { HistoryChart } from "../kit/timeline";

// A NAS's disks on one chart (#1444), as its page lists them: `metric` is
// each one's line in what's recorded (lib/disk-metric.ts), and `temperature`
// what it is now.
type Warm = { metric: string; label: string; temperature: number | null };

// More lines than this can't be told apart, and the hot ones are those worth
// a look: the rest are a sentence under it.
const LINES = 5;
const degrees = (v: number) => `${Math.round(v)}°C`;

// Its disks' temperatures over the time shown: the five that ran hottest, in
// the order they're given, so a line keeps its colour as they change places,
// and what the others kept between. None where no disk gave one.
export function diskChart(disks: Warm[], history: History | null): HistoryChart[] {
  const read = disks.flatMap((d) => {
    const values = (history?.series[d.metric] ?? []).filter((v): v is number => v !== null);
    const peak = Math.max(...values, d.temperature ?? 0, history?.peaks?.[d.metric]?.value ?? 0);
    return values.length > 0 ? [{ ...d, low: Math.min(...values), peak }] : [];
  });
  if (read.length === 0) return [];
  const hottest = new Set([...read].sort((a, b) => b.peak - a.peak).slice(0, LINES));
  const others = read.filter((d) => !hottest.has(d));
  const [low, high] = [degrees(Math.min(...others.map((d) => d.low))), degrees(Math.max(...others.map((d) => d.peak)))];
  return [
    {
      title: "Disk temperatures",
      metrics: read.filter((d) => hottest.has(d)).map((d, i) => ({ key: d.metric, label: d.label, color: (i + 1) as ChartColor, now: d.temperature })),
      format: degrees,
      steps: "degrees",
      always: true,
      ...(others.length > 0
        ? { note: `The ${LINES} hottest of ${read.length} disks. ${others.length === 1 ? "The other" : `The other ${others.length}`} stayed ${low === high ? `at ${low}` : `between ${low.replace("°C", "")} and ${high}`}.` }
        : {}),
    },
  ];
}
