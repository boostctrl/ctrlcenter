import { describe, expect, it } from "vitest";
import type { History } from "@/lib/monitor-history";
import { diskChart, gaveNone, unnamedDisks } from "./disk-chart";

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

  // #1530: all asleep, the chart just wasn't there.
  it("says why no disk is on it, as far as the NAS says", () => {
    const said = (disks: Parameters<typeof diskChart>[0], range: "hour" | "day" = "day") => diskChart(disks, { ...history({ cpu: [1, 2, 3] }), range }).map((c) => [c.title, c.none, c.metrics.length]);
    const asleep = (name: string, is = true) => ({ ...disk(name), asleep: is });
    expect(said([asleep("a"), asleep("b")], "hour")).toEqual([["Disk temperatures", "All the disks are spun down, and gave no temperature in the last hour.", 0]]);
    // One that isn't there is neither asleep nor awake.
    expect(said([asleep("a"), disk("b")])[0][1]).toBe("The disk is spun down, and gave no temperature in the last 24 hours.");
    expect(said([asleep("a"), asleep("b", false)])[0][1]).toBe("No disk gave a temperature in the last 24 hours.");
    // TrueNAS doesn't say which are asleep.
    expect(said([disk("a"), disk("b")])[0][1]).toBe("No disk gave a temperature in the last 24 hours.");
  });

  it("isn't there without disks, nor before what's recorded of them is", () => {
    expect(diskChart([], history({ cpu: [1, 2, 3] }))).toEqual([]);
    expect(diskChart([disk("a", 40)], null)).toEqual([]);
    expect(diskChart([disk("a", 40)], history({ cpu: [1, 2, 3] }))).toEqual([]);
  });

  it("says the disks' names are to come, for a NAS that isn't there to give them", () => {
    expect(unnamedDisks("TrueNAS", history({ "disk-1a": [40, 41, 42] })).map((c) => c.none)).toEqual(["They’re back once TrueNAS answers and says which disk is which."]);
    expect(unnamedDisks("TrueNAS", history({ load: [1, 2, 3] }))).toEqual([]);
    expect(unnamedDisks("TrueNAS", null)).toEqual([]);
  });
});
