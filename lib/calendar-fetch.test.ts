import { describe, it, expect, vi, afterEach } from "vitest";
import { fetchCalendarRange, probeCalendar, readCalendar, readCalendarDetails } from "./calendar-fetch";
import { log } from "./log";

const ICS = [
  "BEGIN:VCALENDAR",
  "BEGIN:VEVENT",
  "UID:private-1",
  "DTSTART:20270105T100000Z",
  "DTEND:20270105T110000Z",
  "SUMMARY:Private meeting",
  "END:VEVENT",
  "END:VCALENDAR",
  "",
].join("\r\n");

const FROM = Date.parse("2027-01-01T00:00:00Z");
const TO = Date.parse("2027-02-01T00:00:00Z");

// A CalDAV server that answers only a request carrying the right Basic auth.
function stubServer() {
  const expected = "Basic " + Buffer.from("alice:secret").toString("base64");
  const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const auth = new Headers(init?.headers).get("authorization");
    return auth === expected
      ? new Response(ICS, { status: 200 })
      : new Response("Unauthorized", { status: 401 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

// #1497: only one that didn't answer was. Asked at two addresses, it's one.
it("puts in the log that a calendar can't be read, once", async () => {
  const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
  stubServer();
  await fetchCalendarRange("https://log.cal.test/private.ics?token=secret", FROM, TO);
  expect(warn.mock.calls).toEqual([["calendar fetch error", { host: "log.cal.test", reason: "HTTP 401" }]]);
  // One a CalDAV server gives at its second address isn't a failure.
  warn.mockClear();
  vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request) => (String(url).endsWith("?export") ? new Response(ICS) : new Response("<html>"))));
  expect(await fetchCalendarRange("https://dav.cal.test/personal/", FROM, TO)).toHaveLength(1);
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
});

describe("calendar cache (#461)", () => {
  it("doesn't serve an authenticated feed's events to a request without credentials", async () => {
    stubServer();
    const url = "https://cal.test/private-a.ics";
    const withAuth = await fetchCalendarRange(url, FROM, TO, { username: "alice", password: "secret" });
    expect(withAuth.map((e) => e.summary)).toEqual(["Private meeting"]);
    const withoutAuth = await fetchCalendarRange(url, FROM, TO);
    expect(withoutAuth).toEqual([]);
  });

  it("doesn't serve them to a request with other credentials", async () => {
    stubServer();
    const url = "https://cal.test/private-b.ics";
    await fetchCalendarRange(url, FROM, TO, { username: "alice", password: "secret" });
    const wrong = await fetchCalendarRange(url, FROM, TO, { username: "alice", password: "guess" });
    expect(wrong).toEqual([]);
  });

  it("still serves one URL and credential pair from the cache", async () => {
    const fetchMock = stubServer();
    const url = "https://cal.test/private-c.ics";
    const auth = { username: "alice", password: "secret" };
    await fetchCalendarRange(url, FROM, TO, auth);
    const calls = fetchMock.mock.calls.length;
    const again = await fetchCalendarRange(url, FROM, TO, auth);
    expect(again.map((e) => e.summary)).toEqual(["Private meeting"]);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });
});

// #954: a calendar whose feed fails said "No upcoming events".
describe("readCalendar", () => {
  it("tells a calendar that can't be read from one with nothing in it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Not found", { status: 404 })));
    expect(await readCalendar("https://cal.test/broken.ics")).toBeNull();
    expect(await readCalendar("not a url")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n", { status: 200 })));
    expect(await readCalendar("https://cal.test/quiet.ics")).toEqual([]);
  });
});

// The calendar page's details (#839): a board's cards go without the notes.
describe("readCalendarDetails (#839)", () => {
  const NOTED = [
    "BEGIN:VCALENDAR",
    "X-WR-CALNAME:Family",
    "BEGIN:VEVENT",
    "UID:noted-1",
    "DTSTART:20270105T100000Z",
    "SUMMARY:Dentist",
    "LOCATION:High Street",
    "DESCRIPTION:Bring the form",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

  it("gives the page each event's notes and the feed's name", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(NOTED, { status: 200 })));
    const read = await readCalendarDetails("https://cal.test/noted.ics", FROM, TO);
    expect(read?.name).toBe("Family");
    expect(read?.events).toEqual([{ summary: "Dentist", start: Date.parse("2027-01-05T10:00:00Z"), end: undefined, allDay: false, location: "High Street", description: "Bring the form" }]);
  });

  it("gives a board's card the same events without their notes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(NOTED, { status: 200 })));
    const range = await fetchCalendarRange("https://cal.test/noted-card.ics", FROM, TO);
    expect(range).toHaveLength(1);
    expect(range[0]).not.toHaveProperty("description");
    vi.useFakeTimers({ now: FROM });
    try {
      const upcoming = await readCalendar("https://cal.test/noted-card.ics");
      expect(upcoming).toHaveLength(1);
      expect(upcoming?.[0]).not.toHaveProperty("description");
    } finally {
      vi.useRealTimers();
    }
  });

  it("is null for a calendar that can't be read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Not found", { status: 404 })));
    expect(await readCalendarDetails("https://cal.test/gone.ics", FROM, TO)).toBeNull();
  });
});

// A calendar that's down, or hangs, was asked again on every page view,
// twelve seconds each when it hung (#839, as a feed's #393).
describe("a calendar that can't be read", () => {
  it("says why it couldn't connect, as an app's check does", async () => {
    const failed = (e: unknown) => (vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(e))), probeCalendar("https://cal.test/private.ics").then((r) => r.error));
    const because = (code: string) => new TypeError("fetch failed", { cause: Object.assign(new Error("getaddrinfo at 10.0.0.9"), { code }) });
    expect(await failed(because("ENOTFOUND"))).toBe("Name not found");
    expect(await failed(because("DEPTH_ZERO_SELF_SIGNED_CERT"))).toBe("Certificate not trusted");
    expect(await failed(new DOMException("This operation was aborted", "AbortError"))).toBe("Timed out");
    // Never in the error's own words.
    expect(await failed(because("ESOMETHING"))).toBe("Couldn't connect");
  });

  it("isn't asked again for a minute", async () => {
    vi.useFakeTimers({ now: FROM, toFake: ["Date"] });
    try {
      const down = vi.fn(async () => new Response("Not found", { status: 404 }));
      vi.stubGlobal("fetch", down);
      const url = "https://cal.test/down-for-a-while.ics";
      expect(await readCalendarDetails(url, FROM, TO)).toBeNull();
      const asked = down.mock.calls.length;
      expect(asked).toBeGreaterThan(0);
      vi.setSystemTime(FROM + 59_000);
      expect(await readCalendarDetails(url, FROM, TO)).toBeNull();
      expect(down.mock.calls.length).toBe(asked);
      // A minute on, it's tried again, and read once it answers.
      const up = vi.fn(async () => new Response(ICS, { status: 200 }));
      vi.stubGlobal("fetch", up);
      vi.setSystemTime(FROM + 61_000);
      expect((await readCalendarDetails(url, FROM, TO))?.events.map((e) => e.summary)).toEqual(["Private meeting"]);
      expect(up).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
