import { describe, expect, it } from "vitest";
import { formatBytes, formatDecimalBytes, formatDuration, formatSince, formatSpeed, formatUnraidSize, formatUnraidUse, momentOf, sizesWhole } from "./format";

// #1134: sizes counted in 1,024s had GB's and TB's names, so an 18 TB disk
// read 16 TB, and a 1 TB one 931 GB.
describe("a size", () => {
  it("counted in 1,024s has their names", () => {
    expect([0, 1023, 1024, 1536, 16 * 1024 ** 3, 18e12, 1e12].map(formatBytes)).toEqual(["0 B", "1023 B", "1.0 KiB", "1.5 KiB", "16 GiB", "16 TiB", "931 GiB"]);
    expect(formatBytes(1024 ** 3 - 1)).toBe("1.0 GiB");
    expect(formatSpeed(1.2 * 1024 ** 2)).toBe("1.2 MiB/s");
  });

  it("counted in 1,000s reads as it's sold", () => {
    expect([0, 999, 1000, 18e12, 1e12, 4.4e12].map(formatDecimalBytes)).toEqual(["0 B", "999 B", "1.0 KB", "18 TB", "1.0 TB", "4.4 TB"]);
    // A pool a little short of 1 TB.
    expect(formatDecimalBytes(999.7e9)).toBe("1.0 TB");
    expect([9.94e12, 9.96e12].map(formatDecimalBytes)).toEqual(["9.9 TB", "10 TB"]);
  });
  // #1484: as Unraid's own pages have it, checked against the web UI's code.
  it("of an Unraid's disk is Unraid's own", () => {
    expect([8001563222016, 18000207937536, 22.4e12, 1.5e12, 500107862016, 1000204886016, 0].map(formatUnraidSize)).toEqual([
      "8 TB", "18 TB", "22.4 TB", "1.5 TB", "500 GB", "1 TB", "0 B",
    ]);
    expect([14.8e12, 15.02e12, 8.231e12, 8.001e12, 4.4e12, 420.4e9, 999.7e9].map(formatUnraidUse)).toEqual([
      "14.8 TB", "15.0 TB", "8.23 TB", "8 TB", "4.40 TB", "420 GB", "1 TB",
    ]);
  });
  it("stays with its unit where its line ends", () => {
    expect(sizesWhole("48 GiB this session · 18 TiB in all")).toBe("48\u00a0GiB this session · 18\u00a0TiB in all");
    expect(sizesWhole("187 MB/s · 512 B, 3 Backups")).toBe("187\u00a0MB/s · 512\u00a0B, 3 Backups");
  });
});

// #1166: when something last happened, as a service gives it.
describe("a moment", () => {
  const NOW = Date.UTC(2026, 11, 30, 12);
  const MIN = 60_000;
  const DAY = 86_400_000;

  it("is an ISO date and time, or seconds, milliseconds or microseconds since 1970", () => {
    const at = Date.UTC(2026, 11, 30, 9, 15);
    for (const v of ["2026-12-30T09:15:00Z", "2026-12-30T10:15:00.000000000+01:00", "2026-12-30 09:15:00", "2026-12-30T09:15", at, at / 1000, String(at / 1000), at * 1000, String(at * 1000)]) {
      expect(momentOf(v), String(v)).toBe(at);
    }
    expect(momentOf("2026-12-30")).toBe(Date.UTC(2026, 11, 30));
  });

  it("isn't what never happened, or what isn't one", () => {
    for (const v of ["0001-01-01T00:00:00Z", 0, "0", "", null, undefined, true, "yesterday", "2026-13-40", "Backup 2026-12-30", {}, Infinity, 9e18]) {
      expect(momentOf(v), String(v)).toBeNull();
    }
  });

  it("reads as how long ago it was, or how long until it", () => {
    const ago = (ms: number) => formatSince(NOW - ms, NOW);
    expect([0, 30_000, -30_000, 5 * MIN, 3.9 * 60 * MIN, 25 * 60 * MIN, 59 * DAY, 75 * DAY, 800 * DAY].map(ago)).toEqual(["just now", "just now", "just now", "5m ago", "3h ago", "1d ago", "59d ago", "2mo ago", "2y ago"]);
    expect([-3 * 60 * MIN, -9 * DAY].map(ago)).toEqual(["in 3h", "in 9d"]);
  });
});

describe("a duration", () => {
  it("says its two largest parts", () => {
    expect([0, 45, 720, 4800, 7200, 86_400, 273_600].map(formatDuration)).toEqual(["0s", "45s", "12m", "1h 20m", "2h", "1d", "3d 4h"]);
  });
});
