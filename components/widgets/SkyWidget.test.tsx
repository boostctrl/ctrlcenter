import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import SkyWidget from "./SkyWidget";
import type { SkyPart } from "@/lib/schema";
import type { SkyData } from "@/lib/sky";

const prefs = vi.hoisted(() => ({ timezone: "America/New_York", location: { isDefault: true } }));
vi.mock("../PrefsProvider", () => ({ useLocalePrefs: () => prefs }));
vi.mock("../SiteHref", () => ({ SiteLink: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));

const NOW = Date.parse("2026-12-22T19:30:00Z");
const day = (iso: string): [number, number] => [Date.parse(`${iso}T12:23:00Z`), Date.parse(`${iso}T21:50:00Z`)];
const SKY: SkyData = {
  place: "Washington",
  placeZone: "America/New_York",
  southern: false,
  sun: { "2026-12-22": day("2026-12-22"), "2026-12-23": day("2026-12-23") },
  moon: { "2026-12-22": [3, 97], "2026-12-23": [4, 100] },
  moons: [
    { name: "Full moon", at: Date.parse("2026-12-24T01:28:00Z") },
    { name: "New moon", at: Date.parse("2027-01-07T20:24:00Z") },
  ],
  holidays: [
    { date: "2026-12-25", name: "Christmas Day" },
    { date: "2027-01-01", name: "New Year's Day" },
    { date: "2027-01-18", name: "Martin Luther King Jr. Day" },
    { date: "2027-02-15", name: "Presidents' Day" },
  ],
};
const show = (over: Partial<Parameters<typeof SkyWidget>[0]> = {}) =>
  render(<SkyWidget sky={SKY} parts={["sun", "moon", "holidays"]} title="" initialNow={new Date(NOW).toISOString()} {...over} />);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  prefs.timezone = "America/New_York";
  prefs.location = { isDefault: true };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("SkyWidget", () => {
  it("has the sun's times, the day's length, the moon and three holidays", () => {
    show();
    expect(screen.getByRole("heading", { name: "Sun, moon & holidays" })).toBeTruthy();
    expect(screen.getByText("Sunrise").nextSibling?.textContent).toBe("7:23 AM");
    expect(screen.getByText("Sunset").nextSibling?.textContent).toBe("4:50 PM");
    expect(screen.getByText("9 h 27 min of daylight")).toBeTruthy();
    expect(screen.getByText("Washington")).toBeTruthy();
    expect(screen.getByRole("link", { name: "View calendar" }).getAttribute("href")).toBe("/calendar");
    expect(screen.getByText(/^Waxing gibbous/).textContent).toBe("Waxing gibbous, 97% lit");
    expect(screen.getByText("Full moon tomorrow")).toBeTruthy();
    const rows = within(screen.getByRole("list", { name: "Public holidays" })).getAllByRole("listitem").filter((r) => !r.className.startsWith("hidden"));
    expect(rows.map((r) => r.textContent)).toEqual(["Christmas DayFri, Dec 25in 3 days", "New Year's DayFri, Jan 1in 10 days", "Martin Luther King Jr. DayMon, Jan 18in 27 days"]);
  });

  // The fourth to the sixth wait for a height there's room for them at, by how
  // the card is laid out (#1261).
  it("has more holidays for a card made taller", () => {
    const more = (parts: SkyPart[]) => {
      show({ parts });
      const waiting = screen.getAllByRole("listitem").filter((r) => r.classList.contains("hidden"));
      const words = waiting.map((r) => [r.textContent, r.className.match(/min-height:[\d.]+rem/g)]);
      cleanup();
      return words;
    };
    expect(more(["sun", "moon", "holidays"])).toEqual([["Presidents' DayMon, Feb 15in 55 days", ["min-height:12.5rem", "min-height:23.5rem"]]]);
    expect(more(["holidays"])).toEqual([["Presidents' DayMon, Feb 15in 55 days", ["min-height:12.5rem"]]]);
  });

  it("goes by the reader's day and the place's clock, which it names", () => {
    prefs.timezone = "Asia/Tokyo";
    show();
    // Already tomorrow there: the full moon's own day, so the next is the new one.
    expect(screen.getByText(/^Full moon/).textContent).toBe("Full moon, 100% lit");
    expect(screen.getByText("New moon on Thu, Jan 7")).toBeTruthy();
    expect(screen.getByText("Sunrise").nextSibling?.textContent).toBe("7:23 AM");
    expect(screen.getByText("Washington, New York time")).toBeTruthy();
    expect(screen.getByText("in 2 days")).toBeTruthy();
  });

  // The weather above it said Berlin, and these times nothing.
  it("says it's the site's location to someone with their own, where that has no name", () => {
    show({ sky: { ...SKY, place: "" } });
    expect(screen.queryByText(/location/)).toBeNull();
    cleanup();
    prefs.location = { isDefault: false };
    show({ sky: { ...SKY, place: "" } });
    expect(screen.getByText("The site's location")).toBeTruthy();
    cleanup();
    show();
    expect(screen.getByText("Washington")).toBeTruthy();
  });

  it("has only what it's set to, under a heading that says so, or its own", () => {
    show({ parts: ["holidays"] });
    expect(screen.getByRole("heading", { name: "Holidays" })).toBeTruthy();
    expect(screen.queryByText("Sunrise")).toBeNull();
    cleanup();
    show({ sky: { ...SKY, holidays: [] } });
    expect(screen.getByRole("heading", { name: "Sun & moon" })).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    cleanup();
    show({ title: "Outside" });
    expect(screen.getByRole("heading", { name: "Outside" })).toBeTruthy();
    cleanup();
    show({ showTitle: false });
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("says when the sun doesn't rise", () => {
    show({ sky: { ...SKY, sun: { "2026-12-22": "down" } } });
    expect(screen.getByText("The sun doesn't rise")).toBeTruthy();
    expect(screen.queryByText("Sunrise")).toBeNull();
  });
});
