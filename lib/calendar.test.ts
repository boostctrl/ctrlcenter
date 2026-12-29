import { describe, it, expect, vi } from "vitest";
import {
  parseICS,
  parseICalDate,
  parseRRule,
  calendarName,
  descriptionText,
  MAX_DESCRIPTION,
  expandRecurring,
  upcomingEvents,
  eventOverAt,
  buildMonthGrid,
  eventDayKey,
  MAX_INTERVAL,
  type CalendarEvent,
} from "./calendar";
import { fetchCalendar, fetchCalendarRange } from "./calendar-fetch";
import { swrCache } from "./swr-cache";

const DAY = 86_400_000;

describe("parseICalDate", () => {
  it("parses a UTC date-time", () => {
    expect(parseICalDate("20260630T120000Z", {})).toEqual({
      ms: Date.parse("2026-06-30T12:00:00Z"),
      allDay: false,
    });
  });

  it("parses an all-day DATE value", () => {
    expect(parseICalDate("20260630", { VALUE: "DATE" })).toEqual({
      ms: Date.UTC(2026, 5, 30),
      allDay: true,
    });
    // Bare 8-digit value is treated as all-day too.
    expect(parseICalDate("20260630", {})?.allDay).toBe(true);
  });

  it("resolves a TZID wall-clock time to the right instant", () => {
    // 12:00 in New York (EDT, -04:00) on 2026-06-30 == 16:00 UTC.
    const hit = parseICalDate("20260630T120000", { TZID: "America/New_York" });
    expect(hit).toEqual({
      ms: Date.parse("2026-06-30T16:00:00Z"),
      allDay: false,
    });
  });

  it("returns null for junk", () => {
    expect(parseICalDate("not-a-date", {})).toBeNull();
  });

  // #503: a time on a DST change resolved one way in New York and the other
  // in Berlin. RFC 5545 §3.3.5: a time in the spring gap reads with the
  // offset from before it, and a repeated autumn time is the first.
  const at = (value: string, TZID: string) => parseICalDate(value, { TZID })?.ms;

  it("reads a time in a spring-forward gap with the offset from before it", () => {
    // 02:30 doesn't exist; read as EST/CET it's 03:30 EDT/CEST.
    expect(at("20240310T023000", "America/New_York")).toBe(Date.parse("2024-03-10T07:30:00Z"));
    expect(at("20240331T023000", "Europe/Berlin")).toBe(Date.parse("2024-03-31T01:30:00Z"));
    // Santiago springs forward at midnight: 00:30 is 01:30 -03.
    expect(at("20240908T003000", "America/Santiago")).toBe(Date.parse("2024-09-08T04:30:00Z"));
  });

  it("reads a repeated autumn time as its first occurrence", () => {
    expect(at("20241103T013000", "America/New_York")).toBe(Date.parse("2024-11-03T05:30:00Z"));
    expect(at("20241027T023000", "Europe/Berlin")).toBe(Date.parse("2024-10-27T00:30:00Z"));
    expect(at("20240407T023000", "Australia/Sydney")).toBe(Date.parse("2024-04-06T15:30:00Z"));
  });

  it("reads the times either side of a change with their own offsets", () => {
    expect(at("20240310T015900", "America/New_York")).toBe(Date.parse("2024-03-10T06:59:00Z"));
    expect(at("20240310T030000", "America/New_York")).toBe(Date.parse("2024-03-10T07:00:00Z"));
    expect(at("20241027T015900", "Europe/Berlin")).toBe(Date.parse("2024-10-26T23:59:00Z"));
    expect(at("20241027T030000", "Europe/Berlin")).toBe(Date.parse("2024-10-27T02:00:00Z"));
  });
});

const ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:1@x",
  "SUMMARY:Team sync\\, weekly",
  "DTSTART:20260630T120000Z",
  "DTEND:20260630T130000Z",
  "LOCATION:Room A",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:2@x",
  "SUMMARY:All-day off-site with a very long title that is folded ",
  " across two lines",
  "DTSTART;VALUE=DATE:20260701",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("parseICS", () => {
  it("reads events, unescapes text, and unfolds wrapped lines", () => {
    const events = parseICS(ICS);
    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({
      summary: "Team sync, weekly",
      start: Date.parse("2026-06-30T12:00:00Z"),
      end: Date.parse("2026-06-30T13:00:00Z"),
      allDay: false,
      location: "Room A",
    });
    expect(events[1].allDay).toBe(true);
    expect(events[1].summary).toBe(
      "All-day off-site with a very long title that is folded across two lines"
    );
  });

  // #478: "\\n" was read as a backslash and then a newline.
  it("reads an escaped backslash before an n as a backslash", () => {
    const ics = [
      "BEGIN:VEVENT",
      "SUMMARY:C:\\\\new\\nline \\\\\\,\\Ndone",
      "DTSTART:20260630T120000Z",
      "END:VEVENT",
    ].join("\r\n");
    expect(parseICS(ics)[0].summary).toBe("C:\\new line \\, done");
  });

  it("skips events missing a summary or start", () => {
    const ics = [
      "BEGIN:VEVENT",
      "DTSTART:20260630T120000Z",
      "END:VEVENT", // no SUMMARY
    ].join("\r\n");
    expect(parseICS(ics)).toHaveLength(0);
  });
});

// The calendar page's details (#839).
describe("an event's notes and its calendar's name (#839)", () => {
  const feed = (...lines: string[]) =>
    ["BEGIN:VCALENDAR", "X-WR-CALNAME:Family\\, shared", ...lines, "END:VCALENDAR", ""].join("\r\n");

  it("reads an event's notes as plain text, line breaks kept", () => {
    const [event] = parseICS(
      feed("BEGIN:VEVENT", "SUMMARY:Dentist", "DTSTART:20260630T120000Z", "DESCRIPTION:Bring the form.\\nAsk about\\, and book\\; the next one.", "END:VEVENT")
    );
    expect(event.description).toBe("Bring the form.\nAsk about, and book; the next one.");
  });

  it("puts an event's own address at the top of its notes, unless they have it (#1244)", () => {
    const notes = (...lines: string[]) => parseICS(feed("BEGIN:VEVENT", "SUMMARY:Call", "DTSTART:20260630T120000Z", ...lines, "END:VEVENT"))[0].description;
    expect(notes("URL:https://meet.example/abc", "DESCRIPTION:Bring tea")).toBe("https://meet.example/abc\n\nBring tea");
    expect(notes("URL;VALUE=URI:https://meet.example/abc")).toBe("https://meet.example/abc");
    expect(notes("DESCRIPTION:Join at https://meet.example/abc", "URL:https://meet.example/abc")).toBe("Join at https://meet.example/abc");
    // Only an address a browser opens, and none with a sign-in in it.
    expect(notes("URL:message:%3Cabc%3E", "DESCRIPTION:Bring tea")).toBe("Bring tea");
    expect(notes("URL:javascript:alert(1)")).toBeUndefined();
    expect(notes(`URL:https://meet.example/${"a".repeat(600)}`)).toBeUndefined();
  });

  it("takes the markup out of notes written as HTML", () => {
    expect(descriptionText("<p>Agenda:</p><ul><li>Budget &amp; rota</li><li>3 &lt; 4</li></ul>See <a href=\"https://example.com\">the doc</a><br>Thanks")).toBe(
      "Agenda:\nBudget & rota\n3 < 4\nSee the doc (https://example.com)\nThanks"
    );
    // A sum isn't a tag.
    expect(descriptionText("if a < b and c > d")).toBe("if a < b and c > d");
    expect(descriptionText("<script>alert(1)</script>")).toBe("");
    expect(descriptionText("Tea<style>p{}</style> and cake")).toBe("Tea and cake");
  });

  it("keeps a link's address, once, and what only looks like a tag (#1150)", () => {
    expect(descriptionText('<a class="x" href="https://a.example/?b=1&amp;c=2">Join</a>')).toBe("Join (https://a.example/?b=1&c=2)");
    expect(descriptionText('<a href="https://a.example/">https://a.example</a>')).toBe("https://a.example");
    expect(descriptionText('<a href="javascript:alert(1)">Press</a>')).toBe("Press");
    expect(descriptionText("Join <https://a.example/x> or ask <sam@a.example>")).toBe("Join <https://a.example/x> or ask <sam@a.example>");
  });

  it("loses no words to a tag that's never closed, or one it doesn't know (#1150)", () => {
    expect(descriptionText("Put the <script> tag in the header, then call Sam")).toBe("Put the tag in the header, then call Sam");
    expect(descriptionText("Tea <style/> and cake")).toBe("Tea and cake");
    expect(descriptionText("<google-sheets-html-origin><b>Plan</b></google-sheets-html-origin>")).toBe("Plan");
    expect(descriptionText('<a title=" href=https://bad.example" href="https://a.example/x">Go</a>')).toBe("Go (https://a.example/x)");
    expect(descriptionText('<a href="https://a.example/x">Join: https://a.example/x</a>')).toBe("Join: https://a.example/x");
  });

  it("reads notes full of links in one pass (#1150)", () => {
    const began = performance.now();
    descriptionText('<a href="http://a">b</a>'.repeat(80_000));
    // Copying what came before at each link took twenty seconds.
    expect(performance.now() - began).toBeLessThan(3_000);
  });

  it("cuts notes that run on", () => {
    const long = descriptionText("word ".repeat(2000));
    expect(long.length).toBeLessThanOrEqual(MAX_DESCRIPTION);
    expect(long.endsWith("…")).toBe(true);
  });

  it("keeps a recurring event's notes on each time it comes round", () => {
    const events = parseICS(
      feed("BEGIN:VEVENT", "UID:a", "SUMMARY:Bins", "DTSTART:20260601T070000Z", "RRULE:FREQ=WEEKLY;COUNT=3", "DESCRIPTION:Green this week", "END:VEVENT")
    );
    const from = Date.parse("2026-05-31T00:00:00Z");
    expect(expandRecurring(events, from, from + 30 * DAY).map((e) => e.description)).toEqual(["Green this week", "Green this week", "Green this week"]);
  });

  it("leaves an event without notes without any", () => {
    const [event] = parseICS(feed("BEGIN:VEVENT", "SUMMARY:Dentist", "DTSTART:20260630T120000Z", "DESCRIPTION:", "END:VEVENT"));
    expect(event).not.toHaveProperty("description");
  });

  it("reads what the feed calls itself, and nothing an event says", () => {
    expect(calendarName(feed())).toBe("Family, shared");
    expect(calendarName("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nX-WR-CALNAME:Not this\r\nEND:VEVENT\r\nEND:VCALENDAR")).toBe("");
    expect(calendarName("BEGIN:VCALENDAR\r\nEND:VCALENDAR")).toBe("");
  });
});

describe("upcomingEvents", () => {
  const now = Date.parse("2026-06-30T12:00:00Z");
  const ev = (summary: string, startISO: string, allDay = false) => ({
    summary,
    start: Date.parse(startISO),
    allDay,
  });

  it("drops finished events, sorts by start, and limits the count", () => {
    const events = [
      ev("past", "2026-06-29T10:00:00Z"),
      ev("soon", "2026-06-30T15:00:00Z"),
      ev("later", "2026-07-02T09:00:00Z"),
    ];
    const out = upcomingEvents(events, now, 1);
    expect(out.map((e) => e.summary)).toEqual(["soon"]);
    expect(upcomingEvents(events, now, 5).map((e) => e.summary)).toEqual([
      "soon",
      "later",
    ]);
  });

  it("keeps an all-day event until the end of its day", () => {
    // Started at UTC midnight today; still counts as upcoming at noon.
    const today = [ev("today", "2026-06-30T00:00:00Z", true)];
    expect(upcomingEvents(today, now, 5)).toHaveLength(1);
  });
});

describe("parseRRule", () => {
  it("parses a weekly rule with interval, byday, and count", () => {
    expect(parseRRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=10")).toEqual({
      freq: "WEEKLY",
      interval: 2,
      count: 10,
      byDay: [1, 3],
    });
  });

  it("parses UNTIL and defaults interval to 1", () => {
    const r = parseRRule("FREQ=DAILY;UNTIL=20260605T100000Z");
    expect(r?.freq).toBe("DAILY");
    expect(r?.interval).toBe(1);
    expect(r?.until).toBe(Date.parse("2026-06-05T10:00:00Z"));
  });

  it("returns null for an unsupported frequency", () => {
    expect(parseRRule("FREQ=HOURLY")).toBeNull();
  });
});

describe("expandRecurring", () => {
  it("expands a weekly UTC event 7 days apart and strips recurrence metadata", () => {
    const start = Date.parse("2026-06-01T13:00:00Z");
    const master = {
      summary: "Standup",
      start,
      end: start + 15 * 60_000,
      allDay: false,
      rrule: { freq: "WEEKLY" as const, interval: 1 },
      uid: "a@x",
    };
    const now = Date.parse("2026-06-30T00:00:00Z");
    const out = expandRecurring([master], now, now + 28 * DAY);
    expect(out.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < out.length; i++)
      expect(out[i].start - out[i - 1].start).toBe(7 * DAY);
    expect(out.every((e) => e.start > now)).toBe(true);
    expect(out[0].end! - out[0].start).toBe(15 * 60_000);
    expect("rrule" in out[0]).toBe(false);
    expect("uid" in out[0]).toBe(false);
  });

  it("honors weekly BYDAY across weeks", () => {
    const start = Date.parse("2026-06-01T09:00:00Z");
    const startDow = new Date(start).getUTCDay();
    const otherDow = (startDow + 2) % 7;
    const master = {
      summary: "x",
      start,
      allDay: false,
      rrule: { freq: "WEEKLY" as const, interval: 1, byDay: [startDow, otherDow] },
      uid: "b",
    };
    const out = expandRecurring([master], start - DAY, start + 21 * DAY);
    expect(new Set(out.map((e) => new Date(e.start).getUTCDay()))).toEqual(
      new Set([startDow, otherDow])
    );
  });

  it("stops after COUNT occurrences", () => {
    const start = Date.parse("2026-06-01T10:00:00Z");
    const master = {
      summary: "x",
      start,
      allDay: false,
      rrule: { freq: "DAILY" as const, interval: 1, count: 3 },
      uid: "c",
    };
    const out = expandRecurring([master], start - DAY, start + 365 * DAY);
    expect(out.map((e) => e.start)).toEqual([start, start + DAY, start + 2 * DAY]);
  });

  it("expands a monthly event keeping the day of month", () => {
    const start = Date.parse("2026-01-15T12:00:00Z");
    const master = {
      summary: "x",
      start,
      allDay: false,
      rrule: { freq: "MONTHLY" as const, interval: 1 },
      uid: "m",
    };
    const now = Date.parse("2026-06-30T00:00:00Z");
    const out = expandRecurring([master], now, now + 90 * DAY);
    expect(out.length).toBeGreaterThanOrEqual(2);
    for (const e of out) expect(new Date(e.start).getUTCDate()).toBe(15);
  });

  it("keeps a weekly event at the same local time across a DST change", () => {
    // US DST springs forward 2026-03-08. A 09:00 New York weekly event should
    // read 09:00 local both before and after — at different UTC instants.
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:dst",
      "SUMMARY:Standup",
      "DTSTART;TZID=America/New_York:20260302T090000",
      "RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=4",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const now = Date.parse("2026-03-01T00:00:00Z");
    const out = expandRecurring(parseICS(ics), now, now + 40 * DAY).sort(
      (a, b) => a.start - b.start
    );
    const localTime = (ms: number) =>
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(ms));
    expect(out).toHaveLength(4); // Mar 2, 9, 16, 23
    for (const e of out) expect(localTime(e.start)).toBe("09:00");
    // EST(-05) → EDT(-04) across Mar 8, so consecutive instants aren't 7d apart.
    expect(out[1].start - out[0].start).not.toBe(7 * DAY);
  });

  it("moves a weekly occurrence in a spring-forward gap past it (#503)", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:gap",
      "SUMMARY:Backup",
      "DTSTART;TZID=America/New_York:20240303T023000",
      "RRULE:FREQ=WEEKLY;COUNT=3",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const now = Date.parse("2024-03-01T00:00:00Z");
    const out = expandRecurring(parseICS(ics), now, now + 30 * DAY).sort(
      (a, b) => a.start - b.start
    );
    expect(out.map((e) => new Date(e.start).toISOString())).toEqual([
      "2024-03-03T07:30:00.000Z", // 02:30 EST
      "2024-03-10T07:30:00.000Z", // in the gap: 03:30 EDT
      "2024-03-17T06:30:00.000Z", // 02:30 EDT
    ]);
  });

  it("skips months without the start day for a monthly series", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:m31",
      "SUMMARY:Rent",
      "DTSTART:20260131T100000Z",
      "RRULE:FREQ=MONTHLY;COUNT=4",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const now = Date.parse("2026-01-01T00:00:00Z");
    const out = expandRecurring(parseICS(ics), now, now + 220 * DAY).sort(
      (a, b) => a.start - b.start
    );
    // Feb/Apr/Jun have no 31st and are skipped without consuming COUNT.
    expect(out.map((e) => new Date(e.start).toISOString())).toEqual([
      "2026-01-31T10:00:00.000Z",
      "2026-03-31T10:00:00.000Z",
      "2026-05-31T10:00:00.000Z",
      "2026-07-31T10:00:00.000Z",
    ]);
  });

  it("skips EXDATE cancellations and applies RECURRENCE-ID overrides", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:s@x",
      "SUMMARY:Weekly",
      "DTSTART:20260601T150000Z",
      "DTEND:20260601T153000Z",
      "RRULE:FREQ=WEEKLY;COUNT=6",
      "EXDATE:20260615T150000Z",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:s@x",
      "RECURRENCE-ID:20260608T150000Z",
      "SUMMARY:Weekly (moved)",
      "DTSTART:20260608T170000Z",
      "DTEND:20260608T173000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const now = Date.parse("2026-05-31T00:00:00Z");
    const out = expandRecurring(parseICS(ics), now, now + 60 * DAY).sort(
      (a, b) => a.start - b.start
    );
    const iso = out.map((e) => new Date(e.start).toISOString());
    // Series Jun1,8,15,22,29,Jul6: Jun15 cancelled, Jun8 moved to 17:00.
    expect(iso).toContain("2026-06-01T15:00:00.000Z");
    expect(iso).not.toContain("2026-06-15T15:00:00.000Z");
    expect(iso).not.toContain("2026-06-08T15:00:00.000Z");
    expect(iso).toContain("2026-06-08T17:00:00.000Z");
    expect(
      out.find((e) => e.start === Date.parse("2026-06-08T17:00:00Z"))?.summary
    ).toBe("Weekly (moved)");
    expect(out).toHaveLength(5);
  });

  it("leaves out a cancelled event, a cancelled series, and a cancelled occurrence (#839)", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:lunch@x",
      "SUMMARY:Cancelled lunch",
      "STATUS:CANCELLED",
      "DTSTART:20260602T120000Z",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:club@x",
      "SUMMARY:Book club",
      "STATUS:cancelled",
      "DTSTART:20260603T180000Z",
      "RRULE:FREQ=WEEKLY;COUNT=4",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:s@x",
      "SUMMARY:Weekly",
      "STATUS:CONFIRMED",
      "DTSTART:20260601T150000Z",
      "RRULE:FREQ=WEEKLY;COUNT=3",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:s@x",
      "RECURRENCE-ID:20260608T150000Z",
      "SUMMARY:Weekly",
      "STATUS:CANCELLED",
      "DTSTART:20260608T150000Z",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:dentist@x",
      "SUMMARY:Dentist",
      "STATUS:TENTATIVE",
      "DTSTART:20260604T090000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const now = Date.parse("2026-05-31T00:00:00Z");
    const out = expandRecurring(parseICS(ics), now, now + 60 * DAY).sort((a, b) => a.start - b.start);
    expect(out.map((e) => `${e.summary} ${new Date(e.start).toISOString().slice(5, 10)}`)).toEqual(["Weekly 06-01", "Dentist 06-04", "Weekly 06-15"]);
    expect(out.some((e) => "cancelled" in e)).toBe(false);
  });

  it("takes out a meeting a cancelled override names, with no summary of its own", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:s@x",
      "SUMMARY:Weekly",
      "DTSTART:20260601T150000Z",
      "RRULE:FREQ=WEEKLY;COUNT=3",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:s@x",
      "RECURRENCE-ID:20260608T150000Z",
      "STATUS:CANCELLED",
      "DTSTART:20260608T150000Z",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:s@x",
      "RECURRENCE-ID:20260615T150000Z",
      "SUMMARY:",
      "STATUS:CANCELLED",
      "DTSTART:20260615T150000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const now = Date.parse("2026-05-31T00:00:00Z");
    const out = expandRecurring(parseICS(ics), now, now + 60 * DAY);
    expect(out.map((e) => new Date(e.start).toISOString())).toEqual(["2026-06-01T15:00:00.000Z"]);
    expect(out.every((e) => e.summary === "Weekly")).toBe(true);
  });
});

// A feed is third-party input: one event used to hang the server, break every
// page showing the calendar, or cost seconds of CPU per page view (#381).
describe("recurrence bounds (#381)", () => {
  const now = Date.parse("2026-10-13T00:00:00Z");
  const windowEnd = now + 62 * DAY;
  const vevent = (uid: string, dtstart: string, rrule: string) => [
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `SUMMARY:${uid}`,
    dtstart,
    `RRULE:${rrule}`,
    "END:VEVENT",
  ];
  const ics = (...events: string[][]) =>
    ["BEGIN:VCALENDAR", ...events.flat(), "END:VCALENDAR"].join("\r\n");
  const timed = (
    freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY",
    interval: number,
    start = Date.parse("2026-10-14T09:00:00Z")
  ): CalendarEvent => ({
    summary: freq,
    start,
    allDay: false,
    rrule: { freq, interval },
    uid: freq,
  });

  it("clamps a huge INTERVAL when parsing the rule", () => {
    expect(parseRRule("FREQ=WEEKLY;INTERVAL=999999999")?.interval).toBe(MAX_INTERVAL);
    expect(parseRRule("FREQ=DAILY;INTERVAL=1000")?.interval).toBe(1000);
  });

  it("returns a huge-INTERVAL weekly series promptly, with just its first date", () => {
    const t0 = performance.now();
    const parsed = expandRecurring(
      parseICS(
        ics(vevent("w", "DTSTART:20261014T090000Z", "FREQ=WEEKLY;INTERVAL=999999999"))
      ),
      now,
      windowEnd
    );
    // Unclamped too, as a hand-built rule: the stream itself must end.
    const raw = expandRecurring([timed("WEEKLY", 999_999_999)], now, windowEnd);
    expect(performance.now() - t0).toBeLessThan(500);
    const first = [Date.parse("2026-10-14T09:00:00Z")];
    expect(parsed.map((e) => e.start)).toEqual(first);
    expect(raw.map((e) => e.start)).toEqual(first);
  });

  it.each(["DAILY", "MONTHLY", "YEARLY"] as const)(
    "doesn't throw on a %s series with a huge INTERVAL",
    (freq) => {
      const first = [Date.parse("2026-10-14T09:00:00Z")];
      const parsed = () =>
        expandRecurring(
          parseICS(
            ics(
              vevent(
                "x",
                "DTSTART;TZID=Etc/UTC:20261014T090000",
                `FREQ=${freq};INTERVAL=999999999`
              )
            )
          ),
          now,
          windowEnd
        );
      expect(parsed).not.toThrow();
      expect(parsed().map((e) => e.start)).toEqual(first);
      const raw = expandRecurring([timed(freq, 999_999_999)], now, windowEnd);
      expect(raw.map((e) => e.start)).toEqual(first);
    }
  );

  it("bounds long COUNT series in a zone, and stays fast across many of them", () => {
    const series = (i: number, dtstart: string) =>
      vevent(
        `s${i}`,
        `DTSTART;TZID=America/New_York:${dtstart}`,
        "FREQ=DAILY;COUNT=100000"
      );
    // Forty that started years ago (each walks from its start to tally COUNT),
    // plus one live in the window — the shape of the report, ~4 KB of ICS.
    const old = Array.from({ length: 40 }, (_, i) => series(i, "20200101T090000"));
    const live = series(99, "20261010T090000");
    const events = parseICS(ics(...old, live));
    const t0 = performance.now();
    const out = expandRecurring(events, now, windowEnd);
    expect(performance.now() - t0).toBeLessThan(500);
    const shown = out.filter((e) => e.summary === "s99");
    // Daily within the window and no further, each at 09:00 New York.
    expect(shown.length).toBeGreaterThanOrEqual(61);
    expect(shown.length).toBeLessThanOrEqual(63);
    expect(shown.every((e) => e.start > now && e.start <= windowEnd)).toBe(true);
    const local = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    expect(shown.every((e) => local.format(e.start) === "09:00")).toBe(true);

    // A feed of thousands of them is bounded as a whole, not just per series:
    // unbounded, these 3000 would take minutes; the budget holds them to a
    // fraction of a second (the limit leaves room for a slow CI runner).
    const many = parseICS(
      ics(...Array.from({ length: 3000 }, (_, i) => series(i, "20200101T090000")))
    );
    const t1 = performance.now();
    expandRecurring(many, now, windowEnd);
    expect(performance.now() - t1).toBeLessThan(2000);
  });

  it("drops a series that fails to expand and keeps the rest", () => {
    const good: CalendarEvent = { ...timed("WEEKLY", 1), summary: "good", uid: "g" };
    const oneOff: CalendarEvent = { summary: "one-off", start: now + DAY, allDay: false };
    // An instant past Date's range: reading its wall clock throws.
    const bad: CalendarEvent = { ...timed("DAILY", 1, 9e15), summary: "bad", uid: "b" };
    const out = expandRecurring([bad, good, oneOff], now, windowEnd);
    expect(out.some((e) => e.summary === "bad")).toBe(false);
    expect(out.filter((e) => e.summary === "good").length).toBeGreaterThanOrEqual(8);
    expect(out.some((e) => e.summary === "one-off")).toBe(true);
  });

  it("fetchCalendar still serves the rest of a feed with a hostile series", async () => {
    const body = ics(
      vevent("hang", "DTSTART:20261014T090000Z", "FREQ=WEEKLY;INTERVAL=999999999"),
      vevent("crash", "DTSTART:20261014T090000Z", "FREQ=DAILY;INTERVAL=999999999"),
      [
        "BEGIN:VEVENT",
        "UID:ok",
        "SUMMARY:Far future",
        "DTSTART:20990101T120000Z",
        "END:VEVENT",
      ]
    );
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => new Response(body, { status: 200 })) as typeof fetch;
    try {
      const out = await fetchCalendar(`https://cal.example.test/${Date.now()}-381.ics`, 20);
      expect(out.some((e) => e.summary === "Far future")).toBe(true);
    } finally {
      globalThis.fetch = orig;
    }
  });

  it("steps weekly series exactly like a day-by-day walk", () => {
    // The weekly stream used to test every day; it now steps whole interval
    // weeks. Check it against that walk: Monday-start weeks, BYDAY incl. Sunday,
    // fast-forwarded (no COUNT) and tallied from the start (COUNT).
    const mondayOf = (n: number) => n - ((new Date(n * DAY).getUTCDay() + 6) % 7);
    const walk = (start: number, interval: number, byDay: number[], count?: number) => {
      const startDay = Math.floor(start / DAY);
      const out: number[] = [];
      for (let n = startDay; n * DAY <= windowEnd; n++) {
        const week = (mondayOf(n) - mondayOf(startDay)) / 7;
        if (week % interval === 0 && byDay.includes(new Date(n * DAY).getUTCDay()))
          out.push(n * DAY + (start % DAY));
      }
      return (count ? out.slice(0, count) : out).filter((t) => t > now && t <= windowEnd);
    };
    for (const startIso of ["2025-03-02T08:30:00Z", "2025-03-05T17:00:00Z"]) {
      const start = Date.parse(startIso);
      for (const interval of [1, 2, 3]) {
        for (const byDay of [[0, 1], [3], [6, 2, 0]]) {
          for (const count of [undefined, 90]) {
            const master: CalendarEvent = {
              summary: "w",
              start,
              allDay: false,
              rrule: { freq: "WEEKLY", interval, byDay, ...(count ? { count } : {}) },
              uid: "w",
            };
            const got = expandRecurring([master], now, windowEnd).map((e) => e.start);
            expect(got, `${startIso} /${interval} ${byDay} ${count}`).toEqual(
              walk(start, interval, byDay, count)
            );
          }
        }
      }
    }
  });
});

describe("fetchCalendar caching", () => {
  it("parses once and serves the cache without re-fetching within the TTL", async () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:1",
      "SUMMARY:Far future",
      "DTSTART:20990101T120000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    let calls = 0;
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(ics, { status: 200 });
    }) as typeof fetch;
    try {
      const url = `https://cal.example.test/${Date.now()}.ics`; // unique → no stale cache
      const a = await fetchCalendar(url, 5);
      const b = await fetchCalendar(url, 5);
      expect(calls).toBe(1);
      expect(a).toEqual(b);
      expect(a[0]?.summary).toBe("Far future");
    } finally {
      globalThis.fetch = orig;
    }
  });

  it("serves a stale entry immediately and refreshes in the background (#186)", async () => {
    const cal = (summary: string, dtstart: string) =>
      [
        "BEGIN:VCALENDAR",
        "BEGIN:VEVENT",
        `UID:${summary}`,
        `SUMMARY:${summary}`,
        `DTSTART:${dtstart}`,
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n");
    // Same name, same globalThis-backed state as the fetcher's cache.
    const cache = swrCache<{ events: CalendarEvent[]; name: string }>("calendar", 0);
    let body = cal("First", "20990101T120000Z");
    let calls = 0;
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(body, { status: 200 });
    }) as typeof fetch;
    try {
      const url = `https://cal.example.test/${Date.now()}-swr.ics`;
      const first = await fetchCalendar(url, 5);
      expect(first[0]?.summary).toBe("First");
      expect(calls).toBe(1);

      // Age the cache entry past its 5-minute TTL so the next read is stale.
      cache.peek(url)!.at = Date.now() - 6 * 60_000;
      body = cal("Second", "20990201T120000Z");

      // Stale-while-revalidate: this render is served the OLD event without
      // blocking on the fetch, and only kicks off the background refresh.
      const stale = await fetchCalendar(url, 5);
      expect(stale[0]?.summary).toBe("First");
      expect(calls).toBe(2); // the background refetch fired

      // Once it settles, the fresh event is cached — served without another fetch.
      await vi.waitFor(() =>
        expect(cache.peek(url)?.value.events[0]?.summary).toBe("Second")
      );
      const fresh = await fetchCalendar(url, 5);
      expect(fresh[0]?.summary).toBe("Second");
      expect(calls).toBe(2);
    } finally {
      globalThis.fetch = orig;
    }
  });

  it("expands recurring events relative to now", async () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:d",
      "SUMMARY:Daily standup",
      "DTSTART:20200101T080000Z", // years ago — only future occurrences should show
      "RRULE:FREQ=DAILY",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const orig = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(ics, { status: 200 })) as typeof fetch;
    try {
      const t0 = Date.now();
      const out = await fetchCalendar(`https://cal.example.test/${t0}-rrule.ics`, 3);
      expect(out).toHaveLength(3);
      expect(out.every((e) => e.summary === "Daily standup")).toBe(true);
      expect(out.every((e) => e.start > t0)).toBe(true);
      expect(out[1].start - out[0].start).toBe(DAY);
    } finally {
      globalThis.fetch = orig;
    }
  });
});

describe("fetchCalendar auth + WebDAV", () => {
  it("sends Basic auth and falls back to ?export for a DAV collection URL", async () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:dav",
      "SUMMARY:DAV event",
      "DTSTART:20990101T120000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const calls: { url: string; auth?: string }[] = [];
    const orig = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url: u, auth: headers.Authorization });
      // The bare collection URL serves a WebDAV listing (not ICS); ?export does.
      return u.includes("export")
        ? new Response(ics, { status: 200 })
        : new Response("<d:multistatus xmlns:d='DAV:'/>", { status: 200 });
    }) as typeof fetch;
    try {
      const url = `https://cloud.example.test/remote.php/dav/calendars/me/cal-${Date.now()}/`;
      const out = await fetchCalendar(url, 5, {
        username: "me",
        password: "secret",
      });
      expect(out[0]?.summary).toBe("DAV event");
      expect(calls).toHaveLength(2); // bare URL, then ?export
      expect(calls[1].url).toContain("?export");
      const expected = "Basic " + Buffer.from("me:secret").toString("base64");
      expect(calls.every((c) => c.auth === expected)).toBe(true);
    } finally {
      globalThis.fetch = orig;
    }
  });

  it("rejects an over-cap feed (Content-Length beyond the limit)", async () => {
    const orig = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response("BEGIN:VCALENDAR", {
        status: 200,
        headers: { "content-length": String(10 * 1024 * 1024) },
      })) as typeof fetch;
    try {
      const out = await fetchCalendar(`https://big.example.test/${Date.now()}.ics`, 5);
      expect(out).toEqual([]);
    } finally {
      globalThis.fetch = orig;
    }
  });

  it("does not append ?export when the URL already returns ICS, and omits auth when no username", async () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:p",
      "SUMMARY:Public",
      "DTSTART:20990101T120000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const calls: { url: string; auth?: string }[] = [];
    const orig = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url: String(url), auth: headers.Authorization });
      return new Response(ics, { status: 200 });
    }) as typeof fetch;
    try {
      const url = `https://cal.example.test/${Date.now()}-public.ics`;
      const out = await fetchCalendar(url, 5);
      expect(out[0]?.summary).toBe("Public");
      expect(calls).toHaveLength(1);
      expect(calls[0].url).not.toContain("export");
      expect(calls[0].auth).toBeUndefined();
    } finally {
      globalThis.fetch = orig;
    }
  });
});

describe("fetchCalendarRange", () => {
  it("returns past and future events overlapping the range, sorted", async () => {
    const at = (iso: string) =>
      new Date(iso)
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d{3}/, "");
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:future",
      "SUMMARY:Future",
      `DTSTART:${at("2026-07-20T10:00:00Z")}`,
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:past",
      "SUMMARY:Past",
      `DTSTART:${at("2026-07-02T10:00:00Z")}`,
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:outside",
      "SUMMARY:Outside",
      `DTSTART:${at("2027-01-01T10:00:00Z")}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => new Response(ics, { status: 200 })) as typeof fetch;
    try {
      const url = `https://cal.example.test/${Date.now()}-range.ics`;
      const from = Date.UTC(2026, 6, 1);
      const to = Date.UTC(2026, 7, 1);
      const out = await fetchCalendarRange(url, from, to);
      // Both July events are returned (past one included), sorted by start; the
      // January event is outside the window and dropped.
      expect(out.map((e) => e.summary)).toEqual(["Past", "Future"]);
    } finally {
      globalThis.fetch = orig;
    }
  });
});

describe("buildMonthGrid", () => {
  const ref = Date.UTC(2026, 6, 15, 12, 0, 0); // mid-July 2026

  it("lays out a Sunday-first month with neighbour days filling every week", () => {
    const grid = buildMonthGrid(ref, "UTC", 0);
    expect(grid).toMatchObject({ year: 2026, month: 7, label: "July 2026" });
    const flat = grid.weeks.flat();
    expect(grid.weeks.every((w) => w.length === 7)).toBe(true);
    // First cell is a Sunday, and July 1 sits at its weekday index.
    expect(new Date(`${flat[0].iso}T00:00:00Z`).getUTCDay()).toBe(0);
    const firstWeekday = new Date(Date.UTC(2026, 6, 1)).getUTCDay();
    expect(flat[firstWeekday].iso).toBe("2026-07-01");
    expect(flat[firstWeekday].inMonth).toBe(true);
    expect(flat[0].inMonth).toBe(false); // leading neighbour
    expect(flat.filter((c) => c.inMonth).length).toBe(31);
  });

  it("lays one out from Monday where weeks start on it (#1408)", () => {
    // July 2026 starts on a Wednesday, March on a Sunday and June on a Monday.
    const first = (month: number) => buildMonthGrid(Date.UTC(2026, month, 15, 12), "UTC", 0, "monday").weeks[0].map((c) => c.iso);
    expect(first(6).slice(0, 3)).toEqual(["2026-06-29", "2026-06-30", "2026-07-01"]);
    expect(first(2).slice(5)).toEqual(["2026-02-28", "2026-03-01"]);
    expect(first(5)[0]).toBe("2026-06-01");
    const march = buildMonthGrid(Date.UTC(2026, 2, 15, 12), "UTC", 0, "monday").weeks;
    expect(march.every((w) => w.length === 7)).toBe(true);
    expect(march.flat().filter((c) => c.inMonth)).toHaveLength(31);
  });

  it("flags the viewer's today and shifts whole months (crossing years)", () => {
    expect(buildMonthGrid(ref, "UTC", 0).weeks.flat().find((c) => c.isToday)?.iso).toBe(
      "2026-07-15"
    );
    const next = buildMonthGrid(ref, "UTC", 1);
    expect(next.label).toBe("August 2026");
    expect(next.weeks.flat().some((c) => c.isToday)).toBe(false);
    expect(buildMonthGrid(ref, "UTC", 6).label).toBe("January 2027");
    expect(buildMonthGrid(ref, "UTC", -7).label).toBe("December 2025");
  });
});

describe("eventDayKey", () => {
  it("anchors all-day events in UTC and timed events in the zone", () => {
    const allDay: CalendarEvent = {
      summary: "Trip",
      start: Date.UTC(2026, 6, 1),
      allDay: true,
    };
    expect(eventDayKey(allDay, "America/Los_Angeles")).toBe("2026-07-01");
    const timed: CalendarEvent = {
      summary: "Call",
      start: Date.UTC(2026, 6, 1, 2, 0),
      allDay: false,
    };
    expect(eventDayKey(timed, "UTC")).toBe("2026-07-01");
    expect(eventDayKey(timed, "America/Los_Angeles")).toBe("2026-06-30");
  });
});

// #849: an all-day event lasts until its day ends where it's read.
describe("when an all-day event is over", () => {
  const dec7 = { start: Date.UTC(2026, 11, 7), allDay: true };
  it("is midnight at its end in the reader's zone", () => {
    expect(eventOverAt(dec7, "America/Chicago")).toBe(Date.parse("2026-12-08T06:00:00Z"));
    expect(eventOverAt(dec7, "Australia/Sydney")).toBe(Date.parse("2026-12-07T13:00:00Z"));
    // Bin day in Chicago at 7 PM is still bin day.
    expect(upcomingEvents([{ ...dec7, title: "Bins" } as never], Date.parse("2026-12-08T01:00:00Z"), 5, "America/Chicago")).toHaveLength(1);
  });
  it("is kept a day longer where the zone isn't known", () => {
    expect(eventOverAt(dec7)).toBe(Date.UTC(2026, 11, 9));
    expect(eventOverAt({ start: 5, end: 9, allDay: false })).toBe(9);
  });
});
