import { describe, it, expect } from "vitest";
import { clock, dayName } from "./time";

// The integration pages' days and times, in the viewer's zone (#752).
const now = Date.parse("2026-07-10T20:00:00Z"); // Fri 3 PM Chicago, Sat 5 AM Tokyo

describe("dayName", () => {
  it("names the day by the zone given", () => {
    const at = Date.parse("2026-07-11T06:00:00Z"); // Sat 1 AM Chicago, Sat 3 PM Tokyo
    expect(dayName(at, now, "America/Chicago")).toBe("Tomorrow");
    expect(dayName(at, now, "Asia/Tokyo")).toBe("Today");
    // Within the week, a weekday; past it, the date, both in the zone.
    expect(dayName(Date.parse("2026-07-14T03:00:00Z"), now, "America/Chicago")).toBe("Monday");
    expect(dayName(Date.parse("2026-07-14T03:00:00Z"), now, "Asia/Tokyo")).toBe("Tuesday");
    expect(dayName(Date.parse("2026-07-20T03:00:00Z"), now, "America/Chicago")).toBe("Jul 19");
    // Beside its date (#1487).
    expect(dayName(Date.parse("2026-07-20T03:00:00Z"), now, "America/Chicago", true)).toBe("Sunday");
  });
});

describe("clock", () => {
  it("gives the time in the zone, with its name when it has one", () => {
    const at = Date.parse("2026-07-11T02:00:00Z");
    expect(clock(at, "America/Chicago")).toBe("9:00 PM");
    expect(clock(at, "Europe/Berlin", "Berlin")).toBe("4:00 AM Berlin");
  });
});
