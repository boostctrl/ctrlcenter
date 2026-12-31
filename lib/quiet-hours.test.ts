import { describe, it, expect } from "vitest";
import { quietEnd, quietKindOf, quietUntil, quietWindowLabel } from "./quiet-hours";
import { alertChannelSchema, quietHoursSchema, type QuietHours } from "./schema";

// #541: a channel's daily quiet window, by the site's wall clock.

const quiet = (over: Partial<QuietHours> = {}): QuietHours => quietHoursSchema.parse({ enabled: true, ...over });
const utc = (iso: string) => Date.parse(`${iso}Z`);
const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString());

describe("quietHoursSchema", () => {
  it("is off until switched on, from 23:00 to 07:00, holding warnings and inbound webhooks", () => {
    expect(quietHoursSchema.parse({})).toEqual({ enabled: false, start: "23:00", end: "07:00", hold: ["warnings", "webhooks"], drop: false });
    // A channel saved before quiet hours existed reads the same.
    expect(alertChannelSchema.parse({ id: "c", type: "webhook" }).quiet.enabled).toBe(false);
  });

  it("reads a broken value as its default rather than losing the channel", () => {
    const ch = alertChannelSchema.parse({
      id: "c",
      type: "webhook",
      quiet: { enabled: "yes", start: "25:00", end: "7am", hold: ["everything"], drop: 1 },
    });
    expect(ch.quiet).toEqual({ enabled: false, start: "23:00", end: "07:00", hold: ["warnings", "webhooks"], drop: false });
  });
});

describe("quietEnd", () => {
  it("is null outside the window and while it is off", () => {
    expect(quietEnd(quiet(), utc("2026-06-10T12:00:00"), "UTC")).toBeNull();
    expect(quietEnd(quiet({ enabled: false }), utc("2026-06-10T23:30:00"), "UTC")).toBeNull();
  });

  it("runs past midnight when it ends before it starts", () => {
    // Late evening: it ends the next morning.
    expect(iso(quietEnd(quiet(), utc("2026-06-10T23:30:20"), "UTC"))).toBe("2026-06-11T07:00:00.000Z");
    // After midnight: the same morning.
    expect(iso(quietEnd(quiet(), utc("2026-06-11T03:15:00"), "UTC"))).toBe("2026-06-11T07:00:00.000Z");
  });

  it("takes the start as inside and the end as not", () => {
    expect(iso(quietEnd(quiet(), utc("2026-06-10T23:00:00"), "UTC"))).toBe("2026-06-11T07:00:00.000Z");
    expect(quietEnd(quiet(), utc("2026-06-10T22:59:59"), "UTC")).toBeNull();
    expect(iso(quietEnd(quiet(), utc("2026-06-11T06:59:59"), "UTC"))).toBe("2026-06-11T07:00:00.000Z");
    expect(quietEnd(quiet(), utc("2026-06-11T07:00:00"), "UTC")).toBeNull();
  });

  it("takes a window inside one day", () => {
    const nap = quiet({ start: "13:00", end: "14:30" });
    expect(iso(quietEnd(nap, utc("2026-06-10T13:10:00"), "UTC"))).toBe("2026-06-10T14:30:00.000Z");
    expect(quietEnd(nap, utc("2026-06-10T14:30:00"), "UTC")).toBeNull();
    expect(quietEnd(nap, utc("2026-06-10T23:30:00"), "UTC")).toBeNull();
  });

  it("goes by the site's wall clock, not the server's", () => {
    // 23:30 in New York (EDT) is 03:30 UTC; 07:00 there is 11:00 UTC.
    expect(iso(quietEnd(quiet(), utc("2026-06-11T03:30:00"), "America/New_York"))).toBe("2026-06-11T11:00:00.000Z");
    // Noon UTC is 08:00 in New York: past the window.
    expect(quietEnd(quiet(), utc("2026-06-11T12:00:00"), "America/New_York")).toBeNull();
    // An unknown zone reads as UTC.
    expect(iso(quietEnd(quiet(), utc("2026-06-10T23:30:00"), "Mars/Olympus"))).toBe("2026-06-11T07:00:00.000Z");
  });

  it("ends when the wall clock says so through a clock change", () => {
    // Spring forward in New York, 2026-03-08: 02:00 becomes 03:00, so the
    // night is seven hours long. 23:30 EST is 04:30 UTC; 07:00 EDT is 11:00.
    expect(iso(quietEnd(quiet(), utc("2026-03-08T04:30:00"), "America/New_York"))).toBe("2026-03-08T11:00:00.000Z");
    // Fall back, 2026-11-01: the night is nine hours. 23:30 EDT is 03:30
    // UTC; 07:00 EST is 12:00.
    expect(iso(quietEnd(quiet(), utc("2026-11-01T03:30:00"), "America/New_York"))).toBe("2026-11-01T12:00:00.000Z");
  });

  it("is no window at all with no length, or with a time that isn't one", () => {
    expect(quietEnd(quiet({ start: "07:00", end: "07:00" }), utc("2026-06-10T07:00:00"), "UTC")).toBeNull();
    expect(quietEnd({ ...quiet(), start: "late" }, utc("2026-06-10T23:30:00"), "UTC")).toBeNull();
  });
});

describe("quietUntil", () => {
  const ch = { quiet: quiet() };
  const night = utc("2026-06-10T23:30:00");

  it("holds the kinds the window names, and lets the rest by", () => {
    expect(iso(quietUntil(ch, "webhooks", night, "UTC"))).toBe("2026-06-11T07:00:00.000Z");
    expect(iso(quietUntil(ch, "warnings", night, "UTC"))).toBe("2026-06-11T07:00:00.000Z");
    // An outage and a security notice go through unless chosen.
    expect(quietUntil(ch, "outages", night, "UTC")).toBeNull();
    expect(quietUntil(ch, "security", night, "UTC")).toBeNull();
    expect(iso(quietUntil({ quiet: quiet({ hold: ["outages"] }) }, "outages", night, "UTC"))).toBe("2026-06-11T07:00:00.000Z");
  });

  it("pairs an outage with its recovery, and a warning with its clearing", () => {
    expect(quietKindOf({ type: "down" })).toBe("outages");
    expect(quietKindOf({ type: "up" })).toBe("outages");
    expect(quietKindOf({ type: "warning" })).toBe("warnings");
    expect(quietKindOf({ type: "cleared" })).toBe("warnings");
    // A power cut's, which says it is one (#1419).
    expect(quietKindOf({ type: "warning", quiet: "outages" })).toBe("outages");
    expect(quietKindOf({ type: "cleared", quiet: "outages" })).toBe("outages");
  });

  it("words the window as the app tells a time of day", () => {
    expect(quietWindowLabel(quiet())).toBe("11:00 PM–7:00 AM");
    expect(quietWindowLabel(quiet({ start: "00:30", end: "12:05" }))).toBe("12:30 AM–12:05 PM");
  });
});
