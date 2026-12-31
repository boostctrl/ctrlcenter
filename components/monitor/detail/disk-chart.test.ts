import { describe, expect, it } from "vitest";
import type { History } from "@/lib/monitor-history";
import { diskChart } from "./disk-chart";

// A NAS's disks on one chart (#1444).
const history = (series: Record<string, (number | null)[]>): History => ({ range: "day", at: [0, 1, 2], series });
const disk = (metric: string, temperature: number | null = null) => ({ metric, label: metric.toUpperCase(), temperature });

describe("diskChart", () => {
  it("draws each of a few disks, in the order they're listed", () => {
    const [chart, ...more] = diskChart([disk("a", 40), disk("b"), disk("c")], history({ a: [38, 39, 41], b: [44, null, null] }));
    expect(more).toEqual([]);
    // One that never gave a temperature isn't on it, and one that's asleep now has none now.
    expect(chart.metrics).toEqual([
      { key: "a", label: "A", color: 1, now: 40 },
      { key: "b", label: "B", color: 2, now: null },
    ]);
    expect(chart.note).toBeUndefined();
  });

  it("draws the five that ran hottest of many, and says what the others kept between", () => {
    const names = [..."abcdefgh"];
    const at = { a: 30, b: 51, c: 33, d: 45, e: 44, f: 36, g: 47, h: 43 };
    const [chart] = diskChart(names.map((n) => disk(n)), history(Object.fromEntries(Object.entries(at).map(([n, v]) => [n, [v - 2, v]]))));
    // By the list, not by heat, so a line keeps its colour as they change places.
    expect(chart.metrics.map((m) => m.label).join("")).toBe("BDEGH");
    expect(chart.note).toBe("The 5 hottest of 8 disks. The other 3 stayed between 28 and 36°C.");
    const same = diskChart(names.slice(0, 6).map((n) => disk(n)), history(Object.fromEntries([..."abcdef"].map((n) => [n, [35, 35]]))));
    expect(same[0].note).toBe("The 5 hottest of 6 disks. The other stayed at 35°C.");
  });

  it("knows the hottest by its readings, not by what they averaged", () => {
    const names = [..."abcdef"];
    const day = { ...history(Object.fromEntries(names.map((n) => [n, n === "f" ? [56, null, null] : [57, 57, 57]]))), peaks: { f: { at: 0, value: 68 } } };
    expect(diskChart(names.map((n) => disk(n)), day)[0].metrics.map((m) => m.label)).toContain("F");
    expect(diskChart(names.map((n) => disk(n)), { ...day, peaks: {} })[0].metrics.map((m) => m.label)).not.toContain("F");
  });

  it("isn't there for a NAS that gives no temperatures, nor before what's recorded is", () => {
    expect(diskChart([disk("a"), disk("b")], history({ cpu: [1, 2, 3] }))).toEqual([]);
    expect(diskChart([disk("a", 40)], null)).toEqual([]);
  });
});
