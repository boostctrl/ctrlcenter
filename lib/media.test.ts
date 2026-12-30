import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { startFakeServices, FAKE_KEY } from "../scripts/fake-services.mjs";
import { appItemSchema, integrationSchema, mediaSchema, settingsSchema, type Integration, type MediaSettings } from "./schema";
import { canSeeMedia, fetchPoster, forgetMedia, MEDIA_ROW_CAP, mediaFeeds, mediaForViewer, mediaLibraries, mediaOpenTo, mediaRows, posterRef, readMediaPage } from "./media";
import { forgetPlexReadings, mapPlexShelf } from "./services/plex";
import { mapJellyfinShelf } from "./services/jellyfin";
import { capComing, mapRadarrComing, mapSonarrComing, posterId, RADARR_COMING_CAP, SONARR_COMING_CAP } from "./services/arr";
import { mediaCardAudiences } from "./media-access";
import { keepIntegrationRefs } from "./config/integrations";
import { seenBy } from "./testing/access";

// The household's Media page (#840): who sees it, what it shows, and which
// posters a token can stand for.

const member = { account: { id: "sam", groups: [] }, isAdmin: false };
const admin = { account: { id: "admin", groups: [] }, isAdmin: true };
const media = (m: object) => mediaSchema.parse(m);

describe("who sees the Media page", () => {
  it("is off for everyone until it's turned on, admins included", () => {
    for (const viewer of [null, member, admin]) expect(canSeeMedia(media({ who: "everyone" }), seenBy(viewer, "everyone"))).toBe(false);
  });
  it("is for members and admins when it's for members, never a visitor", () => {
    const on = media({ enabled: true, who: "members" });
    expect([canSeeMedia(on, seenBy(null)), canSeeMedia(on, seenBy(member)), canSeeMedia(on, seenBy(admin))]).toEqual([false, true, true]);
  });
  it("takes in a visitor when it's for everyone", () => {
    expect(canSeeMedia(media({ enabled: true, who: "everyone" }), seenBy(null, "everyone"))).toBe(true);
  });
  it("reads as off from a stored value that isn't one", () => {
    expect(settingsSchema.parse({ media: { enabled: "yes", who: "anyone", integrations: "plex", leaveOut: "Movies" } }).media).toEqual({ enabled: false, who: "members", integrations: [], leaveOut: [] });
  });
  const plex = { id: "plex", type: "plex" as const, enabled: true, url: "http://media.lan" };
  it("never tells a viewer what feeds it, or who else may see it", () => {
    const on = media({ enabled: true, who: "members", integrations: ["plex", "sonarr"], leaveOut: [{ integration: "plex", library: "5", name: "Home videos" }] });
    expect(mediaForViewer(on, seenBy(member), [plex])).toEqual({ enabled: true, who: "members", integrations: [], leaveOut: [] });
    expect(mediaForViewer(on, seenBy(null), [plex])).toEqual({ enabled: false, who: "members", integrations: [], leaveOut: [] });
    expect(mediaForViewer(media({ who: "everyone", integrations: ["plex"] }), seenBy(admin), [plex])).toEqual({ enabled: false, who: "members", integrations: [], leaveOut: [] });
  });
  // With every feed off, the menu offered Media to visitors, and it opened
  // on "Nothing feeds this page yet." (#840's try-out).
  it("isn't theirs while nothing feeds it, an admin's menu included", () => {
    const on = media({ enabled: true, who: "everyone", integrations: ["plex", "gone"] });
    for (const off of [[], [{ ...plex, enabled: false }], [{ ...plex, url: " " }], [{ ...plex, id: "other" }], [{ ...plex, type: "qbittorrent" as never }]]) {
      for (const viewer of [null, member, admin]) {
        expect(mediaOpenTo(on, seenBy(viewer, "everyone"), off)).toBe(false);
        expect(mediaForViewer(on, seenBy(viewer, "everyone"), off).enabled).toBe(false);
      }
    }
    for (const viewer of [null, member, admin]) expect(mediaForViewer(on, seenBy(viewer, "everyone"), [plex]).enabled).toBe(true);
  });
});

const integration = (over: Partial<Integration> & Pick<Integration, "id" | "type">): Integration => integrationSchema.parse({ url: "http://media.lan", apiKey: "k", ...over });
// What each feed answered, as the page reads it.
const answered = (feeds: Record<string, unknown[]>) =>
  Object.fromEntries(Object.entries(feeds).map(([id, items]) => [id, { ok: true, items, cut: 0, readAt: 0, error: null, posters: new Map() }])) as Parameters<typeof mediaRows>[1];

describe("who its cards on a board are for (#1202)", () => {
  const plex = integration({ id: "plex", type: "plex" });
  const radarr = integration({ id: "radarr", type: "radarr" });
  it("is the page's audience, row by row, by what feeds each", () => {
    const on = { enabled: true, who: "everyone", integrations: ["plex", "radarr"] };
    expect(mediaCardAudiences(media(on), [plex, radarr])).toEqual({ mediaAdded: "everyone", mediaEpisodes: "unfed", mediaFilms: "everyone" });
    expect(mediaCardAudiences(media({ ...on, who: "members" }), [plex, { ...radarr, enabled: false }])).toEqual({ mediaAdded: "members", mediaEpisodes: "unfed", mediaFilms: "unfed" });
    expect(mediaCardAudiences(media({ ...on, enabled: false }), [plex, radarr])).toEqual({ mediaAdded: "off", mediaEpisodes: "off", mediaFilms: "off" });
  });
});

describe("what feeds it", () => {
  it("is what the admin chose, of the kinds that can, switched on and set up", () => {
    const list = [
      integration({ id: "plex", type: "plex" }),
      integration({ id: "off", type: "jellyfin", enabled: false }),
      integration({ id: "bare", type: "sonarr", url: "" }),
      integration({ id: "qb", type: "qbittorrent" }),
      integration({ id: "radarr", type: "radarr" }),
      integration({ id: "unchosen", type: "sonarr" }),
    ];
    expect(mediaFeeds(media({ integrations: ["radarr", "plex", "off", "bare", "qb", "gone"] }), list).map((i) => i.id)).toEqual(["plex", "radarr"]);
  });
});

describe("a removed integration", () => {
  // A new Plex is given the id `plex` again once the first is removed: it
  // mustn't inherit the first one's place on a page others see.
  it("leaves the page's feeds at once, so a new one with its id doesn't feed it unchosen", () => {
    const config = {
      settings: settingsSchema.parse({ media: { enabled: true, who: "everyone", integrations: ["plex", "sonarr"] } }),
      integrations: [integration({ id: "sonarr", type: "sonarr" })],
    };
    keepIntegrationRefs(config);
    expect(config.settings.media.integrations).toEqual(["sonarr"]);
    config.integrations.push(integration({ id: "plex", type: "plex" }));
    expect(mediaFeeds(config.settings.media, config.integrations).map((i) => i.id)).toEqual(["sonarr"]);
  });

  it("takes the libraries left out of it along", () => {
    const out = (integration: string) => ({ integration, library: "1", name: "Movies" });
    const config = { settings: settingsSchema.parse({ media: { leaveOut: [out("plex"), out("jellyfin")] } }), integrations: [integration({ id: "jellyfin", type: "jellyfin" })] };
    keepIntegrationRefs(config);
    expect(config.settings.media.leaveOut).toEqual([out("jellyfin")]);
  });

  // #1138: a disconnected one's id stayed in integrationOrder.
  it("leaves the cards' order too, keeping the rest as they were", () => {
    const config = {
      settings: settingsSchema.parse({ integrationOrder: ["radarr", "plex", "sonarr"] }),
      integrations: [integration({ id: "sonarr", type: "sonarr" }), integration({ id: "radarr", type: "radarr" })],
    };
    keepIntegrationRefs(config);
    expect(config.settings.integrationOrder).toEqual(["radarr", "sonarr"]);
  });
});

// #1231: a new integration given the id would show its counts on the card.
describe("an app whose integration is removed", () => {
  const apps = (over: object) => [appItemSchema.parse({ id: "tv", name: "TV", url: "http://tv", integration: "sonarr", ...over })];
  const after = (over: object, ids: string[] = []) => {
    const config = { settings: settingsSchema.parse({}), integrations: ids.map((id) => integration({ id, type: "sonarr" })), apps: apps(over) };
    keepIntegrationRefs(config);
    const { integration: of, figures, figuresFor } = config.apps[0];
    return { of, figures, figuresFor };
  };

  it("is an ordinary app again, keeping only its own response time", () => {
    const set = { figures: ["week", "response"], figuresFor: "members" };
    expect(after(set, ["sonarr"])).toEqual({ of: "sonarr", ...set });
    expect(after(set)).toEqual({ of: undefined, figures: ["response"], figuresFor: "members" });
    expect(after({ figures: ["week"], figuresFor: "public" })).toEqual({ of: undefined, figures: undefined, figuresFor: undefined });
  });
});

describe("what the services say, as the page shows it", () => {
  it("reads Plex's additions by their own names, an episode by its show's", () => {
    const shelf = mapPlexShelf({
      MediaContainer: {
        Metadata: [
          { ratingKey: "1", type: "movie", title: "Conclave", year: 2024, addedAt: 100, thumb: "/library/metadata/1/thumb/9" },
          { ratingKey: "2", type: "episode", title: "Cold Harbor", grandparentTitle: "Severance", parentIndex: 2, index: 10, grandparentThumb: "/library/metadata/7/thumb/9" },
          { ratingKey: "3", type: "track", title: "A song" },
          // Music isn't something to watch (#840's try-out).
          { ratingKey: "5", type: "album", title: "Romance", parentTitle: "Fontaines D.C.", thumb: "/library/metadata/5/thumb/9" },
          { ratingKey: "4", type: "movie", title: "Elsewhere", thumb: "http://plex.lan:32400/photo.jpg" },
          { ratingKey: "x", type: "movie", title: "No key" },
        ],
      },
    });
    expect(shelf).toEqual([
      { id: "1", kind: "movie", name: "Conclave", year: 2024, detail: "", at: 100_000, image: "/library/metadata/1/thumb/9" },
      { id: "2", kind: "episode", name: "Severance", year: null, detail: "S02E10 · Cold Harbor", at: null, image: "/library/metadata/7/thumb/9" },
      // An address in place of an artwork path is no image.
      { id: "4", kind: "movie", name: "Elsewhere", year: null, detail: "", at: null, image: null },
    ]);
  });
  // #840's second try-out: an episode with no series' name showed its own
  // twice, as the card's title and under it.
  // #1151: one the server never matched came with where it's kept.
  it("shows a title that's the file's path as the file's name", () => {
    const film = (title: string) => [mapPlexShelf({ MediaContainer: { Metadata: [{ ratingKey: "1", type: "movie", title }] } })[0].name, mapJellyfinShelf({ Items: [{ Id: "a".repeat(32), Type: "Movie", Name: title }] })[0].name];
    expect(film("/data/media/movies/Some.Movie.2026.1080p.WEB-DL.mkv")).toEqual(["Some.Movie.2026.1080p.WEB-DL", "Some.Movie.2026.1080p.WEB-DL"]);
    expect(film("\\\\nas\\films\\Beach day.mp4")[0]).toBe("Beach day");
    for (const title of ["/Rip", "Face/Off", "Fahrenheit 9/11", "Mr. & Mrs. Smith"]) expect(film(title)).toEqual([title, title]);
  });

  // An item that doesn't say where it's from may be from what's left out.
  it("leaves out Plex's by their library, and any that names none", () => {
    const film = (id: string, more = {}) => ({ ratingKey: id, type: "movie", title: `Film ${id}`, ...more });
    const raw = { MediaContainer: { Metadata: [film("1", { librarySectionID: 1 }), film("2", { librarySectionID: "5" }), film("3")] } };
    expect(mapPlexShelf(raw).map((i) => i.id)).toEqual(["1", "2", "3"]);
    expect(mapPlexShelf(raw, ["5"]).map((i) => i.id)).toEqual(["1"]);
  });

  it("names an episode with no show's by its own, once", () => {
    const plex = mapPlexShelf({ MediaContainer: { Metadata: [{ ratingKey: "9", type: "episode", title: "Pilot", parentIndex: 1, index: 1 }] } });
    const jellyfin = mapJellyfinShelf({ Items: [{ Id: "e".repeat(32), Name: "Pilot", Type: "Episode", ParentIndexNumber: 1, IndexNumber: 1 }] });
    for (const [item] of [plex, jellyfin]) expect([item.name, item.detail]).toEqual(["Pilot", "S01E01"]);
  });
  it("reads Jellyfin's the same way, an episode's poster by its series", () => {
    const series = "a".repeat(32);
    const shelf = mapJellyfinShelf({
      Items: [
        { Id: "b".repeat(32), Name: "Past Lives", Type: "Movie", ProductionYear: 2023, ImageTags: { Primary: "t" }, DateCreated: "2026-12-01T00:00:00Z" },
        { Id: "c".repeat(32), Name: "Chapter 3", Type: "Episode", SeriesName: "Shogun", SeriesId: series, SeriesPrimaryImageTag: "t", ParentIndexNumber: 1, IndexNumber: 3 },
        { Id: "../etc", Name: "Bad", Type: "Movie" },
        { Id: "d".repeat(32), Name: "Romance", Type: "MusicAlbum", AlbumArtist: "Fontaines D.C.", ImageTags: { Primary: "t" } },
      ],
    });
    expect(shelf.map((i) => [i.name, i.year, i.detail, i.image])).toEqual([
      ["Past Lives", 2023, "", "b".repeat(32)],
      ["Shogun", null, "S01E03 · Chapter 3", series],
    ]);
  });
  // As a real Sonarr 4.0.20 and Radarr 6 answer their calendars: images
  // with only the artwork's address elsewhere, and the *arr's own copy at
  // /api/v3/mediacover/<the series' or film's id>/poster-250.jpg.
  it("names an *arr's poster by the series' or film's id, when it lists one", () => {
    const tvdb = [{ coverType: "banner", remoteUrl: "https://artworks.thetvdb.com/b.jpg" }, { coverType: "poster", remoteUrl: "https://artworks.thetvdb.com/p.jpg" }];
    expect(posterId(12, tvdb)).toBe("12");
    expect(posterId(12, [{ coverType: "fanart" }])).toBeNull();
    expect(posterId("12", tvdb)).toBeNull();
    expect(posterId(1.5, tvdb)).toBeNull();
    expect(posterId(-1, tvdb)).toBeNull();
    expect(posterId(12, "nope")).toBeNull();
  });
  it("lists this week's episodes soonest first, by their series", () => {
    const rows = mapSonarrComing([
      // The shape a real Sonarr 4 answers: the series' id on the episode.
      { id: 2, seriesId: 9, airDateUtc: "2026-12-20T02:00:00Z", seasonNumber: 1, episodeNumber: 4, title: "Later", series: { id: 9, title: "Silo", year: 2023, images: [{ coverType: "poster", remoteUrl: "https://artworks.thetvdb.com/p.jpg" }] } },
      { id: 1, airDateUtc: "2026-12-18T02:00:00Z", seasonNumber: 2, episodeNumber: 3, title: "Sooner", series: { title: "Andor" } },
    ]);
    expect(rows.map((r) => [r.name, r.detail, r.year, r.image])).toEqual([
      ["Andor", "S02E03 · Sooner", null, null],
      ["Silo", "S01E04 · Later", 2023, "9"],
    ]);
  });
});

// Coming soon (#840's try-out): "Digital · Yesterday" for a film out, the
// earlier release named over the next, and films Radarr has listed too.
describe("the films coming", () => {
  const day = (date: string) => Date.parse(`${date}T00:00:00Z`);
  // As a real Radarr answers its calendar: each date at the UTC midnight of
  // its day, one not known left out, and hasFile.
  const films = [
    { id: 1, title: "Out yesterday", year: 2026, tmdbId: 1, hasFile: false, inCinemas: "2026-10-01T00:00:00Z", digitalRelease: "2026-12-16T00:00:00Z" },
    { id: 2, title: "Disc next", year: 2026, tmdbId: 2, hasFile: false, inCinemas: "2026-10-01T00:00:00Z", digitalRelease: "2026-12-16T00:00:00Z", physicalRelease: "2027-01-26T00:00:00Z" },
    { id: 3, title: "Out today", year: 2026, tmdbId: 3, hasFile: false, digitalRelease: "2026-12-17T00:00:00Z", physicalRelease: "2027-02-01T00:00:00Z" },
    { id: 4, title: "Opens everywhere", year: 2027, tmdbId: 4, hasFile: false, inCinemas: "2026-12-19T00:00:00Z", digitalRelease: "2026-12-19T00:00:00Z" },
    { id: 5, title: "Already here", year: 2026, tmdbId: 5, hasFile: true, physicalRelease: "2026-12-20T00:00:00Z" },
  ];
  const reading = (feeds: Record<string, unknown[]>) => answered(feeds);
  const radarrs = ["radarr", "radarr-4k"].map((id) => integration({ id, type: "radarr" })) as Parameters<typeof mediaRows>[0];
  const coming = (now: number, zone = "UTC", feeds: Record<string, unknown[]> = { radarr: mapRadarrComing(films, now) }) =>
    mediaRows(radarrs, reading(feeds), now, zone).movies.cards.map((c) => [c.name, c.release, c.at, c.allDay]);

  it("lists a film by its next release from today on, today's too, and none Radarr has", () => {
    expect(coming(Date.parse("2026-12-17T15:00:00Z"))).toEqual([
      ["Out today", ["Digital"], day("2026-12-17"), true],
      // Both, the cinema not dropped.
      ["Opens everywhere", ["Cinemas", "Digital"], day("2026-12-19"), true],
      // Not "Digital · Yesterday".
      ["Disc next", ["Physical"], day("2027-01-26"), true],
    ]);
  });
  it("goes by the site's today: a release on its date is today there, whatever UTC's says", () => {
    // 10 PM on the 16th in New York, the 17th in UTC.
    const now = Date.parse("2026-12-17T03:00:00Z");
    expect(coming(now, "America/New_York").map((c) => c[0])).toContain("Out yesterday");
    expect(coming(now, "UTC").map((c) => c[0])).not.toContain("Out yesterday");
  });
  it("caps a Radarr's films still to come, never the ones it has, and counts what it leaves out", () => {
    const now = Date.parse("2026-12-17T15:00:00Z");
    const date = (n: number) => new Date(Date.parse("2026-12-18T00:00:00Z") + n * 86_400_000).toISOString();
    // 300 films it has, with disc releases sooner than any coming one.
    const had = Array.from({ length: 300 }, (_, i) => ({ id: i + 1, title: `Had ${i}`, tmdbId: i + 1, hasFile: true, physicalRelease: date(0) }));
    const coming = Array.from({ length: RADARR_COMING_CAP + 10 }, (_, i) => ({ id: 1000 + i, title: `Coming ${i}`, tmdbId: 1000 + i, hasFile: false, digitalRelease: date(1 + (i % 80)) }));
    const capped = capComing("radarr", mapRadarrComing([...had, ...coming], now));
    expect(capped.items.filter((i) => !i.hasFile)).toHaveLength(RADARR_COMING_CAP);
    expect(capped.cut).toBe(10);
    const r = { radarr: { ok: true, items: capped.items, cut: capped.cut, readAt: 0, error: null, posters: new Map() } } as Parameters<typeof mediaRows>[1];
    const page = mediaRows(radarrs, r, now, "UTC");
    expect(page.movies.cards.every((c) => c.name.startsWith("Coming"))).toBe(true);
    expect(page.movies.cards.length + page.movies.more).toBe(RADARR_COMING_CAP + 10);
  });
  it("leaves out a film one of two Radarrs has, as the HD copy is there to watch", () => {
    const now = Date.parse("2026-12-17T15:00:00Z");
    const uhd = films.map((f) => (f.title === "Opens everywhere" ? { ...f, id: 40 } : { ...f, id: 40 + f.id, hasFile: f.title === "Disc next" }));
    expect(coming(now, "UTC", { radarr: mapRadarrComing(films, now), "radarr-4k": mapRadarrComing(uhd, now) }).map((c) => c[0])).toEqual(["Out today", "Opens everywhere"]);
  });
});

// Two of a kind, as a heavy *arr user runs them (#840's try-out): an HD and
// a 4K Sonarr watching the same shows, and two Radarrs the same films.
describe("two *arrs of a kind", () => {
  const NOW = Date.parse("2026-12-17T12:00:00Z");
  const reading = (feeds: Record<string, unknown[]>) => answered(feeds);
  const feeds = ["sonarr", "sonarr-4k", "radarr", "radarr-4k"].map((id) => integration({ id, type: id.startsWith("sonarr") ? "sonarr" : "radarr" })) as Parameters<typeof mediaRows>[0];
  const silo = { id: 9, title: "Silo", year: 2023, tvdbId: 403245, images: [{ coverType: "poster" }] };
  it("lists an episode they both have once, however each writes it", () => {
    const hd = mapSonarrComing([
      { id: 1, seriesId: 9, airDateUtc: "2026-12-18T02:00:00Z", seasonNumber: 2, episodeNumber: 4, title: "The Hollow", series: silo },
      { id: 2, seriesId: 9, airDateUtc: "2026-12-19T02:00:00Z", seasonNumber: 2, episodeNumber: 5, title: "TBA", series: silo },
    ]);
    // The 4K one's ids are its own, its clock a moment off, and its copy of
    // the episode not yet named.
    const uhd = mapSonarrComing([
      { id: 71, seriesId: 3, airDateUtc: "2026-12-18T02:00:00.250Z", seasonNumber: 2, episodeNumber: 4, title: "TBA", series: { ...silo, id: 3, title: "silo " } },
      { id: 72, seriesId: 3, airDateUtc: "2026-12-19T02:00:00Z", seasonNumber: 2, episodeNumber: 5, title: "TBA", series: { ...silo, id: 3 } },
    ]);
    const page = mediaRows(feeds, reading({ sonarr: hd, "sonarr-4k": uhd }), NOW);
    expect(page.episodes.cards.map((c) => [c.name, c.detail, c.at])).toEqual([
      ["Silo", "S02E04 · The Hollow", Date.parse("2026-12-18T02:00:00Z")],
      // "TBA" is no name.
      ["Silo", "S02E05", Date.parse("2026-12-19T02:00:00Z")],
    ]);
  });
  it("keeps two shows of one name apart, by which show each is", () => {
    const a = mapSonarrComing([{ id: 1, airDateUtc: "2026-12-18T02:00:00Z", seasonNumber: 1, episodeNumber: 1, series: { title: "Ghosts", year: 2019, tvdbId: 1 } }]);
    const b = mapSonarrComing([{ id: 1, airDateUtc: "2026-12-18T02:00:00Z", seasonNumber: 1, episodeNumber: 1, series: { title: "Ghosts", year: 2021, tvdbId: 2 } }]);
    expect(mediaRows(feeds, reading({ sonarr: a, "sonarr-4k": b }), NOW).episodes.cards).toHaveLength(2);
  });
  it("lists a film they both have once", () => {
    const film = (id: number) => ({ id, title: "Arco", year: 2026, tmdbId: 1137350, images: [{ coverType: "poster" }], digitalRelease: "2026-12-20T00:00:00Z" });
    const page = mediaRows(feeds, reading({ radarr: mapRadarrComing([film(4)], NOW), "radarr-4k": mapRadarrComing([film(80)], NOW) }), NOW);
    expect(page.movies.cards.map((c) => c.name)).toEqual(["Arco"]);
  });
});

// A source down while another answers (#840's try-out): the row said
// nothing of it, nor of a list kept from an earlier read, unless every
// source had failed.
describe("what a row says of a source it couldn't read", () => {
  const feeds = [
    integration({ id: "plex", type: "plex", name: "Living room box" }),
    integration({ id: "jellyfin", type: "jellyfin", name: "Basement server" }),
    integration({ id: "sonarr", type: "sonarr", name: "Sonarr HD" }),
    integration({ id: "sonarr-4k", type: "sonarr", name: "Sonarr 4K" }),
  ] as Parameters<typeof mediaRows>[0];
  const film = { id: "1", kind: "movie", name: "Conclave", year: 2024, detail: "", at: 1, image: null };
  const episode = { id: "2", name: "Silo", year: 2023, detail: "S02E04", at: Date.parse("2026-12-18T02:00:00Z"), image: null, same: "silo-2-4", series: "silo" };
  const NOW = Date.parse("2026-12-17T12:00:00Z");
  const failed = (items: unknown[], error = "Invalid API key", minutes = 12) => ({ ok: false, items, cut: 0, readAt: items.length ? NOW - minutes * 60_000 : null, error, posters: new Map() });
  const page = (r: Record<string, unknown>, labels?: Record<string, string>) =>
    mediaRows(feeds, { ...answered({}), ...r } as Parameters<typeof mediaRows>[1], NOW, "UTC", labels ? { labels } : undefined);
  const names = ["Living room box", "Basement server", "Sonarr HD", "Sonarr 4K"];

  it("says which kind of server can't be read, while the other's cards show", () => {
    const rows = page({ ...answered({ plex: [film] }), jellyfin: failed([]) });
    expect(rows.recent).toMatchObject({ unread: false, notes: ["Jellyfin can't be read just now, so what's new on it isn't here."] });
    expect(rows.recent.cards.map((c) => c.name)).toEqual(["Conclave"]);
  });
  it("says a list is from an earlier read, and that a slow one isn't waited for", () => {
    const rows = page({ plex: failed([film]), jellyfin: "late" });
    expect(rows.recent.notes).toEqual([
      "Plex can't be read just now, so what's here from it is as it was 12 minutes ago.",
      "Jellyfin is slow to answer, so what's new on it isn't here yet. Looking again in a moment.",
    ]);
  });
  it("names no kind where two of it feed the row, nor one the cards don't name", () => {
    const rows = page({ ...answered({ sonarr: [episode] }), "sonarr-4k": failed([]) });
    expect(rows.episodes.notes).toEqual(["Some of this can't be read just now, so it may not be everything."]);
    expect(rows.episodes.partly).toBe(true);
    // Two from different times: the older holds for both (#1478).
    const notes = (minutes: number) => page({ sonarr: failed([episode], "", 5), "sonarr-4k": failed([episode], "", minutes) }).episodes.notes;
    expect(notes(12)).toEqual(["Can't be read just now, so this is as it was 12 minutes ago."]);
    expect(notes(100)).toEqual(["Can't be read just now, so this is as it was 1 hour ago."]);
    expect(notes(3000)).toEqual(["Can't be read just now, so this is as it was 2 days ago."]);
    expect(page({ sonarr: "late", "sonarr-4k": "late" }).episodes).toMatchObject({ cards: [], notes: ["Slow to answer just now. Looking again in a moment."] });
  });
  // #1151's try-out: the first visit in a while had the old list, and nothing
  // drew it again.
  it("says a list is from longer ago than it's kept, for the page to look again", () => {
    const read = (readAt: number) => ({ ok: true, items: [film], cut: 0, readAt, error: null, posters: new Map() });
    expect(page({ plex: read(NOW - 7 * 60_000) }).recent.stale).toBe(true);
    expect(page({ plex: read(NOW - 30_000) }).recent.stale).toBeUndefined();
    // One that failed just now has been looked at.
    expect(page({ plex: failed([film]) }).recent.stale).toBeUndefined();
  });
  it("says only that it can't be read when no source can, with nothing from before", () => {
    expect(page({ sonarr: failed([]), "sonarr-4k": failed([], "Couldn't connect") }).episodes).toMatchObject({ cards: [], unread: true, notes: [] });
  });
  it("tells an admin of one chosen that feeds nothing, in its row, and nobody else", () => {
    const off = { ...integration({ id: "radarr-off", type: "radarr", name: "Radarr 4K" }), enabled: false };
    const rows = mediaRows(feeds, answered({ sonarr: [episode] }), NOW, "UTC", { labels: { "radarr-off": "Radarr 4K" }, idle: [off] });
    expect(rows.movies).toMatchObject({ fed: false, trouble: [{ name: "Radarr 4K", line: "Switched off, so it feeds nothing here", href: "/admin/integrations?edit=radarr-off" }] });
    expect(rows.episodes.trouble).toEqual([]);
    expect(mediaRows(feeds, answered({ sonarr: [episode] }), NOW, "UTC").movies.trouble).toBeUndefined();
  });
  it("tells an admin alone which integration failed and why, with a link to it", () => {
    const r = { ...answered({ plex: [film] }), jellyfin: failed([]), sonarr: failed([episode], "Timed out"), "sonarr-4k": "late" };
    const labels = Object.fromEntries(feeds.map((f) => [f.id, f.name]));
    const admin = page(r, labels);
    expect(admin.recent.trouble).toEqual([{ name: "Basement server", line: "Refused the sign-in: Invalid API key", href: "/admin/integrations?edit=jellyfin" }]);
    expect(admin.episodes.trouble).toEqual([
      { name: "Sonarr HD", line: "It took too long to answer. What's here is what it said 12 minutes ago", href: "/admin/integrations?edit=sonarr" },
      expect.objectContaining({ name: "Sonarr 4K", href: "/admin/integrations?edit=sonarr-4k", line: expect.stringMatching(/^Slow to answer/) }),
    ]);
    // Anyone else: no names, no ids, no reasons.
    const theirs = JSON.stringify(page(r));
    for (const leak of [...names, "sonarr-4k", "edit=", "Invalid API key", "Timed out"]) expect(theirs).not.toContain(leak);
    expect(theirs).not.toContain("trouble");
  });
});

describe("when something was added", () => {
  // #840's try-out had two cards for two of a show's episodes Plex added
  // at once; they're one, as Jellyfin's are, whichever server has them.
  it("makes a show's new episodes one card, on Plex as on Jellyfin", () => {
    const at = 1_797_500_000;
    const plex = mapPlexShelf({
      MediaContainer: {
        Metadata: [5, 6].map((index) => ({ ratingKey: String(index), type: "episode", title: `Part ${index}`, grandparentTitle: "Severance", parentIndex: 2, index, addedAt: at, grandparentThumb: "/library/metadata/7/thumb/9" })),
      },
    });
    const rows = mediaRows([integration({ id: "plex", type: "plex" })] as Parameters<typeof mediaRows>[0], answered({ plex }), at * 1000 + 60_000);
    expect(rows.recent.cards.map((c) => [c.name, c.detail, c.on])).toEqual([["Severance", "2 new episodes", ["Plex"]]]);
  });
  it("takes a date in the future as now, so it doesn't stay first for days", () => {
    const NOW = Date.parse("2026-12-17T12:00:00Z");
    const item = (name: string, at: number) => ({ id: name, kind: "movie", name, year: 2024, detail: "", at, image: null });
    const rows = mediaRows([integration({ id: "plex", type: "plex" })] as Parameters<typeof mediaRows>[0], answered({ plex: [item("Ahead", NOW + 3 * 86_400_000), item("Earlier", NOW - 60_000)] }), NOW);
    expect(rows.recent.cards.map((c) => [c.name, c.at])).toEqual([
      ["Ahead", NOW],
      ["Earlier", NOW - 60_000],
    ]);
  });
});

// A week of television (#840's try-out): 150 episodes stopped at 24, today's
// and tomorrow's, with nothing to say there were more.
describe("this week on TV", () => {
  const NOW = Date.parse("2026-12-17T12:00:00Z");
  const HOUR = 3_600_000;
  const reading = (items: unknown[]) => answered({ sonarr: items });
  const feeds = [integration({ id: "sonarr", type: "sonarr" })] as Parameters<typeof mediaRows>[0];
  const episode = (show: number, s: number, e: number, at: number) => ({
    id: show * 1000 + s * 100 + e,
    airDateUtc: new Date(at).toISOString(),
    seasonNumber: s,
    episodeNumber: e,
    title: `Episode ${e}`,
    series: { id: show, title: `Show ${show}`, tvdbId: show, images: [{ coverType: "poster" }] },
  });
  it("makes a show's episodes on one day one card, at the first one's time", () => {
    const at = NOW + 6 * HOUR;
    const raw = [
      // A season out at once.
      ...[1, 2, 3].map((e) => episode(1, 2, e, at)),
      // Two back to back, and the next on another day.
      episode(2, 1, 4, at + HOUR),
      episode(2, 1, 5, at + 2 * HOUR),
      episode(2, 1, 6, at + 25 * HOUR),
      // One across seasons.
      episode(3, 1, 10, at + 3 * HOUR),
      episode(3, 2, 1, at + 4 * HOUR),
    ];
    const page = mediaRows(feeds, reading(mapSonarrComing(raw)), NOW, "UTC");
    expect(page.episodes.cards.map((c) => [c.name, c.detail, c.at])).toEqual([
      ["Show 1", "3 episodes · S02E01–\u2060E03", at],
      ["Show 2", "2 episodes · S01E04–\u2060E05", at + HOUR],
      ["Show 3", "2 episodes · S01E10–\u2060S02E01", at + 3 * HOUR],
      ["Show 2", "S01E06 · Episode 6", at + 25 * HOUR],
    ]);
    expect(new Set(page.episodes.cards.map((c) => c.key)).size).toBe(4);
    expect(page.episodes.more).toBe(0);
  });
  it("leaves out an episode with no air date, which isn't this week's", () => {
    const raw = [episode(1, 1, 1, NOW + 6 * HOUR), { ...episode(2, 1, 1, NOW), airDateUtc: undefined, series: { title: "Undated Show", tvdbId: 2 } }];
    const page = mediaRows(feeds, reading(mapSonarrComing(raw)), NOW, "UTC");
    expect(page.episodes.cards.map((c) => c.name)).toEqual(["Show 1"]);
  });
  it("goes by the site's days: late in its evening is that day, not UTC's next", () => {
    // 6, 9 and 11 PM in New York, either side of UTC's midnight.
    const raw = [episode(1, 1, 1, Date.parse("2026-12-17T23:00:00Z")), episode(1, 1, 2, Date.parse("2026-12-18T02:00:00Z")), episode(1, 1, 3, Date.parse("2026-12-18T04:00:00Z"))];
    const york = mediaRows(feeds, reading(mapSonarrComing(raw)), NOW, "America/New_York");
    expect(york.episodes.cards.map((c) => c.detail)).toEqual(["3 episodes · S01E01–\u2060E03"]);
    const utc = mediaRows(feeds, reading(mapSonarrComing(raw)), NOW, "UTC");
    expect(utc.episodes.cards.map((c) => c.detail)).toEqual(["S01E01 · Episode 1", "2 episodes · S01E02–\u2060E03"]);
  });
  const DAY = 24 * HOUR;
  // Ten shows every night of the week, and eight seasons out at once.
  const busy = [
    ...Array.from({ length: 70 }, (_, i) => episode(1 + (i % 10), 1, 1 + Math.floor(i / 10), NOW + 8 * HOUR + Math.floor(i / 10) * DAY + (i % 10) * 60_000)),
    ...Array.from({ length: 80 }, (_, i) => episode(100 + (i % 8), 1, 1 + Math.floor(i / 8), NOW + (1 + (i % 8) * 0.7) * DAY)),
  ];
  it("reads a busy week whole: 150 episodes, to the week's last day", () => {
    const listed = mapSonarrComing(busy);
    expect(listed).toHaveLength(150);
    const page = mediaRows(feeds, reading(listed), NOW, "UTC");
    expect(page.episodes.cards).toHaveLength(78);
    expect(page.episodes.more).toBe(0);
    expect(Math.max(...page.episodes.cards.map((c) => c.at ?? 0))).toBeGreaterThan(NOW + 6 * DAY);
  });
  // #1478: on a Monday it ran to the next Monday, eight days.
  it("is today and the six days after it, by the site's days", () => {
    const monday = Date.parse("2026-12-14T17:00:00Z");
    const raw = [0, 6, 7].map((d) => episode(d + 1, 1, 1, Date.parse("2026-12-14T15:00:00Z") + d * DAY + 2 * HOUR));
    const names = (zone: string) => mediaRows(feeds, reading(mapSonarrComing(raw)), monday, zone).episodes.cards.map((c) => c.name);
    expect(names("UTC")).toEqual(["Show 1", "Show 7"]);
    // Late on Sunday there is Monday in UTC, and is in the week.
    const late = [episode(1, 1, 1, Date.parse("2026-12-21T03:00:00Z"))];
    expect(mediaRows(feeds, reading(mapSonarrComing(late)), monday, "America/New_York").episodes.cards).toHaveLength(1);
    expect(mediaRows(feeds, reading(mapSonarrComing(late)), monday, "UTC").episodes.cards).toHaveLength(0);
  });
  // #840's review: the *arrs' own caps came before grouping and before the
  // films Radarr has were left out, uncounted, so a downloaded film could
  // take a coming one's place and "And N more" read short.
  it("counts what a Sonarr's own cap leaves out", () => {
    const raw = Array.from({ length: SONARR_COMING_CAP + 20 }, (_, i) => episode(1, 1 + Math.floor(i / 100), 1 + (i % 100), NOW + HOUR + i * 60_000));
    const capped = capComing("sonarr", mapSonarrComing(raw));
    expect(capped.items).toHaveLength(SONARR_COMING_CAP);
    expect(capped.cut).toBe(20);
    const r = { sonarr: { ok: true, items: capped.items, cut: capped.cut, readAt: 0, error: null, posters: new Map() } } as Parameters<typeof mediaRows>[1];
    const page = mediaRows(feeds, r, NOW, "UTC");
    // One show on one day, 500 episodes a card: the 20 past the cap are
    // said all the same.
    expect(page.episodes.more).toBe(20);
  });
  it("says how many episodes are past what it shows, when there are more still", () => {
    // Thirty shows every night.
    const raw = Array.from({ length: 210 }, (_, i) => episode(1 + (i % 30), 1, 1 + Math.floor(i / 30), NOW + 8 * HOUR + Math.floor(i / 30) * DAY + (i % 30) * 60_000));
    const page = mediaRows(feeds, reading(mapSonarrComing(raw)), NOW, "UTC");
    expect(page.episodes.cards).toHaveLength(MEDIA_ROW_CAP);
    expect(page.episodes.more).toBe(210 - MEDIA_ROW_CAP);
  });
});

describe("against the sample services", () => {
  let server: { base: string; close: () => Promise<void> };
  let integrations: Integration[];
  const all = media({ enabled: true, who: "everyone", integrations: ["plex", "jellyfin", "sonarr", "radarr", "qbittorrent"] });
  beforeAll(async () => {
    server = await startFakeServices();
    integrations = ["plex", "jellyfin", "sonarr", "radarr", "qbittorrent", "seerr"].map((type) =>
      integration({ id: type, type: type as Integration["type"], url: `${server.base}/${type}`, apiKey: FAKE_KEY })
    );
  });
  afterAll(async () => {
    await server?.close();
  });
  beforeEach(() => {
    forgetMedia();
    forgetPlexReadings();
  });

  it("shows what was added, this week's episodes and the films coming, with posters through CtrlCenter", async () => {
    const page = await readMediaPage(all, integrations);
    expect(page.recent.fed && page.episodes.fed && page.movies.fed).toBe(true);
    // Newest first, from both servers, each saying where it is.
    expect(page.recent.cards[0]).toMatchObject({ name: "Dune: Part Two", year: 2024, on: ["Jellyfin"] });
    expect(page.recent.cards.find((c) => c.name === "Conclave")).toMatchObject({ year: 2024, on: ["Plex"] });
    // A show's new episodes and its new season are one card for the show.
    expect(page.recent.cards.filter((c) => c.name === "Shogun")).toEqual([expect.objectContaining({ kind: "show", detail: "2 new episodes", on: ["Jellyfin"] })]);
    expect(page.recent.cards.filter((c) => c.name === "Severance")).toHaveLength(1);
    // Nothing to listen to on a page of what's new to watch.
    expect(page.recent.cards.map((c) => c.name)).not.toContain("Romance");
    // A season out at once is one card.
    expect(page.episodes.cards.filter((c) => c.name === "Shōgun")).toEqual([expect.objectContaining({ detail: "3 episodes · S01E05–\u2060E07" })]);
    // This week only, soonest first.
    const week = page.episodes.cards.map((c) => c.at ?? 0);
    expect(week.length).toBeGreaterThan(2);
    expect(week.every((at) => at <= Date.now() + 7 * 86_400_000)).toBe(true);
    expect([...week].sort((a, b) => a - b)).toEqual(week);
    // Coming soon: the films still to come that Radarr hasn't got, by their
    // next release. The sample Jellyfin's films are Radarr's already.
    const coming = page.movies.cards.map((c) => c.name);
    for (const had of ["Dune: Part Two", "Past Lives", "Perfect Days", "Aftersun", "Arrival"]) expect(coming).not.toContain(had);
    expect(page.movies.cards[0]).toMatchObject({ name: "A Very Long Title About an Expedition Across the Frozen Continent", release: ["Cinemas", "Digital"], allDay: true });
    expect(page.movies.cards.find((c) => c.name === "The Zone of Interest")).toMatchObject({ release: ["Physical"] });
    // Every poster is this site's, and nothing names the server.
    const cards = [...page.recent.cards, ...page.episodes.cards, ...page.movies.cards];
    expect(cards.every((c) => c.poster === null || /^\/api\/media\/poster\/[0-9a-f]{32}$/.test(c.poster))).toBe(true);
    const text = JSON.stringify(page);
    for (const leak of [server.base, "127.0.0.1", "plex-box", "media-box", "/library/metadata", "MediaCover", "maya", FAKE_KEY]) expect(text).not.toContain(leak);
  });

  // The sample's 4K Sonarr is the same service, as the persona audit runs
  // it: each answer's times a moment apart.
  it("lists what two Sonarrs and two Radarrs both have once", async () => {
    const twice = [...integrations, ...["sonarr", "radarr"].map((type) => integration({ id: `${type}-4k`, type: type as Integration["type"], url: `${server.base}/${type}`, apiKey: FAKE_KEY }))];
    const page = await readMediaPage(media({ ...all, integrations: [...all.integrations, "sonarr-4k", "radarr-4k"] }), twice);
    const named = (cards: { name: string; detail: string }[]) => cards.map((c) => `${c.name} ${c.detail}`);
    expect(page.episodes.cards.length).toBeGreaterThan(2);
    expect(new Set(named(page.episodes.cards)).size).toBe(page.episodes.cards.length);
    expect(new Set(named(page.movies.cards)).size).toBe(page.movies.cards.length);
  });

  it("fetches a poster a token stands for, from the integration that listed it", async () => {
    const page = await readMediaPage(all, integrations);
    for (const card of [page.recent.cards.find((c) => c.on?.includes("Plex")), page.recent.cards[0], page.episodes.cards[0], page.movies.cards[0]]) {
      const token = card!.poster!.split("/").pop()!;
      const found = await posterRef(all, integrations, token);
      expect(found).not.toBeNull();
      const image = await fetchPoster(token, found!.feed, found!.ref);
      expect(image.type).toBe("image/png");
      expect(image.body.byteLength).toBeGreaterThan(50);
    }
  });

  // #1151: a film from a library that isn't shared was there for visitors.
  it("shows nothing from a library that's left out, nor its poster from before", async () => {
    const names = async (m: MediaSettings) => (await readMediaPage(m, integrations)).recent.cards.map((c) => `${c.name} on ${c.on!.join()}`);
    const before = (await readMediaPage(all, integrations)).recent.cards.find((c) => c.name === "Conclave")!;
    const [films, shows] = [await mediaLibraries(integrations[1]), await mediaLibraries(integrations[0])].map((l) => l!.map((x) => x.name));
    // Those that hold films or shows: no music, photos or home videos.
    expect([films, shows]).toEqual([["Movies", "TV Shows"], ["Movies", "TV Shows"]]);
    const jellyfinTv = (await mediaLibraries(integrations[1]))!.find((l) => l.name === "TV Shows")!.id;
    const less = media({ ...all, leaveOut: [{ integration: "plex", library: 1, name: "Movies" }, { integration: "jellyfin", library: jellyfinTv, name: "TV Shows" }] });
    const left = await names(less);
    expect(left).toContain("Severance on Plex");
    expect(left).toContain("Dune: Part Two on Jellyfin");
    expect(left.filter((n) => /Conclave|Anora|Shogun/.test(n))).toEqual([]);
    expect(await posterRef(less, integrations, before.poster!.split("/").pop()!)).toBeNull();
    // Another integration's libraries aren't these.
    expect(await names(media({ ...all, leaveOut: [{ integration: "plex-2", library: "1", name: "Movies" }] }))).toContain("Conclave on Plex");
    expect(await mediaLibraries(integrations[2])).toBeNull();
  });

  // #1151: they were asked again only every five minutes, under this.
  it("asks Plex and Jellyfin again as soon as the page is read afresh", async () => {
    const asked: string[] = [];
    const passed = globalThis.fetch;
    vi.stubGlobal("fetch", ((input: string | URL | Request, init?: RequestInit) => {
      asked.push(String(input instanceof Request ? input.url : input).replace(/\?.*/, ""));
      return passed(input, init);
    }) as typeof fetch);
    try {
      const count = () => asked.filter((u) => /\/library\/recentlyAdded$|\/jellyfin\/Items$/.test(u)).length;
      await readMediaPage(all, integrations);
      expect(count()).toBe(2);
      await readMediaPage(all, integrations);
      expect(count()).toBe(2);
      forgetMedia();
      await readMediaPage(all, integrations);
      expect(count()).toBe(4);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("stands for nothing once its integration stops feeding the page, and never for a made-up token", async () => {
    const page = await readMediaPage(all, integrations);
    const token = page.movies.cards[0].poster!.split("/").pop()!;
    expect(await posterRef(media({ ...all, integrations: ["plex"] }), integrations, token)).toBeNull();
    expect(await posterRef(all, integrations.map((i) => (i.id === "radarr" ? { ...i, enabled: false } : i)), token)).toBeNull();
    expect(await posterRef(all, integrations, "0".repeat(32))).toBeNull();
    expect(await posterRef(all, integrations, "../../etc/passwd")).toBeNull();
  });

  // A token is looked up in the readings the page was drawn from: one asked
  // for with none there (a restart, or a token made up) reads nothing from
  // any server (#840's review).
  it("reads nothing for a token while no reading is held", async () => {
    const page = await readMediaPage(all, integrations);
    const token = page.movies.cards[0].poster!.split("/").pop()!;
    forgetMedia();
    forgetPlexReadings();
    const fetching = vi.spyOn(globalThis, "fetch");
    try {
      expect(await posterRef(all, integrations, token)).toBeNull();
      expect(await posterRef(all, integrations, "0".repeat(32))).toBeNull();
      expect(fetching).not.toHaveBeenCalled();
    } finally {
      fetching.mockRestore();
    }
  });

  // #1202's try-out: a page drawn from one reading asks for its posters
  // once the next is in, whose addresses may have changed, as Plex's do
  // with new artwork. They showed letters until the page was reloaded.
  it("still stands for its poster a while after a new reading lists another in its place", async () => {
    const clock = vi.spyOn(Date, "now");
    const start = performance.timeOrigin + performance.now();
    clock.mockReturnValue(start);
    // Plex's artwork addresses end in when they changed.
    const passed = globalThis.fetch;
    let version = 1;
    vi.stubGlobal("fetch", (async (...args: Parameters<typeof fetch>) => {
      const res = await passed(...args);
      if (!(res.headers.get("content-type") ?? "").includes("json")) return res;
      return new Response((await res.text()).replace(/(\/library\/metadata\/\d+\/thumb\/)\d+/g, `$1${version}`), { status: res.status, headers: { "content-type": "application/json" } });
    }) as typeof fetch);
    const plex = media({ ...all, integrations: ["plex"] });
    const tokens = async () => (await readMediaPage(plex, integrations)).recent.cards.map((c) => c.poster!.split("/").pop()!);
    try {
      forgetMedia();
      forgetPlexReadings();
      const first = await tokens();
      version = 2;
      forgetPlexReadings();
      clock.mockReturnValue(start + 5 * 60_000);
      // This visit is given the last reading while the next is read behind it.
      expect(await tokens()).toEqual(first);
      await vi.waitFor(async () => expect(await tokens()).not.toEqual(first));
      expect(await posterRef(plex, integrations, first[0])).not.toBeNull();
      // But not for ever.
      version = 3;
      forgetPlexReadings();
      clock.mockReturnValue(start + 30 * 60_000);
      const second = await tokens();
      await vi.waitFor(async () => expect(await tokens()).not.toEqual(second));
      expect(await posterRef(plex, integrations, first[0])).toBeNull();
    } finally {
      clock.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  // An integration pointed at another server: film 30 on the new box is
  // another film, so the old box's poster mustn't stand for it.
  it("gives a poster a new token when its integration is pointed at another server", async () => {
    const page = await readMediaPage(all, integrations);
    const token = page.movies.cards[0].poster!.split("/").pop()!;
    const found = await posterRef(all, integrations, token);
    await fetchPoster(token, found!.feed, found!.ref);
    const moved = integrations.map((i) => (i.id === "radarr" ? { ...i, url: `${server.base}/radarr/` } : i));
    const after = await readMediaPage(all, moved);
    const now = after.movies.cards[0].poster!.split("/").pop()!;
    expect(now).not.toBe(token);
    expect(await posterRef(all, moved, token)).toBeNull();
    expect(await posterRef(all, moved, now)).not.toBeNull();
  });

  // #1202's try-out: it read as "No films on the way."
  it("says a row couldn't be read when something else answers at its source's address", async () => {
    const passed = globalThis.fetch;
    vi.stubGlobal("fetch", (async (...args: Parameters<typeof fetch>) => (String(args[0]).includes("/api/v3/calendar") ? Response.json({ MediaContainer: { size: 0 } }) : passed(...args))) as typeof fetch);
    try {
      forgetMedia();
      const page = await readMediaPage(media({ ...all, integrations: ["radarr"] }), integrations, { admin: true });
      expect(page.movies).toMatchObject({ cards: [], unread: true });
      expect(page.movies.trouble?.[0].line).toBe("Not working: The address doesn't answer as a Radarr does");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("says a row couldn't be read when its only source can't be", async () => {
    const wrong = integrations.map((i) => (i.id === "sonarr" ? { ...i, apiKey: "wrong" } : i));
    const page = await readMediaPage(media({ ...all, integrations: ["sonarr"] }), wrong);
    expect(page.episodes).toMatchObject({ cards: [], fed: true, unread: true, notes: [] });
    expect(page.recent.fed).toBe(false);
  });

  it("says which server can't be read while the other's show, and tells an admin why", async () => {
    const wrong = integrations.map((i) => (i.id === "jellyfin" ? { ...i, apiKey: "wrong", name: "Basement server" } : i));
    const page = await readMediaPage(all, wrong);
    expect(page.recent.cards.length).toBeGreaterThan(2);
    expect(page.recent.notes).toEqual(["Jellyfin can't be read just now, so what's new on it isn't here."]);
    expect(page.recent.trouble).toBeUndefined();
    expect(JSON.stringify(page)).not.toContain("Basement server");
    forgetMedia();
    const admin = await readMediaPage(all, wrong, { admin: true });
    expect(admin.recent.trouble).toEqual([{ name: "Basement server", line: "Refused the sign-in: Invalid API key", href: "/admin/integrations?edit=jellyfin" }]);
    expect(admin.episodes.trouble).toEqual([]);
  });

  it("names a chosen source that's switched off on an admin's page, and on nobody else's", async () => {
    const off = [...integrations, integration({ id: "sonarr-4k", type: "sonarr", name: "Sonarr 4K", url: `${server.base}/sonarr`, apiKey: FAKE_KEY, enabled: false })];
    const chosen = media({ ...all, integrations: [...all.integrations, "sonarr-4k"] });
    const admin = await readMediaPage(chosen, off, { admin: true });
    expect(admin.episodes.trouble).toEqual([{ name: "Sonarr 4K", line: "Switched off, so it feeds nothing here", href: "/admin/integrations?edit=sonarr-4k" }]);
    expect((await readMediaPage(chosen, off)).episodes.trouble).toBeUndefined();
  });

  describe("a source that stops answering, or is slow", () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });
    const real = globalThis.fetch;
    // Sonarr's answers fail, or never come, from here on.
    const sonarrIs = (how: "down" | "slow") =>
      vi.stubGlobal(
        "fetch",
        vi.fn((url: string | URL | Request, init?: RequestInit) =>
          String(url).includes("/sonarr/") ? (how === "down" ? Promise.reject(new TypeError("fetch failed")) : new Promise(() => {})) : real(url, init)
        )
      );

    it("keeps the list it read before, and says so", async () => {
      // At midday: in the last minutes of a day, the next one's episodes join.
      const noon = new Date().setUTCHours(12, 0, 0, 0);
      vi.useFakeTimers({ now: noon, toFake: ["Date"] });
      const first = await readMediaPage(all, integrations);
      expect(first.episodes.notes).toEqual([]);
      sonarrIs("down");
      // Past the reading's two minutes: the next visit reads again.
      vi.setSystemTime(noon + 3 * 60_000);
      await readMediaPage(all, integrations);
      await vi.waitFor(async () => expect((await readMediaPage(all, integrations)).episodes.notes).toHaveLength(1));
      const kept = await readMediaPage(all, integrations);
      expect(kept.episodes.cards.map((c) => c.name)).toEqual(first.episodes.cards.map((c) => c.name));
      expect(kept.episodes.notes).toEqual(["Can't be read just now, so this is as it was 3 minutes ago."]);
      // All of it, so a wall doesn't say "some of".
      expect(kept.episodes.partly).toBeUndefined();
    });

    // #840's second try-out: a poster whose server never answered held its
    // tile grey for six seconds on every load.
    it("asks for a poster that failed again in half a minute, then only once in five, and for one asked twice at once only once", async () => {
      const page = await readMediaPage(all, integrations);
      const token = page.movies.cards[0].poster!.split("/").pop()!;
      const found = (await posterRef(all, integrations, token))!;
      let asked = 0;
      let down = false;
      vi.stubGlobal(
        "fetch",
        vi.fn((url: string | URL | Request, init?: RequestInit) => {
          if (!String(url).includes("/mediacover/")) return real(url, init);
          asked += 1;
          return down ? Promise.reject(new TypeError("fetch failed")) : real(url, init);
        })
      );
      // Two at once: one request.
      await Promise.all([fetchPoster(token, found.feed, found.ref), fetchPoster(token, found.feed, found.ref)]);
      expect(asked).toBe(1);
      forgetMedia();
      await readMediaPage(all, integrations);
      down = true;
      await expect(fetchPoster(token, found.feed, found.ref)).rejects.toBeTruthy();
      await expect(fetchPoster(token, found.feed, found.ref)).rejects.toThrow("Couldn't be had lately");
      expect(asked).toBe(2);
      const start = Date.now();
      const after = (seconds: number) => vi.useFakeTimers({ now: start + seconds * 1000, toFake: ["Date"] });
      after(40);
      await expect(fetchPoster(token, found.feed, found.ref)).rejects.toBeTruthy();
      expect(asked).toBe(3);
      // Failed twice over: five minutes from here.
      after(100);
      await expect(fetchPoster(token, found.feed, found.ref)).rejects.toThrow("Couldn't be had lately");
      expect(asked).toBe(3);
      down = false;
      after(400);
      await fetchPoster(token, found.feed, found.ref);
      expect(asked).toBe(4);
    });

    it("draws the page without a slow one, saying so, rather than waiting for it", async () => {
      sonarrIs("slow");
      const started = Date.now();
      const page = await readMediaPage(all, integrations, { waitMs: 100 });
      expect(Date.now() - started).toBeLessThan(1_500);
      expect(page.recent.cards.length).toBeGreaterThan(2);
      expect(page.episodes).toMatchObject({ cards: [], unread: false, notes: ["Slow to answer just now. Looking again in a moment."] });
    });
  });
});
