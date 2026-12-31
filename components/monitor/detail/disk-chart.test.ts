import { describe, expect, it } from "vitest";
import type { History } from "@/lib/monitor-history";
import { diskChart, gaveNone } from "./disk-chart";

// A NAS's disks on one chart (#1444).
const history = (series: Record<string, (number | null)[]>): History => ({ range: "day", at: [0, 1, 2], series });
const disk = (metric: string, temperature: number | null = null) => ({ metric, label: metric.toUpperCase(), temperature, ssd: false });

describe("diskChart", () => {
  it("draws each of a few disks, the hottest now first", () => {
    const [chart, ...more] = diskChart([disk("a", 40), { ...disk("b"), asleep: true }, disk("c"), disk("d"), disk("e", 42)], history({ a: [38, 39, 41], b: [44, null, null], d: [46, null, null], e: [40, 41, 42] }));
    expect(more).toEqual([]);
    // One that never gave a temperature isn't on it, and one that's asleep now has none now.
    expect(chart.metrics.map(({ label, color, now, none }) => [label, color, now, none])).toEqual([
      // Its colour goes by the list, for a line to keep it as they change places.
      ["E", 4, 42, "none now"],
      ["A", 1, 40, "none now"],
      ["D", 3, null, "none now"],
      ["B", 2, null, "spun down"],
    ]);
    expect(chart.note).toBeUndefined();
  });

  // #1444: the amber was in the list alone, a screen further down.
  it("marks one that's too warm for its kind, as the list does, in a word too", () => {
    const [chart] = diskChart([disk("a", 47), { ...disk("b", 49), ssd: true }, disk("c", 55)], history({ a: [47, 47, 47], b: [49, 49, 49], c: [55, 55, 55] }));
    expect(Object.fromEntries(chart.metrics.map((m) => [m.label, m.mark!(m.now!)]))).toEqual({ A: { tone: "warn", says: "warm" }, B: undefined, C: { tone: "down", says: "hot" } });
  });

  it("gives a disk the colour it has elsewhere on the page, and no other that one", () => {
    const three = { a: [40, 40, 40], b: [41, 41, 41], c: [42, 42, 42] };
    const [chart] = diskChart([disk("a", 40), { ...disk("b", 41), color: 1 }, disk("c", 42)], history(three));
    expect(chart.metrics.map((m) => [m.label, m.color])).toEqual([["C", 3], ["B", 1], ["A", 2]]);
  });

  it("knows a NAS that gave nothing of itself from one that gave it before, or does now", () => {
    expect(gaveNone(history({ used: [0.7, 0.7, 0.7] }), ["cpu", "mem"], [null, undefined])).toBe(true);
    expect(gaveNone(history({ used: [0.7, 0.7, 0.7] }), ["cpu", "mem"], [0, null])).toBe(false);
    expect(gaveNone(history({ cpu: [0.1, null, null] }), ["cpu", "mem"], [null])).toBe(false);
    expect(gaveNone(history({ "disk-1a": [40, null, null] }), ["cpu", "mem"], [null])).toBe(false);
  });

  it("draws the five that ran hottest of many, and says what the others kept between", () => {
    const names = [..."abcdefgh"];
    const at = { a: 30, b: 51, c: 33, d: 45, e: 44, f: 36, g: 47, h: 43 };
    const [chart] = diskChart(names.map((n) => disk(n)), history(Object.fromEntries(Object.entries(at).map(([n, v]) => [n, [v - 2, v]]))));
    expect(chart.metrics.map((m) => m.label).join("")).toBe("BGDEH");
    expect(chart.note).toBe("The 5 hottest of the 8 disks that gave a temperature. The other 3 stayed between 28 and 36°C.");
    const same = diskChart(names.slice(0, 6).map((n) => disk(n)), history(Object.fromEntries([..."abcdef"].map((n) => [n, [35, 35]]))));
    expect(same[0].note).toBe("The 5 hottest of the 6 disks that gave a temperature. The other stayed at 35°C.");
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
