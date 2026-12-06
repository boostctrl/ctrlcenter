import { describe, it, expect } from "vitest";
import { isoToZoneInput, zoneInputToIso } from "./datetime";

// A window's times in the admin's own zone, not this browser's (#747).
describe("the announcement form's times", () => {
  it("shows an instant as the wall-clock time in the zone", () => {
    expect(isoToZoneInput("2030-01-15T20:00:00.000Z", "Europe/Berlin")).toBe("2030-01-15T21:00");
    expect(isoToZoneInput("2030-01-15T20:00:00.000Z", "America/Chicago")).toBe("2030-01-15T14:00");
    // Midnight is the start of the day.
    expect(isoToZoneInput("2030-01-15T23:00:00.000Z", "Europe/Berlin")).toBe("2030-01-16T00:00");
  });

  it("reads a wall-clock time in the zone back as the same instant", () => {
    expect(zoneInputToIso("2030-01-15T21:00", "Europe/Berlin")).toBe("2030-01-15T20:00:00.000Z");
    for (const iso of ["2030-07-04T17:30:00.000Z", "2030-01-15T20:00:00.000Z"])
      for (const tz of ["Europe/Berlin", "America/Chicago", "Asia/Kolkata", "UTC"])
        expect(zoneInputToIso(isoToZoneInput(iso, tz), tz)).toBe(iso);
  });

  it("reads a time in a spring-forward gap as the hour after", () => {
    // 2:30 AM on March 10, 2030 doesn't happen in Chicago.
    expect(zoneInputToIso("2030-03-10T02:30", "America/Chicago")).toBe("2030-03-10T08:30:00.000Z");
  });

  it("leaves an empty or unreadable value empty, and reads a bad zone as UTC", () => {
    expect(isoToZoneInput("", "Europe/Berlin")).toBe("");
    expect(isoToZoneInput("next tuesday", "Europe/Berlin")).toBe("");
    expect(zoneInputToIso("", "Europe/Berlin")).toBe("");
    expect(zoneInputToIso("2030-01-15T21:00", "Not/AZone")).toBe("2030-01-15T21:00:00.000Z");
  });
});
