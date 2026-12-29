import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import {
  hourOf,
  uptimePct,
  recentPct,
  latencyOverBuckets,
  recentLatency,
  oldestSampleMs,
  fixedBarsFromReadings,
  fixedBarsFromBuckets,
  dayAlignedEdges,
  localDayStr,
  extractOutages,
  loadHistory,
  flush,
  recordResults,
  noteChecks,
  hasHistory,
  openOutageStarts,
  priorDownStreaks,
  pruneHistory,
  PRUNE_GRACE_MS,
  setOutageNote,
  getHistory,
  getAppDetail,
  getUptime,
  type Bucket,
  type Reading,
} from "./status-history";
import { log } from "./log";

// The SQLite layer, with a switch to make the database unopenable or
// unwritable (#401) — a full disk, a lock held at boot, a volume not mounted
// yet. `open` fails the read-only open too (#428): a file that can be read
// but not written is a real one on an unwritable directory, in its own tests.
// Off, every call passes straight through.
const dbFault = vi.hoisted(() => ({ open: null as Error | null, write: null as Error | null }));
vi.mock("./status-history/db", async (importOriginal) => {
  const mod = await importOriginal<typeof import("./status-history/db")>();
  return {
    ...mod,
    openHistoryDb: (file: string) => {
      if (dbFault.open) throw dbFault.open;
      return mod.openHistoryDb(file);
    },
    openHistoryDbReadOnly: (file: string) => {
      if (dbFault.open) throw dbFault.open;
      return mod.openHistoryDbReadOnly(file);
    },
    writeHistoryChanges: (...args: Parameters<typeof mod.writeHistoryChanges>) => {
      if (dbFault.write) throw dbFault.write;
      return mod.writeHistoryChanges(...args);
    },
  };
});

const HOUR = 3_600_000;
const MIN = 60_000;
const hr = (y: number, mo: number, d: number, h: number) =>
  Math.floor(Date.UTC(y, mo, d, h) / HOUR);

// Bucket factory. The latency accumulators (msCount/msSum/msMax) were added
// after the up/down tally, so a test that only cares about uptime can leave them
// at zero; the latency tests pass the third arg.
const bkt = (
  hour: number,
  up: number,
  down: number,
  ms: { count?: number; sum?: number; max?: number } = {}
): Bucket => ({
  hour,
  up,
  down,
  msCount: ms.count ?? 0,
  msSum: ms.sum ?? 0,
  msMax: ms.max ?? 0,
});

// The store lives on globalThis (so the poller and the reader share one
// instance). The persistence tests below reach in to force a fresh load — the
// module's `state` object IS this object, so mutating its fields resets the
// module's view. The pure-helper tests above never touch it.
const g = globalThis as unknown as {
  __ctrlcenterStatusHistory?: {
    loaded: boolean;
    loading?: Promise<void>;
    store: Map<string, unknown>;
    recent: Map<string, unknown>;
    downSince: Map<string, unknown>;
    downReason?: Map<string, string>;
    outages: Map<string, unknown>;
    missingSince: Map<string, number>;
    checkedAs: Map<string, string>;
    changes: Map<string, unknown>;
    dirty: {
      buckets: Set<string>;
      readings: { t: number }[];
      downSince: Set<string>;
      outages: Set<string>;
      checks: Set<string>;
      pushes: Set<string>;
      dropped: Set<string>;
    };
    warnedAt: Map<string, number>;
    db?: { handle: { close(): void } };
  };
};
// Back to a just-started process: nothing in memory, no load, and no open
// database handle — a restart has none, and one left open would let a load
// that should fail (see dbFault) succeed on it.
function resetHistoryState() {
  const s = g.__ctrlcenterStatusHistory;
  if (s) {
    s.loaded = false;
    s.loading = undefined;
    s.db?.handle.close();
    s.db = undefined;
    s.store = new Map();
    s.recent = new Map();
    s.downSince = new Map();
    s.downReason = new Map();
    s.outages = new Map();
    s.missingSince = new Map();
    s.checkedAs = new Map();
    s.changes = new Map();
    s.dirty = {
      buckets: new Set(),
      readings: [],
      downSince: new Set(),
      outages: new Set(),
      checks: new Set(),
      pushes: new Set(),
      dropped: new Set(),
    };
    s.warnedAt = new Map();
  }
}

// CONFIG_PATH is a shared, mutable env var: once a persistence test points it at
// a throwaway dir it stays pointed there, so any later loadHistory() silently
// reads whatever file the previous test wrote. Capture the original and restore
// it after every test so that cross-describe leak can't happen (#182).
const ORIGINAL_CONFIG_PATH = process.env.CONFIG_PATH;
afterEach(() => {
  if (ORIGINAL_CONFIG_PATH === undefined) delete process.env.CONFIG_PATH;
  else process.env.CONFIG_PATH = ORIGINAL_CONFIG_PATH;
});

// One isolated on-disk history for a single test: a new empty temp dir, with
// CONFIG_PATH pointed inside it and the in-memory store cleared. Every test that
// calls loadHistory()/flush() must start from one of these so it never inherits
// another test's file. Returns the dir for tests that need to seed a file.
async function freshHistoryDir(): Promise<string> {
  resetHistoryState();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ctrlcenter-hist-"));
  process.env.CONFIG_PATH = path.join(dir, "config.yaml");
  return dir;
}

describe("hourOf", () => {
  it("floors a timestamp to its epoch hour number", () => {
    expect(hourOf(0)).toBe(0);
    expect(hourOf(HOUR)).toBe(1);
    expect(hourOf(HOUR * 5 + 1234)).toBe(5);
  });
});

describe("uptimePct", () => {
  const buckets: Bucket[] = [
    bkt(hr(2026, 5, 23, 1), 3, 1),
    bkt(hr(2026, 5, 23, 2), 2, 0),
  ];

  it("computes uptime over buckets at/after the cutoff", () => {
    expect(uptimePct(buckets, hr(2026, 5, 23, 1))).toBeCloseTo((5 / 6) * 100, 3);
    expect(uptimePct(buckets, hr(2026, 5, 23, 2))).toBe(100);
  });

  it("returns null with no samples in the window", () => {
    expect(uptimePct(buckets, hr(2026, 5, 24, 0))).toBeNull();
    expect(uptimePct([], hr(2026, 5, 23, 0))).toBeNull();
  });
});

describe("recentPct", () => {
  const now = Date.UTC(2026, 5, 23, 12, 30);
  const readings: Reading[] = [
    { t: now - 90 * MIN, up: true }, // outside the 60-minute window
    { t: now - 40 * MIN, up: false },
    { t: now - 10 * MIN, up: true },
    { t: now - 5 * MIN, up: true },
  ];
  const since = now - 60 * MIN;

  it("is the up-share in the window, or null when empty", () => {
    expect(recentPct(readings, since)).toBeCloseTo((2 / 3) * 100, 3);
    expect(recentPct(readings, now + MIN)).toBeNull();
    expect(recentPct([], since)).toBeNull();
  });
});

describe("oldestSampleMs", () => {
  it("takes the oldest bucket's start instant when only buckets exist", () => {
    // Hours out of order: the helper still finds the minimum hour × HOUR_MS.
    const buckets: Bucket[] = [bkt(5, 1, 0), bkt(2, 1, 0), bkt(9, 1, 0)];
    expect(oldestSampleMs(buckets, [])).toBe(2 * HOUR);
  });

  it("takes the oldest reading's `t` when only the recent ring exists", () => {
    const readings: Reading[] = [
      { t: 5 * MIN, up: true },
      { t: 2 * MIN, up: false },
    ];
    expect(oldestSampleMs([], readings)).toBe(2 * MIN);
  });

  it("takes the min across both stores, either one older", () => {
    // Ring older than the oldest bucket start.
    expect(
      oldestSampleMs([bkt(10, 1, 0)], [{ t: 3 * HOUR, up: true }])
    ).toBe(3 * HOUR);
    // Bucket start older than the ring.
    expect(
      oldestSampleMs([bkt(1, 1, 0)], [{ t: 3 * HOUR, up: true }])
    ).toBe(HOUR);
  });

  it("is null when there are no samples at all", () => {
    expect(oldestSampleMs([], [])).toBeNull();
  });

  it("prefers the ring's exact instant when it falls in the oldest bucket's hour", () => {
    // A minutes-old app: its first reading opened the hour-3 bucket at 3h40m.
    // The bucket alone would claim coverage since 3h sharp — up to an hour the
    // app never had, which on the 1h range is the whole window.
    const readings: Reading[] = [
      { t: 3 * HOUR + 40 * MIN, up: true },
      { t: 3 * HOUR + 45 * MIN, up: true },
    ];
    expect(oldestSampleMs([bkt(3, 2, 0)], readings)).toBe(3 * HOUR + 40 * MIN);
  });
});

describe("fixedBarsFromReadings", () => {
  it("holds each reading until the next, so a coarse poll cadence fills the strip (#108)", () => {
    // The shipped default: 5-minute polls against 30 two-minute buckets used to
    // fill ~12 of 30 and leave an alternating comb of gaps.
    const readings: Reading[] = Array.from({ length: 12 }, (_, i) => ({
      t: i * 5 * MIN,
      up: true,
    }));
    const bars = fixedBarsFromReadings(readings, 0, 60 * MIN, 30, 10 * MIN);
    expect(bars).toHaveLength(30);
    expect(bars.map((b) => b.uptime)).toEqual(Array(30).fill(100));
    expect(bars[0].at).toBe("1970-01-01T00:00");
  });

  it("a reading's hold ends at the next reading, not the cap", () => {
    const readings: Reading[] = [
      { t: 0, up: true },
      { t: 4 * MIN, up: false },
    ];
    const bars = fixedBarsFromReadings(readings, 0, 8 * MIN, 4, 10 * MIN);
    expect(bars.map((b) => b.uptime)).toEqual([100, 100, 0, 0]);
  });

  it("caps the hold so a stalled poller still shows a gap", () => {
    const bars = fixedBarsFromReadings(
      [{ t: 0, up: true }],
      0,
      10 * MIN,
      5,
      4 * MIN
    );
    expect(bars.map((b) => b.uptime)).toEqual([100, 100, null, null, null]);
  });

  it("a reading from before the window covers its opening buckets", () => {
    const bars = fixedBarsFromReadings(
      [{ t: -MIN, up: true }],
      0,
      4 * MIN,
      2,
      4 * MIN
    );
    expect(bars.map((b) => b.uptime)).toEqual([100, 100]);
  });

  it("weights readings sharing a bucket by covered time", () => {
    const readings: Reading[] = [
      { t: 0, up: true },
      { t: MIN, up: false },
    ];
    const bars = fixedBarsFromReadings(readings, 0, 2 * MIN, 1, 10 * MIN);
    expect(bars[0].uptime).toBeCloseTo(50, 6);
  });
});

describe("fixedBarsFromBuckets", () => {
  const at = (ms: number) => String(ms);

  it("down-samples several hours into fewer buckets (summing), null where none", () => {
    const buckets: Bucket[] = [
      bkt(0, 3, 1),
      bkt(1, 2, 0),
      bkt(3, 0, 4),
    ];
    const out = fixedBarsFromBuckets(buckets, 0, 4 * HOUR, 2, at);
    expect(out).toHaveLength(2);
    expect(out[0].uptime).toBeCloseTo((5 / 6) * 100, 6); // hours 0+1
    expect(out[1].uptime).toBe(0); // hour 3 only
    expect(out.map((b) => b.at)).toEqual(["0", String(2 * HOUR)]);
  });

  it("up-samples one hour across sub-hour buckets, keeping its ratio (no gaps)", () => {
    const out = fixedBarsFromBuckets([bkt(0, 3, 1)], 0, HOUR, 3, at);
    expect(out).toHaveLength(3);
    for (const b of out) expect(b.uptime).toBeCloseTo(75, 6);
  });

  it("is null for a bucket whose hours have no data", () => {
    const out = fixedBarsFromBuckets([bkt(0, 1, 0)], 0, 2 * HOUR, 2, at);
    expect(out[0].uptime).toBe(100);
    expect(out[1].uptime).toBeNull();
  });

  it("emits a per-bar ms, hour-overlap weighted across boundaries; null where none", () => {
    const buckets: Bucket[] = [
      bkt(0, 3, 1, { count: 3, sum: 300, max: 150 }),
      bkt(1, 2, 0, { count: 2, sum: 500, max: 400 }),
      bkt(3, 0, 4, { count: 0, sum: 0, max: 0 }), // all down: no latency samples
    ];
    const out = fixedBarsFromBuckets(buckets, 0, 4 * HOUR, 2, at);
    // Bar 0 spans hours 0+1: (300 + 500) / (3 + 2) = 160.
    expect(out[0].ms).toBe(160);
    // Bar 1 spans hours 2 (absent) + 3 (all down, msCount 0) → no samples.
    expect(out[1].ms).toBeNull();
  });

  it("keeps a single hour's average when up-sampled across sub-hour bars", () => {
    // Weight cancels within one hour, so every sub-bar shows the hour's average.
    const out = fixedBarsFromBuckets(
      [bkt(0, 4, 0, { count: 4, sum: 800, max: 300 })],
      0,
      HOUR,
      3,
      at
    );
    for (const b of out) expect(b.ms).toBe(200); // 800 / 4
  });
});

describe("dayAlignedEdges (#401)", () => {
  const CHICAGO = "America/Chicago";

  it("ends at the coming local midnight and walks back whole local days", () => {
    const now = Date.UTC(2026, 9, 12, 8); // 03:00 on Oct 12 in Chicago (CDT, UTC-5)
    const edges = dayAlignedEdges(now, CHICAGO, 30, 30);
    expect(edges).toHaveLength(31);
    expect(edges[30]).toBe(Date.UTC(2026, 9, 13, 5)); // tomorrow's midnight
    expect(edges[29]).toBe(Date.UTC(2026, 9, 12, 5)); // today's
    expect(edges[0]).toBe(Date.UTC(2026, 8, 13, 5)); // 30 days: today and 29 before
  });

  it("keeps a 25-hour DST day one bar", () => {
    // US DST ends Nov 1 2026: Chicago's Nov 1 runs from 05:00Z to 06:00Z the next day.
    const now = Date.UTC(2026, 10, 3, 12);
    const edges = dayAlignedEdges(now, CHICAGO, 30, 30);
    const nov1 = edges.indexOf(Date.UTC(2026, 10, 1, 5));
    expect(nov1).toBeGreaterThan(-1);
    expect(edges[nov1 + 1] - edges[nov1]).toBe(25 * HOUR);
    expect(edges[30]).toBe(Date.UTC(2026, 10, 4, 6)); // CST by now
  });

  // #475: Santiago's clocks jump from 00:00 to 01:00 on 2024-09-08, so that
  // day starts at 01:00 local (04:00Z). It started at 03:00Z, 23:00 on the
  // 7th, which gave the 7th two bars' labels and the 8th an hour of the 7th.
  it("starts a day whose midnight a DST change skips where the change ends", () => {
    const SANTIAGO = "America/Santiago";
    const edges = dayAlignedEdges(Date.UTC(2024, 8, 10, 12), SANTIAGO, 30, 30);
    const sep8 = edges.indexOf(Date.UTC(2024, 8, 8, 4));
    expect(sep8).toBeGreaterThan(-1);
    expect(edges[sep8 - 1]).toBe(Date.UTC(2024, 8, 7, 4)); // a whole 24-hour Sep 7
    expect(edges[sep8 + 1]).toBe(Date.UTC(2024, 8, 9, 3)); // a 23-hour Sep 8
    const days = edges.slice(0, -1).map((e) => localDayStr(e, SANTIAGO));
    expect(new Set(days).size).toBe(days.length);
  });

  it("leaves a spring-forward day whose change isn't at midnight as it was", () => {
    // Chicago jumps 02:00 → 03:00 on 2026-03-08: midnight is CST (06:00Z).
    const edges = dayAlignedEdges(Date.UTC(2026, 2, 10, 12), CHICAGO, 30, 30);
    const mar8 = edges.indexOf(Date.UTC(2026, 2, 8, 6));
    expect(mar8).toBeGreaterThan(-1);
    expect(edges[mar8 + 1] - edges[mar8]).toBe(23 * HOUR);
  });

  it("splits each day evenly with more bars than days, and groups whole days with fewer", () => {
    const now = Date.UTC(2026, 9, 12, 8);
    const thirds = dayAlignedEdges(now, "UTC", 30, 90);
    expect(thirds).toHaveLength(91);
    expect(thirds[87]).toBe(Date.UTC(2026, 9, 12));
    expect(thirds[88]).toBe(Date.UTC(2026, 9, 12, 8));
    expect(thirds[90]).toBe(Date.UTC(2026, 9, 13));
    const triples = dayAlignedEdges(now, "UTC", 90, 30);
    expect(triples).toHaveLength(31);
    expect(triples[30]).toBe(Date.UTC(2026, 9, 13));
    expect(triples[29]).toBe(Date.UTC(2026, 9, 10)); // Oct 10–12, today last
    expect(triples[0]).toBe(Date.UTC(2026, 6, 15));
  });
});

describe("fixedBarsFromReadings latency", () => {
  it("time-weights up readings' ms per bar; down/no-ms readings contribute nothing", () => {
    const readings: Reading[] = [
      { t: 0, up: true, ms: 100 },
      { t: 2 * MIN, up: true, ms: 300 },
      { t: 4 * MIN, up: false }, // down: no ms, its bar has no latency
    ];
    const bars = fixedBarsFromReadings(readings, 0, 6 * MIN, 3, 10 * MIN);
    expect(bars[0].ms).toBe(100);
    expect(bars[1].ms).toBe(300);
    expect(bars[2].ms).toBeNull();
  });

  it("averages two up readings sharing a bar, weighted by covered time", () => {
    const readings: Reading[] = [
      { t: 0, up: true, ms: 100 }, // covers [0, 1min)
      { t: MIN, up: true, ms: 300 }, // covers [1min, 2min)
    ];
    const bars = fixedBarsFromReadings(readings, 0, 2 * MIN, 1, 10 * MIN);
    expect(bars[0].ms).toBe(200); // (100·1min + 300·1min) / 2min
  });

  it("is null for a bar covered only by a reading with no ms", () => {
    const bars = fixedBarsFromReadings([{ t: 0, up: true }], 0, 2 * MIN, 1, 10 * MIN);
    expect(bars[0].uptime).toBe(100); // still up
    expect(bars[0].ms).toBeNull(); // but no latency sample
  });
});

describe("latencyOverBuckets", () => {
  it("averages by msCount and tracks the max over buckets in the window", () => {
    const buckets: Bucket[] = [
      bkt(hr(2026, 5, 23, 1), 3, 1, { count: 3, sum: 300, max: 150 }),
      bkt(hr(2026, 5, 23, 2), 2, 0, { count: 2, sum: 500, max: 400 }),
    ];
    // (300 + 500) / (3 + 2) = 160, max = 400.
    expect(latencyOverBuckets(buckets, hr(2026, 5, 23, 1))).toEqual({
      avg: 160,
      max: 400,
    });
    // Only the second hour: 500 / 2 = 250.
    expect(latencyOverBuckets(buckets, hr(2026, 5, 23, 2))).toEqual({
      avg: 250,
      max: 400,
    });
  });

  it("returns null when no bucket in the window carries a latency sample", () => {
    expect(latencyOverBuckets([bkt(0, 4, 0)], 0)).toBeNull(); // msCount 0
    expect(latencyOverBuckets([], 0)).toBeNull();
  });

  it("divides by msCount, not up, so pre-upgrade buckets don't distort the avg", () => {
    const buckets: Bucket[] = [
      bkt(0, 10, 0), // legacy hour: 10 up checks, no latency recorded
      bkt(1, 2, 0, { count: 2, sum: 400, max: 250 }),
    ];
    // 400 / 2 (msCount) = 200, NOT 400 / 12 (up) = 33.
    expect(latencyOverBuckets(buckets, 0)).toEqual({ avg: 200, max: 250 });
  });
});

describe("recentLatency", () => {
  const now = Date.UTC(2026, 5, 23, 12, 30);
  const readings: Reading[] = [
    { t: now - 90 * MIN, up: true, ms: 999 }, // outside the 60-minute window
    { t: now - 40 * MIN, up: false }, // down: no ms
    { t: now - 30 * MIN, up: false, ms: 5000 }, // even a down carrying ms is skipped
    { t: now - 10 * MIN, up: true, ms: 100 },
    { t: now - 5 * MIN, up: true, ms: 300 },
  ];
  const since = now - 60 * MIN;

  it("averages up readings' ms in the window and tracks max, ignoring the rest", () => {
    expect(recentLatency(readings, since)).toEqual({ avg: 200, max: 300 });
  });

  it("returns null when no up reading with ms falls in the window", () => {
    expect(recentLatency(readings, now + MIN)).toBeNull();
    expect(recentLatency([], since)).toBeNull();
    expect(recentLatency([{ t: now, up: false }], since)).toBeNull();
  });
});

describe("recordResults latency accumulation", () => {
  beforeEach(resetHistoryState);

  it("tallies msCount/msSum/msMax for up results and skips down results' ms", () => {
    const id = "rec-lat";
    const now = Date.now();
    recordResults(
      [
        { id, up: true, status: 200, ms: 100 },
        { id, up: true, status: 200, ms: 300 },
        { id, up: false, status: null, ms: 5000 }, // time-to-failure: excluded
      ],
      now
    );
    const h = getHistory([id]).apps[0];
    // avg over the two up checks = 200, max = 300; the 5000ms failure is ignored.
    expect(h.latency.d1).toEqual({ avg: 200, max: 300 });
    expect(h.latency.h1).toEqual({ avg: 200, max: 300 });
    // Uptime still counts the down check: 2 up of 3.
    expect(h.uptime.d1).toBeCloseTo((2 / 3) * 100, 6);
  });

  // #766: a push app's status page read "100.0% · avg 0 ms".
  it("counts an untimed up check as up, with no latency", () => {
    const id = "rec-push";
    recordResults([{ id, up: true, status: null, ms: 0, untimed: true }], Date.now());
    const h = getHistory([id]).apps[0];
    expect(h.uptime.d1).toBe(100);
    expect(h.latency.d1).toBeNull();
    expect(h.latency.h1).toBeNull();
  });
});

// What a board's status card lists (#1227).
describe("where an app's check changed (#1196)", () => {
  // 40 minutes into an hour, so a change and the checks around it share one.
  const now = Date.UTC(2026, 11, 22, 17, 40);
  beforeEach(async () => {
    vi.useFakeTimers({ now, toFake: ["Date"] });
    await freshHistoryDir();
  });
  afterEach(() => vi.useRealTimers());
  const check = (up: boolean, at: number, ms = 20) => recordResults([{ id: "a", up, status: up ? 200 : null, ms }], at);
  const ask = (question: string, at: number) => noteChecks([{ id: "a", question }], at);
  const restart = async () => {
    await flush(now);
    resetHistoryState();
    await loadHistory();
  };
  // Down for two hours asked the wrong thing, up since it was put right.
  const mistaken = () => {
    ask("wrong", now - 2 * HOUR);
    for (let t = 120; t > 20; t -= 10) check(false, now - t * MIN);
    ask("right", now - 20 * MIN);
    check(true, now - 20 * MIN, 30);
    check(true, now - 10 * MIN, 50);
  };

  it("counts the uptime and latency from the change, in its own hour too, and keeps every result in the strips", () => {
    mistaken();
    const { apps } = getHistory(["a"]);
    expect(apps[0].uptime).toEqual({ h1: 100, d1: 100, d7: 100, d30: 100, d90: 100 });
    expect(apps[0].latency.d1).toEqual({ avg: 40, max: 50 });
    expect(apps[0].changed).toBe(now - 20 * MIN);
    expect(apps[0].since).toBeLessThanOrEqual(now - 2 * HOUR);
    for (const range of ["h1", "d1", "d7", "d30", "d90"] as const) {
      const marked = apps[0].series[range].filter((p) => p.changed !== undefined);
      expect(marked.map((p) => p.changed)).toEqual([now - 20 * MIN]);
      // From the change on, only what was checked since.
      const bar = apps[0].series[range].findIndex((p) => p.changed !== undefined);
      const after = apps[0].series[range].slice(bar);
      expect(after.every((p) => p.uptime === null || p.uptime === 100)).toBe(true);
      expect(after.some((p) => p.uptime === 100)).toBe(true);
      const before = apps[0].series[range].slice(0, bar).filter((p) => p.uptime !== null);
      expect(before.every((p) => p.uptime === 0)).toBe(true);
      // Nothing's lost: the bar it changed in carries what came earlier in it.
      if (range !== "h1" && range !== "d1") expect(after[0].before).toMatchObject({ uptime: 0 });
      else expect(before.length).toBeGreaterThan(0);
    }
    const card = getUptime(["a"], "d1").apps[0];
    // Changed again just now, and not checked since.
    expect(getUptime(["a"], "d1", () => "right").apps[0]).toEqual(card);
    expect(getUptime(["a"], "d1", () => "another").apps[0]).toMatchObject({ uptime: null, since: null });
    expect(card).toMatchObject({ uptime: 100, since: now - 20 * MIN, changed: [{ bar: 23, before: 0 }] });
    expect(card.bars[23]).toBe(100);
    expect(card.bars[22]).toBe(0);
  });

  it("draws each of several changes, a bar from the check it's in", () => {
    mistaken();
    ask("worse", now - 5 * MIN);
    check(false, now - 5 * MIN);
    const { series, uptime } = getHistory(["a"]).apps[0];
    expect(uptime.d1).toBe(0);
    expect(series.h1.flatMap((p) => p.changed ?? [])).toEqual([now - 20 * MIN, now - 5 * MIN]);
    const said = series.h1.map((p) => p.uptime).filter((u, i, all) => u !== null && u !== all.slice(0, i).findLast((x) => x !== null));
    expect(said).toEqual([0, 100, 0]);
  });

  it("has no figure while nothing has been checked since", () => {
    mistaken();
    ask("push", now);
    // So a push check waits for its first ping, as a new app's does.
    expect(hasHistory("a")).toBe(false);
    expect(getHistory(["a"]).apps[0].uptime).toEqual({ h1: null, d1: null, d7: null, d30: null, d90: null });
    expect(getUptime(["a"], "d1").apps[0]).toMatchObject({ uptime: null, since: null });
  });

  it("marks nothing the first time a check is seen, as after an upgrade, nor one with no results yet", () => {
    check(true, now - 30 * MIN);
    ask("right", now - 20 * MIN);
    expect(getHistory(["a"]).apps[0].changed).toBeNull();
    noteChecks([{ id: "new", question: "one" }], now - 10 * MIN);
    noteChecks([{ id: "new", question: "two" }], now);
    expect(getHistory(["new"]).apps[0].changed).toBeNull();
  });

  // #1342: for up to a minute the old check's 0% stood beside the new one's dot.
  it("marks a check changed since its last round at once, and keeps nothing of it", () => {
    ask("wrong", now - 30 * MIN);
    check(false, now - 30 * MIN);
    const asked = (q: string) => getHistory(["a"], "UTC", 5, () => q).apps[0];
    expect(asked("wrong")).toMatchObject({ changed: null, uptime: { d1: 0 } });
    expect(asked("right")).toMatchObject({ changed: now, uptime: { h1: null, d1: null }, latency: { d1: null } });
    expect(getAppDetail("a", "UTC", 5, "right")).toMatchObject({ changed: now, uptime: { d1: null } });
    expect(asked("wrong").changed).toBeNull();
    // One never checked yet has nothing to be told apart from.
    expect(getHistory(["new"], "UTC", 5, () => "right").apps[0].changed).toBeNull();
  });

  it("outlasts a restart, and a check changed while it was off is marked at the first round", async () => {
    mistaken();
    await restart();
    ask("right", now);
    check(true, now, 70);
    expect(getHistory(["a"]).apps[0]).toMatchObject({ changed: now - 20 * MIN, uptime: { d1: 100 }, latency: { d1: { avg: 50, max: 70 } } });
    await restart();
    ask("other", now + MIN);
    expect(getHistory(["a"]).apps[0].changed).toBe(now + MIN);
  });

  it("marks the first poll since boot when the file, late to open, says it was asked something else", async () => {
    mistaken();
    await flush(now);
    resetHistoryState();
    ask("other", now - 5 * MIN);
    check(false, now - 5 * MIN);
    check(true, now - 4 * MIN);
    await loadHistory();
    expect(getHistory(["a"]).apps[0]).toMatchObject({ changed: now - 5 * MIN, uptime: { d1: 50 } });
  });

  it("counts what was checked before a late file came in, in the hour the check changed", async () => {
    mistaken();
    await flush(now);
    resetHistoryState();
    ask("right", now - 5 * MIN);
    check(false, now - 5 * MIN);
    check(false, now - 4 * MIN);
    await loadHistory();
    expect(getHistory(["a"]).apps[0]).toMatchObject({ changed: now - 20 * MIN, uptime: { h1: 50, d1: 50 } });
  });

  it("marks a push check still waiting for its ping when the file comes in late", async () => {
    mistaken();
    await flush(now);
    resetHistoryState();
    ask("push", now - 5 * MIN);
    await loadHistory();
    expect(getHistory(["a"]).apps[0]).toMatchObject({ changed: now, uptime: { d1: null } });
  });

  it("goes with the app's history, and keeps no address in the file", async () => {
    ask("http://me:hunter2@nas.lan", now - HOUR);
    check(true, now - HOUR);
    await flush(now);
    const files = await fs.readdir(path.dirname(process.env.CONFIG_PATH!));
    for (const f of files) expect((await fs.readFile(path.join(path.dirname(process.env.CONFIG_PATH!), f))).includes("hunter2")).toBe(false);
    pruneHistory([], now);
    pruneHistory([], now + PRUNE_GRACE_MS);
    await restart();
    check(true, now);
    ask("other", now);
    expect(getHistory(["a"]).apps[0].changed).toBeNull();
  });
});

describe("getUptime", () => {
  beforeEach(resetHistoryState);
  afterEach(() => vi.useRealTimers());
  const check = (id: string, up: boolean, at: number, maint = false) =>
    recordResults([{ id, up, status: up ? 200 : 503, ms: 20 }], at, maint ? new Set([id]) : undefined);

  it("has a bar an hour over a day, the last one the hour it is", () => {
    const now = Date.UTC(2026, 11, 22, 17, 37);
    vi.useFakeTimers({ now });
    check("a", true, now - 23 * HOUR);
    check("a", false, now - 2 * HOUR);
    check("a", true, now - 2 * HOUR + MIN);
    check("a", false, now - HOUR, true);
    check("a", true, now);
    const { from, barMs, apps } = getUptime(["a", "never"], "d1");
    expect(barMs).toBe(HOUR);
    expect(from + 24 * barMs).toBe(Date.UTC(2026, 11, 22, 18));
    expect(apps[0].bars).toHaveLength(24);
    expect(apps[0].bars[0]).toBe(100);
    expect(apps[0].bars.slice(-4)).toEqual([null, 50, "maint", 100]);
    // The Status page's own figure.
    expect(apps[0].uptime).toBe(getHistory(["a"]).apps[0].uptime.d1);
    expect(apps[1]).toEqual({ id: "never", uptime: null, since: null, bars: Array(24).fill(null) });
  });

  it("goes back a week and a month", () => {
    const now = Date.UTC(2026, 11, 22, 17, 37);
    vi.useFakeTimers({ now });
    check("a", false, now - 20 * 24 * HOUR);
    check("a", false, now - 5 * 24 * HOUR);
    check("a", true, now);
    expect(getUptime(["a"], "d1").apps[0].uptime).toBe(100);
    expect(getUptime(["a"], "d7")).toMatchObject({ barMs: 7 * HOUR, apps: [{ uptime: 50 }] });
    const month = getUptime(["a"], "d30");
    expect(month.barMs).toBe(30 * HOUR);
    expect(month.apps[0].uptime).toBeCloseTo(33.3, 1);
    expect(month.apps[0].since).toBeLessThanOrEqual(now - 20 * 24 * HOUR);
  });

  // #1258: an outage from 17:00 to 17:50 yesterday, read at 17:37, said 96.6%
  // with every bar of the card's list full.
  it("counts the hours its bars show, 24 in a day, as the Status page does", () => {
    const now = Date.UTC(2026, 11, 22, 17, 37);
    vi.useFakeTimers({ now });
    const start = Date.UTC(2026, 11, 21, 17);
    for (let t = start; t <= now; t += 10 * MIN) check("a", t >= start + 50 * MIN, t);
    const card = getUptime(["a"], "d1").apps[0];
    expect(card.bars.every((b) => b === 100)).toBe(true);
    expect(card.uptime).toBe(100);
    const page = getHistory(["a"]).apps[0];
    expect(page.uptime).toEqual({ h1: 100, d1: 100, d7: expect.closeTo(96.6, 1), d30: expect.closeTo(96.6, 1), d90: expect.closeTo(96.6, 1) });
    // Its strip is of the same hours, so no bar of it is short either.
    expect(page.series.d1.every((b) => b.uptime === 100)).toBe(true);
    expect(getAppDetail("a").series.d1.every((b) => b.uptime === 100)).toBe(true);
    // It has been watched since then all the same.
    expect(page.since).toBe(start);
    expect(card.since).toBe(start);
    // An hour less than a day ago still counts, in every one of them.
    vi.setSystemTime(Date.UTC(2026, 11, 22, 16, 59));
    expect(getUptime(["a"], "d1").apps[0].uptime).toBeLessThan(100);
    expect(getHistory(["a"]).apps[0].uptime.d1).toBe(getUptime(["a"], "d1").apps[0].uptime);
    expect(getHistory(["a"]).apps[0].series.d1[0].uptime).toBeLessThan(100);
  });

  it("counts the hour it is among a week's and a month's, in the response time too", () => {
    const now = Date.UTC(2026, 11, 22, 17, 37);
    vi.useFakeTimers({ now });
    for (const days of [7, 30]) {
      resetHistoryState();
      const last = now - days * 24 * HOUR;
      recordResults([{ id: "a", up: false, status: null, ms: 0 }, { id: "a", up: true, status: 200, ms: 900 }], last);
      check("a", true, now);
      const range = days === 7 ? "d7" : "d30";
      expect(getUptime(["a"], range).apps[0].uptime).toBe(100);
      expect(getHistory(["a"]).apps[0].uptime[range]).toBe(100);
      expect(getHistory(["a"]).apps[0].latency[range]).toEqual({ avg: 20, max: 20 });
    }
  });

  // #1256: a 7-day card's figure wasn't on the pages its rows open.
  it("has the same week on the Status page, whose strip starts on the hour the figure does", () => {
    const now = Date.UTC(2026, 11, 22, 17, 37);
    vi.useFakeTimers({ now });
    const first = Date.UTC(2026, 11, 15, 18);
    check("a", false, first + MIN);
    for (let t = first + 6 * HOUR; t <= now; t += 6 * HOUR) check("a", true, t);
    const page = getHistory(["a"]).apps[0];
    expect(page.uptime.d7).toBe(getUptime(["a"], "d7").apps[0].uptime);
    expect(page.uptime.d7).toBeLessThan(100);
    expect(page.series.d7).toHaveLength(30);
    expect(page.series.d7[0]).toMatchObject({ at: "2026-12-15T18:00", uptime: 0 });
    expect(getAppDetail("a").series.d7).toHaveLength(90);
    // An hour later it's a week and more ago, to both.
    vi.setSystemTime(now + HOUR);
    expect(getHistory(["a"]).apps[0].uptime.d7).toBe(100);
    expect(getHistory(["a"]).apps[0].series.d7.every((b) => b.uptime === null || b.uptime === 100)).toBe(true);
  });
});

describe("recordResults maintenance (#293)", () => {
  beforeEach(resetHistoryState);
  const down = (id: string) => ({ id, up: false, status: 503, ms: 5000 });
  const up = (id: string) => ({ id, up: true, status: 200, ms: 100 });

  it("keeps maintenance downtime out of uptime and out of the outage log", () => {
    const t0 = Date.now() - 10 * MIN;
    recordResults([up("m")], t0);
    recordResults([down("m")], t0 + MIN, new Set(["m"]));
    recordResults([down("m")], t0 + 2 * MIN, new Set(["m"]));
    const h = getHistory(["m"]).apps[0];
    expect(h.uptime.h1).toBe(100);
    expect(h.uptime.d1).toBe(100);
    expect(h.downSince).toBeNull();
    expect(getAppDetail("m").outages).toEqual([]);
    // The bars covering it are maintenance bars.
    expect(h.series.h1.some((b) => b.maint)).toBe(true);
    expect(h.series.d1.some((b) => b.maint)).toBe(true);
  });

  it("counts a down check outside the window as usual", () => {
    const t0 = Date.now();
    recordResults([down("x")], t0, new Set(["other"]));
    const h = getHistory(["x"]).apps[0];
    expect(h.uptime.h1).toBe(0);
    expect(h.downSince).toBe(t0);
  });

  it("leaves an outage that began before the window open until the app is back", () => {
    const t0 = Date.now() - 10 * MIN;
    recordResults([down("o")], t0);
    recordResults([down("o")], t0 + MIN, new Set(["o"]));
    expect(getHistory(["o"]).apps[0].downSince).toBe(t0);
    recordResults([up("o")], t0 + 2 * MIN, new Set(["o"]));
    expect(getHistory(["o"]).apps[0].downSince).toBeNull();
  });

  it("draws a bar with real downtime by its uptime, not as maintenance", () => {
    const hour = hourOf(Date.now());
    const bars = fixedBarsFromBuckets(
      [{ ...bkt(hour, 1, 1), maint: 2 }],
      hour * HOUR,
      (hour + 1) * HOUR,
      1,
      (ms) => String(ms)
    );
    expect(bars[0]).toMatchObject({ uptime: 50 });
    expect(bars[0].maint).toBeUndefined();
    const maintOnly = fixedBarsFromBuckets(
      [{ ...bkt(hour, 1, 0), maint: 2 }],
      hour * HOUR,
      (hour + 1) * HOUR,
      1,
      (ms) => String(ms)
    );
    expect(maintOnly[0]).toMatchObject({ uptime: 100, maint: true });
  });
});

describe("openOutageStarts (#566)", () => {
  beforeEach(resetHistoryState);
  const down = (id: string) => ({ id, up: false, status: 503, ms: 5000 });
  const up = (id: string) => ({ id, up: true, status: 200, ms: 100 });

  it("gives each open outage's first failed check, until the app is back", () => {
    const t0 = Date.now() - 10 * MIN;
    recordResults([up("a"), up("b")], t0);
    recordResults([down("a"), up("b")], t0 + MIN);
    recordResults([down("a"), up("b")], t0 + 2 * MIN);
    expect(openOutageStarts(["a", "b", "never"])).toEqual(new Map([["a", t0 + MIN]]));
    expect(openOutageStarts(["b"])).toEqual(new Map());
    recordResults([up("a"), up("b")], t0 + 3 * MIN);
    expect(openOutageStarts(["a"])).toEqual(new Map());
  });
});

describe("priorDownStreaks (#391)", () => {
  beforeEach(resetHistoryState);
  const down = (id: string) => ({ id, up: false, status: 503, ms: 5000 });
  const up = (id: string) => ({ id, up: true, status: 200, ms: 100 });
  const streaks = (ids: string[], confirmations = 2) => Object.fromEntries(priorDownStreaks(ids, confirmations));

  it("counts the failed checks since the last good one, and leaves out apps with no readings", () => {
    const t0 = Date.now() - 10 * MIN;
    recordResults([up("a"), up("b"), up("c")], t0);
    recordResults([down("a"), down("b"), up("c")], t0 + MIN);
    recordResults([down("a"), up("b"), up("c")], t0 + 2 * MIN);
    recordResults([down("a"), down("b"), up("c")], t0 + 3 * MIN);
    expect(streaks(["a", "b", "c", "never"])).toEqual({ a: 3, b: 1, c: 0 });
  });

  it("skips maintenance readings, which never reached the alert state", () => {
    const t0 = Date.now() - 10 * MIN;
    recordResults([up("m")], t0);
    recordResults([down("m")], t0 + MIN);
    recordResults([down("m")], t0 + 2 * MIN, new Set(["m"]));
    expect(streaks(["m"])).toEqual({ m: 1 });
  });

  it("counts on from the outage's start when the run fills the 90-minute ring", () => {
    // An hourly check, down since three hours ago: the ring holds only the
    // last two checks, but the outage mark says this is the fourth.
    const now = Date.now();
    for (let h = 3; h >= 0; h--) recordResults([down("slow")], now - h * HOUR);
    expect(streaks(["slow"])).toEqual({ slow: 4 });
  });

  // #1366: across CtrlCenter's own stops, by the hours that have no check.
  describe("with a stop in the outage", () => {
    const at = (hour: number, min: number) => Date.UTC(2026, 11, 14, hour, min);
    afterEach(() => vi.useRealTimers());
    const fail = (...times: number[]) => times.forEach((t) => recordResults([down("a")], t));
    const read = (now: number, confirmations?: number) => {
      vi.useFakeTimers({ now, toFake: ["Date"] });
      return streaks(["a"], confirmations).a;
    };

    it("keeps a run that was long enough to be alerted on, and adds no shorter one to what came after", () => {
      fail(at(1, 50), at(1, 55), at(2, 0));
      fail(at(9, 0));
      expect(read(at(9, 5), 3)).toBe(3);
      expect(read(at(9, 5), 4)).toBe(1);
      fail(at(9, 5));
      expect(read(at(9, 10), 4)).toBe(2);
    });

    it("counts none of an earlier outage's failed checks in the hour it began", () => {
      fail(at(1, 5), at(1, 10));
      recordResults([up("a")], at(1, 15));
      fail(at(1, 50));
      fail(at(9, 0));
      expect(read(at(9, 5))).toBe(1);
    });

    it("counts on through hours of maintenance, which aren't a stop", () => {
      fail(at(1, 50));
      for (let h = 2; h < 9; h++) recordResults([down("a")], at(h, 0), new Set(["a"]));
      fail(at(8, 40));
      expect(read(at(8, 45), 3)).toBe(2);
    });
  });
});

describe("recordResults keeps readings in order (#391)", () => {
  beforeEach(resetHistoryState);

  it("drops a reading older than the app's newest one", () => {
    const t0 = Date.now() - 10 * MIN;
    recordResults([{ id: "x", up: true, status: 200, ms: 5 }], t0 + MIN);
    // A slow round's older result for the same app arrives late.
    recordResults([{ id: "x", up: false, status: 503, ms: 5000 }], t0);
    const h = getHistory(["x"]).apps[0];
    expect(h.downSince).toBeNull();
    expect(h.uptime.h1).toBe(100);
  });
});

describe("recordResults downSince (current-outage tracking)", () => {
  beforeEach(resetHistoryState);

  it("marks the first down poll and holds it across consecutive downs", () => {
    const id = "out";
    const t0 = Date.now();
    recordResults([{ id, up: false, status: 503, ms: 5000 }], t0);
    expect(getHistory([id]).apps[0].downSince).toBe(t0);
    // A later down poll must NOT move the mark — it's the outage's start, not
    // the latest failure.
    recordResults([{ id, up: false, status: 503, ms: 5000 }], t0 + 5 * MIN);
    expect(getHistory([id]).apps[0].downSince).toBe(t0);
  });

  it("clears the mark when the app comes back up", () => {
    const id = "recover";
    const t0 = Date.now();
    recordResults([{ id, up: false, status: 503, ms: 5000 }], t0);
    expect(getHistory([id]).apps[0].downSince).toBe(t0);
    recordResults([{ id, up: true, status: 200, ms: 100 }], t0 + MIN);
    expect(getHistory([id]).apps[0].downSince).toBeNull();
  });

  it("re-marks a fresh outage at the new down time after a recovery", () => {
    const id = "flap";
    const t0 = Date.now();
    recordResults([{ id, up: false, status: 503, ms: 5000 }], t0);
    recordResults([{ id, up: true, status: 200, ms: 100 }], t0 + MIN);
    recordResults([{ id, up: false, status: 503, ms: 5000 }], t0 + 2 * MIN);
    // A new outage gets a new start, not the resurrected old one.
    expect(getHistory([id]).apps[0].downSince).toBe(t0 + 2 * MIN);
  });

  it("surfaces null for an app that has only ever been up", () => {
    const id = "healthy";
    recordResults([{ id, up: true, status: 200, ms: 100 }], Date.now());
    expect(getHistory([id]).apps[0].downSince).toBeNull();
  });
});

describe("recordResults completed-outage records (#175)", () => {
  beforeEach(resetHistoryState);

  it("records the exact {start, end} pair at the recovery poll", () => {
    const id = "rec";
    const t0 = Date.now() - 30 * MIN;
    recordResults([{ id, up: false, status: 503, ms: 5000 }], t0);
    recordResults([{ id, up: false, status: 503, ms: 5000 }], t0 + 5 * MIN);
    recordResults([{ id, up: true, status: 200, ms: 100 }], t0 + 10 * MIN);
    // One entry, not one recorded + one re-derived from the ring.
    expect(getAppDetail(id, "UTC", 5).outages).toEqual([
      { startMs: t0, endMs: t0 + 10 * MIN, downMs: 10 * MIN, exact: true, recorded: true, reason: "HTTP 503" },
    ]);
  });

  it("keeps an outage exact after the ring ages it out", () => {
    const id = "aged";
    const now = Date.now();
    const t0 = now - 3 * HOUR;
    recordResults([{ id, up: false, status: 503, ms: 5000 }], t0);
    recordResults([{ id, up: true, status: 200, ms: 100 }], t0 + 10 * MIN);
    // Hours later a fresh poll prunes those readings out of the recent ring —
    // before #175 the outage degraded to hour-granular bucket bounds here.
    recordResults([{ id, up: true, status: 200, ms: 100 }], now);
    expect(getAppDetail(id, "UTC", 5).outages).toEqual([
      { startMs: t0, endMs: t0 + 10 * MIN, downMs: 10 * MIN, exact: true, recorded: true, reason: "HTTP 503" },
    ]);
  });

  it("caps stored records, dropping the oldest first", () => {
    const id = "flappy";
    const base = Date.now() - 20 * HOUR;
    // A service flapping every poll: 520 completed outages, 2 minutes apart.
    for (let i = 0; i < 520; i++) {
      recordResults([{ id, up: false, status: 503, ms: 5000 }], base + i * 2 * MIN);
      recordResults([{ id, up: true, status: 200, ms: 50 }], base + i * 2 * MIN + MIN);
    }
    const list = g.__ctrlcenterStatusHistory!.outages.get(id) as {
      start: number;
    }[];
    expect(list).toHaveLength(500);
    expect(list[list.length - 1].start).toBe(base + 519 * 2 * MIN);
    expect(list[0].start).toBe(base + 20 * 2 * MIN); // oldest 20 dropped
  });
});

describe("pruneHistory", () => {
  it("forgets apps that are no longer configured", () => {
    resetHistoryState();
    const now = Date.now();
    recordResults(
      [
        { id: "kept", up: true, status: 200, ms: 10 },
        { id: "deleted", up: false, status: 503, ms: 5000 },
      ],
      now
    );
    // First sighting only starts the grace period (#307)…
    expect(pruneHistory(["kept"], now)).toBe(0);
    expect(pruneHistory(["kept"], now + PRUNE_GRACE_MS - 1)).toBe(0);
    // …and once it has passed, the history goes.
    expect(pruneHistory(["kept"], now + PRUNE_GRACE_MS)).toBe(1);
    const s = g.__ctrlcenterStatusHistory!;
    for (const map of [s.store, s.recent, s.downSince, s.outages]) {
      expect(map.has("deleted")).toBe(false);
    }
    expect(s.store.has("kept")).toBe(true);
    expect(pruneHistory(["kept"], now + PRUNE_GRACE_MS)).toBe(0);
  });

  it("keeps a deleted app's history when it comes back within the grace (#307)", () => {
    resetHistoryState();
    const now = Date.now();
    recordResults([{ id: "undone", up: true, status: 200, ms: 10 }], now);
    pruneHistory([], now); // deleted: grace starts
    pruneHistory(["undone"], now + 5_000); // restored by Undo
    // Deleted again much later: a fresh grace period, not the stale one.
    expect(pruneHistory([], now + PRUNE_GRACE_MS * 2)).toBe(0);
    expect(g.__ctrlcenterStatusHistory!.store.has("undone")).toBe(true);
  });
});

describe("loadHistory / flush persistence", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await freshHistoryDir();
  });

  it("loads an old-format file (2-tuples, no recent ms) with no latency data", async () => {
    const now = Date.now();
    const old = {
      apps: { a: { [hourOf(now)]: [3, 1] } }, // legacy [up, down] only
      recent: { a: [[now, 1]] }, // legacy [t, up01] only
    };
    await fs.writeFile(
      path.join(dir, "status-history.json"),
      JSON.stringify(old),
      "utf8"
    );
    await loadHistory();
    const h = getHistory(["a"]).apps[0];
    expect(h.uptime.d1).toBeCloseTo(75, 6); // 3 up / 4 loaded fine
    expect(h.latency.d1).toBeNull(); // but no latency data
    expect(h.latency.h1).toBeNull();
  });

  it("round-trips the new format through flush → load", async () => {
    const now = Date.now();
    recordResults(
      [
        { id: "b", up: true, status: 200, ms: 100 },
        { id: "b", up: true, status: 200, ms: 300 },
        { id: "b", up: false, status: null, ms: 5000 },
      ],
      now
    );
    await flush();
    // Drop the in-memory store and reload strictly from the file flush wrote.
    resetHistoryState();
    await loadHistory();
    const h = getHistory(["b"]).apps[0];
    expect(h.latency.d1).toEqual({ avg: 200, max: 300 });
    expect(h.latency.h1).toEqual({ avg: 200, max: 300 });
    expect(h.uptime.d1).toBeCloseTo((2 / 3) * 100, 6);
  });

  it("round-trips downSince (current-outage mark) through flush → load", async () => {
    const t0 = Date.now();
    recordResults([{ id: "c", up: false, status: 503, ms: 5000 }], t0);
    await flush();
    // Drop the in-memory state (downSince included) and reload from the file.
    resetHistoryState();
    await loadHistory();
    expect(getHistory(["c"]).apps[0].downSince).toBe(t0);
  });

  it("loads a file without a downSince key with no outage marks", async () => {
    const now = Date.now();
    // A down bucket but no downSince key (an older file): the app has history
    // yet no current-outage mark until the next down poll re-establishes one.
    await fs.writeFile(
      path.join(dir, "status-history.json"),
      JSON.stringify({ apps: { a: { [hourOf(now)]: [0, 2] } }, recent: {} }),
      "utf8"
    );
    await loadHistory();
    expect(getHistory(["a"]).apps[0].downSince).toBeNull();
  });

  it("round-trips recorded outages through flush → load (#175)", async () => {
    const t0 = Date.now() - 30 * MIN;
    recordResults([{ id: "d", up: false, status: 503, ms: 5000 }], t0);
    recordResults([{ id: "d", up: true, status: 200, ms: 100 }], t0 + 5 * MIN);
    await flush();
    resetHistoryState();
    await loadHistory();
    expect(getAppDetail("d", "UTC", 5).outages).toEqual([
      { startMs: t0, endMs: t0 + 5 * MIN, downMs: 5 * MIN, exact: true, recorded: true, reason: "HTTP 503" },
    ]);
  });

  it("round-trips an incident note through flush → load (#176)", async () => {
    const t0 = Date.now() - 30 * MIN;
    recordResults([{ id: "e", up: false, status: 503, ms: 5000 }], t0);
    recordResults([{ id: "e", up: true, status: 200, ms: 100 }], t0 + 5 * MIN);
    expect(setOutageNote("e", t0, "planned maintenance")).toBe(true);
    await flush();
    resetHistoryState();
    await loadHistory();
    expect(getAppDetail("e", "UTC", 5).outages[0].note).toBe(
      "planned maintenance"
    );
  });

  it("loads a file without an outages key; bucket reconstruction still applies", async () => {
    const now = Date.now();
    // A pre-#175 file: downtime exists only as hour tallies. The log falls
    // back to the hour-granular reconstruction, tagged approximate.
    await fs.writeFile(
      path.join(dir, "status-history.json"),
      JSON.stringify({ apps: { a: { [hourOf(now)]: [0, 2] } }, recent: {} }),
      "utf8"
    );
    await loadHistory();
    const outages = getAppDetail("a", "UTC", 5).outages;
    expect(outages).toHaveLength(1);
    expect(outages[0].exact).toBe(false);
  });

  it("prunes recorded outages past retention on load", async () => {
    const now = Date.now();
    await fs.writeFile(
      path.join(dir, "status-history.json"),
      JSON.stringify({
        apps: {},
        recent: {},
        outages: {
          a: [
            [now - 100 * 24 * HOUR, now - 100 * 24 * HOUR + 10 * MIN],
            [now - 60 * MIN, now - 50 * MIN],
          ],
        },
      }),
      "utf8"
    );
    await loadHistory();
    expect(getAppDetail("a", "UTC", 5).outages).toEqual([
      { startMs: now - 60 * MIN, endMs: now - 50 * MIN, downMs: 10 * MIN, exact: true, recorded: true },
    ]);
  });
});

describe("history database (#278)", () => {
  let dir: string;
  const json = (data: unknown) =>
    fs.writeFile(path.join(dir, "status-history.json"), JSON.stringify(data), "utf8");
  const reload = async () => {
    resetHistoryState();
    await loadHistory();
  };

  beforeEach(async () => {
    dir = await freshHistoryDir();
  });

  it("imports an older build's JSON once, and leaves the file in place", async () => {
    const hour = hourOf(Date.now());
    await json({ apps: { a: { [hour]: [3, 1] } } });
    await loadHistory();
    expect(getHistory(["a"]).apps[0].uptime.d1).toBeCloseTo(75, 6);
    // A later edit to the JSON is ignored: the database is the record now.
    await json({ apps: { a: { [hour]: [0, 4] } } });
    await reload();
    expect(getHistory(["a"]).apps[0].uptime.d1).toBeCloseTo(75, 6);
    await expect(fs.access(path.join(dir, "status-history.json"))).resolves.toBeUndefined();
  });

  it("drops buckets past retention on import", async () => {
    const now = Date.now();
    await json({
      apps: { a: { [hourOf(now) - 100 * 24]: [5, 5], [hourOf(now)]: [1, 0] } },
    });
    await loadHistory();
    expect(getHistory(["a"]).apps[0].uptime.d90).toBe(100);
  });

  it("appends each flush's changes to what's already stored", async () => {
    const t0 = Date.now() - 10 * MIN;
    recordResults([{ id: "a", up: true, status: 200, ms: 100 }], t0);
    await flush();
    recordResults([{ id: "a", up: false, status: 503, ms: 5000 }], t0 + 5 * MIN);
    await flush();
    await reload();
    const h = getHistory(["a"]).apps[0];
    expect(h.uptime.h1).toBe(50);
    expect(h.downSince).toBe(t0 + 5 * MIN);
  });

  it("round-trips maintenance tallies through flush → load (#293)", async () => {
    const t0 = Date.now() - 10 * MIN;
    recordResults([{ id: "a", up: true, status: 200, ms: 100 }], t0);
    recordResults([{ id: "a", up: false, status: 503, ms: 5000 }], t0 + MIN, new Set(["a"]));
    await flush();
    await reload();
    const h = getHistory(["a"]).apps[0];
    expect(h.uptime.h1).toBe(100);
    expect(h.uptime.d1).toBe(100);
    expect(h.series.h1.some((b) => b.maint)).toBe(true);
  });

  it("adds the maintenance columns to a database from an older build", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const old = new DatabaseSync(path.join(dir, "status-history.db"));
    old.exec(`
      CREATE TABLE buckets (app TEXT NOT NULL, hour INTEGER NOT NULL, up INTEGER NOT NULL,
        down INTEGER NOT NULL, ms_count INTEGER NOT NULL, ms_sum INTEGER NOT NULL,
        ms_max INTEGER NOT NULL, PRIMARY KEY (app, hour)) WITHOUT ROWID;
      CREATE TABLE readings (app TEXT NOT NULL, t INTEGER NOT NULL, up INTEGER NOT NULL, ms INTEGER);
      CREATE TABLE down_since (app TEXT PRIMARY KEY, since INTEGER NOT NULL);
      CREATE TABLE outages (app TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, note TEXT);
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO meta VALUES ('legacyImport', 'none');
      PRAGMA user_version = 1;
    `);
    old.prepare("INSERT INTO buckets VALUES (?, ?, 3, 1, 0, 0, 0)").run("a", hourOf(Date.now()));
    old.close();
    await loadHistory();
    expect(getHistory(["a"]).apps[0].uptime.d1).toBeCloseTo(75, 6);
    recordResults([{ id: "a", up: false, status: 503, ms: 5000 }], Date.now(), new Set(["a"]));
    await flush();
    await reload();
    expect(getHistory(["a"]).apps[0].uptime.d1).toBeCloseTo(75, 6);
  });

  it("deletes a pruned app's history from the database", async () => {
    const now = Date.now();
    recordResults([{ id: "gone", up: false, status: 503, ms: 5000 }], now);
    await flush();
    pruneHistory([], now);
    pruneHistory([], now + PRUNE_GRACE_MS);
    await flush();
    await reload();
    const s = g.__ctrlcenterStatusHistory!;
    for (const map of [s.store, s.recent, s.downSince, s.outages]) {
      expect(map.has("gone")).toBe(false);
    }
  });

  it("sets a damaged database aside and starts a new one", async () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
    await fs.writeFile(path.join(dir, "status-history.db"), "not a database");
    await loadHistory();
    expect(warn).toHaveBeenCalledWith(
      "status history was damaged; starting a new one",
      expect.anything()
    );
    const files = await fs.readdir(dir);
    expect(files.some((f) => f.startsWith("status-history.db.damaged-"))).toBe(true);
    // …and the new one works.
    recordResults([{ id: "a", up: true, status: 200, ms: 10 }], Date.now());
    await flush();
    await reload();
    expect(getHistory(["a"]).apps[0].uptime.h1).toBe(100);
    warn.mockRestore();
  });
});

describe("history while the database is unavailable (#401)", () => {
  let warn: ReturnType<typeof vi.spyOn>;
  const reload = async () => {
    resetHistoryState();
    await loadHistory();
  };
  const pending = () => g.__ctrlcenterStatusHistory!.dirty;
  const up = (id: string) => ({ id, up: true, status: 200, ms: 10 });
  const down = (id: string) => ({ id, up: false, status: null, ms: 5000 });
  // Instants inside the current hour, so a count split across two buckets
  // can't hide a partial overwrite.
  const h = hourOf(Date.now()) * HOUR;

  beforeEach(async () => {
    await freshHistoryDir();
    warn = vi.spyOn(log, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    dbFault.open = null;
    dbFault.write = null;
    warn.mockRestore();
  });

  it("keeps the pending readings within the ring's window, and warns once an hour", async () => {
    await loadHistory();
    dbFault.write = new Error("database or disk is full");
    const ids = ["a", "b", "c"];
    const t0 = Date.now() - 24 * HOUR;
    // A day of one-minute ticks: 43,200 readings and 1,440 warnings before.
    for (let i = 0; i < 1440; i++) {
      const at = t0 + i * MIN;
      recordResults(ids.map(up), at);
      await flush(at);
    }
    expect(pending().readings.length).toBeLessThanOrEqual(ids.length * 91);
    expect(pending().readings.length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledTimes(24);
    expect(warn).toHaveBeenCalledWith("status history write failed", {
      reason: "database or disk is full",
    });
    // Once the disk frees up the next flush lands: every hour's count and
    // the last readings.
    dbFault.write = null;
    await flush(t0 + 1440 * MIN);
    expect(pending().readings).toHaveLength(0);
    await reload();
    const a = getHistory(["a"]).apps[0];
    expect(a.uptime.d1).toBe(100);
    expect(a.uptime.h1).toBe(100);
    expect(a.series.d1.every((b) => b.uptime === 100)).toBe(true);
  });

  it("loads the file once it opens, and writes an hour's count whole, not the count since boot", async () => {
    // Before the restart: 3 up, 1 down this hour.
    recordResults([up("a"), up("a"), up("a"), down("a")], h + MIN);
    await flush(h + MIN);
    // A restart finds the file unopenable (a lock, a volume not mounted yet).
    resetHistoryState();
    dbFault.open = new Error("database is locked");
    await loadHistory();
    expect(warn).toHaveBeenCalledWith("status history unavailable", {
      reason: "database is locked",
    });
    expect(getHistory(["a"]).apps[0].uptime.d1).toBeNull();
    // The poller records on in memory; nothing is written, and the retries
    // don't warn again within the hour.
    recordResults([up("a")], h + 2 * MIN);
    await flush(h + 2 * MIN);
    await flush(h + 3 * MIN);
    expect(warn).toHaveBeenCalledTimes(1);
    // The file opens: its history comes in under what was recorded meanwhile…
    dbFault.open = null;
    await loadHistory();
    expect(getHistory(["a"]).apps[0].uptime.d1).toBeCloseTo(80, 6);
    expect(getHistory(["a"]).apps[0].uptime.h1).toBeCloseTo(80, 6);
    // …and the next flush writes the hour whole. (1 up, 0 down overwrote 3/1 before.)
    await flush(h + 4 * MIN);
    await reload();
    expect(getHistory(["a"]).apps[0].uptime.d1).toBeCloseTo(80, 6);
    expect(getHistory(["a"]).apps[0].uptime.h1).toBeCloseTo(80, 6);
  });

  it("keeps the start of an outage that was open across the restart", async () => {
    recordResults([down("a")], h + MIN);
    await flush(h + MIN);
    resetHistoryState();
    dbFault.open = new Error("database is locked");
    await loadHistory();
    recordResults([down("a")], h + 2 * MIN); // still down at the first poll
    dbFault.open = null;
    await loadHistory();
    expect(getHistory(["a"]).apps[0].downSince).toBe(h + MIN);
    await flush(h + 3 * MIN);
    await reload();
    expect(getHistory(["a"]).apps[0].downSince).toBe(h + MIN);
  });

  it("closes an outage the file left open at the first poll that saw the app up", async () => {
    recordResults([down("b")], h + MIN);
    await flush(h + MIN);
    resetHistoryState();
    dbFault.open = new Error("database is locked");
    await loadHistory();
    recordResults([up("b")], h + 2 * MIN);
    dbFault.open = null;
    await loadHistory();
    expect(getHistory(["b"]).apps[0].downSince).toBeNull();
    expect(getAppDetail("b", "UTC", 5).outages).toEqual([
      { startMs: h + MIN, endMs: h + 2 * MIN, downMs: MIN, exact: true, recorded: true },
    ]);
    await flush(h + 3 * MIN);
    await reload();
    expect(getHistory(["b"]).apps[0].downSince).toBeNull();
    expect(getAppDetail("b", "UTC", 5).outages).toHaveLength(1);
  });

  // #474: with memory down again by the time the file opened, the merge
  // matched none of its cases and dropped the outage the file left open.
  const recorded = (app: string) =>
    getAppDetail(app, "UTC", 5)
      .outages.filter((o) => o.recorded)
      .map((o) => [o.startMs, o.endMs]);

  it("closes an outage the file left open when the app was up, then down again", async () => {
    recordResults([down("c")], h + MIN);
    await flush(h + MIN);
    resetHistoryState();
    dbFault.open = new Error("database is locked");
    await loadHistory();
    recordResults([up("c")], h + 2 * MIN);
    recordResults([down("c")], h + 3 * MIN);
    dbFault.open = null;
    await loadHistory();
    expect(getHistory(["c"]).apps[0].downSince).toBe(h + 3 * MIN);
    expect(recorded("c")).toEqual([[h + MIN, h + 2 * MIN]]);
    await flush(h + 4 * MIN);
    await reload();
    expect(getHistory(["c"]).apps[0].downSince).toBe(h + 3 * MIN);
    expect(recorded("c")).toEqual([[h + MIN, h + 2 * MIN]]);
  });

  it("joins an outage the file left open to the first one since, when the app has gone down again", async () => {
    recordResults([down("d")], h + MIN);
    await flush(h + MIN);
    resetHistoryState();
    dbFault.open = new Error("database is locked");
    await loadHistory();
    recordResults([down("d")], h + 2 * MIN); // still down at the first poll
    recordResults([up("d")], h + 3 * MIN);
    recordResults([down("d")], h + 4 * MIN);
    dbFault.open = null;
    await loadHistory();
    expect(getHistory(["d"]).apps[0].downSince).toBe(h + 4 * MIN);
    expect(recorded("d")).toEqual([[h + MIN, h + 3 * MIN]]);
    await flush(h + 5 * MIN);
    await reload();
    expect(getHistory(["d"]).apps[0].downSince).toBe(h + 4 * MIN);
    expect(recorded("d")).toEqual([[h + MIN, h + 3 * MIN]]);
  });
});

describe("history on a volume the app can't write to (#428)", () => {
  let dir: string;
  let warn: ReturnType<typeof vi.spyOn>;
  const reload = async () => {
    resetHistoryState();
    await loadHistory();
  };
  const pending = () => g.__ctrlcenterStatusHistory!.dirty;
  const up = (id: string) => ({ id, up: true, status: 200, ms: 10 });
  const down = (id: string) => ({ id, up: false, status: null, ms: 5000 });
  const h = hourOf(Date.now()) * HOUR;
  // root writes anywhere; the directory can't be made read-only for it.
  const asRoot = process.getuid?.() === 0;

  beforeEach(async () => {
    dir = await freshHistoryDir();
    warn = vi.spyOn(log, "warn").mockImplementation(() => {});
  });
  afterEach(async () => {
    warn.mockRestore();
    await fs.chmod(dir, 0o755);
  });

  it.skipIf(asRoot)(
    "loads the saved history, records on in memory, and writes once the volume can be written",
    async () => {
      // Before the restart: 3 up, 1 down this hour, closed cleanly — so no
      // WAL side files are left, and reading the file means creating them,
      // which the volume refuses.
      recordResults([up("a"), up("a"), up("a"), down("a")], h + MIN);
      await flush(h + MIN);
      resetHistoryState();
      await expect(fs.readdir(dir)).resolves.toEqual(["status-history.db"]);
      await fs.chmod(dir, 0o555);
      // The restart finds the volume read-only: the file's history shows.
      await loadHistory();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        "status history opened read-only; new readings stay in memory",
        { reason: expect.stringContaining("readonly") }
      );
      expect(getHistory(["a"]).apps[0].uptime.d1).toBeCloseTo(75, 6);
      expect(getHistory(["a"]).apps[0].downSince).toBe(h + MIN);
      // The poller records on; nothing is written, and the writable open's
      // retries warn once an hour.
      recordResults([up("a")], h + 2 * MIN);
      await flush(h + 2 * MIN);
      await flush(h + 3 * MIN);
      expect(pending().readings).toHaveLength(1);
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenLastCalledWith("status history write failed", {
        reason: expect.stringContaining("readonly"),
      });
      expect(getHistory(["a"]).apps[0].uptime.h1).toBeCloseTo(80, 6);
      expect(getHistory(["a"]).apps[0].downSince).toBeNull();
      // The volume becomes writable: the next flush lands, the hour whole —
      // the file's count and the run's, not the count since boot.
      await fs.chmod(dir, 0o755);
      await flush(h + 4 * MIN);
      expect(pending().readings).toHaveLength(0);
      await reload();
      expect(getHistory(["a"]).apps[0].uptime.d1).toBeCloseTo(80, 6);
      expect(getHistory(["a"]).apps[0].uptime.h1).toBeCloseTo(80, 6);
      expect(getAppDetail("a", "UTC", 5).outages).toEqual([
        { startMs: h + MIN, endMs: h + 2 * MIN, downMs: MIN, exact: true, recorded: true },
      ]);
    }
  );

  // #439: SQLite opened a 0444 file read-only without a word, every flush
  // reused that handle, and the side files it made kept the file's mode.
  it.skipIf(asRoot)(
    "takes a read-only file for one it can't write, and writes once it can",
    async () => {
      const file = path.join(dir, "status-history.db");
      recordResults([up("a"), up("a"), up("a"), down("a")], h + MIN);
      await flush(h + MIN);
      resetHistoryState();
      await fs.chmod(file, 0o444);
      await loadHistory();
      expect(warn).toHaveBeenCalledWith(
        "status history opened read-only; new readings stay in memory",
        { reason: expect.stringContaining("readonly") }
      );
      expect(getHistory(["a"]).apps[0].uptime.d1).toBeCloseTo(75, 6);
      // No side files made with the file's read-only mode.
      await expect(fs.readdir(dir)).resolves.toEqual(["status-history.db"]);
      recordResults([up("a")], h + 2 * MIN);
      await flush(h + 2 * MIN);
      expect(pending().readings).toHaveLength(1);
      expect(warn).toHaveBeenLastCalledWith("status history write failed", {
        reason: expect.stringContaining("readonly"),
      });
      // The file is made writable: the next flush opens it afresh and lands.
      await fs.chmod(file, 0o644);
      await flush(h + 3 * MIN);
      expect(pending().readings).toHaveLength(0);
      await reload();
      expect(getHistory(["a"]).apps[0].uptime.d1).toBeCloseTo(80, 6);
    }
  );

  it.skipIf(asRoot)(
    "writes again past side files an earlier read-only open left unwritable",
    async () => {
      const file = path.join(dir, "status-history.db");
      recordResults([up("a")], h + MIN);
      await flush(h + MIN);
      resetHistoryState();
      // What an earlier build's open of a 0444 file left behind.
      await fs.chmod(file, 0o444);
      const { DatabaseSync } = await import("node:sqlite");
      const before = new DatabaseSync(file);
      before.prepare("SELECT count(*) FROM buckets").get();
      before.close();
      expect((await fs.stat(`${file}-shm`)).mode & 0o777).toBe(0o444);
      await fs.chmod(file, 0o644);
      await loadHistory();
      recordResults([up("a")], h + 2 * MIN);
      await flush(h + 2 * MIN);
      expect(pending().readings).toHaveLength(0);
      expect(warn).not.toHaveBeenCalled();
      await reload();
      expect(getHistory(["a"]).apps[0].uptime.h1).toBe(100);
    }
  );

  it("leaves a newer build's file alone", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const newer = new DatabaseSync(path.join(dir, "status-history.db"));
    newer.exec("PRAGMA user_version = 2");
    newer.close();
    await loadHistory();
    expect(warn).toHaveBeenCalledWith("status history unavailable", {
      reason: "status history database is from a newer version (schema 2)",
    });
    expect(getHistory(["a"]).apps[0].uptime.d1).toBeNull();
  });
});

describe("getHistory day-scale strips (#401)", () => {
  beforeEach(freshHistoryDir);
  afterEach(() => vi.useRealTimers());

  const withData = (bars: { at: string; uptime: number | null }[]) =>
    bars.filter((b) => b.uptime !== null).map((b) => b.at);

  it("puts a reading under the visitor's calendar day, today being the last bar", async () => {
    await loadHistory();
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 9, 12, 8)); // 03:00 on Oct 12 in Chicago
    const at = Date.UTC(2026, 9, 12, 7, 30); // 02:30 on Oct 12 in Chicago
    recordResults([{ id: "a", up: false, status: null, ms: 5000 }], at);
    const h = getHistory(["a"], "America/Chicago").apps[0];
    // A rolling 24 h bar starting at 03:00 the day before read "Oct 11".
    expect(withData(h.series.d30)).toEqual(["2026-10-12"]);
    expect(h.series.d30.at(-1)?.at).toBe("2026-10-12");
    expect(h.series.d30[0].at).toBe("2026-09-13");
    // The 90d row strip's bars are three days each, labelled by their first.
    expect(withData(h.series.d90)).toEqual(["2026-10-10"]);
    // Another zone groups the same instant under its own date.
    expect(withData(getHistory(["a"], "Pacific/Honolulu").apps[0].series.d30)).toEqual([
      "2026-10-11",
    ]);
    // The detail page's 30d bars are thirds of a day from local midnight,
    // labelled by their start instant; its 90d bars are single days.
    const d = getAppDetail("a", "America/Chicago", 5);
    expect(withData(d.series.d30)).toEqual(["2026-10-12T05:00"]);
    expect(withData(d.series.d90)).toEqual(["2026-10-12"]);
  });
});

describe("extractOutages", () => {
  const HOUR = 3_600_000;
  const MIN = 60_000;
  // A quiet, data-carrying hour bucket (no downtime).
  const upHour = (hour: number): Bucket => ({
    hour, up: 12, down: 0, msCount: 12, msSum: 240, msMax: 40,
  });
  const downHour = (hour: number, down: number): Bucket => ({
    hour, up: 12 - down, down, msCount: 12 - down, msSum: 200, msMax: 40,
  });

  it("returns nothing for a clean history", () => {
    const now = 100 * HOUR;
    const buckets = [upHour(96), upHour(97), upHour(98)];
    const readings: Reading[] = [
      { t: now - 10 * MIN, up: true, ms: 20 },
      { t: now - 5 * MIN, up: true, ms: 22 },
    ];
    expect(extractOutages([], buckets, readings, null, now, 5)).toEqual([]);
  });

  it("derives a poll-exact completed outage from the recent ring", () => {
    const now = 100 * HOUR;
    const readings: Reading[] = [
      { t: now - 40 * MIN, up: true, ms: 20 },
      { t: now - 35 * MIN, up: false },
      { t: now - 30 * MIN, up: false },
      { t: now - 25 * MIN, up: true, ms: 21 },
      { t: now - 20 * MIN, up: true, ms: 20 },
    ];
    expect(extractOutages([], [], readings, null, now, 5)).toEqual([
      {
        startMs: now - 35 * MIN,
        endMs: now - 25 * MIN,
        downMs: 10 * MIN,
        exact: true,
      },
    ]);
  });

  it("represents the ongoing outage once, from the persisted downSince mark", () => {
    const now = 100 * HOUR;
    const downSince = now - 50 * MIN; // pre-dates the ring's oldest reading
    const readings: Reading[] = [
      { t: now - 30 * MIN, up: false },
      { t: now - 25 * MIN, up: false },
      { t: now - 20 * MIN, up: false },
    ];
    // The down readings inside the ongoing outage must not become a second row.
    expect(extractOutages([], [], readings, downSince, now, 5)).toEqual([
      { startMs: downSince, endMs: null, downMs: 50 * MIN, exact: true },
    ]);
  });

  it("falls back to the ring for an ongoing outage without a mark (old file)", () => {
    const now = 100 * HOUR;
    const readings: Reading[] = [
      { t: now - 20 * MIN, up: true, ms: 20 },
      { t: now - 15 * MIN, up: false },
      { t: now - 10 * MIN, up: false },
    ];
    expect(extractOutages([], [], readings, null, now, 5)).toEqual([
      { startMs: now - 15 * MIN, endMs: null, downMs: 15 * MIN, exact: true },
    ]);
  });

  it("derives hour-granular outages from old buckets, with estimated downtime", () => {
    const now = 200 * HOUR;
    // Downtime across two consecutive hours (3 + 6 down checks at 5min each),
    // then a clean hour, then one more bad hour.
    const buckets = [
      downHour(100, 3),
      downHour(101, 6),
      upHour(102),
      downHour(103, 2),
      upHour(104),
    ];
    expect(extractOutages([], buckets, [], null, now, 5)).toEqual([
      // Newest first.
      {
        startMs: 103 * HOUR,
        endMs: 104 * HOUR,
        downMs: 2 * 5 * MIN,
        exact: false,
      },
      {
        startMs: 100 * HOUR,
        endMs: 102 * HOUR,
        downMs: 9 * 5 * MIN,
        exact: false,
      },
    ]);
  });

  it("breaks a bucket run at an unwatched hour instead of bridging the gap", () => {
    const now = 200 * HOUR;
    // Hours 100 and 102 saw downtime; hour 101 has NO bucket (server off) — an
    // unwatched gap must not read as one long outage.
    const buckets = [downHour(100, 2), downHour(102, 2)];
    const out = extractOutages([], buckets, [], null, now, 5);
    expect(out).toHaveLength(2);
    expect(out[0].startMs).toBe(102 * HOUR);
    expect(out[1].startMs).toBe(100 * HOUR);
  });

  it("does not re-list bucket hours the ring already covers", () => {
    const now = 100 * HOUR + 30 * MIN;
    // The current hour's bucket recorded the same downtime the ring shows.
    const buckets = [downHour(100, 2)];
    const readings: Reading[] = [
      { t: 100 * HOUR + 5 * MIN, up: true, ms: 20 },
      { t: 100 * HOUR + 10 * MIN, up: false },
      { t: 100 * HOUR + 15 * MIN, up: false },
      { t: 100 * HOUR + 20 * MIN, up: true, ms: 21 },
    ];
    expect(extractOutages([], buckets, readings, null, now, 5)).toEqual([
      {
        startMs: 100 * HOUR + 10 * MIN,
        endMs: 100 * HOUR + 20 * MIN,
        downMs: 10 * MIN,
        exact: true,
      },
    ]);
  });

  it("merges one outage straddling the bucket/ring seam into a single entry", () => {
    const now = 101 * HOUR + 30 * MIN;
    // Bucket hour 100 ends at 101h; the ring starts at 101h with the SAME
    // outage still down, recovering at 101h+10m. Two runs, one real outage.
    const buckets = [downHour(100, 6)];
    const readings: Reading[] = [
      { t: 101 * HOUR, up: false },
      { t: 101 * HOUR + 5 * MIN, up: false },
      { t: 101 * HOUR + 10 * MIN, up: true, ms: 20 },
    ];
    const out = extractOutages([], buckets, readings, null, now, 5);
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual({
      startMs: 100 * HOUR,
      endMs: 101 * HOUR + 10 * MIN,
      downMs: 6 * 5 * MIN + 10 * MIN,
      exact: false, // one side is hour-granular, so the whole entry is
    });
  });

  it("caps the list and returns newest first", () => {
    const now = 500 * HOUR;
    // 25 isolated bad hours, separated by clean gaps.
    const buckets: Bucket[] = [];
    for (let i = 0; i < 25; i++) buckets.push(downHour(100 + i * 2, 1));
    const out = extractOutages([], buckets, [], null, now, 5);
    expect(out).toHaveLength(20);
    expect(out[0].startMs).toBe((100 + 24 * 2) * HOUR);
    expect(out[0].startMs).toBeGreaterThan(out[19].startMs);
  });

  it("lists a recorded outage exact at any age (#175)", () => {
    const now = 500 * HOUR;
    // Far older than the ring could ever hold; no other data at all.
    const recorded = [{ start: 100 * HOUR + 7 * MIN, end: 100 * HOUR + 23 * MIN }];
    expect(extractOutages(recorded, [], [], null, now, 5)).toEqual([
      {
        startMs: 100 * HOUR + 7 * MIN,
        endMs: 100 * HOUR + 23 * MIN,
        downMs: 16 * MIN,
        exact: true,
        recorded: true,
      },
    ]);
  });

  it("does not re-derive a recorded outage from its bucket tallies", () => {
    const now = 200 * HOUR;
    // The same outage exists as an exact record AND as hour-bucket down
    // tallies. The log must show one exact entry — not an approximate twin,
    // and not a merged entry with doubled downtime.
    const recorded = [{ start: 100 * HOUR + 10 * MIN, end: 100 * HOUR + 40 * MIN }];
    const buckets = [downHour(100, 6)];
    expect(extractOutages(recorded, buckets, [], null, now, 5)).toEqual([
      {
        startMs: 100 * HOUR + 10 * MIN,
        endMs: 100 * HOUR + 40 * MIN,
        downMs: 30 * MIN,
        exact: true,
        recorded: true,
      },
    ]);
  });

  it("does not re-derive a recorded outage still visible in the ring", () => {
    const now = 100 * HOUR;
    const recorded = [{ start: now - 35 * MIN, end: now - 25 * MIN }];
    const readings: Reading[] = [
      { t: now - 40 * MIN, up: true, ms: 20 },
      { t: now - 35 * MIN, up: false },
      { t: now - 30 * MIN, up: false },
      { t: now - 25 * MIN, up: true, ms: 21 },
    ];
    expect(extractOutages(recorded, [], readings, null, now, 5)).toEqual([
      {
        startMs: now - 35 * MIN,
        endMs: now - 25 * MIN,
        downMs: 10 * MIN,
        exact: true,
        recorded: true,
      },
    ]);
  });

  it("keeps the bucket fallback for spans before the first recorded outage", () => {
    const now = 300 * HOUR;
    // Pre-upgrade downtime (hour 100) has no record; an outage recorded later
    // must not suppress its reconstruction — only hours at/after itself.
    const recorded = [{ start: 200 * HOUR + 5 * MIN, end: 200 * HOUR + 15 * MIN }];
    const buckets = [downHour(100, 3), downHour(200, 2)];
    expect(extractOutages(recorded, buckets, [], null, now, 5)).toEqual([
      {
        startMs: 200 * HOUR + 5 * MIN,
        endMs: 200 * HOUR + 15 * MIN,
        downMs: 10 * MIN,
        exact: true,
        recorded: true,
      },
      {
        startMs: 100 * HOUR,
        endMs: 101 * HOUR,
        downMs: 3 * 5 * MIN,
        exact: false,
      },
    ]);
  });

  it("drops recorded outages older than the retention window", () => {
    const now = 100 * 24 * HOUR;
    const recorded = [
      { start: HOUR, end: 2 * HOUR }, // ended ~100 days before `now`
      { start: 99 * 24 * HOUR, end: 99 * 24 * HOUR + 10 * MIN },
    ];
    const out = extractOutages(recorded, [], [], null, now, 5);
    expect(out).toHaveLength(1);
    expect(out[0].startMs).toBe(99 * 24 * HOUR);
  });

  it("carries the incident note on a recorded entry (#176)", () => {
    const now = 200 * HOUR;
    const recorded = [
      { start: 100 * HOUR, end: 100 * HOUR + 10 * MIN, note: "ISP fault" },
      { start: 150 * HOUR, end: 150 * HOUR + 5 * MIN },
    ];
    const out = extractOutages(recorded, [], [], null, now, 5);
    expect(out[0].note).toBeUndefined(); // newest first, no note set
    expect(out[1].note).toBe("ISP fault");
  });

  it("keeps recorded outages separate even within the poll hold (#176)", () => {
    const now = 200 * HOUR;
    // Two real outages one poll apart. The seam merge must not fold them into
    // one row: each carries its own identity (startMs) for its note.
    const recorded = [
      { start: 100 * HOUR, end: 100 * HOUR + 5 * MIN, note: "first" },
      { start: 100 * HOUR + 10 * MIN, end: 100 * HOUR + 15 * MIN, note: "second" },
    ];
    const out = extractOutages(recorded, [], [], null, now, 5);
    expect(out).toHaveLength(2);
    expect(out.map((o) => o.note)).toEqual(["second", "first"]);
  });
});

describe("setOutageNote (#176)", () => {
  beforeEach(resetHistoryState);

  const recordOutage = (id: string, t0: number) => {
    recordResults([{ id, up: false, status: 503, ms: 5000 }], t0);
    recordResults([{ id, up: true, status: 200, ms: 100 }], t0 + 5 * MIN);
  };

  it("sets, replaces, and clears the note on a recorded outage", () => {
    const t0 = Date.now() - 30 * MIN;
    recordOutage("n", t0);
    expect(setOutageNote("n", t0, "power outage")).toBe(true);
    expect(getAppDetail("n", "UTC", 5).outages[0].note).toBe("power outage");
    expect(setOutageNote("n", t0, "ISP fault")).toBe(true);
    expect(getAppDetail("n", "UTC", 5).outages[0].note).toBe("ISP fault");
    expect(setOutageNote("n", t0, "")).toBe(true);
    expect(getAppDetail("n", "UTC", 5).outages[0].note).toBeUndefined();
  });

  it("returns false when no record anchors the start instant", () => {
    const t0 = Date.now() - 30 * MIN;
    recordOutage("n", t0);
    expect(setOutageNote("n", t0 + 1, "off by one")).toBe(false);
    expect(setOutageNote("other", t0, "wrong app")).toBe(false);
    expect(getAppDetail("n", "UTC", 5).outages[0].note).toBeUndefined();
  });
});

describe("getAppDetail", () => {
  beforeEach(freshHistoryDir);

  it("returns detail-resolution series plus the outage log", async () => {
    await loadHistory();
    const now = Date.now();
    recordResults([{ id: "a", up: true, status: 200, ms: 30 }], now - 10 * 60_000);
    recordResults([{ id: "a", up: false, status: null, ms: 5000 }], now - 5 * 60_000);
    recordResults([{ id: "a", up: true, status: 200, ms: 32 }], now - 60_000);
    const detail = getAppDetail("a", "UTC", 5);
    expect(detail.id).toBe("a");
    expect(detail.series.h1).toHaveLength(90);
    expect(detail.series.d90).toHaveLength(90);
    expect(detail.outages).toHaveLength(1);
    expect(detail.outages[0]).toMatchObject({
      startMs: now - 5 * 60_000,
      endMs: now - 60_000,
      exact: true,
    });
    expect(detail.downSince).toBeNull();
  });
});

// #666: why an outage's check got no answer, from its first failed check that
// said, kept with the open outage and then with its record.
describe("an outage's reason (#666)", () => {
  beforeEach(async () => {
    await freshHistoryDir();
  });
  const down = (reason?: string) => ({ id: "nas", up: false, status: null, ms: 5000, ...(reason ? { reason } : {}) });
  const reload = async () => {
    resetHistoryState();
    await loadHistory();
  };

  it("keeps the first reason with the open outage, then with its record", () => {
    const t0 = Date.now() - 30 * MIN;
    recordResults([down()], t0);
    recordResults([down("Name not found")], t0 + 5 * MIN);
    recordResults([down("Connection refused")], t0 + 10 * MIN);
    expect(getAppDetail("nas", "UTC", 5).outages[0]).toMatchObject({ endMs: null, reason: "Name not found" });
    recordResults([{ id: "nas", up: true, status: 200, ms: 100 }], t0 + 15 * MIN);
    expect(getAppDetail("nas", "UTC", 5).outages).toEqual([
      { startMs: t0, endMs: t0 + 15 * MIN, downMs: 15 * MIN, exact: true, recorded: true, reason: "Name not found" },
    ]);
  });

  it("gives an outage whose check got an HTTP code that code (#1343)", () => {
    const t0 = Date.now() - 30 * MIN;
    recordResults([{ id: "web", up: false, status: 503, ms: 40 }], t0);
    recordResults([{ id: "web", up: true, status: 200, ms: 40 }], t0 + 5 * MIN);
    expect(getAppDetail("web", "UTC", 5).outages[0].reason).toBe("HTTP 503");
  });

  it("keeps it across a restart, open and recorded", async () => {
    const t0 = Date.now() - 30 * MIN;
    recordResults([down("Certificate not trusted")], t0);
    await flush();
    await reload();
    expect(getAppDetail("nas", "UTC", 5).outages[0]).toMatchObject({ endMs: null, reason: "Certificate not trusted" });
    recordResults([{ id: "nas", up: true, status: 200, ms: 100 }], t0 + 5 * MIN);
    await flush();
    await reload();
    expect(getAppDetail("nas", "UTC", 5).outages[0]).toMatchObject({ endMs: t0 + 5 * MIN, reason: "Certificate not trusted" });
  });

  it("adds the column to a database from an older build, whose outages have none", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const dir = path.dirname(process.env.CONFIG_PATH!);
    const old = new DatabaseSync(path.join(dir, "status-history.db"));
    old.exec(`
      CREATE TABLE buckets (app TEXT NOT NULL, hour INTEGER NOT NULL, up INTEGER NOT NULL,
        down INTEGER NOT NULL, ms_count INTEGER NOT NULL, ms_sum INTEGER NOT NULL,
        ms_max INTEGER NOT NULL, maint INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (app, hour)) WITHOUT ROWID;
      CREATE TABLE readings (app TEXT NOT NULL, t INTEGER NOT NULL, up INTEGER NOT NULL, ms INTEGER, maint INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE down_since (app TEXT PRIMARY KEY, since INTEGER NOT NULL);
      CREATE TABLE outages (app TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, note TEXT);
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO meta VALUES ('legacyImport', 'none');
      PRAGMA user_version = 1;
    `);
    const t0 = Date.now() - 2 * HOUR;
    old.prepare("INSERT INTO outages VALUES (?, ?, ?, NULL)").run("nas", t0, t0 + 10 * MIN);
    old.close();
    await loadHistory();
    expect(getAppDetail("nas", "UTC", 5).outages[0]).toMatchObject({ startMs: t0, recorded: true });
    expect(getAppDetail("nas", "UTC", 5).outages[0].reason).toBeUndefined();
    recordResults([down("Timed out after 5s")], Date.now());
    await flush();
    await reload();
    expect(getAppDetail("nas", "UTC", 5).outages.find((o) => o.endMs === null)?.reason).toBe("Timed out after 5s");
  });
});
