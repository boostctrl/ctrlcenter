import { describe, it, expect } from "vitest";
import { isCalendarDate, isValidTimeZone, hourIn, shortDate, timeString, withZone, zoneName, zoneTag } from "./datetime";

describe("isValidTimeZone", () => {
  it("accepts real IANA zones", () => {
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("America/Chicago")).toBe(true);
    expect(isValidTimeZone("Europe/London")).toBe(true);
  });

  it("rejects typos and junk", () => {
    expect(isValidTimeZone("America/Chicagoo")).toBe(false);
    expect(isValidTimeZone("Not/AZone")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });
});

describe("timezone helpers degrade instead of throwing", () => {
  // A hand-edited config or stale localStorage can carry an invalid zone, which
  // would otherwise throw a RangeError and crash SSR / the client clock.
  const noon = new Date("2026-06-25T12:00:00Z");

  it("does not throw on an invalid zone and falls back to UTC", () => {
    expect(() => hourIn(noon, "America/Chicagoo")).not.toThrow();
    expect(() => shortDate(noon, "Not/AZone")).not.toThrow();
    expect(() => timeString(noon, "garbage")).not.toThrow();
    // UTC noon → hour 12, regardless of the bad input zone.
    expect(hourIn(noon, "America/Chicagoo")).toBe(12);
  });

  it("still honors a valid zone", () => {
    // UTC noon is 07:00 in America/Chicago (CDT, UTC-5) on this date.
    expect(hourIn(noon, "America/Chicago")).toBe(7);
  });
});

describe("isCalendarDate (#390)", () => {
  it("accepts a real YYYY-MM-DD day, including a leap day and padding spaces", () => {
    for (const d of ["2026-01-01", "2026-12-31", "2028-02-29", "2000-02-29", " 2026-10-15 "]) {
      expect(isCalendarDate(d)).toBe(true);
    }
  });

  it("rejects a date shaped right that doesn't exist, and anything else", () => {
    for (const d of ["2026-13-01", "2026-00-10", "2026-12-32", "2026-02-29", "1900-02-29", "2026-04-31", "2026-1-01", "20261001", "", "soon"]) {
      expect(isCalendarDate(d)).toBe(false);
    }
  });
});

describe("a time's zone, named where it isn't the site's (#747)", () => {
  it("names a zone by its city, else UTC or its offset", () => {
    expect(zoneName("Europe/Berlin")).toBe("Berlin");
    expect(zoneName("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
    expect(zoneName("Asia/Kolkata")).toBe("Kolkata");
    // A zone with no city in its id takes Intl's, where its ICU has one,
    // else its offset: ICU versions differ on this one.
    expect(["New York", "GMT-5"]).toContain(zoneName("EST5EDT"));
    expect(zoneName("UTC")).toBe("UTC");
    expect(zoneName("Etc/UTC")).toBe("UTC");
    // Etc/GMT+5 is five hours behind.
    expect(zoneName("Etc/GMT+5")).toBe("GMT-5");
    expect(zoneName("Not/AZone")).toBe("UTC");
  });

  it("names the viewer's zone only where it isn't the site's", () => {
    expect(zoneTag("Europe/Berlin", "America/Chicago")).toBe("Berlin");
    expect(zoneTag("America/Chicago", "America/Chicago")).toBe("");
    // Two spellings of one zone are the same zone.
    expect(zoneTag("US/Central", "America/Chicago")).toBe("");
    expect(zoneTag("Etc/UTC", "UTC")).toBe("");
    // Nothing to name: no zone, or one that can't be read.
    expect(zoneTag("", "America/Chicago")).toBe("");
    expect(zoneTag("Not/AZone", "America/Chicago")).toBe("");
  });

  it("puts the name after the time", () => {
    expect(withZone("9:00 PM", "Berlin")).toBe("9:00 PM Berlin");
    expect(withZone("9:00 PM", "")).toBe("9:00 PM");
    expect(withZone("9:00 PM", undefined)).toBe("9:00 PM");
    expect(withZone("", "Berlin")).toBe("");
  });
});
