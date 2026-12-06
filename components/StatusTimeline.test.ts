import { describe, it, expect } from "vitest";
import { downDuration, relativeTime, timeUntil } from "./StatusTimeline";

const NOW = Date.UTC(2026, 11, 6, 18, 0, 0);
const ago = (ms: number) => NOW - ms;

describe("relativeTime", () => {
  it("counts whole units, as an outage's length does (#771)", () => {
    expect(relativeTime(ago(2000), NOW)).toBe("just now");
    expect(relativeTime(ago(42_000), NOW)).toBe("42s ago");
    // 3m 50s: rounding said "4m ago" beside an outage "for 3m" that began
    // before the check.
    expect(relativeTime(ago(230_000), NOW)).toBe("3m ago");
    expect(downDuration(ago(235_000), NOW)).toBe("3m");
    expect(relativeTime(ago(2 * 3600_000 + 59 * 60_000), NOW)).toBe("2h ago");
    expect(relativeTime(ago(3 * 86_400_000 + 20 * 3600_000), NOW)).toBe("3d ago");
  });

  it("reads a server's time a little ahead of the clock as just now", () => {
    expect(relativeTime(NOW + 7000, NOW)).toBe("just now");
  });
});

describe("timeUntil", () => {
  it("says how long until a time to come, where it said 'just now'", () => {
    expect(timeUntil(NOW + 2 * 86_400_000 + 3600_000, NOW)).toBe("in 2d");
    expect(timeUntil(NOW + 90 * 60_000, NOW)).toBe("in 1h");
    expect(timeUntil(NOW + 1000, NOW)).toBe("now");
  });
});
