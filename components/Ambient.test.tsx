import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import type { AmbientData } from "@/lib/ambient";
import type { AppStatus } from "@/lib/status";
import type { AppItem } from "@/lib/schema";

// A kiosk's ambient view (#649, #847): the board read from across a room.

const prefs = vi.hoisted(() => ({ favorites: ["plex", "gone", "nas"], loaded: true, hidden: new Set<string>() }));
vi.mock("./PrefsProvider", () => ({
  useLocalePrefs: () => ({
    timezone: "America/Chicago",
    location: { latitude: 41.9, longitude: -87.6, label: "Chicago, Illinois, US" },
    units: "imperial",
    siteUnits: "imperial",
  }),
  useFavorites: () => ({ favorites: prefs.favorites, loaded: prefs.loaded }),
  useMyDashboard: () => ({ hiddenApps: prefs.hidden }),
  useOpenApps: () => "same-tab",
}));
const statuses = vi.hoisted(() => ({ map: new Map<string, AppStatus>(), incidents: [] as string[], health: { at: null as number | null, failing: false } }));
vi.mock("./StatusProvider", () => ({
  POLL_MS: 60_000,
  useStatuses: () => statuses.map,
  useActiveIncidents: () => statuses.incidents,
  // Answered a moment ago, unless a test says otherwise.
  // With statuses there's been an answer; with none, only where a test says.
  useStatusHealth: () => ({ ...statuses.health, at: statuses.health.at ?? (statuses.map.size > 0 ? Date.now() : null) }),
}));
vi.mock("./usePolling", () => ({ usePolling: () => {} }));
vi.mock("./Icon", () => ({ default: () => null }));

const { default: Ambient } = await import("./Ambient");
const { Dots, TICK_MS, HOLD_MS, READY_MS, FONTS_MOST_MS, pageAt, turnedBy, weekCrowded } = await import("./ambient/turns");
const { SETTLE_MS, SETTLE_MOST_MS } = await import("./ambient/Favorites");
const { FAVORITES_KEY, pinsScript } = await import("@/lib/prefs");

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
    // Part of the time: in the font for numbers with it (#824).
    expect(screen.getByText("AM").className).toMatch(/(^|\s)numbers(\s|$)/);
    expect(screen.getByText("Saturday, December 5")).toBeTruthy();
  });

  it("shows the weather for the visitor's place", () => {
    render(<Ambient data={data()} apps={APPS} />);
    expect(screen.getByText("72°F")).toBeTruthy();
    expect(screen.getByText("Clear · Chicago, Illinois, US")).toBeTruthy();
  });

  it("shows status as a ring, with what's down named", () => {
    // #819: with one of seventeen down, the ring read as all green: how
    // many are down is in its middle, in the colour of down.
    render(<Ambient data={data()} apps={APPS} />);
    expect(screen.getByText("1")).toBeTruthy();
    expect(screen.getByText("down").parentElement!.className).toContain("text-status-down");
    // The latest ring's words.
    const words = () => [...document.querySelectorAll("[data-ambient-ring] > p:last-child")].at(-1)!.textContent;
    expect(words()).toBe("Old NAS is down");
    statuses.map.set("plex", down);
    render(<Ambient data={data()} apps={APPS} />);
    expect(words()).toBe("Plex and Old NAS are down");
    // With nothing down, how many are up.
    cleanup();
    statuses.map = new Map([["plex", { up: true, status: 200, ms: 5 }]]);
    render(<Ambient data={data()} apps={APPS} />);
    expect(screen.getByText("of 1 up")).toBeTruthy();
  });

  // #819: "Old NAS is down" didn't say since when.
  it("says since when what's down has been", () => {
    statuses.map.set("nas", { ...down, downSince: NOW - 2 * 3_600_000 });
    render(<Ambient data={data()} apps={APPS} />);
    const since = document.querySelector("[data-ambient-since]")!;
    // On the wall's clock (Chicago's).
    expect(since.textContent).toMatch(/^since 8:00\s?AM$/);
  });

  // The review of #819: with several down, the first one's time was said
  // of them all ("Mealie and Old NAS are down", "since 11:23 AM").
  it("says since when only of one app down alone", () => {
    statuses.map.set("nas", { ...down, downSince: NOW - 2 * 3_600_000 });
    statuses.map.set("plex", { ...down, downSince: NOW - 30 * 60_000 });
    render(<Ambient data={data()} apps={APPS} />);
    expect(document.querySelector("[data-ambient-since]")).toBeNull();
  });

  // The review of #819: the words were cut where two lines ended, "2 more"
  // with them, and seventeen down never said everything was.
  it("names what's down whole, and says when everything is", () => {
    const words = () => [...document.querySelectorAll("[data-ambient-ring] > p:last-child")].at(-1)!.textContent;
    statuses.map = new Map([
      ["plex", down],
      ["nas", down],
      ["ha", down],
      ["pihole", up],
    ]);
    render(<Ambient data={data()} apps={APPS} />);
    expect(words()).toBe("Plex and 2\u00a0more are down");
    cleanup();
    statuses.map.set("pihole", down);
    render(<Ambient data={data()} apps={APPS} />);
    expect(words()).toBe("Everything is down");
  });

  // The review of #819: a screen reader heard "1 down", the figure and the
  // word under it, and not of how many.
  it("is read out as how many of how many", () => {
    render(<Ambient data={data()} apps={APPS} />);
    expect(screen.getByRole("img", { name: "1 of 4 apps down" })).toBeTruthy();
    cleanup();
    statuses.map = new Map([["plex", up]]);
    render(<Ambient data={data()} apps={APPS} />);
    expect(screen.getByRole("img", { name: "1 of 1 app up" })).toBeTruthy();
  });

  // The review of #819: a warning's amber arc stood beside "All systems
  // operational". It's named, as a visitor's tiles and the Status page show
  // it (#935 kept an integration's health off public tiles, not a check's).
  it("doesn't call a warning all clear", () => {
    statuses.map = new Map<string, AppStatus>([
      ["plex", up],
      ["nas", { ...up, status: 502, warning: "Its proxy answered HTTP 502: the app behind it isn't responding" }],
    ]);
    render(<Ambient data={data()} apps={APPS} />);
    expect(screen.queryByText("All systems operational")).toBeNull();
    expect(document.querySelector("[data-ambient-ring] > p:last-child")!.textContent).toBe("Old NAS needs a look");
    expect(screen.getByRole("img", { name: "2 of 2 apps up" })).toBeTruthy();
  });

  // #819's second try-out: with /api/status refused, the ring was an empty
  // grey circle; once it had answered and then didn't, it kept saying what
  // it last heard, as if it were now.
  it("says it's checking, that it can't, and when what it shows was last checked", () => {
    const words = () => [...document.querySelectorAll("[data-ambient-ring] > p:last-child")].at(-1)!.textContent;
    try {
      statuses.map = new Map();
      render(<Ambient data={data()} apps={APPS} />);
      expect(words()).toBe("Checking the apps…");
      cleanup();
      statuses.health = { at: null, failing: true };
      render(<Ambient data={data()} apps={APPS} />);
      expect(words()).toBe("Can’t check the apps right now");
      cleanup();
      // Known, and last answered three minutes ago: what it shows is
      // said with when it was checked, in place of since when.
      statuses.map = new Map([
        ["plex", up],
        ["nas", { ...down, downSince: NOW - 3_600_000 }],
      ]);
      statuses.health = { at: NOW - 3 * 60_000, failing: true };
      render(<Ambient data={data()} apps={APPS} />);
      expect(words()).toMatch(/^Old NAS is downLast checked 9:57\sAM$/);
    } finally {
      statuses.health = { at: null, failing: false };
    }
  });

  // The review of #1227: a ring about a push app that hasn't pinged, which
  // /api/status answers nothing for, said it was checking for good.
  it("says the apps it's about are waiting for their first check", () => {
    statuses.map = new Map([["plex", up]]);
    render(<Ambient data={data({ statusApps: ["nas"] })} apps={APPS} />);
    expect(screen.getByText("Waiting for its first check")).toBeTruthy();
    expect(document.querySelector("[data-ambient-ring]")!.getAttribute("data-ambient-ring")).toBe("waiting");
    cleanup();
    render(<Ambient data={data({ statusApps: ["plex"] })} apps={APPS} />);
    expect(screen.getByText("of 1 up")).toBeTruthy();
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
    // The names in the words (#917), whole (the review of #819: cut short
    // where the line ended, a name mid-word and "2 more" with them): a
    // list longer than two lines hold is its first name and how many
    // more, and the words wrap between words, not cut on a line.
    const words = document.querySelector<HTMLElement>("[data-ambient-ring] > p:last-child > span")!;
    expect(words.textContent).toBe("Plex and 2\u00a0more are down");
    expect(words.className).not.toContain("truncate");
    expect(words.className).toContain("line-clamp-2");
    expect(words.className).toContain("break-words");
    // What happened stays on one line.
    expect(within(words).getByText("are down").className).toContain("whitespace-nowrap");
  });

  // The review of #819's fixes: a name too long for two lines with "is
  // down" lost "is down" to the clamp. It's cut short on its own line, and
  // what happened to it stands whole under it.
  it("keeps what happened whole under one name too long for the lines", () => {
    const long = [app("ha", "Home Assistant (Raspberry Pi)"), ...APPS.filter((a) => a.id !== "ha")];
    statuses.map.set("ha", down);
    statuses.map.set("nas", up);
    render(<Ambient data={data()} apps={long} />);
    const name = screen.getByText("Home Assistant (Raspberry Pi)");
    expect(name.className).toContain("truncate");
    expect(name.nextElementSibling!.textContent).toBe("is down");
    expect(name.nextElementSibling!.className).toContain("whitespace-nowrap");
    expect(name.parentElement!.className).not.toContain("line-clamp-2");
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

  // #1419: with the power out, the top of the screen named an app that was
  // down, and the UPS's number waited for its panel's turn.
  it("says a power cut in red under the clock, first, and at once", () => {
    const cut = "On battery power: 62% full, about 14 minutes left";
    const said = () => [...document.querySelectorAll("[data-ambient-outage]")].map((li) => li.textContent);
    const { rerender } = render(<Ambient data={bare({ troubles: ["Can't read the calendar"] })} apps={APPS} />);
    expect(said()).toEqual([]);
    const rest = () => Number(document.querySelector<HTMLElement>(".ambient")!.style.getPropertyValue("--amb-rest"));
    const before = rest();
    rerender(<Ambient data={bare({ troubles: ["Can't read the calendar"], outages: [cut] })} apps={APPS} />);
    expect(said()).toEqual([`!${cut}`]);
    const line = document.querySelector("[data-ambient-outage]")!;
    expect(line.className).toContain("text-status-down");
    // What the stylesheet fills at night, and how it stands on a line of its own.
    expect(line.querySelector(":scope > span")!.textContent).toBe(`!${cut}`);
    expect(line.querySelector(".inline-block")!.textContent).toBe("62% full, about 14 minutes left");
    expect(line.nextElementSibling?.textContent).toBe("!Can't read the calendar");
    // It has room of its own where the clock is the page.
    expect(rest()).toBeGreaterThan(before);
    rerender(<Ambient data={bare({ troubles: ["Can't read the calendar"] })} apps={APPS} />);
    expect(said()).toEqual([]);
  });
});

// #905: before the view's script has measured it, the stage and the foot
// were shown as a first guess and then set right: a full week squeezed
// beside the panels and then taking the screen, text small and then large.
describe("Ambient: the stage and the foot are first shown as they'll stay (#905)", () => {
  const view = () => document.querySelector<HTMLElement>(".ambient")!;
  beforeEach(() => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: NOW });
  });

  it("marks the view ready a moment after its fonts are in, and not before", async () => {
    render(<Ambient data={data()} apps={APPS} />);
    expect(view().hasAttribute("data-ambient-ready")).toBe(false);
    // The fonts are in (jsdom has none to wait for).
    await act(async () => {
      await Promise.resolve();
    });
    expect(view().hasAttribute("data-ambient-ready")).toBe(false);
    act(() => void vi.advanceTimersByTime(READY_MS - 1));
    expect(view().hasAttribute("data-ambient-ready")).toBe(false);
    act(() => void vi.advanceTimersByTime(1));
    expect(view().hasAttribute("data-ambient-ready")).toBe(true);
    // The foot has let go what it kept and didn't need before that.
    expect(SETTLE_MS).toBeLessThan(READY_MS);
  });

  it("doesn't wait for ever for fonts that never come", async () => {
    const fonts = Object.getOwnPropertyDescriptor(document, "fonts");
    Object.defineProperty(document, "fonts", { configurable: true, value: { ready: new Promise(() => {}) } });
    try {
      render(<Ambient data={data()} apps={APPS} />);
      await act(async () => {
        await Promise.resolve();
      });
      act(() => void vi.advanceTimersByTime(FONTS_MOST_MS + READY_MS - 1));
      expect(view().hasAttribute("data-ambient-ready")).toBe(false);
      act(() => void vi.advanceTimersByTime(1));
      expect(view().hasAttribute("data-ambient-ready")).toBe(true);
    } finally {
      if (fonts) Object.defineProperty(document, "fonts", fonts);
      else delete (document as { fonts?: unknown }).fonts;
    }
  });
});

// #926: until the view is measured, the screen under the clock was blank
// for a second or more on a tablet. Where the first render puts the cards
// where they'll stand, the stylesheet shows their frames from the first.
describe("Ambient: the cards' frames are there from the first (#926)", () => {
  const early = () => document.querySelector("[data-ambient-stage]")?.getAttribute("data-ambient-early") ?? null;
  const note = (id: string) => ({ kind: "note" as const, id, title: id, content: "Bins on Monday." });

  it("says how many panels share the row under the week", () => {
    render(<Ambient data={data({ panels: [note("a"), note("b")] })} apps={APPS} />);
    expect(early()).toBe("2");
    cleanup();
    render(<Ambient data={data({ panels: [note("a"), note("b"), note("c")] })} apps={APPS} />);
    expect(early()).toBe("3");
    cleanup();
    // Four are two pages of two, on any wall.
    render(<Ambient data={data({ panels: [note("a"), note("b"), note("c"), note("d")] })} apps={APPS} />);
    expect(early()).toBe("2");
    cleanup();
    // While the calendar is read too.
    render(<Ambient data={data({ events: null, eventsPending: true, panels: [note("a")] })} apps={APPS} />);
    expect(early()).toBe("1");
  });

  it("says nothing where the parts' sizes are the script's to find", () => {
    // No week: how the panels go into rows is the screen's shape to say.
    render(<Ambient data={bare({ panels: [note("a"), note("b")] })} apps={APPS} />);
    expect(early()).toBeNull();
    cleanup();
    // A week alone.
    render(<Ambient data={data({ panels: [], countdowns: [] })} apps={APPS} />);
    expect(early()).toBeNull();
    cleanup();
    // A week so full it may yet take the stage in its turn.
    const busy = Array.from({ length: 4 }, (_, n) => ({ summary: `Event ${n + 1}`, start: Date.parse(`2026-12-05T${18 + n}:00:00Z`), allDay: false }));
    render(<Ambient data={data({ events: busy, panels: [note("a")] })} apps={APPS} />);
    expect(early()).toBeNull();
  });
});

// #905: on a board with only a note, the clock's row was the clock in one
// corner of it.
describe("Ambient: the date stands across from a clock with nothing beside it (#905)", () => {
  const clock = () => document.querySelector<HTMLElement>("[data-ambient-clock]")!;
  const note = { kind: "note" as const, id: "rules", title: "House rules", content: "Bay 3 is ours." };

  it("sets the time at one end of the row and the date, larger, at the other", () => {
    render(<Ambient data={bare({ panels: [note] })} apps={APPS} />);
    expect(clock().getAttribute("data-ambient-clock")).toBe("lone");
    expect(clock().className.split(" ")).toEqual(expect.arrayContaining(["wall:flex", "wall:flex-1", "wall:items-baseline", "wall:justify-between"]));
    const date = screen.getByText("Saturday, December 5");
    expect(date.parentElement!.className).toContain("wall:text-right");
    expect(date.className).toContain("wall-wide:text-[length:clamp(1.5rem,calc(5.2*var(--amb-u)),3.75rem)]");
    // One block still: the time, then the date.
    expect(clock().textContent).toBe("10:00AMSaturday, December 5");
  });

  it("keeps the date under the time wherever something stands beside the clock, and on a board with little on it", () => {
    for (const given of [data(), bare({ panels: [note], status: true }), bare({ panels: [note], clocks: [{ label: "London", timeZone: "Europe/London" }] }), bare(), bare({ events: [] })]) {
      const { unmount } = render(<Ambient data={given} apps={APPS} />);
      expect(clock().getAttribute("data-ambient-clock")).toBe("");
      expect(clock().className).not.toContain("wall:justify-between");
      expect(screen.getByText("Saturday, December 5").parentElement!.className).toBe("");
      unmount();
    }
  });

  it("says a quiet week under the date there too", () => {
    render(<Ambient data={bare({ events: [], panels: [note] })} apps={APPS} />);
    expect(clock().getAttribute("data-ambient-clock")).toBe("lone");
    expect(screen.getByText("Saturday, December 5").parentElement!.lastElementChild!.textContent).toBe("Nothing on this week");
  });

  // #1343: an empty board was a clock that looked like all there is to it.
  it("says there's nothing on the board under the date, in place of a quiet week", () => {
    render(<Ambient data={bare({ events: [] })} apps={APPS} nothing="Nothing on Porch yet" />);
    const line = screen.getByText("Saturday, December 5").parentElement!.lastElementChild!;
    expect(line.textContent).toBe("Nothing on Porch yet");
    // Smaller than the date, and no wider than the time and the date over it.
    expect(line.className).toMatch(/\bw-0 min-w-full\b.*calc\(1\.4\*var\(--amb-cu\)\).*\btext-balance\b/);
    expect(screen.queryByText("Nothing on this week")).toBeNull();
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
    // By its weekday, as the days after it are, in a row or a column (#905:
    // "Tomorrow" in one and "Sun" in the other).
    expect(within(tomorrow).getByText("Sunday")).toBeTruthy();
    expect(within(tomorrow).getByText("Sun")).toBeTruthy();
    expect(within(tomorrow).queryByText("Tomorrow")).toBeNull();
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

  // #1476: the weather card says it, and the wall didn't; then only a quiet
  // week did, as "Rain, 60%", and one with something on nothing at all.
  it("says the chance of rain by a drop, on a week with something on, a quiet one, and one of weather alone", () => {
    const rainy = { ...FORECAST, daily: FORECAST.daily.map((d, i) => ({ ...d, precipProbabilityMax: i === 1 ? 60 : i === 2 ? 15 : null })) };
    const note = { kind: "note" as const, id: "rules", title: "House rules", content: "Bay 3 is ours." };
    for (const week of [{ panels: [note] }, { events: [], countdowns: [], panels: [note] }, { events: [], countdowns: [], panels: [] }]) {
      const { unmount } = render(<Ambient data={data({ ...week, initialForecast: rainy })} apps={APPS} />);
      const said = within(days()[1]).getAllByText((_, el) => el!.textContent === "60% chance of rain or snow" && !!el!.querySelector("svg"));
      expect(said.length).toBeGreaterThan(0);
      // Not a small one, nor one the forecast doesn't have.
      for (const i of [0, 2, 3]) expect(days()[i].textContent).not.toContain("%");
      unmount();
    }
  });

  it("shortens the days' names upright beside it, not their events'", () => {
    const upright = () => within(days()[1]).getByText("Sun").className.split(" ").includes("wall-tall:inline");
    const { unmount } = render(<Ambient data={data({})} apps={APPS} />);
    expect(upright()).toBe(false);
    unmount();
    render(<Ambient data={data({ initialForecast: { ...FORECAST, daily: FORECAST.daily.map((d) => ({ ...d, precipProbabilityMax: 40 })) } })} apps={APPS} />);
    expect(upright()).toBe(true);
    expect(within(days()[1]).getByText("Sunday").className).toContain("wall-tall:sr-only");
  });

  // #905: upright, a quiet week beside panels was forecasts down the left
  // third of its box, and nothing to their right.
  it("says each day's sky in words on a quiet week, upright, with its high and low at the far end of its row", () => {
    const note = { kind: "note" as const, id: "rules", title: "House rules", content: "Bay 3 is ours." };
    const { unmount } = render(<Ambient data={data({ events: [], countdowns: [], panels: [note] })} apps={APPS} />);
    const [today, sunday] = days();
    // For the eye, and upright only: a screen reader is told the sky beside it.
    const words = within(sunday).getByText("Rain");
    expect(words.getAttribute("aria-hidden")).toBe("true");
    expect(words.className.split(" ")).toEqual(expect.arrayContaining(["hidden", "wall-tall:block", "flex-1"]));
    expect(within(sunday).getByText("Rain, high")).toBeTruthy();
    expect(within(today).getByText("Overcast")).toBeTruthy();
    // The row is the day's, as wide as the week, the figures in columns.
    expect(today.firstElementChild!.className.split(" ")).toEqual(expect.arrayContaining(["wall-tall:w-full", "wall-tall:grid-cols-[9em_minmax(0,1fr)]"]));
    expect(today.firstElementChild!.className).not.toContain("wall-tall:grid-cols-[minmax(0,1fr)_auto]");
    expect(within(today).getByText("58°").className.split(" ")).toContain("wall-tall:text-end");
    unmount();
    // Not on a week with something on, whose rows have their events there.
    render(<Ambient data={data({ panels: [note] })} apps={APPS} />);
    expect(within(days()[1]).queryByText("Rain")).toBeNull();
    expect(days()[0].firstElementChild!.className.split(" ")).toContain("wall-tall:grid-cols-[minmax(0,1fr)_auto]");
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
      // To the end of its row before it's cut (#905: a clamp of one line
      // stopped at the last whole word).
      expect(screen.getByText("Tea").className.split(" ")).toContain("wall-tall:truncate");
      cleanup();
      // One that says what it is keeps that, and its name is cut (#1248:
      // "Salt and Signal, physical re…").
      const film = { ...at("2026-12-05T21:00:00Z", "Salt and Signal"), detail: "on disc" };
      render(<Ambient data={data({ events: [...events.slice(0, 2), film], countdowns: [] })} apps={APPS} />);
      expect(screen.getByText("Salt and Signal").className.split(" ")).toContain("wall-tall:truncate");
      // #1400: what it is gives way before the name does.
      expect(screen.getByText("· on disc").className.split(" ")).toContain("wall-tall:shrink-[99]");
      expect(screen.getByText("Salt and Signal").parentElement!.className.split(" ")).not.toContain("wall-tall:truncate");
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  // #947: in a column, "Quarterly res-idents' asso-ciation", where each
  // word would have fitted on a line of its own.
  it("breaks a name in a column between its words, and hyphenates only one with a word wider than the column", () => {
    const real = window.getComputedStyle;
    // On a tablet on its side, the days are columns; one name has a word
    // that runs past its column's side.
    const style = vi.spyOn(window, "getComputedStyle").mockImplementation((el: Element, pseudo?: string | null) => {
      const css = real.call(window, el, pseudo);
      if (!el.classList.contains("ambient-week-days")) return css;
      return new Proxy(css, {
        get: (target, key) => {
          if (key === "display") return "grid";
          const value = Reflect.get(target, key, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    });
    const wide = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute("data-event") && this.textContent?.includes("Thanksgiving") ? 140 : 100;
    });
    const narrow = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute("data-event") ? 100 : 0;
    });
    try {
      const at = (iso: string, summary: string) => ({ summary, start: Date.parse(iso), allDay: false });
      render(<Ambient data={data({ events: [at("2026-12-05T18:00:00Z", "Choir practice"), at("2026-12-06T18:00:00Z", "Thanksgiving dinner")], countdowns: [] })} apps={APPS} />);
      expect(screen.getByText("Choir practice").className.split(" ")).toEqual(expect.arrayContaining(["wall-wide:[overflow-wrap:normal]"]));
      expect(screen.getByText("Choir practice").className).not.toContain("hyphens");
      expect(screen.getByText("Thanksgiving dinner").className.split(" ")).toEqual(expect.arrayContaining(["wall-wide:hyphens-auto"]));
      expect(screen.getByText("Thanksgiving dinner").className).not.toContain("[overflow-wrap:normal]");
    } finally {
      style.mockRestore();
      wide.mockRestore();
      narrow.mockRestore();
    }
  });

  // #947: "Appointment 25" broke in the five ruled columns, a pixel
  // narrower, and not in the first two.
  it("gives every day's column a rule's width, seen or not", () => {
    render(<Ambient data={data()} apps={APPS} />);
    for (const day of days()) expect(day.className.split(" ")).toContain("wall-wide:border-l");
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

  // #1416: it was a large number, cut at two lines.
  it("shows an API card's text as one, under its card's title, and a list of them with how many more there are", () => {
    const text = "The boiler was serviced on Tuesday. ".repeat(8).trim();
    const { unmount } = render(<Ambient data={bare({ panels: [{ kind: "texts", id: "boiler", title: "Boiler", items: [{ text, label: "Note" }] }] })} apps={APPS} />);
    const panel = screen.getByRole("region", { name: "Boiler" });
    expect(within(panel).getByRole("heading").textContent).toBe("Boiler");
    // Words to read down, as a note is: no list, and no line of it cut.
    expect(within(panel).queryByRole("list")).toBeNull();
    expect(within(panel).getByText(text).className).not.toMatch(/clamp|truncate/);
    unmount();
    const items = ["Photos", "Music", "Mail"].map((label) => ({ text: `${label}: ${text}`, label }));
    render(<Ambient data={bare({ panels: [{ kind: "texts", id: "jobs", title: "Jobs", items, more: 1_200 }] })} apps={APPS} />);
    const rows = within(screen.getByRole("region", { name: "Jobs" })).getAllByRole("listitem");
    expect(rows.map((li) => li.textContent)).toEqual([...items.map((i) => `${i.label}${i.text}`), "And 1,200 more"]);
  });

  it("shows integrations, API cards and system stats as large numbers with their name", () => {
    const numbers = {
      kind: "numbers" as const,
      id: "ambient.numbers",
      items: [
        { name: "Sonarr", value: "6", unit: "upcoming", detail: "6 upcoming" },
        { name: "Power", value: "412", unit: "W", detail: "Now" },
        { name: "Sonarr 4K", value: "!", unit: "out of reach", detail: "CtrlCenter can’t reach it", tone: "critical" as const },
      ],
    };
    render(<Ambient data={bare({ panels: [numbers] })} apps={APPS} />);
    // Under a heading, as every other panel is (#905: it had none).
    const panel = screen.getByRole("region", { name: "At a glance" });
    expect(within(panel).getByRole("heading", { name: "At a glance" })).toBeTruthy();
    const rows = within(panel).getAllByRole("listitem");
    // The name first for a screen reader, then its number, a space before
    // its unit (#883: it heard "6upcoming").
    expect(rows.map((li) => li.textContent)).toEqual(["Sonarr6 upcoming6 upcoming", "PowerNow412 W", "Sonarr 4KCtrlCenter can’t reach it! out of reach"]);
    expect(within(rows[2]).getByText("!").parentElement!.className).toMatch(/text-status-down/);
    // Nothing of either is cut for the other (#892: "20 this …"): on a
    // wall the name stands under its number, every one the same (#905: a
    // short number had its name beside it); on a phone the names run down
    // one side and the numbers down the other.
    for (const row of rows) {
      expect(row.className.split(" ")).toEqual(expect.arrayContaining(["wall:flex-col", "wall:items-start"]));
      expect(row.lastElementChild!.className.split(" ")).toContain("wall:order-first");
    }
  });

  it("puts the world clocks beside the clock, with the day where it isn't today's", () => {
    const clocks = [
      { label: "London", timeZone: "Europe/London" },
      { label: "Tokyo", timeZone: "Asia/Tokyo" },
    ];
    render(<Ambient data={bare({ clocks })} apps={APPS} />);
    const rows = within(screen.getByRole("list", { name: "World clocks" })).getAllByRole("listitem");
    // The time and its day apart, to a screen reader too (#819's second
    // try-out: "3:44 AMFri").
    expect(rows.map((li) => li.textContent?.replace(/\s+/g, " "))).toEqual(["London4:00 PM", "Tokyo1:00 AM Sun"]);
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

  // The review of #892 (#903): with one of two calendars late, the week
  // listed the other's events over "Reading the calendar…".
  it("says which calendar is still being read where another has answered", () => {
    render(<Ambient data={data({ eventsPending: true, eventsUnsure: true, eventsReading: "one of the calendars" })} apps={APPS} />);
    const week = screen.getByRole("region", { name: "The week ahead" });
    expect(within(week).getByText("Lunch")).toBeTruthy();
    expect(within(week).getByText("Reading one of the calendars…")).toBeTruthy();
    expect(screen.queryByText("Reading the calendar…")).toBeNull();
  });

  it("keeps a feed's panel while it's still being read", () => {
    const late = { kind: "news" as const, id: "late", title: "Late news", items: [], pending: true };
    const { rerender } = render(<Ambient data={bare({ panels: [late] })} apps={APPS} />);
    expect(within(screen.getByRole("region", { name: "Late news" })).getByText("Reading the news…")).toBeTruthy();
    // Said at the least size, not set to fill the box (#926: twice the size
    // of the headlines that came after it).
    const body = () => screen.getByRole("region", { name: "Late news" }).querySelector(".ambient-panel-body")!;
    expect(body().hasAttribute("data-pending")).toBe(true);
    rerender(<Ambient data={bare({ panels: [{ ...late, pending: false, items: [{ title: "Bridge reopens", at: NOW }] }] })} apps={APPS} />);
    expect(body().hasAttribute("data-pending")).toBe(false);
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

  // A list of a hundred things had eight dots, and went round them (#1438).
  it("counts more pages than it can show as dots", () => {
    const { container, rerender } = render(<Dots count={8} at={7} />);
    expect(container.querySelectorAll(".ring-inset")).toHaveLength(8);
    expect(container.querySelectorAll("[data-on]")).toHaveLength(1);
    rerender(<Dots count={25} at={8} />);
    expect(container.textContent).toBe("9 of 25");
    rerender(<Dots count={25} at={25} />);
    expect(container.textContent).toBe("1 of 25");
  });

  it("says how many things are left on a to-do list", () => {
    render(<Ambient data={data({ panels: [{ kind: "todo", id: "shopping", title: "Shopping", items: ["Milk", "Eggs"] }] })} apps={APPS} />);
    expect(screen.getByRole("heading", { name: /^Shopping/ }).textContent).toBe("Shopping · 2 left");
    expect(screen.getByRole("region", { name: "Shopping" })).toBeTruthy();
  });

  it("turns to the next page by itself, and round again", () => {
    render(<Ambient data={four()} apps={APPS} />);
    // A dot a page, the one on show filled, the rest rings: under the
    // stage they count, and not by the Hold button (#905: beside it, over
    // the favorites' own, they read as two rows of the same dots).
    const dots = () => [...document.querySelectorAll('[data-ambient-dots="stage"] .ring-inset')].map((dot) => dot.hasAttribute("data-on"));
    expect(dots()).toEqual([true, false]);
    const hold = screen.getByRole("button", { name: "Hold what's on show" });
    expect(document.querySelectorAll('[data-ambient-dots="stage"]')).toHaveLength(1);
    expect(document.querySelector('[data-ambient-stage] > span > [data-ambient-dots="stage"]')).not.toBeNull();
    expect(document.querySelector("[data-ambient-foot] [data-ambient-dots]")).toBeNull();
    expect(hold.querySelector("[data-ambient-dots]")).toBeNull();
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
    // A button to press from a step away (#883: it was ten pixels; #905: a
    // chip of 88 by 44 with small print): the recipe's wall size, under the
    // stage and not in it, saying what it does.
    expect(button.className.split(" ")).toEqual(expect.arrayContaining(["min-h-[clamp(3rem,7vmin,4.5rem)]", "text-[length:clamp(1.05rem,2.4vmin,1.6rem)]", "min-w-[clamp(7rem,17vmin,11rem)]"]));
    expect(button.className).not.toContain("btn-accent");
    expect(stage.contains(button)).toBe(false);
    expect(within(button).getByText("Hold")).toBeTruthy();
    fireEvent.click(screen.getByText("Riverside park reopens"));
    expect(stage.hasAttribute("data-held")).toBe(true);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    // Filled while it holds, so it's seen to from where it's read.
    expect(within(button).getByText("Held")).toBeTruthy();
    expect(button.className.split(" ")).toContain("btn-accent");
    // And said where it was tapped, with how to let go (#819: only the
    // button, in its corner, changed).
    expect(document.querySelector("[data-ambient-held]")!.textContent).toBe("Held for two minutes · swipe for more, tap to let go");
    expect(document.querySelector('[data-ambient-dots="stage"]')).toBeNull();
    tick(6 * TICK_MS);
    expect(pages().map(([on]) => on)).toEqual(["on", "off"]);
    // A second tap lets it go.
    fireEvent.click(screen.getByText("Riverside park reopens"));
    expect(stage.hasAttribute("data-held")).toBe(false);
    expect(document.querySelector("[data-ambient-held]")).toBeNull();
    tick(2 * TICK_MS);
    expect(pages().map(([on]) => on)).toEqual(["off", "on"]);
    // From the keyboard, the button does the same; a hold nobody ends,
    // ends itself.
    fireEvent.click(button);
    expect(stage.hasAttribute("data-held")).toBe(true);
    tick(HOLD_MS);
    expect(stage.hasAttribute("data-held")).toBe(false);
  });

  // The audit's of December 31: somebody at the kitchen's wall wanted the
  // shopping list, swiped, pressed the dots, and waited up to 80 seconds.
  it("turns at a swipe, or a tap on the dots, and holds that", () => {
    render(<Ambient data={four()} apps={APPS} />);
    const stage = document.querySelector("[data-ambient-stage]")!;
    const on = () => pages().map(([state]) => state);
    const news = screen.getByText("Riverside park reopens");
    const swipe = (across: number, along = 0, pointerType = "touch") => {
      fireEvent.pointerDown(news, { clientX: 400, clientY: 300, pointerId: 1, isPrimary: true, pointerType });
      fireEvent.pointerUp(news, { clientX: 400 + across, clientY: 300 + along, pointerId: 1, isPrimary: true, pointerType });
      // The click some browsers send after it lets nothing go.
      fireEvent.click(news);
    };
    swipe(-120, 10);
    expect(on()).toEqual(["off", "on"]);
    expect(stage.hasAttribute("data-held")).toBe(true);
    tick(HOLD_MS - TICK_MS);
    // Another, and its two minutes start again.
    swipe(120);
    expect(on()).toEqual(["on", "off"]);
    tick(HOLD_MS - TICK_MS);
    expect(stage.hasAttribute("data-held")).toBe(true);
    tick(TICK_MS);
    expect(stage.hasAttribute("data-held")).toBe(false);
    // Down the page, a slip of the finger and a mouse's drag are none: the click is.
    for (const [across, along, kind] of [[-120, 100, "touch"], [-20, 0, "touch"], [-120, 0, "mouse"]] as const) {
      swipe(across, along, kind);
      expect(on()).toEqual(["on", "off"]);
      expect(stage.hasAttribute("data-held")).toBe(true);
      fireEvent.click(news);
      expect(stage.hasAttribute("data-held")).toBe(false);
    }
    // From over the clock too, but not a tap there (#1534).
    const clock = document.querySelector("[data-ambient-clock]")!;
    const over = { clientY: 60, pointerId: 1, isPrimary: true, pointerType: "touch" };
    const across = (taken = false) => {
      const down = createEvent.pointerDown(clock, { clientX: 400, ...over });
      if (taken) down.preventDefault();
      fireEvent(clock, down);
      fireEvent.pointerUp(clock, { clientX: 250, ...over });
      fireEvent.click(clock, { clientX: 250 });
    };
    across();
    expect(on()).toEqual(["off", "on"]);
    across();
    expect(on()).toEqual(["on", "off"]);
    // The one that lit a dark screen was for the light (Kiosk).
    across(true);
    expect(on()).toEqual(["on", "off"]);
    expect(stage.hasAttribute("data-held")).toBe(true);
    tick(HOLD_MS);
    expect(stage.hasAttribute("data-held")).toBe(false);
    expect(on()).toEqual(["on", "off"]);
    // Near the dots, which are smaller than a fingertip.
    const dots = document.querySelector('[data-ambient-dots="stage"]')!;
    dots.getBoundingClientRect = () => new DOMRect(500, 700, 24, 8);
    fireEvent.click(stage, { clientX: 510, clientY: 720 });
    expect(on()).toEqual(["off", "on"]);
    expect(stage.hasAttribute("data-held")).toBe(true);
    // One that starts on Hold, and the click a pen's sends after it, which is no
    // press of it.
    const button = screen.getByRole("button", { name: "Hold what's on show" });
    fireEvent.pointerDown(button, { clientX: 400, ...over, pointerType: "pen" });
    fireEvent.pointerUp(button, { clientX: 250, ...over, pointerType: "pen" });
    fireEvent.click(button, { clientX: 250 });
    expect(on()).toEqual(["on", "off"]);
    expect(stage.hasAttribute("data-held")).toBe(true);
    fireEvent.pointerDown(button, { clientX: 250, ...over });
    fireEvent.pointerUp(button, { clientX: 400, ...over });
    expect(on()).toEqual(["off", "on"]);
    // From the keyboard, the arrows on Hold.
    fireEvent.keyDown(button, { key: "ArrowLeft" });
    expect(on()).toEqual(["on", "off"]);
    fireEvent.keyDown(button, { key: "ArrowRight" });
    expect(on()).toEqual(["off", "on"]);
  });
});

describe("Ambient: turned by hand", () => {
  // The page of panels, and the pages its two lists, of six and three, are on.
  const at = (t: { tick: number; page: number; since: number }) => [t.page, pageAt(t.tick - t.since, 6, 6), pageAt(t.tick - t.since, 3, 6)];
  const start = { tick: 4, page: 0, since: 4 };

  it("turns the list it's made on, then the panels, from the start of their lists", () => {
    let turn = start;
    const by = (step: 1 | -1, own: number) => at((turn = turnedBy(turn, step, 2, turn.page === 0 ? 6 : 1, turn.page === 0 ? own : 0)));
    // The longer list a page at a time, and the shorter one a page of its own.
    expect([by(1, 6), by(1, 6), by(1, 3), by(-1, 6)]).toEqual([[0, 1, 0], [0, 2, 1], [0, 4, 2], [0, 3, 1]]);
    // Past the last, and back.
    expect(by(1, 3)).toEqual([0, 4, 2]);
    expect(by(1, 3)[0]).toBe(1);
    expect(by(-1, 0)).toEqual([0, 0, 0]);
    // Before the first, and on what has no pages of its own.
    expect(by(-1, 6)[0]).toBe(1);
    expect(by(1, 6)).toEqual([0, 0, 0]);
    expect(by(1, 0)[0]).toBe(1);
  });

  it("goes round the lists where there's one page of panels", () => {
    const by = (tick: number, step: 1 | -1, own: number) => pageAt(turnedBy({ tick, page: 0, since: 0 }, step, 1, 4, own).tick, own || 4, 4);
    expect([by(0, 1, 2), by(2, 1, 2), by(0, -1, 4), by(3, 1, 0)]).toEqual([1, 0, 3, 0]);
    // Nothing but the week turns.
    expect(turnedBy({ tick: 3, page: 0, since: 0 }, 1, 1, 1, 0)).toEqual({ tick: 4, page: 0, since: 0 });
  });
});

// #892: each list went round by itself, so a short one slid back to its
// start while its neighbour went on, and a group that came back was
// somewhere in the middle.
describe("Ambient: lists beside each other turn together", () => {
  it("shares the longest's time out between a shorter one's pages, then starts all again", () => {
    const through = (pages: number, cycle: number) => Array.from({ length: 8 }, (_, turn) => pageAt(turn, pages, cycle));
    expect(through(4, 4)).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
    // #947: it rested on its last, one turn on its first and the rest on that.
    expect(through(2, 4)).toEqual([0, 0, 1, 1, 0, 0, 1, 1]);
    expect(Array.from({ length: 5 }, (_, turn) => pageAt(turn, 2, 5))).toEqual([0, 0, 0, 1, 1]);
    expect(through(1, 4)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    // Turned back past the first by hand.
    expect([-1, -2, -4].map((turn) => pageAt(turn, 4, 4))).toEqual([3, 2, 0]);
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

  // #1056: one pinned offline on one device as the other hid it was both.
  it("leaves out an app hidden from your dashboard, pinned or not", () => {
    prefs.hidden = new Set(["plex"]);
    try {
      render(<Ambient data={data()} apps={APPS} />);
      const links = within(screen.getByRole("navigation", { name: "Favorites" })).getAllByRole("link");
      expect(links.map((a) => a.textContent)).toEqual(["Old NAS"]);
    } finally {
      prefs.hidden = new Set();
    }
  });

  it("offers only the board's own apps where they stand in for its apps cards", () => {
    render(<Ambient data={data({ favoriteIds: ["nas", "ha"] })} apps={APPS} />);
    const links = within(screen.getByRole("navigation", { name: "Favorites" })).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual(["Old NAS"]);
  });

  // #892 said how to have them on a fresh tablet; #819: the household
  // read that every day, and couldn't act on it there. The board says it,
  // where the pinning is done (WallScreen).
  it("says nothing of pinning on the wall when none are pinned", () => {
    prefs.favorites = [];
    try {
      render(<Ambient data={data({ favoriteIds: ["nas", "ha"] })} apps={APPS} />);
      expect(screen.queryByRole("navigation", { name: "Favorites" })).toBeNull();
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
      expect(document.querySelector("[data-ambient-foot]")!.className).toContain("wall:min-h-[var(--amb-foot-room)]");
      unmount();
      // On a board with no favorites to show, and nothing that takes
      // turns, there's no place to keep.
      render(<Ambient data={data({ favorites: false, panels: [] })} apps={APPS} />);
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
    // A ring round its tile (#905: the "red ring" was a dot at its corner).
    const mark = () => links()[1].querySelector("[data-ambient-mark]")!;
    expect(mark().getAttribute("data-ambient-mark")).toBe("down");
    expect(mark().className).toContain("size-[var(--amb-fav-icon)]");
    expect(mark().className.split(" ")).toContain("ring-status-down");
    expect(links()[0].querySelector("[data-ambient-mark]")).toBeNull();
    unmount();
    statuses.map.set("nas", { up: false, status: null, ms: 0, maintenance: true });
    render(<Ambient data={data({ appStatus: true })} apps={APPS} />);
    expect(links()[1].textContent).toBe("Old NAS, under maintenance");
    // A broken ring, so the two read by shape as well as colour.
    expect(mark().className.split(" ")).toEqual(expect.arrayContaining(["outline-dashed", "outline-status-info"]));
    expect(mark().className).not.toContain("ring-status-down");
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
      // The review of #892 (#903): a keyboard left alone in them held them
      // for good. It holds them as the Hold button does, from its last key.
      fireEvent.keyDown(first, { key: "Tab" });
      fireEvent.focus(first);
      expect(rows().map(([on]) => on)).toEqual(["on", "off"]);
      // Brought on at once, not faded in over the last one (#947).
      const shownRow = () => document.querySelector<HTMLElement>('[data-ambient-row="on"]')!;
      expect(shownRow().style.transition).toBe("none");
      act(() => void vi.advanceTimersByTime(HOLD_MS - TICK_MS));
      expect(rows().map(([on]) => on)).toEqual(["on", "off"]);
      act(() => void vi.advanceTimersByTime(2 * TICK_MS));
      expect(rows().map(([on]) => on)).toEqual(["off", "on"]);
      // Turned by the clock, it fades as ever.
      expect(shownRow().style.transition).toBe("");
      // By a finger too, over them or on their dots (#1534: they promised a
      // second row that nothing brought).
      const nav = screen.getByRole("navigation", { name: "Favorites" });
      const finger = { clientY: 700, pointerId: 1, isPrimary: true, pointerType: "touch" };
      fireEvent.pointerDown(nav, { clientX: 300, ...finger });
      fireEvent.pointerUp(nav, { clientX: 180, ...finger });
      expect(rows().map(([on]) => on)).toEqual(["on", "off"]);
      act(() => void vi.advanceTimersByTime(HOLD_MS - TICK_MS));
      expect(rows().map(([on]) => on)).toEqual(["on", "off"]);
      const under = document.querySelector("[data-ambient-dots]")!;
      under.getBoundingClientRect = () => new DOMRect(500, 700, 24, 8);
      fireEvent.click(under.parentElement!, { clientX: 510, clientY: 720 });
      expect(rows().map(([on]) => on)).toEqual(["off", "on"]);
      // A key there brings its row back.
      fireEvent.keyDown(first, { key: "Enter" });
      expect(rows().map(([on]) => on)).toEqual(["on", "off"]);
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

// #904: a slow calendar held half the screen with one small line in it, then
// the whole screen was laid out again; and the foot came after the page,
// and moved the panels a finger's height.
describe("Ambient: nothing moves when what's slow arrives (#904)", () => {
  const news = { kind: "news" as const, id: "news", title: "Local news", items: [{ title: "Riverside park reopens", at: NOW }] };
  const note = { kind: "note" as const, id: "rules", title: "House rules", content: "Bay 3 is ours." };
  const numbers = { kind: "numbers" as const, id: "ambient.numbers", items: [{ name: "Power", value: "412", unit: "W" }] };
  const comingUp = { kind: "comingUp" as const, id: "ambient.coming-up" };
  // Four panels are two pages, which take turns; three are one, which doesn't.
  const four = (over: Partial<AmbientData> = {}) => data({ panels: [news, comingUp, note, numbers], ...over });
  const three = (over: Partial<AmbientData> = {}) => data({ panels: [news, comingUp, note], ...over });
  const stillRead = { events: null, eventsPending: true, late: true };
  const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
  // The fonts are in (jsdom has none to wait for), then the moment after.
  const settle = async () => {
    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(SETTLE_MS);
    });
  };
  const box = () => document.querySelector<HTMLElement>("[data-ambient-week]")!.parentElement!;
  // How tall the week's box stands while its calendar is read, as the stage
  // measures it: to the fraction of a pixel (#926).
  const stoodAt = (px: number) => {
    const own = HTMLElement.prototype.getBoundingClientRect;
    return vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (!this.hasAttribute("data-ambient-week-box")) return own.call(this);
      return { x: 0, y: 0, top: 0, left: 0, width: 0, right: 0, height: px, bottom: px, toJSON: () => ({}) } as DOMRect;
    });
  };
  const view = () => document.querySelector<HTMLElement>(".ambient")!;
  const foot = () => document.querySelector<HTMLElement>("[data-ambient-foot]");
  const days = () => [...document.querySelectorAll<HTMLElement>("[data-ambient-week] [data-day]")];
  const panels = () => [...document.querySelectorAll('[data-ambient-page="on"] [data-ambient-panel]')].map((p) => p.getAttribute("data-ambient-panel"));

  beforeEach(() => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: NOW });
  });

  it("reads a calendar where today's events will be, in the room an ordinary week takes", () => {
    render(<Ambient data={three(stillRead)} apps={APPS} />);
    const said = within(days()[0]).getByText("Reading the calendar…");
    // On its side, the three lines of its fullest day; upright and on a
    // phone, a second thing on one day and a long name on another, shared
    // between the rows.
    expect(said.className).toContain("wall-wide:min-h-[4.425em]");
    for (const day of days()) expect(day.className).toContain("py-[1.31em] wall-tall:py-[0.797em]");
    // And not the most a week could take, as it was.
    expect(box().getAttribute("data-ambient-week-box")).toBe("reading");
    expect(box().className).not.toContain("wall:h-(--share)");
    expect(box().style.height).toBe("");
  });

  it("gives up what a week of events would where the room it keeps doesn't fit: its rows closer, then a name's lines", () => {
    // Upright, the rows share one box. It holds the week once its rows are
    // closer and a long name is down to two lines.
    const rows = () => days()[0].className;
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
      return !this.matches("[data-ambient-week] > ul") ? 0 : rows().includes("py-[0.478em]") ? 100 : 200;
    });
    const client = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
    try {
      render(<Ambient data={three(stillRead)} apps={APPS} />);
      for (const day of days()) expect(day.className).toContain("wall-tall:py-[0.478em]");
      expect(within(days()[0]).getByText("Reading the calendar…")).toBeTruthy();
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it("keeps the week as tall as it stood when its events come, at the next turn too (#926)", () => {
    const tall = stoodAt(182.4);
    try {
      const { rerender } = render(<Ambient data={four(stillRead)} apps={APPS} />);
      expect(box().style.height).toBe("");
      rerender(<Ambient data={four()} apps={APPS} />);
      expect(screen.queryByText("Reading the calendar…")).toBeNull();
      expect(within(days()[0]).getByText("Lunch")).toBeTruthy();
      expect(box().getAttribute("data-ambient-week-box")).toBe("held");
      // Not a pixel off: held at a rounded one, the panels moved by that.
      expect(box().style.height).toBe("182.4px");
      for (const day of days()) expect(day.className).not.toContain("py-[1.31em]");
      // It used to grow to what its events take here, and move the panels.
      tick(TICK_MS);
      expect(box().getAttribute("data-ambient-week-box")).toBe("held");
      expect(box().style.height).toBe("182.4px");
    } finally {
      tall.mockRestore();
    }
  });

  it("never brings back the height a week stood at once it's let go", () => {
    const tall = stoodAt(182);
    try {
      // It answered with nothing on, and was let go at the turn; a refresh
      // then brings it an event, which is drawn in the room it has now.
      const { rerender } = render(<Ambient data={four(stillRead)} apps={APPS} />);
      rerender(<Ambient data={four({ events: [] })} apps={APPS} />);
      expect(box().style.height).toBe("182px");
      tick(TICK_MS);
      expect(box().style.height).toBe("");
      rerender(<Ambient data={four()} apps={APPS} />);
      expect(box().hasAttribute("data-ambient-week-box")).toBe(false);
      expect(box().style.height).toBe("");
    } finally {
      tall.mockRestore();
    }
  });

  // #905: "keeps what's on show" wasn't quite true. Under a hold the clock
  // went on counting, so what waits for a turn was let go at the next tick
  // all the same: the panels grew, a list lost a page, a note was set
  // again. And what a slow calendar brought was drawn in under the finger.
  // A hold now keeps all of it: what comes while it lasts joins the screen
  // when it's let go, and what waits for a turn waits for the first one
  // after that. (A hold lets go by itself, so nothing is kept for good.)
  it("keeps everything on show under a hold: what comes waits for it to be let go, and for the turn after", () => {
    const tall = stoodAt(182);
    try {
      const five = [news, comingUp, note, numbers, { ...note, id: "more", title: "More rules" }];
      const none = { countdowns: [], events: data().events!.slice(0, 2), panels: five };
      const { rerender } = render(<Ambient data={data({ ...stillRead, countdowns: [], panels: five })} apps={APPS} />);
      const hold = screen.getByRole("button", { name: "Hold what's on show" });
      fireEvent.click(hold);
      const shown = panels();
      // The calendar answers while the screen is held: nothing of it is
      // drawn yet, however many ticks go by.
      rerender(<Ambient data={data(none)} apps={APPS} />);
      for (let i = 0; i < 4; i++) {
        tick(TICK_MS);
        expect(screen.getAllByText("Reading the calendar…").length).toBeGreaterThan(0);
        expect(within(days()[0]).queryByText("Lunch")).toBeNull();
        expect(box().getAttribute("data-ambient-week-box")).toBe("reading");
        expect(panels()).toEqual(shown);
        expect(document.querySelector("[data-ambient-stage]")!.hasAttribute("data-held")).toBe(true);
      }
      // Let go, its events are on the week, which is kept as tall as it
      // stood, with Coming up beside it until the next turn.
      fireEvent.click(hold);
      expect(within(days()[0]).getByText("Lunch")).toBeTruthy();
      expect(box().getAttribute("data-ambient-week-box")).toBe("held");
      expect(box().style.height).toBe("182px");
      expect(screen.getByRole("region", { name: "Coming up" })).toBeTruthy();
      tick(TICK_MS);
      expect(box().style.height).toBe("182px");
      expect(screen.queryByRole("region", { name: "Coming up" })).toBeNull();
    } finally {
      tall.mockRestore();
    }
  });

  it("says a power cut under a hold, as the status ring goes on", () => {
    const five = { panels: [news, comingUp, note, numbers, { ...note, id: "more", title: "More rules" }] };
    const { rerender } = render(<Ambient data={data(five)} apps={APPS} />);
    fireEvent.click(screen.getByRole("button", { name: "Hold what's on show" }));
    const shown = panels();
    rerender(<Ambient data={data({ ...five, outages: ["On battery power: 62% full"] })} apps={APPS} />);
    expect(document.querySelector("[data-ambient-outage]")!.textContent).toBe("!On battery power: 62% full");
    expect(panels()).toEqual(shown);
  });

  it("doesn't let go under a hold of what waits for a turn, nor close the foot's room", async () => {
    const tall = stoodAt(182);
    try {
      // The calendar answered before the hold, with nothing on: the week is
      // kept until a turn.
      const { rerender } = render(<Ambient data={four(stillRead)} apps={APPS} />);
      rerender(<Ambient data={four({ events: [] })} apps={APPS} />);
      expect(box().style.height).toBe("182px");
      fireEvent.click(screen.getByRole("button", { name: "Hold what's on show" }));
      tick(5 * TICK_MS);
      expect(box().getAttribute("data-ambient-week-box")).toBe("held");
      expect(box().style.height).toBe("182px");
      // The first turn after it's let go.
      fireEvent.click(screen.getByRole("button", { name: "Hold what's on show" }));
      expect(box().style.height).toBe("182px");
      tick(TICK_MS);
      expect(box().style.height).toBe("");
    } finally {
      tall.mockRestore();
    }
  });

  it("doesn't hold the week at a height it stood at on a stage of another size", () => {
    // A tablet turned round while the week is held: the stage is measured
    // again, and what the week stood at on the other says nothing here.
    let stage = { width: 1200, height: 400 };
    const observed = new Set<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private measure: () => void) {
          observed.add(measure);
        }
        observe() {}
        disconnect() {
          observed.delete(this.measure);
        }
      }
    );
    const measure = (el: HTMLElement) =>
      el.hasAttribute("data-ambient-week-box") ? 182 : el.className.includes("--amb-panel-least") ? 120 : el.className.includes("--amb-panel)") ? 150 : el.className.includes("h-[var(--amb-week)]") ? 160 : 0;
    const spies = [
      stoodAt(182),
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
        return measure(this);
      }),
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(300),
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-ambient-stage") ? stage.height : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-ambient-stage") ? stage.width : 0;
      }),
    ];
    try {
      const { rerender } = render(<Ambient data={four(stillRead)} apps={APPS} />);
      rerender(<Ambient data={four()} apps={APPS} />);
      expect(box().getAttribute("data-ambient-week-box")).toBe("held");
      expect(box().style.height).toBe("182px");
      // A pixel of rounding isn't another stage.
      stage = { width: 1200, height: 401 };
      act(() => observed.forEach((again) => again()));
      expect(box().style.height).toBe("182px");
      stage = { width: 640, height: 900 };
      act(() => observed.forEach((again) => again()));
      expect(box().getAttribute("data-ambient-week-box")).toBe("held");
      expect(box().style.height).toBe("");
    } finally {
      for (const spy of spies) spy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("keeps the week where nothing takes turns too, and lets one with nothing on go at once", () => {
    const tall = stoodAt(182);
    try {
      // #926: with no turn to wait for, it grew the moment its events came.
      const { rerender } = render(<Ambient data={three(stillRead)} apps={APPS} />);
      rerender(<Ambient data={three()} apps={APPS} />);
      expect(box().getAttribute("data-ambient-week-box")).toBe("held");
      expect(box().style.height).toBe("182px");
      cleanup();
      const again = render(<Ambient data={three(stillRead)} apps={APPS} />);
      again.rerender(<Ambient data={three({ events: [] })} apps={APPS} />);
      expect(box().hasAttribute("data-ambient-week-box")).toBe(false);
      expect(box().style.height).toBe("");
    } finally {
      tall.mockRestore();
    }
  });

  it("fits a full week into that room until the turn, and only then gives it the stage", () => {
    // A stage with room for the week and a row of panels, and a week whose
    // box, while it shares the stage, holds one event a day (as in "gives
    // the stage in its turn to a week too full to share it").
    const measure = (el: HTMLElement) =>
      el.hasAttribute("data-ambient-week-box")
        ? 182
        : el.className.includes("--amb-panel-least")
          ? 120
          : el.className.includes("--amb-panel)")
            ? 150
            : el.className.includes("h-[var(--amb-week)]")
              ? 160
              : 0;
    const list = (el: HTMLElement) => el.matches("[data-ambient-week] > ul");
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      }
    );
    const spies = [
      stoodAt(182),
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
        return measure(this);
      }),
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(300),
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-ambient-stage") ? 400 : list(this) ? 40 : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-ambient-stage") ? 1200 : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
        if (!list(this) || this.className.includes("2.8vmin")) return 0;
        return 40 * Math.max(0, ...[...this.querySelectorAll("[data-day] ul")].map((ul) => ul.children.length));
      }),
    ];
    try {
      const week = () => document.querySelector("[data-ambient-week]")!;
      const events = Array.from({ length: 5 }, (_, n) => ({ summary: `Event ${n + 1}`, start: Date.parse(`2026-12-05T${18 + n}:00:00Z`), allDay: false }));
      const { rerender } = render(<Ambient data={four(stillRead)} apps={APPS} />);
      rerender(<Ambient data={four({ events })} apps={APPS} />);
      // Five pages of one in the room it's held in: it stays where it is.
      expect(box().getAttribute("data-ambient-week-box")).toBe("held");
      expect(week().closest("[data-ambient-page]")).toBeNull();
      expect(week().querySelectorAll("[data-week-page]")).toHaveLength(5);
      // At the turn it's let go, and found too full to share the stage.
      tick(TICK_MS);
      expect(week().closest("[data-ambient-page]")).not.toBeNull();
      expect(week().querySelector("[data-week-page]")).toBeNull();
    } finally {
      for (const spy of spies) spy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  // The review of #892 (#903): a feed that answered late with nothing to
  // show had its panel taken away at once, and the panels beside it moved.
  it("keeps a late feed's panel until the next turn when it answers with nothing to show", () => {
    const late = { kind: "news" as const, id: "news", title: "News", items: [], pending: true };
    const { rerender } = render(<Ambient data={four({ panels: [late, comingUp, note, numbers], late: true })} apps={APPS} />);
    expect(within(screen.getByRole("region", { name: "News" })).getByText("Reading the news…")).toBeTruthy();
    expect(panels()).toEqual(["news", "ambient.coming-up"]);
    const unread = { kind: "news" as const, id: "news", title: "Town feed", items: [], unread: true };
    rerender(<Ambient data={four({ panels: [unread, comingUp, note, numbers], troubles: ["Can't read Town feed"] })} apps={APPS} />);
    // It says so in its place, and its neighbours stay where they are.
    expect(within(screen.getByRole("region", { name: "Town feed" })).getByText("Can't be read just now")).toBeTruthy();
    expect(panels()).toEqual(["news", "ambient.coming-up"]);
    tick(TICK_MS);
    expect(screen.queryByRole("region", { name: "Town feed" })).toBeNull();
    expect(panels()).toEqual(["ambient.coming-up", "rules", "ambient.numbers"]);
    // One that had answered, with nothing, by the time the page was drawn
    // was never there.
    cleanup();
    render(<Ambient data={four({ panels: [{ kind: "news", id: "news", title: "News", items: [] }, comingUp, note, numbers] })} apps={APPS} />);
    expect(screen.queryByRole("region", { name: "News" })).toBeNull();
    expect(panels()).toEqual(["ambient.coming-up", "rules", "ambient.numbers"]);
  });

  it("keeps Coming up until the next turn when the calendar has nothing after this week", () => {
    const none = { countdowns: [], events: data().events!.slice(0, 2) };
    const { rerender } = render(<Ambient data={four({ ...stillRead, countdowns: [] })} apps={APPS} />);
    expect(within(screen.getByRole("region", { name: "Coming up" })).getByText("Reading the calendar…")).toBeTruthy();
    expect(panels()).toEqual(["news", "ambient.coming-up"]);
    rerender(<Ambient data={four(none)} apps={APPS} />);
    // It says so in its place, and its neighbours stay where they are.
    expect(within(screen.getByRole("region", { name: "Coming up" })).getByText("Nothing after this week")).toBeTruthy();
    expect(panels()).toEqual(["news", "ambient.coming-up"]);
    tick(TICK_MS);
    expect(screen.queryByRole("region", { name: "Coming up" })).toBeNull();
    expect(panels()).toEqual(["news", "rules", "ambient.numbers"]);
    // It was never there for a calendar that had answered with the page.
    cleanup();
    render(<Ambient data={four(none)} apps={APPS} />);
    expect(screen.queryByRole("region", { name: "Coming up" })).toBeNull();
    // And a note that goes by its name keeps it.
    cleanup();
    render(<Ambient data={four({ ...none, panels: [comingUp, { ...note, title: "Coming up" }] })} apps={APPS} />);
    expect(screen.getByRole("region", { name: "Coming up" }).getAttribute("data-ambient-panel")).toBe("rules");
  });

  // A page that's loaded: what's pinned on the tablet is read after the
  // first the screen shows.
  const load = (given: AmbientData, pinned: string[]) => {
    prefs.favorites = [];
    prefs.loaded = false;
    const drawn = render(<Ambient data={given} apps={APPS} />);
    prefs.favorites = pinned;
    prefs.loaded = true;
    drawn.rerender(<Ambient data={given} apps={APPS} />);
    return drawn;
  };
  afterEach(() => {
    prefs.favorites = ["plex", "gone", "nas"];
    prefs.loaded = true;
  });
  const PINNED = ["plex", "nas"];

  it("stands the Hold button alone where nothing is pinned, in the room the page was marked for", async () => {
    // #819: no line about pinning on the wall. Once what's pinned is read,
    // the foot is the Hold button's room, which a page marked as having
    // nothing pinned started with (--amb-foot-room is --amb-hold there).
    const { unmount } = load(four(), []);
    expect(screen.queryByText(/Pin /)).toBeNull();
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-hold)]");
    expect(screen.getByRole("button", { name: "Hold what's on show" })).toBeTruthy();
    await settle();
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-hold)]");
    unmount();
    // With nothing taking turns, nothing is left a moment after the page is
    // set, before the stage and the foot are first shown.
    load(three(), []);
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-hold)]");
    await settle();
    expect(view().hasAttribute("data-ambient-ready")).toBe(false);
    expect(foot()).toBeNull();
  });

  // The review of #904: `late` is so at every refresh while a source keeps
  // missing its deadline, and the foot waited on it, with nothing turning,
  // for ever: the room it kept was never let go.
  it("doesn't keep the foot's room for what's only slow, nor for ever for what's still being read", async () => {
    // Slow, and everything has answered before: a moment after the page is
    // set, as on any other.
    const slow = load(three({ late: true }), PINNED);
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-foot-room)]");
    await settle();
    expect(foot()!.className).not.toContain("--amb-foot-room");
    slow.unmount();
    // A calendar that has never answered may bring something that turns:
    // that's waited for.
    const pending = load(three(stillRead), PINNED);
    await settle();
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-foot-room)]");
    // Its answer is the end of the wait.
    pending.rerender(<Ambient data={three({ late: true })} apps={APPS} />);
    await settle();
    expect(foot()!.className).not.toContain("--amb-foot-room");
    pending.unmount();
    // So is a feed that hasn't. And one that never answers isn't waited on
    // for good.
    load(three({ late: true, panels: [{ ...news, items: [], pending: true }, comingUp, note] }), PINNED);
    await settle();
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-foot-room)]");
    tick(SETTLE_MOST_MS - SETTLE_MS - 1);
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-foot-room)]");
    tick(1);
    expect(foot()!.className).not.toContain("--amb-foot-room");
  });

  // The server can't know what a tablet has pinned, and the page's script
  // reads it after the first the screen shows: a line of script at the
  // view's start says which room the foot starts with, by this board's
  // apps (the review of #819: by any pin, a tablet with another board's
  // pinned kept the favorites' room on this one, over an empty band).
  it("marks the view with whether any of this board's apps is pinned, before it's drawn", () => {
    const view = document.createElement("div");
    const line = document.createElement("script");
    view.append(line);
    Object.defineProperty(document, "currentScript", { value: line, configurable: true });
    const run = () => new Function(pinsScript(["plex", "nas", "a</script><b>"]))();
    const marked = () => view.getAttribute("data-ambient-pins");
    try {
      localStorage.removeItem(FAVORITES_KEY);
      run();
      expect(marked()).toBe("none");
      localStorage.setItem(FAVORITES_KEY, "[]");
      run();
      expect(marked()).toBe("none");
      localStorage.setItem(FAVORITES_KEY, '["plex"]');
      run();
      expect(marked()).toBe("some");
      // Another board's apps pinned, and none of this one's.
      localStorage.setItem(FAVORITES_KEY, '["grafana"]');
      run();
      expect(marked()).toBe("none");
      localStorage.setItem(FAVORITES_KEY, '["grafana","a</script><b>"]');
      run();
      expect(marked()).toBe("some");
      // The review of #904: anything with a length counted as pinned. What
      // isn't a list of ids is nothing pinned, as the page itself reads it,
      // and breaks nothing.
      for (const junk of ["{not json", '"plex"', '{"length":2}', "7", "[5,null]", "null"]) {
        view.removeAttribute("data-ambient-pins");
        localStorage.setItem(FAVORITES_KEY, junk);
        run();
        expect([junk, marked()]).toEqual([junk, "none"]);
      }
      // It leaves no name behind it, and can't end the page's script early.
      expect("p" in globalThis).toBe(false);
      expect(pinsScript(["a</script><b>"])).not.toContain("</script>");
    } finally {
      localStorage.removeItem(FAVORITES_KEY);
      Object.defineProperty(document, "currentScript", { value: null, configurable: true });
    }
  });

  // The review of #904: the mark was made when the page loaded and never
  // again, so the ambient view come to from another page, after pinning or
  // unpinning there, kept the wrong room. The view marks itself once it
  // has read the favorites, by this board's.
  it("keeps the mark as this board's apps are pinned and unpinned", () => {
    const marked = () => document.querySelector(".ambient")!.getAttribute("data-ambient-pins");
    prefs.favorites = ["plex"];
    const { rerender } = render(<Ambient data={data()} apps={APPS} />);
    expect(marked()).toBe("some");
    prefs.favorites = ["grafana"];
    rerender(<Ambient data={data()} apps={APPS} />);
    expect(marked()).toBe("none");
    prefs.favorites = [];
    rerender(<Ambient data={data()} apps={APPS} />);
    expect(marked()).toBe("none");
    // Not before it has read them: the line of script's mark stands.
    prefs.loaded = false;
    cleanup();
    render(<Ambient data={data()} apps={APPS} />);
    expect(marked()).toBeNull();
    prefs.loaded = true;
    prefs.favorites = ["plex", "gone", "nas"];
  });

  it("draws the foot as it will stay where what's pinned is known from the start", async () => {
    // Come to from another page of the site: nothing to keep room for, and
    // nothing to let go.
    const pinned = render(<Ambient data={four()} apps={APPS} />);
    expect(screen.getByRole("navigation", { name: "Favorites" })).toBeTruthy();
    expect(foot()!.className).not.toContain("min-h");
    await settle();
    tick(TICK_MS);
    expect(foot()!.className).not.toContain("min-h");
    pinned.unmount();
    prefs.favorites = [];
    render(<Ambient data={four()} apps={APPS} />);
    expect(screen.queryByText(/Pin /)).toBeNull();
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-hold)]");
    expect(foot()!.className).not.toContain("--amb-foot-room");
    tick(TICK_MS);
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-hold)]");
  });

  // The mark can't say whose the favorites are: a tablet with another
  // board's pinned is drawn with a row's room, and has the hint to show.
  it("lets a row's room go once it's read that what's pinned is another board's", async () => {
    for (const given of [four({ favoriteIds: ["ha"] }), three({ favoriteIds: ["ha"] })]) {
      const { unmount } = load(given, ["plex", "nas"]);
      expect(screen.queryByRole("navigation", { name: "Favorites" })).toBeNull();
      expect(screen.queryByText(/Pin /)).toBeNull();
      // Read as the page's script starts, before the view is first shown.
      expect(foot()?.className ?? "").not.toContain("--amb-foot-room");
      expect(view().hasAttribute("data-ambient-ready")).toBe(false);
      unmount();
    }
    // With one of this board's, the favorites stand at the foot of theirs.
    load(four({ favoriteIds: ["ha"] }), ["plex", "ha"]);
    expect(screen.getByRole("navigation", { name: "Favorites" })).toBeTruthy();
    expect(foot()!.className).toContain("justify-end");
    tick(TICK_MS);
    expect(foot()!.className).not.toContain("--amb-foot-room");
  });

  // The room is a row whose names take two lines: with one line's, a
  // longer name pushed the panels up when the favorites came.
  it("stands the favorites in the same room, which closes up to them before they're first shown", async () => {
    prefs.favorites = [];
    prefs.loaded = false;
    const { rerender } = render(<Ambient data={four()} apps={APPS} />);
    expect(screen.queryByRole("navigation", { name: "Favorites" })).toBeNull();
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-foot-room)]");
    prefs.favorites = ["plex", "gone", "nas"];
    prefs.loaded = true;
    rerender(<Ambient data={four()} apps={APPS} />);
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-foot-room)]");
    await settle();
    expect(screen.getByRole("navigation", { name: "Favorites" })).toBeTruthy();
    expect(foot()!.className).not.toContain("--amb-foot-room");
    expect(view().hasAttribute("data-ambient-ready")).toBe(false);
    // While a calendar is still being read, the room waits for it, or for
    // the first turn.
    cleanup();
    load(four(stillRead), ["plex", "gone", "nas"]);
    await settle();
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-foot-room)]");
    tick(TICK_MS);
    expect(foot()!.className).not.toContain("--amb-foot-room");
  });

  // Once the view is on show, what the foot still keeps goes at a turn,
  // not the moment a late calendar answers: nothing moves under the eye.
  it("lets the foot's room go at the next turn when a calendar answers after the view is on show", async () => {
    const drawn = load(four(stillRead), ["plex", "gone", "nas"]);
    await settle();
    tick(READY_MS);
    expect(view().hasAttribute("data-ambient-ready")).toBe(true);
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-foot-room)]");
    drawn.rerender(<Ambient data={four()} apps={APPS} />);
    await settle();
    tick(SETTLE_MS);
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-foot-room)]");
    tick(TICK_MS);
    expect(foot()!.className).not.toContain("--amb-foot-room");
  });

  // #905: the Hold button came a moment after the line about pinning, and
  // pushed it aside.
  it("keeps the Hold button's place where nothing is pinned, alone, until it's plain nothing turns", async () => {
    // Something turns: the button, with nothing to balance at the other end.
    const { unmount } = load(four(), []);
    expect(screen.getByRole("button", { name: "Hold what's on show" })).toBeTruthy();
    expect(foot()!.querySelector("[data-ambient-balance]")).toBeNull();
    unmount();
    // Nothing turns: its place is kept, unseen and unsaid, until it's plain
    // that nothing will.
    load(three(), []);
    expect(screen.queryByRole("button", { name: "Hold what's on show" })).toBeNull();
    const kept = foot()!.querySelector('div[aria-hidden="true"]')!;
    expect(kept.className.split(" ")).toContain("invisible");
    expect(kept.textContent).toBe("Hold");
    await settle();
    expect(foot()).toBeNull();
  });

  it("keeps the Hold button's room on a board with panels and no apps to pin, until it's plain nothing turns", async () => {
    // Nothing turns: its room is there with the page, and goes a moment after.
    const { unmount } = render(<Ambient data={three({ favorites: false })} apps={APPS} />);
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-hold)]");
    expect(screen.queryByRole("button", { name: "Hold what's on show" })).toBeNull();
    await settle();
    expect(foot()).toBeNull();
    unmount();
    // Not while a calendar is still being read: what it brings may turn.
    const pending = render(<Ambient data={three({ favorites: false, ...stillRead })} apps={APPS} />);
    await settle();
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-hold)]");
    // But not for good (the review of #904: an empty box a finger high
    // stayed at the foot of the screen for as long as anything was slow).
    tick(SETTLE_MOST_MS);
    expect(foot()).toBeNull();
    pending.unmount();
    // And what's only slow isn't waited on at all.
    const slow = render(<Ambient data={three({ favorites: false, late: true })} apps={APPS} />);
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-hold)]");
    await settle();
    expect(foot()).toBeNull();
    slow.unmount();
    // Where something turns, the button stands in it.
    render(<Ambient data={four({ favorites: false })} apps={APPS} />);
    await settle();
    expect(foot()!.className).toContain("wall:min-h-[var(--amb-hold)]");
    expect(screen.getByRole("button", { name: "Hold what's on show" })).toBeTruthy();
  });
});

// #904: a board with only an empty calendar was a small clock, the date and
// "Nothing on this week" in the middle of a blank screen.
describe("Ambient: a board with little on it fills the screen (#904)", () => {
  const view = () => document.querySelector<HTMLElement>(".ambient")!;
  const clock = () => document.querySelector<HTMLElement>("[data-ambient-clock]")!;
  const days = () => [...document.querySelectorAll<HTMLElement>("[data-ambient-week] [data-day]")];

  it("sets the clock large in the middle of the screen where it's all there is", () => {
    const { unmount } = render(<Ambient data={bare({ events: [] })} apps={APPS} />);
    expect(view().getAttribute("data-ambient-bare")).toBe("clock");
    expect(view().querySelector("header")!.className).toContain("flex-1 justify-center");
    expect(clock().className).toContain("text-center");
    // In the unit the stylesheet makes larger for such a board.
    expect(within(clock()).getByText("10:00").className).toContain("var(--amb-cu)");
    expect(within(clock()).getByText("Nothing on this week").className).toContain("var(--amb-cu)");
    // With the whole height to stand in.
    expect(view().style.getPropertyValue("--amb-rest")).toBe("0");
    unmount();
    // Over its favorites too: in the middle of what they leave, and no
    // taller than that.
    const pinned = render(<Ambient data={bare({ events: [], favorites: true })} apps={APPS} />);
    expect(view().getAttribute("data-ambient-bare")).toBe("clock");
    expect(view().querySelector("header")!.className).toContain("flex-1 justify-center");
    expect(screen.getByRole("navigation", { name: "Favorites" })).toBeTruthy();
    expect(view().style.getPropertyValue("--amb-rest")).toBe("19");
    pinned.unmount();
    // What a full board has beside it goes in a row under it, on any
    // screen: the row is the clock's own.
    const beside = render(<Ambient data={bare({ status: true, clocks: [{ label: "London", timeZone: "Europe/London" }], troubles: ["Can't read the calendar"] })} apps={APPS} />);
    expect(view().getAttribute("data-ambient-bare")).toBe("clock");
    const row = clock().parentElement!;
    expect(row.className).toBe("flex w-full justify-center");
    expect(row.querySelector("[data-ambient-ring]")).toBeNull();
    const under = screen.getByRole("list", { name: "World clocks" }).parentElement!;
    expect(under.className).toContain("flex w-full flex-wrap");
    expect(under.querySelector("[data-ambient-ring]")).not.toBeNull();
    // A line that can't be read is set by the clock's size there (#905: it
    // was small print under a clock a third of the screen tall), and has
    // its room.
    expect(view().style.getPropertyValue("--amb-rest")).toBe("30");
    expect(screen.getByText("Can't read the calendar").className).toContain("var(--amb-cu)");
    beside.unmount();
    // And a clock alone.
    render(<Ambient data={bare()} apps={APPS} />);
    expect(view().getAttribute("data-ambient-bare")).toBe("clock");
  });

  it("gives a week of weather the room under the clock, each day with its sky in words and its high and low", () => {
    render(<Ambient data={data({ events: [], countdowns: [], panels: [] })} apps={APPS} />);
    expect(view().getAttribute("data-ambient-bare")).toBe("week");
    // The clock has its row to itself; the weather and the ring are under
    // it upright, and counted for the room they take beside it on its side.
    expect(view().style.getPropertyValue("--amb-beside")).toBe("2");
    expect(clock().parentElement!.querySelector("[data-ambient-ring], [data-ambient-weather]")).toBeNull();
    expect(view().querySelector("header")!.className).not.toContain("justify-center");
    const week = document.querySelector("[data-ambient-week]")!;
    expect(week.className).toContain("ambient-week-fill");
    expect(week.querySelector("ul")!.hasAttribute("data-fill")).toBe(true);
    expect(week.parentElement!.className).toContain("flex-1");
    expect(days()).toHaveLength(7);
    const [today, tomorrow] = days();
    expect(within(today).getByText("Today")).toBeTruthy();
    expect(within(today).getByText("Overcast")).toBeTruthy();
    expect(today.textContent).toContain("high58°low41°");
    expect(within(tomorrow).getByText("Rain")).toBeTruthy();
    expect(screen.queryByText(/Nothing on/)).toBeNull();
  });

  it("gives today the reading now where the forecast starts a day late", () => {
    const late = { ...FORECAST, daily: FORECAST.daily.slice(1) };
    render(<Ambient data={data({ initialForecast: late, events: [], countdowns: [], panels: [] })} apps={APPS} />);
    const [today] = days();
    expect(within(today).getByText("Clear")).toBeTruthy();
    expect(today.textContent).toContain("now72°");
  });

  // Favorites that take turns, a row of two at a time: something on the
  // view turns, though the board has little on it.
  const turning = (run: () => void) => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: NOW });
    prefs.favorites = ["plex", "nas", "ha", "pihole"];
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
      run();
    } finally {
      for (const spy of spies) spy.mockRestore();
      vi.unstubAllGlobals();
      prefs.favorites = ["plex", "gone", "nas"];
    }
  };
  const tick = () => act(() => void vi.advanceTimersByTime(TICK_MS));
  const comingUp = { kind: "comingUp" as const, id: "ambient.coming-up" };
  const stillRead = { events: null, eventsPending: true, late: true, countdowns: [], panels: [comingUp] };
  const empty = { events: [], countdowns: [], panels: [comingUp] };

  // The review of #904: a calendar that answered with nothing on turned the
  // board into one with little on it the moment it did, clock and all.
  it("waits for the next turn to lay the screen out anew when a slow calendar answers with nothing on", () => {
    turning(() => {
      const { rerender } = render(<Ambient data={data(stillRead)} apps={APPS} />);
      expect(screen.getByRole("button", { name: "Hold what's on show" })).toBeTruthy();
      expect(view().hasAttribute("data-ambient-bare")).toBe(false);
      const header = view().querySelector("header")!.innerHTML;
      rerender(<Ambient data={data(empty)} apps={APPS} />);
      // Until the turn it's drawn from what it had, as it was: the clock
      // and what's beside it, the week being read, Coming up in its place.
      expect(view().hasAttribute("data-ambient-bare")).toBe(false);
      expect(view().querySelector("header")!.innerHTML).toBe(header);
      expect(document.querySelector("[data-fill]")).toBeNull();
      expect(document.querySelector("[data-ambient-week-box]")!.getAttribute("data-ambient-week-box")).toBe("reading");
      expect(screen.getByRole("region", { name: "Coming up" })).toBeTruthy();
      tick();
      // Then all of it at once: the clock large, the week of weather with
      // the stage, and no panel kept on it.
      expect(view().getAttribute("data-ambient-bare")).toBe("week");
      expect(document.querySelector("[data-fill]")).not.toBeNull();
      expect(screen.queryByText("Reading the calendar…")).toBeNull();
      expect(screen.queryByRole("region", { name: "Coming up" })).toBeNull();
      // With nothing kept on it for another turn.
      const box = document.querySelector("[data-ambient-week]")!.parentElement!;
      expect(box.className).toContain("flex-1");
      expect(box.hasAttribute("data-ambient-week-box")).toBe(false);
    });
  });

  it("does the same without the weather, where the clock becomes the page", () => {
    turning(() => {
      const { rerender } = render(<Ambient data={bare({ ...stillRead, favorites: true })} apps={APPS} />);
      rerender(<Ambient data={bare({ ...empty, favorites: true })} apps={APPS} />);
      expect(view().hasAttribute("data-ambient-bare")).toBe(false);
      expect(document.querySelector("[data-ambient-week]")).not.toBeNull();
      expect(screen.queryByText("Nothing on this week")).toBeNull();
      tick();
      expect(view().getAttribute("data-ambient-bare")).toBe("clock");
      expect(document.querySelector("[data-ambient-stage]")).toBeNull();
      expect(screen.getByText("Nothing on this week")).toBeTruthy();
    });
  });

  it("and the other way, when a calendar that couldn't be read turns up something on", () => {
    turning(() => {
      const unsure = { ...empty, eventsUnsure: true, troubles: ["Can't read one of the calendars"] };
      const { rerender } = render(<Ambient data={data(unsure)} apps={APPS} />);
      expect(view().getAttribute("data-ambient-bare")).toBe("week");
      rerender(<Ambient data={data({ countdowns: [], panels: [comingUp] })} apps={APPS} />);
      expect(view().getAttribute("data-ambient-bare")).toBe("week");
      expect(document.querySelector("[data-fill]")).not.toBeNull();
      expect(screen.queryByText("Lunch")).toBeNull();
      expect(screen.getByText("Can't read one of the calendars")).toBeTruthy();
      tick();
      expect(view().hasAttribute("data-ambient-bare")).toBe(false);
      expect(document.querySelector("[data-fill]")).toBeNull();
      expect(screen.getByText("Lunch")).toBeTruthy();
      expect(screen.queryByText("Can't read one of the calendars")).toBeNull();
      // What changes nothing of how it's laid out doesn't wait.
      rerender(<Ambient data={data({ countdowns: [], panels: [comingUp], troubles: ["Can't read the news"] })} apps={APPS} />);
      expect(screen.getByText("Can't read the news")).toBeTruthy();
    });
  });

  it("lays it out at once where nothing takes turns: there's no turn to wait for, and it changes once", () => {
    const { rerender } = render(<Ambient data={data(stillRead)} apps={APPS} />);
    expect(view().hasAttribute("data-ambient-bare")).toBe(false);
    rerender(<Ambient data={data(empty)} apps={APPS} />);
    expect(view().getAttribute("data-ambient-bare")).toBe("week");
    expect(document.querySelector("[data-fill]")).not.toBeNull();
    expect(screen.queryByRole("region", { name: "Coming up" })).toBeNull();
    rerender(<Ambient data={data({ countdowns: [], panels: [comingUp] })} apps={APPS} />);
    expect(view().hasAttribute("data-ambient-bare")).toBe(false);
    expect(screen.getByText("Lunch")).toBeTruthy();
  });

  it("keeps the clock's own time while the rest waits", () => {
    turning(() => {
      // Five seconds to the minute.
      vi.setSystemTime(NOW + 55_000);
      const { rerender } = render(<Ambient data={data(stillRead)} apps={APPS} />);
      expect(within(clock()).getByText("10:00")).toBeTruthy();
      rerender(<Ambient data={data(empty)} apps={APPS} />);
      act(() => void vi.advanceTimersByTime(6_000));
      expect(within(clock()).getByText("10:01")).toBeTruthy();
      expect(view().hasAttribute("data-ambient-bare")).toBe(false);
      expect(screen.getAllByText("Reading the calendar…")).toHaveLength(2);
      act(() => void vi.advanceTimersByTime(4_000));
      expect(view().getAttribute("data-ambient-bare")).toBe("week");
      expect(within(clock()).getByText("10:01")).toBeTruthy();
    });
  });

  // The review of #904: the favorites' room was counted on a board with a
  // favorites row and no app to pin, where the foot draws nothing.
  it("counts the favorites' room only where there are apps to pin", () => {
    const none = render(<Ambient data={bare({ events: [], favorites: true })} apps={[]} />);
    expect(view().getAttribute("data-ambient-bare")).toBe("clock");
    expect(document.querySelector("[data-ambient-foot]")).toBeNull();
    expect(view().style.getPropertyValue("--amb-rest")).toBe("0");
    none.unmount();
    // Nor where they stand in for apps cards that show none.
    const stood = render(<Ambient data={bare({ events: [], favorites: true, favoriteIds: [] })} apps={APPS} />);
    expect(view().style.getPropertyValue("--amb-rest")).toBe("0");
    stood.unmount();
    // Nor where the only ones to pin are hidden from this person (#1056).
    prefs.hidden = new Set(["nas"]);
    try {
      render(<Ambient data={bare({ events: [], favorites: true, favoriteIds: ["nas"] })} apps={APPS} />);
      expect(document.querySelector("[data-ambient-foot]")).toBeNull();
      expect(view().style.getPropertyValue("--amb-rest")).toBe("0");
    } finally {
      prefs.hidden = new Set();
    }
  });

  // The review of #904: a sky with no words for it left an empty line.
  it("keeps the room of a sky it has no words for, and draws no empty line", () => {
    const odd = { ...FORECAST, daily: FORECAST.daily.map((d, i) => (i === 2 ? { ...d, code: 1234 } : d)) };
    render(<Ambient data={data({ initialForecast: odd, events: [], countdowns: [], panels: [] })} apps={APPS} />);
    const lines = (day: HTMLElement) => [...day.querySelectorAll("p")].map((p) => p.textContent);
    expect(lines(days()[1])).toHaveLength(3);
    expect(lines(days()[2])).toHaveLength(2);
    for (const day of days()) for (const line of lines(day)) expect(line).not.toBe("");
    const room = days()[2].querySelector("[data-ambient-wordless]")!;
    expect(room.getAttribute("aria-hidden")).toBe("true");
    expect(room.className).toContain("wall-wide:min-h-[2.5em]");
    expect(room.className).toBe(within(days()[1]).getByText("Rain").parentElement!.className);
  });

  it("is an ordinary board as soon as there's a panel, something on, or a calendar still to read", () => {
    for (const some of [data(), data({ countdowns: [], panels: [] }), data({ events: null, eventsPending: true, countdowns: [], panels: [] }), bare({ panels: [{ kind: "note", id: "n", title: "", content: "Bay 3." }] })]) {
      const { unmount } = render(<Ambient data={some} apps={APPS} />);
      expect(view().hasAttribute("data-ambient-bare")).toBe(false);
      expect(document.querySelector("[data-fill]")).toBeNull();
      expect(within(clock()).getByText("10:00").className).toContain("var(--amb-cu)");
      unmount();
    }
  });
});
