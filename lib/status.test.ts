import { describe, it, expect } from "vitest";
import {
  downSince,
  downSinceWords,
  lastCheckedWords,
  namedWords,
  sinceWhen,
  statusSummary,
  uptimeWords,
  outagesFirst,
  wordsText,
  STATUS_WORDS_MOST,
  type AppStatus,
  type StatusWords,
  summarize,
  matchesStatus,
  downOnSignIn,
  passingOnGateway,
  gatewayWarning,
  formatBarLabel,
  barsSince,
  timelineSummary,
  checkQuestion,
  countsFrom,
  formatSince,
  forHousehold,
  inPlainWords,
  outageForHousehold,
  reasonInPlainWords,
  askedRange,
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

// What a status summary says (#917, #767, #819): the wall's ring, a board's
// status line and the Status page alike.
const upApp = (name: string, extra: Partial<AppStatus> = {}) => ({ name, status: { up: true, status: 200, ms: 5, ...extra } as AppStatus });
const downApp = (name: string, extra: Partial<AppStatus> = {}) => ({ name, status: { up: false, status: null, ms: 0, ...extra } as AppStatus });
const said = (forms: StatusWords[]) => forms.map((f) => (f.cut ? `${f.names} | ${f.verb}` : wordsText(f)).replace(/\u00a0/g, " "));

describe("statusSummary", () => {
  const first = (apps: ReturnType<typeof upApp>[], incidents: string[] = []) => {
    const s = statusSummary(apps, incidents);
    return [s.tone, said(s.forms)[0]];
  };
  it("says what's down first, then an incident, maintenance, a warning, else all's well", () => {
    expect(first([])).toEqual(["checking", "Checking services…"]);
    expect(first([upApp("Plex"), downApp("NAS")], ["Router swap"])).toEqual(["down", "NAS is down"]);
    // #767: "All systems operational" above an incident the admin posted.
    expect(first([upApp("Plex"), upApp("NAS")], ["Router swap"])).toEqual(["incident", "Router swap"]);
    expect(first([upApp("Plex"), downApp("NAS", { maintenance: true })], ["Router swap"])).toEqual(["incident", "Router swap"]);
    expect(first([upApp("Plex")], ["One", "Two"])).toEqual(["incident", "Incidents in progress"]);
    expect(first([upApp("Plex")], [""])).toEqual(["incident", "Incident in progress"]);
    // #293: maintenance where nothing is down.
    expect(first([upApp("Plex"), downApp("NAS", { maintenance: true })])).toEqual(["maintenance", "NAS is under maintenance"]);
    expect(first([upApp("Plex"), downApp("NAS", { maintenance: true }), downApp("Wiki", { maintenance: true })])).toEqual([
      "maintenance",
      "NAS and Wiki are under maintenance",
    ]);
    // #819's second try-out: the wall named Grafana's warning, and the
    // board's line and the Status page said "All systems operational".
    expect(first([upApp("Plex"), upApp("Grafana", { warning: "Its proxy answered HTTP 502" })])).toEqual(["warning", "Grafana needs a look"]);
    expect(first([upApp("Plex"), upApp("NAS")])).toEqual(["up", "All systems operational"]);
  });
  // #917: "Multiple services down" named none. #819's second try-out: the
  // wall and the rest named a different first app, and only the wall said
  // everything was down.
  it("names what's down as the wall does, and says when everything is", () => {
    const apps = ["Plex", "Grafana", "NAS", "Wiki", "Mealie"];
    expect(first([downApp("Plex"), downApp("Grafana"), ...apps.slice(2).map((n) => upApp(n))])).toEqual(["down", "Plex and Grafana are down"]);
    expect(first([downApp("Plex"), downApp("Grafana"), downApp("NAS"), upApp("Wiki")])).toEqual(["down", "Plex, Grafana and NAS are down"]);
    expect(first([...apps.slice(0, 4).map((n) => downApp(n)), upApp("Mealie")])).toEqual(["down", "Plex, Grafana and 2 more are down"]);
    expect(first(apps.map((n) => downApp(n)))).toEqual(["down", "Everything is down"]);
  });
  // The review of #819's second round: held to the wall's two lines, the
  // board's line and the Status page said "2 apps are down" of two
  // ordinary names. They name them; the wall says what fits, the same app
  // first.
  it("names them all where there's room, and as much as fits under the ring", () => {
    const apps = [downApp("Home Assistant"), downApp("Nextcloud"), upApp("Plex")];
    expect(said(statusSummary(apps).forms)[0]).toBe("Home Assistant and Nextcloud are down");
    expect(said(statusSummary(apps, [], STATUS_WORDS_MOST).forms)).toEqual(["2 apps are down"]);
    expect(said(statusSummary([downApp("Plex"), downApp("Nextcloud"), upApp("NAS")], [], STATUS_WORDS_MOST).forms)[0]).toBe("Plex and Nextcloud are down");
    const seven = ["Living room Plex Media Server", "Jellyfin", "Seerr", "Sonarr", "Radarr", "Prowlarr", "Bazarr"];
    expect(said(statusSummary([...seven.map((n) => downApp(n)), upApp("NAS")]).forms)[0]).toBe("Living room Plex Media Server, Jellyfin and 5 more are down");
  });
  // The audit's of December 31: "Old NAS is down" didn't tell the household
  // what it had to do with them.
  it("says what one app that's down is for, where there's room", () => {
    const nas = { ...downApp("Old NAS"), what: "Backups" };
    expect(said(statusSummary([nas, upApp("Plex")], [], STATUS_WORDS_MOST).forms).slice(0, 2)).toEqual(["Old NAS (Backups) is down", "Old NAS is down"]);
    for (const what of [undefined, "", "  ", "Every photo since 2009, and the laptops' backups"]) expect(said(statusSummary([{ ...nas, what }, upApp("Plex")]).forms)[0]).toBe("Old NAS is down");
    expect(said(statusSummary([{ ...downApp("Paperless-ngx"), what: "Documents" }, upApp("Plex")], [], STATUS_WORDS_MOST).forms)[0]).toBe("Paperless-ngx is down");
    // Several are named alone, and so is one that only needs a look.
    expect(said(statusSummary([nas, { ...downApp("Plex"), what: "Films" }, upApp("Wiki")]).forms)[0]).toBe("Old NAS and Plex are down");
    expect(said(statusSummary([{ ...upApp("Wiki", { warning: "502" }), what: "Notes" }, upApp("Plex")]).forms)[0]).toBe("Wiki needs a look");
  });

  // #1227: a status card about some of the apps doesn't speak for the rest.
  it("says it of some of the apps alone", () => {
    const some = (apps: ReturnType<typeof upApp>[]) => said(statusSummary(apps, [], Infinity, true).forms)[0];
    expect(some([upApp("Plex")])).toBe("Plex is up");
    expect(some([upApp("Plex"), upApp("Jellyfin")])).toBe("Both apps are up");
    expect(some([upApp("Plex"), upApp("Jellyfin"), upApp("Seerr")])).toBe("All 3 apps are up");
    expect(some([downApp("Plex"), downApp("Jellyfin"), downApp("Seerr")])).toBe("All 3 apps are down");
    expect(some([downApp("Plex"), upApp("Jellyfin")])).toBe("Plex is down");
  });
});

// #1227
describe("outagesFirst", () => {
  it("puts what's down first, then maintenance, then what needs a look, each in the site's order", () => {
    const apps = [upApp("Plex"), upApp("NAS", { warning: "Certificate expires in 5 days" }), downApp("Wiki", { maintenance: true }), upApp("Seerr"), downApp("Mealie"), downApp("Grafana")].map((a) => ({ id: a.name, status: a.status }));
    const statuses = new Map(apps.map((a) => [a.id, a.status]));
    const order = outagesFirst([...apps, { id: "New" }], statuses).map((a) => a.id);
    expect(order).toEqual(["Mealie", "Grafana", "Wiki", "NAS", "Plex", "Seerr", "New"]);
    expect(outagesFirst(apps, new Map()).map((a) => a.id)).toEqual(apps.map((a) => a.id));
  });
});

// The review of #819: in two lines under the ring, a long list was cut where
// the lines ended, "2 more" with it, and nothing on the wall said who "…"
// was. Then its own review: the limit skipped two names, the shorter forms
// and a single one, and "are down" was cut from each of these.
describe("namedWords", () => {
  const DOWN = { one: "is down", many: "are down", every: "Everything is down" };
  const MAINTENANCE = { one: "is under maintenance", many: "are under maintenance" };
  it("names one, two, and a short list whole, with shorter ways after for a wider font", () => {
    expect(said(namedWords(["Old NAS"], 17, DOWN, STATUS_WORDS_MOST))).toEqual(["Old NAS is down", "Old NAS | is down"]);
    expect(said(namedWords(["Plex", "Seerr"], 17, DOWN, STATUS_WORDS_MOST))).toEqual(["Plex and Seerr are down", "Plex and 1 more are down", "2 apps are down"]);
    expect(said(namedWords(["Plex", "Seerr", "NAS"], 17, DOWN, STATUS_WORDS_MOST))).toEqual(["Plex, Seerr and NAS are down", "Plex and 2 more are down", "3 apps are down"]);
  });
  it("keeps to what fits two lines, every way it's said", () => {
    for (const names of [
      ["Immich", "Paperless-ngx"],
      ["Paperless-ngx", "Home Assistant"],
      ["Nginx Proxy Manager", "Old NAS"],
      ["UniFi Network Application", "Grafana", "Mealie"],
      ["Grafana", "Mealie", "Home Assistant", "Old NAS"],
      ["Plex", "Jellyfin", ...Array.from({ length: 10 }, (_, i) => `App ${i}`)],
      // #819's second try-out: "Living room Plex Media Server and 6…".
      ["Living room Plex Media Server", "Jellyfin", "Seerr", "Sonarr", "Radarr", "Prowlarr", "Bazarr"],
    ]) {
      const forms = said(namedWords(names, 17, DOWN, STATUS_WORDS_MOST));
      expect(forms.every((f) => f.length <= STATUS_WORDS_MOST)).toBe(true);
      expect(forms.at(-1)).toBe(`${names.length} apps are down`);
    }
    expect(said(namedWords(["Immich", "Paperless-ngx"], 17, DOWN, STATUS_WORDS_MOST))).toEqual(["Immich and 1 more are down", "2 apps are down"]);
    expect(said(namedWords(["UniFi Network Application", "Grafana", "Mealie"], 17, DOWN, STATUS_WORDS_MOST))).toEqual(["3 apps are down"]);
    expect(said(namedWords(["Home Assistant", "Old NAS"], 17, MAINTENANCE, STATUS_WORDS_MOST))).toEqual(["2 apps are under maintenance"]);
    // Said smaller on the wall, more of it fits.
    expect(said(namedWords(["Home Assistant", "Old NAS"], 17, MAINTENANCE, 37))).toEqual(["2 apps are under maintenance"]);
    expect(said(statusSummary([downApp("NAS", { maintenance: true }), downApp("Wiki", { maintenance: true }), upApp("Plex")]).forms)[0]).toBe(
      "NAS and Wiki are under maintenance"
    );
  });
  it("cuts one name too long short on a line of its own, and never what happened to it", () => {
    expect(said(namedWords(["Home Assistant (Raspberry Pi)"], 17, DOWN, STATUS_WORDS_MOST))).toEqual(["Home Assistant (Raspberry Pi) | is down"]);
    // #819's second try-out: "Backup NAS in the garage (the old…".
    expect(said(namedWords(["Backup NAS in the garage (the old one)"], 17, DOWN, STATUS_WORDS_MOST))).toEqual(["Backup NAS in the garage (the old one) | is down"]);
    expect(said(namedWords(["Grafana"], 17, MAINTENANCE, STATUS_WORDS_MOST))).toEqual(["Grafana is under maintenance", "Grafana | is under maintenance"]);
  });
  it("says when everything is down, and not of one app alone", () => {
    expect(said(namedWords(Array.from({ length: 17 }, (_, i) => `App ${i}`), 17, DOWN, STATUS_WORDS_MOST))).toEqual(["Everything is down"]);
    expect(said(namedWords(["Old NAS"], 1, DOWN, STATUS_WORDS_MOST))[0]).toBe("Old NAS is down");
    expect(said(namedWords(["Plex", "Old NAS"], 2, { one: "needs a look", many: "need a look" }, STATUS_WORDS_MOST))[0]).toBe("Plex and Old NAS need a look");
    expect(namedWords([], 17, DOWN, STATUS_WORDS_MOST)).toEqual([]);
    // With no limit, the whole list, and one name whole too.
    expect(said(namedWords(["Home Assistant (Raspberry Pi)"], 17, DOWN))).toEqual(["Home Assistant (Raspberry Pi) is down", "Home Assistant (Raspberry Pi) | is down"]);
  });
});

// #819 and its reviews: since when is said of one app, or of several that
// went in the same check, never of several that didn't.
describe("downSince", () => {
  it("is the first mark, said of all where they went together, else of the one down longest", () => {
    expect(downSince([])).toBeNull();
    expect(downSince([{ name: "Plex" }])).toBeNull();
    expect(downSince([{ name: "Plex", downSince: 5 }])).toEqual({ since: 5, name: null, all: true });
    // One marked of two down: the other may have gone first, unmarked.
    expect(downSince([{ name: "Plex" }, { name: "NAS", downSince: 9 }])).toEqual({ since: 9, name: "NAS", all: false });
    const at = 1_000_000;
    expect(downSince([{ name: "Plex", downSince: at + 600_000 }, { name: "NAS", downSince: at }])).toEqual({ since: at, name: "NAS", all: false });
    // #819's second try-out: several went in the same check, and one was
    // named at random.
    expect(downSince([{ name: "Plex", downSince: at + 2_000 }, { name: "NAS", downSince: at }])).toEqual({ since: at, name: null, all: true });
    expect(downSince([{ name: "Plex", downSince: at + 2_000 }, { name: "NAS", downSince: at }, { name: "Wiki", downSince: at + 600_000 }])).toEqual({
      since: at,
      name: null,
      all: false,
    });
  });
});

describe("since when", () => {
  const now = Date.parse("2026-12-17T18:00:00Z"); // noon in Chicago, a Thursday
  const tz = "America/Chicago";
  it("says the time on the day, the day within the week, and else the date, a time on one line", () => {
    expect(sinceWhen(Date.parse("2026-12-17T12:17:00Z"), now, tz)).toBe("6:17\u00a0AM");
    expect(sinceWhen(Date.parse("2026-12-15T12:17:00Z"), now, tz)).toBe("Tuesday 6:17\u00a0AM");
    expect(sinceWhen(Date.parse("2026-12-01T12:17:00Z"), now, tz)).toBe("Dec\u00a01");
    // Late last night is yesterday, on the wall's own clock.
    expect(sinceWhen(Date.parse("2026-12-17T05:30:00Z"), now, tz)).toBe("Wednesday 11:30\u00a0PM");
    expect(sinceWhen(Date.parse("2026-12-17T12:17:00Z"), now, "Not/AZone")).toBe("12:17\u00a0PM");
    // The review of #819: the week is the calendar's, not 144 hours: six
    // days back is still its weekday, seven is a date.
    expect(sinceWhen(Date.parse("2026-12-11T23:00:00Z"), now, tz)).toBe("Friday 5:00\u00a0PM");
    expect(sinceWhen(Date.parse("2026-12-10T23:00:00Z"), now, tz)).toBe("Dec\u00a010");
  });
  // The review of #819: "since Wednesday 11:59 PM" only just held the
  // ring's line, and "Not checked since Wednesday 11:59 PM" was cut there.
  it("says it in the wall's short line", () => {
    expect(downSinceWords(Date.parse("2026-12-17T12:17:00Z"), now, tz)).toBe("since 6:17\u00a0AM");
    expect(downSinceWords(Date.parse("2026-12-17T05:59:00Z"), now, tz)).toBe("since Wed 11:59\u00a0PM");
    expect(downSinceWords(Date.parse("2026-12-01T12:17:00Z"), now, tz)).toBe("since Dec\u00a01");
    expect(lastCheckedWords(Date.parse("2026-12-17T18:40:00Z") - 3_600_000, now, tz)).toBe("Last checked 11:40\u00a0AM");
    expect(lastCheckedWords(Date.parse("2026-12-17T05:59:00Z"), now, tz)).toBe("Last checked Wed");
    expect(lastCheckedWords(Date.parse("2026-12-01T12:17:00Z"), now, tz)).toBe("Last checked Dec\u00a01");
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

// #1256: a status card's row opens its app's page over the card's own days.
describe("the range an address asks for", () => {
  it("is taken by its key or its label, and is none otherwise", () => {
    expect([askedRange("d7"), askedRange("7d"), askedRange("24h")]).toEqual(["d7", "d7", "d1"]);
    expect([askedRange(null), askedRange(undefined), askedRange(""), askedRange("d8"), askedRange(["d7", "d30"])]).toEqual([null, null, null, null, null]);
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
    const points = [bar("2026-07-07T05:54", 100), bar("2026-07-07T17:54", 0)];
    expect(timelineSummary(points, "UTC", "d1")).toBe(
      "24h uptime timeline: 50.0% up, worst Jul 7, 5:54 PM – Jul 8, 5:54 AM at 0.0% up"
    );
  });

  // #1258: a day's strip starts on the hour its figure counts from, so at
  // 5:36 PM it's 23 hours and 36 minutes, its bars 47 minutes 12 seconds each.
  it("ends a bar of the 24h strip where the next one starts", () => {
    const from = Date.UTC(2026, 6, 6, 18);
    const points = Array.from({ length: 30 }, (_, i) =>
      bar(new Date(from + i * 47.2 * 60_000).toISOString().slice(0, 16), i === 5 ? 0 : 100)
    );
    expect(points[6].at).toBe("2026-07-06T22:43");
    expect(timelineSummary(points, "UTC", "d1")).toBe("24h uptime timeline: 96.7% up, worst Jul 6, 9:56 – 10:43 PM at 0.0% up");
  });

  it("does on the 7d strip too, which starts on the hour (#1256)", () => {
    const from = Date.UTC(2026, 6, 6, 18);
    // 167 hours and 30 minutes, at 5:30 PM a week later.
    const points = Array.from({ length: 30 }, (_, i) => bar(new Date(from + i * 335 * 60_000).toISOString().slice(0, 16), i === 1 ? 0 : 100));
    expect(timelineSummary(points, "UTC", "d7")).toBe("7d uptime timeline: 96.7% up, worst Jul 6, 11:35 PM – Jul 7, 5:10 AM at 0.0% up");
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
    // #875: a check added on Oct 11, in the visitor's zone, says the days
    // it has been checked, and none after today.
    const within = { from: Date.UTC(2026, 9, 11, 15), to: Date.UTC(2026, 9, 12, 15) };
    expect(timelineSummary(triples, "America/Chicago", "d90", null, "", within)).toBe(
      "90d uptime timeline: 96.7% up, worst Oct 11 – 12 at 0.0% up"
    );
    expect(timelineSummary(triples, "America/Chicago", "d90", null, "", { from: within.from, to: within.from })).toBe(
      "90d uptime timeline: 96.7% up, worst Oct 11 at 0.0% up"
    );
    // 2 AM on Oct 12 in UTC is still Oct 11 in Chicago.
    expect(timelineSummary(triples, "America/Chicago", "d90", null, "", { from: Date.UTC(2026, 9, 12, 2) })).toBe(
      "90d uptime timeline: 96.7% up, worst Oct 11 – 12 at 0.0% up"
    );
  });

  // #769: the worst window began before the first check, and on the 30d
  // strip ended in the future.
  it("keeps the worst window between the first check and now", () => {
    const points = [bar("2026-07-07T05:54", 100), bar("2026-07-07T17:54", 0)];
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

  // A bar shorter than an hour takes its hour's ratio, so one was red from
  // before anything had checked the app.
  it("has nothing in a bar that was over before the first check", () => {
    const strip = [bar("2026-07-07T04:28", 0), bar("2026-07-07T05:14", 0), bar("2026-07-07T06:00", 100)];
    const first = Date.UTC(2026, 6, 7, 5, 53);
    expect(barsSince(strip, "d1", first).map((p) => p.uptime)).toEqual([null, 0, 100]);
    expect(barsSince(strip, "d1", null)).toBe(strip);
    expect(barsSince(strip, "d1", Date.UTC(2026, 6, 1))).toBe(strip);
    // A day's bar says a date, which has what was checked in it.
    const days = [bar("2026-07-06", 0), bar("2026-07-07", 100)];
    expect(barsSince(days, "d30", first)).toBe(days);
  });

  it("averages only the buckets that carry data, ignoring no-data gaps", () => {
    const points = [bar("2026-07-07T17:06", 100), bar("2026-07-08T05:06", null)];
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
    const points = [bar("2026-07-07T05:54", 100), bar("2026-07-07T17:54", 0)];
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

// The try-out of #1227: an app that had missed a check read "100.0%".
describe("uptimeWords", () => {
  it("says 100% only of one that never missed a check", () => {
    expect([100, 99.97, 99.94, 99.2, 0, null].map(uptimeWords)).toEqual(["100.0%", "99.9%", "99.9%", "99.2%", "0.0%", "—"]);
  });

  it("is how a strip's label says them too", () => {
    expect(timelineSummary([{ at: "2026-07-07T17:06", uptime: 99.96, ms: null }], "UTC", "d30", 99.97)).toMatch(/: 99\.9% up, worst .* at 99\.9% up$/);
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
// #1400: a 403 was down in red, with nothing leading to the choice that fits.
describe("downOnSignIn", () => {
  it("is an HTTP check down on a 401 or a 403, and nothing else", () => {
    const http = { checkType: "http" };
    expect(downOnSignIn(http, { up: false, status: 403 })).toBe(true);
    expect(downOnSignIn({}, { up: false, status: 401 })).toBe(true);
    expect(downOnSignIn(http, { up: true, status: 403 })).toBe(false);
    expect(downOnSignIn(http, { up: false, status: 500 })).toBe(false);
    expect(downOnSignIn({ checkType: "keyword" }, { up: false, status: 403 })).toBe(false);
    expect(downOnSignIn(http, undefined)).toBe(false);
  });
});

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

describe("what the household is sent of a check (#1183)", () => {
  const checks: AppStatus[] = [
    { up: true, status: 200, ms: 1 },
    { up: true, status: 403, ms: 1 },
    { up: false, status: 401, ms: 1 },
    { up: false, status: 503, ms: 1, downSince: 5 },
    { up: false, status: 200, ms: 1, reason: "Keyword not found" },
    { up: false, status: null, ms: 1, reason: "Connection refused" },
    { up: false, status: null, ms: 1, reason: "Timed out after 5s", maintenance: true },
    { up: false, status: null, ms: 0, pending: true, untimed: true },
    { up: true, status: 502, ms: 1, warning: gatewayWarning(502) },
    { up: true, status: 200, ms: 1, warning: "Certificate expires in 5 days" },
  ];
  it("reads the same as before, with no code or reason in it", () => {
    for (const s of checks) {
      const sent = forHousehold(s);
      expect(inPlainWords(sent)).toBe(inPlainWords(s));
      expect(sent).toMatchObject({ up: s.up, ms: s.ms, status: null });
      expect(sent).not.toHaveProperty("reason");
      expect(JSON.stringify(sent)).not.toMatch(/HTTP|\b(200|401|403|502|503)\b|refused|Keyword/);
    }
    expect(forHousehold(checks[8]).warning).toBe("The app behind its proxy isn't responding");
    expect(forHousehold(checks[9]).warning).toBe("Certificate expires in 5 days");
    expect(forHousehold(checks[3]).downSince).toBe(5);
  });
  it("changes nothing the second time, as under View as", () => {
    for (const s of checks) expect(forHousehold(forHousehold(s))).toEqual(forHousehold(s));
    for (const reason of ["HTTP 503", "Timed out after 5s", "Name not found", "Keyword not found", undefined]) {
      const once = outageForHousehold({ startMs: 1, reason });
      expect(outageForHousehold(once)).toEqual(once);
    }
  });
});

describe("inPlainWords (#803)", () => {
  it("says the answer as the household would, never against the dot", () => {
    expect(inPlainWords(undefined)).toBe("Checking");
    expect(inPlainWords({ up: true, status: 200, ms: 1 })).toBe("Working");
    expect(inPlainWords({ up: true, status: null, ms: 1 })).toBe("Working");
    expect(inPlainWords({ up: true, status: 401, ms: 1 })).toBe("Working, at its own sign-in page");
    expect(inPlainWords({ up: true, status: 403, ms: 1 })).toBe("Working, at its own sign-in page");
    expect(inPlainWords({ up: false, status: 401, ms: 1 })).toBe("Asks for its own sign-in");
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
    expect(reasonInPlainWords("Port not allowed for web requests")).toBe("Unreachable");
    expect(reasonInPlainWords("Certificate expired")).toBe("Not working");
  });
});

// #1196: a stored one, so what it leaves out matters as much as what it has.
describe("checkQuestion", () => {
  const app = { url: "http://nas.lan:5000/", checkType: "http" as const, expectStatus: "", keyword: "", jsonQuery: "" };
  it("changes with what the check asks, and with nothing else", () => {
    expect(checkQuestion({ ...app, url: "http://nas.lan:5001/" })).not.toBe(checkQuestion(app));
    expect(checkQuestion({ ...app, expectStatus: "200" })).not.toBe(checkQuestion(app));
    expect(checkQuestion({ ...app, checkType: "tcp" })).not.toBe(checkQuestion(app));
    expect(checkQuestion({ ...app, keyword: "left from before" })).toBe(checkQuestion(app));
    // As the check reads it.
    expect(checkQuestion({ ...app, url: "http://nas.lan:5000 " })).toBe(checkQuestion(app));
    const word = { ...app, checkType: "keyword" as const, keyword: "Welcome" };
    expect(checkQuestion({ ...word, keyword: " welcome" })).toBe(checkQuestion(word));
    const ping = { ...app, checkType: "icmp" as const };
    expect(checkQuestion({ ...ping, url: "https://nas.lan/other" })).toBe(checkQuestion(ping));
    const dns = { ...app, checkType: "dns" as const };
    expect(checkQuestion({ ...dns, dnsName: "home.lan" })).not.toBe(checkQuestion(dns));
    // An address of its own (#1406) is what it asks, wherever the app opens.
    const own = { ...app, checkUrl: "http://10.0.0.2:5000" };
    expect(checkQuestion(own)).not.toBe(checkQuestion(app));
    expect(checkQuestion({ ...own, url: "https://moved.example.com" })).toBe(checkQuestion(own));
    expect(checkQuestion({ ...app, checkUrl: "" })).toBe(checkQuestion(app));
    const push = { ...app, checkType: "push" as const };
    expect(checkQuestion({ ...push, url: "http://elsewhere.lan" })).toBe(checkQuestion(push));
  });
});

describe("countsFrom", () => {
  const now = Date.UTC(2026, 11, 24, 12);
  const H = 3_600_000;
  it("says when the check changed inside the range, else how far back the history goes, else nothing", () => {
    expect(countsFrom({ since: 0, changed: now - 2 * H }, "d1", now, "UTC")).toBe("check changed Dec 24");
    expect(countsFrom({ since: 0, changed: now - 2 * H }, "h1", now, "UTC")).toBeNull();
    expect(countsFrom({ since: now - 2 * H, changed: null }, "d1", now, "UTC")).toBe("since Dec 24");
    expect(countsFrom({ since: 0, changed: null }, "d90", now, "UTC")).toBeNull();
  });
});

describe("timelineSummary past a changed check (#1196)", () => {
  it("says nothing of the bars before it when there are none after", () => {
    const points = [
      { at: "2026-12-24T00:00", uptime: 0, ms: null },
      { at: "2026-12-24T08:00", uptime: null, ms: null, changed: Date.UTC(2026, 11, 24, 10) },
    ];
    expect(timelineSummary(points, "UTC", "d1", null)).toBe("24h uptime timeline: no uptime yet, check changed Dec 24, 10:00 AM");
  });

  it("names the worst of the bars since, and the change", () => {
    const points = [
      { at: "2026-12-24T00:00", uptime: 0, ms: null },
      { at: "2026-12-24T08:00", uptime: 96, ms: 5, changed: Date.UTC(2026, 11, 24, 10) },
      { at: "2026-12-24T16:00", uptime: 90, ms: 5 },
    ];
    expect(timelineSummary(points, "UTC", "d1", 95)).toMatch(/^24h uptime timeline: 95\.0% up, worst .* at 90\.0% up, check changed Dec 24, 10:00 AM$/);
  });
});
