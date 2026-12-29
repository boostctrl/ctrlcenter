import { describe, it, expect } from "vitest";
import { calendarSchema } from "./schema/widgets";
import {
  addDays,
  aheadRows,
  isDay,
  weekKeyDay,
  canPage,
  clampDay,
  dayBounds,
  dayLength,
  daysApart,
  entriesByDay,
  entryDays,
  entryOver,
  entryTimeOn,
  entryWhen,
  formatDay,
  monthStart,
  monthWeeks,
  pageDay,
  readCalendarMemory,
  relativeDay,
  rowWords,
  viewDay,
  viewLabel,
  weekOf,
  weekdayNames,
  type CalendarEntry,
  type CalendarSource,
  CALENDAR_COLORS,
  FEED_COLORS,
  SOURCE_COLORS,
  headerEntries,
  monthKeyDay,
} from "./calendar-page";
import { contrast } from "./color";

const at = (iso: string) => Date.parse(iso);
const entry = (over: Partial<CalendarEntry>): CalendarEntry => ({ id: "x", source: "feed:a", title: "Event", start: 0, allDay: false, ...over });
// What a page made on December 17, 2026 covers.
const [FROM, TO] = ["2026-10-08", "2027-04-26"];

describe("the calendar page's dates (#839)", () => {
  it("steps and measures dates across a month, a year and a leap day", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(daysApart("2026-12-17", "2027-01-01")).toBe(15);
    expect(daysApart("2026-12-17", "2026-12-10")).toBe(-7);
  });

  it("gives a date's week, Sunday first", () => {
    expect(weekOf("2026-12-17")).toEqual(["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"]);
    expect(weekOf("2026-12-13")[0]).toBe("2026-12-13");
    expect(weekOf("2027-01-01")[0]).toBe("2026-12-27");
  });

  it("starts a week on Monday where that's chosen (#1408)", () => {
    expect(weekOf("2026-12-17", "monday")).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    // A Sunday ends its week, and a Monday starts one.
    expect(weekOf("2026-12-13", "monday")[0]).toBe("2026-12-07");
    expect(weekOf("2026-12-14", "monday")[0]).toBe("2026-12-14");
    expect(weekdayNames("monday")).toEqual(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
    expect(weekdayNames()[0]).toBe("Sunday");
  });

  it("finds a month's first day, months on and back", () => {
    expect(monthStart("2026-12-17")).toBe("2026-12-01");
    expect(monthStart("2026-12-17", 1)).toBe("2027-01-01");
    expect(monthStart("2026-01-31", -1)).toBe("2025-12-01");
    expect(monthStart("2026-12-17", 14)).toBe("2028-02-01");
  });

  it("lays a month out in whole weeks, with its neighbours' days", () => {
    const december = monthWeeks("2026-12-17");
    expect(december).toHaveLength(5);
    expect(december[0][0]).toBe("2026-11-29");
    expect(december[4][6]).toBe("2027-01-02");
    // February 2026 starts on a Sunday and fits four weeks exactly.
    expect(monthWeeks("2026-02-10")).toHaveLength(4);
    // May 2026 starts on a Friday and runs into a sixth.
    expect(monthWeeks("2026-05-01")).toHaveLength(6);
    expect(monthWeeks("2026-05-01").flat()).toContain("2026-05-31");
    // From Monday: February 2026, which starts on a Sunday, takes a fifth
    // week, and June 2026, which starts on a Monday, has no day before it.
    const february = monthWeeks("2026-02-10", "monday");
    expect(february.map((w) => w[0])).toEqual(["2026-01-26", "2026-02-02", "2026-02-09", "2026-02-16", "2026-02-23"]);
    expect(monthWeeks("2026-06-10", "monday")[0][0]).toBe("2026-06-01");
    expect(monthWeeks("2026-06-10")[0][0]).toBe("2026-05-31");
  });

  it("writes a date out without a zone moving it", () => {
    expect(formatDay("2026-12-17")).toBe("Thursday, December 17");
    expect(formatDay("2026-01-01", { month: "long", year: "numeric" })).toBe("January 2026");
  });

  it("knows where a day begins and ends in a zone, a short one included", () => {
    expect(dayBounds("2026-12-17", "UTC")).toEqual([at("2026-12-17T00:00Z"), at("2026-12-18T00:00Z")]);
    expect(dayBounds("2026-12-17", "America/Chicago")[0]).toBe(at("2026-12-17T06:00Z"));
    // The clocks go forward in Chicago on March 8, 2026: a 23-hour day.
    const [start, end] = dayBounds("2026-03-08", "America/Chicago");
    expect((end - start) / 3_600_000).toBe(23);
    expect(dayBounds("2026-12-17", "Not/AZone")[0]).toBe(at("2026-12-17T00:00Z"));
  });

  it("names a day beside today", () => {
    expect(relativeDay("2026-12-17", "2026-12-17")).toBe("Today");
    expect(relativeDay("2026-12-18", "2026-12-17")).toBe("Tomorrow");
    expect(relativeDay("2026-12-16", "2026-12-17")).toBe("Yesterday");
    expect(relativeDay("2026-12-21", "2026-12-17")).toBe("Monday");
  });
});

describe("an entry's days (#839)", () => {
  it("puts an all-day entry on its own date in any zone", () => {
    const binDay = entry({ start: at("2026-12-17T00:00Z"), allDay: true });
    expect(entryDays(binDay, "America/Los_Angeles", FROM, TO)).toEqual(["2026-12-17"]);
    expect(entryDays(binDay, "Pacific/Auckland", FROM, TO)).toEqual(["2026-12-17"]);
  });

  it("puts one that lasts several days on each, its end being the midnight after", () => {
    const visit = entry({ start: at("2026-12-22T00:00Z"), end: at("2026-12-25T00:00Z"), allDay: true });
    expect(entryDays(visit, "UTC", FROM, TO)).toEqual(["2026-12-22", "2026-12-23", "2026-12-24"]);
  });

  it("puts a timed entry on the reader's day, and on both when it runs past midnight", () => {
    const late = entry({ start: at("2026-12-18T04:30Z"), end: at("2026-12-18T07:00Z") });
    expect(entryDays(late, "UTC", FROM, TO)).toEqual(["2026-12-18"]);
    // 10:30 PM to 1 AM in Chicago.
    expect(entryDays(late, "America/Chicago", FROM, TO)).toEqual(["2026-12-17", "2026-12-18"]);
    // One that ends on the stroke of midnight doesn't reach the next day.
    expect(entryDays(entry({ start: at("2026-12-17T22:00Z"), end: at("2026-12-18T00:00Z") }), "UTC", FROM, TO)).toEqual(["2026-12-17"]);
  });

  it("puts a long one on every day the page covers, and none it doesn't", () => {
    // January 11 to April 30: past the page's end, April 26.
    const semester = entry({ start: at("2027-01-11T00:00Z"), end: at("2027-05-01T00:00Z"), allDay: true });
    const days = entryDays(semester, "UTC", FROM, TO);
    expect(days[0]).toBe("2027-01-11");
    expect(days.at(-1)).toBe(TO);
    expect(days).toHaveLength(106);
    expect(days).toContain("2027-03-13");
    expect(days).toContain("2027-03-14");
    // Begun before the page's first day, and still on.
    const leave = entry({ start: at("2026-09-01T00:00Z"), end: at("2027-02-01T00:00Z"), allDay: true });
    expect(entryDays(leave, "UTC", FROM, TO)[0]).toBe(FROM);
    expect(entryDays(leave, "UTC", FROM, TO)).toContain("2026-12-17");
    expect(entryDays(leave, "UTC", FROM, TO).at(-1)).toBe("2027-01-31");
    // A timed one that runs for weeks, the same.
    const shift = entry({ start: at("2026-09-01T09:00Z"), end: at("2026-12-20T17:00Z") });
    expect(entryDays(shift, "UTC", FROM, TO)).toHaveLength(74);
    // Wholly outside, it's on none.
    expect(entryDays(entry({ start: at("2026-08-01T00:00Z"), end: at("2026-08-10T00:00Z"), allDay: true }), "UTC", FROM, TO)).toEqual([]);
    expect(entryDays(entry({ start: at("2027-05-02T10:00Z") }), "UTC", FROM, TO)).toEqual([]);
  });

  it("reads a backwards end as no end", () => {
    expect(entryDays(entry({ start: at("2026-12-17T10:00Z"), end: at("2026-12-16T10:00Z") }), "UTC", FROM, TO)).toEqual(["2026-12-17"]);
  });
});

describe("a day's entries (#839)", () => {
  const sources: CalendarSource[] = [
    { id: "holidays", kind: "holidays", label: "Holidays", color: 4 },
    { id: "feed:a", kind: "feed", label: "Family", color: 1 },
  ];
  const entries = [
    entry({ id: "dentist", title: "Dentist", start: at("2026-12-25T15:00Z") }),
    entry({ id: "bins", title: "Bin day", start: at("2026-12-25T00:00Z"), allDay: true }),
    entry({ id: "xmas", source: "holidays", title: "Christmas Day", start: at("2026-12-25T00:00Z"), allDay: true }),
    entry({ id: "walk", title: "Walk", start: at("2026-12-25T09:00Z") }),
    entry({ id: "party", title: "Party", start: at("2026-12-24T20:00Z"), end: at("2026-12-25T02:00Z") }),
  ];

  it("lists what lasts all day first, the holiday leading, then by the clock", () => {
    const days = entriesByDay(entries, sources, "UTC", FROM, TO);
    expect(days.get("2026-12-25")?.map((e) => e.id)).toEqual(["xmas", "bins", "party", "walk", "dentist"]);
    expect(days.get("2026-12-24")?.map((e) => e.id)).toEqual(["party"]);
  });

  it("lists what Sonarr and Radarr have coming in the same order as the rest: all day first, then by the clock", () => {
    const withReleases: CalendarSource[] = [...sources, { id: "episodes", kind: "episodes", label: "Episodes", color: 7 }, { id: "movies", kind: "movies", label: "Films", color: 8 }];
    const day = [
      entry({ id: "film", source: "movies", title: "Dune: Part Two", start: at("2026-12-25T00:00Z"), allDay: true }),
      entry({ id: "early", source: "episodes", title: "Severance", start: at("2026-12-25T02:00Z") }),
      entry({ id: "late", source: "episodes", title: "The Expanse", start: at("2026-12-25T23:00Z") }),
      ...entries,
    ];
    expect(entriesByDay(day, withReleases, "UTC", FROM, TO).get("2026-12-25")?.map((e) => e.id)).toEqual(["xmas", "bins", "party", "film", "early", "walk", "dentist", "late"]);
    // By the reader's clock: in London in April, 11:56 AM before
    // 11:00 PM, whichever source each is from.
    const april = [
      entry({ id: "lunch", title: "Lunch", start: at("2027-04-20T10:56Z") }),
      entry({ id: "show", source: "episodes", title: "The Expanse", start: at("2027-04-20T22:00Z") }),
      entry({ id: "call", title: "Call", start: at("2027-04-20T22:00Z") }),
    ];
    expect(entriesByDay(april, withReleases, "Europe/London", FROM, TO).get("2027-04-20")?.map((e) => e.id)).toEqual(["lunch", "call", "show"]);
  });

  it("says each one's time on the day it's listed", () => {
    const party = entries[4];
    expect(entryTimeOn(party, "2026-12-24", "UTC")).toBe("8:00 PM");
    expect(entryTimeOn(party, "2026-12-25", "UTC")).toBe("Until 2:00 AM");
    expect(entryTimeOn(entries[1], "2026-12-25", "UTC")).toBe("All day");
    // In the reader's zone.
    expect(entryTimeOn(entries[0], "2026-12-25", "America/Chicago")).toBe("9:00 AM");
    // The middle day of three.
    expect(entryTimeOn(entry({ start: at("2026-12-24T20:00Z"), end: at("2026-12-26T02:00Z") }), "2026-12-25", "UTC")).toBe("All day");
  });

  it("says when in full, for its details", () => {
    expect(entryWhen(entries[0], "UTC")).toBe("Friday, December 25, 3:00 PM");
    expect(entryWhen(entry({ start: at("2026-12-25T15:00Z"), end: at("2026-12-25T15:45Z") }), "America/Chicago")).toBe("Friday, December 25, 9:00 – 9:45 AM");
    expect(entryWhen(entry({ start: at("2026-12-17T21:00Z"), end: at("2026-12-18T00:00Z") }), "UTC")).toBe("Thursday, December 17, 9:00 PM – 12:00 AM");
    expect(entryWhen(entries[4], "UTC")).toBe("Thu, Dec 24, 8:00 PM – Fri, Dec 25, 2:00 AM");
    expect(entryWhen(entries[1], "America/Chicago")).toBe("Friday, December 25, 2026");
    expect(entryWhen(entry({ start: at("2026-12-21T00:00Z"), end: at("2027-01-05T00:00Z"), allDay: true }), "UTC")).toBe("December 21, 2026 – January 4, 2027");
    expect(entryWhen(entry({ start: at("2026-12-21T00:00Z"), end: at("2026-12-24T00:00Z"), allDay: true }), "UTC")).toBe("December 21 – December 23, 2026");
  });

  it("lists one that began months ago on today, and says its own dates, however long", () => {
    const leave = entry({ id: "leave", title: "Parental leave", start: at("2026-09-01T00:00Z"), end: at("2027-02-01T00:00Z"), allDay: true });
    const semester = entry({ id: "term", title: "Spring semester", start: at("2027-01-11T00:00Z"), end: at("2027-05-01T00:00Z"), allDay: true });
    const days = entriesByDay([leave, semester], sources, "UTC", FROM, TO);
    expect(days.get("2026-12-17")?.map((e) => e.id)).toEqual(["leave"]);
    expect(days.get("2027-01-31")?.map((e) => e.id)).toEqual(["leave", "term"]);
    expect(days.get("2027-02-01")?.map((e) => e.id)).toEqual(["term"]);
    expect(days.get("2027-04-20")?.map((e) => e.id)).toEqual(["term"]);
    expect(entryWhen(leave, "UTC")).toBe("September 1, 2026 – January 31, 2027");
    expect(entryWhen(semester, "America/Chicago")).toBe("January 11 – April 30, 2027");
    expect(entryWhen(entry({ start: at("2026-09-01T09:00Z"), end: at("2026-12-20T17:00Z") }), "UTC")).toBe("Tue, Sep 1, 9:00 AM – Sun, Dec 20, 5:00 PM");
    // Under way until its last day is over.
    expect(entryOver(leave, at("2026-12-17T12:00Z"), "UTC")).toBe(false);
    expect(entryOver(semester, at("2027-03-20T12:00Z"), "UTC")).toBe(false);
    expect(entryOver(semester, at("2027-04-30T23:00Z"), "UTC")).toBe(false);
    expect(entryOver(semester, at("2027-05-01T00:00Z"), "UTC")).toBe(true);
  });

  it("knows when one is over where it's read", () => {
    const binDay = entry({ start: at("2026-12-17T00:00Z"), allDay: true });
    // Still bin day in Chicago at 3 AM UTC on the 18th.
    expect(entryOver(binDay, at("2026-12-18T03:00Z"), "America/Chicago")).toBe(false);
    expect(entryOver(binDay, at("2026-12-18T03:00Z"), "UTC")).toBe(true);
    expect(entryOver(entries[0], at("2026-12-25T15:00Z"), "UTC")).toBe(true);
    expect(entryOver(entries[4], at("2026-12-25T01:00Z"), "UTC")).toBe(false);
  });

  it("puts an announcement on until it's taken down on each day from its start to the reader's today", () => {
    const notice = entry({ id: "water", source: "notices", title: "Water off", start: at("2026-12-16T08:00Z"), untilRemoved: true });
    const now = at("2026-12-17T12:00Z");
    const days = entriesByDay([notice], sources, "UTC", FROM, TO, now);
    expect([...days.keys()]).toEqual(["2026-12-16", "2026-12-17"]);
    // Today it's on all day, from yesterday.
    expect(entryTimeOn(notice, "2026-12-17", "UTC")).toBe("All day");
    // One begun before the page's first day, still on.
    const old = { ...notice, start: at("2026-08-01T08:00Z") };
    expect(entryDays(old, "UTC", FROM, TO, now)[0]).toBe(FROM);
    expect(entryDays(old, "UTC", FROM, TO, now).at(-1)).toBe("2026-12-17");
    // Read in Auckland, it's already the 18th.
    expect(entryDays(notice, "Pacific/Auckland", FROM, TO, now).at(-1)).toBe("2026-12-18");
  });

  // A season out at once was every line of a board's card (#1386).
  it("lists a show's episodes on a day as one, on a card as on the page", () => {
    const now = at("2026-12-17T12:00Z");
    const ep = (id: string, start: string, show: number, episode: number) => entry({ id, source: "episodes", title: `Show ${show}`, start: at(start), detail: `S01E0${episode}`, show, season: 1, episode });
    const rows = aheadRows([ep("a", "2026-12-18T01:00Z", 0, 1), ep("b", "2026-12-18T02:00Z", 0, 2), ep("c", "2026-12-18T03:00Z", 1, 1), ep("d", "2026-12-19T01:00Z", 0, 3)], now, "UTC");
    expect(rows.map((r) => [r.iso, r.entry.title, r.entry.detail])).toEqual([
      ["2026-12-18", "Show 0", "2 episodes · S01E01–\u2060E02"],
      ["2026-12-18", "Show 1", "S01E01"],
      ["2026-12-19", "Show 0", "S01E03"],
    ]);
  });

  // Its start is the site's today, which is yesterday or tomorrow elsewhere.
  it("puts one with no start on the reader's today, in any zone", () => {
    const notice = entry({ id: "slow", source: "notices", title: "Slow uploads", start: at("2026-12-17T00:00Z"), allDay: true, untilRemoved: true });
    const evening = at("2026-12-17T20:00Z");
    const early = at("2026-12-17T03:00Z");
    expect(entryDays(notice, "Australia/Sydney", FROM, TO, evening)).toEqual(["2026-12-18"]);
    expect(entryDays(notice, "America/Los_Angeles", FROM, TO, early)).toEqual(["2026-12-16"]);
    for (const [zone, now] of [["Australia/Sydney", evening], ["America/Los_Angeles", early], ["UTC", early]] as const) {
      expect(aheadRows([notice], now, zone).map((r) => rowWords(r, now, zone))).toEqual([{ day: "Today", time: "Now" }]);
    }
  });

  it("never counts an announcement on until it's taken down as over, and says it's on from its start", () => {
    const notice = entry({ source: "notices", start: at("2026-12-16T08:00Z"), untilRemoved: true });
    expect(entryOver(notice, at("2026-12-17T12:00Z"), "UTC")).toBe(false);
    expect(entryOver(notice, at("2027-03-01T12:00Z"), "UTC")).toBe(false);
    expect(entryWhen(notice, "UTC")).toBe("From Wednesday, December 16, 8:00 AM");
    // One with no end that isn't, a moment.
    expect(entryOver({ ...notice, untilRemoved: undefined }, at("2026-12-17T12:00Z"), "UTC")).toBe(true);
  });
});

describe("paging the views (#839)", () => {
  // From a Thursday to a Monday: October and April, and the weeks either
  // end, are only partly read.
  const [from, to] = ["2026-10-08", "2027-04-26"];

  it("moves a month, a week, or a week of the agenda", () => {
    expect(pageDay("month", "2026-12-17", 1, from, to)).toBe("2027-01-01");
    expect(pageDay("month", "2026-12-17", -1, from, to)).toBe("2026-11-01");
    expect(pageDay("week", "2026-12-17", -1, from, to)).toBe("2026-12-10");
    expect(pageDay("week", "2026-12-17", 1, from, to)).toBe("2026-12-24");
    expect(pageDay("agenda", "2026-12-17", 1, from, to)).toBe("2026-12-24");
    expect(pageDay("agenda", "2027-04-24", 1, from, to)).toBe(to);
    expect(clampDay("2020-01-01", from, to)).toBe(from);
  });

  it("pages the month and the week only to one the page read whole", () => {
    // November and March are the first and last whole months.
    expect(canPage("month", "2026-11-02", -1, from, to)).toBe(false);
    expect(canPage("month", "2026-12-17", -1, from, to)).toBe(true);
    expect(canPage("month", "2027-02-10", 1, from, to)).toBe(true);
    expect(canPage("month", "2027-03-01", 1, from, to)).toBe(false);
    expect(pageDay("month", "2026-11-02", -1, from, to)).toBe("2026-11-02");
    expect(pageDay("month", "2027-03-01", 1, from, to)).toBe("2027-03-01");
    // The weeks of October 11 and April 18 are the first and last whole ones.
    expect(canPage("week", "2026-10-21", -1, from, to)).toBe(true);
    expect(canPage("week", "2026-10-14", -1, from, to)).toBe(false);
    expect(canPage("week", "2027-04-14", 1, from, to)).toBe(true);
    expect(canPage("week", "2027-04-21", 1, from, to)).toBe(false);
    expect(pageDay("week", "2026-10-14", -1, from, to)).toBe("2026-10-14");
    // The agenda, to the first and last days read.
    expect(canPage("agenda", "2026-10-09", -1, from, to)).toBe(true);
    expect(canPage("agenda", from, -1, from, to)).toBe(false);
    expect(canPage("agenda", to, 1, from, to)).toBe(false);
  });

  it("holds a day the agenda reached to the months and weeks read whole, when the view changes", () => {
    expect(viewDay("month", to, from, to)).toBe("2027-03-01");
    expect(viewDay("week", to, from, to)).toBe("2027-04-18");
    expect(viewDay("month", from, from, to)).toBe("2026-11-01");
    expect(viewDay("week", from, from, to)).toBe("2026-10-11");
    // Inside them, the day stays.
    expect(viewDay("month", "2026-12-17", from, to)).toBe("2026-12-17");
    expect(viewDay("week", "2026-12-17", from, to)).toBe("2026-12-17");
    expect(viewDay("agenda", "2027-05-02", from, to)).toBe(to);
  });

  it("takes a month or a week the page starts or ends on exactly", () => {
    // From a month's first day to its last, both Sunday to Saturday.
    const [first, last] = ["2026-11-01", "2027-01-30"];
    expect(canPage("month", "2026-12-17", -1, first, last)).toBe(true);
    expect(canPage("month", "2026-11-17", -1, first, last)).toBe(false);
    expect(canPage("month", "2026-12-17", 1, first, last)).toBe(false);
    expect(canPage("week", "2026-11-08", -1, first, last)).toBe(true);
    expect(canPage("week", "2027-01-20", 1, first, last)).toBe(true);
    expect(canPage("week", "2027-01-24", 1, first, last)).toBe(false);
    // Weeks from Monday: the first whole one is November 2's, and the last
    // January 18's.
    expect(canPage("week", "2026-11-09", -1, first, last, "monday")).toBe(true);
    expect(canPage("week", "2026-11-02", -1, first, last, "monday")).toBe(false);
    expect(viewDay("week", "2026-11-01", first, last, "monday")).toBe("2026-11-02");
    expect(viewDay("week", "2027-01-30", first, last, "monday")).toBe("2027-01-18");
    expect(canPage("week", "2027-01-18", 1, first, last, "monday")).toBe(false);
  });

  it("goes to the ends of a week, as far as its month goes (#1244)", () => {
    expect(weekKeyDay("Home", "2026-12-17")).toBe("2026-12-13");
    expect(weekKeyDay("End", "2026-12-17", "monday")).toBe("2026-12-20");
    expect(weekKeyDay("Home", "2026-12-02")).toBe("2026-12-01");
    expect(weekKeyDay("End", "2026-12-30")).toBe("2026-12-31");
    expect(weekKeyDay("ArrowLeft", "2026-12-17")).toBeNull();
  });

  it("knows a real date from what else an address may hold", () => {
    expect(["2026-12-17", "2028-02-29"].every(isDay)).toBe(true);
    expect(["2026-02-29", "2026-13-01", "2026-1-1", "", "today", "2026-12-17T00:00"].some(isDay)).toBe(false);
  });

  it("heads each view with what it shows", () => {
    // A date is kept on one line (#1244).
    const label = (...of: Parameters<typeof viewLabel>) => viewLabel(...of).replaceAll("\u00a0", "~");
    expect(viewLabel("month", "2026-12-17")).toBe("December 2026");
    expect(label("week", "2026-12-17")).toBe("Dec~13 – 19,~2026");
    expect(label("week", "2026-12-31")).toBe("Dec~27,~2026 – Jan~2,~2027");
    expect(label("week", "2026-12-17", "monday")).toBe("Dec~14 – 20,~2026");
    expect(label("week", "2026-11-30")).toBe("Nov~29 – Dec~5,~2026");
    expect(viewLabel("agenda", "2026-12-17")).toBe("From Thursday, December 17");
  });
});

describe("what the device remembers (#839)", () => {
  it("reads a view and the hidden sources, and nothing it doesn't know", () => {
    expect(readCalendarMemory(JSON.stringify({ view: "week", hidden: ["holidays", 3, "feed:a"] }))).toEqual({ view: "week", hidden: ["holidays", "feed:a"] });
    expect(readCalendarMemory(JSON.stringify({ view: "year", hidden: "all" }))).toEqual({ hidden: [] });
    expect(readCalendarMemory("not json")).toEqual({ hidden: [] });
    expect(readCalendarMemory(null)).toEqual({ hidden: [] });
    expect(readCalendarMemory("[]")).toEqual({ hidden: [] });
  });
});

describe("the sun's day (#839)", () => {
  it("says how long it's up, or that it doesn't set or rise", () => {
    expect(dayLength([at("2026-12-17T13:14Z"), at("2026-12-17T22:39Z")])).toBe("9 h 25 min");
    expect(dayLength([at("2026-12-22T13:16:05Z"), at("2026-12-22T22:23:55Z")])).toBe("9 h 7 min");
    expect(dayLength("up")).toBe("The sun doesn't set");
    expect(dayLength("down")).toBe("The sun doesn't rise");
  });
});

describe("the sources' colours (#839)", () => {
  it("never gives a calendar a built-in kind's colour, and keeps eight for the calendars", () => {
    const builtIn = new Set(Object.values(SOURCE_COLORS));
    expect(FEED_COLORS.filter((c) => builtIn.has(c))).toEqual([]);
    expect(new Set(FEED_COLORS).size).toBe(8);
    expect(Math.max(...FEED_COLORS, ...builtIn)).toBeLessThanOrEqual(CALENDAR_COLORS);
  });

  it("has every colour in both schemes, each a mark's 3:1 against the page", async () => {
    const fs = await import("node:fs/promises");
    const css = await fs.readFile(new URL("../app/globals.css", import.meta.url), "utf8");
    const block = (selector: string) => css.match(new RegExp(`${selector} \\{[^}]*?--cal-1:[^}]*\\}`))?.[0] ?? "";
    for (const [selector, page] of [[":root,\\n\\.theme-dark", "#06070d"], ["\\.theme-light", "#eceef3"]] as const) {
      const text = block(selector);
      for (let n = 1; n <= CALENDAR_COLORS; n++) {
        const color = text.match(new RegExp(`--cal-${n}: (#[0-9a-f]{6});`))?.[1];
        expect(color, `--cal-${n} in ${selector}`).toBeDefined();
        expect(contrast(color!, page), `--cal-${n} in ${selector}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

// #839's second try-out: what can't be read is said in words, not only on a chip.
describe("missingWords", () => {
  it("names what couldn't be read and what hasn't answered", async () => {
    const { missingWords } = await import("./calendar-page");
    expect(missingWords([{ label: "Family" }, { label: "Holidays" }])).toBeNull();
    expect(missingWords([{ label: "Family", unread: true }])).toBe("Couldn't read Family just now, so what's on it isn't here.");
    expect(missingWords([{ label: "Family", unread: true }, { label: "Work", unread: true }, { label: "Episodes", late: true }])).toBe(
      "Couldn't read Family and Work just now, so what's on them isn't here. Still waiting for Episodes."
    );
    expect(missingWords([{ label: "A", late: true }, { label: "B", late: true }, { label: "C", late: true }])).toBe("Still waiting for A, B and C.");
  });
});

describe("the header's entries and the month's keys (#1150)", () => {
  const timed = (id: string, hour: number): CalendarEntry => ({ id, source: "a", title: id, start: Date.UTC(2026, 11, 17, hour), allDay: false });
  const day = [8, 9, 10, 18, 19].map((h) => timed(`at${h}`, h));
  const listed = (count: number) => headerEntries(day, count, Date.UTC(2026, 11, 17, 12), "UTC").map((e) => e.id);
  it("lists what's still ahead before what's over, in the day's order", () => {
    expect(listed(5)).toEqual(["at8", "at9", "at10", "at18", "at19"]);
    expect(listed(3)).toEqual(["at10", "at18", "at19"]);
    expect(listed(2)).toEqual(["at18", "at19"]);
    expect(listed(1)).toEqual(["at18"]);
  });
  it("goes to the same date a month on, or that month's last", () => {
    expect(monthKeyDay("PageDown", "2027-01-31")).toBe("2027-02-28");
    expect(monthKeyDay("PageUp", "2027-01-15")).toBe("2026-12-15");
    expect(monthKeyDay("ArrowDown", "2026-12-28")).toBe("2027-01-04");
    expect(monthKeyDay("Enter", "2026-12-28")).toBeNull();
  });
});

describe("a calendar's name (#1150)", () => {
  it("is cut at 40 letters, not dropped", () => {
    expect(calendarSchema.parse({ name: ` ${"Family ".repeat(9)}` }).name).toBe("Family Family Family Family Family Famil");
    expect(calendarSchema.parse({}).name).toBeUndefined();
    expect(calendarSchema.parse({ name: 7 }).name).toBeUndefined();
  });
});
