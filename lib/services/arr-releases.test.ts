import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_RELEASES, getArrReleases, mapEpisodes, mapMovies } from "./arr-releases";

const DAY = 86_400_000;
const NOW = Date.parse("2027-03-10T15:00:00Z");
const FROM = NOW - 31 * DAY;
const TO = NOW + 92 * DAY;

afterEach(() => vi.unstubAllGlobals());

// What Sonarr sends with includeSeries: far more than the page is given.
const episode = (over: Record<string, unknown> = {}) => ({
  id: 4411,
  seriesId: 12,
  tvdbId: 300001,
  airDateUtc: "2027-03-12T02:00:00Z",
  seasonNumber: 2,
  episodeNumber: 3,
  title: "Who Is Alive?",
  overview: "An overview.",
  hasFile: true,
  monitored: true,
  series: {
    title: "Severance",
    titleSlug: "severance",
    path: "/data/media/tv/Severance",
    rootFolderPath: "/data/media/tv",
    images: [{ coverType: "poster", remoteUrl: "https://artworks.example.com/severance.jpg", url: "/MediaCover/12/poster.jpg" }],
  },
  episodeFile: { path: "/data/media/tv/Severance/S02E03.mkv", relativePath: "S02E03.mkv" },
  ...over,
});

describe("Sonarr's episodes for the calendar (#839)", () => {
  it("keeps only the series key, title, episode numbers, description and time", () => {
    expect(mapEpisodes([episode()], FROM, TO)).toEqual([
      { kind: "episode", title: "Severance", series: "title:severance\n", season: 2, episode: 3, detail: "S02E03 · Who Is Alive?", at: Date.parse("2027-03-12T02:00:00Z"), allDay: false },
    ]);
  });

  it("carries no path, address, id or poster from the record", () => {
    const sent = JSON.stringify(mapEpisodes([episode()], FROM, TO));
    for (const kept of ["/data", "mkv", "artworks", "MediaCover", "severance.jpg", "titleSlug", "4411", "300001"]) expect(sent).not.toContain(kept);
  });

  it("leaves out a name Sonarr doesn't have yet, and an episode without a series or a time", () => {
    const rows = mapEpisodes(
      [episode({ title: "TBA" }), episode({ series: {} }), episode({ airDateUtc: "" }), episode({ airDateUtc: "not a date" }), episode({ seasonNumber: undefined, title: "Special" })],
      FROM,
      TO
    );
    expect(rows.map((r) => r.detail)).toEqual(["S02E03", "Special"]);
  });

  it("keeps to the range, in order, and to a ceiling", () => {
    const rows = mapEpisodes(
      [episode({ airDateUtc: "2027-09-01T00:00:00Z" }), episode({ airDateUtc: "2027-03-20T00:00:00Z" }), episode({ airDateUtc: "2027-03-11T00:00:00Z" }), episode({ airDateUtc: "2026-12-01T00:00:00Z" })],
      FROM,
      TO
    );
    expect(rows.map((r) => new Date(r.at).toISOString().slice(0, 10))).toEqual(["2027-03-11", "2027-03-20"]);
    const many = Array.from({ length: MAX_RELEASES + 50 }, (_, i) => episode({ airDateUtc: new Date(NOW + i * 3_600_000).toISOString() }));
    expect(mapEpisodes(many, FROM, TO)).toHaveLength(MAX_RELEASES);
  });

  it("reads anything that isn't a list as nothing", () => {
    expect(mapEpisodes({ message: "Unauthorized" }, FROM, TO)).toEqual([]);
    expect(mapEpisodes(null, FROM, TO)).toEqual([]);
  });
});

describe("Radarr's releases for the calendar (#839)", () => {
  const movie = {
    id: 7,
    tmdbId: 693134,
    title: "Dune: Part Two",
    year: 2024,
    path: "/data/media/movies/Dune Part Two (2024)",
    folderName: "/data/media/movies/Dune Part Two (2024)",
    inCinemas: "2027-03-01T00:00:00Z",
    digitalRelease: "2027-04-16T00:00:00Z",
    physicalRelease: "2027-12-25T00:00:00Z",
    images: [{ coverType: "poster", remoteUrl: "https://image.example.com/dune.jpg" }],
  };

  it("puts a movie on each of its dates in the range, as a day", () => {
    expect(mapMovies([movie], FROM, TO)).toEqual([
      { kind: "movie", title: "Dune: Part Two", detail: "In cinemas", at: Date.parse("2027-03-01T00:00:00Z"), allDay: true },
      { kind: "movie", title: "Dune: Part Two", detail: "Digital release", at: Date.parse("2027-04-16T00:00:00Z"), allDay: true },
    ]);
  });

  // #1248: "Physical release", where the Media page says "On disc".
  it("calls a disc what the Media page calls it", () => {
    expect(mapMovies([{ title: "Aftersun", physicalRelease: "2027-03-15T00:00:00Z" }], FROM, TO)[0].detail).toBe("On disc");
  });

  it("takes a date's day from an instant late in it", () => {
    const [row] = mapMovies([{ title: "Aftersun", digitalRelease: "2027-03-15T22:30:00Z" }], FROM, TO);
    expect(row.at).toBe(Date.parse("2027-03-15T00:00:00Z"));
  });

  it("carries no path, address, id or poster from the record", () => {
    const sent = JSON.stringify(mapMovies([movie], FROM, TO));
    for (const kept of ["/data", "image.example", "693134", "folderName"]) expect(sent).not.toContain(kept);
  });
});

describe("getArrReleases (#839)", () => {
  it("asks the calendar for the range with the key, and keeps the answer", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify([episode()])));
    vi.stubGlobal("fetch", fetchMock);
    const cfg = { url: "http://sonarr.releases.test:8989/", apiKey: "key123" };
    const rows = await getArrReleases("sonarr", cfg, NOW);
    expect(rows).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/^http:\/\/sonarr\.releases\.test:8989\/api\/v3\/calendar\?start=2027-02-07T00%3A00%3A00\.000Z&end=2027-06-10T00%3A00%3A00\.000Z&includeSeries=true$/);
    expect(new Headers(init?.headers).get("x-api-key")).toBe("key123");
    // Kept: a second read the same day asks nothing.
    await getArrReleases("sonarr", cfg, NOW + 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("is null for a service that can't be read, and for an address that isn't one", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 401 })));
    expect(await getArrReleases("radarr", { url: "http://radarr.releases.test:7878", apiKey: "wrong" }, NOW)).toBeNull();
    expect(await getArrReleases("radarr", { url: "not a url", apiKey: "k" }, NOW)).toBeNull();
  });

  it("doesn't ask a service that failed again for a minute", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    try {
      const cfg = { url: "http://sonarr-off.releases.test:8989", apiKey: "k" };
      const down = vi.fn(async () => Promise.reject(new TypeError("fetch failed")));
      vi.stubGlobal("fetch", down);
      expect(await getArrReleases("sonarr", cfg, NOW)).toBeNull();
      const asked = down.mock.calls.length;
      expect(asked).toBeGreaterThan(0);
      vi.setSystemTime(NOW + 59_000);
      expect(await getArrReleases("sonarr", cfg, NOW + 59_000)).toBeNull();
      expect(down).toHaveBeenCalledTimes(asked);
      // A minute on, it's asked again, and read once it answers.
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([episode()]))));
      vi.setSystemTime(NOW + 61_000);
      expect(await getArrReleases("sonarr", cfg, NOW + 61_000)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  // #1202's try-out: a Radarr's address with something else at it read as
  // no films coming.
  it("couldn't be read when something else answers at the address", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ MediaContainer: { size: 0 } }))));
    expect(await getArrReleases("radarr", { url: "http://plex-by-mistake.releases.test:32400", apiKey: "k" }, NOW)).toBeNull();
  });

  it("keeps the last answer while the service is down", async () => {
    const cfg = { url: "http://radarr-down.releases.test:7878", apiKey: "k" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([{ title: "Past Lives", digitalRelease: "2027-03-20T00:00:00Z" }]))));
    expect(await getArrReleases("radarr", cfg, NOW)).toHaveLength(1);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 502 })));
    expect((await getArrReleases("radarr", cfg, NOW + 11 * 60_000))?.[0].title).toBe("Past Lives");
  });
});
