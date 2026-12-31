import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CALENDAR_MEMORY_KEY, addDays, type CalendarEntry, type CalendarPageData, type CalendarSource } from "@/lib/calendar-page";

// The calendar page (#839): today's header, the three views, the sources'
// chips, an entry's details, and what an admin with no calendar is offered.
const SITE = { latitude: 41.9, longitude: -87.6, isDefault: true };
const prefs = vi.hoisted(() => ({ location: {} as { latitude: number; longitude: number; label?: string; isDefault: boolean } }));
vi.mock("@/components/PrefsProvider", () => ({ useLocalePrefs: () => ({ timezone: "UTC", units: "imperial", siteUnits: "imperial", zoneTag: "", ...prefs }) }));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, useSearchParams: () => new URLSearchParams(window.location.search) }));
const { default: CalendarPageView } = await import("./CalendarPageView");

const TODAY = "2026-12-17";
const NOW = Date.parse(`${TODAY}T12:00:00Z`);
const at = (day: string, time = "00:00") => Date.parse(`${day}T${time}:00Z`);

const SOURCES: CalendarSource[] = [
  { id: "holidays", kind: "holidays", label: "Holidays", color: 4 },
  { id: "feed:family", kind: "feed", label: "Family", color: 1 },
  { id: "episodes", kind: "episodes", label: "Episodes", color: 7 },
];
const ENTRIES: CalendarEntry[] = [
  { id: "f0-0", source: "feed:family", title: "Bin day", start: at(TODAY), allDay: true },
  { id: "f0-1", source: "feed:family", title: "Dentist", start: at("2026-12-18", "15:00"), end: at("2026-12-18", "15:45"), allDay: false, where: "High Street", notes: "Bring the form" },
  { id: "e0", source: "episodes", title: "Severance", start: at(TODAY, "20:00"), allDay: false, detail: "S02E03 · Who Is Alive?" },
  { id: "h0", source: "holidays", title: "Christmas Day", start: at("2026-12-25"), allDay: true, detail: "Public holiday, United States" },
  { id: "f0-2", source: "feed:family", title: "School holidays", start: at("2027-01-10"), allDay: true },
];

function page(over: Partial<CalendarPageData> = {}): CalendarPageData {
  const from = addDays(TODAY, -70);
  const days = Array.from({ length: 201 }, (_, i) => addDays(from, i));
  return {
    now: NOW,
    from,
    to: addDays(TODAY, 130),
    placeZone: "UTC",
    place: "Chicago",
    southern: false,
    sources: SOURCES,
    entries: ENTRIES,
    sun: Object.fromEntries(days.map((d) => [d, [at(d, "13:13"), at(d, "22:21")] as [number, number]])),
    moon: Object.fromEntries(days.map((d) => [d, (d === "2026-12-23" ? [4, 100] : [3, 55]) as [number, number]])),
    nextMoons: { full: at("2026-12-23", "19:28"), new: at("2027-01-07", "20:24") },
    weather: { units: "imperial", now: { temperature: 54.2, code: 3, isDay: true }, days: { [TODAY]: { code: 3, max: 58, min: 41, precip: 10 }, "2026-12-18": { code: 61, max: 59, min: 42, precip: 80 } } },
    holidaysFor: "United States",
    hasFeed: true,
    ...over,
  };
}

// The screen's width, as the page asks it.
function screenIs(phone: boolean) {
  window.matchMedia = ((query: string) => ({ matches: phone, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
}
const view = () => screen.getByRole("group", { name: "Calendar view" });
const pressed = (group: HTMLElement) => within(group).getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);
const rowsIn = (el: HTMLElement) => [...el.querySelectorAll("li")].map((li) => li.textContent);
// The views, under the header: their own headings, not the header's.
const views = () => within(document.getElementById("calendar-views")!);

beforeEach(() => {
  window.localStorage.clear();
  prefs.location = SITE;
  window.history.replaceState(null, "", "/calendar");
  screenIs(false);
  Element.prototype.scrollIntoView = () => {};
});

describe("today's header (#839)", () => {
  it("sets the date large and lists what's on, with the weather, the sun and the moon", () => {
    render(<CalendarPageView data={page()} admin={false} />);
    const today = screen.getByRole("heading", { level: 2, name: "Thursday, December 17, 2026" });
    const header = today.closest("section")!;
    expect(header.querySelector("time")?.getAttribute("datetime")).toBe(TODAY);
    // Drawn as the rest of the page writes a date: the month, then the day.
    expect(today.textContent).toBe("ThursdayDecember172026");
    expect(rowsIn(header)).toEqual(["All day, All dayBin day, Family", "8:00 PM, 8:00 PMSeverance, S02E03 · Who Is Alive?, Episodes"]);
    expect(header.textContent).toContain("54°F");
    expect(header.textContent).toContain("Overcast, high 58° / low 41°");
    expect(header.textContent).toContain("Sunrise 1:13 PM");
    expect(header.textContent).toContain("Sunset 10:21 PM");
    expect(header.textContent).toContain("9 h 8 min of daylight");
    expect(header.textContent).toContain("Waxing gibbous, 55% lit");
    expect(header.textContent).toContain("Full moon on Wednesday, December 23");
    expect(within(header).getByRole("link", { name: /Forecast/ }).getAttribute("href")).toBe("/weather");
  });

  // #1476: the site's forecast, for someone who had set a place of their own.
  it("has the forecast of a place someone set for themselves, and says whose sky each is", async () => {
    prefs.location = { latitude: 47.6, longitude: -122.3, label: "Seattle", isDefault: false };
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        return Response.json({
          utc_offset_seconds: 0,
          current: { time: `${TODAY}T12:00`, temperature_2m: 44.4, relative_humidity_2m: 80, weather_code: 61, is_day: 1, apparent_temperature: 40, wind_speed_10m: 5, precipitation: 0 },
          hourly: { time: [], temperature_2m: [], weather_code: [], precipitation_probability: [], is_day: [] },
          daily: { time: [TODAY], weather_code: [61], temperature_2m_max: [47], temperature_2m_min: [39], precipitation_probability_max: [90], sunrise: [`${TODAY}T07:50`], sunset: [`${TODAY}T16:20`], uv_index_max: [1], precipitation_sum: [0.2], wind_speed_10m_max: [9] },
        });
      })
    );
    try {
      render(<CalendarPageView data={page()} admin={false} />);
      const header = screen.getByRole("heading", { level: 2, name: "Thursday, December 17, 2026" }).closest("section")!;
      // The site's until it's in, not blank, and not under the other's name.
      expect(header.textContent).toContain("54°F");
      expect(header.textContent).not.toContain("Seattle");
      await screen.findByText("Seattle");
      expect(asked[0]).toContain("latitude=47.6");
      expect(header.textContent).toContain("44°F");
      expect(header.textContent).toContain("high 47° / low 39°");
      expect(header.textContent).toContain("Chicago");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("says nothing's on, and what's next, on a day without any", () => {
    render(<CalendarPageView data={page({ entries: ENTRIES.filter((e) => !e.id.startsWith("f0-0") && e.id !== "e0") })} admin={false} />);
    const header = screen.getByRole("heading", { level: 2, name: /Thursday, December 17, 2026/ }).closest("section")!;
    expect(header.textContent).toContain("Nothing on today.");
    expect(header.textContent).toContain("Next: Dentist, tomorrow");
  });

  it("lists a long event that began months ago, and gives its own dates in its details", async () => {
    const user = userEvent.setup();
    const leave: CalendarEntry = { id: "f0-9", source: "feed:family", title: "Parental leave", start: at("2026-09-01"), end: at("2027-02-01"), allDay: true };
    render(<CalendarPageView data={page({ entries: [leave] })} admin={false} />);
    const header = screen.getByRole("heading", { level: 2, name: /Thursday, December 17, 2026/ }).closest("section")!;
    await user.click(within(header).getByRole("button", { name: /Parental leave/ }));
    const dialog = screen.getByRole("dialog", { name: "Parental leave" });
    expect(dialog.textContent).toContain("September 1, 2026 – January 31, 2027");
  });

  it("lists an announcement begun yesterday that's on until it's taken down", () => {
    const water: CalendarEntry = { id: "n0", source: "notices", title: "Water off", detail: "Notice", start: at("2026-12-16", "08:00"), allDay: false, untilRemoved: true };
    render(<CalendarPageView data={page({ sources: [...SOURCES, { id: "notices", kind: "notices", label: "Announcements", color: 3 }], entries: [water] })} admin={false} />);
    const header = screen.getByRole("heading", { level: 2, name: /Thursday, December 17, 2026/ }).closest("section")!;
    expect(rowsIn(header)).toEqual(["All day, All dayWater off, Notice, Announcements"]);
  });

  it("names the sun's clock where it isn't the reader's (#1150)", () => {
    render(<CalendarPageView data={page({ placeZone: "America/Chicago" })} admin={false} />);
    expect(screen.getByRole("heading", { level: 2, name: /Thursday, December 17, 2026/ }).closest("section")!.textContent).toMatch(/daylightChicago time/);
  });

  it("names the sun's clock where it can't be the place's own (#1261)", () => {
    render(<CalendarPageView data={page({ placeZone: "UTC", otherClock: true, place: "Sydney, New South Wales, AU" })} admin={false} />);
    expect(screen.getByRole("heading", { level: 2, name: /Thursday, December 17, 2026/ }).closest("section")!.textContent).toMatch(/daylightSydney, New South Wales, AU, UTC time/);
  });

  it("goes without the weather where it's off, and still has the sun and the moon", () => {
    render(<CalendarPageView data={page({ weather: null })} admin={false} />);
    const header = screen.getByRole("heading", { level: 2, name: /Thursday, December 17, 2026/ }).closest("section")!;
    expect(within(header).queryByRole("link", { name: /Forecast/ })).toBeNull();
    expect(header.textContent).toContain("Sunrise");
    expect(header.textContent).toContain("Waxing gibbous");
  });
});

describe("the views (#839)", () => {
  it("opens on the month on a wide screen, with today in full beside it", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    expect(pressed(view())).toEqual(["Month"]);
    expect(screen.getByRole("heading", { level: 2, name: "December 2026" })).toBeTruthy();
    const month = screen.getByRole("group", { name: "December 2026" });
    const today = within(month).getByRole("button", { name: "Thursday, December 17, 2 events" });
    expect(today.getAttribute("aria-pressed")).toBe("true");
    expect(today.getAttribute("aria-current")).toBe("date");
    const day = () => views().getByRole("heading", { level: 3 }).closest("section")!;
    expect(views().getByRole("heading", { level: 3 }).textContent).toBe("Today, Thursday, December 17");
    // The header lists today already: pressed, it's listed here too (#1150).
    expect(rowsIn(day())).toEqual([]);
    expect(day().textContent).toContain("2 things on today, at the top of the page.");
    await user.click(today);
    // All day first, then by the clock, whatever the source.
    expect(rowsIn(day())).toEqual(["All day, All dayBin day, Family", "8:00 PM, 8:00 PMSeverance, S02E03 · Who Is Alive?, Episodes"]);
    expect(day().textContent).toContain("Sunrise, sunset1:13 PM – 10:21 PM");
    expect(day().textContent).toContain("Waxing gibbous, 55%");
    // What the weather card says of its days too (#1476).
    expect(day().textContent).toContain("Chance of rain or snow10%");

    await user.click(within(month).getByRole("button", { name: "Friday, December 25, 1 event" }));
    expect(views().getByRole("heading", { level: 3 }).textContent).toBe("Friday, December 25");
    expect(rowsIn(day())).toEqual(["All day, All dayChristmas Day, Public holiday, United States, Holidays"]);
    await user.click(within(month).getByRole("button", { name: "Monday, December 14" }));
    expect(day().textContent).toContain("Nothing on this day.");
  });

  // #1476: in December's last week the grid had January 1 and 2 with no weather.
  it("has the forecast on the days beside the month too", () => {
    const now = at("2026-12-29", "15:00");
    const week = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [addDays("2026-12-29", i), { code: 3, max: 58 + i, min: 41, precip: 0 }]));
    render(<CalendarPageView data={page({ now, weather: { units: "imperial", now: null, days: week } })} admin={false} />);
    const month = screen.getByRole("group", { name: "December 2026" });
    const cell = (name: RegExp) => within(month).getByRole("button", { name }).parentElement!.textContent;
    expect(cell(/December 31/)).toContain("high 60°");
    expect(cell(/January 1/)).toContain("high 61°");
    expect(cell(/January 2/)).toContain("high 62°");
  });

  it("is one Tab stop in the month, the arrow keys moving between its days", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    const month = screen.getByRole("group", { name: "December 2026" });
    const days = within(month).getAllByRole("button").filter((b) => b.hasAttribute("data-rove-item") && !b.hasAttribute("disabled"));
    expect(days).toHaveLength(31);
    expect(days.filter((b) => b.tabIndex === 0).map((b) => b.getAttribute("aria-label"))).toEqual(["Thursday, December 17, 2 events"]);
    within(month).getByRole("button", { name: /Thursday, December 17/ }).focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Friday, December 18, 1 event");
    await user.keyboard("{Enter}");
    expect(views().getByRole("heading", { level: 3 }).textContent).toBe("Tomorrow, Friday, December 18");
    // Home and End go to the week's ends, as far as the month goes (#1244).
    const on = () => (document.activeElement as HTMLElement).dataset.calendarDay;
    await user.keyboard("{Home}");
    expect(on()).toBe("2026-12-13");
    await user.keyboard("{End}");
    expect(on()).toBe("2026-12-19");
    // A day of the months either side isn't one to land on, only to press.
    expect(within(month).getByRole("button", { name: "Monday, November 30" }).tabIndex).toBe(-1);
  });

  it("pages the month and comes back with Today", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    const todayButton = screen.getByRole("button", { name: "Today" });
    expect(todayButton.hasAttribute("disabled")).toBe(true);
    await user.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("heading", { level: 2, name: "January 2027" })).toBeTruthy();
    expect(views().getByRole("heading", { level: 3 }).textContent).toBe("Friday, January 1");
    await user.click(todayButton);
    expect(screen.getByRole("heading", { level: 2, name: "December 2026" })).toBeTruthy();
    expect(views().getByRole("heading", { level: 3 }).textContent).toBe("Today, Thursday, December 17");
    // As far as the page was sent whole, and no further: it starts on
    // October 8 and ends on April 26, so not into October or April.
    await user.click(screen.getByRole("button", { name: "Previous month" }));
    expect(screen.getByRole("heading", { level: 2, name: "November 2026" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous month" }).hasAttribute("disabled")).toBe(true);
    for (let i = 0; i < 4; i++) await user.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("heading", { level: 2, name: "March 2027" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next month" }).hasAttribute("disabled")).toBe(true);
  });

  it("shows a month or a week read whole after the agenda's been paged to the end", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    await user.click(within(view()).getByRole("button", { name: "Agenda" }));
    const next = () => screen.getByRole("button", { name: "Next week" });
    for (let i = 0; i < 30 && !next().hasAttribute("disabled"); i++) await user.click(next());
    expect(screen.getByRole("heading", { level: 2, name: "From Monday, April 26" })).toBeTruthy();
    await user.click(within(view()).getByRole("button", { name: "Month" }));
    expect(screen.getByRole("heading", { level: 2, name: "March 2027" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next month" }).hasAttribute("disabled")).toBe(true);
    await user.click(within(view()).getByRole("button", { name: "Week" }));
    expect(screen.getByRole("heading", { level: 2, name: "Apr\u00a018 – 24,\u00a02027" })).toBeTruthy();
  });

  it("lists the week's seven days, each with what's on it", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    await user.click(within(view()).getByRole("button", { name: "Week" }));
    expect(screen.getByRole("heading", { level: 2, name: "Dec\u00a013 – 19,\u00a02026" })).toBeTruthy();
    const days = views().getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(days).toEqual(["Sun13Sunday, December 13", "Mon14Monday, December 14", "Tue15Tuesday, December 15", "Wed16Wednesday, December 16", "Thu17Today, Thursday, December 17", "Fri18Friday, December 18", "Sat19Saturday, December 19"]);
    const friday = views().getByRole("heading", { level: 3, name: /Fri/ }).closest("li")!;
    expect(friday.textContent).toContain("Dentist");
    expect(friday.textContent).toContain("High Street");
    const sunday = views().getByRole("heading", { level: 3, name: /Sun/ }).closest("li")!;
    expect(sunday.textContent).toContain("Nothing on.");
    // The sun's times said in full, so they can't be read as a weekday.
    expect(friday.textContent).toContain("Sunrise 1:13 PM, Sunset 10:21 PM");
    expect(friday.textContent).not.toMatch(/Sun \d/);
    await user.click(screen.getByRole("button", { name: "Next week" }));
    expect(screen.getByRole("heading", { level: 2, name: "Dec\u00a020 – 26,\u00a02026" })).toBeTruthy();
    expect(views().getByRole("heading", { level: 3, name: /Fri/ }).closest("li")!.textContent).toContain("Christmas Day");
  });

  it("opens a phone on the agenda, from today on", () => {
    screenIs(true);
    render(<CalendarPageView data={page()} admin={false} />);
    expect(pressed(view())).toEqual(["Agenda"]);
    expect(screen.getByRole("heading", { level: 2, name: "From Thursday, December 17" })).toBeTruthy();
    expect(views().getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Today, Thursday, December 17",
      "Tomorrow, Friday, December 18",
      "Friday, December 25",
      "Sunday, January 10",
    ]);
  });

  it("doesn't list today again under the header that lists it whole (#1150)", () => {
    screenIs(true);
    render(<CalendarPageView data={page()} admin={false} />);
    const today = views().getByRole("heading", { level: 3, name: /Today/ }).closest("li")!;
    expect(today.textContent).toContain("2 things on today, at the top of the page.");
    expect(today.textContent).not.toContain("Bin day");
    // More than the header lists, and the agenda lists the rest.
    const many = Array.from({ length: 6 }, (_, i): CalendarEntry => ({ id: `m${i}`, source: "feed:family", title: `Thing ${i}`, start: at(TODAY, `0${i}:00`), allDay: false }));
    cleanup();
    render(<CalendarPageView data={page({ entries: many })} admin={false} />);
    const busy = views().getByRole("heading", { level: 3, name: /Today/ }).closest("li")!;
    expect(busy.textContent).toContain("4 of today's are at the top of the page; the rest:");
    expect(rowsIn(busy).map((r) => r.match(/Thing \d/)?.[0])).toEqual(["Thing 0", "Thing 1"]);
  });

  it("starts this week from today where its days are one under another (#1150)", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    await user.click(within(view()).getByRole("button", { name: "Week" }));
    const folded = () => views().getAllByRole("listitem").filter((li) => li.className.includes("max-lg:hidden") && li.querySelector("h3")).length;
    const earlier = views().getByRole("button", { name: "Earlier this week" });
    expect(folded()).toBe(4);
    await user.click(earlier);
    expect(earlier.getAttribute("aria-expanded")).toBe("true");
    expect(folded()).toBe(0);
    // Another week has none behind today to fold.
    await user.click(screen.getByRole("button", { name: "Next week" }));
    expect(views().queryByRole("button", { name: "Earlier this week" })).toBeNull();
  });

  it("goes on into the months either side with the keyboard, as far as the calendar goes (#1150)", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    const on = () => (document.activeElement as HTMLElement).dataset.calendarDay;
    screen.getByRole("button", { name: /^Thursday, December 17/ }).focus();
    await user.keyboard("{PageDown}");
    expect(on()).toBe("2027-01-17");
    expect(screen.getByRole("heading", { level: 2, name: "January 2027" })).toBeTruthy();
    within(screen.getByRole("group", { name: "January 2027" })).getByRole("button", { name: "Friday, January 1" }).focus();
    await user.keyboard("{ArrowLeft}");
    expect(on()).toBe("2026-12-31");
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowUp}");
    expect(on()).toBe("2026-12-26");
    await user.keyboard("{PageDown}{PageDown}{PageDown}{PageDown}{PageDown}{PageDown}");
    expect(on()).toBe("2027-03-26");
    expect(document.getElementById("calendar-views")!.textContent).toContain("The calendar goes no further than this month.");
  });

  it("turns to the month before or after with a press on one of its days (#1244)", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    await user.click(screen.getByRole("button", { name: "Friday, January 1" }));
    expect(screen.getByRole("heading", { level: 2, name: "January 2027" })).toBeTruthy();
    expect(views().getByRole("heading", { level: 3 }).textContent).toBe("Friday, January 1");
    // Not to one the page wasn't sent whole: it ends on April 26.
    await user.click(screen.getByRole("button", { name: "Next month" }));
    await user.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("button", { name: "Thursday, April 1" }).hasAttribute("disabled")).toBe(true);
  });

  it("keeps the day it's turned to in the address, for Back (#1244)", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<CalendarPageView data={page()} admin={false} />);
    await user.click(screen.getByRole("button", { name: "Next month" }));
    const said = window.location.search;
    expect(said).toMatch(/^\?day=2027-01-/);
    unmount();
    render(<CalendarPageView data={page()} admin={false} />);
    expect(screen.getByRole("heading", { level: 2, name: "January 2027" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Thursday, January 14" }));
    cleanup();
    render(<CalendarPageView data={page()} admin={false} />);
    expect(views().getByRole("heading", { level: 3 }).textContent).toBe("Thursday, January 14");
    await user.click(screen.getByRole("button", { name: "Today" }));
    expect(window.location.search).toBe("");
    cleanup();
    window.history.replaceState(null, "", "/calendar?day=2027-02-31");
    render(<CalendarPageView data={page()} admin={false} />);
    expect(screen.getByRole("heading", { level: 2, name: "December 2026" })).toBeTruthy();
  });

  // #1248's try-out: a day pressed on a board's card opened off the screen, and
  // on a phone not at all where it had nothing on.
  it("opens on the day in the address, with it on the screen", () => {
    window.innerHeight = 800;
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled(this.id || this.getAttribute("data-day-card"));
    };
    const rect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = () => ({ top: 900, bottom: 1100, height: 200, left: 0, right: 390, width: 390, x: 0, y: 900, toJSON: () => ({}) }) as DOMRect;
    try {
      window.history.replaceState(null, "", "/calendar?day=2026-12-29");
      const { unmount } = render(<CalendarPageView data={page()} admin={false} />);
      expect(scrolled.mock.calls.flat()).toEqual(["calendar-views", "2026-12-29"]);
      unmount();
      screenIs(true);
      render(<CalendarPageView data={page()} admin={false} />);
      expect(views().getAllByRole("heading", { level: 3 })[0].textContent).toBe("Tuesday, December 29");
      expect(views().getByText("Nothing on.")).toBeTruthy();
      cleanup();
      scrolled.mockClear();
      window.history.replaceState(null, "", "/calendar");
      render(<CalendarPageView data={page()} admin={false} />);
      expect(scrolled).not.toHaveBeenCalled();
    } finally {
      HTMLElement.prototype.getBoundingClientRect = rect;
    }
  });

  it("outlines the day it was opened on in the week, until the week is turned", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/calendar?day=2026-12-29");
    render(<CalendarPageView data={page()} admin={false} />);
    await user.click(within(view()).getByRole("button", { name: "Week" }));
    const outlined = () => [...document.querySelectorAll("[data-day-card].outline-2")].map((d) => d.getAttribute("data-day-card"));
    expect(outlined()).toEqual(["2026-12-29"]);
    await user.click(screen.getByRole("button", { name: "Previous week" }));
    expect(outlined()).toEqual([]);
    window.history.replaceState(null, "", "/calendar");
  });

  it("tells two of the same name on a day apart by their times (#1244)", () => {
    const run = (id: string, time: string): CalendarEntry => ({ id, source: "feed:family", title: "School run", start: at("2026-12-18", time), allDay: false });
    render(<CalendarPageView data={page({ entries: [...ENTRIES, run("a", "08:30"), run("b", "15:15")] })} admin={false} />);
    const cell = within(screen.getByRole("group", { name: "December 2026" }));
    expect(cell.getAllByText(/School run/).map((e) => e.textContent)).toEqual(["8:30 AM School run", "3:15 PM School run"]);
    expect(cell.getByText("Dentist").textContent).toBe("Dentist");
  });

  it("shows what's on in the days either side of the month (#1150)", () => {
    const newYear: CalendarEntry = { id: "h1", source: "holidays", title: "New Year's Day", start: at("2027-01-01"), allDay: true };
    render(<CalendarPageView data={page({ entries: [newYear] })} admin={false} />);
    expect(within(screen.getByRole("group", { name: "December 2026" })).getByText("New Year's Day")).toBeTruthy();
  });

  it("opens a neighbouring month's day from its +more, but not past the calendar's end (#1150)", async () => {
    const user = userEvent.setup();
    const busy = (day: string) => Array.from({ length: 5 }, (_, i): CalendarEntry => ({ id: `${day}${i}`, source: "feed:family", title: `Thing ${i}`, start: at(day, `0${i}:00`), allDay: false }));
    render(<CalendarPageView data={page({ entries: [...busy("2027-01-02"), ...busy("2027-04-02")] })} admin={false} />);
    await user.click(screen.getByRole("button", { name: "+2 more" }));
    expect(document.activeElement?.textContent).toBe("Saturday, January 2");
    expect(rowsIn(document.activeElement!.closest("section")!)).toHaveLength(5);
    await user.click(screen.getByRole("button", { name: "Next month" }));
    await user.click(screen.getByRole("button", { name: "Next month" }));
    expect(views().getByText("+2 more")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "+2 more" })).toBeNull();
  });

  it("folds a phone's calendar chips under one button that says how many are shown (#1150)", async () => {
    const user = userEvent.setup();
    screenIs(true);
    render(<CalendarPageView data={page()} admin={false} />);
    const fold = screen.getByRole("button", { name: "Showing all 3 calendars" });
    const chips = document.getElementById(fold.getAttribute("aria-controls")!)!;
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(chips.className).toContain("max-sm:hidden");
    await user.click(fold);
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(chips.className).not.toContain("max-sm:hidden");
    await user.click(within(chips).getByRole("button", { name: /Episodes/ }));
    expect(screen.getByRole("button", { name: "Showing 2 of 3 calendars" })).toBeTruthy();
  });

  it("lists the days the forecast reaches with their weather, with nothing on them too", async () => {
    screenIs(true);
    const week = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [addDays(TODAY, i), { code: 3, max: 58 + i, min: 41, precip: i === 5 ? null : 0 }]));
    render(<CalendarPageView data={page({ sources: [], entries: [], weather: { units: "imperial", now: null, days: week } })} admin={false} />);
    const days = views().getAllByRole("heading", { level: 3 });
    expect(days).toHaveLength(7);
    expect(days[6].textContent).toBe("Wednesday, December 23");
    const last = days[6].closest("li")!;
    expect(last.textContent).toContain("Overcast, high 64°, low 41°, 0% chance of rain or snow");
    expect(last.textContent).toContain("Nothing on.");
    // One not forecast isn't a dry day.
    expect(days[5].closest("li")!.textContent).not.toContain("chance of rain");
    expect(last.querySelector('[data-moon="Full moon"]')).toBeTruthy();
  });

  it("lists today in the agenda with nothing on it, and says when there's nothing at all", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page({ entries: [ENTRIES[3]] })} admin={false} />);
    await user.click(within(view()).getByRole("button", { name: "Agenda" }));
    expect(views().getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Today, Thursday, December 17", "Tomorrow, Friday, December 18", "Friday, December 25"]);
    expect(views().getByRole("heading", { level: 3, name: /Today/ }).closest("li")!.textContent).toContain("Nothing on today.");
  });

  it("remembers the view on the device", async () => {
    const user = userEvent.setup();
    const first = render(<CalendarPageView data={page()} admin={false} />);
    await user.click(within(view()).getByRole("button", { name: "Week" }));
    expect(JSON.parse(window.localStorage.getItem(CALENDAR_MEMORY_KEY)!)).toEqual({ hidden: [], view: "week" });
    first.unmount();
    // A phone that was left on the week opens on it, not the agenda.
    screenIs(true);
    render(<CalendarPageView data={page()} admin={false} />);
    expect(pressed(view())).toEqual(["Week"]);
  });
});

describe("where the focus goes (#839)", () => {
  const focused = () => document.activeElement as HTMLElement;
  const busy = (day: string, n: number): CalendarEntry[] =>
    Array.from({ length: n }, (_, i) => ({ id: `b${day}${i}`, source: "feed:family", title: `Thing ${i + 1}`, start: at(day, `${String(9 + i).padStart(2, "0")}:00`), allDay: false }));

  it("goes to what the view shows after Today, and to the button back once paging goes no further", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    await user.click(screen.getByRole("button", { name: "Next month" }));
    expect(focused().getAttribute("aria-label")).toBe("Next month");
    await user.click(screen.getByRole("button", { name: "Today" }));
    expect(focused().tagName).toBe("H2");
    expect(focused().textContent).toBe("December 2026");
    // To March, the last month the page has whole: the button disables
    // itself, and the focus goes to Previous.
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("button", { name: "Next month" }).hasAttribute("disabled")).toBe(true);
    expect(focused().getAttribute("aria-label")).toBe("Previous month");
  });

  it("goes to the day in full from a day's +more, and to today's from the header's And more today", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page({ entries: [...busy("2026-12-22", 5), ...busy(TODAY, 6)] })} admin={false} />);
    const month = screen.getByRole("group", { name: "December 2026" });
    await user.click(within(month).getByRole("button", { name: "+2 more" }));
    expect(focused().textContent).toBe("Tuesday, December 22");
    await user.click(screen.getByRole("button", { name: "And 2 more today" }));
    expect(focused().textContent).toBe("Today, Thursday, December 17");
    expect(focused().closest("#calendar-views")).toBeTruthy();
  });

  it("goes to the first day Show more adds", async () => {
    const user = userEvent.setup();
    const days = Array.from({ length: 20 }, (_, i) => addDays(TODAY, i + 1));
    render(<CalendarPageView data={page({ entries: days.flatMap((d) => busy(d, 1)) })} admin={false} />);
    await user.click(within(view()).getByRole("button", { name: "Agenda" }));
    await user.click(screen.getByRole("button", { name: "Show more" }));
    // Today and the thirteen days after it were listed; the fifteenth is new.
    expect(focused().textContent).toBe("Thursday, December 31");
  });

  it("goes to what adding a calendar answered, and stays on the button while it's adding", async () => {
    const user = userEvent.setup();
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))));
    render(<CalendarPageView data={page({ sources: [], entries: [], hasFeed: false, addTo: { boards: [{ id: "home", name: "Home", who: { level: "everyone", named: 0 } }], chosen: "home" } })} admin />);
    await user.type(screen.getByRole("textbox", { name: "Calendar address" }), "https://cal.example.test/nope.ics");
    await user.click(screen.getByRole("button", { name: "Add calendar" }));
    expect(focused().textContent).toBe("Adding…");
    await act(async () => answer(new Response(JSON.stringify({ error: "That address didn't answer with a calendar: HTTP 404." }), { status: 422 })));
    expect(focused().getAttribute("role")).toBe("alert");
    expect(focused().textContent).toContain("HTTP 404");
    vi.unstubAllGlobals();
  });
});

describe("a day picked in the month, on a phone (#839)", () => {
  // The grid ends at 400px; the day in full is under it, past a phone's
  // 844px less its bottom bar.
  const laidOut = (panelTop: number) => {
    const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 390, width: 390, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const month = screen.getByRole("group", { name: "December 2026" }).parentElement!;
    const panel = views().getByRole("heading", { level: 3 }).closest("section")!.parentElement!;
    month.getBoundingClientRect = () => rect(0, 400);
    panel.getBoundingClientRect = () => rect(panelTop, 300);
    const scrolled = vi.fn();
    panel.scrollIntoView = scrolled;
    return scrolled;
  };
  beforeEach(() => {
    window.innerHeight = 844;
    delete document.documentElement.dataset.motion;
  });

  it("is brought into view when it's out of sight, smoothly unless motion is off", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    let scrolled = laidOut(700);
    await user.click(screen.getByRole("button", { name: "Friday, December 25, 1 event" }));
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest", behavior: "smooth" });
    document.documentElement.dataset.motion = "off";
    scrolled = laidOut(700);
    await user.click(screen.getByRole("button", { name: "Monday, December 14" }));
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest", behavior: "auto" });
  });

  it("stays put when it's in sight already, or beside the month", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    let scrolled = laidOut(420);
    await user.click(screen.getByRole("button", { name: "Friday, December 25, 1 event" }));
    expect(scrolled).not.toHaveBeenCalled();
    scrolled = laidOut(0);
    await user.click(screen.getByRole("button", { name: "Monday, December 14" }));
    expect(scrolled).not.toHaveBeenCalled();
  });
});

describe("the sources' chips (#839)", () => {
  it("hides a source's entries everywhere, and remembers it on the device", async () => {
    const user = userEvent.setup();
    const first = render(<CalendarPageView data={page()} admin={false} />);
    const chips = screen.getByRole("group", { name: "Show on the calendar" });
    expect(pressed(chips)).toEqual(["Holidays", "Family", "Episodes"]);
    await user.click(within(chips).getByRole("button", { name: "Episodes" }));
    expect(pressed(chips)).toEqual(["Holidays", "Family"]);
    expect(screen.queryByText("Severance")).toBeNull();
    expect(screen.getByRole("button", { name: "Thursday, December 17, 1 event" })).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem(CALENDAR_MEMORY_KEY)!)).toEqual({ hidden: ["episodes"] });
    first.unmount();
    render(<CalendarPageView data={page()} admin={false} />);
    expect(pressed(screen.getByRole("group", { name: "Show on the calendar" }))).toEqual(["Holidays", "Family"]);
    expect(screen.queryByText("Severance")).toBeNull();
    // And back.
    await user.click(within(screen.getByRole("group", { name: "Show on the calendar" })).getByRole("button", { name: "Episodes" }));
    expect(screen.getAllByText("Severance").length).toBeGreaterThan(0);
  });

  it("says a day's nothing is among the calendars shown, once a chip hides some", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    const chips = screen.getByRole("group", { name: "Show on the calendar" });
    for (const name of ["Holidays", "Family", "Episodes"]) await user.click(within(chips).getByRole("button", { name }));
    const header = screen.getByRole("heading", { level: 2, name: /Thursday, December 17, 2026/ }).closest("section")!;
    expect(header.textContent).toContain("Nothing on today among the calendars shown.");
    expect(views().getByRole("heading", { level: 3 }).closest("section")!.textContent).toContain("Nothing on this day among the calendars shown.");
    await user.click(within(view()).getByRole("button", { name: "Week" }));
    expect(views().getAllByRole("heading", { level: 3 })[0].closest("li")!.textContent).toContain("Nothing on among the calendars shown.");
    // All shown again, a day with nothing on says just that.
    for (const name of ["Holidays", "Family", "Episodes"]) await user.click(within(chips).getByRole("button", { name }));
    expect(views().getAllByRole("heading", { level: 3 })[0].closest("li")!.textContent).toContain("Nothing on.");
  });

  // #1476: today has the most of what's switched off, and said nothing of it.
  it("says what they leave out of today, in the page's header and in today's own card, in every view", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(CALENDAR_MEMORY_KEY, JSON.stringify({ hidden: ["episodes"] }));
    render(<CalendarPageView data={page()} admin={false} />);
    const off = "1 more from Episodes, which is switched off here.";
    const header = screen.getByRole("heading", { level: 2, name: /Thursday, December 17, 2026/ });
    expect(within(header.closest("section")!).getByText(off)).toBeTruthy();
    expect(within(views().getByRole("heading", { level: 3 }).closest("section")!).getByText(off)).toBeTruthy();
    for (const name of ["Week", "Agenda"]) {
      await user.click(within(view()).getByRole("button", { name }));
      expect(within(document.querySelector<HTMLElement>(`[data-day-card="${TODAY}"]`)!).getByText(off)).toBeTruthy();
    }
    // Where the button was, the keyboard is on the day it's under.
    await user.click(within(document.querySelector<HTMLElement>(`[data-day-card="${TODAY}"]`)!).getByRole("button", { name: "Show it" }));
    expect(document.activeElement).toBe(document.querySelector(`[data-day-card="${TODAY}"] [data-day-heading]`));
    expect(screen.queryByText(/switched off here/)).toBeNull();
  });

  it("gives the header's date the keyboard, after its Show it", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(CALENDAR_MEMORY_KEY, JSON.stringify({ hidden: ["episodes"] }));
    render(<CalendarPageView data={page()} admin={false} />);
    const header = screen.getByRole("heading", { level: 2, name: /Thursday, December 17, 2026/ });
    await user.click(within(header.closest("section")!).getByRole("button", { name: "Show it" }));
    expect(document.activeElement).toBe(header);
    expect(within(header.closest("section")!).getByText("Severance")).toBeTruthy();
  });

  it("says it of a day in the agenda with nothing else on", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(CALENDAR_MEMORY_KEY, JSON.stringify({ hidden: ["feed:family", "episodes"] }));
    render(<CalendarPageView data={page()} admin={false} />);
    await user.click(within(view()).getByRole("button", { name: "Agenda" }));
    const friday = document.querySelector<HTMLElement>('[data-day-card="2026-12-18"]')!;
    expect(friday.textContent).toContain("Nothing on among the calendars shown.1 thing from Family, which is switched off here.");
    expect(document.querySelector(`[data-day-card="${TODAY}"]`)!.textContent).toContain("2 things from Family and Episodes, which are switched off here.");
  });

  // #1476: a card has everything, and the page it opened left some out.
  it("says what they leave out of a day opened from a card, and shows it", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(CALENDAR_MEMORY_KEY, JSON.stringify({ hidden: ["episodes", "holidays", "movies"] }));
    window.history.replaceState(null, "", `/calendar?day=${TODAY}`);
    render(<CalendarPageView data={page()} admin={false} />);
    expect(views().getByText("1 more from Episodes, which is switched off here.")).toBeTruthy();
    await user.click(views().getByRole("button", { name: "Show it" }));
    expect(views().getAllByText("Severance").length).toBeGreaterThan(0);
    expect(views().queryByText(/switched off here/)).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(CALENDAR_MEMORY_KEY)!).hidden).toEqual(["holidays", "movies"]);
  });

  it("keeps one hidden that isn't on the page just now", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(CALENDAR_MEMORY_KEY, JSON.stringify({ hidden: ["movies"] }));
    render(<CalendarPageView data={page()} admin={false} />);
    await user.click(within(screen.getByRole("group", { name: "Show on the calendar" })).getByRole("button", { name: "Holidays" }));
    expect(JSON.parse(window.localStorage.getItem(CALENDAR_MEMORY_KEY)!).hidden).toEqual(["movies", "holidays"]);
  });

  it("says a calendar that couldn't be read, and shows no chips for one source alone", () => {
    render(<CalendarPageView data={page({ sources: [{ ...SOURCES[1], unread: true }], entries: [] })} admin={false} />);
    expect(screen.queryByRole("group", { name: "Show on the calendar" })).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Couldn't read Family just now, so what's on it isn't here.");
  });

  // Redrawn while CtrlCenter restarted, a tablet's went to the browser's own
  // error page and stayed there, as a board's did (#1488).
  it("is drawn again each minute while CtrlCenter answers, and stays as it is while it doesn't", async () => {
    vi.useFakeTimers();
    let up = false;
    vi.stubGlobal("fetch", async () => (up ? Response.json({ started: 1 }) : Promise.reject(new TypeError("Failed to fetch"))));
    try {
      router.refresh.mockClear();
      render(<CalendarPageView data={page()} admin={false} />);
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(router.refresh).not.toHaveBeenCalled();
      up = true;
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(router.refresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("says one that's still loading, and draws the page again to show it, a few times at most", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => Response.json({ started: 1 }));
    try {
      router.refresh.mockClear();
      const late = page({ sources: [SOURCES[0], { ...SOURCES[1], late: true }] });
      const { rerender } = render(<CalendarPageView data={late} admin={false} />);
      expect(within(screen.getByRole("group", { name: "Show on the calendar" })).getByRole("button", { name: /Family/ }).textContent).toContain("loading…");
      expect(router.refresh).not.toHaveBeenCalled();
      for (let i = 1; i <= 6; i++) {
        await act(() => vi.advanceTimersByTimeAsync(3_000));
        // Each draw is the server's new page, still late.
        rerender(<CalendarPageView data={{ ...late, now: late.now + i }} admin={false} />);
      }
      expect(router.refresh).toHaveBeenCalledTimes(4);
      // Once they're in, one late later, such as a calendar just added, is
      // drawn again for too.
      rerender(<CalendarPageView data={page({ now: late.now + 10 })} admin={false} />);
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(router.refresh).toHaveBeenCalledTimes(4);
      const added = page({ now: late.now + 11, sources: [...SOURCES, { id: "feed:new", kind: "feed", label: "Work", color: 6, late: true }] });
      rerender(<CalendarPageView data={added} admin={false} />);
      await act(() => vi.advanceTimersByTimeAsync(3_000));
      expect(router.refresh).toHaveBeenCalledTimes(5);
      cleanup();
      router.refresh.mockClear();
      render(<CalendarPageView data={page({ sources: [{ ...SOURCES[1], late: true }], entries: [] })} admin={false} />);
      expect(screen.getByRole("status").textContent).toBe("Still waiting for Family.");
      cleanup();
      router.refresh.mockClear();
      render(<CalendarPageView data={page()} admin={false} />);
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(router.refresh).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe("an entry's details (#839)", () => {
  it("opens on a press with when, where, the notes and the calendar, and closes on Escape", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    await user.click(within(view()).getByRole("button", { name: "Agenda" }));
    const opener = screen.getByRole("button", { name: /Dentist/ });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Dentist" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const said = Object.fromEntries([...dialog.querySelectorAll("dl > div")].map((row) => [row.querySelector("dt")!.textContent, row.querySelector("dd")!.textContent]));
    expect(said).toEqual({ When: "Friday, December 18, 3:00 – 3:45 PM", Where: "High Street", Notes: "Bring the form", From: "Family" });
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Close" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    // Back to what opened it.
    expect(document.activeElement).toBe(opener);
  });

  it("says what a release or a holiday is, and nothing it wasn't told", async () => {
    const user = userEvent.setup();
    render(<CalendarPageView data={page()} admin={false} />);
    const header = screen.getByRole("heading", { level: 2, name: /Thursday, December 17, 2026/ }).closest("section")!;
    await user.click(within(header).getByRole("button", { name: /Severance/ }));
    const dialog = screen.getByRole("dialog", { name: "Severance" });
    expect(dialog.textContent).toContain("S02E03 · Who Is Alive?");
    expect(dialog.textContent).toContain("Thursday, December 17, 8:00 PM");
    expect(dialog.textContent).toContain("Episodes");
    expect(dialog.querySelector("a")).toBeNull();
    expect(within(dialog).queryByText("Where")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("draws an announcement's notes from its markdown, as text and links only", async () => {
    const user = userEvent.setup();
    const notice: CalendarEntry = { id: "n0", source: "notices", title: "Router swap", detail: "Maintenance", notes: "Wi-Fi is **down** <script>x</script>", markdown: true, start: at(TODAY, "21:00"), end: at(TODAY, "22:00"), allDay: false };
    render(<CalendarPageView data={page({ sources: [...SOURCES, { id: "notices", kind: "notices", label: "Announcements", color: 3 }], entries: [notice] })} admin={false} />);
    await user.click(screen.getAllByRole("button", { name: /Router swap/ })[0]);
    const dialog = screen.getByRole("dialog", { name: "Router swap" });
    expect(dialog.querySelector("strong")?.textContent).toBe("down");
    expect(dialog.querySelector("script")).toBeNull();
    expect(dialog.textContent).toContain("<script>x</script>");
  });
});

describe("with no calendar and no events (#839)", () => {
  const HOME = { id: "home", name: "Home", who: { level: "everyone", named: 0 } } as const;
  const INFRA = { id: "infra", name: "Infra", who: { level: "admins", named: 0 } } as const;
  const FAMILY = { id: "family", name: "Family", who: { level: "some", named: 2 } } as const;
  const bare = (addTo: CalendarPageData["addTo"] = { boards: [HOME], chosen: "home" }) =>
    page({ sources: [], entries: [], hasFeed: false, holidaysFor: "", weather: null, addTo });

  it("is still a page: today, the sun and the moon, and a month to look through", () => {
    render(<CalendarPageView data={bare()} admin={false} />);
    const header = screen.getByRole("heading", { level: 2, name: /Thursday, December 17, 2026/ }).closest("section")!;
    expect(header.textContent).toContain("Nothing on today.");
    expect(header.textContent).not.toContain("Next:");
    expect(header.textContent).toContain("Sunrise");
    expect(screen.getByRole("group", { name: "December 2026" })).toBeTruthy();
    // The full moon is marked on its day.
    expect(screen.getByRole("group", { name: "December 2026" }).querySelector('[data-moon="Full moon"]')).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Show on the calendar" })).toBeNull();
    // Nothing of the admin's for anyone else.
    expect(screen.queryByRole("heading", { name: "Add a calendar" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Admin/ })).toBeNull();
  });

  it("offers an admin a field to paste a calendar's address into, says who will see it, and where it went", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ board: "Home", who: { level: "everyone", named: 0 }, upcoming: 3 }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<CalendarPageView data={bare()} admin />);
    const card = screen.getByRole("heading", { name: "Add a calendar" }).closest("section")!;
    // One board: nothing to choose, but it's named before anything's added.
    expect(within(card).queryByRole("combobox")).toBeNull();
    const field = screen.getByRole("textbox", { name: "Calendar address" });
    expect(card.textContent).toContain("It goes on Home, which everyone can open, signed in or not: anyone will see this calendar's events and their notes.");
    expect(field.getAttribute("aria-describedby")?.split(" ")).toHaveLength(2);
    await user.type(field, "https://cal.example.test/family.ics");
    await user.click(screen.getByRole("button", { name: "Add calendar" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/calendar", expect.objectContaining({ method: "POST", body: JSON.stringify({ url: "https://cal.example.test/family.ics", board: "home" }) }));
    expect((await screen.findByRole("status")).textContent).toContain("Added, as a Calendar card on Home, which everyone can open, signed in or not.");
    expect(screen.getByRole("link", { name: "Admin → General" }).getAttribute("href")).toBe("/admin/general#settings-card-calendar-page");
    vi.unstubAllGlobals();
  });

  it("lets the admin choose another board, saying who can open each, and adds it there", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ board: "Infra", who: INFRA.who, upcoming: 0 }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<CalendarPageView data={bare({ boards: [HOME, INFRA, FAMILY], chosen: "home" })} admin />);
    const card = screen.getByRole("heading", { name: "Add a calendar" }).closest("section")!;
    const board = within(card).getByRole("combobox", { name: "Board" }) as HTMLSelectElement;
    // The one it would go on unasked is chosen to start with.
    expect(board.value).toBe("home");
    expect([...board.options].map((o) => o.textContent)).toEqual(["Home — Everyone", "Infra — Admins only", "Family — Admins and 2 more"]);
    expect(card.textContent).toContain("anyone will see this calendar's events and their notes");
    await user.selectOptions(board, "family");
    expect(card.textContent).toContain("It goes on Family, which admins and 2 more can open: they'll see this calendar's events and their notes.");
    await user.selectOptions(board, "infra");
    expect(card.textContent).toContain("It goes on Infra, which only admins can open: only they will see this calendar's events.");
    expect(document.getElementById(board.getAttribute("aria-describedby")!)?.textContent).toContain("only admins");
    await user.type(screen.getByRole("textbox", { name: "Calendar address" }), "https://cal.example.test/ops.ics");
    await user.click(screen.getByRole("button", { name: "Add calendar" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/calendar", expect.objectContaining({ body: JSON.stringify({ url: "https://cal.example.test/ops.ics", board: "infra" }) }));
    expect((await screen.findByRole("status")).textContent).toContain("Added, as a Calendar card on Infra, which only admins can open. It has no upcoming events yet.");
    vi.unstubAllGlobals();
  });

  it("says why an address wasn't added", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "That address didn't answer with a calendar: HTTP 404. Check it's the calendar's iCal address." }), { status: 422 })));
    render(<CalendarPageView data={bare()} admin />);
    await user.type(screen.getByRole("textbox", { name: "Calendar address" }), "https://cal.example.test/nope.ics");
    await user.click(screen.getByRole("button", { name: "Add calendar" }));
    expect((await screen.findByRole("alert")).textContent).toContain("didn't answer with a calendar: HTTP 404");
    vi.unstubAllGlobals();
  });

  it("doesn't offer it to an admin who has a calendar, or to anyone else", () => {
    render(<CalendarPageView data={bare()} admin={false} />);
    expect(screen.queryByRole("heading", { name: "Add a calendar" })).toBeNull();
    cleanup();
    render(<CalendarPageView data={page()} admin />);
    expect(screen.queryByRole("heading", { name: "Add a calendar" })).toBeNull();
    expect(screen.getByRole("link", { name: "Admin → General" })).toBeTruthy();
  });
});
