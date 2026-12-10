import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { AmbientData } from "@/lib/ambient";
import type { AppStatus } from "@/lib/status";
import type { AppItem } from "@/lib/schema";

// A kiosk's ambient view (#649, #847): the board read from across a room.

const prefs = vi.hoisted(() => ({ favorites: ["plex", "gone", "nas"], loaded: true }));
vi.mock("./PrefsProvider", () => ({
  useLocalePrefs: () => ({
    timezone: "America/Chicago",
    location: { latitude: 41.9, longitude: -87.6, label: "Chicago, Illinois, US" },
    units: "imperial",
  }),
  useFavorites: () => ({ favorites: prefs.favorites, loaded: prefs.loaded }),
}));
const statuses = vi.hoisted(() => ({ map: new Map<string, AppStatus>(), incidents: [] as string[] }));
vi.mock("./StatusProvider", () => ({ useStatuses: () => statuses.map, useActiveIncidents: () => statuses.incidents }));
vi.mock("./usePolling", () => ({ usePolling: () => {} }));
vi.mock("./Icon", () => ({ default: () => null }));

const { default: Ambient } = await import("./Ambient");
const { TICK_MS, HOLD_MS, pageAt, weekCrowded } = await import("./ambient/turns");

// Saturday, December 5, 2026, 10:00 AM in Chicago.
const NOW = Date.parse("2026-12-05T16:00:00Z");
const app = (id: string, name: string): AppItem => ({ id, name, url: `https://${id}.lan`, icon: id }) as AppItem;
const APPS = [app("plex", "Plex"), app("nas", "Old NAS"), app("ha", "Home Assistant"), app("pihole", "Pi-hole")];
const up: AppStatus = { up: true, status: 200, ms: 5 };
const down: AppStatus = { up: false, status: null, ms: 0 };
const FORECAST = {
  current: { temperature: 71.6, humidity: 40, code: 0, isDay: true },
  // The week from today, a degree warmer each day.
  daily: Array.from({ length: 7 }, (_, i) => ({ date: `2026-12-${String(5 + i).padStart(2, "0")}`, code: i === 1 ? 61 : 3, max: 58.4 + i, min: 41 + i })),
};

const data = (over: Partial<AmbientData> = {}): AmbientData => ({
  now: NOW,
  weather: true,
  initialForecast: FORECAST,
  status: true,
  events: [
    { summary: "Lunch", start: Date.parse("2026-12-05T18:00:00Z"), allDay: false },
    { summary: "Recital", start: Date.parse("2026-12-06T21:00:00Z"), allDay: false },
    // 6:00 PM on Sunday the 13th in Chicago, the 14th in UTC.
    { summary: "Party", start: Date.parse("2026-12-14T00:00:00Z"), allDay: false },
  ],
  troubles: [],
  countdowns: [{ label: "Domain renewal", date: "2026-12-12" }],
  clocks: [],
  panels: [{ kind: "comingUp", id: "ambient.coming-up" }],
  favorites: true,
  ...over,
});
const bare = (over: Partial<AmbientData> = {}) =>
  data({ weather: false, initialForecast: null, status: false, events: null, countdowns: [], panels: [], favorites: false, ...over });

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

  // #883: arriving after the page, the ring pushed everything under it
  // down. Its place is kept, and it says nothing until it knows.
  it("keeps the ring's place before the first answer, and says nothing in it", () => {
    statuses.map = new Map();
    const { unmount } = render(<Ambient data={data()} apps={APPS} />);
    const ring = document.querySelector("[data-ambient-ring]")!;
    expect(ring.getAttribute("data-ambient-ring")).toBe("waiting");
    expect(screen.queryByText(/^of \d+ up$/)).toBeNull();
    expect(screen.queryByText(/operational|is down/)).toBeNull();
    unmount();
    // No ring, and no place for one, on a board without status.
    render(<Ambient data={data({ status: false })} apps={APPS} />);
    expect(document.querySelector("[data-ambient-ring]")).toBeNull();
  });

  it("keeps the ring's words to two lines, whatever they say", () => {
    statuses.map.set("plex", down);
    statuses.map.set("ha", down);
    render(<Ambient data={data()} apps={APPS} />);
    const words = screen.getByText("Multiple services down");
    // One line each, where the names take the second.
    expect(words.className).toContain("truncate");
    expect(screen.getByText("Plex, Old NAS and Home Assistant").className).toContain("truncate");
  });

  it("keeps the weather's place while the reading is on its way, unseen and unsaid", () => {
    const { unmount } = render(<Ambient data={data({ initialForecast: null })} apps={APPS} />);
    const place = document.querySelector("[data-ambient-weather]")!;
    expect(place.getAttribute("data-ambient-weather")).toBe("waiting");
    expect(place.getAttribute("aria-hidden")).toBe("true");
    expect(place.className).toContain("invisible");
    unmount();
    render(<Ambient data={data()} apps={APPS} />);
    expect(document.querySelector("[data-ambient-weather]")!.getAttribute("data-ambient-weather")).toBe("known");
  });

  // #883: under the date, they pushed the world clocks out of line.
  it("says what can't be read in a line of its own, outside the clock's block", () => {
    const clocks = [{ label: "London", timeZone: "Europe/London" }];
    render(<Ambient data={bare({ clocks, troubles: ["Can't read the calendar", "Can't read World news"] })} apps={APPS} />);
    const said = [...document.querySelectorAll("[data-ambient-trouble]")];
    expect(said.map((li) => li.textContent)).toEqual(["!Can't read the calendar", "!Can't read World news"]);
    const list = said[0].parentElement!;
    expect(list.tagName).toBe("UL");
    expect(said[1].parentElement).toBe(list);
    // Neither the date nor the world clocks share a box with them.
    expect(list.contains(screen.getByText("Saturday, December 5"))).toBe(false);
    expect(screen.getByText("Saturday, December 5").parentElement!.contains(list)).toBe(false);
    expect(list.contains(screen.getByRole("list", { name: "World clocks" }))).toBe(false);
  });
});

describe("Ambient: the week as seven days (#847)", () => {
  const days = () => within(screen.getByRole("region", { name: "The week ahead" })).getAllByRole("listitem").filter((li) => li.hasAttribute("data-day"));

  it("gives each day its forecast and its events, and lists later ones as coming up", () => {
    render(<Ambient data={data()} apps={APPS} />);
    expect(days()).toHaveLength(7);
    const [today, tomorrow, monday] = days();
    expect(within(today).getByText("Today")).toBeTruthy();
    expect(within(today).getByText("Lunch")).toBeTruthy();
    expect(within(today).getByText("12 PM")).toBeTruthy();
    expect(today.textContent).toContain("58°");
    expect(today.textContent).toContain("41°");
    expect(within(tomorrow).getByText("Tomorrow")).toBeTruthy();
    expect(within(tomorrow).getByText("Recital")).toBeTruthy();
    // Said to a screen reader, drawn as a picture.
    expect(within(tomorrow).getByText("Rain, high")).toBeTruthy();
    // A day with nothing on is still a day of weather.
    expect(within(monday).getByText("Monday")).toBeTruthy();
    expect(monday.textContent).toContain("60°");
    expect(within(monday).queryByRole("list")).toBeNull();
    expect(screen.queryByText("Party", { selector: "[data-day] *" })).toBeNull();
    const coming = screen.getByRole("region", { name: "Coming up" });
    const rows = within(coming).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toEqual(["Domain renewalIn 7 days · Sat, Dec 12", "PartyIn 8 days · Sun, Dec 13"]);
  });

  it("is a week of weather when nothing is on, not an empty box", () => {
    render(<Ambient data={data({ events: [], countdowns: [] })} apps={APPS} />);
    expect(days()).toHaveLength(7);
    for (const day of days()) expect(day.textContent).toMatch(/\d+°/);
    expect(screen.queryByText(/Nothing on/)).toBeNull();
    expect(screen.queryByRole("region", { name: "Coming up" })).toBeNull();
  });

  it("says a quiet week in a line under the date when there's no weather either, with no card", () => {
    render(<Ambient data={bare({ events: [] })} apps={APPS} />);
    expect(screen.getByText("Nothing on this week")).toBeTruthy();
    expect(screen.queryByRole("region")).toBeNull();
    expect(document.querySelector(".glass-card")).toBeNull();
  });

  it("says when the calendar can't be read, in place of nothing on", () => {
    render(<Ambient data={bare({ troubles: ["Can't read the calendar"] })} apps={APPS} />);
    expect(screen.getByText("Can't read the calendar")).toBeTruthy();
    expect(screen.queryByText(/Nothing on/)).toBeNull();
    expect(document.querySelector(".glass-card")).toBeNull();
    // With the weather, the week is still drawn, and it still says so.
    render(<Ambient data={data({ events: null, countdowns: [], troubles: ["Can't read the calendar"] })} apps={APPS} />);
    expect(screen.getByRole("region", { name: "The week ahead" })).toBeTruthy();
    expect(screen.getAllByText("Can't read the calendar")).toHaveLength(2);
  });

  it("doesn't call a week quiet when one of its calendars couldn't be read, and does when only a feed couldn't", () => {
    render(<Ambient data={bare({ events: [], eventsUnsure: true, troubles: ["Can't read one of the calendars"] })} apps={APPS} />);
    expect(screen.getByText("Can't read one of the calendars")).toBeTruthy();
    expect(screen.queryByText(/Nothing on/)).toBeNull();
    render(<Ambient data={bare({ events: [], troubles: ["Can't read Local news"] })} apps={APPS} />);
    expect(screen.getByText("Can't read Local news")).toBeTruthy();
    expect(screen.getByText("Nothing on this week")).toBeTruthy();
  });

  it("has no week on a board without a calendar or the weather", () => {
    render(<Ambient data={bare()} apps={APPS} />);
    expect(screen.queryByRole("region", { name: "The week ahead" })).toBeNull();
    expect(screen.queryByText(/Nothing on/)).toBeNull();
  });

  // #892: it listed what fitted and counted the rest, "2 more", for ever.
  it("lists as many of a day's events as fit at a time, and turns pages through the rest", () => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: NOW });
    // Each event a day lists at a time is 40px of the week's height; its
    // box is 100px.
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
      const lists = [...this.querySelectorAll("[data-day] ul")];
      return 40 * Math.max(0, ...lists.map((ul) => ul.children.length));
    });
    const client = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
    try {
      const at = (iso: string, summary: string) => ({ summary, start: Date.parse(iso), allDay: false });
      const events = [
        at("2026-12-05T18:00:00Z", "Lunch"),
        at("2026-12-05T19:00:00Z", "Walk"),
        at("2026-12-05T21:00:00Z", "Tea"),
        at("2026-12-05T23:00:00Z", "Dinner"),
        at("2026-12-06T15:00:00Z", "Brunch"),
      ];
      render(<Ambient data={data({ events, countdowns: [] })} apps={APPS} />);
      const [today, tomorrow] = days();
      const names = (list: Element) => [...list.querySelectorAll("[data-event]")].map((li) => li.lastChild?.textContent);
      const on = () => today.querySelector('[data-week-page="on"]')!;
      // Two fit: four are two pages of two, every one of them still in the
      // page for a screen reader.
      expect([...today.querySelectorAll("[data-week-page]")].map(names)).toEqual([
        ["Lunch", "Walk"],
        ["Tea", "Dinner"],
      ]);
      expect(names(on())).toEqual(["Lunch", "Walk"]);
      // Which of them are on show is said, for the eye.
      const count = today.querySelector("[data-week-count]")!;
      expect(count.textContent).toBe("1–2 of 4");
      expect(count.getAttribute("aria-hidden")).toBe("true");
      expect(within(today).queryByText(/more/)).toBeNull();
      // A day that fits has no pages, and says nothing of them.
      expect(within(tomorrow).getByText("Brunch")).toBeTruthy();
      expect(tomorrow.querySelector("[data-week-page], [data-week-count]")).toBeNull();
      // They turn by themselves, round and round, and can be held.
      expect(screen.getByRole("button", { name: "Hold what's on show" })).toBeTruthy();
      act(() => void vi.advanceTimersByTime(TICK_MS));
      expect(names(on())).toEqual(["Tea", "Dinner"]);
      expect(today.querySelector("[data-week-count]")!.textContent).toBe("3–4 of 4");
      act(() => void vi.advanceTimersByTime(TICK_MS));
      expect(names(on())).toEqual(["Lunch", "Walk"]);
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  // #883: a busy week showed one event a day and "9 more" with room to spare.
  it("gives up a long name's lines before it gives up an event", () => {
    // An event is 20px for each line its name may run to; the box is 100px.
    const lines = (name: Element) => (name.className.includes("line-clamp-3") ? 3 : name.className.includes("line-clamp-2") ? 2 : 1);
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
      const days = [...this.querySelectorAll("[data-day]")];
      return Math.max(0, ...days.map((day) => [...day.querySelectorAll("[data-event]")].reduce((sum, e) => sum + 20 * lines(e.lastElementChild!), 0)));
    });
    const client = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
    try {
      const at = (iso: string, summary: string) => ({ summary, start: Date.parse(iso), allDay: false });
      const events = [at("2026-12-05T18:00:00Z", "Lunch"), at("2026-12-05T19:00:00Z", "Walk"), at("2026-12-05T21:00:00Z", "Tea")];
      const { unmount } = render(<Ambient data={data({ events: events.slice(0, 2), countdowns: [] })} apps={APPS} />);
      // Two events at three lines each don't fit; at two lines they do.
      expect(within(days()[0]).getAllByRole("listitem").map((li) => li.lastChild?.textContent)).toEqual(["Lunch", "Walk"]);
      expect(screen.getByText("Lunch").className).toContain("wall-tall:line-clamp-2");
      expect(within(days()[0]).queryByText(/more/)).toBeNull();
      unmount();
      // Three: a line each, and still all of them.
      render(<Ambient data={data({ events, countdowns: [] })} apps={APPS} />);
      expect(within(days()[0]).getAllByRole("listitem").map((li) => li.lastChild?.textContent)).toEqual(["Lunch", "Walk", "Tea"]);
      expect(screen.getByText("Tea").className).toContain("wall-tall:line-clamp-1");
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it("sets a week with the stage to itself larger, unless it only fits at its ordinary size", () => {
    const larger = (el: Element) => el.className.includes("2.8vmin");
    // It overflows at the larger size alone.
    let tight = false;
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
      return tight && larger(this) ? 200 : 50;
    });
    const client = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
    try {
      const alone = bare({ weather: true, initialForecast: FORECAST, events: [{ summary: "Lunch", start: Date.parse("2026-12-05T18:00:00Z"), allDay: false }] });
      const list = () => document.querySelector("[data-ambient-week] > ul")!;
      const { unmount } = render(<Ambient data={alone} apps={APPS} />);
      expect(larger(list())).toBe(true);
      unmount();
      tight = true;
      render(<Ambient data={alone} apps={APPS} />);
      expect(larger(list())).toBe(false);
      // Its events are all still there, their names on as many lines.
      expect(screen.getByText("Lunch").className).toContain("wall-tall:line-clamp-3");
      unmount();
      // Sharing the stage, it's never the larger size.
      tight = false;
      render(<Ambient data={data()} apps={APPS} />);
      expect(larger(list())).toBe(false);
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });
});

describe("Ambient: the rest of the board (#847)", () => {
  it("shows a feed's headlines with their source and age", () => {
    const panel = {
      kind: "news" as const,
      id: "news",
      title: "Local news",
      items: [
        { title: "Riverside park reopens", source: "The Courier", at: NOW - 3 * 3_600_000 },
        { title: "Snow expected by Thursday", at: NOW - 26 * 3_600_000 },
        { title: "Library extends its hours", at: null },
      ],
    };
    render(<Ambient data={bare({ panels: [panel] })} apps={APPS} />);
    const news = screen.getByRole("region", { name: "Local news" });
    expect(within(news).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Riverside park reopensThe Courier · 3 hours ago",
      "Snow expected by ThursdayYesterday",
      "Library extends its hours",
    ]);
    // To read, not to press.
    expect(within(news).queryByRole("link")).toBeNull();
  });

  it("shows a note as a card, its links as words", () => {
    const note = { kind: "note" as const, id: "rules", title: "House rules", content: "## This week\n- Rotate the drive on **Friday**\n- See [the wiki](https://wiki.lan)\n\nBay 3 is ours." };
    render(<Ambient data={bare({ panels: [note] })} apps={APPS} />);
    const card = screen.getByRole("region", { name: "House rules" });
    expect(within(card).getByRole("heading", { name: "This week", level: 3 })).toBeTruthy();
    expect(within(card).getByText("Friday").tagName).toBe("STRONG");
    expect(within(card).getByText(/the wiki/)).toBeTruthy();
    expect(within(card).queryByRole("link")).toBeNull();
    expect(within(card).getByText("Bay 3 is ours.")).toBeTruthy();
  });

  it("shows integrations, API cards and system stats as large numbers with their name", () => {
    const numbers = {
      kind: "numbers" as const,
      id: "ambient.numbers",
      items: [
        { name: "Sonarr", value: "6", unit: "upcoming", detail: "6 upcoming" },
        { name: "Power", value: "412", unit: "W", detail: "Now" },
        { name: "Sonarr 4K", value: "!", unit: "offline", detail: "Can’t reach", tone: "critical" as const },
      ],
    };
    render(<Ambient data={bare({ panels: [numbers] })} apps={APPS} />);
    const rows = within(screen.getByRole("region", { name: "Numbers" })).getAllByRole("listitem");
    // The name first for a screen reader, then its number, a space before
    // its unit (#883: it heard "6upcoming").
    expect(rows.map((li) => li.textContent)).toEqual(["Sonarr6 upcoming6 upcoming", "PowerNow412 W", "Sonarr 4KCan’t reach! offline"]);
    expect(within(rows[2]).getByText("!").parentElement!.className).toMatch(/text-status-down/);
    // Nothing of either is cut for the other (#892: "20 this …").
    for (const row of rows) expect(row.className.split(" ")).toContain("flex-wrap");
  });

  it("puts the world clocks beside the clock, with the day where it isn't today's", () => {
    const clocks = [
      { label: "London", timeZone: "Europe/London" },
      { label: "Tokyo", timeZone: "Asia/Tokyo" },
    ];
    render(<Ambient data={bare({ clocks })} apps={APPS} />);
    const rows = within(screen.getByRole("list", { name: "World clocks" })).getAllByRole("listitem");
    expect(rows.map((li) => li.textContent?.replace(/\s+/g, " "))).toEqual(["London4:00 PM", "Tokyo1:00 AMSun"]);
  });

  // #883: six, in two columns, took the clock's row and sent the weather
  // and the ring to a second.
  it("stands six world clocks one under another on a tablet on its side, and in threes upright", () => {
    const zones = ["Europe/London", "Asia/Tokyo", "Australia/Sydney", "America/Los_Angeles", "Europe/Berlin", "Asia/Kolkata"];
    render(<Ambient data={bare({ clocks: zones.map((timeZone) => ({ label: timeZone, timeZone })) })} apps={APPS} />);
    const list = screen.getByRole("list", { name: "World clocks" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(6);
    expect(list.className.split(" ")).toEqual(expect.arrayContaining(["grid-flow-col", "grid-rows-3", "wall-wide:grid-rows-6"]));
  });

  it("leaves out the coming up panel when nothing is", () => {
    render(<Ambient data={bare({ events: [], panels: [{ kind: "comingUp", id: "ambient.coming-up" }] })} apps={APPS} />);
    expect(screen.queryByRole("region", { name: "Coming up" })).toBeNull();
  });

  // #892: the week looked quiet until a slow calendar answered, and then
  // everything under it moved.
  it("says a calendar is still being read, in the week and in Coming up, and keeps their places", () => {
    const waiting = bare({ eventsPending: true, panels: [{ kind: "comingUp", id: "ambient.coming-up" }] });
    const { unmount } = render(<Ambient data={waiting} apps={APPS} />);
    const week = screen.getByRole("region", { name: "The week ahead" });
    expect(within(week).getByText("Reading the calendar…")).toBeTruthy();
    expect(within(week).getAllByRole("listitem").filter((li) => li.hasAttribute("data-day"))).toHaveLength(7);
    expect(within(screen.getByRole("region", { name: "Coming up" })).getByText("Reading the calendar…")).toBeTruthy();
    expect(screen.queryByText(/Nothing on/)).toBeNull();
    unmount();
    // Once it has answered with nothing, the week is quiet and says so.
    render(<Ambient data={bare({ events: [], panels: [{ kind: "comingUp", id: "ambient.coming-up" }] })} apps={APPS} />);
    expect(screen.queryByText("Reading the calendar…")).toBeNull();
    expect(screen.getByText("Nothing on this week")).toBeTruthy();
  });

  it("keeps a feed's panel while it's still being read", () => {
    render(<Ambient data={bare({ panels: [{ kind: "news", id: "late", title: "Late news", items: [], pending: true }] })} apps={APPS} />);
    expect(within(screen.getByRole("region", { name: "Late news" })).getByText("Reading the news…")).toBeTruthy();
  });

  it("tells a screen reader apart two cards that share a title", () => {
    const note = (id: string, content: string) => ({ kind: "note" as const, id, title: "Notes", content });
    render(<Ambient data={bare({ panels: [note("a", "Bins on Monday."), note("b", "Bay 3 is ours.")] })} apps={APPS} />);
    expect(within(screen.getByRole("region", { name: "Notes" })).getByText("Bins on Monday.")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Notes (2)" })).getByText("Bay 3 is ours.")).toBeTruthy();
    // Both go by their title to the eye.
    expect(screen.getAllByRole("heading", { name: "Notes", level: 2 })).toHaveLength(2);
  });
});

describe("Ambient: more panels than fit take turns (#847)", () => {
  const four = (): AmbientData =>
    data({
      panels: [
        { kind: "news", id: "news", title: "Local news", items: [{ title: "Riverside park reopens", at: NOW }] },
        { kind: "comingUp", id: "ambient.coming-up" },
        { kind: "note", id: "rules", title: "House rules", content: "Bay 3 is ours." },
        { kind: "numbers", id: "ambient.numbers", items: [{ name: "Power", value: "412", unit: "W" }] },
      ],
    });
  // Each page of the stage: whether it's on show, and the panels on it.
  const pages = (): [string | null, (string | null)[]][] =>
    [...document.querySelectorAll("[data-ambient-page]")].map((p) => [
      p.getAttribute("data-ambient-page"),
      [...p.querySelectorAll("[data-ambient-panel]")].map((x) => x.getAttribute("data-ambient-panel")),
    ]);
  const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

  beforeEach(() => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: NOW });
  });

  it("shares a page between two or three, and splits four evenly over two", () => {
    const three = four();
    three.panels = three.panels.slice(0, 3);
    const { unmount } = render(<Ambient data={three} apps={APPS} />);
    expect(pages()).toEqual([["on", ["news", "ambient.coming-up", "rules"]]]);
    // Nothing takes turns, so there's nothing to hold.
    expect(screen.queryByRole("button", { name: "Hold what's on show" })).toBeNull();
    unmount();
    render(<Ambient data={four()} apps={APPS} />);
    expect(pages()).toEqual([
      ["on", ["news", "ambient.coming-up"]],
      ["off", ["rules", "ambient.numbers"]],
    ]);
  });

  it("keeps the week over the panels where both can be read, and has it take its turn where they can't", () => {
    // The stylesheet's measures, as the view reads them off its rulers: a
    // panel at ease is 150px high and 300 wide, 120 at the least, and the
    // week needs 160, or 60 when it has no events.
    const measure = (el: HTMLElement) =>
      el.className.includes("--amb-panel-least")
        ? 120
        : el.className.includes("--amb-panel)")
          ? 150
          : el.className.includes("h-[var(--amb-week)]")
            ? 160
            : el.className.includes("h-[var(--amb-week-quiet)]")
              ? 60
              : 0;
    let stage = 400;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      }
    );
    const spies = [
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
        return measure(this);
      }),
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(300),
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-ambient-stage") ? stage : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-ambient-stage") ? 1200 : 0;
      }),
    ];
    try {
      const week = () => document.querySelector("[data-ambient-week]")!;
      const { unmount } = render(<Ambient data={four()} apps={APPS} />);
      // Room for both: the week stays, and only the panels take turns.
      expect(pages().map(([on, panels]) => [on, panels.length])).toEqual([
        ["on", 2],
        ["off", 2],
      ]);
      expect(week().closest("[data-ambient-page]")).toBeNull();
      unmount();
      // A shorter stage: the week is the first page, the panels follow.
      stage = 260;
      const short = render(<Ambient data={four()} apps={APPS} />);
      expect(pages().map(([on, panels]) => [on, panels.length])).toEqual([
        ["on", 0],
        ["off", 2],
        ["off", 2],
      ]);
      expect(week().closest("[data-ambient-page]")?.getAttribute("data-ambient-page")).toBe("on");
      tick(2 * TICK_MS);
      expect(pages().map(([on]) => on)).toEqual(["off", "on", "off"]);
      short.unmount();
      // On the same stage a week of weather alone, which needs little, stays.
      render(<Ambient data={{ ...four(), events: [] }} apps={APPS} />);
      expect(week().closest("[data-ambient-page]")).toBeNull();
      expect(pages().map(([on, panels]) => [on, panels.length])).toEqual([
        ["on", 2],
        ["off", 2],
      ]);
    } finally {
      for (const spy of spies) spy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  // #892: an overfull week showed two events a day, cut short, for ever.
  it("gives the stage in its turn to a week too full to share it", () => {
    // A stage with room for the week and a row of panels, as above; and a
    // week whose box, while it shares the stage, holds one event a day.
    const measure = (el: HTMLElement) =>
      el.className.includes("--amb-panel-least") ? 120 : el.className.includes("--amb-panel)") ? 150 : el.className.includes("h-[var(--amb-week)]") ? 160 : 0;
    const days = (el: HTMLElement) => el.matches("[data-ambient-week] > ul");
    // How tall the week's box is while it shares the stage: an event is 40.
    let box = 40;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      }
    );
    const spies = [
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
        return measure(this);
      }),
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(300),
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-ambient-stage") ? 400 : days(this) ? box : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-ambient-stage") ? 1200 : 0;
      }),
      // With the stage to itself (its larger print), everything fits.
      vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
        if (!days(this) || this.className.includes("2.8vmin")) return 0;
        return 40 * Math.max(0, ...[...this.querySelectorAll("[data-day] ul")].map((ul) => ul.children.length));
      }),
    ];
    try {
      const week = () => document.querySelector("[data-ambient-week]")!;
      const events = Array.from({ length: 5 }, (_, n) => ({ summary: `Event ${n + 1}`, start: Date.parse(`2026-12-05T${18 + n}:00:00Z`), allDay: false }));
      const { unmount } = render(<Ambient data={{ ...four(), events }} apps={APPS} />);
      // Five pages of one, sharing: it takes its turn instead, every event
      // of the day at once, and the panels have the stage after it.
      expect(week().closest("[data-ambient-page]")?.getAttribute("data-ambient-page")).toBe("on");
      expect(week().querySelector("[data-week-page]")).toBeNull();
      expect(within(week() as HTMLElement).getByText("Event 5")).toBeTruthy();
      expect(pages().map(([on, panels]) => [on, panels.length])).toEqual([
        ["on", 0],
        ["off", 4],
      ]);
      unmount();
      // Three events are three pages of one: few enough to stay.
      const three = render(<Ambient data={{ ...four(), events: events.slice(0, 3) }} apps={APPS} />);
      expect(week().closest("[data-ambient-page]")).toBeNull();
      expect(week().querySelectorAll("[data-week-page]")).toHaveLength(3);
      three.unmount();
      // The review of #892. A day of twenty has four pages with all the room
      // there is. Where the box holds four of them at a time, that's five:
      // a turn more isn't worth its place over the panels.
      const twenty = Array.from({ length: 20 }, (_, n) => ({ summary: `Event ${n + 1}`, start: Date.parse(`2026-12-05T18:${String(n).padStart(2, "0")}:00Z`), allDay: false }));
      box = 160;
      const roomy = render(<Ambient data={{ ...four(), events: twenty }} apps={APPS} />);
      expect(week().closest("[data-ambient-page]")).toBeNull();
      expect(week().querySelectorAll("[data-week-page]")).toHaveLength(5);
      roomy.unmount();
      // Where it holds two, that's ten turns against four: it takes the stage.
      box = 80;
      render(<Ambient data={{ ...four(), events: twenty }} apps={APPS} />);
      expect(week().closest("[data-ambient-page]")?.getAttribute("data-ambient-page")).toBe("on");
      expect(week().querySelectorAll("[data-week-page]")).toHaveLength(4);
    } finally {
      for (const spy of spies) spy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  // The review of #892: a day lists six at a time at the most, so one with
  // twenty has four pages however much room it has, and the week lost its
  // place on any screen for nothing.
  it("keeps a week with one very full day over the panels where it has all the room it can use", () => {
    const events = Array.from({ length: 20 }, (_, n) => ({ summary: `Event ${n + 1}`, start: Date.parse(`2026-12-05T18:${String(n).padStart(2, "0")}:00Z`), allDay: false }));
    render(<Ambient data={{ ...four(), events }} apps={APPS} />);
    const week = document.querySelector("[data-ambient-week]")!;
    // Four pages of five, as many as it would have with the stage to itself.
    expect(week.querySelectorAll("[data-week-page]")).toHaveLength(4);
    expect(week.querySelector("[data-week-count]")?.textContent).toBe("1–5 of 20");
    expect(week.closest("[data-ambient-page]")).toBeNull();
    expect(pages().map(([on, panels]) => [on, panels.length])).toEqual([
      ["on", 2],
      ["off", 2],
    ]);
  });

  it("counts a week crowded only where the stage to itself would save it more than a turn", () => {
    // Up to three turns it stays, whatever it holds.
    expect(weekCrowded(3, 3)).toBe(false);
    expect(weekCrowded(4, 4)).toBe(true);
    // Ten events a day: two turns at the best, five or ten where it's short of room.
    expect(weekCrowded(5, 10)).toBe(true);
    expect(weekCrowded(10, 10)).toBe(true);
    // Twenty: four at the best. Four or five stay; seven don't.
    expect(weekCrowded(4, 20)).toBe(false);
    expect(weekCrowded(5, 20)).toBe(false);
    expect(weekCrowded(7, 20)).toBe(true);
  });

  // The review of #892: off a wall every event is listed, yet a full day
  // still had the stage tick, and took the week for crowded.
  it("turns nothing off a wall, where everything is listed", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    try {
      const events = Array.from({ length: 20 }, (_, n) => ({ summary: `Event ${n + 1}`, start: Date.parse(`2026-12-05T18:${String(n).padStart(2, "0")}:00Z`), allDay: false }));
      render(<Ambient data={{ ...four(), events }} apps={APPS} />);
      const week = document.querySelector("[data-ambient-week]")!;
      expect(week.querySelectorAll("[data-event]")).toHaveLength(20);
      expect(week.querySelector("[data-week-page], [data-week-count]")).toBeNull();
      expect(week.closest("[data-ambient-page]")).toBeNull();
      expect(screen.queryByRole("button", { name: "Hold what's on show" })).toBeNull();
      tick(4 * TICK_MS);
      expect(pages().map(([on]) => on)).toEqual(["on", "off"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("turns to the next page by itself, and round again", () => {
    render(<Ambient data={four()} apps={APPS} />);
    // A dot a page beside the Hold button, not inside it (#892): the one
    // on show filled, the rest rings.
    const dots = () => [...document.querySelectorAll('[data-ambient-dots="stage"] .ring-inset')].map((dot) => dot.hasAttribute("data-on"));
    expect(dots()).toEqual([true, false]);
    const hold = screen.getByRole("button", { name: "Hold what's on show" });
    expect(hold.querySelector("[data-ambient-dots]")).toBeNull();
    expect(hold.parentElement!.querySelector('[data-ambient-dots="stage"]')).not.toBeNull();
    tick(TICK_MS);
    expect(pages().map(([on]) => on)).toEqual(["on", "off"]);
    tick(TICK_MS);
    expect(pages().map(([on]) => on)).toEqual(["off", "on"]);
    expect(dots()).toEqual([false, true]);
    tick(2 * TICK_MS);
    expect(pages().map(([on]) => on)).toEqual(["on", "off"]);
    // Every panel stays in the page for a screen reader, whichever is on.
    expect(screen.getByRole("region", { name: "House rules" })).toBeTruthy();
  });

  it("holds what's on show at a tap, until another or a while has passed", () => {
    render(<Ambient data={four()} apps={APPS} />);
    const stage = document.querySelector("[data-ambient-stage]")!;
    const button = screen.getByRole("button", { name: "Hold what's on show" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    // A finger's height (#883: it was ten pixels), under the stage and not
    // in it, saying what it does.
    expect(button.className.split(" ")).toEqual(expect.arrayContaining(["h-11", "min-w-11"]));
    expect(stage.contains(button)).toBe(false);
    expect(within(button).getByText("Hold")).toBeTruthy();
    fireEvent.click(screen.getByText("Riverside park reopens"));
    expect(stage.hasAttribute("data-held")).toBe(true);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(within(button).getByText("Held")).toBeTruthy();
    tick(6 * TICK_MS);
    expect(pages().map(([on]) => on)).toEqual(["on", "off"]);
    // A second tap lets it go.
    fireEvent.click(screen.getByText("Riverside park reopens"));
    expect(stage.hasAttribute("data-held")).toBe(false);
    tick(2 * TICK_MS);
    expect(pages().map(([on]) => on)).toEqual(["off", "on"]);
    // From the keyboard, the button does the same; a hold nobody ends,
    // ends itself.
    fireEvent.click(button);
    expect(stage.hasAttribute("data-held")).toBe(true);
    tick(HOLD_MS);
    expect(stage.hasAttribute("data-held")).toBe(false);
  });
});

// #892: each list went round by itself, so a short one slid back to its
// start while its neighbour went on, and a group that came back was
// somewhere in the middle.
describe("Ambient: lists beside each other turn together", () => {
  it("rests one with fewer pages on its last until the longest has been through, then starts all again", () => {
    const through = (pages: number, cycle: number) => Array.from({ length: 8 }, (_, turn) => pageAt(turn, pages, cycle));
    expect(through(4, 4)).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
    expect(through(2, 4)).toEqual([0, 1, 1, 1, 0, 1, 1, 1]);
    expect(through(1, 4)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    // Before it's told how long the longest is, by its own.
    expect(through(3, 1)).toEqual([0, 1, 2, 0, 1, 2, 0, 1]);
  });
});

describe("Ambient: favorites", () => {
  it("shows the favorites pinned on this tablet, large, in pin order", () => {
    render(<Ambient data={data()} apps={APPS} />);
    const nav = screen.getByRole("navigation", { name: "Favorites" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Plex", "https://plex.lan"],
      ["Old NAS", "https://nas.lan"],
    ]);
  });

  it("offers only the board's own apps where they stand in for its apps cards", () => {
    render(<Ambient data={data({ favoriteIds: ["nas", "ha"] })} apps={APPS} />);
    const links = within(screen.getByRole("navigation", { name: "Favorites" })).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual(["Old NAS"]);
  });

  // #892: a fresh tablet dropped the board's apps and bookmarks with
  // nothing on screen saying why.
  it("says how to have them when none are pinned, and what the view leaves out", () => {
    prefs.favorites = [];
    try {
      const { unmount } = render(<Ambient data={data()} apps={APPS} />);
      expect(screen.queryByRole("navigation", { name: "Favorites" })).toBeNull();
      expect(screen.getByText("Pin apps as favorites on this tablet to open them from here.")).toBeTruthy();
      unmount();
      const stoodIn = render(<Ambient data={data({ favoriteIds: ["nas", "ha"], leftOut: ["apps", "bookmarks"] })} apps={APPS} />);
      expect(screen.getByText("Apps and bookmarks aren't drawn on this view. Pin this board's apps as favorites on this tablet to open them from here.")).toBeTruthy();
      stoodIn.unmount();
      // A board with no favorites to show says nothing of them.
      render(<Ambient data={data({ favorites: false })} apps={APPS} />);
      expect(screen.queryByText(/Pin /)).toBeNull();
    } finally {
      prefs.favorites = ["plex", "gone", "nas"];
    }
  });

  // The review of #892: what's pinned is read after the first render, so
  // every kiosk with pins said to pin some, then swapped that for them.
  it("says nothing of pinning, and keeps the row's place, until it knows what's pinned", () => {
    prefs.favorites = [];
    prefs.loaded = false;
    try {
      const { unmount } = render(<Ambient data={data()} apps={APPS} />);
      expect(screen.queryByText(/Pin /)).toBeNull();
      expect(screen.queryByRole("navigation", { name: "Favorites" })).toBeNull();
      expect(document.querySelector("[data-ambient-foot]")!.className).toContain("wall:min-h-[var(--amb-fav-row)]");
      unmount();
      // On a board with no favorites to show, there's no place to keep.
      render(<Ambient data={data({ favorites: false })} apps={APPS} />);
      expect(document.querySelector("[data-ambient-foot]")).toBeNull();
    } finally {
      prefs.favorites = ["plex", "gone", "nas"];
      prefs.loaded = true;
    }
  });

  // #892: a favorite of an app that's down showed no sign of it.
  it("marks one that's down, to the eye and to a screen reader, where status checks are on", () => {
    const { unmount } = render(<Ambient data={data({ appStatus: true })} apps={APPS} />);
    const links = () => within(screen.getByRole("navigation", { name: "Favorites" })).getAllByRole("link");
    expect(links().map((a) => a.textContent)).toEqual(["Plex", "Old NAS, down"]);
    expect(links()[1].querySelector("[data-ambient-mark]")?.getAttribute("data-ambient-mark")).toBe("down");
    expect(links()[0].querySelector("[data-ambient-mark]")).toBeNull();
    unmount();
    statuses.map.set("nas", { up: false, status: null, ms: 0, maintenance: true });
    render(<Ambient data={data({ appStatus: true })} apps={APPS} />);
    expect(links()[1].textContent).toBe("Old NAS, under maintenance");
  });

  // #892: seventeen wrapped onto a second row that took the week's and the
  // panels' room, and the eleventh on were dropped without a word.
  it("keeps them to one row on a wall, and has more than it holds take turns", () => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: NOW });
    prefs.favorites = ["plex", "nas", "ha", "pihole"];
    // A tile is 100px at the least, and the foot holds two and a half.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      }
    );
    const spies = [
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
        return this.className.includes("--amb-fav-least") ? 100 : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-ambient-foot") ? 250 : 0;
      }),
    ];
    try {
      render(<Ambient data={bare({ favorites: true })} apps={APPS} />);
      const rows = () =>
        [...document.querySelectorAll("[data-ambient-row]")].map((row) => [row.getAttribute("data-ambient-row"), [...row.querySelectorAll("a")].map((a) => a.textContent)]);
      // Every one of the four, two to a row, as even as they come.
      expect(rows()).toEqual([
        ["on", ["Plex", "Old NAS"]],
        ["off", ["Home Assistant", "Pi-hole"]],
      ]);
      const dots = () => [...document.querySelectorAll('[data-ambient-dots="favorites"] .ring-inset')].map((dot) => dot.hasAttribute("data-on"));
      expect(dots()).toEqual([true, false]);
      // There's something to hold, though nothing else turns.
      const hold = screen.getByRole("button", { name: "Hold what's on show" });
      act(() => void vi.advanceTimersByTime(2 * TICK_MS));
      expect(rows().map(([on]) => on)).toEqual(["off", "on"]);
      expect(dots()).toEqual([false, true]);
      // Held, they stay.
      fireEvent.click(hold);
      act(() => void vi.advanceTimersByTime(4 * TICK_MS));
      expect(rows().map(([on]) => on)).toEqual(["off", "on"]);
      fireEvent.click(hold);
      // The keyboard reaches every one: the row its focus is in comes on,
      // and stays while it's there.
      const first = within(screen.getByRole("navigation", { name: "Favorites" })).getAllByRole("link")[0];
      fireEvent.focus(first);
      expect(rows().map(([on]) => on)).toEqual(["on", "off"]);
      act(() => void vi.advanceTimersByTime(6 * TICK_MS));
      expect(rows().map(([on]) => on)).toEqual(["on", "off"]);
      fireEvent.blur(first);
      act(() => void vi.advanceTimersByTime(2 * TICK_MS));
      expect(rows().map(([on]) => on)).toEqual(["off", "on"]);
      // The review of #892: a favorite that's tapped keeps the focus after
      // it has opened its app, and the rows never turned again. A tap's
      // focus stops nothing.
      const shown = within(screen.getByRole("navigation", { name: "Favorites" })).getAllByRole("link")[2];
      fireEvent.pointerDown(shown);
      fireEvent.focus(shown);
      act(() => void vi.advanceTimersByTime(2 * TICK_MS));
      expect(rows().map(([on]) => on)).toEqual(["on", "off"]);
      // A key is the keyboard again: the focus it moves holds its row.
      fireEvent.keyDown(shown, { key: "Tab" });
      fireEvent.focus(first);
      act(() => void vi.advanceTimersByTime(6 * TICK_MS));
      expect(rows().map(([on]) => on)).toEqual(["on", "off"]);
      // Back from an app opened with a key, in another tab, they turn again.
      act(() => void document.dispatchEvent(new Event("visibilitychange")));
      act(() => void vi.advanceTimersByTime(2 * TICK_MS));
      expect(rows().map(([on]) => on)).toEqual(["off", "on"]);
    } finally {
      for (const spy of spies) spy.mockRestore();
      vi.unstubAllGlobals();
      prefs.favorites = ["plex", "gone", "nas"];
    }
  });

  it("lists them all, with nothing to turn, wherever a row can't be measured", () => {
    prefs.favorites = ["plex", "nas", "ha", "pihole"];
    try {
      render(<Ambient data={bare({ favorites: true })} apps={APPS} />);
      expect(within(screen.getByRole("navigation", { name: "Favorites" })).getAllByRole("link")).toHaveLength(4);
      expect(document.querySelector("[data-ambient-row]")).toBeNull();
      expect(screen.queryByRole("button", { name: "Hold what's on show" })).toBeNull();
    } finally {
      prefs.favorites = ["plex", "gone", "nas"];
    }
  });
});
