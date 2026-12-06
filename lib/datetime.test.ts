import { describe, it, expect } from "vitest";
import { daysBetween, isCalendarDate, isValidTimeZone, hourIn, shortDate, timeString, weekdayBefore, withZone, zoneName, zoneTag } from "./datetime";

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

// #752: the integration pages' days were the browser's.
describe("daysBetween", () => {
  const at = (iso: string) => Date.parse(iso);
  it("counts calendar days in the zone given, not the runtime's", () => {
    // Friday 3 PM in Chicago is Saturday 5 AM in Tokyo; the other instant is
    // Friday 11 PM in Chicago, Saturday 1 PM in Tokyo.
    const now = at("2026-07-10T20:00:00Z");
    expect(daysBetween(now, at("2026-07-11T04:00:00Z"), "America/Chicago")).toBe(0);
    expect(daysBetween(now, at("2026-07-11T06:00:00Z"), "America/Chicago")).toBe(1);
    expect(daysBetween(now, at("2026-07-11T06:00:00Z"), "Asia/Tokyo")).toBe(0);
    expect(daysBetween(now, at("2026-07-09T20:00:00Z"), "Asia/Tokyo")).toBe(-1);
  });

  it("stays whole across a daylight-saving change", () => {
    // Chicago springs forward on March 8, 2026: that day has 23 hours, so
    // 24 hours before 12:30 AM on the 9th is 11:30 PM on the 7th.
    expect(daysBetween(at("2026-03-09T05:30:00Z"), at("2026-03-08T05:30:00Z"), "America/Chicago")).toBe(-2);
    expect(daysBetween(at("2026-03-09T05:30:00Z"), at("2026-03-08T12:00:00Z"), "America/Chicago")).toBe(-1);
    expect(daysBetween(at("2026-03-07T12:00:00Z"), at("2026-03-09T12:00:00Z"), "America/Chicago")).toBe(2);
  });

  it("reads an unknown zone as UTC", () => {
    expect(daysBetween(at("2026-07-10T23:00:00Z"), at("2026-07-11T01:00:00Z"), "Not/AZone")).toBe(1);
  });
});

describe("weekdayBefore", () => {
  it("names the day so many before the zone's today", () => {
    // Saturday in Tokyo, still Friday in Chicago.
    const now = Date.parse("2026-07-10T20:00:00Z");
    expect(weekdayBefore(now, 1, "Asia/Tokyo")).toBe("Fri");
    expect(weekdayBefore(now, 1, "America/Chicago")).toBe("Thu");
    // A day after Chicago's 23-hour one is still a day after.
    expect(weekdayBefore(Date.parse("2026-03-09T05:30:00Z"), 1, "America/Chicago")).toBe("Sun");
  });
});
