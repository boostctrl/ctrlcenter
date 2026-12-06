import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { AmbientData } from "@/lib/ambient";
import type { AppStatus } from "@/lib/status";
import type { AppItem } from "@/lib/schema";

// A kiosk's ambient view (#649): the board read from across a room.

const prefs = vi.hoisted(() => ({ favorites: ["plex", "gone", "nas"] }));
vi.mock("./PrefsProvider", () => ({
  useLocalePrefs: () => ({
    timezone: "America/Chicago",
    location: { latitude: 41.9, longitude: -87.6, label: "Chicago, Illinois, US" },
    units: "imperial",
  }),
  useFavorites: () => ({ favorites: prefs.favorites }),
}));
const statuses = vi.hoisted(() => ({ map: new Map<string, AppStatus>(), incidents: [] as string[] }));
vi.mock("./StatusProvider", () => ({ useStatuses: () => statuses.map, useActiveIncidents: () => statuses.incidents }));
vi.mock("./usePolling", () => ({ usePolling: () => {} }));
vi.mock("./Icon", () => ({ default: () => null }));

const { default: Ambient } = await import("./Ambient");

// Saturday, December 5, 2026, 10:00 AM in Chicago.
const NOW = Date.parse("2026-12-05T16:00:00Z");
const app = (id: string, name: string): AppItem => ({ id, name, url: `https://${id}.lan`, icon: id }) as AppItem;
const APPS = [app("plex", "Plex"), app("nas", "Old NAS"), app("ha", "Home Assistant"), app("pihole", "Pi-hole")];
const up: AppStatus = { up: true, status: 200, ms: 5 };
const down: AppStatus = { up: false, status: null, ms: 0 };

const data = (over: Partial<AmbientData> = {}): AmbientData => ({
  now: NOW,
  weather: true,
  initialWeather: { temperature: 71.6, humidity: 40, code: 0, isDay: true },
  status: true,
  events: [
    { summary: "Lunch", start: Date.parse("2026-12-05T18:00:00Z"), allDay: false },
    { summary: "Recital", start: Date.parse("2026-12-06T21:00:00Z"), allDay: false },
    // 6:00 PM on Sunday the 13th in Chicago, the 14th in UTC.
    { summary: "Party", start: Date.parse("2026-12-14T00:00:00Z"), allDay: false },
  ],
  countdowns: [{ label: "Domain renewal", date: "2026-12-12" }],
  favorites: true,
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  statuses.map = new Map([
    ["plex", up],
    ["nas", down],
    ["ha", up],
    ["pihole", up],
  ]);
});
afterEach(() => vi.useRealTimers());

describe("Ambient", () => {
  it("shows the time and date large, in the visitor's zone", () => {
    render(<Ambient data={data()} apps={APPS} />);
    expect(screen.getByText("10:00")).toBeTruthy();
    expect(screen.getByText("AM")).toBeTruthy();
    expect(screen.getByText("Saturday, December 5")).toBeTruthy();
  });

  it("shows the weather for the visitor's place", () => {
    render(<Ambient data={data()} apps={APPS} />);
    expect(screen.getByText("72°F")).toBeTruthy();
    expect(screen.getByText("Clear · Chicago, Illinois, US")).toBeTruthy();
  });

  it("shows status as a ring, with what's down named", () => {
    render(<Ambient data={data()} apps={APPS} />);
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByText("of 4 up")).toBeTruthy();
    expect(screen.getByText("Old NAS is down")).toBeTruthy();
    statuses.map.set("plex", down);
    render(<Ambient data={data()} apps={APPS} />);
    expect(screen.getByText("Multiple services down")).toBeTruthy();
    expect(screen.getByText("Plex and Old NAS")).toBeTruthy();
  });

  // #767: an incident in force is the ring's headline while nothing is down.
  it("names an incident in force when nothing shown is down", () => {
    statuses.map = new Map([["plex", { up: true, status: 200, ms: 5 }]]);
    statuses.incidents = ["Old NAS is offline"];
    try {
      render(<Ambient data={data()} apps={APPS} />);
      expect(screen.getByText("Old NAS is offline")).toBeTruthy();
    } finally {
      statuses.incidents = [];
    }
  });

  it("shows nothing for status before the first answer", () => {
    statuses.map = new Map();
    render(<Ambient data={data()} apps={APPS} />);
    expect(screen.queryByText(/^of \d+ up$/)).toBeNull();
  });

  it("lists this week by day, and what's coming up", () => {
    render(<Ambient data={data()} apps={APPS} />);
    const week = screen.getByRole("region", { name: "This week" });
    expect(within(week).getByText("Today")).toBeTruthy();
    expect(within(week).getByText("Lunch")).toBeTruthy();
    expect(within(week).getByText("12:00 PM")).toBeTruthy();
    expect(within(week).getByText("Tomorrow")).toBeTruthy();
    expect(within(week).queryByText("Party")).toBeNull();
    const coming = screen.getByRole("region", { name: "Coming up" });
    const rows = within(coming).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toEqual(["Domain renewalIn 7 days · Sat, Dec 12", "PartyIn 8 days · Sun, Dec 13"]);
  });

  it("says when the week is clear, and leaves out what the board doesn't have", () => {
    render(<Ambient data={data({ events: [], countdowns: [], weather: false, status: false, favorites: false })} apps={APPS} />);
    expect(screen.getByText("Nothing on the calendar this week.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Coming up" })).toBeNull();
    expect(screen.queryByText(/°F/)).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Favorites" })).toBeNull();
  });

  it("has no calendar panels on a board without a calendar or countdowns", () => {
    render(<Ambient data={data({ events: null, countdowns: [] })} apps={APPS} />);
    expect(screen.queryByRole("region", { name: "This week" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Coming up" })).toBeNull();
  });

  it("shows the rows that fit the screen, and counts the rest", () => {
    // A list's box ends at 100px; its rows end 40px apart.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      }
    );
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const list = this.closest("ul.overflow-hidden");
      if (this === list) return { bottom: 100 } as DOMRect;
      if (list && this.hasAttribute("data-fit")) return { bottom: 40 * ([...list.querySelectorAll("[data-fit]")].indexOf(this) + 1) } as DOMRect;
      return { bottom: 0 } as DOMRect;
    });
    try {
      const at = (iso: string, summary: string) => ({ summary, start: Date.parse(iso), allDay: false });
      const events = [
        at("2026-12-05T18:00:00Z", "Lunch"),
        at("2026-12-05T23:00:00Z", "Dinner"),
        at("2026-12-06T15:00:00Z", "Brunch"),
        at("2026-12-06T21:00:00Z", "Recital"),
      ];
      render(<Ambient data={data({ events, countdowns: [] })} apps={APPS} />);
      const week = screen.getByRole("region", { name: "This week" });
      expect(within(week).getByText("Dinner").closest("li")?.className).not.toMatch(/invisible/);
      // Tomorrow's first event doesn't fit, so neither does its day.
      expect(within(week).getByText("Brunch").closest("li")?.className).toMatch(/invisible/);
      expect(within(week).getByText("Tomorrow").closest("p")?.className).toMatch(/invisible/);
      expect(within(week).getByText("2 more later this week")).toBeTruthy();
    } finally {
      rect.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("shows the favorites pinned on this tablet, large, in pin order", () => {
    render(<Ambient data={data()} apps={APPS} />);
    const nav = screen.getByRole("navigation", { name: "Favorites" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Plex", "https://plex.lan"],
      ["Old NAS", "https://nas.lan"],
    ]);
  });

  it("shows no favorites when none are pinned", () => {
    prefs.favorites = [];
    render(<Ambient data={data()} apps={APPS} />);
    expect(screen.queryByRole("navigation", { name: "Favorites" })).toBeNull();
    prefs.favorites = ["plex", "gone", "nas"];
  });
});
