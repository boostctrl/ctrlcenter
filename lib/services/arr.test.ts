import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getArrDetail,
  getArrSnapshot,
  probeArr,
  mapSonarrCalendar,
  mapRadarrCalendar,
  mapHistory,
  mapQueue,
  mapStuck,
  queueMessage,
  mapMissing,
  mapDisks,
  mapLibrary,
  mapHealth,
  ARR_UPCOMING_CAP,
  ARR_RECENT_CAP,
} from "./arr";

// Trailing slash on purpose: the client must trim it before joining paths.
const CFG = { url: "http://sonarr.local:8989/", apiKey: "key123" };

const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

// Dispatching fetch stub for the calendar/history/health/status endpoints. A
// `fail(url)` returning a status code fails that endpoint; otherwise the
// matching body is returned.
function stubEndpoints(opts: {
  calendar?: unknown;
  history?: unknown;
  since?: unknown;
  health?: unknown;
  status?: unknown;
  fail?: (url: string) => number | null;
}) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    const failStatus = opts.fail?.(url) ?? null;
    if (failStatus) return new Response("boom", { status: failStatus });
    if (url.includes("/api/v3/calendar")) {
      return new Response(JSON.stringify(opts.calendar ?? []));
    }
    if (url.includes("/api/v3/history/since")) {
      return new Response(JSON.stringify(opts.since ?? []));
    }
    if (url.includes("/api/v3/history")) {
      return new Response(JSON.stringify(opts.history ?? { records: [] }));
    }
    if (url.includes("/api/v3/health")) {
      return new Response(JSON.stringify(opts.health ?? []));
    }
    if (url.includes("/api/v3/system/status")) {
      return new Response(JSON.stringify(opts.status ?? {}));
    }
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("getArrSnapshot (sonarr)", () => {
  it("maps the calendar to upcoming, history to recent, and health", async () => {
    const calendar = [
      {
        airDateUtc: iso(2 * 3_600_000),
        seasonNumber: 6,
        episodeNumber: 4,
        series: { title: "The Expanse" },
      },
      {
        airDateUtc: iso(1 * 3_600_000),
        seasonNumber: 2,
        episodeNumber: 1,
        series: { title: "Severance" },
      },
    ];
    const history = {
      records: [
        {
          eventType: "grabbed",
          date: iso(-2 * 3_600_000),
          series: { title: "Silo" },
          episode: { seasonNumber: 2, episodeNumber: 6 },
        },
        // A rename event is skipped — only grabs/imports are "recent".
        {
          eventType: "episodeFileRenamed",
          date: iso(-3 * 3_600_000),
          series: { title: "Ignored" },
        },
        {
          eventType: "downloadFolderImported",
          date: iso(-4 * 3_600_000),
          series: { title: "Foundation" },
          episode: { seasonNumber: 3, episodeNumber: 8 },
        },
      ],
    };
    const fetchMock = stubEndpoints({
      calendar,
      history,
      health: [{ type: "warning", message: "Indexer down" }],
    });

    const snap = await getArrSnapshot("sonarr", CFG);

    // Upcoming is sorted by air time ascending.
    expect(snap.upcoming.map((u) => u.title)).toEqual([
      "Severance",
      "The Expanse",
    ]);
    expect(snap.upcoming[0].subtitle).toBe("S02E01");
    expect(snap.recent).toEqual([
      { title: "Silo", subtitle: "S02E06", event: "grabbed", at: expect.any(Number) },
      {
        title: "Foundation",
        subtitle: "S03E08",
        event: "imported",
        at: expect.any(Number),
      },
    ]);
    expect(snap.health).toEqual([{ type: "warning", message: "Indexer down" }]);

    // Every call trims the trailing slash and carries the API key.
    for (const [input, init] of fetchMock.mock.calls as [
      RequestInfo,
      RequestInit,
    ][]) {
      expect(String(input)).toMatch(/^http:\/\/sonarr\.local:8989\/api\/v3\//);
      expect(new Headers(init.headers).get("x-api-key")).toBe("key123");
    }
    const calCall = fetchMock.mock.calls.find(([i]) =>
      String(i).includes("/calendar")
    ) as [RequestInfo, RequestInit];
    expect(String(calCall[0])).toContain("includeSeries=true");
  });

  // #491: a notice was mapped to a warning, so the tile counted it as one.
  it("keeps each health entry's level, reading an unknown one as a warning", async () => {
    stubEndpoints({
      health: [
        { type: "error", message: "Root folder missing" },
        { type: "notice", message: "Update available" },
        { type: "warning", message: "Indexer down" },
        { type: "odd", message: "Something" },
      ],
    });
    const snap = await getArrSnapshot("sonarr", CFG);
    // The most severe first (#540), each level in the service's own order.
    expect(snap.health.map((h) => [h.type, h.message])).toEqual([
      ["error", "Root folder missing"],
      ["warning", "Indexer down"],
      ["warning", "Something"],
      ["notice", "Update available"],
    ]);
    expect(snap.unread).toBeUndefined();
  });

  // #540: the health alert reads the errors, so the cap mustn't hide one.
  it("keeps every error past the card's five, dropping the mildest first", () => {
    const of = (type: string, n: number) => Array.from({ length: n }, (_, i) => ({ type, message: `${type} ${i + 1}` }));
    const mixed = mapHealth([...of("notice", 3), ...of("warning", 3), ...of("error", 2)]);
    expect(mixed.map((h) => h.message)).toEqual(["error 1", "error 2", "warning 1", "warning 2", "warning 3"]);
    const many = mapHealth([...of("warning", 4), ...of("error", 9)]);
    expect(many.filter((h) => h.type === "error")).toHaveLength(9);
    expect(many).toHaveLength(9);
    expect(mapHealth(of("error", 40))).toHaveLength(20);
    expect(mapHealth("nonsense")).toEqual([]);
    expect(mapHealth([null, { type: "error" }, { type: "error", message: "" }])).toEqual([]);
  });

  // #540: an empty list would read as every failing check passing at once.
  it("says so when the health list couldn't be read", async () => {
    stubEndpoints({
      calendar: [],
      health: [{ type: "error", message: "never seen" }],
      fail: (url) => (url.includes("/health") ? 500 : null),
    });
    const snap = await getArrSnapshot("sonarr", CFG);
    expect(snap.health).toEqual([]);
    expect(snap.unread).toEqual(["health"]);
  });

  it("tolerates a failed history endpoint without blanking the card", async () => {
    stubEndpoints({
      calendar: [
        { airDateUtc: iso(3_600_000), seasonNumber: 1, episodeNumber: 1, series: { title: "Show" } },
      ],
      health: [{ type: "warning", message: "heads up" }],
      fail: (url) => (url.includes("/history") ? 500 : null),
    });
    const snap = await getArrSnapshot("sonarr", CFG);
    expect(snap.upcoming).toHaveLength(1);
    expect(snap.recent).toEqual([]);
    expect(snap.health).toHaveLength(1);
    // And says what landed isn't known, unless either read of it answered.
    expect(snap.unread).toEqual(["history"]);
    stubEndpoints({ fail: (url) => (url.includes("/history?") || url.includes("/health") ? 500 : null) });
    expect((await getArrSnapshot("sonarr", CFG)).unread).toEqual(["health"]);
  });

  // The list keeps the soonest few, and a card counted those.
  it("counts all that's coming up, and says when that couldn't be read", async () => {
    const calendar = Array.from({ length: 20 }, (_, i) => ({ airDateUtc: iso((i + 1) * 3_600_000), seasonNumber: 1, episodeNumber: i + 1, series: { title: "Show" } }));
    stubEndpoints({ calendar });
    const snap = await getArrSnapshot("sonarr", CFG);
    expect(snap.upcoming).toHaveLength(ARR_UPCOMING_CAP);
    expect(snap.coming).toBe(20);
    stubEndpoints({ calendar: calendar.slice(0, 2) });
    expect((await getArrSnapshot("sonarr", CFG)).coming).toBeUndefined();
    stubEndpoints({ fail: (url) => (url.includes("/calendar") ? 500 : null) });
    expect(await getArrSnapshot("sonarr", CFG)).toMatchObject({ upcoming: [], unread: ["calendar"] });
  });

  it("throws when every endpoint fails (bad key / unreachable)", async () => {
    stubEndpoints({ fail: () => 401 });
    await expect(getArrSnapshot("sonarr", CFG)).rejects.toThrow("Invalid API key");
  });
});

// #702: the card counted "this week" from the rows it keeps for its list
// (14), so a busy week read short. The week comes from everything the
// service recorded since eight days ago.
describe("getArrSnapshot's week (#702)", () => {
  it("reads every grab and import of the last eight days, apart from the list's rows", async () => {
    const since = [
      ...Array.from({ length: 20 }, (_, i) => ({ eventType: i % 2 ? "grabbed" : "downloadFolderImported", date: iso(-(i + 1) * 3_600_000) })),
      { eventType: "episodeFileRenamed", date: iso(-3_600_000) },
      { eventType: "grabbed", date: "not a date" },
    ];
    const fetchMock = stubEndpoints({ since });
    const snap = await getArrSnapshot("sonarr", CFG);
    expect(snap.week).toHaveLength(20);
    expect(snap.week?.filter((a) => a.event === "imported")).toHaveLength(10);
    const asked = fetchMock.mock.calls.map(([u]) => String(u)).find((u) => u.includes("/history/since"));
    const from = Date.parse(new URL(asked!).searchParams.get("date")!);
    expect(Math.round((Date.now() - from) / 86_400_000)).toBe(8);
  });

  it("is left out when the service can't say, so the list's rows stand in", async () => {
    stubEndpoints({ fail: (url) => (url.includes("/history/since") ? 404 : null) });
    const snap = await getArrSnapshot("radarr", CFG);
    expect(snap.week).toBeUndefined();
    expect(snap.unread).toBeUndefined();
  });
});

describe("getArrSnapshot (radarr)", () => {
  it("keeps a film out today, though its day began at UTC midnight", async () => {
    const day = (n: number) => new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000 + n * 86_400_000).toISOString();
    const fetchMock = stubEndpoints({ calendar: [{ title: "Out today", year: 2026, digitalRelease: day(0), physicalRelease: day(60) }] });
    const snap = await getArrSnapshot("radarr", CFG);
    expect(snap.upcoming[0]).toMatchObject({ subtitle: "2026 · Digital", at: Date.parse(day(0)) });
    const asked = fetchMock.mock.calls.map((c) => String(c[0])).find((u) => u.includes("/calendar"));
    expect(asked).toContain(encodeURIComponent(day(0)));
  });

  // By UTC's day it left at 7 PM in New York, and yesterday's stayed into the
  // morning in Auckland (#1485).
  it("keeps it until the site's day ends, and no longer", async () => {
    const film = (day: string) => ({ title: day, year: 2026, digitalRelease: `${day}T00:00:00Z`, physicalRelease: "2027-02-01T00:00:00Z" });
    const at = async (now: string, timeZone: string) => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
      try {
        const fetchMock = stubEndpoints({ calendar: ["2026-12-28", "2026-12-29", "2026-12-30"].map(film) });
        const { upcoming } = await getArrSnapshot("radarr", { ...CFG, timeZone });
        const asked = new URL(fetchMock.mock.calls.map((c) => String(c[0])).find((u) => u.includes("/calendar"))!).searchParams.get("start");
        return [asked, ...upcoming.filter((u) => u.subtitle.endsWith("Digital")).map((u) => u.title)];
      } finally {
        vi.useRealTimers();
      }
    };
    expect(await at("2026-12-30T01:00:00Z", "America/New_York")).toEqual(["2026-12-29T00:00:00.000Z", "2026-12-29", "2026-12-30"]);
    expect(await at("2026-12-30T05:30:00Z", "America/New_York")).toEqual(["2026-12-30T00:00:00.000Z", "2026-12-30"]);
    expect(await at("2026-12-29T20:00:00Z", "Pacific/Auckland")).toEqual(["2026-12-30T00:00:00.000Z", "2026-12-30"]);
  });

  // One in the library whose disc is still to come was "coming up".
  it("leaves out a film that's here already, and doesn't count it", async () => {
    const film = (n: number, hasFile: boolean) => ({ title: `Film ${n}`, year: 2026, digitalRelease: iso(n * 86_400_000), hasFile });
    stubEndpoints({ calendar: [film(1, true), film(2, false), film(3, false)] });
    const snap = await getArrSnapshot("radarr", CFG);
    expect(snap.upcoming.map((u) => u.title)).toEqual(["Film 2", "Film 3"]);
    expect(snap.coming).toBeUndefined();
  });

  it("maps movie calendar and history", async () => {
    const calendar = [
      { title: "Dune Part Three", year: 2026, digitalRelease: iso(3 * 86_400_000) },
    ];
    const history = {
      records: [
        {
          eventType: "movieFileImported",
          date: iso(-6 * 3_600_000),
          movie: { title: "Sinners", year: 2025 },
        },
      ],
    };
    const fetchMock = stubEndpoints({ calendar, history });
    const snap = await getArrSnapshot("radarr", CFG);

    expect(snap.upcoming[0].title).toBe("Dune Part Three");
    expect(snap.upcoming[0].subtitle).toContain("2026");
    expect(snap.upcoming[0].subtitle).toContain("Digital");
    expect(snap.recent[0]).toMatchObject({
      event: "imported",
      title: "Sinners",
      subtitle: "2025",
    });

    // Radarr history asks the movie to be embedded, not the series/episode.
    const histCall = fetchMock.mock.calls.find(([i]) =>
      String(i).includes("/history")
    ) as [RequestInfo, RequestInit];
    expect(String(histCall[0])).toContain("includeMovie=true");
  });
});

describe("calendar/history mappers", () => {
  it("mapSonarrCalendar sorts by air time and caps the list", () => {
    const raw = Array.from({ length: ARR_UPCOMING_CAP + 4 }, (_, i) => ({
      airDateUtc: iso((ARR_UPCOMING_CAP + 4 - i) * 3_600_000),
      seasonNumber: 1,
      episodeNumber: i + 1,
      series: { title: `Show ${i}` },
    }));
    const out = mapSonarrCalendar(raw);
    expect(out).toHaveLength(ARR_UPCOMING_CAP);
    // Earliest air time first (the last raw item has the smallest offset).
    expect(out[0].at! < out[1].at!).toBe(true);
    // Its page asks for the rest of the two weeks (#1398).
    expect(mapSonarrCalendar(raw, undefined, 60)).toHaveLength(ARR_UPCOMING_CAP + 4);
    // Its own name, once it has one (#1487).
    const names = (title?: unknown) => mapSonarrCalendar([{ ...raw[0], title }])[0].name;
    expect([names("The Heirs of the Dragon"), names("TBA"), names(), names(4)]).toEqual(["The Heirs of the Dragon", undefined, undefined, undefined]);
  });

  it("mapHistory keeps only grabs/imports and caps the list", () => {
    const records = [
      { eventType: "grabbed", date: iso(-1000), series: { title: "A" } },
      { eventType: "episodeFileDeleted", date: iso(-2000), series: { title: "B" } },
      { eventType: "downloadFolderImported", date: iso(-3000), series: { title: "C" } },
      ...Array.from({ length: 20 }, (_, i) => ({
        eventType: "grabbed",
        date: iso(-4000 - i),
        series: { title: `G${i}` },
      })),
    ];
    const out = mapHistory("sonarr", { records });
    expect(out.length).toBe(ARR_RECENT_CAP);
    // The deleted event was skipped.
    expect(out.some((r) => r.title === "B")).toBe(false);
  });

  it("mapHistory honors a larger cap for the detail read", () => {
    const records = Array.from({ length: 40 }, (_, i) => ({
      eventType: "grabbed",
      date: iso(-i),
      series: { title: `G${i}` },
    }));
    // The default cap stays lean; the detail cap keeps more.
    expect(mapHistory("sonarr", { records })).toHaveLength(ARR_RECENT_CAP);
    expect(mapHistory("sonarr", { records }, 30)).toHaveLength(30);
  });
});

describe("probeArr", () => {
  it("names the app and version that answered", async () => {
    stubEndpoints({ status: { appName: "Sonarr", version: "4.0.10" } });
    expect(await probeArr("sonarr", CFG)).toEqual({
      ok: true,
      detail: "Sonarr 4.0.10",
    });
  });

  it("falls back to the service label when the status omits appName", async () => {
    stubEndpoints({ status: { version: "5.1.0" } });
    expect(await probeArr("radarr", CFG)).toEqual({
      ok: true,
      detail: "Radarr 5.1.0",
    });
  });

  it("folds an unreachable service into the result shape", async () => {
    stubEndpoints({ fail: () => 500 });
    expect(await probeArr("sonarr", CFG)).toEqual({ ok: false, error: "HTTP 500" });
  });
});

describe("the detail page's extras (#522, #523)", () => {
  const series = {
    title: "Severance",
    titleSlug: "severance",
    images: [
      { coverType: "banner", remoteUrl: "https://art.example/banner.jpg" },
      { coverType: "poster", remoteUrl: "https://art.example/poster.jpg" },
    ],
  };

  it("gives a row its poster and its page in the service, only with a base", () => {
    const raw = [{ airDateUtc: "2026-11-20T02:00:00Z", seasonNumber: 2, episodeNumber: 7, series }];
    expect(mapSonarrCalendar(raw, "http://sonarr.lan")[0]).toMatchObject({
      poster: "https://art.example/poster.jpg",
      href: "http://sonarr.lan/series/severance",
    });
    // The tile's snapshot carries no link into the service.
    expect(mapSonarrCalendar(raw)[0]).not.toHaveProperty("href");
    // Only https artwork: the service's own copy needs the API key.
    const local = { ...series, images: [{ coverType: "poster", remoteUrl: "http://sonarr.lan/MediaCover/1/poster.jpg" }] };
    expect(mapSonarrCalendar([{ ...raw[0], series: local }], "http://sonarr.lan")[0]).not.toHaveProperty("poster");
    expect(mapRadarrCalendar([{ title: "Flow", year: 2024, tmdbId: 823219, digitalRelease: "2026-11-20" }], "http://radarr.lan")[0].href).toBe(
      "http://radarr.lan/movie/823219"
    );
  });

  it("maps the queue: progress from what's left, and a stuck import over the client's status", () => {
    const out = mapQueue(
      "sonarr",
      {
        records: [
          { status: "downloading", trackedDownloadStatus: "ok", size: 1000, sizeleft: 250, timeleft: "00:10:00", series, episode: { seasonNumber: 2, episodeNumber: 3 } },
          { status: "completed", trackedDownloadStatus: "warning", size: 1000, sizeleft: 0, series: { title: "Andor" }, episode: { seasonNumber: 1, episodeNumber: 5 } },
          { status: "queued", size: 0, title: "Unparsed.Release" },
        ],
      },
      "http://sonarr.lan"
    );
    expect(out).toEqual([
      { title: "Andor", subtitle: "S01E05", progress: 1, status: "warning", timeLeft: null, size: 1000 },
      {
        title: "Severance",
        subtitle: "S02E03",
        progress: 0.75,
        status: "downloading",
        timeLeft: "00:10:00",
        size: 1000,
        poster: "https://art.example/poster.jpg",
        href: "http://sonarr.lan/series/severance",
      },
      { title: "Unparsed.Release", subtitle: "Not matched to a series", progress: null, status: "queued", timeLeft: null, size: null },
    ]);
    expect(mapQueue("sonarr", null)).toEqual([]);
  });

  it("says what's wrong with a stuck one in the *arr's words, with the server's paths cut (#799)", () => {
    const [failed, stuck, fine] = mapQueue("sonarr", {
      records: [
        {
          status: "completed",
          trackedDownloadStatus: "warning",
          trackedDownloadState: "importPending",
          statusMessages: [{ title: "Slow.Horses.S04E02", messages: ["No files found are eligible for import in /downloads/complete/Slow.Horses.S04E02"] }],
          series: { title: "Slow Horses" },
        },
        { status: "completed", trackedDownloadStatus: "error", trackedDownloadState: "failedPending", statusMessages: [{ messages: [] }], series: { title: "Andor" } },
        { status: "downloading", trackedDownloadStatus: "ok", trackedDownloadState: "downloading", statusMessages: [{ messages: ["Fine"] }], series: { title: "Severance" } },
      ],
    });
    // What failed is first, then what's stuck, then the rest (#1398).
    expect(stuck).toMatchObject({ status: "warning", state: "Import pending", message: "No files found are eligible for import" });
    expect(failed).toMatchObject({ status: "failed", state: "Download failed" });
    expect(failed).not.toHaveProperty("message");
    expect(fine).not.toHaveProperty("state");
    expect(fine).not.toHaveProperty("message");
  });

  it("lists the stuck ones first, past the rows it shows (#1398)", () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ status: i === 27 ? "failed" : "queued", series: { title: `S${i}` } }));
    const shown = mapQueue("sonarr", { records: rows });
    expect(shown).toHaveLength(20);
    expect(shown.slice(0, 3).map((q) => q.title)).toEqual(["S27", "S0", "S1"]);
    // Every stuck one is listed, by name, though they're past the twenty.
    const many = mapQueue("sonarr", { records: Array.from({ length: 40 }, (_, i) => ({ id: i, trackedDownloadStatus: "warning", series: { title: `S${39 - i}` } })) });
    expect(many.map((q) => q.title)).toEqual(Array.from({ length: 40 }, (_, i) => `S${i}`));
  });

  // It was nine rows alike, each "1m left" beside "Import blocked" (#1398).
  it("lists a season that came as one download as one, with no time left for what's done", () => {
    const pack = [3, 1, 2].map((e) => ({ id: e, downloadId: "pack", status: "completed", trackedDownloadStatus: "warning", size: 300, sizeleft: 0, timeleft: "00:00:00", series: { title: "Severance" }, episode: { seasonNumber: 1, episodeNumber: e } }));
    expect(mapQueue("sonarr", { records: pack })).toEqual([{ title: "Severance", subtitle: "S01 · 3 episodes", progress: 1, status: "warning", timeLeft: null, size: 300 }]);
    expect(mapQueue("sonarr", { records: [{ status: "completed", timeleft: "00:00:00" }] })[0].timeLeft).toBeNull();
  });

  // As Sonarr 4.0.20 answers: a season pack is a row for each episode, all of
  // one download.
  it("names each stuck download once, a season pack by its season (#1398)", () => {
    const row = (over: object) => ({ status: "completed", trackedDownloadStatus: "warning", trackedDownloadState: "importPending", series: { title: "Severance" }, ...over });
    const pack = [1, 2, 3].map((e) => row({ id: e, downloadId: "pack", episode: { seasonNumber: 1, episodeNumber: e }, statusMessages: [{ messages: ["Sample"] }] }));
    const read = mapStuck("sonarr", {
      totalRecords: 7,
      records: [
        ...pack,
        row({ id: 4, downloadId: "one", trackedDownloadState: "importBlocked", episode: { seasonNumber: 2, episodeNumber: 3 } }),
        // What the download client says, where the *arr says nothing.
        row({ id: 5, status: "warning", trackedDownloadStatus: "ok", trackedDownloadState: "downloading", episode: { seasonNumber: 2, episodeNumber: 4 }, errorMessage: "The download is stalled with no connections" }),
        row({ id: 6, downloadId: "fine", status: "downloading", trackedDownloadStatus: "ok" }),
        row({ id: 7, downloadId: "f", status: "failed", trackedDownloadStatus: "ok", trackedDownloadState: "failedPending", series: undefined, title: "Some.Release" }),
      ],
    });
    expect(read).toEqual({
      complete: true,
      stuck: [
        { key: "f", name: "Some.Release", failed: true, state: "Download failed" },
        { key: "pack", name: "Severance S01 (3 episodes)", failed: false, state: "Import pending", message: "Sample" },
        { key: "one", name: "Severance S02E03", failed: false, state: "Import blocked" },
        { key: "#5", name: "Severance S02E04", failed: false, message: "The download is stalled with no connections" },
      ],
    });
    expect(mapStuck("radarr", { totalRecords: 900, records: [{ id: 1, downloadId: "d", status: "failed", movie: { title: "Dune: Part Two" } }] })).toEqual({
      complete: false,
      stuck: [{ key: "d", name: "Dune: Part Two", failed: true }],
    });
    expect(mapStuck("sonarr", null)).toEqual({ stuck: [], complete: true });
  });

  it("finds the first message, cutting Windows paths too, and leaves words with a slash", () => {
    expect(queueMessage(undefined)).toBeUndefined();
    expect(queueMessage([{ messages: ["", 3] }, { messages: ["Sample file in D:\\Downloads\\x.mkv, and/or a bad name"] }])).toBe("Sample file, and/or a bad name");
    expect(queueMessage([{ messages: ["x".repeat(300)] }])!.length).toBe(200);
    // Sonarr 4.0.20 leads with a sentence in a title; a file's own words win.
    const expected = { title: "One or more episodes expected in this release were not imported", messages: [] };
    expect(queueMessage([expected])).toBe(expected.title);
    expect(queueMessage([expected, { title: "a.mkv", messages: ["Unable to determine if file is a sample"] }])).toBe("Unable to determine if file is a sample");
    expect(queueMessage([{ title: "Slow.Horses.S04E02", messages: [] }])).toBeUndefined();
  });

  it("maps what's missing and the disks", () => {
    expect(mapMissing("radarr", { records: [{ title: "Flow", year: 2024, tmdbId: 9, digitalRelease: "2026-01-02T00:00:00Z" }] }, "http://r")).toEqual([
      { title: "Flow", subtitle: "2024", at: Date.parse("2026-01-02T00:00:00Z"), href: "http://r/movie/9" },
    ]);
    expect(mapDisks([{ path: "/tv", freeSpace: 10, totalSpace: 100 }, { path: "", freeSpace: 1 }, { path: "/x" }])).toEqual([
      { path: "/tv", free: 10, total: 100 },
    ]);
    expect(mapDisks("nope")).toEqual([]);
  });

  // A thousand films with their files is 6 MB or so, past the usual cap: the
  // page said "The service didn't report its library".
  it("reads a library larger than the usual cap", async () => {
    const film = { hasFile: true, sizeOnDisk: 10, overview: "x".repeat(6000) };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => Response.json(String(input).endsWith("/api/v3/movie") ? Array.from({ length: 1000 }, () => film) : []))
    );
    const { library } = await getArrDetail("radarr", { url: "http://large.lan", apiKey: "k" });
    expect(library).toMatchObject({ count: 1000, size: 10_000 });
  });

  // Its page said "The queue is empty" over ten that were stuck (#1398).
  it("says what it couldn't read, and asks for what's matched to nothing", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        asked.push(String(input));
        if (String(input).includes("/api/v3/queue")) return new Response(null, { status: 500 });
        return Response.json(/\/api\/v3\/(calendar|health)/.test(String(input)) ? [] : { totalRecords: 0, records: [] });
      })
    );
    const read = await getArrDetail("sonarr", { url: "http://unread.lan", apiKey: "k" });
    expect(read).toMatchObject({ unread: ["queue"], queue: [], queueTotal: 0, missingTotal: 0 });
    await getArrDetail("radarr", { url: "http://unread.lan", apiKey: "k" });
    expect(asked.filter((u) => u.includes("/api/v3/queue")).map((u) => new URL(u).search)).toEqual([
      expect.stringContaining("includeUnknownSeriesItems=true"),
      expect.stringContaining("includeUnknownMovieItems=true"),
    ]);
  });

  // #1475: ten episodes were stuck, and its card said nothing of them.
  it("says what's stuck, missing and free for its card, and asks for names only when something is", async () => {
    const asked: string[] = [];
    const answers = (rows: object[], failing = "none") =>
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string | URL) => {
          const url = String(input);
          asked.push(url);
          if (url.includes(failing)) return new Response(null, { status: 500 });
          if (url.includes("/api/v3/queue"))
            return Response.json({ totalRecords: rows.length, records: rows.map((r) => ({ ...r, ...(url.includes("includeSeries=true") ? { series: { title: "Slow Horses" }, episode: { seasonNumber: 4, episodeNumber: 2 } } : {}) })) });
          if (url.includes("/diskspace")) return Response.json([{ path: "/tv", freeSpace: 900 }, { path: "/config", freeSpace: 200 }]);
          return Response.json(/\/api\/v3\/(calendar|health|history\/since)/.test(url) ? [] : { totalRecords: 37, records: [] });
        })
      );
    const queues = () => asked.filter((u) => u.includes("/api/v3/queue"));
    const row = (id: string, tracked: string) => ({ id: 1, downloadId: id, title: "Slow.Horses.S04E02.1080p", status: "completed", trackedDownloadStatus: tracked, trackedDownloadState: "importPending" });

    // A season's episodes are one download, as its page counts them.
    answers([row("a", "ok"), row("a", "ok"), row("b", "ok")]);
    expect(await getArrSnapshot("sonarr", { url: "http://s.lan", apiKey: "k" })).toMatchObject({ downloads: { total: 2, stuck: [] }, missingCount: 37, leastFree: 200 });
    expect(queues()).toHaveLength(1);
    expect(queues()[0]).not.toContain("includeSeries");

    answers([row("a", "warning"), row("b", "ok")]);
    const stuck = await getArrSnapshot("sonarr", { url: "http://s.lan", apiKey: "k" });
    expect(stuck.downloads).toMatchObject({ total: 2, stuck: [{ name: "Slow Horses S04E02", state: "Import pending" }] });
    // What can't be read is left out, not nought, and the card stands.
    answers([], "/queue");
    const without = await getArrSnapshot("sonarr", { url: "http://s.lan", apiKey: "k" });
    expect(without).not.toHaveProperty("downloads");
    expect(without.missingCount).toBe(37);
  });

  it("sums the library into the parts of a whole", () => {
    expect(
      mapLibrary("sonarr", [
        { statistics: { episodeFileCount: 8, episodeCount: 10, totalEpisodeCount: 16, sizeOnDisk: 100 } },
        { statistics: { episodeFileCount: 5, episodeCount: 5, totalEpisodeCount: 5, sizeOnDisk: 50 } },
        {},
      ])
    ).toEqual({
      count: 3,
      size: 150,
      unit: "episodes",
      parts: [
        { label: "On disk", value: 13 },
        { label: "Missing", value: 2 },
        { label: "Unaired or unmonitored", value: 6 },
      ],
    });
    expect(
      mapLibrary("radarr", [
        { hasFile: true, monitored: true, isAvailable: true, sizeOnDisk: 10 },
        { hasFile: false, monitored: true, isAvailable: true },
        { hasFile: false, monitored: true, isAvailable: false },
        { hasFile: false, monitored: false, isAvailable: true },
      ])?.parts.map((p) => p.value)
    ).toEqual([1, 1, 1, 1]);
    expect(mapLibrary("sonarr", { message: "Unauthorized" })).toBeNull();
  });
});
