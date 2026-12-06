import { describe, it, expect } from "vitest";
import {
  AMBIENT_COMING_UP,
  AMBIENT_WEEK_ROWS,
  ambientComingUp,
  ambientParts,
  ambientWeek,
  inDays,
  ringArcs,
  ringCounts,
} from "./ambient";
import type { CalendarEvent } from "./calendar";

// A kiosk's ambient view (#649), built from the board's own parts.

const TZ = "America/Chicago";
// Saturday, December 5, 2026, 10:00 AM in Chicago.
const NOW = Date.parse("2026-12-05T16:00:00Z");
const at = (iso: string, summary: string, end?: string): CalendarEvent => ({
  summary,
  start: Date.parse(iso),
  ...(end ? { end: Date.parse(end) } : {}),
  allDay: false,
});
const allDay = (from: string, to: string, summary: string): CalendarEvent => ({
  summary,
  start: Date.parse(`${from}T00:00:00Z`),
  end: Date.parse(`${to}T00:00:00Z`),
  allDay: true,
});

describe("ambientParts", () => {
  it("takes each part from what the board shows", () => {
    expect(
      ambientParts([
        { id: "header", type: "headerCard" },
        { id: "fav", type: "favorites" },
        { id: "cal", type: "calendar" },
        { id: "cal2", type: "calendar" },
        { id: "soon", type: "countdown" },
        { id: "apps", type: "apps" },
      ])
    ).toEqual({ weather: true, status: true, calendars: ["cal", "cal2"], countdowns: ["soon"], favorites: true });
  });

  it("leaves out what the board doesn't show, or hides", () => {
    expect(
      ambientParts([
        { id: "w", type: "weather", hidden: true },
        { id: "s", type: "status" },
        { id: "cal", type: "calendar", hidden: true },
        { id: "notes", type: "notes" },
      ])
    ).toEqual({ weather: false, status: true, calendars: [], countdowns: [], favorites: false });
  });
});

describe("ambientWeek", () => {
  const events = [
    at("2026-12-05T14:00:00Z", "Already over", "2026-12-05T15:00:00Z"),
    allDay("2026-12-03", "2026-12-08", "Trip"),
    at("2026-12-05T18:00:00Z", "Lunch"),
    at("2026-12-06T21:00:00Z", "Recital"),
    at("2026-12-09T15:00:00Z", "One"),
    at("2026-12-09T16:00:00Z", "Two"),
    at("2026-12-09T17:00:00Z", "Three"),
    at("2026-12-09T18:00:00Z", "Four"),
    // 11:30 PM on Friday in Chicago, Saturday in UTC.
    at("2026-12-12T05:30:00Z", "Late show"),
    // A week from today: coming up, not this week.
    at("2026-12-12T18:00:00Z", "Party"),
  ];

  it("lists the days from today with something on, in the viewer's zone", () => {
    const { days, later } = ambientWeek(events, NOW, TZ);
    expect(days.map((d) => [d.label, d.date])).toEqual([
      ["Today", "Dec 5"],
      ["Tomorrow", "Dec 6"],
      ["Wednesday", "Dec 9"],
      ["Friday", "Dec 11"],
    ]);
    expect(later).toBe(0);
    // What's over is gone; a trip that started before today is on today,
    // first, as all day.
    expect(days[0].events).toEqual([
      { summary: "Trip", time: "All day" },
      { summary: "Lunch", time: "12:00 PM" },
    ]);
    expect(days[3].events).toEqual([{ summary: "Late show", time: "11:30 PM" }]);
  });

  it("lists a few a day, and counts the rest", () => {
    const wednesday = ambientWeek(events, NOW, TZ).days[2];
    expect(wednesday.events.map((e) => e.summary)).toEqual(["One", "Two", "Three"]);
    expect(wednesday.more).toBe(1);
  });

  it("lists a few in all, and counts the days past them", () => {
    const busy = Array.from({ length: 7 }, (_, d) =>
      [0, 1, 2].map((h) => at(`2026-12-${String(5 + d).padStart(2, "0")}T${20 + h}:00:00Z`, `Day ${d} #${h}`))
    ).flat();
    const { days, later } = ambientWeek(busy, NOW, TZ);
    expect(days.reduce((n, d) => n + d.events.length, 0)).toBe(AMBIENT_WEEK_ROWS);
    expect(days).toHaveLength(4);
    expect(later).toBe(3 * 3);
  });

  it("counts days by the calendar across a change of clocks", () => {
    // Saturday, March 13, 2027, 11:30 PM in Chicago; the clocks go forward
    // that night.
    const now = Date.parse("2027-03-14T05:30:00Z");
    const { days } = ambientWeek(
      [at("2027-03-14T17:00:00Z", "Brunch"), at("2027-03-19T17:00:00Z", "Friday thing"), at("2027-03-20T17:00:00Z", "Next week")],
      now,
      TZ
    );
    expect(days.map((d) => [d.label, d.date])).toEqual([
      ["Tomorrow", "Mar 14"],
      ["Friday", "Mar 19"],
    ]);
  });

  it("is empty when nothing is on", () => {
    expect(ambientWeek([], NOW, TZ)).toEqual({ days: [], later: 0 });
  });
});

describe("ambientComingUp", () => {
  const countdowns = [
    { label: "Domain renewal", date: "2026-12-12" },
    { label: "Gone by", date: "2026-12-01" },
    { label: "Not a date", date: "2026-02-30" },
    { label: "  ", date: "2026-12-20" },
    { label: "Recycling", date: "2026-12-05" },
  ];

  it("takes the countdowns ahead and the calendar past this week, soonest first", () => {
    const events = [at("2026-12-06T21:00:00Z", "Recital"), at("2026-12-12T18:00:00Z", "Party"), allDay("2026-12-24", "2026-12-26", "Holidays")];
    expect(ambientComingUp(events, countdowns, NOW, TZ)).toEqual([
      { label: "Recycling", days: 0, date: "Sat, Dec 5" },
      { label: "Domain renewal", days: 7, date: "Sat, Dec 12" },
      { label: "Party", days: 7, date: "Sat, Dec 12" },
      { label: "Holidays", days: 19, date: "Thu, Dec 24" },
    ]);
  });

  it("is the countdowns alone on a board with no calendar, a few at most", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ label: `Thing ${i}`, date: `2027-01-0${i + 1}` }));
    const list = ambientComingUp(null, many, NOW, TZ);
    expect(list).toHaveLength(AMBIENT_COMING_UP);
    expect(list[0]).toEqual({ label: "Thing 0", days: 27, date: "Fri, Jan 1" });
  });

  it("says how far off", () => {
    expect([0, 1, 12].map(inDays)).toEqual(["Today", "Tomorrow", "In 12 days"]);
  });
});

describe("the status ring", () => {
  it("counts up, warnings, maintenance and down", () => {
    expect(
      ringCounts([
        { up: true, status: 200, ms: 1 },
        { up: true, status: 200, ms: 1, warning: "Certificate expires in 5 days" },
        { up: false, status: null, ms: 0, maintenance: true },
        { up: false, status: null, ms: 0 },
        { up: true, status: 200, ms: 1 },
      ])
    ).toEqual({ up: 2, warning: 1, maintenance: 1, down: 1, total: 5 });
  });

  it("draws each state its share, down first, with gaps between", () => {
    const arcs = ringArcs({ up: 6, warning: 0, maintenance: 0, down: 2, total: 8 }, 100, 2);
    expect(arcs).toEqual([
      { tone: "down", length: 23, offset: 0 },
      { tone: "up", length: 73, offset: 25 },
    ]);
  });

  it("draws one state whole, and nothing for nothing", () => {
    expect(ringArcs({ up: 3, warning: 0, maintenance: 0, down: 0, total: 3 }, 100, 2)).toEqual([{ tone: "up", length: 100, offset: 0 }]);
    expect(ringArcs({ up: 0, warning: 0, maintenance: 0, down: 0, total: 0 }, 100, 2)).toEqual([]);
  });
});
