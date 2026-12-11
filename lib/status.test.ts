import { describe, it, expect } from "vitest";
import {
  summarize,
  matchesStatus,
  passingOnGateway,
  gatewayWarning,
  statusMessage,
  formatBarLabel,
  timelineSummary,
  formatSince,
  inPlainWords,
  reasonInPlainWords,
  type BarPoint,
} from "./status";

const up = { up: true };
const down = { up: false };

describe("summarize", () => {
  it("reports all up", () => {
    expect(summarize([up, up, up])).toEqual({
      up: 3,
      down: 0,
      maintenance: 0,
      total: 3,
      allUp: true,
    });
  });

  it("counts the down services", () => {
    expect(summarize([up, down, up, down])).toEqual({
      up: 2,
      down: 2,
      maintenance: 0,
      total: 4,
      allUp: false,
    });
  });

  it("counts an app down for maintenance apart, without breaking all-up (#293)", () => {
    expect(summarize([up, { up: false, maintenance: true }])).toEqual({
      up: 1,
      down: 0,
      maintenance: 1,
      total: 2,
      allUp: true,
    });
  });

  it("treats empty input as not-all-up (nothing to report)", () => {
    expect(summarize([])).toEqual({ up: 0, down: 0, maintenance: 0, total: 0, allUp: false });
  });
});

describe("matchesStatus", () => {
  it("matches anything for an empty/blank spec", () => {
    expect(matchesStatus(200, "")).toBe(true);
    expect(matchesStatus(500, "   ")).toBe(true);
    expect(matchesStatus(404, "")).toBe(true);
  });

  it("matches single codes", () => {
    expect(matchesStatus(200, "200")).toBe(true);
    expect(matchesStatus(204, "200, 204")).toBe(true);
    expect(matchesStatus(301, "200, 204")).toBe(false);
  });

  it("matches inclusive ranges (any order)", () => {
    expect(matchesStatus(250, "200-299")).toBe(true);
    expect(matchesStatus(299, "200-299")).toBe(true);
    expect(matchesStatus(300, "200-299")).toBe(false);
    expect(matchesStatus(250, "299-200")).toBe(true);
  });

  it("handles mixed lists of ranges and singles", () => {
    expect(matchesStatus(401, "200-299, 401")).toBe(true);
    expect(matchesStatus(404, "200-399")).toBe(false);
    expect(matchesStatus(204, "200-399")).toBe(true);
  });
});

describe("statusMessage", () => {
  it("names maintenance when nothing is actually down (#293)", () => {
    expect(statusMessage([], 3, ["NAS"])).toBe("NAS is under maintenance");
    expect(statusMessage([], 3, ["NAS", "Plex"])).toBe("Maintenance in progress");
    expect(statusMessage(["Plex"], 3, ["NAS"])).toBe("Plex is down");
  });
  it("reports nothing to check yet", () => {
    expect(statusMessage([], 0)).toBe("Checking services…");
  });
  // #767: "All systems operational" above an incident the admin posted.
  it("takes an incident in force as the headline while nothing shown is down", () => {
    expect(statusMessage([], 3, [], ["Old NAS is offline"])).toBe("Old NAS is offline");
    expect(statusMessage([], 3, ["Plex"], ["Old NAS is offline"])).toBe("Old NAS is offline");
    expect(statusMessage([], 3, [], ["One", "Two"])).toBe("Incidents in progress");
    expect(statusMessage([], 3, [], [""])).toBe("Incident in progress");
    // What's down, seen, still leads.
    expect(statusMessage(["Plex"], 3, [], ["Old NAS is offline"])).toBe("Plex is down");
  });
  it("reports all up", () => {
    expect(statusMessage([], 4)).toBe("All systems operational");
  });
  it("names the single down service", () => {
    expect(statusMessage(["Plex"], 4)).toBe("Plex is down");
  });
  it("collapses to 'Multiple services down' beyond one", () => {
    expect(statusMessage(["Plex", "Grafana"], 5)).toBe("Multiple services down");
  });
});

describe("formatBarLabel", () => {
  // 14:30 UTC is 09:30 in America/Chicago (CDT, UTC-5) on this date.
  it("renders a per-poll instant in the given time zone, not UTC", () => {
    expect(formatBarLabel("2026-06-25T14:30", "America/Chicago")).toBe(
      "Jun 25, 9:30 AM"
    );
    expect(formatBarLabel("2026-06-25T14:30", "UTC")).toBe("Jun 25, 2:30 PM");
  });

  it("renders an hourly bucket in the given time zone", () => {
    expect(formatBarLabel("2026-06-25T14", "America/Chicago")).toBe(
      "Jun 25, 9 AM"
    );
  });

  it("crosses the local day boundary correctly", () => {
    // 02:00 UTC is the previous evening (21:00) in Chicago.
    expect(formatBarLabel("2026-06-25T02:00", "America/Chicago")).toBe(
      "Jun 24, 9:00 PM"
    );
  });

  it("shows a daily bucket as its calendar date without shifting the zone", () => {
    expect(formatBarLabel("2026-06-25", "America/Chicago")).toBe("Jun 25");
  });

  it("falls back to UTC when the time zone is invalid", () => {
    expect(formatBarLabel("2026-06-25T14:30", "Not/AZone")).toBe(
      "Jun 25, 2:30 PM"
    );
  });

  // #747: where the visitor's zone isn't the site's.
  it("names the zone after a clock time, and not after a date", () => {
    expect(formatBarLabel("2026-06-25T14:30", "Europe/Berlin", undefined, "Berlin")).toBe("Jun 25, 4:30 PM Berlin");
    expect(formatBarLabel("2026-06-25T14:30", "Europe/Berlin", 48 * 60_000, "Berlin")).toBe("Jun 25, 4:30 – 5:18 PM Berlin");
    expect(formatBarLabel("2026-06-25T14", "Europe/Berlin", undefined, "Berlin")).toBe("Jun 25, 4 PM Berlin");
    expect(formatBarLabel("2026-06-25", "Europe/Berlin", undefined, "Berlin")).toBe("Jun 25");
  });

  it("labels a sub-day bucket's range when given its span", () => {
    // 48-minute bucket (the 24h view): the shared date and AM/PM collapse.
    expect(
      formatBarLabel("2026-07-07T17:54", "UTC", 48 * 60 * 1000)
    ).toBe("Jul 7, 5:54 – 6:42 PM");
    // 2-minute bucket (the 1h view).
    expect(
      formatBarLabel("2026-06-25T14:30", "UTC", 2 * 60 * 1000)
    ).toBe("Jun 25, 2:30 – 2:32 PM");
  });

  it("expands a bucket range across a day boundary", () => {
    expect(
      formatBarLabel("2026-07-07T23:50", "UTC", 30 * 60 * 1000)
    ).toBe("Jul 7, 11:50 PM – Jul 8, 12:20 AM");
  });

  it("keeps a one-day bar a single date whatever zone is given", () => {
    expect(formatBarLabel("2026-06-25", "America/Chicago", 24 * 60 * 60 * 1000)).toBe("Jun 25");
  });

  it("labels a bar of several days by the dates it covers, last day inclusive (#401)", () => {
    // The 90d row strip's bars are three days each; one used to read as its
    // first date alone, as if the other two days were not in it.
    expect(formatBarLabel("2026-06-25", "America/Chicago", 3 * 24 * 60 * 60 * 1000)).toBe(
      "Jun 25 – 27"
    );
    expect(formatBarLabel("2026-10-30", "UTC", 3 * 24 * 60 * 60 * 1000)).toBe("Oct 30 – Nov 1");
  });

  it("falls back to UTC for a range label when the time zone is invalid", () => {
    expect(
      formatBarLabel("2026-06-25T14:30", "Not/AZone", 2 * 60 * 1000)
    ).toBe("Jun 25, 2:30 – 2:32 PM");
  });
});

describe("timelineSummary", () => {
  const bar = (at: string, uptime: number | null, ms: number | null = null): BarPoint => ({
    at,
    uptime,
    ms,
  });

  it("summarizes average uptime and calls out the worst bucket by its range", () => {
    // Bucket width derives from the strip given: two buckets over the 24h view
    // are 12h each, and the worst one reads as the range it really spans.
    const points = [bar("2026-07-07T17:06", 100), bar("2026-07-07T17:54", 0)];
    expect(timelineSummary(points, "UTC", "d1")).toBe(
      "24h uptime timeline: 50.0% up, worst Jul 7, 5:54 PM – Jul 8, 5:54 AM at 0.0% up"
    );
  });

  it("calls out a day-scale bar by its calendar date, or dates (#401)", () => {
    // Thirty bars: one day each on the 30d strip, three days each on 90d.
    const strip = (last: string) =>
      Array.from({ length: 30 }, (_, i) => bar(i === 29 ? last : "2026-09-01", 100));
    const days = strip("2026-10-12");
    days[29].uptime = 0;
    expect(timelineSummary(days, "America/Chicago", "d30")).toBe(
      "30d uptime timeline: 96.7% up, worst Oct 12 at 0.0% up"
    );
    const triples = strip("2026-10-10");
    triples[29].uptime = 0;
    expect(timelineSummary(triples, "America/Chicago", "d90")).toBe(
      "90d uptime timeline: 96.7% up, worst Oct 10 – 12 at 0.0% up"
    );
  });

  // #769: the worst window began before the first check, and on the 30d
  // strip ended in the future.
  it("keeps the worst window between the first check and now", () => {
    const points = [bar("2026-07-07T17:06", 100), bar("2026-07-07T17:54", 0)];
    const from = Date.UTC(2026, 6, 7, 18, 26);
    const to = Date.UTC(2026, 6, 7, 18, 40);
    expect(timelineSummary(points, "UTC", "d1", null, "", { from, to })).toBe(
      "24h uptime timeline: 50.0% up, worst Jul 7, 6:26 – 6:40 PM at 0.0% up"
    );
    // Bounds outside the bar leave it whole.
    expect(timelineSummary(points, "UTC", "d1", null, "", { from: Date.UTC(2026, 6, 1), to: Date.UTC(2026, 6, 9) })).toBe(
      "24h uptime timeline: 50.0% up, worst Jul 7, 5:54 PM – Jul 8, 5:54 AM at 0.0% up"
    );
  });

  it("averages only the buckets that carry data, ignoring no-data gaps", () => {
    const points = [bar("2026-07-07T17:06", 100), bar("2026-07-07T17:54", null)];
    expect(timelineSummary(points, "UTC", "d1")).toBe(
      "24h uptime timeline: 100.0% up, worst Jul 7, 5:06 PM – Jul 8, 5:06 AM at 100.0% up"
    );
  });

  it("describes an all-empty strip without a fabricated 0%", () => {
    const points = [bar("2026-07-07T17:06", null), bar("2026-07-07T17:54", null)];
    expect(timelineSummary(points, "UTC", "d1")).toBe(
      "24h uptime timeline: no data yet"
    );
  });

  it("quotes the displayed windowed % over the bucket mean when given", () => {
    // Bucket mean would say 50.0%; the row's windowed figure (weighted by real
    // sample counts) says 90.5% — the spoken summary must match the visible one.
    const points = [bar("2026-07-07T17:06", 100), bar("2026-07-07T17:54", 0)];
    expect(timelineSummary(points, "UTC", "d1", 90.5)).toBe(
      "24h uptime timeline: 90.5% up, worst Jul 7, 5:54 PM – Jul 8, 5:54 AM at 0.0% up"
    );
    // A null windowed % (no data for the range) falls back to the bucket mean.
    expect(timelineSummary(points, "UTC", "d1", null)).toBe(
      "24h uptime timeline: 50.0% up, worst Jul 7, 5:54 PM – Jul 8, 5:54 AM at 0.0% up"
    );
  });

  it("describes history only — no live 'currently' clause (#141)", () => {
    // The strip is history; live state is the row's detail line's job.
    const points = [bar("2026-07-07T17:06", 100)];
    expect(timelineSummary(points, "UTC", "d1")).toBe(
      "24h uptime timeline: 100.0% up, worst Jul 7, 5:06 PM – Jul 8, 5:06 PM at 100.0% up"
    );
    expect(timelineSummary([], "UTC", "d1")).toBe("24h uptime timeline: no data yet");
  });
});

describe("formatSince", () => {
  // Jul 4 2026, 22:04 UTC — 5:04 PM in America/Chicago (CDT, UTC-5).
  const ms = Date.UTC(2026, 6, 4, 22, 4);

  it("shows month + day for the day-scale ranges", () => {
    expect(formatSince(ms, "UTC", "d90")).toBe("Jul 4");
    expect(formatSince(ms, "UTC", "d30")).toBe("Jul 4");
  });

  it("shows a clock time for the 1h range", () => {
    expect(formatSince(ms, "America/Chicago", "h1")).toBe("5:04 PM");
    expect(formatSince(ms, "UTC", "h1")).toBe("10:04 PM");
  });

  it("formats in the given zone, crossing the day boundary", () => {
    // 02:00 UTC on Jul 4 is the previous evening in Chicago.
    expect(formatSince(Date.UTC(2026, 6, 4, 2, 0), "America/Chicago", "d30")).toBe(
      "Jul 3"
    );
  });

  it("falls back to UTC when the time zone is invalid", () => {
    expect(formatSince(ms, "Not/AZone", "h1")).toBe("10:04 PM");
    expect(formatSince(ms, "Not/AZone", "d90")).toBe("Jul 4");
  });

  it("names the zone after the 1h range's clock time (#747)", () => {
    expect(formatSince(ms, "Europe/Berlin", "h1", "Berlin")).toBe("12:04 AM Berlin");
    expect(formatSince(ms, "Europe/Berlin", "d30", "Berlin")).toBe("Jul 5");
  });
});

// #667: an "Any response" check that a reverse proxy's 502 or 504 kept green.
describe("passingOnGateway", () => {
  const anyHttp = { checkType: "http", expectStatus: "" };
  it("is an HTTP check on any response that got a 502 or 504", () => {
    expect(passingOnGateway(anyHttp, { up: true, status: 502 })).toBe(true);
    expect(passingOnGateway(anyHttp, { up: true, status: 504 })).toBe(true);
    expect(passingOnGateway({ ...anyHttp, expectStatus: "  " }, { up: true, status: 502 })).toBe(true);
  });
  it("leaves out 503, which apps send themselves, and every other code", () => {
    for (const status of [200, 401, 500, 503]) expect(passingOnGateway(anyHttp, { up: true, status })).toBe(false);
  });
  it("leaves out a rule the admin chose, and other kinds of check", () => {
    expect(passingOnGateway({ checkType: "http", expectStatus: "200-399, 502" }, { up: true, status: 502 })).toBe(false);
    expect(passingOnGateway({ checkType: "keyword", expectStatus: "" }, { up: true, status: 502 })).toBe(false);
    expect(passingOnGateway(anyHttp, { up: false, status: 502 })).toBe(false);
    expect(passingOnGateway(anyHttp, null)).toBe(false);
  });
  it("says what happened in words a visitor can follow", () => {
    expect(gatewayWarning(502)).toBe("Its proxy answered HTTP 502: the app behind it isn't responding");
  });
});

describe("inPlainWords (#803)", () => {
  it("says the answer as the household would, never against the dot", () => {
    expect(inPlainWords(undefined)).toBe("Checking");
    expect(inPlainWords({ up: true, status: 200, ms: 1 })).toBe("Working");
    expect(inPlainWords({ up: true, status: null, ms: 1 })).toBe("Working");
    expect(inPlainWords({ up: true, status: 401, ms: 1 })).toBe("Working, behind a sign-in");
    expect(inPlainWords({ up: true, status: 403, ms: 1 })).toBe("Working, behind a sign-in");
    expect(inPlainWords({ up: false, status: 401, ms: 1 })).toBe("Asks for a sign-in");
    expect(inPlainWords({ up: false, status: 500, ms: 1 })).toBe("Not working");
    expect(inPlainWords({ up: false, status: null, ms: 1, reason: "Timed out after 5s" })).toBe("Not responding");
    expect(inPlainWords({ up: false, status: null, ms: 1, reason: "Connection refused" })).toBe("Unreachable");
    expect(inPlainWords({ up: false, status: null, ms: 1, maintenance: true })).toBe("Under maintenance");
    expect(inPlainWords({ up: false, status: null, ms: 0, pending: true })).toBe("Waiting for its first check");
  });

  it("says why a check got no answer in a few words", () => {
    expect(reasonInPlainWords(undefined)).toBe("Not working");
    expect(reasonInPlainWords("Timed out connecting")).toBe("Not responding");
    expect(reasonInPlainWords("Name not found")).toBe("Unreachable");
    expect(reasonInPlainWords("DNS server didn't answer")).toBe("Unreachable");
    expect(reasonInPlainWords("Host unreachable")).toBe("Unreachable");
    expect(reasonInPlainWords("Port not allowed for HTTP")).toBe("Unreachable");
    expect(reasonInPlainWords("Certificate expired")).toBe("Not working");
  });
});
