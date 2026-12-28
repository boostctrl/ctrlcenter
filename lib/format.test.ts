import { describe, expect, it } from "vitest";
import { formatBytes, formatDecimalBytes, formatSpeed } from "./format";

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
  });
});
