import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { StatusAnnouncement } from "@/lib/schema";

// The status page's announcements, in the visitor's own zone, named where
// it isn't the site's (#747).
const locale = vi.hoisted(() => ({ value: { timezone: "America/Chicago", zoneTag: "" } }));
vi.mock("./PrefsProvider", () => ({ useLocalePrefs: () => locale.value }));

const { default: StatusAnnouncements } = await import("./StatusAnnouncements");
const { instantLabel } = await import("./StatusTimeline");

const NOW = Date.parse("2026-07-10T12:00:00Z");
const windowed: StatusAnnouncement = {
  id: "a",
  kind: "maintenance",
  title: "NAS firmware",
  body: "",
  startsAt: "2026-07-11T13:00:00Z",
  endsAt: "2026-07-11T15:00:00Z",
  apps: [],
};

beforeEach(() => vi.useFakeTimers({ now: NOW, toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

describe("StatusAnnouncements", () => {
  it("words a window in the visitor's zone, with no name in the site's own", () => {
    render(<StatusAnnouncements announcements={[windowed]} />);
    expect(screen.getByText("Sat, Jul 11, 8:00 – 10:00 AM")).toBeTruthy();
  });

  it("names the visitor's zone where it isn't the site's", () => {
    locale.value = { timezone: "Europe/Berlin", zoneTag: "Berlin" };
    render(<StatusAnnouncements announcements={[windowed]} />);
    expect(screen.getByText("Sat, Jul 11, 3:00 – 5:00 PM Berlin")).toBeTruthy();
    locale.value = { timezone: "America/Chicago", zoneTag: "" };
  });
});

describe("instantLabel", () => {
  it("names the zone after the time where it's given one (#747)", () => {
    const at = Date.parse("2026-07-04T22:04:00Z");
    expect(instantLabel(at, "America/Chicago")).toBe("Jul 4, 5:04 PM");
    expect(instantLabel(at, "Europe/Berlin", "Berlin")).toBe("Jul 5, 12:04 AM Berlin");
    // An unreadable zone reads as UTC, as before.
    expect(instantLabel(at, "Not/AZone")).toBe("Jul 4, 10:04 PM");
  });
});
