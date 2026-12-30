// Sample data for every integration (#507): one local HTTP server that
// answers the API calls CtrlCenter's service clients make, each service under
// its own path prefix (`/sonarr`, `/radarr`, …), with realistic data — long
// names, many rows, warnings and errors, something offline — so the Monitor
// dashboard and every integration page can be seen populated.
//
// It is never part of the app: the smoke run (scripts/smoke.mjs) starts it
// and points its integrations at it, so the screenshots show real pages, and
// the data goes through the same clients and parsing a real install uses.
// Run on its own to look at the pages while developing:
//
//   node scripts/fake-services.mjs [port]
//
// prints the integrations to add (Admin → Integrations, or the JSON for
// PUT /api/integrations). Every name, address and number here is invented.
import crypto from "node:crypto";
import http from "node:http";
import zlib from "node:zlib";
import { pathToFileURL } from "node:url";
import { parse, valueFromASTUntyped } from "graphql";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const GB = 1024 ** 3;
const TB = 1024 ** 4;

// The credentials each fake service expects; a wrong one answers as the real
// service would, so a misconfigured integration shows its real error.
export const FAKE_KEY = "fake-api-key";
export const FAKE_USER = "fake-user";
export const FAKE_PASSWORD = "fake-password";

const iso = (ms) => new Date(ms).toISOString();
// A factor between 0.6 and 1.4 that moves smoothly over about a minute: the
// live numbers' wobble.
const drift = (phase = 0) => 1 + 0.4 * Math.sin(Date.now() / 9_000 + phase);
const slug = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// --- Sonarr and Radarr (/api/v3) ---

const SERIES = [
  "Severance",
  "The Expanse",
  "Slow Horses",
  "Shōgun",
  "Andor",
  "The Long and Winding Chronicles of the Northern Lighthouse Keepers",
  "Blue Eye Samurai",
  "Silo",
];
// Title, year and TMDB id: Radarr names a movie's page by its TMDB id, so
// history, the calendar and the missing list link to it (#692).
const MOVIES = [
  ["Dune: Part Two", 2024, 693134],
  ["Past Lives", 2023, 666277],
  ["The Zone of Interest", 2023, 467244],
  ["Perfect Days", 2023, 976893],
  ["A Very Long Title About an Expedition Across the Frozen Continent", 2025, 900001],
  ["Arrival", 2016, 329865],
  ["Aftersun", 2022, 965150],
];

// The libraries, read whole by the *arr pages' donut and counted again by
// Wanted → Missing, so the two agree (#692): Sonarr's missing are monitored,
// aired episodes without a file; Radarr's, monitored movies out but not
// downloaded.
const SONARR_SERIES = Array.from({ length: 84 }, (_, i) => ({
  statistics: {
    episodeFileCount: 20 + ((i * 7) % 60),
    episodeCount: 22 + ((i * 7) % 60) + (i % 5 === 0 ? 4 : 0),
    totalEpisodeCount: 30 + ((i * 7) % 60) + (i % 3) * 6,
    sizeOnDisk: (40 + (i % 9) * 22) * GB,
  },
}));
const SONARR_MISSING = SONARR_SERIES.reduce((n, { statistics: s }) => n + Math.max(0, s.episodeCount - s.episodeFileCount), 0);
const RADARR_MOVIES = Array.from({ length: 412 }, (_, i) => ({
  hasFile: i % 9 !== 0 && i % 14 !== 0,
  monitored: i % 14 !== 0,
  isAvailable: i % 27 !== 0,
  sizeOnDisk: i % 9 !== 0 && i % 14 !== 0 ? (6 + (i % 11) * 4) * GB : 0,
}));
const RADARR_MISSING = RADARR_MOVIES.filter((m) => !m.hasFile && m.monitored && m.isAvailable).length;

// The *arrs' /history/since (#702): every record from `date` on, as a plain
// list, newest first.
function since(path, records) {
  const from = Date.parse(new URL(path, "http://x").searchParams.get("date") ?? "");
  return records.filter((r) => !(Date.parse(r.date) < from));
}

// A poster as an *arr's calendar lists it (#840): listed, with no copy of
// its own named there (a real one names only the artwork's address on
// TheTVDB or TMDB, left out here so nothing reaches past this machine).
// The Media page fetches the *arr's own copy by the series' or film's id.
const cover = () => [{ coverType: "poster" }];
const SERIES_YEARS = [2022, 2021, 2022, 2024, 2022, 2025, 2023, 2023];

function sonarr(path, now) {
  if (path.startsWith("/api/v3/calendar")) {
    // As far ahead as asked: the card reads two weeks, the Media page one.
    // On the half hour, as a real one's air times are, so two Sonarrs
    // answer alike.
    const end = Date.parse(new URL(path, "http://x").searchParams.get("end") ?? "");
    const airs = (hours) => iso(Math.round((now + hours * HOUR) / (30 * MIN)) * 30 * MIN);
    return SERIES.flatMap((title, i) => {
      const first = {
        id: 500 + i,
        seriesId: 10 + i,
        airDateUtc: airs(i * 37 + 5),
        seasonNumber: 1 + (i % 3),
        episodeNumber: 2 + i,
        title: `Episode ${2 + i}`,
        series: { id: 10 + i, title, titleSlug: slug(title), year: SERIES_YEARS[i], tvdbId: 70_000 + i, images: cover() },
      };
      // A season out at once (#840): Shōgun's next two with the first, one
      // card for the three on the Media page.
      const rest = i === 3 ? [1, 2].map((n) => ({ ...first, id: 600 + n, episodeNumber: first.episodeNumber + n, title: `Episode ${first.episodeNumber + n}` })) : [];
      return [first, ...rest];
    }).filter((e) => !(Date.parse(e.airDateUtc) > end));
  }
  if (path.startsWith("/api/v3/history")) {
    const events = ["downloadFolderImported", "grabbed", "episodeFileRenamed", "grabbed", "downloadFolderImported"];
    const records = Array.from({ length: 25 }, (_, i) => ({
      eventType: events[i % events.length],
      date: iso(now - (i * 5 + 1) * HOUR),
      series: { title: SERIES[i % SERIES.length], titleSlug: slug(SERIES[i % SERIES.length]) },
      episode: { seasonNumber: 1 + (i % 2), episodeNumber: 1 + (i % 9) },
    }));
    return path.startsWith("/api/v3/history/since") ? since(path, records) : { records };
  }
  if (path === "/api/v3/health") {
    return [
      { type: "warning", message: "Indexer Nyaa is unavailable due to failures for more than 6 hours" },
      { type: "notice", message: "Update available: 4.0.11 is ready to install" },
    ];
  }
  if (path.startsWith("/api/v3/queue")) {
    const rows = [
      ["Severance", 2, 3, "downloading", "ok", 0.62, "00:14:10"],
      ["The Expanse", 6, 1, "downloading", "ok", 0.18, "01:42:00"],
      ["Slow Horses", 4, 2, "completed", "warning", 1, null],
      ["Andor", 2, 7, "queued", "ok", 0, null],
    ];
    return {
      totalRecords: rows.length,
      records: rows.map(([title, s, e, status, tracked, done, timeleft], i) => ({
        id: 101 + i,
        downloadId: `sample-tv-${i}`,
        title: `${title.replace(/ /g, ".")}.S0${s}E0${e}.1080p.WEB-DL`,
        status,
        trackedDownloadStatus: tracked,
        // The stuck one says why, as Sonarr does, with a path on its
        // server in it (#799).
        ...(tracked === "warning"
          ? {
              trackedDownloadState: "importPending",
              statusMessages: [
                {
                  title: `${title}.S0${s}E0${e}.1080p.WEB-DL`,
                  messages: [`No files found are eligible for import in /downloads/complete/${title.replace(/ /g, ".")}.S0${s}E0${e}`],
                },
              ],
            }
          : {}),
        size: 3.4 * GB,
        sizeleft: 3.4 * GB * (1 - done),
        timeleft,
        series: { title, titleSlug: slug(title) },
        episode: { seasonNumber: s, episodeNumber: e },
      })),
    };
  }
  if (path.startsWith("/api/v3/wanted/missing")) {
    return {
      totalRecords: SONARR_MISSING,
      records: SERIES.slice(0, 6).map((title, i) => ({
        airDateUtc: iso(now - (i * 3 + 1) * 24 * HOUR),
        seasonNumber: 1 + (i % 3),
        episodeNumber: 4 + i,
        series: { title, titleSlug: slug(title) },
      })),
    };
  }
  if (path === "/api/v3/diskspace") {
    return [
      { path: "/tv", freeSpace: 1.9 * TB, totalSpace: 21.8 * TB },
      { path: "/downloads", freeSpace: 410 * GB, totalSpace: 1.8 * TB },
    ];
  }
  if (path === "/api/v3/series") return SONARR_SERIES;
  if (path === "/api/v3/system/status") return { appName: "Sonarr", version: "4.0.10.2544" };
  return undefined;
}

// Radarr's calendar (#840): each film's dates in days from today, in
// cinemas, digitally and on disc (null for one not known yet), and whether
// Radarr has its file. The films on the sample Jellyfin are Radarr's
// already; the rest show what the Media page's Coming soon makes of each
// case.
const RADARR_CALENDAR = [
  // Radarr has these: on the servers, not coming.
  [0, true, -320, -250, 20],
  [1, true, -500, -400, 5],
  [3, true, -400, -300, 12],
  [6, true, -700, -600, 8],
  // Out digitally yesterday: the disc is next.
  [2, false, -60, -1, 40],
  // In cinemas and digitally the same day, today.
  [4, false, 0, 0, 60],
  // Every date passed.
  [5, false, -3000, -1, null],
  [["Paper Harbour", 2026, 990001], false, null, 1, 30],
  [["The Quiet Orchard", 2027, 990002], false, 3, 45, null],
  [["Salt and Signal", 2026, 990003], false, -100, -40, 6],
  [["Midnight Ferry", 2027, 990004], false, 12, 70, 110],
];

function radarr(path, now) {
  if (path.startsWith("/api/v3/calendar")) {
    // As a real Radarr answers: a date at the UTC midnight of its day, one
    // not known left out, and a film with any date between start and end.
    const params = new URL(path, "http://x").searchParams;
    const [start, end] = [Date.parse(params.get("start") ?? ""), Date.parse(params.get("end") ?? "")];
    const day = (n) => (n === null ? undefined : iso(Math.floor(now / DAY) * DAY + n * DAY));
    return RADARR_CALENDAR.map(([film, hasFile, cinemas, digital, disc], i) => {
      const [title, year, tmdbId] = typeof film === "number" ? MOVIES[film] : film;
      return {
        id: typeof film === "number" ? 30 + film : 60 + i,
        title,
        year,
        tmdbId,
        hasFile,
        images: cover(),
        inCinemas: day(cinemas),
        digitalRelease: day(digital),
        physicalRelease: day(disc),
      };
    }).filter((m) => [m.inCinemas, m.digitalRelease, m.physicalRelease].some((d) => d && !(Date.parse(d) < start) && !(Date.parse(d) > end)));
  }
  if (path.startsWith("/api/v3/history")) {
    const events = ["grabbed", "downloadFolderImported", "movieFileDeleted"];
    const records = Array.from({ length: 25 }, (_, i) => ({
      eventType: events[i % events.length],
      date: iso(now - (i * 9 + 2) * HOUR),
      movie: { title: MOVIES[i % MOVIES.length][0], year: MOVIES[i % MOVIES.length][1], tmdbId: MOVIES[i % MOVIES.length][2] },
    }));
    return path.startsWith("/api/v3/history/since") ? since(path, records) : { records };
  }
  if (path === "/api/v3/health") {
    return [
      { type: "error", message: "All download clients are unavailable due to failures" },
      { type: "warning", message: "Missing root folder: /data/media/movies-4k" },
    ];
  }
  if (path.startsWith("/api/v3/queue")) {
    return {
      totalRecords: 3,
      records: [
        { id: 201, downloadId: "sample-film-0", status: "downloading", trackedDownloadStatus: "ok", size: 58 * GB, sizeleft: 53 * GB, timeleft: "00:52:00", movie: { title: "Dune: Part Two", year: 2024, tmdbId: 693134 } },
        { id: 202, downloadId: "sample-film-1", status: "paused", trackedDownloadStatus: "ok", size: 12 * GB, sizeleft: 9 * GB, timeleft: null, movie: { title: "Aftersun", year: 2022, tmdbId: 965150 } },
        // A download that failed, as Radarr says it, so "Download failed"
        // can be seen beside Sonarr's "Import pending" (#918).
        {
          id: 203,
          downloadId: "sample-film-2",
          status: "completed",
          trackedDownloadStatus: "error",
          trackedDownloadState: "failedPending",
          statusMessages: [{ title: "Past.Lives.2023.1080p.WEB-DL", messages: ["qBittorrent is reporting an error"] }],
          size: 7 * GB,
          sizeleft: 2.1 * GB,
          timeleft: null,
          movie: { title: "Past Lives", year: 2023, tmdbId: 666277 },
        },
      ],
    };
  }
  if (path.startsWith("/api/v3/wanted/missing")) {
    return {
      totalRecords: RADARR_MISSING,
      records: MOVIES.slice(3, 7).map(([title, year, tmdbId], i) => ({ title, year, tmdbId, digitalRelease: iso(now - (i * 20 + 9) * 24 * HOUR) })),
    };
  }
  if (path === "/api/v3/diskspace") {
    return [{ path: "/movies", freeSpace: 12.5 * TB, totalSpace: 43.6 * TB }];
  }
  if (path === "/api/v3/movie") return RADARR_MOVIES;
  if (path === "/api/v3/system/status") return { appName: "Radarr", version: "5.14.0.9383" };
  return undefined;
}

// --- Seerr (/api/v1) ---

const REQUESTERS = ["Alex", "Sam", "Jordan Lee", "Priya", "Morgan"];
// Request status 1 pending, 2 approved, 3 declined; media 2 pending, 3
// processing, 4 partly available, 5 available. Ids from 100.
const SEERR_REQUESTS = [
  [1, 2, "movie"],
  [1, 2, "tv"],
  [1, 2, "movie"],
  [2, 3, "tv"],
  [2, 3, "movie"],
  [2, 5, "movie"],
  [2, 5, "tv"],
  [2, 4, "tv"],
  [2, 5, "movie"],
  [3, 2, "movie"],
];
// The ones asked for in 4K, and the seasons of a series.
const SEERR_4K = new Set([102, 104]);
const SEERR_SEASONS = { 101: [1, 2], 103: [3], 106: [1], 107: [1, 2, 3] };
// The Radarrs and Sonarrs it sends them to (#985), each with its quality
// profiles: two of each for what isn't 4K, and one that is.
const SEERR_SERVERS = {
  radarr: [
    { id: 0, name: "Radarr", is4k: false, isDefault: true, activeProfileId: 4, activeDirectory: "/movies", profiles: ["HD-720p", "HD-1080p", "Any"] },
    { id: 1, name: "Radarr for the children", is4k: false, isDefault: false, activeProfileId: 3, activeDirectory: "/movies-children", profiles: ["HD-720p", "HD-1080p"] },
    { id: 2, name: "Radarr 4K", is4k: true, isDefault: true, activeProfileId: 3, activeDirectory: "/movies-4k", profiles: ["Ultra-HD", "Remux 2160p"] },
  ],
  sonarr: [
    { id: 0, name: "Sonarr", is4k: false, isDefault: true, activeProfileId: 4, activeAnimeProfileId: 5, activeDirectory: "/tv", profiles: ["HD-720p", "HD-1080p", "Anime"] },
    { id: 1, name: "Sonarr 4K", is4k: true, isDefault: true, activeProfileId: 3, activeDirectory: "/tv-4k", profiles: ["Ultra-HD"] },
  ],
};
const seerrServers = (type) => SEERR_SERVERS[type === "tv" ? "sonarr" : "radarr"];
const seerrProfiles = (server) => server.profiles.map((name, i) => ({ id: i + 3, name }));
// The requests as they stand: an approved one's media is processing.
function seerrRequests(actions) {
  return SEERR_REQUESTS.map(([status, mediaStatus, type], i) => {
    const now = actions.requests.get(100 + i) ?? status;
    return { id: 100 + i, status: now, mediaStatus: now === 2 && status === 1 ? 3 : mediaStatus, type, i };
  });
}
// One as Seerr's list and its own address have it: with the server chosen for
// it, or once approved the one it's in.
function seerrRequest({ id, status, mediaStatus, type, i }, now, actions) {
  const is4k = SEERR_4K.has(id);
  const chosen = actions.chosen.get(id) ?? { serverId: null, profileId: null, rootFolder: null, tags: null, languageProfileId: null };
  const at = chosen.serverId ?? seerrServers(type).find((s) => s.is4k === is4k && s.isDefault).id;
  const held = status === 2 ? at : null;
  return {
    id,
    status,
    type,
    is4k,
    createdAt: iso(now - (i * 7 + 1) * HOUR),
    media: { tmdbId: 5000 + i, mediaType: type, status: is4k ? 1 : mediaStatus, status4k: is4k ? mediaStatus : 1, serviceId: is4k ? null : held, serviceId4k: is4k ? held : null },
    requestedBy: { displayName: REQUESTERS[i % REQUESTERS.length] },
    seasons: (SEERR_SEASONS[id] ?? []).map((seasonNumber) => ({ seasonNumber })),
    ...chosen,
  };
}
function seerr(path, now, actions = actionState()) {
  const requests = seerrRequests(actions);
  if (path === "/api/v1/request/count") {
    const n = (status) => requests.filter((r) => r.status === status).length;
    // Processing as Seerr counts it, approved and not yet available (#1072),
    // which the rows say too: from the list, so an approval here moves it
    // (#868: it stayed at 2 while the rows said 3, and 5 after two).
    const processing = requests.filter((r) => r.status === 2 && r.mediaStatus !== 5).length;
    // One it has finished is completed, and no longer counted as available.
    const [available, completed] = [n(2) - processing, 38];
    return { pending: n(1), approved: n(2), declined: n(3), processing, available, completed, total: requests.length + completed + 4 };
  }
  if (path.startsWith("/api/v1/request?")) {
    const filter = new URL(path, "http://x").searchParams.get("filter");
    return {
      results: requests
        .filter((r) => filter !== "pending" || r.status === 1)
        .map((r) => {
          const request = seerrRequest(r, now, actions);
          const server = seerrServers(r.type).find((s) => s.id === request.serverId);
          return { ...request, profileName: server && seerrProfiles(server).find((p) => p.id === request.profileId)?.name };
        }),
    };
  }
  const one = /^\/api\/v1\/request\/(\d+)$/.exec(path);
  if (one) {
    const r = requests.find((x) => x.id === Number(one[1]));
    return r && seerrRequest(r, now, actions);
  }
  const service = /^\/api\/v1\/service\/(radarr|sonarr)(?:\/(\d+))?$/.exec(path);
  if (service) {
    const named = (server) => ({ ...server, profiles: undefined, activeTags: [] });
    if (service[2] === undefined) return SEERR_SERVERS[service[1]].map(named);
    const server = SEERR_SERVERS[service[1]][Number(service[2])];
    return server && { server: named(server), profiles: seerrProfiles(server), rootFolders: [{ id: 1, path: server.activeDirectory }], tags: [] };
  }
  const detail = /^\/api\/v1\/(movie|tv)\/(\d+)$/.exec(path);
  if (detail) {
    const n = Number(detail[2]) - 5000;
    return detail[1] === "tv" ? { name: SERIES[n % SERIES.length] } : { title: MOVIES[n % MOVIES.length][0] };
  }
  if (path === "/api/v1/status") return { version: "2.1.0" };
  return undefined;
}

// --- Tautulli (/api/v2?cmd=) ---

// What Plex sets aside for each stream, in kilobits a second (#802), which
// Tautulli passes on: none for the paused one.
const direct = () => Math.round(22_780 * drift(2));
const converted = () => Math.round(8_420 * drift(2));

function tautulli(cmd, now) {
  const ok = (data) => ({ response: { result: "success", message: null, data } });
  if (cmd === "get_activity") {
    return ok({
      stream_count: "3",
      total_bandwidth: direct() + converted(),
      sessions: [
        { friendly_name: "Alex", full_title: "Severance - Cold Harbor", media_type: "episode", grandparent_title: "Severance", parent_media_index: "2", media_index: "10", title: "Cold Harbor", year: "2025", state: "playing", transcode_decision: "direct play", progress_percent: String(Math.floor(Date.now() / 6_000) % 100), quality_profile: "Original", player: "Living Room", platform: "Apple TV", location: "lan", bandwidth: String(direct()), video_decision: "direct play", video_codec: "hevc", video_resolution: "4k", video_full_resolution: "4K", stream_video_codec: "hevc", stream_video_full_resolution: "4K", transcode_hw_decoding: 0, transcode_hw_encoding: 0 },
        { friendly_name: "Priya", full_title: "Dune: Part Two", media_type: "movie", title: "Dune: Part Two", year: "2024", state: "playing", transcode_decision: "transcode", video_decision: "transcode", audio_decision: "copy", subtitle_decision: "", progress_percent: "22", quality_profile: "8 Mbps 1080p", player: "Pixel 9", platform: "Android", location: "wan", bandwidth: String(converted()), video_codec: "hevc", video_resolution: "4k", video_full_resolution: "4K", stream_video_codec: "h264", stream_video_full_resolution: "1080p", transcode_hw_requested: 1, transcode_hw_decode: "vaapi", transcode_hw_decoding: 1, transcode_hw_encode: "vaapi", transcode_hw_encoding: 1 },
        { friendly_name: "Jordan Lee", full_title: "The Long and Winding Chronicles of the Northern Lighthouse Keepers - The Keeper's Daughter", state: "paused", transcode_decision: "copy", progress_percent: "91", quality_profile: "Original", bandwidth: "", video_decision: "copy", video_codec: "h264", video_full_resolution: "1080p", stream_video_codec: "h264", stream_video_full_resolution: "1080p" },
      ],
    });
  }
  if (cmd === "get_history") {
    return ok({
      data: Array.from({ length: 10 }, (_, i) => ({
        friendly_name: REQUESTERS[i % REQUESTERS.length],
        full_title: i % 2 ? MOVIES[i % MOVIES.length][0] : `${SERIES[i % SERIES.length]} - Episode ${i + 1}`,
        date: Math.floor((now - (i * 3 + 1) * HOUR) / 1000),
        transcode_decision: ["direct play", "transcode", "copy"][i % 3],
      })),
    });
  }
  if (cmd === "get_home_stats") {
    return ok([
      { stat_id: "top_users", rows: REQUESTERS.slice(0, 5).map((friendly_name, i) => ({ friendly_name, total_plays: 61 - i * 11, total_duration: (52 - i * 9) * 3600 })) },
      { stat_id: "top_platforms", rows: [["Apple TV", 88], ["Chrome", 41], ["Android", 33], ["Roku", 19], ["iOS", 12]].map(([platform, total_plays]) => ({ platform, total_plays })) },
    ]);
  }
  if (cmd === "get_libraries") {
    return ok([
      { section_name: "Movies", section_type: "movie", count: "412" },
      { section_name: "TV Shows", section_type: "show", count: "84" },
      { section_name: "Music", section_type: "artist", count: "230" },
      { section_name: "Home Videos and Family Archive", section_type: "movie", count: "57" },
    ]);
  }
  if (cmd === "get_plays_by_date") {
    const days = Array.from({ length: 14 }, (_, i) => iso(now - (13 - i) * 24 * HOUR).slice(0, 10));
    return ok({
      categories: days,
      series: [
        { name: "TV", data: days.map((_, i) => 3 + ((i * 5) % 7)) },
        { name: "Movies", data: days.map((_, i) => 1 + ((i * 3) % 4)) },
        { name: "Music", data: days.map((_, i) => (i % 4 === 0 ? 2 : 0)) },
      ],
    });
  }
  if (cmd === "get_tautulli_info") return ok({ tautulli_version: "v2.14.6" });
  // The sample Plex's, so the Streams total counts that server once (#664).
  if (cmd === "get_server_identity") return ok({ machine_identifier: PLEX_MACHINE, version: "1.41.3.9314-a0bfb8370" });
  return { response: { result: "error", message: `Unknown command ${cmd}`, data: {} } };
}

// --- qBittorrent (/api/v2) ---

const TORRENTS = [
  ["Severance.S02E07.Chikhai.Bardo.1080p.ATVP.WEB-DL.DDP5.1.H.264", "downloading", 0.42, 6.1e6],
  ["Dune.Part.Two.2024.2160p.UHD.BluRay.REMUX.HDR.HEVC.Atmos", "downloading", 0.08, 11.4e6],
  ["The.Long.and.Winding.Chronicles.of.the.Northern.Lighthouse.Keepers.S01.COMPLETE.1080p.WEB-DL", "stalledDL", 0.71, 0],
  ["Andor.S02E03.1080p.DSNP.WEB-DL", "queuedDL", 0, 0],
  ["Past.Lives.2023.1080p.WEB-DL", "uploading", 1, 0],
  ["Arrival.2016.1080p.BluRay.x264", "stalledUP", 1, 0],
  ["debian-13.1.0-amd64-netinst.iso", "uploading", 1, 0],
  ["Slow.Horses.S04.1080p.ATVP.WEB-DL", "pausedUP", 1, 0],
  ["linuxmint-22.1-cinnamon-64bit.iso", "error", 0.33, 0],
  ["Silo.S02E05.1080p.ATVP.WEB-DL", "checkingDL", 0.12, 0],
  ["Blue.Eye.Samurai.S01.1080p.NF.WEB-DL", "stalledUP", 1, 0],
  ["ubuntu-24.04.2-desktop-amd64.iso", "uploading", 1, 0],
  // Its files gone from the disk, which a recheck is for (#869).
  ["Aftersun.2022.1080p.MUBI.WEB-DL.DDP5.1.H.264", "missingFiles", 0.64, 0],
];
// A torrent's info-hash, 40 hex as qBittorrent keys it, which the app's
// actions insist on (#379, #692).
const torrentHash = (name) => crypto.createHash("sha1").update(name).digest("hex");

// What the integrations' actions changed (#692), one per server, so two
// servers in one process (a test's, the smoke run's) never share it: a
// torrent stopped, started or removed, a Seerr request approved or declined,
// and the server chosen for one.
function actionState() {
  return { torrents: new Map(), removed: new Set(), requests: new Map(), chosen: new Map(), docker: new Set(), unraid: new Map() };
}

// qBittorrent 5's stop, start, recheck and delete, each for the torrents
// named by `hashes` ("a|b"); one it doesn't hold is passed over, as
// qBittorrent does. A recheck leaves it checking.
function torrentAction(state, action, hashes) {
  for (const hash of hashes.split("|")) {
    const t = TORRENTS.find(([name]) => torrentHash(name) === hash);
    if (!t || state.removed.has(hash)) continue;
    const done = t[2] === 1;
    if (action === "delete") state.removed.add(hash);
    else if (action === "recheck") state.torrents.set(hash, done ? "checkingUP" : "checkingDL");
    else state.torrents.set(hash, action === "stop" ? (done ? "stoppedUP" : "stoppedDL") : done ? "uploading" : "downloading");
  }
}

function qbittorrentMaindata(actions = actionState()) {
  const held = TORRENTS.map((t, i) => [t, i]).filter(([[name]]) => !actions.removed.has(torrentHash(name)));
  const torrents = Object.fromEntries(
    held.map(([[name, sample, progress, sampleSpeed], i]) => {
      const state = actions.torrents.get(torrentHash(name)) ?? sample;
      // Stopped, it moves nothing; started again, it moves.
      const dlspeed = state.startsWith("stopped") ? 0 : sampleSpeed || (state === "downloading" ? 2.2e6 : 0);
      return [
        torrentHash(name),
        {
          name,
          state,
          progress,
          ratio: progress === 1 ? 0.4 + i * 0.37 : 0.02 * i,
          dlspeed: Math.round(dlspeed * drift(i)),
          upspeed: state === "uploading" ? Math.round((350_000 + i * 90_000) * drift(i + 1)) : 0,
          size: (2 + i * 3.5) * GB,
          eta: dlspeed > 0 ? Math.round(((1 - progress) * (2 + i * 3.5) * GB) / dlspeed) : 8640000,
          category: ["movies", "tv", "linux", "tv", ""][i % 5],
          tracker: `https://tracker-${i % 3}.example/announce?passkey=secret${i}`,
          num_seeds: (i * 7) % 40,
          num_leechs: (i * 3) % 11,
          added_on: Math.round(Date.now() / 1000) - (i + 1) * 5400,
        },
      ];
    })
  );
  return {
    rid: 1,
    full_update: true,
    torrents,
    server_state: {
      // Speeds that drift over a minute, so a live refresh shows (#531).
      dl_info_speed: Math.round(17.5e6 * drift()),
      up_info_speed: Math.round(1.9e6 * drift(1)),
      dl_info_data: 48 * GB,
      up_info_data: 12 * GB,
      alltime_dl: 18.2 * TB,
      alltime_ul: 9.7 * TB,
      global_ratio: "0.53",
      free_space_on_disk: 2.4 * TB,
      connection_status: "connected",
      // qBittorrent 5.1 and later: the address it last saw itself at, here
      // the one the sample Gluetun comes out at (#205).
      last_external_address_v4: VPN_EXIT,
      last_external_address_v6: "",
    },
  };
}

// --- Jellyfin (#545) ---

// Item ids as Jellyfin writes them: 32 hex digits, made from a name here.
const jid = (name) => crypto.createHash("md5").update(name).digest("hex");
const TICKS = 10_000_000;
// The video of what a session plays, as Jellyfin and Emby list it.
const videoStream = (Codec, Width, Height) => ({ Type: "Video", Index: 0, Codec, Width, Height, IsInterlaced: false });

function jellyfin(bare, params, now) {
  if (bare === "/System/Info") return { ServerName: "media-box", Version: "10.10.3", OperatingSystem: "Linux", Id: jid("server") };
  if (bare === "/Sessions") {
    return [
      {
        UserName: "maya",
        Client: "Jellyfin Web",
        DeviceName: "Firefox",
        RemoteEndPoint: "192.168.1.42",
        NowPlayingItem: { Id: jid("ep"), Name: "The Long Night", Type: "Episode", SeriesName: "A Series With A Rather Long Name", ParentIndexNumber: 2, IndexNumber: 7, RunTimeTicks: 52 * 60 * TICKS, MediaStreams: [videoStream("hevc", 3840, 2160)] },
        PlayState: { PositionTicks: 31 * 60 * TICKS, IsPaused: false, PlayMethod: "Transcode" },
        // Its hardware type is the server's setting (#802): none, so software.
        TranscodingInfo: { AudioCodec: "aac", VideoCodec: "h264", Container: "ts", IsVideoDirect: false, IsAudioDirect: false, Bitrate: 12_192_000, Width: 1920, Height: 1080, AudioChannels: 2, HardwareAccelerationType: "none", TranscodeReasons: ["AudioCodecNotSupported", "ContainerBitrateExceedsLimit"] },
      },
      {
        UserName: "sam",
        Client: "Jellyfin Android TV",
        DeviceName: "Living room",
        RemoteEndPoint: "203.0.113.9",
        NowPlayingItem: { Id: jid("film"), Name: "Arrival", Type: "Movie", ProductionYear: 2016, RunTimeTicks: 116 * 60 * TICKS, MediaStreams: [videoStream("h264", 1920, 800)] },
        PlayState: { PositionTicks: 12 * 60 * TICKS, IsPaused: true, PlayMethod: "DirectPlay" },
      },
      // Signed in, playing nothing.
      { UserName: "lee", Client: "Jellyfin iOS", DeviceName: "iPhone", RemoteEndPoint: "192.168.1.50" },
    ];
  }
  if (bare === "/Library/VirtualFolders") {
    return [
      { Name: "Movies", CollectionType: "movies", ItemId: jid("movies") },
      { Name: "TV Shows", CollectionType: "tvshows", ItemId: jid("tv") },
      { Name: "Music", CollectionType: "music", ItemId: jid("music") },
      { Name: "Family videos from the old camcorder tapes", CollectionType: "homevideos", ItemId: jid("home") },
    ];
  }
  if (bare === "/Items" && params.get("Limit") === "0") {
    const counts = { [jid("movies")]: 812, [jid("tv")]: 143, [jid("music")]: 1204, [jid("home")]: 96 };
    return { Items: [], TotalRecordCount: counts[params.get("ParentId")] ?? 0 };
  }
  if (bare === "/Items") {
    const added = [
      ["Dune: Part Two", "Movie", null, 2 * HOUR, 2024],
      ["Chapter 3", "Episode", "Shogun", 5 * HOUR],
      ["Chapter 2", "Episode", "Shogun", 5 * HOUR + MIN],
      ["Perfect Days", "Movie", null, DAY, 2023],
      ["The Holdovers", "Movie", null, 2 * DAY, 2023],
      ["Pilot", "Episode", "A Series With A Rather Long Name", 3 * DAY],
      ["Past Lives", "Movie", null, 4 * DAY, 2023],
      ["Aftersun", "Movie", null, 6 * DAY, 2022],
    ].filter(([, type]) => !params.has("ParentId") || params.get("ParentId") === jid(type === "Movie" ? "movies" : "tv"));
    return {
      Items: added.map(([name, type, series, ago, year], i) => ({
        Id: jid(`added-${i}`),
        Name: name,
        Type: type,
        ...(year ? { ProductionYear: year } : {}),
        ...(series ? { SeriesName: series, SeriesId: jid(series), SeriesPrimaryImageTag: "tag", ParentIndexNumber: 1, IndexNumber: i } : { ImageTags: { Primary: "tag" } }),
        DateCreated: new Date(now - ago).toISOString(),
      })),
      TotalRecordCount: added.length,
    };
  }
  if (bare === "/ScheduledTasks") {
    return [
      { Name: "Scan Media Library", IsHidden: false, LastExecutionResult: { Status: "Completed", EndTimeUtc: new Date(now - HOUR).toISOString() } },
      {
        Name: "Extract Chapter Images",
        IsHidden: false,
        LastExecutionResult: { Status: "Failed", EndTimeUtc: new Date(now - 6 * HOUR).toISOString(), ErrorMessage: "ffmpeg exited with code 1 for /media/tv/Shogun/S01E03.mkv" },
      },
    ];
  }
  return undefined;
}

// A poster: a small PNG shading from one colour to a darker one, from the
// item's id, so each looks its own. A story's picture (#841) is a wider
// one in its colour: a sky, a low sun and two lines of hills (#1147), so a
// page that sets it large, or crops it, shows what it does to a picture.
// `n` moves the sun and the hills, so no two are the same.
function png(id, [w, h] = [52, 78], n = 0) {
  const [r, g, b] = [parseInt(id.slice(0, 2), 16), parseInt(id.slice(2, 4), 16), parseInt(id.slice(4, 6), 16)];
  const poster = w === 52;
  const shade = (c, y) => Math.round(c * (1 - (0.6 * y) / h));
  const sun = [w * (0.25 + 0.1 * n), h * 0.36, h * 0.11];
  const ridge = (x, at, swell, phase) => h * (at + swell * Math.sin((x / w) * Math.PI * 2 + phase + n));
  // How far a colour is taken toward white (above 0) or black (below).
  const tone = (c, t) => Math.round(t >= 0 ? c + (255 - c) * t : c * (1 + t));
  const scene = (x, y) => {
    if (y > ridge(x, 0.78, 0.05, 2)) return -0.45;
    if (y > ridge(x, 0.62, 0.07, 0)) return -0.2;
    if (Math.hypot(x - sun[0], y - sun[1]) < sun[2]) return 0.85;
    return 0.6 - (0.5 * y) / h;
  };
  const raw = Buffer.concat(
    Array.from({ length: h }, (_, y) => {
      const row = Buffer.alloc(1 + w * 3);
      for (let x = 0; x < w; x++) {
        const t = poster ? 0 : scene(x, y);
        row.set(poster ? [shade(r, y), shade(g, y), shade(b, y)] : [tone(r, t), tone(g, t), tone(b, t)], 1 + x * 3);
      }
      return row;
    })
  );
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// --- Plex (#664) ---

// The server Tautulli watches too, by the identifier both report.
const PLEX_MACHINE = "5f0c1d2e3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d";
const plexMedia = (id, videoResolution, videoCodec, width, height) => ({
  id,
  videoResolution,
  videoCodec,
  width,
  height,
  selected: true,
  Part: [{ id, selected: true, Stream: [{ id: `${id}1`, streamType: 1, codec: videoCodec, width, height, scanType: "progressive" }] }],
});
const plexThumb = (key, at) => `/library/metadata/${key}/thumb/${Math.floor(at / 1000)}`;

function plex(bare, params, now) {
  const container = (body) => ({ MediaContainer: body });
  if (bare === "/") return container({ friendlyName: "plex-box", machineIdentifier: PLEX_MACHINE, version: "1.41.3.9314-a0bfb8370", platform: "Linux" });
  if (bare === "/identity") return container({ machineIdentifier: PLEX_MACHINE, version: "1.41.3.9314-a0bfb8370", claimed: true });
  if (bare === "/status/sessions") {
    const MIN_MS = 60_000;
    return container({
      size: 3,
      Metadata: [
        {
          type: "episode",
          ratingKey: "1190",
          title: "Cold Harbor",
          grandparentTitle: "Severance",
          parentIndex: 2,
          index: 10,
          duration: 62 * MIN_MS,
          viewOffset: (Math.floor(now / 6_000) % 60) * MIN_MS,
          User: { title: "Alex" },
          Player: { title: "Living Room", product: "Plex for Apple TV", state: "playing", local: true },
          Session: { location: "lan", bandwidth: direct() },
          Media: [plexMedia("4510", "4k", "hevc", 3840, 2160)],
        },
        {
          type: "movie",
          ratingKey: "1144",
          title: "Dune: Part Two",
          year: 2024,
          duration: 166 * MIN_MS,
          viewOffset: 37 * MIN_MS,
          User: { title: "Priya" },
          Player: { title: "Pixel 9", product: "Plex for Android (Mobile)", state: "playing", local: false },
          Session: { location: "wan", bandwidth: converted() },
          // While it's converted, the picture as it's sent (#802): the film's
          // own page has the file's.
          Media: [plexMedia("4402", "1080p", "h264", 1920, 804)],
          TranscodeSession: { videoDecision: "transcode", audioDecision: "copy", subtitleDecision: "burn", sourceVideoCodec: "hevc", videoCodec: "h264", transcodeHwRequested: true, transcodeHwDecoding: "vaapi", transcodeHwEncoding: "vaapi", transcodeHwFullPipeline: false },
        },
        {
          type: "episode",
          title: "The Keeper's Daughter",
          grandparentTitle: "The Long and Winding Chronicles of the Northern Lighthouse Keepers",
          parentIndex: 1,
          index: 4,
          duration: 48 * MIN_MS,
          viewOffset: 44 * MIN_MS,
          User: { title: "Jordan Lee" },
          Player: { title: "Chrome", product: "Plex Web", state: "paused", local: true },
          Session: { location: "lan" },
          Media: [plexMedia("4297", "1080", "h264", 1920, 1080)],
          TranscodeSession: { videoDecision: "copy", audioDecision: "copy" },
        },
      ],
    });
  }
  // The film that's converted, in the two versions its library has.
  if (bare === "/library/metadata/1144")
    return container({
      size: 1,
      Metadata: [{ ratingKey: "1144", type: "movie", title: "Dune: Part Two", year: 2024, Media: [plexMedia("4401", "1080", "h264", 1920, 804), plexMedia("4402", "4k", "hevc", 3840, 1608)] }],
    });
  if (bare === "/library/sections") {
    return container({
      Directory: [
        { key: "1", title: "Movies", type: "movie" },
        { key: "2", title: "TV Shows", type: "show" },
        { key: "3", title: "Music", type: "artist" },
        { key: "4", title: "Holiday photos from the long weekend in the mountains", type: "photo" },
      ],
    });
  }
  const section = /^\/library\/sections\/(\d+)\/all$/.exec(bare);
  if (section) return container({ size: 0, totalSize: { 1: 1284, 2: 211, 3: 1876, 4: 342 }[section[1]] ?? 0 });
  if (bare === "/library/recentlyAdded") {
    const added = [
      { ratingKey: "1201", type: "movie", title: "Conclave", year: 2024, ago: 3 * HOUR },
      { ratingKey: "1188", type: "season", title: "Season 2", parentTitle: "Severance", ago: 9 * HOUR, show: "1180" },
      { ratingKey: "1190", type: "episode", title: "Cold Harbor", grandparentTitle: "Severance", parentIndex: 2, index: 10, ago: 9 * HOUR, show: "1180" },
      { ratingKey: "1175", type: "movie", title: "Anora", year: 2024, ago: DAY },
      { ratingKey: "1160", type: "album", title: "Romance", parentTitle: "Fontaines D.C.", ago: 2 * DAY },
      { ratingKey: "1152", type: "movie", title: "The Brutalist", year: 2024, ago: 3 * DAY },
      { ratingKey: "1149", type: "movie", title: "Flow", year: 2024, ago: 4 * DAY },
      { ratingKey: "1140", type: "movie", title: "Nickel Boys", year: 2024, ago: 6 * DAY },
    ];
    const size = Number(params.get("X-Plex-Container-Size") ?? added.length);
    return container({
      size: Math.min(size, added.length),
      Metadata: added.slice(0, size).map(({ ago, show, ...item }) => {
        const at = now - ago;
        return {
          ...item,
          // Films, shows and music, as /library/sections has them.
          librarySectionID: { movie: 1, album: 3 }[item.type] ?? 2,
          addedAt: Math.floor(at / 1000),
          thumb: plexThumb(item.ratingKey, at),
          ...(show ? { parentThumb: plexThumb(show, at), grandparentThumb: plexThumb(show, at) } : {}),
        };
      }),
    });
  }
  if (bare === "/updater/status") return container({ canInstall: true, Release: [{ version: "1.41.4.9463-630c9f557", state: "notify" }] });
  return undefined;
}

// --- Nginx Proxy Manager (#653) ---

const NPM_TOKEN = "fake-npm-token";
// NPM writes a certificate's end as "2026-12-24 04:17:54", UTC.
const npmTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");

function npm(bare, now) {
  if (bare === "/api/nginx/proxy-hosts") {
    const host = (id, domains, forward_host, forward_port, over = {}) => ({
      id,
      domain_names: domains,
      forward_scheme: "http",
      forward_host,
      forward_port,
      certificate_id: 1,
      ssl_forced: 1,
      enabled: 1,
      access_list_id: 0,
      meta: { nginx_online: true, nginx_err: null },
      ...over,
    });
    return [
      // To services discovery finds: a container by its name on the Docker
      // network, one at its published port, a TrueNAS app at its port.
      host(1, ["qbit.home.lan"], "qbittorrent-behind-the-vpn-with-a-long-container-name", 8080, { access_list_id: 2 }),
      host(2, ["tautulli.home.lan"], "docker.home.lan", 8181),
      // A second way to the same place: it isn't a service of its own.
      host(9, ["plex-stats.home.lan"], "docker.home.lan", 8181, { certificate_id: 0 }),
      host(3, ["photos.home.lan", "immich.home.lan"], "127.0.0.1", 30041, { certificate_id: 2 }),
      // A TrueNAS app with no portal (one installed from YAML), at one of
      // the NAS's own addresses, which TrueNAS reports (#665).
      host(10, ["vault.home.lan"], "192.168.1.10", 30032),
      // To nothing found: offered as services of their own.
      host(4, ["requests.home.lan"], "jellyseerr", 5055),
      host(5, ["books.home.lan"], "10.0.0.31", 13378, { certificate_id: 0, ssl_forced: false, enabled: true }),
      host(6, ["status-page-for-the-family-and-friends.home.lan"], "10.0.0.32", 3001, { meta: { nginx_online: false, nginx_err: "host not found in upstream" } }),
      // Turned off, and a wildcard alone: neither is a service.
      host(7, ["old-wiki.home.lan"], "10.0.0.33", 8080, { enabled: 0 }),
      host(8, ["*.apps.home.lan"], "10.0.0.34", 80),
    ];
  }
  if (bare === "/api/nginx/certificates") {
    return [
      { id: 1, nice_name: "*.home.lan", domain_names: ["*.home.lan", "home.lan"], expires_on: npmTime(now + 62 * DAY), provider: "letsencrypt" },
      { id: 2, nice_name: "photos.home.lan, immich.home.lan", domain_names: ["photos.home.lan", "immich.home.lan"], expires_on: npmTime(now + 9 * DAY), provider: "letsencrypt" },
      { id: 3, nice_name: "legacy.example.com", domain_names: ["legacy.example.com"], expires_on: npmTime(now - 2 * DAY), provider: "other" },
    ];
  }
  return undefined;
}

// --- Portainer (/api) ---

const CONTAINERS = [
  ["/traefik", "running", "Up 12 days"],
  ["/ctrlcenter", "running", "Up 2 hours (healthy)"],
  ["/plex", "running", "Up 12 days"],
  ["/sonarr", "running", "Up 3 days"],
  ["/radarr", "running", "Up 3 days"],
  ["/qbittorrent-behind-the-vpn-with-a-long-container-name", "running", "Up 3 days (unhealthy)"],
  ["/gluetun", "running", "Up 3 days (healthy)"],
  ["/tautulli", "running", "Up 12 days"],
  ["/seerr", "exited", "Exited (1) 4 hours ago"],
  ["/watchtower", "exited", "Exited (0) 2 days ago"],
  ["/postgres", "running", "Up 12 days (healthy)"],
  ["/redis", "restarting", "Restarting (1) 20 seconds ago"],
];
// Labels as a homelab's compose files set them: Homepage's, CtrlCenter's
// own, and Traefik's and Caddy's routes (#542).
const CONTAINER_LABELS = {
  "/traefik": {
    "com.docker.compose.project": "ingress",
    "com.docker.compose.service": "traefik",
    "traefik.http.routers.dashboard.rule": "Host(`traefik.home.lan`)",
    "traefik.http.routers.dashboard.tls.certresolver": "letsencrypt",
  },
  "/ctrlcenter": { "ctrlcenter.enable": "false", "traefik.http.routers.ctrlcenter.rule": "Host(`home.lan`)" },
  "/plex": { "homepage.name": "Plex", "homepage.href": "https://plex.home.lan", "homepage.icon": "plex.png", "homepage.group": "Media" },
  "/sonarr": {
    "com.docker.compose.project": "media",
    "com.docker.compose.service": "sonarr",
    "traefik.http.routers.sonarr.rule": "Host(`sonarr.home.lan`)",
    "traefik.http.routers.sonarr.entrypoints": "websecure",
  },
  "/radarr": { "caddy": "radarr.home.lan", "caddy.reverse_proxy": "{{upstreams 7878}}" },
  "/qbittorrent-behind-the-vpn-with-a-long-container-name": {
    "ctrlcenter.name": "qBittorrent",
    "ctrlcenter.group": "Downloads",
    "ctrlcenter.description": "Behind the VPN",
  },
};
// What they run (#543), so a known image is offered its integration.
const CONTAINER_IMAGES = {
  "/traefik": "traefik:v3.3",
  "/ctrlcenter": "ghcr.io/boostctrl/ctrlcenter:latest",
  "/plex": "plexinc/pms-docker:latest",
  "/sonarr": "lscr.io/linuxserver/sonarr:latest",
  "/radarr": "lscr.io/linuxserver/radarr:latest",
  "/qbittorrent-behind-the-vpn-with-a-long-container-name": "lscr.io/linuxserver/qbittorrent:latest",
  "/gluetun": "qmcgaw/gluetun:v3",
  "/tautulli": "ghcr.io/tautulli/tautulli:latest",
  "/seerr": "ghcr.io/seerr-team/seerr:latest",
  "/watchtower": "containrrr/watchtower:latest",
  "/postgres": "postgres:16",
  "/redis": "redis:7",
};
// Published ports: qBittorrent's page and its torrent port, Gluetun's
// control server, Tautulli's page and Postgres.
const CONTAINER_PORTS = {
  "/qbittorrent-behind-the-vpn-with-a-long-container-name": [
    { IP: "0.0.0.0", PrivatePort: 6881, PublicPort: 6881, Type: "tcp" },
    { IP: "0.0.0.0", PrivatePort: 8080, PublicPort: 8080, Type: "tcp" },
  ],
  "/gluetun": [{ IP: "0.0.0.0", PrivatePort: 8000, PublicPort: 8000, Type: "tcp" }],
  "/tautulli": [{ IP: "0.0.0.0", PrivatePort: 8181, PublicPort: 8181, Type: "tcp" }],
  "/postgres": [{ IP: "0.0.0.0", PrivatePort: 5432, PublicPort: 5432, Type: "tcp" }],
};
// What each takes (#1445): its CPU, 100 for all of one, and its memory in MiB.
const CONTAINER_TAKES = {
  "/traefik": [0.6, 74], "/ctrlcenter": [1.4, 168], "/plex": [212, 1430], "/sonarr": [0.3, 241], "/radarr": [0.2, 268],
  "/qbittorrent-behind-the-vpn-with-a-long-container-name": [18.4, 912], "/gluetun": [3.1, 42], "/tautulli": [0.1, 96], "/postgres": [0.8, 187],
  "/authentik_server": [6.2, 701], "/authentik_worker": [134, 623], "/authentik_postgresql": [1.1, 143], "/authentik_redis": [0.4, 12],
  "/homeassistant": [4.7, 612], "/mosquitto": [0.1, 7], "/zigbee2mqtt": [0.9, 118], "/pihole": [0.5, 91], "/dockge": [0.2, 133], "/socket-proxy": [0.1, 24],
};
// GET /containers/{id}/stats as Docker 28 answers it: counts that go up, by the
// clock, and with `one-shot` nothing of the reading before.
const STATS_CPUS = 16;
// As Linux counts 64 GiB: less what it keeps for itself. Each may use all of it.
const HOST_MEMORY = 67_331_465_216;
const NOT_READ = { cpu_usage: { total_usage: 0, usage_in_kernelmode: 0, usage_in_usermode: 0 }, throttling_data: { periods: 0, throttled_periods: 0, throttled_time: 0 } };
function containerStats(id, name, oneShot, now = Date.now()) {
  const [cpu, mib] = CONTAINER_TAKES[name] ?? [0.1, 32];
  const at = (ms) => {
    // Since the sample's epoch, in nanoseconds, a little up and down.
    const t = ms - Date.UTC(2026, 0, 1);
    const used = (cpu / 100) * (t + 4_000 * Math.sin(t / 30_000 + mib)) * 1e6;
    return { ...NOT_READ, cpu_usage: { total_usage: Math.round(used), usage_in_kernelmode: Math.round(used * 0.2), usage_in_usermode: Math.round(used * 0.8) }, system_cpu_usage: t * 1e6 * STATS_CPUS, online_cpus: STATS_CPUS };
  };
  const files = 61 * 1024 ** 2;
  return {
    id,
    name,
    os_type: "linux",
    read: new Date(now).toISOString(),
    preread: oneShot ? "0001-01-01T00:00:00Z" : new Date(now - 1000).toISOString(),
    cpu_stats: at(now),
    precpu_stats: oneShot ? NOT_READ : at(now - 1000),
    memory_stats: { usage: mib * 1024 ** 2 + files, stats: { active_file: 20480, anon: mib * 1024 ** 2, inactive_file: files }, limit: HOST_MEMORY },
    pids_stats: { current: 11, limit: 76_000 },
    num_procs: 0,
    storage_stats: {},
  };
}
const oneShot = (path) => /[?&]one-shot=(1|true)\b/.test(path);

function portainer(path) {
  if (path === "/api/endpoints") {
    return [
      { Id: 1, Name: "local", Type: 1, URL: "unix:///var/run/docker.sock", PublicURL: "docker.home.lan", Snapshots: [{ RunningContainerCount: 9, StoppedContainerCount: 2, HealthyContainerCount: 3, UnhealthyContainerCount: 1, TotalContainerCount: 12, ImageCount: 31, VolumeCount: 18, StackCount: 5, DockerVersion: "27.3.1", TotalCPU: 16, TotalMemory: 64 * GB }] },
      { Id: 2, Name: "nas-edge", Type: 2, URL: "tcp://10.0.0.20:9001", Snapshots: [{ RunningContainerCount: 4, StoppedContainerCount: 0, HealthyContainerCount: 2, UnhealthyContainerCount: 0, TotalContainerCount: 4, ImageCount: 6, VolumeCount: 4, StackCount: 2, DockerVersion: "26.1.4", TotalCPU: 4, TotalMemory: 8 * GB }] },
      { Id: 3, Name: "offsite-backup", Snapshots: [] },
    ];
  }
  if (path === "/api/stacks") {
    return [
      { Name: "media", Type: 2, EndpointId: 1, Status: 1 },
      { Name: "monitoring", Type: 2, EndpointId: 1, Status: 1 },
      { Name: "home-automation", Type: 2, EndpointId: 1, Status: 1 },
      { Name: "a-stack-with-a-rather-long-descriptive-name", Type: 2, EndpointId: 1, Status: 2 },
      { Name: "ingress", Type: 2, EndpointId: 1, Status: 1 },
      { Name: "backup-agents", Type: 2, EndpointId: 2, Status: 1 },
      { Name: "sync", Type: 2, EndpointId: 2, Status: 2 },
    ];
  }
  const list = /^\/api\/endpoints\/(\d+)\/docker\/containers\/json/.exec(path);
  if (list) {
    const rows = list[1] === "1" ? CONTAINERS : CONTAINERS.slice(0, 4);
    return rows.map(([name, state, status], i) => ({
      Id: `${list[1]}c${String(i).padStart(62, "0")}`,
      Names: [name],
      State: state,
      Status: status,
      Image: CONTAINER_IMAGES[name] ?? `ghcr.io/example${name}:latest`,
      // What discovery reads (#542): the labels and published ports, on the
      // first environment only, so each is found once.
      Labels: list[1] === "1" ? (CONTAINER_LABELS[name] ?? {}) : {},
      Ports: list[1] === "1" ? (CONTAINER_PORTS[name] ?? []) : [],
    }));
  }
  const one = /^\/api\/endpoints\/\d+\/docker\/containers\/(\d+c(\d{62}))\/stats\?/.exec(path);
  if (one && CONTAINERS[Number(one[2])]) return containerStats(one[1], CONTAINERS[Number(one[2])][0], oneShot(path));
  if (/\/logs\?/.test(path)) return "logs";
  return undefined;
}

// --- A Docker host, through a socket proxy (#650) ---
//
// A compose box Portainer doesn't manage, behind a proxy set up as the help
// says: CONTAINERS=1, ALLOW_START=1 and ALLOW_RESTARTS=1, and no
// ALLOW_STOP, so a stop is refused as the real proxy refuses it (403), and
// the page's error names the setting. No credentials, as a proxy has none.

// Name, state, status, image, compose project, published ports, labels.
// Nothing here is also one of TrueNAS's apps (#1074): an Immich on both was
// found twice, each offered "Connect Immich", which read as a fault.
const DOCKER_HOST = [
  ["/authentik_server", "running", "Up 6 days (healthy)", "ghcr.io/goauthentik/server:2025.6", "authentik", [[9000, 9000]], {}],
  ["/authentik_worker", "running", "Up 6 days (healthy)", "ghcr.io/goauthentik/server:2025.6", "authentik", [], {}],
  ["/authentik_postgresql", "running", "Up 6 days (healthy)", "docker.io/library/postgres:16-alpine", "authentik", [], {}],
  ["/authentik_redis", "running", "Up 6 days (healthy)", "docker.io/library/redis:alpine", "authentik", [], {}],
  ["/homeassistant", "running", "Up 2 days", "ghcr.io/home-assistant/home-assistant:stable", "home", [[8123, 8123]], { "homepage.name": "Home Assistant", "homepage.group": "Home" }],
  ["/mosquitto", "running", "Up 2 days", "eclipse-mosquitto:2", "home", [[1883, 1883]], {}],
  ["/zigbee2mqtt", "running", "Up 40 minutes (unhealthy)", "koenkk/zigbee2mqtt:latest", "home", [], {}],
  ["/pihole", "running", "Up 9 days (healthy)", "pihole/pihole:latest", "dns", [[53, 53]], { "traefik.http.routers.pihole.rule": "Host(`pihole.home.lan`)" }],
  ["/dockge", "running", "Up 9 days", "louislam/dockge:1", "dockge", [[5001, 5001]], {}],
  ["/uptime-kuma", "exited", "Exited (1) 3 hours ago", "louislam/uptime-kuma:1", "monitoring", [[3001, 3001]], {}],
  ["/socket-proxy", "running", "Up 9 days", "lscr.io/linuxserver/socket-proxy:latest", "dockge", [], {}],
  ["/certbot-renew", "exited", "Exited (0) 11 hours ago", "certbot/certbot:latest", "", [], {}],
];
const dockerId = (name) => crypto.createHash("sha256").update(`docker${name}`).digest("hex");

// The proxy's answer to `method path`, with what the host holds after the
// actions so far: a container started or restarted is up.
function dockerProxy(method, path, actions) {
  const forbidden = { status: 403, body: "<html><body><h1>403 Forbidden</h1>\nRequest forbidden by administrative rules.\n</body></html>\n" };
  if (method === "GET" && path === "/version") return { status: 200, body: { Version: "28.1.1", ApiVersion: "1.49", Os: "linux", Arch: "amd64" } };
  if (method === "GET" && path === "/_ping") return { status: 200, body: "OK" };
  if (method === "GET" && /^\/containers\/json(\?|$)/.test(path)) {
    return {
      status: 200,
      body: DOCKER_HOST.map(([name, state, status, image, project, ports, labels]) => {
        const up = actions.docker.has(dockerId(name));
        return {
          Id: dockerId(name),
          Names: [name],
          Image: image,
          State: up ? "running" : state,
          Status: up ? "Up Less than a second" : status,
          Labels: { ...(project ? { "com.docker.compose.project": project, "com.docker.compose.service": name.slice(1).replace("_", "-") } : {}), ...labels },
          Ports: ports.map(([pub, priv]) => ({ IP: "0.0.0.0", PrivatePort: priv, PublicPort: pub, Type: "tcp" })),
        };
      }),
    };
  }
  const one = /^\/containers\/([0-9a-f]{64})\/(start|stop|restart|logs|stats)(\?|$)/.exec(path);
  if (!one) return forbidden;
  const box = DOCKER_HOST.find(([name]) => dockerId(name) === one[1]);
  if (!box) return { status: 404, body: { message: `No such container: ${one[1]}` } };
  if (one[2] === "stats" && method === "GET") return { status: 200, body: containerStats(one[1], box[0], oneShot(path)) };
  if (one[2] === "logs" && method === "GET") return { status: 200, body: "[info] Listening on :8080\n[warn] Coordinator not answering, retrying in 30s\n" };
  if (method !== "POST" || one[2] === "stop") return forbidden;
  actions.docker.add(one[1]);
  return { status: 204, body: "" };
}

// --- TrueNAS (/api/v2.0) ---

// Exported for the sample history, whose lines are its disks'.
export function truenas(path) {
  if (path === "/api/v2.0/pool") {
    return [
      {
        name: "tank", status: "ONLINE", healthy: true, size: 43.6 * TB, allocated: 31.1 * TB, free: 12.5 * TB,
        scan: { function: "SCRUB", state: "FINISHED", end_time: { $date: Date.now() - 3 * 24 * HOUR }, errors: 0 },
        topology: { data: [{ type: "RAIDZ2", children: ["sda", "sdb", "sdc", "sdd", "sde", "sdf"].map((disk) => ({ type: "DISK", disk })) }] },
      },
      {
        name: "fast", status: "ONLINE", healthy: true, size: 1.8 * TB, allocated: 0.4 * TB, free: 1.4 * TB,
        scan: { function: "SCRUB", state: "FINISHED", end_time: { $date: Date.now() - 10 * 24 * HOUR }, errors: 0 },
        topology: { data: [{ type: "MIRROR", children: [{ type: "DISK", disk: "nvme0n1" }, { type: "DISK", disk: "nvme1n1" }] }] },
      },
      {
        name: "backup", status: "DEGRADED", healthy: false, size: 21.8 * TB, allocated: 19.9 * TB, free: 1.9 * TB,
        scan: { function: "RESILVER", state: "FINISHED", end_time: { $date: Date.now() - 26 * HOUR }, errors: 3 },
        topology: { data: [{ type: "MIRROR", children: [{ type: "DISK", disk: "sdg" }, { type: "DISK", disk: "sdh" }] }] },
      },
    ];
  }
  if (path.startsWith("/api/v2.0/app")) {
    // `web` is the app's web portal's port, `ports` what else it publishes,
    // and `title` its catalog entry's: what discovery reads (#542).
    const app = (name, state, containers, { upgrade = false, web, ports = [], title, catalog = name } = {}) => ({
      name,
      state,
      upgrade_available: upgrade,
      portals: web ? { "Web UI": `http://0.0.0.0:${web}/` } : {},
      metadata: { name: catalog, title: title ?? name, icon: `https://media.sys.truenas.net/apps/${catalog}/icons/icon.png` },
      active_workloads: {
        containers: containers.length,
        used_ports: [...(web ? [web] : []), ...ports].map((p) => ({ container_port: p, protocol: "tcp", host_ports: [{ host_port: p, host_ip: "0.0.0.0" }] })),
        container_details: containers.map((service_name, i) => ({ id: `${name}-${i}`, service_name, image: `ghcr.io/example/${service_name}:latest`, state: state === "RUNNING" ? "running" : "exited" })),
      },
    });
    return [
      app("immich", "RUNNING", ["server", "machine-learning", "redis", "postgres"], { upgrade: true, web: 30041, title: "Immich" }),
      app("nextcloud", "RUNNING", ["nextcloud", "cron", "postgres"], { web: 30027, title: "Nextcloud" }),
      // Not Home Assistant, which the compose box runs (#1074).
      app("frigate", "RUNNING", ["frigate"], { web: 30193, title: "Frigate" }),
      app("syncthing", "RUNNING", ["syncthing"], { upgrade: true, web: 20910, title: "Syncthing" }),
      app("minio", "STOPPED", ["minio"], { web: 30001, ports: [30000], title: "MinIO" }),
      app("paperless-ngx-with-a-long-application-name", "DEPLOYING", ["web", "broker"], { web: 30070, title: "Paperless-ngx", catalog: "paperless-ngx" }),
      app("jellyfin", "RUNNING", ["jellyfin"], { web: 30013, title: "Jellyfin" }),
      app("vaultwarden", "CRASHED", ["vaultwarden"], { ports: [30032], title: "Vaultwarden" }),
    ];
  }
  if (path === "/api/v2.0/alert/list") {
    return [
      { uuid: "7c1e2a90-0d4b-4f1e-9a51-3b8f6d2c4e10", level: "CRITICAL", formatted: "Pool backup state is DEGRADED: One or more devices has been removed by the administrator.", dismissed: false },
      { uuid: "2f9d6b31-8e7a-4c05-b6d2-91a0e4f3c758", level: "WARNING", formatted: "Space usage for pool backup is 91%. Optimal pool performance requires used space remain below 80%.", dismissed: false },
      { uuid: "c45a0e17-3b29-4d8f-a1e6-5f7b2d9c0a83", level: "INFO", formatted: "Update to TrueNAS 25.04.2 is available.", dismissed: false },
      { uuid: "e8b3f5d2-6a14-4c97-8e0b-2d4a7f1c9b66", level: "WARNING", formatted: "A dismissed alert that should not show.", dismissed: true },
    ];
  }
  if (path === "/api/v2.0/disk/temperatures") {
    return { sda: 36, sdb: 37, sdc: 41, sdd: 38, sde: 47, sdf: 39, sdg: 52, sdh: 44, nvme0n1: 49, nvme1n1: 46 };
  }
  if (path.startsWith("/api/v2.0/disk")) {
    // A disk is sold by the 1,000: an 8 TB one is 7.3 TiB (#1484).
    return [
      ...["sda", "sdb", "sdc", "sdd", "sde", "sdf"].map((name) => ({ name, model: "WDC WD80EFPX-68C4ZN0", size: 8e12, type: "HDD" })),
      { name: "sdg", model: "ST12000VN0008-2YS101", size: 12e12, type: "HDD" },
      { name: "sdh", model: "ST12000VN0008-2YS101", size: 12e12, type: "HDD" },
      { name: "nvme0n1", model: "Samsung SSD 990 PRO 2TB", size: 2e12, type: "SSD" },
      { name: "nvme1n1", model: "Samsung SSD 990 PRO 2TB", size: 2e12, type: "SSD" },
      { name: "sdi", model: "Kingston DataTraveler (boot)", size: 64e9, type: "SSD" },
    ].map((disk, i) => ({ identifier: `{serial_lunid}SAMPLE${1000 + i}_5000c500a1b2${1000 + i}`, serial: `SAMPLE${1000 + i}`, ...disk }));
  }
  // Its own reports of the last minute, a reading a second (#1444): the memory
  // still free for something, and what ZFS keeps as a cache.
  if (path === "/api/v2.0/reporting/netdata_get_data") {
    const now = Math.floor(Date.now() / 1000);
    const report = (name, column, value) => ({ name, identifier: name, legend: ["time", column], data: Array.from({ length: 60 }, (_, i) => [now - 59 + i, value]), start: now - 60, end: now, aggregations: { min: { [column]: value }, mean: { [column]: value }, max: { [column]: value } } });
    return [report("memory", "available", 12.8 * GB), report("arcsize", "size", 35.2 * GB)];
  }
  // The NAS's network (#665): it answers at 192.168.1.10 and on a storage
  // network, set by DHCP on the first (so only its current addresses say
  // so); the IPv6 link-local and the MAC aren't places to reach it at.
  if (path === "/api/v2.0/interface") {
    return [
      {
        id: "enp3s0",
        name: "enp3s0",
        type: "PHYSICAL",
        ipv4_dhcp: true,
        aliases: [],
        state: {
          name: "enp3s0",
          link_state: "LINK_STATE_UP",
          aliases: [
            { type: "LINK", address: "3c:ec:ef:12:34:56" },
            { type: "INET", address: "192.168.1.10", netmask: 24, broadcast: "192.168.1.255" },
            { type: "INET6", address: "fe80::3eec:efff:fe12:3456", netmask: 64 },
          ],
        },
      },
      {
        id: "enp4s0",
        name: "enp4s0",
        type: "PHYSICAL",
        ipv4_dhcp: false,
        aliases: [{ type: "INET", address: "10.20.0.5", netmask: 24 }],
        state: { name: "enp4s0", link_state: "LINK_STATE_UP", aliases: [{ type: "INET", address: "10.20.0.5", netmask: 24 }] },
      },
    ];
  }
  if (path === "/api/v2.0/system/info") {
    return { version: "TrueNAS-SCALE-25.04.1", hostname: "nas", model: "AMD Ryzen 7 5700G", uptime_seconds: 12 * 86400 + 4 * 3600, cores: 16, physmem: 64 * GB, loadavg: [2.41, 1.98, 1.76], datetime: { $date: Date.now() } };
  }
  return undefined;
}

// --- TrueNAS over its WebSocket API (/api/current, #230) ---

// A WebSocket's server side, as little of it as a test needs (RFC 6455):
// the handshake, a client's masked text frames — whole, as Node's client
// sends them — a ping answered, and a close. `onText` gets each message and
// a `send` for text back; so does the caller, for a server that speaks
// first (Home Assistant's, #651). Exported for the tests of the JSON-RPC
// client.
export function acceptWebSocket(req, socket, onText) {
  const key = req.headers["sec-websocket-key"];
  if (typeof key !== "string" || String(req.headers.upgrade).toLowerCase() !== "websocket") {
    socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    return;
  }
  const accept = crypto.createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const frame = (op, payload) => {
    const n = payload.length;
    const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
    if (n >= 126) {
      head[0] = 0x80 | op;
      head[1] = n < 65536 ? 126 : 127;
      if (n < 65536) head.writeUInt16BE(n, 2);
      else head.writeBigUInt64BE(BigInt(n), 2);
    }
    return Buffer.concat([head, payload]);
  };
  const ws = {
    send: (text) => socket.writable && socket.write(frame(0x1, Buffer.from(text, "utf8"))),
    close: () => {
      if (socket.writable) socket.end(frame(0x8, Buffer.alloc(0)));
    },
  };
  let buf = Buffer.alloc(0);
  socket.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const op = buf[0] & 0x0f;
      let len = buf[1] & 0x7f;
      let at = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        at = 10;
      }
      const mask = buf[1] & 0x80 ? buf.subarray(at, at + 4) : null;
      if (mask) at += 4;
      if (buf.length < at + len) return;
      const data = Buffer.from(buf.subarray(at, at + len));
      if (mask) for (let i = 0; i < data.length; i += 1) data[i] ^= mask[i & 3];
      buf = buf.subarray(at + len);
      if (op === 0x8) return ws.close();
      if (op === 0x9) socket.write(frame(0xa, data));
      else if (op === 0x1) onText(data.toString("utf8"), ws);
    }
  });
  socket.on("error", () => undefined);
  return ws;
}

// The JSON-RPC methods the client calls, by the REST path whose sample
// answers them.
const TRUENAS_METHODS = {
  "pool.query": "/api/v2.0/pool",
  "app.query": "/api/v2.0/app",
  "alert.list": "/api/v2.0/alert/list",
  "system.info": "/api/v2.0/system/info",
  "interface.query": "/api/v2.0/interface",
  "disk.query": "/api/v2.0/disk",
  "disk.temperatures": "/api/v2.0/disk/temperatures",
  "reporting.netdata_get_data": "/api/v2.0/reporting/netdata_get_data",
};

// A query's options, as TrueNAS reads them: `select` keeps only the fields
// named, `limit` the first so many.
function queryOptions(rows, options) {
  if (!Array.isArray(rows) || !options || typeof options !== "object") return rows;
  let out = rows;
  if (Array.isArray(options.select)) {
    out = out.map((row) => Object.fromEntries(options.select.filter((f) => f in row).map((f) => [f, row[f]])));
  }
  if (typeof options.limit === "number" && options.limit > 0) out = out.slice(0, options.limit);
  return out;
}

// One JSON-RPC session at /truenas/api/current: a sign-in with the key
// (auth.login_ex's API_KEY_PLAIN, or the older auth.login_with_api_key),
// then the read methods, each refused until signed in. `calls` records
// what was asked, for the tests.
export function truenasRpc(req, socket, calls = []) {
  let signedIn = false;
  acceptWebSocket(req, socket, (text, ws) => {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    calls.push({ method: msg.method, params: msg.params });
    const reply = (result) => ws.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
    const fail = (code, message, errname) =>
      ws.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code, message, data: { error: 13, errname, reason: message } } }));
    const params = Array.isArray(msg.params) ? msg.params : [];
    if (msg.method === "auth.login_ex") {
      const p = params[0] ?? {};
      signedIn = p.mechanism === "API_KEY_PLAIN" && p.api_key === FAKE_KEY && typeof p.username === "string" && p.username !== "";
      return reply(signedIn ? { response_type: "SUCCESS", user_info: { username: p.username } } : { response_type: "AUTH_ERR" });
    }
    if (msg.method === "auth.login_with_api_key") {
      signedIn = params[0] === FAKE_KEY;
      return reply(signedIn);
    }
    if (!signedIn) return fail(-32001, "Not authenticated", "ENOTAUTHENTICATED");
    if (msg.method === "auth.me") return reply({ pw_name: "truenas_admin", pw_uid: 950 });
    const path = TRUENAS_METHODS[msg.method];
    if (!path) return fail(-32601, "Method not found");
    const body = truenas(path);
    return reply(msg.method.endsWith(".query") ? queryOptions(body, params[1]) : body);
  });
}

// --- AdGuard Home (/control) ---

function adguard(path) {
  if (path === "/control/status") return { version: "v0.107.57", protection_enabled: true };
  if (path === "/control/stats") {
    // 24 hourly points, a daytime curve; about one in six blocked.
    const queries = Array.from({ length: 24 }, (_, h) => Math.round(900 + 1400 * Math.max(0, Math.sin(((h - 6) / 24) * Math.PI * 2)) + (h % 5) * 60));
    const blocked = queries.map((q, h) => Math.round(q * (0.13 + (h % 4) * 0.02)));
    const domains = [
      "doubleclick.net",
      "app-measurement.com",
      "telemetry.example-smart-tv-vendor-with-a-very-long-domain.com",
      "graph.facebook.com",
      "ads.youtube.com",
      "metrics.icloud.com",
      "browser-intake-datadoghq.com",
      "settings-win.data.microsoft.com",
    ];
    return {
      time_units: "hours",
      num_dns_queries: queries.reduce((a, b) => a + b, 0),
      num_blocked_filtering: blocked.reduce((a, b) => a + b, 0),
      avg_processing_time: 0.0123,
      dns_queries: queries,
      blocked_filtering: blocked,
      top_blocked_domains: domains.map((d, i) => ({ [d]: Math.round(4200 / (i + 1)) })),
      top_queried_domains: ["api.github.com", "push.apple.com", "connectivitycheck.gstatic.com", "time.cloudflare.com", "a-very-long-subdomain-name.cdn.streaming-provider.example", "plex.tv", "one.one.one.one", "ghcr.io"].map((d, i) => ({ [d]: Math.round(9100 / (i + 1.5)) })),
      top_clients: ["living-room-tv", "192.168.1.42", "pixel-9", "nas", "work-laptop-with-a-long-hostname.lan", "ipad"].map((c, i) => ({ [c]: Math.round(12400 / (i + 1.2)) })),
      num_replaced_safebrowsing: 37,
      num_replaced_parental: 0,
    };
  }
  if (path === "/control/filtering/status") {
    return { filters: [{ enabled: true, rules_count: 152340 }, { enabled: true, rules_count: 48211 }, { enabled: false, rules_count: 9000 }] };
  }
  return undefined;
}

// --- UniFi Network (UniFi OS, /proxy/network) ---

function unifi(path) {
  const env = (data) => ({ meta: { rc: "ok" }, data });
  if (path === "/proxy/network/api/s/default/stat/health") {
    return env([
      { subsystem: "wlan", status: "ok", num_user: 15, num_guest: 2, num_iot: 1, num_adopted: 3, num_disconnected: 0, num_pending: 0 },
      { subsystem: "wan", status: "ok", num_gw: 1, num_adopted: 1, num_disconnected: 0, wan_ip: "203.0.113.24", isp_name: "Example Fiber", num_sta: 24, "rx_bytes-r": 8.4e6, "tx_bytes-r": 1.1e6 },
      { subsystem: "www", status: "ok", latency: 11 },
      { subsystem: "lan", status: "ok", num_user: 7, num_guest: 0, num_adopted: 4, num_disconnected: 0, num_pending: 0 },
      { subsystem: "vpn", status: "ok" },
    ]);
  }
  const devices = [
    { name: "Dream Machine Pro", model: "UDMPRO", type: "udm", state: 1, num_sta: 24, uptime: 1_900_000 },
    { name: "Living Room AP", type: "uap", state: 1, num_sta: 9, uptime: 860_000 },
    { name: "Office AP", type: "uap", state: 1, num_sta: 6, uptime: 860_000 },
    { name: "Garage AP (detached building)", type: "uap", state: 0, num_sta: 0, uptime: 0 },
    { name: "Rack Switch 24 PoE", type: "usw", state: 1, num_sta: 11, uptime: 1_900_000 },
    { name: "Desk Switch", type: "usw", state: 5, num_sta: 3, uptime: 4_200 },
  ];
  if (path === "/proxy/network/api/s/default/stat/device") return env(devices);
  if (path === "/proxy/network/v2/api/site/default/device") {
    return {
      network_devices: devices,
      protect_devices: [
        { name: "Front Door", state: 1 },
        { name: "Driveway", state: 1 },
        { name: "Back Garden", state: 0 },
      ],
      access_devices: [],
      unmanaged_devices: [{ name: "Printer", state: 0 }],
    };
  }
  if (path === "/proxy/network/v2/api/site/default/clients/active") {
    return [
      ...Array.from({ length: 13 }, (_, i) => ({
        type: "WIRELESS",
        is_wired: false,
        is_guest: i < 2,
        display_name: ["Living Room TV", "Pixel 9", "iPad", "Work Laptop With A Rather Long Hostname", "Kitchen Speaker", "Thermostat"][i % 6] + (i > 5 ? ` ${i}` : ""),
        ip: `192.168.1.${40 + i}`,
        essid: i < 2 ? "Guest" : i % 4 === 0 ? "IoT" : "Home",
        rx_bytes: (13 - i) * 3.1 * GB,
        tx_bytes: (13 - i) * 0.4 * GB,
        signal: -48 - i * 3,
      })),
      ...Array.from({ length: 7 }, (_, i) => ({
        type: "WIRED",
        is_wired: true,
        is_guest: false,
        display_name: ["NAS", "Proxmox", "Desktop", "Printer", "Hue Bridge", "Console", "Camera NVR"][i],
        ip: `192.168.1.${10 + i}`,
        network_name: "Default",
        rx_bytes: (7 - i) * 21 * GB,
        tx_bytes: (7 - i) * 9 * GB,
      })),
    ];
  }
  if (path === "/proxy/network/api/s/default/stat/sysinfo") return env([{ version: "9.0.114" }]);
  return undefined;
}

// --- The lite integrations (#755) ---

// Each answers its definition's requests (lib/services/catalog/), signed in
// the way that service signs in, with a little of everything worth showing:
// a system down, a failing indexer, a drive failing its checks.
const PIHOLE_SID = "fake-pihole-sid";
const BESZEL_TOKEN = "fake-beszel-token";
const FRESHRSS_TOKEN = `${FAKE_USER}/fake-freshrss`;
const TRANSMISSION_SESSION = "fake-transmission-session";
const basicOk = (h) => h.authorization === `Basic ${Buffer.from(`${FAKE_USER}:${FAKE_PASSWORD}`).toString("base64")}`;

const KUMA_MONITORS = ["Home Assistant", "NAS web UI", "Plex", "Nextcloud", "Router", "Off-site backup", "Mail relay", "Printer"];
function uptimeKuma(now) {
  const heartbeatList = {};
  const uptimeList = {};
  KUMA_MONITORS.forEach((_, i) => {
    const down = i === 5;
    heartbeatList[String(i + 1)] = Array.from({ length: 3 }, (_, k) => ({
      status: down && k === 2 ? 0 : 1,
      time: new Date(now - (2 - k) * MIN).toISOString().slice(0, 19).replace("T", " "),
      msg: down && k === 2 ? "connect ETIMEDOUT" : "",
      ping: 12 + i,
    }));
    uptimeList[`${i + 1}_24`] = down ? 0.97 : 1;
  });
  return { heartbeatList, uptimeList };
}
// The status page itself, which has its monitors' names.
const uptimeKumaPage = () => ({
  config: { slug: "home", title: "Home", published: true },
  incidents: [],
  publicGroupList: [
    { id: 1, name: "Apps", weight: 1, monitorList: KUMA_MONITORS.slice(0, 4).map((name, i) => ({ id: i + 1, name, sendUrl: 0, type: "http" })) },
    { id: 2, name: "The rest", weight: 2, monitorList: KUMA_MONITORS.slice(4).map((name, i) => ({ id: i + 5, name, sendUrl: 0, type: "ping" })) },
  ],
  maintenanceList: [],
});

function servarrLite(bare, version, queue, missing, health) {
  if (bare === "/api/v1/system/status") return { appName: "", version };
  if (bare === "/api/v1/queue") return { page: 1, pageSize: 1, totalRecords: queue, records: [] };
  if (bare === "/api/v1/wanted/missing") return { page: 1, pageSize: 1, totalRecords: missing, records: [] };
  if (bare === "/api/v1/health") return health;
  return undefined;
}

// The /metrics readers (#818): Prometheus's text format, as each serves it
// (what the real ones answered is in lib/services/catalog/checked/). Their
// counters climb with the clock, smoothly (a whole request at a time would
// make a rate across a second and a half jump about), so a rate is steady: Traefik at about 14 requests a second, one in two hundred
// failing, a server down behind it; Caddy calmer, all its upstreams up; a
// host about a quarter busy, its root disk 72% full.
const prom = (lines) => `${lines.join("\n")}\n`;
function traefikMetrics(now) {
  const t = now / 1000;
  const codes = { 200: 13.2, 304: 0.6, 404: 0.33, 502: 0.07 };
  return prom([
    "# HELP traefik_config_reloads_total Config reloads.",
    "# TYPE traefik_config_reloads_total counter",
    "traefik_config_reloads_total 3",
    "# TYPE traefik_entrypoint_requests_total counter",
    ...Object.entries(codes).map(([code, perSecond]) => `traefik_entrypoint_requests_total{code="${code}",entrypoint="websecure",method="GET",protocol="http"} ${(t * perSecond).toFixed(3)}`),
    "# TYPE traefik_open_connections gauge",
    'traefik_open_connections{entrypoint="websecure",protocol="TCP"} 37',
    'traefik_open_connections{entrypoint="traefik",protocol="TCP"} 1',
    "# TYPE traefik_service_server_up gauge",
    ...["sonarr", "radarr", "jellyfin", "immich", "nextcloud", "homeassistant", "grafana", "paperless", "vaultwarden", "mealie", "audiobookshelf", "printer"].map(
      (name, i) => `traefik_service_server_up{service="${name}@docker",url="http://172.18.0.${i + 10}:80"} ${name === "printer" ? 0 : 1}`
    ),
  ]);
}
function caddyMetrics(now) {
  const t = now / 1000;
  return prom([
    "# TYPE caddy_config_last_reload_successful gauge",
    "caddy_config_last_reload_successful 1",
    "# TYPE caddy_http_requests_total counter",
    ...["srv0", "srv1"].map((server, i) => `caddy_http_requests_total{handler="subroute",server="${server}"} ${(t * (i === 0 ? 4.8 : 1.3)).toFixed(3)}`),
    "# TYPE caddy_http_request_duration_seconds histogram",
    `caddy_http_request_duration_seconds_count{code="200",handler="subroute",method="GET",server="srv0"} ${(t * 5.9).toFixed(3)}`,
    `caddy_http_request_duration_seconds_count{code="502",handler="subroute",method="GET",server="srv0"} ${(t * 0.012).toFixed(3)}`,
    "# TYPE process_resident_memory_bytes gauge",
    "process_resident_memory_bytes 6.4126976e+07",
    "# TYPE caddy_reverse_proxy_upstreams_healthy gauge",
    ...["10.0.0.20:8989", "10.0.0.20:7878", "10.0.0.21:8096", "10.0.0.22:2283", "10.0.0.23:8123"].map((u) => `caddy_reverse_proxy_upstreams_healthy{upstream="${u}"} 1`),
  ]);
}
function nodeExporterMetrics(now) {
  const t = now / 1000;
  const modes = { idle: 0.74, iowait: 0.03, user: 0.15, system: 0.06, softirq: 0.01, steal: 0.01 };
  return prom([
    "# TYPE node_exporter_build_info gauge",
    'node_exporter_build_info{branch="HEAD",goversion="go1.25.3",revision="unknown",tags="unknown",version="1.10.2"} 1',
    "# TYPE node_uname_info gauge",
    'node_uname_info{domainname="(none)",machine="x86_64",nodename="garage",release="6.12.0",sysname="Linux",version="#1 SMP"} 1',
    "# TYPE node_cpu_seconds_total counter",
    ...Array.from({ length: 8 }, (_, cpu) => Object.entries(modes).map(([mode, share]) => `node_cpu_seconds_total{cpu="${cpu}",mode="${mode}"} ${(t * share).toFixed(2)}`)).flat(),
    "# TYPE node_memory_MemTotal_bytes gauge",
    "node_memory_MemTotal_bytes 3.3554432e+10",
    "node_memory_MemAvailable_bytes 1.4092861e+10",
    "node_load5 1.37",
    "# TYPE node_filesystem_size_bytes gauge",
    'node_filesystem_size_bytes{device="/dev/nvme0n1p2",fstype="ext4",mountpoint="/"} 5.12e+11',
    'node_filesystem_avail_bytes{device="/dev/nvme0n1p2",fstype="ext4",mountpoint="/"} 1.4336e+11',
    'node_filesystem_size_bytes{device="/dev/nvme0n1p1",fstype="vfat",mountpoint="/boot/efi"} 5.36e+08',
    'node_filesystem_avail_bytes{device="/dev/nvme0n1p1",fstype="vfat",mountpoint="/boot/efi"} 5.27e+08',
  ]);
}

// The body of a lite service's request, or undefined when it has none
// there. `json` is a POST's parsed body.
function liteBody(service, bare, json, now, query = new URLSearchParams()) {
  switch (service) {
    case "traefik":
      return bare === "/metrics" ? traefikMetrics(now) : undefined;
    case "caddy":
      return bare === "/metrics" ? caddyMetrics(now) : undefined;
    case "nodeexporter":
      return bare === "/metrics" ? nodeExporterMetrics(now) : undefined;
    case "pihole":
      if (bare === "/api/stats/summary")
        return {
          queries: { total: Math.round(48_211 * drift()), blocked: Math.round(7_420 * drift()), percent_blocked: 15.4 },
          clients: { active: 23, total: 31 },
          gravity: { domains_being_blocked: 1_284_903 },
        };
      if (bare === "/api/dns/blocking") return { blocking: "enabled", timer: null };
      return undefined;
    case "beszel":
      if (bare === "/api/collections/systems/records")
        return {
          page: 1,
          totalItems: 5,
          items: [
            { name: "nas", status: "up", info: { cpu: 18.2 * drift() } },
            { name: "proxmox-1", status: "up", info: { cpu: 41.7 * drift(1) } },
            { name: "proxmox-2", status: "up", info: { cpu: 9.3 } },
            { name: "pi-garage", status: "down", info: { cpu: 0 } },
            { name: "media-box", status: "up", info: { cpu: 27 } },
          ],
        };
      return undefined;
    case "immich":
      if (bare === "/api/server/statistics")
        return { photos: 48_302, videos: 2_117, usage: 812 * GB, usageByUser: [{ userName: "a" }, { userName: "b" }, { userName: "c" }] };
      return undefined;
    case "lidarr":
      // An import is listed for its album, and again for each of its tracks.
      if (bare === "/api/v1/history/since")
        return since(
          `${bare}?${query}`,
          Array.from({ length: 24 }, (_, i) => ({ id: 900 - i, albumId: 40 + (i >> 3), eventType: ["downloadImported", "trackFileImported", "trackFileImported", "grabbed"][i % 4], date: iso(now - (i * 9 + 2) * HOUR) }))
        ).filter((r) => !query.get("eventType") || r.eventType === query.get("eventType"));
      return servarrLite(bare, "3.1.6.5079", 3, 128, [
        { id: 1, source: "IndexerRssCheck", type: "warning", message: "All rss-capable indexers are temporarily unavailable due to recent indexer errors", wikiUrl: "https://wiki.servarr.com/lidarr/system#indexers-are-unavailable-due-to-failures" },
        { id: 2, source: "UpdateCheck", type: "warning", message: "New update is available: 3.2.0.5120", wikiUrl: "https://wiki.servarr.com/lidarr/system#new-update-is-available" },
      ]);
    case "sabnzbd":
      if (bare === "/api" && query.get("mode") === "queue")
        return {
          queue: { version: "4.5.1", paused: false, status: "Downloading", kbpersec: String((24_576 * drift()).toFixed(2)), noofslots_total: 6, mbleft: "18432.50", diskspace1: "812.40" },
        };
      if (bare === "/api" && query.get("mode") === "warnings")
        return { warnings: [{ text: "Server news.example.net will be ignored for 10 minutes", type: "WARNING", time: Math.floor(now / 1000) - 600 }] };
      return undefined;
    case "nzbget":
      if (bare === "/jsonrpc" && json?.method === "version") return { version: "1.1", id: json.id, result: "25.0" };
      if (bare === "/jsonrpc" && json?.method === "status")
        return { version: "1.1", id: json.id, result: { DownloadRate: Math.round(12 * 1024 ** 2 * drift()), RemainingSizeMB: 9216, FreeDiskSpaceMB: 640_000, DownloadPaused: false } };
      if (bare === "/jsonrpc" && json?.method === "listgroups") return { version: "1.1", id: json.id, result: [{ NZBID: 1 }, { NZBID: 2 }, { NZBID: 3 }] };
      return undefined;
    case "bazarr":
      if (bare === "/api/system/status") return { data: { bazarr_version: "1.5.2" } };
      if (bare === "/api/badges") return { episodes: 37, movies: 4, providers: 1, status: 0, announcements: 0 };
      if (bare === "/api/system/health") return { data: [] };
      if (bare === "/api/providers")
        return { data: [{ name: "opensubtitlescom", status: "TooManyRequests", retry: "in 42 minutes" }, ...["gestdown", "embeddedsubtitles"].map((name) => ({ name, status: "Good", retry: "-" }))] };
      return undefined;
    case "komga":
      if (bare === "/api/v1/libraries")
        return [
          { id: "1", name: "Comics", unavailable: false },
          { id: "2", name: "Manga", unavailable: false },
        ];
      if (bare === "/api/v1/series") return { content: [], totalElements: 412 };
      if (bare === "/api/v1/books") return { content: [], totalElements: 6318 };
      return undefined;
    case "tdarr":
      if (bare === "/api/v2/status") return { status: "good", version: "2.27.02" };
      if (bare === "/api/v2/cruddb" && json?.data?.docID === "statistics")
        return { _id: "statistics", totalFileCount: 4821, totalTranscodeCount: 1377, totalHealthCheckCount: 4790, sizeDiff: 312.4, DBQueue: 0 };
      return undefined;
    case "syncthing":
      if (bare === "/rest/system/version") return { version: "v1.29.2" };
      if (bare === "/rest/system/connections")
        return { connections: { "AAAA-NAS": { connected: true }, "BBBB-LAPTOP": { connected: true }, "CCCC-PHONE": { connected: false } } };
      if (bare === "/rest/config/folders") return ["photos", "documents", "music", "backups", "phone-camera"].map((id) => ({ id }));
      if (bare === "/rest/system/error") return { errors: null };
      return undefined;
    case "netdata":
      if (bare === "/api/v1/info") return { version: "v2.2.6", alarms: { normal: 212, warning: 2, critical: 1 }, "hosts-available": 3 };
      if (bare === "/api/v1/alarms") {
        const raised = (name, chart, status, summary, value_string) => [`${chart}.${name}`, { name, chart, status, summary, info: summary, value_string, last_status_change: Math.floor(now / 1000) - 1_800 }];
        return {
          hostname: "nas",
          status: true,
          alarms: Object.fromEntries([
            raised("disk_space_usage", "disk_space._mnt_media", "CRITICAL", "Disk /mnt/media space usage", "98.2%"),
            raised("ram_in_use", "system.ram", "WARNING", "System memory utilization", "91.4%"),
            raised("10min_cpu_iowait", "system.cpu", "WARNING", "System CPU iowait time", "24%"),
          ]),
        };
      }
      return undefined;
    case "technitium":
      if (bare === "/api/user/session/get") return { status: "ok", info: { version: "13.4" } };
      if (bare === "/api/dashboard/stats/get")
        return { status: "ok", response: { stats: { totalQueries: Math.round(61_234 * drift()), totalBlocked: Math.round(9_870 * drift()), totalClients: 18, blockListZones: 412_887 } } };
      return undefined;
    case "changedetection": {
      if (bare === "/api/v1/systeminfo") return { version: "0.49.4", watch_count: 14, queue_size: 0 };
      if (bare !== "/api/v1/watch") return undefined;
      const watches = {};
      for (let i = 0; i < 14; i++) {
        const url = `https://shop.example/item-${i}`;
        watches[`watch-${i}`] = { title: i === 9 ? "Coffee grinder" : null, page_title: null, url, viewed: i > 1, last_changed: i < 6 ? Math.floor(now / 1000) - i * HOUR / 1000 : 0, last_error: i === 9 ? "Timed out after 45 seconds" : false };
      }
      return watches;
    }
    case "nextcloud":
      if (bare === "/ocs/v2.php/apps/serverinfo/api/v1/info")
        return {
          ocs: {
            meta: { status: "ok", statuscode: 200, message: "OK" },
            data: {
              nextcloud: {
                system: { version: "35.0.4.3", freespace: 812 * GB, cpuload: [0.42, 0.38, 0.35], cpunum: 8, mem_total: 16_318_464, mem_free: 6_201_344 },
                storage: { num_users: 5, num_disabled_users: 0, num_files: 48_211, num_storages: 7, num_storages_local: 1, num_storages_home: 5, num_storages_other: 1 },
                shares: { num_shares: 37, num_shares_user: 21, num_shares_groups: 4, num_shares_link: 12, num_shares_mail: 0, num_shares_room: 0 },
              },
              server: { webserver: "Apache/2.4.72 (Debian)", php: { version: "8.5.14" }, database: { type: "mysql", version: "11.4.5" } },
              activeUsers: { last5minutes: 1, last1hour: 2, last24hours: 4, last7days: 5, last1month: 5, total: 5 },
            },
          },
        };
      return undefined;
    case "emby":
      if (bare === "/emby/System/Info") return { Version: "4.10.3.0", ServerName: "media-box", HasPendingRestart: false, HasUpdateAvailable: false, Id: "b0c1e5a7" };
      if (bare === "/emby/Sessions")
        return [
          { Client: "Emby Theater", DeviceName: "Living Room TV", UserName: "sam", NowPlayingItem: { Name: "The Long Way Home", SeriesName: "Example Show", ParentIndexNumber: 1, IndexNumber: 4, Type: "Episode", MediaStreams: [videoStream("hevc", 1920, 1080)] }, PlayState: { PlayMethod: "DirectPlay", IsPaused: false } },
          { Client: "Emby for Android", DeviceName: "Pixel 9", UserName: "alex", NowPlayingItem: { Name: "Night of the Living Dead", ProductionYear: 1968, Type: "Movie", MediaStreams: [videoStream("mpeg2video", 720, 576)] }, PlayState: { PlayMethod: "Transcode", IsPaused: false }, TranscodingInfo: { AudioCodec: "aac", VideoCodec: "h264", Container: "ts", IsVideoDirect: false, IsAudioDirect: true, Bitrate: 2_628_000, Width: 720, Height: 576, VideoDecoderIsHardware: false, VideoEncoderIsHardware: true, TranscodeReasons: ["VideoCodecNotSupported"] } },
          { Client: "Emby Web", DeviceName: "Firefox", UserName: "sam", PlayState: { IsPaused: false } },
        ];
      if (bare === "/emby/Items/Counts")
        return { MovieCount: 812, SeriesCount: 143, EpisodeCount: 6_318, GameCount: 0, ArtistCount: 0, ProgramCount: 0, TrailerCount: 0, SongCount: 4_210, AlbumCount: 0, MusicVideoCount: 0, BoxSetCount: 12, BookCount: 0, ItemCount: 0 };
      return undefined;
    case "prometheus": {
      // pi-garage is down, as it is on Beszel's card, and its alert fires.
      const targets = ["prometheus", "node-nas", "node-proxmox-1", "node-proxmox-2", "node-pi-garage", "cadvisor", "traefik", "blackbox"];
      if (bare === "/api/v1/status/buildinfo") return { status: "success", data: { version: "3.17.0", revision: "09044a3c117f4690a75518ae0ef591a9c7181939", branch: "HEAD" } };
      if (bare === "/api/v1/targets")
        return {
          status: "success",
          data: {
            activeTargets: targets.map((job) => ({
              labels: { job, instance: `${job}:9100` },
              scrapeUrl: `http://${job}:9100/metrics`,
              health: job === "node-pi-garage" ? "down" : "up",
              lastError: job === "node-pi-garage" ? "context deadline exceeded" : "",
            })),
            droppedTargets: [],
          },
        };
      if (bare === "/api/v1/alerts")
        return {
          status: "success",
          data: {
            alerts: [
              { labels: { alertname: "HostDown", severity: "critical", instance: "node-pi-garage:9100" }, state: "firing", activeAt: iso(now - 20 * MIN), value: "0e+00" },
              { labels: { alertname: "HostHighCpuLoad", severity: "warning", instance: "node-proxmox-1:9100" }, state: "pending", activeAt: iso(now - 2 * MIN), value: "8.2e-01" },
            ],
          },
        };
      if (bare === "/api/v1/status/tsdb") return { status: "success", data: { headStats: { numSeries: 48_906, numLabelPairs: 3_211, chunkCount: 52_118 } } };
      return undefined;
    }
    case "grafana":
      if (bare === "/api/org") return { id: 1, name: "Main Org.", address: { address1: "", address2: "", city: "", zipCode: "", state: "", country: "" } };
      if (bare === "/api/search")
        return ["Servers", "Network", "Docker", "Power", "Home Assistant", "Plex", "UPS", "Internet speed", "DNS", "Backups", "Disks", "Weather"].map((title, i) => ({
          id: i + 1,
          uid: `dash${i + 1}`,
          title,
          type: "dash-db",
          tags: [],
        }));
      if (bare === "/api/datasources")
        return [
          { id: 1, name: "Prometheus", type: "prometheus", isDefault: true },
          { id: 2, name: "Loki", type: "loki", isDefault: false },
          { id: 3, name: "InfluxDB", type: "influxdb", isDefault: false },
        ];
      if (bare === "/api/alertmanager/grafana/api/v2/alerts")
        return [
          {
            labels: { alertname: "UPS on battery", severity: "warning", grafana_folder: "Power" },
            status: { state: "active", silencedBy: [], inhibitedBy: [] },
            startsAt: iso(now - 6 * MIN),
          },
        ];
      return undefined;
    case "healthchecks": {
      // The certificate renewal is late, in its grace time.
      const checks = [
        ["Nightly backup", "up"],
        ["Photo sync", "up"],
        ["Certificate renewal", "grace"],
        ["Offsite copy", "up"],
        ["Database dump", "up"],
        ["Docker image prune", "up"],
        ["Media library scan", "up"],
        ["Old cron", "paused"],
      ];
      if (bare === "/api/v3/checks/")
        return {
          checks: checks.map(([name, status], i) => ({
            name,
            slug: name.toLowerCase().replaceAll(" ", "-"),
            tags: "",
            grace: 3600,
            n_pings: 120 + i,
            status,
            started: false,
            last_ping: status === "paused" ? null : iso(now - (status === "grace" ? 25 * HOUR : (i + 1) * 7 * MIN)),
            timeout: 86400,
            unique_key: `fake${i}`,
          })),
        };
      return undefined;
    }
    case "gatus": {
      // The mail relay fails its check; Uptime Kuma's card says it's up.
      const endpoints = [
        ["Home", "Router"],
        ["Home", "Home Assistant"],
        ["Home", "NAS web UI"],
        ["Media", "Plex"],
        ["Media", "Jellyfin"],
        ["Services", "Mail relay"],
        ["Services", "Nextcloud"],
      ];
      if (bare === "/api/v1/endpoints/statuses")
        return endpoints.map(([group, name]) => {
          const success = name !== "Mail relay";
          return {
            name,
            group,
            key: `${group}_${name}`.toLowerCase().replaceAll(" ", "-"),
            results: [{ status: success ? 200 : 0, hostname: `${name.toLowerCase().replaceAll(" ", "-")}.lan`, duration: 41_000_000, success, timestamp: iso(now - MIN) }],
          };
        });
      return undefined;
    }
    case "autobrr": {
      // Three IRC networks in their channels; most days it sent something on.
      if (bare === "/api/config") return { version: "v1.93.0", commit: "3ee8a2f", date: "2026-12-16", auth_mode: "builtin" };
      if (bare === "/api/release/stats/activity") {
        const days = Number(query.get("days") ?? 7);
        const approved = [4, 2, 0, 5, 3, 6, 3];
        return {
          days,
          daily: Array.from({ length: days }, (_, i) => ({
            date: iso(now - (days - 1 - i) * DAY).slice(0, 10),
            matched_count: (approved[i % 7] ?? 0) + 1,
            push_approved_count: approved[i % 7] ?? 0,
            push_rejected_count: i % 3 === 0 ? 1 : 0,
            push_error_count: 0,
          })),
        };
      }
      if (bare === "/api/filters")
        return ["TV in 1080p", "TV in 2160p", "Films, remuxes", "Films in 1080p", "Anime", "Music, FLAC", "Audiobooks", "Old shows", "Documentaries"].map((name, i) => ({
          id: i + 1,
          name,
          enabled: i !== 7 && i !== 8,
          priority: 0,
          actions_count: 1,
          actions_enabled_count: 1,
        }));
      if (bare === "/api/irc")
        return [
          ["Rizon", "irc.rizon.net"],
          ["TorrentLeech", "irc.torrentleech.org"],
          ["PassThePopcorn", "irc.passthepopcorn.me"],
        ].map(([name, server], i) => ({
          id: i + 1,
          name,
          enabled: true,
          server,
          port: 6697,
          tls: true,
          connected: true,
          healthy: true,
          channels: [{ id: i + 1, enabled: true, name: "#announce", state: "Monitoring", monitoring: true }],
        }));
      return undefined;
    }
    case "kavita":
      if (bare === "/api/Server/server-info-slim") return { installId: "8f3a21c0", isDocker: true, kavitaVersion: "0.9.1.4" };
      if (bare === "/api/Stats/server/stats")
        return { chapterCount: 5204, volumeCount: 1386, seriesCount: 214, totalFiles: 5311, totalSize: 196_312_448_000, totalGenres: 38, totalTags: 112, totalPeople: 905, totalReadingTime: 0 };
      return undefined;
    case "mealie":
      // The household's recipes, and its group's categories and tags.
      if (bare === "/api/households/statistics") return { totalRecipes: 186, totalUsers: 4, totalCategories: 14, totalTags: 52, totalTools: 9 };
      return undefined;
    case "gotify":
      if (bare === "/version") return { version: "3.2.0", commit: "0000000", buildDate: "2026-12-04-20:41:00" };
      if (bare === "/message")
        return {
          paging: { size: 1, since: 412, limit: 1, next: "" },
          messages: [{ id: 412, appid: 1, message: "The nightly backup finished", title: "Backup", priority: 5, date: iso(now - 3 * HOUR) }],
        };
      if (bare === "/application") return ["Backup", "Watchtower", "Front door", "UPS"].map((name, i) => ({ id: i + 1, name, description: "", internal: false, image: "static/defaultapp.png", lastUsed: iso(now - (i + 3) * HOUR) }));
      if (bare === "/client") return ["Phone", "Laptop", "CtrlCenter"].map((name, i) => ({ id: i + 1, name, lastUsed: iso(now - i * MIN) }));
      return undefined;
    case "paperless":
      if (bare === "/api/statistics/") return { documents_total: 1248, documents_inbox: 3, inbox_tag: 1, inbox_tags: [1], character_count: 2_918_402, tag_count: 41, correspondent_count: 63, document_type_count: 12 };
      if (bare === "/api/documents/") return { count: 1248, next: null, previous: null, results: [{ id: 1301, added: iso(now - 5 * HOUR) }] };
      if (bare === "/api/tasks/")
        return {
          count: 1,
          next: null,
          previous: null,
          results: [{ id: 88, task_id: "6f1c0f5e-0000-4000-8000-000000000001", task_type: "consume_file", task_type_display: "Consume File", status: "failure", input_data: { filename: "scan-0412.pdf", mime_type: "application/pdf" }, acknowledged: false }],
        };
      if (bare === "/api/ui_settings/") return { user: { id: 3, username: "ctrlcenter" }, settings: { version: "3.6.3" }, permissions: ["view_document", "view_paperlesstask"] };
      return undefined;
    case "peanut":
      if (bare === "/api/v1/info") return { name: "peanut", version: "6.5.0", description: "A Tiny Dashboard for Network UPS Tools" };
      if (bare === "/api/v1/devices") {
        const ups = (id, model, status, charge, load, runtime) => ({
          "battery.charge": charge,
          "battery.runtime": runtime,
          "device.mfr": "Example",
          "device.model": model,
          "device.type": "ups",
          "ups.load": load,
          "ups.status": status,
          ...(query.get("meta") === "true" ? { "peanut.device_id": id, "peanut.server": "nut.home.lan:3493" } : {}),
        });
        return [ups("rack", "Rack 1500", "OB DISCHRG", 82, Math.round(34 * drift()), 1_620), ups("office", "Office 700", "OL RB", 100, Math.round(12 * drift()), 2_940)];
      }
      return undefined;
    case "navidrome":
      if (bare === "/rest/getScanStatus") return subsonic({ scanStatus: { scanning: false, count: 14_382, folderCount: 1_207, lastScan: iso(now - 46 * MIN), scanType: "quick", elapsedTime: 4_812_000_000 } });
      if (bare === "/rest/getNowPlaying")
        return subsonic({
          nowPlaying: {
            entry: [
              { id: "s1", title: "Clair de Lune", artist: "Claude Debussy", album: "Suite bergamasque", username: "someone", minutesAgo: 1, playerId: 1, playerName: "a player", state: "playing" },
              { id: "s2", title: "Gymnopédie No. 1", artist: "Erik Satie", album: "Gymnopédies", username: "someone-else", minutesAgo: 4, playerId: 2, playerName: "another player", state: "paused" },
            ],
          },
        });
      return undefined;
    case "freshrss": {
      const at = bare.replace("/api/greader.php/reader/api/0", "");
      const feeds = [58, 21, 0, 12, 9, 0, 27];
      const usec = String(Math.floor((now - 18 * MIN) / 1000)) + "000000";
      if (at === "/unread-count")
        return {
          max: feeds.reduce((a, b) => a + b, 0),
          unreadcounts: [...feeds.map((count, i) => ({ id: `feed/${i + 1}`, count, newestItemTimestampUsec: usec })), { id: "user/-/state/com.google/reading-list", count: feeds.reduce((a, b) => a + b, 0), newestItemTimestampUsec: usec }],
        };
      if (at === "/subscription/list") return { subscriptions: feeds.map((_, i) => ({ id: `feed/${i + 1}`, title: `Feed ${i + 1}`, url: `https://feed-${i + 1}.example/rss` })) };
      return undefined;
    }
    case "wud":
      if (bare === "/api/app") return { name: "wud", version: "9.12.0" };
      if (bare === "/api/containers")
        return [
          ["jellyfin", "10.10.0", "10.11.2"],
          ["paperless", "2.14.1", "2.15.0"],
          ["postgres", "17.2", "17.4"],
          ["mealie", "3.0.0", "3.0.0"],
          ["immich", "2.1.0", "2.1.0"],
          // One whose registry it couldn't ask.
          ["dashboard-of-the-week", "1.4.0", null],
          ...["traefik", "gotify", "vaultwarden", "homeassistant", "syncthing"].map((name) => [name, "latest", "latest"]),
        ].map(([name, tag, newest]) => ({
          id: name.padEnd(64, "0"),
          name,
          displayName: name,
          status: "running",
          watcher: "local",
          image: { name, tag: { value: tag, semver: tag !== "latest" } },
          ...(newest ? { result: { tag: newest } } : { error: { message: "Request failed with status code 429" } }),
          updateAvailable: Boolean(newest && newest !== tag),
          updateKind: newest && newest !== tag ? { kind: "tag", localValue: tag, remoteValue: newest, semverDiff: "minor" } : { kind: "unknown", localValue: null, remoteValue: null, semverDiff: null },
        }));
      return undefined;
    case "prowlarr":
      if (bare === "/api/v1/system/status") return { version: "1.30.2.4939" };
      if (bare === "/api/v1/indexer")
        return ["Linux ISOs", "Open Films", "Free Music", "Archive Books", "Podcasts", "Open Data", "Fonts", "Lectures", "Old Software"].map((name, i) => ({ id: i + 1, name, enable: i !== 8 }));
      if (bare === "/api/v1/indexerstatus") return [{ indexerId: 4, disabledTill: new Date(now + HOUR).toISOString() }];
      if (bare === "/api/v1/health") return [{ source: "IndexerStatusCheck", type: "warning", message: "Indexers unavailable due to failures: Archive Books" }];
      return undefined;
    case "transmission": {
      // Transmission 4.1's JSON-RPC 2.0 (RPC 6.0.0), and the RPC before it,
      // which 4.x still takes.
      const stats = { active: 4, paused: 2, total: 11, down: Math.round(6.2 * 1024 ** 2 * drift()), up: Math.round(820 * 1024 * drift(2)) };
      if (bare === "/transmission/rpc" && json?.jsonrpc === "2.0" && json.method === "session_stats")
        return {
          jsonrpc: "2.0",
          id: json.id,
          result: {
            active_torrent_count: stats.active,
            paused_torrent_count: stats.paused,
            torrent_count: stats.total,
            download_speed: stats.down,
            upload_speed: stats.up,
          },
        };
      if (bare === "/transmission/rpc" && json?.method === "session-stats")
        return {
          result: "success",
          arguments: {
            activeTorrentCount: stats.active,
            pausedTorrentCount: stats.paused,
            torrentCount: stats.total,
            downloadSpeed: stats.down,
            uploadSpeed: stats.up,
          },
        };
      return undefined;
    }
    case "deluge":
      if (bare === "/json" && json?.method === "web.update_ui")
        return {
          id: json.id,
          error: null,
          result: {
            connected: true,
            stats: { download_rate: Math.round(3.1 * 1024 ** 2 * drift()), upload_rate: Math.round(410 * 1024 * drift(1)) },
            torrents: Object.fromEntries(
              [
                ["debian-13.2.0-amd64-netinst.iso", "Downloading"],
                ["Night of the Living Dead (1968)", "Downloading"],
                ["ubuntu-26.04-desktop-amd64.iso", "Seeding"],
                ["The Cabinet of Dr. Caligari (1920)", "Seeding"],
                ["openSUSE-Tumbleweed-NET-x86_64.iso", "Seeding"],
                ["archlinux-2026.12.01-x86_64.iso", "Paused"],
                ["Metropolis (1927)", "Error", "Failed to move download folder: No such file or directory"],
              ].flatMap(([name, state, message = "OK"], i) => {
                const [keys, { state: only }] = json.params;
                return !only || only.includes(state) ? [[`hash${i}`, Object.fromEntries(Object.entries({ name, state, message }).filter(([k]) => keys.includes(k)))]] : [];
              })
            ),
          },
        };
      return undefined;
    case "glances":
      // Glances 5's API (version 5), whose lists come wrapped in `data`.
      if (bare === "/api/5/quicklook") return { cpu: 23.4 * drift(), mem: 61.8, swap: 4.1 };
      if (bare === "/api/5/load") return { min1: 0.82, min5: 0.71, min15: 0.66, cpucore: 8 };
      if (bare === "/api/5/fs")
        return {
          _key: "mnt_point",
          data: [
            { mnt_point: "/", percent: 41.2 },
            { mnt_point: "/mnt/media", percent: 87.5 },
          ],
        };
      return undefined;
    case "scrutiny":
      if (bare === "/api/summary")
        return {
          success: true,
          data: {
            summary: Object.fromEntries(
              // sdd fails Scrutiny's thresholds; sde was passed by override
              // (flag 8), which is no failure; sdg is archived.
              ["sda", "sdb", "sdc", "sdd", "sde", "sdf", "sdg"].map((name, i) => [
                `0x5000c500${i}`,
                {
                  device: { device_name: name, device_status: i === 3 ? 2 : i === 4 ? 8 : 0, archived: i === 6 },
                  smart: { temp: 33 + i * 2 },
                },
              ])
            ),
          },
        };
      return undefined;
    case "speedtest":
      if (bare === "/api/v1/results/latest")
        return { data: { id: 812, ping: 11.4, download_bits: 912_400_000, upload_bits: 41_200_000, status: "completed", healthy: true, created_at: iso(now - 40 * MIN) } };
      return undefined;
    case "audiobookshelf":
      if (bare === "/api/libraries") return { libraries: [{ id: "l1", name: "Audiobooks" }, { id: "l2", name: "Podcasts" }] };
      if (bare === "/api/users/online") return { usersOnline: [{ id: "u1" }, { id: "u2" }], openSessions: [{ id: "s1", userId: "u1", mediaType: "book", displayTitle: "The Time Machine", displayAuthor: "H. G. Wells" }] };
      return undefined;
  }
  return undefined;
}

// What the Subsonic API puts round every answer.
const subsonic = (body, status = "ok") => ({ "subsonic-response": { status, version: "1.16.1", type: "navidrome", serverVersion: "0.66.0 (759695ae)", openSubsonic: true, ...body } });

// A lite service's request: its sign-in, its credentials, then its body.
function liteService(service, req, res, bare, now) {
  const h = req.headers;
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    let json = null;
    try {
      json = raw ? JSON.parse(raw) : null;
    } catch {
      // Not JSON: answered as a request without a body.
    }
    // Sign-ins.
    if (service === "pihole" && bare === "/api/auth" && req.method === "DELETE") {
      res.writeHead(h["x-ftl-sid"] === PIHOLE_SID ? 204 : 401);
      return res.end();
    }
    if (service === "pihole" && bare === "/api/auth") {
      const valid = json?.password === FAKE_KEY;
      return send(res, valid ? 200 : 401, { session: { valid, sid: valid ? PIHOLE_SID : null, validity: 1800 } });
    }
    if (service === "beszel" && bare === "/api/collections/users/auth-with-password") {
      if (json?.identity !== FAKE_USER || json?.password !== FAKE_PASSWORD) return send(res, 400, { message: "Failed to authenticate." });
      return send(res, 200, { token: BESZEL_TOKEN, record: {} });
    }
    if (service === "deluge" && bare === "/json" && json?.method === "auth.login") {
      const ok = json.params?.[0] === FAKE_KEY;
      return send(res, 200, { id: json.id, error: null, result: ok }, ok ? { "set-cookie": "_session_id=fake-deluge; Path=/json" } : {});
    }
    if (service === "freshrss" && bare === "/api/greader.php/accounts/ClientLogin") {
      const form = new URLSearchParams(raw);
      if (form.get("Email") !== FAKE_USER || form.get("Passwd") !== FAKE_PASSWORD) return send(res, 401, "Unauthorized!");
      return send(res, 200, `SID=${FRESHRSS_TOKEN}\nLSID=null\nAuth=${FRESHRSS_TOKEN}\n`);
    }
    // Navidrome's sign-in comes in each request's form, and a wrong one is a
    // 200 too.
    if (service === "navidrome") {
      const form = new URLSearchParams(raw);
      if (form.get("u") !== FAKE_USER || form.get("p") !== FAKE_PASSWORD) return send(res, 200, subsonic({ error: { code: 40, message: "Wrong username or password" } }, "failed"));
    }
    const query = new URL(req.url ?? "/", "http://x").searchParams;
    // Technitium answers a wrong token with 200, as it does (#1131).
    if (service === "technitium" && query.get("token") !== FAKE_KEY) {
      return send(res, 200, { status: "invalid-token", errorMessage: "Invalid token or session expired." });
    }
    if (service === "transmission" && h["x-transmission-session-id"] !== TRANSMISSION_SESSION) {
      return send(res, 409, "<h1>409: Conflict</h1>", { "x-transmission-session-id": TRANSMISSION_SESSION, "x-transmission-rpc-version": "6.0.1" });
    }
    const ok = {
      pihole: h["x-ftl-sid"] === PIHOLE_SID,
      beszel: h.authorization === BESZEL_TOKEN,
      immich: h["x-api-key"] === FAKE_KEY,
      lidarr: h["x-api-key"] === FAKE_KEY,
      prowlarr: h["x-api-key"] === FAKE_KEY,
      transmission: basicOk(h),
      deluge: /(?:^|;\s*)_session_id=fake-deluge/.test(h.cookie ?? ""),
      glances: true,
      scrutiny: true,
      speedtest: h.authorization === `Bearer ${FAKE_KEY}`,
      audiobookshelf: h.authorization === `Bearer ${FAKE_KEY}`,
      sabnzbd: query.get("apikey") === FAKE_KEY,
      nzbget: basicOk(h),
      bazarr: h["x-api-key"] === FAKE_KEY,
      komga: h["x-api-key"] === FAKE_KEY,
      tdarr: true,
      syncthing: h["x-api-key"] === FAKE_KEY,
      netdata: true,
      technitium: true,
      changedetection: h["x-api-key"] === FAKE_KEY,
      traefik: true,
      caddy: true,
      nodeexporter: true,
      nextcloud: basicOk(h),
      emby: h["x-emby-token"] === FAKE_KEY,
      prometheus: true,
      grafana: h.authorization === `Bearer ${FAKE_KEY}`,
      healthchecks: h["x-api-key"] === FAKE_KEY,
      gatus: true,
      kavita: h["x-api-key"] === FAKE_KEY,
      autobrr: h["x-api-token"] === FAKE_KEY,
      mealie: h.authorization === `Bearer ${FAKE_KEY}`,
      gotify: h["x-gotify-key"] === FAKE_KEY,
      wud: basicOk(h),
      paperless: h.authorization === `Token ${FAKE_KEY}`,
      freshrss: h.authorization === `GoogleLogin auth=${FRESHRSS_TOKEN}`,
      navidrome: true,
      peanut: basicOk(h),
    }[service];
    if (!ok) return send(res, 401, { error: "Unauthorized" });
    const body = liteBody(service, bare, json, now, query);
    if (body === undefined) return send(res, 404, { error: "Not found" });
    send(res, 200, body);
  });
}

const LITE_SERVICES = new Set([
  "pihole",
  "beszel",
  "immich",
  "lidarr",
  "prowlarr",
  "transmission",
  "deluge",
  "glances",
  "scrutiny",
  "speedtest",
  "audiobookshelf",
  "sabnzbd",
  "nzbget",
  "bazarr",
  "komga",
  "tdarr",
  "syncthing",
  "netdata",
  "technitium",
  "changedetection",
  "traefik",
  "caddy",
  "nodeexporter",
  "nextcloud",
  "emby",
  "prometheus",
  "grafana",
  "healthchecks",
  "gatus",
  "kavita",
  "autobrr",
  "mealie",
  "gotify",
  "wud",
  "paperless",
  "freshrss",
  "navidrome",
  "peanut",
]);

// --- The server ---

function send(res, status, body, headers = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json",
    ...headers,
  });
  res.end(text);
}

// --- Home Assistant (#651): its REST API and its WebSocket API ---

// A home with something to say: an automation that failed to set up (a
// repair at error, and the automation unavailable), a warning repair, an
// automation's notification and Home Assistant's own, a Sonos that keeps
// retrying, a few entities unavailable or unknown, low batteries and
// updates waiting. Built as Home Assistant 2026.12 answers (what it
// answered is in lib/services/checked/homeassistant.json).
const HA_VERSION = "2026.12.2";

function haEntity(entity_id, state, attributes = {}, changedAgo = 3 * HOUR) {
  return { entity_id, state, attributes, changed: changedAgo };
}

const HA_ROOMS = ["Kitchen", "Living room", "Hallway", "Bedroom", "Office", "Bathroom", "Garage", "Laundry room", "Porch"];
const HA_ENTITIES = [
  ...HA_ROOMS.flatMap((room, i) => [
    haEntity(`light.${slug(room).replace(/-/g, "_")}_ceiling`, i % 3 === 0 ? "on" : "off", { friendly_name: `${room} ceiling` }),
    haEntity(`light.${slug(room).replace(/-/g, "_")}_lamp`, i % 4 === 1 ? "on" : "off", { friendly_name: `${room} lamp` }),
    haEntity(`sensor.${slug(room).replace(/-/g, "_")}_temperature`, (19.5 + (i % 5) * 0.7).toFixed(1), { friendly_name: `${room} temperature`, device_class: "temperature", unit_of_measurement: "°C" }),
    haEntity(`sensor.${slug(room).replace(/-/g, "_")}_humidity`, String(41 + ((i * 7) % 20)), { friendly_name: `${room} humidity`, device_class: "humidity", unit_of_measurement: "%" }),
    haEntity(`binary_sensor.${slug(room).replace(/-/g, "_")}_motion`, i % 5 === 2 ? "on" : "off", { friendly_name: `${room} motion`, device_class: "motion" }),
  ]),
  ...Array.from({ length: 64 }, (_, i) => haEntity(`sensor.energy_meter_${i + 1}`, String(120 + ((i * 37) % 900)), { friendly_name: `Energy meter ${i + 1}`, device_class: "power", unit_of_measurement: "W" })),
  ...["Coffee machine", "Dehumidifier", "Christmas lights", "Office heater", "Garden pump", "Router PoE"].map((n, i) =>
    haEntity(`switch.${slug(n).replace(/-/g, "_")}`, i % 2 === 0 ? "on" : "off", { friendly_name: n })
  ),
  ...[
    ["Porch light at sunset", "on"],
    ["Lights off at bedtime", "on"],
    ["Leak alert", "on"],
    ["Heating schedule", "on"],
    ["Vacation mode", "off"],
    ["Notify when the washer finishes", "on"],
    ["Hallway night light", "on"],
    ["Garage door left open", "on"],
    ["Morning blinds", "unavailable"],
    ["Away mode", "off"],
    ["Doorbell to speakers", "on"],
    ["Bin day reminder", "on"],
  ].map(([n, state]) => haEntity(`automation.${slug(n).replace(/-/g, "_")}`, state, { friendly_name: n, ...(state === "unavailable" ? {} : { last_triggered: null }) }, state === "unavailable" ? 2 * DAY : 5 * HOUR)),
  ...["Movie night", "Good morning", "Dinner"].map((n) => haEntity(`scene.${slug(n).replace(/-/g, "_")}`, "unknown", { friendly_name: n })),
  ...["Restart router", "Identify hub"].map((n) => haEntity(`button.${slug(n).replace(/-/g, "_")}`, "unknown", { friendly_name: n })),
  haEntity("media_player.kitchen_speaker", "idle", { friendly_name: "Kitchen speaker" }),
  haEntity("media_player.living_room_tv", "unavailable", { friendly_name: "Living room TV" }, 26 * HOUR),
  haEntity("binary_sensor.garage_door_tilt", "unavailable", { friendly_name: "Garage door tilt sensor", device_class: "garage_door" }, 3 * DAY),
  haEntity("sensor.garden_soil_moisture", "unavailable", { friendly_name: "Garden soil moisture", unit_of_measurement: "%" }, 9 * HOUR),
  haEntity("sensor.upstairs_bathroom_extractor_fan_humidity", "unavailable", { friendly_name: "Upstairs bathroom extractor fan humidity sensor by the skylight" }, 40 * MIN),
  haEntity("sensor.washing_machine_remaining", "unknown", { friendly_name: "Washing machine program remaining" }, 2 * HOUR),
  haEntity("sensor.backup_last_successful_automatic_backup", "unknown", { friendly_name: "Backup Last successful automatic backup", device_class: "timestamp" }, 2 * DAY),
  haEntity("sensor.front_door_lock_battery", "14", { friendly_name: "Front door lock battery", device_class: "battery", unit_of_measurement: "%" }),
  haEntity("sensor.hallway_motion_battery", "8", { friendly_name: "Hallway motion sensor battery", device_class: "battery", unit_of_measurement: "%" }),
  haEntity("sensor.kitchen_leak_battery", "71", { friendly_name: "Kitchen leak sensor battery", device_class: "battery", unit_of_measurement: "%" }),
  haEntity("binary_sensor.garden_gate_battery", "on", { friendly_name: "Garden gate sensor battery", device_class: "battery" }),
  haEntity("lock.front_door", "locked", { friendly_name: "Front door" }),
  haEntity("binary_sensor.back_door", "on", { friendly_name: "Back door", device_class: "door" }, 12 * MIN),
  haEntity("binary_sensor.laundry_leak", "off", { friendly_name: "Laundry leak", device_class: "moisture" }, 9 * HOUR),
  haEntity("sensor.outside_temperature", "3.8461", { friendly_name: "Outside temperature", device_class: "temperature", unit_of_measurement: "°C", state_class: "measurement" }),
  haEntity("sensor.next_bin_day", "bins", { friendly_name: "Next bin day", device_class: "timestamp" }),
  haEntity("climate.living_room", "heat", { friendly_name: "Living room thermostat", current_temperature: 20.5, temperature: 21 }),
  haEntity("person.alex", "home", { friendly_name: "Alex" }),
  haEntity("person.sam", "not_home", { friendly_name: "Sam" }),
  haEntity("sun.sun", "below_horizon", { friendly_name: "Sun" }),
  haEntity("zone.home", "2", { friendly_name: "Home" }),
  haEntity("weather.forecast_home", "cloudy", { friendly_name: "Forecast Home" }),
  ...[
    ["Home Assistant Core Update", "Home Assistant Core", "2026.12.2", "2026.12.3", "on"],
    ["Home Assistant Operating System Update", "Home Assistant Operating System", "17.0", "17.0", "off"],
    ["Zigbee2MQTT Update", "Zigbee2MQTT", "2.7.1", "2.8.0", "on"],
    ["Hallway motion sensor Firmware", "Aqara Motion Sensor P1", "0x0000001e", "0x00000023", "on"],
    ["ESPHome Update", "ESPHome", "2026.12.0", "2026.12.0", "off"],
  ].map(([n, title, installed, latest, state]) =>
    haEntity(`update.${slug(n).replace(/-/g, "_")}`, state, { friendly_name: n, title, installed_version: installed, latest_version: latest, in_progress: false, skipped_version: null })
  ),
];

function homeAssistantStates(now) {
  return HA_ENTITIES.map((e) => ({
    entity_id: e.entity_id,
    // The bins go out at seven tomorrow.
    state: e.state === "bins" ? new Date(Math.ceil(now / DAY) * DAY + 13 * HOUR).toISOString().replace(".000Z", "+00:00") : e.state,
    attributes: e.attributes,
    last_changed: iso(now - e.changed),
    last_updated: iso(now - e.changed),
  }));
}

const HA_REPAIRS = [
  {
    domain: "automation",
    issue_id: "automation.morning_blinds_validation_failed_actions",
    translation_key: "validation_failed_actions",
    translation_placeholders: { name: "Morning blinds", entity_id: "automation.morning_blinds", error: "Unknown action 'cover.open'", edit: "/config/automation/edit/1" },
    severity: "error",
    ago: 2 * DAY,
  },
  { domain: "homeassistant", issue_id: "country_not_configured", translation_key: "country_not_configured", translation_placeholders: null, severity: "warning", ago: 6 * DAY },
  // Ignored in Home Assistant: not listed.
  { domain: "hue", issue_id: "hue_bridge_v1", translation_key: "deprecated_bridge", translation_placeholders: null, severity: "warning", ago: 30 * DAY, ignored: true },
];

const HA_TEXTS = {
  "component.automation.issues.validation_failed_actions.title": "Automation {name} failed to set up",
  "component.homeassistant.issues.country_not_configured.title": "The country has not been configured",
  "component.automation.title": "Automation",
  "component.homeassistant.title": "Home Assistant Core Integration",
  "component.sonos.title": "Sonos",
  "component.binary_sensor.title": "Binary sensor",
  "component.media_player.title": "Media player",
};

const HA_ENTRIES = [
  ...["met", "sun", "zha", "mqtt", "esphome", "hue", "google_translate", "radio_browser", "shopping_list", "backup", "mobile_app", "cast", "ring", "tplink", "unifi"].map((domain, i) => ({
    entry_id: `fake${String(i).padStart(4, "0")}`,
    domain,
    title: domain === "met" ? "Home" : domain.replace(/_/g, " "),
    state: "loaded",
    reason: null,
    disabled_by: null,
  })),
  { entry_id: "fakesonos", domain: "sonos", title: "Living room", state: "setup_retry", reason: "Unable to connect to 192.168.1.40", disabled_by: null },
  // Turned off by its user: not counted.
  { entry_id: "fakeoff", domain: "plex", title: "Plex", state: "not_loaded", reason: null, disabled_by: "user" },
];

export function homeAssistantSocketReply(type, msg, now = Date.now()) {
  if (type === "repairs/list_issues") {
    return {
      issues: HA_REPAIRS.map((r) => ({
        breaks_in_ha_version: null,
        created: iso(now - r.ago),
        dismissed_version: r.ignored ? "2026.11.0" : null,
        ignored: r.ignored === true,
        domain: r.domain,
        is_fixable: false,
        issue_domain: null,
        issue_id: r.issue_id,
        learn_more_url: null,
        severity: r.severity,
        translation_key: r.translation_key,
        translation_placeholders: r.translation_placeholders,
      })),
    };
  }
  if (type === "persistent_notification/get") {
    return [
      {
        notification_id: "laundry_leak",
        title: "Water leak in the laundry room",
        message: "The **laundry leak sensor** reported water at 07:42. Check under the [washing machine](/lovelace/laundry).",
        created_at: iso(now - 47 * MIN),
      },
      {
        notification_id: "http-login",
        title: "Login attempt failed",
        message: "Login attempt or request with invalid authentication from 192.0.2.50 (192.0.2.50). See the log for details.",
        created_at: iso(now - 5 * HOUR),
      },
    ];
  }
  // The decimals it shows a figure with (#1233).
  if (type === "config/entity_registry/list_for_display") return { entity_categories: { 0: "config", 1: "diagnostic" }, entities: [{ ei: "sensor.outside_temperature", pl: "demo", lb: [], dp: 1 }] };
  if (type === "config_entries/get") return HA_ENTRIES.map((e) => ({ ...e, source: "user", supports_options: false }));
  if (type === "frontend/get_translations") {
    // Those of the integrations asked about, or of every one loaded.
    const domains = Array.isArray(msg.integration) ? msg.integration : null;
    const kind = msg.category === "title" ? ".title" : ".issues.";
    return {
      resources: Object.fromEntries(
        Object.entries(HA_TEXTS).filter(([k]) => k.includes(kind) && (!domains || domains.some((d) => k.startsWith(`component.${d}${kind}`))))
      ),
    };
  }
  return undefined;
}

function homeAssistant(req, res, bare, now) {
  if (req.headers.authorization !== `Bearer ${FAKE_KEY}`) return send(res, 401, "401: Unauthorized");
  if (bare === "/api/config") {
    return send(res, 200, { location_name: "Maple Street", version: HA_VERSION, state: "RUNNING", recovery_mode: false, safe_mode: false, time_zone: "Europe/Amsterdam", unit_system: { temperature: "°C" }, components: ["api", "automation", "repairs"] });
  }
  if (bare === "/api/states") return send(res, 200, homeAssistantStates(now));
  if (bare === "/api/") return send(res, 200, { message: "API running." });
  return send(res, 404, "404: Not Found");
}

// One session at /homeassistant/api/websocket: it asks for the token, then
// answers each command by its id.
export function homeAssistantSocket(req, socket) {
  let signedIn = false;
  const ws = acceptWebSocket(req, socket, (text, ws) => {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (msg.type === "auth") {
      signedIn = msg.access_token === FAKE_KEY;
      ws.send(JSON.stringify(signedIn ? { type: "auth_ok", ha_version: HA_VERSION } : { type: "auth_invalid", message: "Invalid access token or password" }));
      if (!signedIn) ws.close();
      return;
    }
    if (!signedIn) return;
    const result = homeAssistantSocketReply(msg.type, msg);
    ws.send(
      JSON.stringify(
        result === undefined
          ? { id: msg.id, type: "result", success: false, error: { code: "unknown_command", message: "Unknown command." } }
          : { id: msg.id, type: "result", success: true, result }
      )
    );
  });
  // Home Assistant speaks first.
  ws?.send(JSON.stringify({ type: "auth_required", ha_version: HA_VERSION }));
}

// --- Gluetun's control server (/v1) ---

// Where the sample VPN comes out: an address from a range kept for
// documentation, as every address here is.
const VPN_EXIT = "203.0.113.42";

function gluetun(path) {
  if (path === "/v1/vpn/status") return { status: "running" };
  if (path === "/v1/publicip/ip")
    return { public_ip: VPN_EXIT, region: "North Holland", country: "Netherlands", city: "Amsterdam", organization: "Example VPN" };
  if (path === "/v1/portforward") return { port: 51413 };
  return undefined;
}

// --- Unraid's API (/graphql, #1133) ---
//
// Built from Unraid's published API schema (unraid/api's
// api/generated-schema.graphql) and its documentation, not from a running
// Unraid: scripts/check-unraid-schema.mjs runs each document the client
// sends against that schema over this sample, and fails when an answer here
// isn't one Unraid could give. One server, Tower: two parity disks, six data
// disks and a cache pool of two, a parity check two thirds through, a disk
// with read errors, a hot one and one spun down; its containers, one
// stopped with an error; three VMs; unread notifications of each kind.

// What every id Unraid gives starts with: its own, a sha256.
const UNRAID_SERVER = crypto.createHash("sha256").update("fake-unraid-tower").digest("hex");
const unraidId = (id) => `${UNRAID_SERVER}:${id}`;
// A disk's size in 1024-byte blocks, and its file system's in thousands of
// bytes, as Unraid gives them.
const kib = (tb) => Math.round((tb * 1e12) / 1024);
const fsKb = (tb) => Math.round(tb * 1e9 * 0.9999);

function unraidDisk(idx, name, device, serial, tb, type, { temp = null, spinning = true, ssd = false, errors = 0, used = null, fs = "xfs" } = {}) {
  // A parity disk has no file system, and a pool's other devices report
  // none of their own: its first holds the pool's.
  const fsSize = used === null ? null : fsKb(tb);
  const fsUsed = fsSize === null ? null : Math.round(fsSize * used);
  return {
    id: unraidId(serial),
    idx,
    name,
    device,
    type,
    status: "DISK_OK",
    temp,
    isSpinning: spinning,
    rotational: !ssd,
    numErrors: errors,
    size: kib(tb),
    fsSize,
    fsFree: fsSize === null ? null : fsSize - fsUsed,
    fsUsed,
    fsType: fsSize === null ? null : fs,
  };
}

const UNRAID_PARITIES = [
  unraidDisk(0, "parity", "sdb", "ST18000NM000J-2TV103_ZR51A2B3", 18, "PARITY", { temp: 34 }),
  unraidDisk(29, "parity2", "sdc", "ST18000NM000J-2TV103_ZR51C4D5", 18, "PARITY", { temp: 33 }),
];
const UNRAID_DATA = [
  unraidDisk(1, "disk1", "sdd", "ST18000NM000J-2TV103_ZR52E6F7", 18, "DATA", { temp: 36, used: 0.82 }),
  unraidDisk(2, "disk2", "sde", "WDC_WD140EDGZ-11B1PA0_9LJ0K2M4", 14, "DATA", { temp: 51, used: 0.91 }),
  unraidDisk(3, "disk3", "sdf", "WDC_WD140EDGZ-11B1PA0_9LJ0N6P8", 14, "DATA", { temp: 38, used: 0.64 }),
  unraidDisk(4, "disk4", "sdg", "WDC_WD80EFZZ-68BTXN0_WD-CA1B2C3D", 8, "DATA", { temp: 41, used: 0.77, errors: 12 }),
  unraidDisk(5, "disk5", "sdh", "WDC_WD80EFZZ-68BTXN0_WD-CA4E5F6G", 8, "DATA", { spinning: false, used: 0.45 }),
  unraidDisk(6, "disk6", "sdi", "ST12000VN0008-2YS101_ZRT0H7J9", 12, "DATA", { temp: 35, used: 0.22 }),
];
const UNRAID_CACHES = [
  unraidDisk(30, "cache", "nvme0n1", "Samsung_SSD_980_PRO_1TB_S5GXNF0R123456", 1, "CACHE", { temp: 44, ssd: true, used: 0.58, fs: "btrfs" }),
  unraidDisk(31, "cache2", "nvme1n1", "Samsung_SSD_980_PRO_1TB_S5GXNF0R654321", 1, "CACHE", { temp: 46, ssd: true }),
];
const unraidSum = (key) => String(UNRAID_DATA.reduce((n, d) => n + (d[key] ?? 0), 0));

// Name, image, state, status, started with the array, an update waiting.
const UNRAID_CONTAINERS = [
  ["nextcloud", "lscr.io/linuxserver/nextcloud:latest", "RUNNING", "Up 3 days", true, false],
  ["mariadb", "lscr.io/linuxserver/mariadb:latest", "RUNNING", "Up 3 days", true, false],
  ["swag", "lscr.io/linuxserver/swag:latest", "RUNNING", "Up 3 days (healthy)", true, false],
  ["vaultwarden", "vaultwarden/server:latest", "RUNNING", "Up 3 days (healthy)", true, true],
  ["paperless-ngx", "ghcr.io/paperless-ngx/paperless-ngx:latest", "RUNNING", "Up 3 days (healthy)", true, false],
  ["redis", "redis:7-alpine", "RUNNING", "Up 3 days", true, false],
  ["syncthing", "lscr.io/linuxserver/syncthing:latest", "RUNNING", "Up 26 hours", true, true],
  ["frigate", "ghcr.io/blakeblackshear/frigate:stable", "RUNNING", "Up 5 hours (healthy)", true, false],
  ["duplicati", "lscr.io/linuxserver/duplicati:latest", "EXITED", "Exited (0) 6 hours ago", false, false],
  ["minecraft-server-for-the-cousins-and-their-friends", "itzg/minecraft-server:latest", "EXITED", "Exited (137) 2 days ago", true, false],
];
const unraidContainerId = (name) => unraidId(crypto.createHash("sha256").update(`unraid${name}`).digest("hex"));

const UNRAID_VMS = [
  ["Windows 11", "RUNNING"],
  ["Home Assistant OS", "RUNNING"],
  ["Ubuntu Server 24.04", "SHUTOFF"],
];
const vmUuid = (name) => crypto.createHash("md5").update(name).digest("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

// Newest first: importance, minutes ago, event, subject, description.
const UNRAID_NOTICES = [
  ["ALERT", 35, "Unraid Disk 4 error", "Alert [TOWER] - Disk 4 has read errors", "WDC_WD80EFZZ-68BTXN0_WD-CA1B2C3D (sdg)"],
  ["WARNING", 50, "Unraid Disk 2 temperature", "Warning [TOWER] - Disk 2 is hot (51 C)", "WDC_WD140EDGZ-11B1PA0_9LJ0K2M4 (sde)"],
  ["INFO", 9 * 60, "Unraid Parity check", "Notice [TOWER] - Parity check started", "Size: 18.0 TB"],
  ["WARNING", 26 * 60, "Unraid Disk 2 disk utilization", "Warning [TOWER] - Disk 2 is high on usage (91%)", "WDC_WD140EDGZ-11B1PA0_9LJ0K2M4 (sde)"],
  ["INFO", 30 * 60, "Unraid Status", "Notice [TOWER] - array health report [PASS]", "Array has 8 disks (including parity disks)"],
  ["INFO", 3 * 24 * 60, "Community Applications", "Notice [TOWER] - 2 plugin updates available", "Open the Plugins page to update them"],
];

// The whole of what the sample Unraid answers from: each field as the
// schema names and nests it, and a function where the field takes
// arguments (graphql-js calls it with them, as unraidAnswer does). The
// Docker fields are the query's and the mutations' at once.
export function unraidRoot(actions = actionState(), now = Date.now()) {
  const container = ([name, image, state, status, autoStart, update]) => {
    const id = unraidContainerId(name);
    const acted = actions.unraid.get(id);
    return { id, names: [`/${name}`], image, state: acted?.state ?? state, status: acted?.status ?? status, autoStart, isUpdateAvailable: update };
  };
  const act = (state, status) => ({ id }) => {
    // The server's own prefix is optional on the way in.
    const full = id.includes(":") ? id : unraidId(id);
    const row = UNRAID_CONTAINERS.find(([name]) => unraidContainerId(name) === full);
    if (!row) throw new Error(`No such container: ${id}`);
    actions.unraid.set(full, { state, status });
    return container(row);
  };
  const notices = UNRAID_NOTICES.map(([importance, ago, title, subject, description], i) => ({
    // Its file's name, as Unraid's ids are: the same at every reading, as
    // the alert that pairs a warning with its clearing needs (#1133).
    id: unraidId(`${title.replace(/\W+/g, "_")}_${i}.notify`),
    title,
    subject,
    description,
    importance,
    type: "UNREAD",
    timestamp: iso(now - ago * MIN),
  }));
  const unread = (importance) => notices.filter((n) => n.importance === importance).length;
  return {
    array: {
      state: "STARTED",
      capacity: {
        kilobytes: { free: unraidSum("fsFree"), used: unraidSum("fsUsed"), total: unraidSum("fsSize") },
        disks: { free: String(28 - UNRAID_DATA.length), used: String(UNRAID_DATA.length), total: "28" },
      },
      // 63% of 18 TB at 187 MB/s takes 16.8 hours.
      parityCheckStatus: { status: "RUNNING", progress: 63, date: iso(now - 16.8 * HOUR), duration: Math.round(16.8 * 3600), speed: "187" },
      parities: UNRAID_PARITIES,
      disks: UNRAID_DATA,
      caches: UNRAID_CACHES,
    },
    vars: { sbSyncErrs: 0, mdResyncAction: "check P Q" },
    docker: {
      containers: () => UNRAID_CONTAINERS.map(container),
      start: act("RUNNING", "Up Less than a second"),
      stop: act("EXITED", "Exited (0) Less than a second ago"),
      restart: act("RUNNING", "Up Less than a second"),
    },
    notifications: {
      overview: {
        unread: { info: unread("INFO"), warning: unread("WARNING"), alert: unread("ALERT"), total: notices.length },
        archive: { info: 112, warning: 9, alert: 2, total: 123 },
      },
      // As Unraid lists them: the page of the latest first, then those of
      // the importance asked for.
      list: ({ filter }) =>
        notices
          .filter((n) => n.type === filter.type)
          .slice(filter.offset, filter.offset + filter.limit)
          .filter((n) => !filter.importance || n.importance === filter.importance),
    },
    vms: { domains: UNRAID_VMS.map(([name, state]) => ({ id: unraidId(vmUuid(name)), name, state })) },
    info: {
      os: { hostname: "Tower", uptime: iso(now - 23 * DAY - 4 * HOUR) },
      versions: { core: { unraid: "7.2.2" } },
      cpu: { brand: "Intel Core i5-12600K", cores: 10, threads: 16 },
    },
    metrics: {
      // drift(), at `now`: the same reading for the same moment.
      cpu: { percentTotal: Math.round(17 * (1 + 0.4 * Math.sin(now / 9_000 + 1)) * 10) / 10 },
      memory: { total: 64 * GB, percentTotal: 33.3 },
    },
  };
}

// The fields a selection asks for, from `value`: each under its alias, a
// function called with the field's arguments, a list item by item.
function selected(value, selectionSet, variables) {
  if (value === undefined || value === null) return null;
  if (!selectionSet) return value;
  if (Array.isArray(value)) return value.map((v) => selected(v, selectionSet, variables));
  const out = {};
  for (const field of selectionSet.selections) {
    if (field.kind !== "Field") continue;
    const args = Object.fromEntries((field.arguments ?? []).map((a) => [a.name.value, valueFromASTUntyped(a.value, variables)]));
    const raw = value[field.name.value];
    out[field.alias?.value ?? field.name.value] = selected(typeof raw === "function" ? raw(args) : raw, field.selectionSet, variables);
  }
  return out;
}

// --- Proxmox VE's API (/api2/json, #651) ---
//
// Built from Proxmox VE's API viewer schema: scripts/check-proxmox-schema.mjs
// checks each answer here against it (each property one the schema has, of
// its type, and every one it always gives), so the sample can't say what
// Proxmox VE couldn't. A cluster of three, homelab: guests of both kinds,
// two templates, storages of a node's own and shared, and last night's
// backup on pve2 failed. Its booleans are 1 and 0, as Proxmox VE's are.

export const PROXMOX_TOKEN = "ctrlcenter@pve!dashboard";
const PVE_NODES = [
  // name, CPUs, memory (GB), CPU in use, memory in use, uptime (days), version
  ["pve1", 16, 128, 0.18, 0.61, 41.2, "9.1.4"],
  ["pve2", 12, 64, 0.31, 0.74, 41.2, "9.1.4"],
  ["pve3", 8, 32, 0.07, 0.38, 6.4, "9.0.11"],
];
// vmid, kind, name, node, running, CPUs, memory (GB), CPU in use, memory in use, uptime (days), HA
const PVE_GUESTS = [
  [100, "qemu", "home-assistant", "pve1", true, 2, 4, 0.06, 0.71, 12.3, "started"],
  [101, "qemu", "opnsense", "pve1", true, 2, 4, 0.04, 0.42, 41.1, null],
  [102, "qemu", "docker-host", "pve1", true, 6, 24, 0.22, 0.83, 12.3, null],
  [103, "qemu", "truenas-backup", "pve2", true, 4, 16, 0.03, 0.9, 30.6, null],
  [104, "qemu", "windows-11", "pve1", false, 8, 16, 0, 0, 0, null],
  [105, "qemu", "k3s-server-1", "pve1", true, 2, 4, 0.11, 0.66, 9.8, "started"],
  [106, "qemu", "k3s-server-2", "pve2", true, 2, 4, 0.09, 0.63, 9.8, "started"],
  [107, "qemu", "k3s-server-3", "pve3", true, 2, 4, 0.1, 0.65, 6.4, "started"],
  [108, "qemu", "gaming-vm-with-gpu-passthrough", "pve2", false, 8, 32, 0, 0, 0, null],
  [200, "lxc", "plex", "pve2", true, 4, 8, 0.27, 0.48, 30.6, null],
  [201, "lxc", "pihole", "pve1", true, 1, 1, 0.01, 0.22, 41.1, "started"],
  [202, "lxc", "nginx-proxy-manager", "pve1", true, 1, 1, 0.01, 0.31, 41.1, null],
  [203, "lxc", "vaultwarden", "pve3", true, 1, 1, 0.0, 0.18, 6.4, null],
  [204, "lxc", "nextcloud", "pve2", true, 2, 4, 0.05, 0.57, 30.6, null],
  [205, "lxc", "paperless-ngx-with-a-rather-long-name-for-its-container", "pve3", true, 2, 2, 0.02, 0.44, 6.4, null],
  [206, "lxc", "unifi-network-application", "pve2", true, 1, 2, 0.02, 0.69, 30.6, null],
  [207, "lxc", "minecraft", "pve3", false, 4, 8, 0, 0, 0, null],
  [208, "lxc", "jellyfin", "pve2", true, 4, 6, 0.04, 0.35, 30.6, null],
  [209, "lxc", "grafana", "pve1", true, 1, 1, 0.01, 0.29, 41.1, null],
  [210, "lxc", "tailscale", "pve3", true, 1, 0.5, 0.0, 0.26, 6.4, null],
  [9000, "qemu", "debian-13-cloudinit", "pve1", false, 2, 2, 0, 0, 0, null, true],
  [9001, "lxc", "ubuntu-24-04-standard", "pve1", false, 1, 1, 0, 0, 0, null, true],
];
// storage, type, content, shared, size (TB), share used; a node's own on
// each node, with its size there.
const PVE_LOCAL = [
  ["local", "dir", "iso,vztmpl,backup", { pve1: [0.1, 0.42], pve2: [0.1, 0.38], pve3: [0.06, 0.55] }],
  ["local-zfs", "zfspool", "images,rootdir", { pve1: [1.8, 0.47], pve2: [0.9, 0.86], pve3: [0.45, 0.33] }],
];
const PVE_SHARED = [
  ["nas-nfs", "nfs", "images,iso,backup", 16, 0.72],
  ["pbs", "pbs", "backup", 8, 0.64],
];
const pveDrift = (phase, now) => 1 + 0.4 * Math.sin(now / 9_000 + phase);
const hex8 = (n) => Math.floor(n).toString(16).toUpperCase().padStart(8, "0");
const upid = (node, type, id, start) => `UPID:${node}:${hex8(start % 1e6)}:${hex8(start % 1e7)}:${hex8(start)}:${type}:${id}:root@pam:`;
// Each node's finished tasks, newest first: [type, id, hours ago, how long
// (minutes), status, user]. Last night's backup on pve2 failed, and the
// night before's; pve3's finished with a warning; home-assistant was
// backed up alone this morning.
const PVE_TASKS = {
  pve1: [
    ["vzdump", "100", 2, 3, "OK"],
    ["vzdump", "", 7, 38, "OK"],
    ["qmstart", "104", 50, 0.2, "start failed: QEMU exited with code 1", "root@pam"],
    ["vzdump", "104", 70, 12, "OK"],
    ["vzdump", "", 31, 41, "OK"],
    ["aptupdate", "", 20, 1, "OK"],
  ],
  pve2: [
    ["vzdump", "", 7, 52, "job errors"],
    ["vzdump", "", 31, 49, "job errors"],
    ["vzmigrate", "206", 96, 2, "migration aborted", "root@pam"],
  ],
  pve3: [
    ["vzdump", "", 7, 19, "WARNINGS: 1"],
    ["vzdump", "", 31, 20, "OK"],
  ],
};

function proxmoxResources(now) {
  const gb = (n) => Math.round(n * GB);
  const tb = (n) => Math.round(n * 1e12);
  const nodes = PVE_NODES.map(([node, cpus, mem, cpu, used, days], i) => ({
    id: `node/${node}`,
    type: "node",
    node,
    status: "online",
    cpu: Math.round(cpu * pveDrift(i, now) * 1000) / 1000,
    maxcpu: cpus,
    mem: gb(mem * used),
    maxmem: gb(mem),
    disk: gb(9.2),
    maxdisk: gb(94),
    uptime: Math.round(days * 86400),
    level: "",
    "cgroup-mode": 2,
  }));
  const guests = PVE_GUESTS.map(([vmid, kind, name, node, running, cpus, mem, cpu, used, days, ha, template], i) => ({
    id: `${kind}/${vmid}`,
    type: kind,
    vmid,
    name,
    node,
    status: running ? "running" : "stopped",
    cpu: running ? Math.round(cpu * pveDrift(i, now) * 1000) / 1000 : 0,
    maxcpu: cpus,
    mem: running ? gb(mem * used) : 0,
    maxmem: gb(mem),
    disk: 0,
    maxdisk: gb(32),
    uptime: running ? Math.round(days * 86400) : 0,
    template: template ? 1 : 0,
    ...(ha ? { hastate: ha } : {}),
  }));
  const storage = (node, [storage, plugintype, content], shared, size, used) => ({
    id: `storage/${node}/${storage}`,
    type: "storage",
    storage,
    node,
    status: "available",
    plugintype,
    content,
    shared,
    disk: tb(size * used),
    maxdisk: tb(size),
  });
  const storages = PVE_NODES.flatMap(([node]) => [
    ...PVE_LOCAL.map((s) => storage(node, s, 0, s[3][node][0], s[3][node][1])),
    ...PVE_SHARED.map(([name, type, content, size, used]) => storage(node, [name, type, content], 1, size, used)),
  ]);
  return [...nodes, ...guests, ...storages];
}

function proxmoxTasks(node, query, now) {
  const since = Number(query.get("since") ?? 0);
  const limit = Number(query.get("limit") ?? 50);
  const type = query.get("typefilter");
  const errors = query.get("errors") === "1";
  return (PVE_TASKS[node] ?? [])
    .map(([kind, id, hours, minutes, status, user = "root@pam"]) => {
      const start = Math.floor((now - hours * HOUR) / 1000);
      return { upid: upid(node, kind, id, start), node, pid: start % 1e6, pstart: start % 1e7, starttime: start, endtime: start + Math.round(minutes * 60), type: kind, id, user, status };
    })
    .filter((t) => t.starttime >= since && (!type || t.type === type) && (!errors || t.status !== "OK"))
    .slice(0, limit);
}

// What the sample Proxmox VE answers a GET under /api2/json, as
// { status, body }. A wrong token is a 401, as Proxmox VE's own is.
export function proxmoxAnswer(path, query = new URLSearchParams(), authorization = `PVEAPIToken=${PROXMOX_TOKEN}=${FAKE_KEY}`, now = Date.now()) {
  if (authorization !== `PVEAPIToken=${PROXMOX_TOKEN}=${FAKE_KEY}`) return { status: 401, body: { data: null } };
  const data = (d) => ({ status: 200, body: { data: d } });
  const resources = proxmoxResources(now);
  if (path === "/version") return data({ version: "9.1.4", release: "9.1", repoid: "a1b2c3d4", console: "xtermjs" });
  if (path === "/cluster/status")
    return data([
      { type: "cluster", id: "cluster", name: "homelab", nodes: PVE_NODES.length, quorate: 1, version: 7 },
      ...PVE_NODES.map(([name], i) => ({ type: "node", id: `node/${name}`, name, nodeid: i + 1, ip: `192.168.1.${11 + i}`, local: i === 0 ? 1 : 0, online: 1, level: "" })),
    ]);
  if (path === "/nodes")
    return data(
      resources
        .filter((r) => r.type === "node")
        .map(({ node, status, cpu, maxcpu, mem, maxmem, uptime, level }) => ({ node, status, cpu, maxcpu, mem, maxmem, uptime, level, ssl_fingerprint: "AA:BB:CC" }))
    );
  if (path === "/cluster/resources") return data(resources);
  if (path === "/access/permissions") {
    const at = query.get("path") ?? "/";
    return data({ [at]: { "Sys.Audit": 1, "VM.Audit": 1, "Datastore.Audit": 1, "Pool.Audit": 1, "SDN.Audit": 1, "Mapping.Audit": 1 } });
  }
  const node = /^\/nodes\/([^/]+)\/(tasks|version)$/.exec(path);
  if (node && PVE_NODES.some(([name]) => name === node[1])) {
    if (node[2] === "tasks") return data(proxmoxTasks(node[1], query, now));
    const version = PVE_NODES.find(([name]) => name === node[1])[6];
    return data({ version, release: version.split(".").slice(0, 2).join("."), repoid: "a1b2c3d4" });
  }
  return { status: 501, body: { data: null } };
}

function proxmox(req, res, bare, query, now) {
  const api = /^\/api2\/json(\/.*)$/.exec(bare);
  if (!api || req.method !== "GET") return send(res, 501, { data: null });
  const { status, body } = proxmoxAnswer(api[1], query, req.headers.authorization ?? "", now);
  return send(res, status, body);
}

// What the sample Unraid answers a document: what it selects, and nothing
// else, as a GraphQL server does.
export function unraidAnswer(query, variables = {}, actions = actionState(), now = Date.now()) {
  const operation = parse(query).definitions.find((d) => d.kind === "OperationDefinition");
  return { data: selected(unraidRoot(actions, now), operation.selectionSet, variables ?? {}) };
}

// POST /graphql, with the key in x-api-key. A wrong key is a GraphQL error,
// as Unraid's guard throws it.
function unraid(req, res, bare, actions) {
  if (bare !== "/graphql" || req.method !== "POST") return send(res, 404, { message: "Cannot GET " + bare, statusCode: 404 });
  if (req.headers["x-api-key"] !== FAKE_KEY) {
    return send(res, 200, { errors: [{ message: "API key validation failed", extensions: { code: "UNAUTHENTICATED" } }], data: null });
  }
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    try {
      const { query, variables } = JSON.parse(raw);
      send(res, 200, unraidAnswer(query, variables, actions));
    } catch (e) {
      send(res, 400, { errors: [{ message: e instanceof Error ? e.message : "Bad request", extensions: { code: "BAD_REQUEST" } }] });
    }
  });
}

// Whether a request carries the fake credentials the service expects.
function authorized(service, req, url) {
  const h = req.headers;
  switch (service) {
    case "sonarr":
    case "radarr":
    case "seerr":
      return h["x-api-key"] === FAKE_KEY;
    case "portainer":
    case "gluetun":
      return h["x-api-key"] === FAKE_KEY;
    case "truenas":
      return h.authorization === `Bearer ${FAKE_KEY}`;
    case "tautulli":
      return url.searchParams.get("apikey") === FAKE_KEY;
    case "jellyfin":
      return h.authorization === `MediaBrowser Token="${FAKE_KEY}"`;
    case "plex":
      return h["x-plex-token"] === FAKE_KEY;
    case "npm":
      return h.authorization === `Bearer ${NPM_TOKEN}`;
    case "adguard":
      return h.authorization === `Basic ${Buffer.from(`${FAKE_USER}:${FAKE_PASSWORD}`).toString("base64")}`;
    case "qbittorrent":
    case "unifi":
      return /(?:^|;\s*)(SID|TOKEN)=fake-session/.test(h.cookie ?? "");
    default:
      return false;
  }
}

// A form-encoded POST's fields, as qBittorrent's actions send them.
function readForm(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => resolve(new URLSearchParams(raw)));
  });
}
// A JSON one; none, or one that isn't, is an empty one.
function readJson(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
  });
}

// --- What a household's own cards read (#848) ---
//
// A calendar and a news feed, each in five states: an ordinary one; an empty
// one; one with far too much; one that's broken (HTTP 500); and a slow one,
// the ordinary one answered late (#883). The news carries a picture with
// some stories (#841), at /household/pictures/<n>.png. And a second feed,
// release notes, for the reading page's chips, and JSON for an API card. And
// pages for an embed card (#1439).

const SOURCE_STATES = { ordinary: "", empty: "-empty", overfull: "-overfull", broken: "-broken", slow: "-slow" };
// How late the slow one answers: past the deadline the kiosk's ambient view
// gives a source, and inside the time a calendar or a feed is given at all,
// so it's late and not broken.
export const SLOW_SOURCE_MS = 4_000;

// Their addresses, for a widget's settings.
export function fakeSources(base) {
  const each = (name, ext) =>
    Object.fromEntries(Object.entries(SOURCE_STATES).map(([state, suffix]) => [state, `${base}/household/${name}${suffix}.${ext}`]));
  return {
    calendar: each("calendar", "ics"),
    news: each("news", "xml"),
    releases: `${base}/household/releases.xml`,
    json: `${base}/household/power.json`,
    backup: `${base}/household/backup.json`,
    page: `${base}/household/graph`,
    pageRefuses: `${base}/household/graph-refuses`,
    pageMoves: `${base}/household/graph-moves`,
  };
}

const LONG_TITLE = "Quarterly residents' association meeting about the car park, the gate and the bins";

// [days from today, the hour in UTC (null for all day), what]
const FAMILY_WEEK = [
  [0, null, "Bin day"],
  [1, 15, "Dentist"],
  [1, 22, "Choir practice"],
  [2, 23, "Parents' evening"],
  [4, 18, LONG_TITLE],
  [5, null, "Grandma visiting"],
  [12, 17, "Car service"],
  [24, null, "School holidays"],
];
// The day it is in the site's zone, as the page reading the calendar counts
// days: Chicago's for the sample home, UTC's for the smoke test's site
// (startFakeServices' `zone`). Chicago's days in a UTC site put "today"'s
// events on yesterday from midnight UTC to six, and the smoke's calendar
// checks failed at those hours.
const icsDay = (ms, zone) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms)).replaceAll("-", "");
function householdCalendar(state, now, zone) {
  const overfull = Array.from({ length: 70 }, (_, i) => [Math.floor(i / 10), 13 + (i % 10), i % 5 === 0 ? LONG_TITLE : `Appointment ${i + 1}`]);
  const events = state === "empty" ? [] : state === "overfull" ? overfull : FAMILY_WEEK;
  const rows = events.flatMap(([days, hour, what], i) => {
    const day = icsDay(now + days * DAY, zone);
    const at = (minutes) => `${day}T${hour}${minutes}00Z`;
    return [
      "BEGIN:VEVENT",
      `UID:household-${i}@example.com`,
      `DTSTAMP:${day}T000000Z`,
      ...(hour === null ? [`DTSTART;VALUE=DATE:${day}`] : [`DTSTART:${at("00")}`, `DTEND:${at("45")}`]),
      `SUMMARY:${what}`,
      "END:VEVENT",
    ];
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CtrlCenter//Sample//EN", ...rows, "END:VCALENDAR", ""].join("\r\n");
}

const HEADLINES = [
  "Riverside park reopens after a two-year rebuild",
  "Snow expected across the region by Thursday",
  "Library extends its weekend hours",
  "Robotics team takes the state title, and is already raising money for the national final in the spring",
  "New bus route links the hospital and the station",
  "Farmers' market moves indoors for the winter",
];
const SUMMARIES = [
  "The park's new paths, playground and boathouse open on Saturday, with a fair on the lawn until dusk.",
  "Up to ten centimetres could fall overnight; the council's gritters go out from eight.",
  "From next month it opens until six on Saturdays and from noon on Sundays.",
  "Twelve students built the winning robot in the school's basement after hours.",
  "The 14 runs every twenty minutes from the station, by way of the high street.",
  "Forty stalls take over the old market hall from the first weekend of December.",
];
// The whole text of some, as a feed that carries it has it (#1430): the first's
// with every kind of thing a story is made of, and what's in one that isn't for
// reading. The rest have their summary alone, as most papers' feeds do.
const PARK = (pictures) => `
<p>Two years after the river came over its banks, <a href="/parks/riverside">Riverside park</a> reopens on Saturday with new paths, a playground and a path that floods <em>on purpose</em>. The council says the <strong>next high water</strong> will run off it in an afternoon and not a fortnight, and that the grass will be dry by the time anybody wants to sit on it.</p>
<figure><img src="${pictures}/2.png" width="640" height="420" alt="The new playground, with the hills behind it"><figcaption>The new playground on Friday, before the fences came down. Photo: Dana Whitfield</figcaption></figure>
<script>window.storyScript = true</script>
<h2>What's there now</h2>
<p>The old car park has gone. In its place:</p>
<ul><li>a playground, with a slide for the under-fives and one for everyone else</li><li>forty trees, most of them oaks</li><li>the boathouse, which lets boats by the hour</li></ul>
<blockquote><p>We didn't want to build the same thing twice, and watch it float away twice.</p></blockquote>
<h3>When it's open</h3>
<table><caption>Opening hours</caption><thead><tr><th>Season</th><th>Weekdays</th><th>Weekends</th><th>Boathouse</th><th>Playground</th></tr></thead><tbody><tr><td>Spring</td><td>7 AM to 8 PM</td><td>7 AM to 9 PM</td><td>Weekends only</td><td>From 9 AM</td></tr><tr><td>Summer</td><td>6 AM to 10 PM</td><td>6 AM to 10 PM</td><td>10 AM to 6 PM</td><td>From 8 AM</td></tr></tbody></table>
<p><img src="${pictures}/4.png" alt="A boat on the river"></p>
<p>The times are at the gate too, and as a calendar for a phone:</p>
<pre><code>https://example.com/parks/riverside/opening-hours-and-the-boathouse.ics?year=2027</code></pre>
<p>The fair on the lawn goes on until dusk.</p>`;
// A long one, whose pictures are asked for as they're scrolled to.
const LIBRARY = (pictures) => `<p>From next month the library opens until six on Saturdays and from noon on Sundays, after a trial in the spring that filled its reading room both days.</p>
<p>The children's floor keeps its Saturday story hour, at ten. The study rooms can be booked for the new hours from Monday, at the desk or by phone, and the café downstairs stays open as long as the library does.</p>
<p>It's paid for until next autumn, when the council looks at it again.</p>
<h2>Its rooms</h2>
${Array.from({ length: 14 }, (_, i) => `<figure><img src="${pictures}/${1 + (i % 3)}.png?room=${i}" alt="Room ${i + 1}"><figcaption>Room ${i + 1}, by its door</figcaption></figure>`).join("\n")}`;
const WHOLE = { 0: PARK, 2: LIBRARY };
// Every other story has a picture, as a local paper's feed has, and one a video.
function householdNews(state, now, base) {
  const titles = state === "empty" ? [] : state === "overfull" ? Array.from({ length: 60 }, (_, i) => `${HEADLINES[i % HEADLINES.length]} (${i + 1})`) : HEADLINES;
  const items = titles.map(
    (title, i) =>
      `<item><title>${title}</title><link>https://example.com/news/${i}</link><guid>news-${i}</guid>` +
      `<pubDate>${new Date(now - i * 3 * HOUR).toUTCString()}</pubDate><description>${SUMMARIES[i % SUMMARIES.length]}</description>` +
      (WHOLE[i] ? `<dc:creator>Dana Whitfield</dc:creator><content:encoded><![CDATA[${WHOLE[i](`${base}/pictures`)}]]></content:encoded>` : "") +
      (i % 2 === 0 ? `<enclosure url="${base}/pictures/${i % 6}.png" type="image/png" length="0"/>` : "") +
      (i === 3 ? `<enclosure url="${base}/robot.mp4" type="video/mp4" length="0"/>` : "") +
      `</item>`
  );
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>Local news</title><link>https://example.com/news</link><language>en</language><description>Sample</description>${items.join("")}</channel></rss>`;
}

// Release notes, without pictures, between the news's stories in time.
const RELEASES = [
  ["Photo library 2.4 groups faces by album", "Albums now gather the people in them, and the timeline loads twice as fast."],
  ["Media server 10.9: subtitles that follow the speaker", "Placed under whoever is talking, and a new phone layout for the player."],
  ["Router firmware 7.2 fixes a Wi-Fi drop on 5 GHz", "Install it from the router's own page; it restarts once."],
];
function householdReleases(now) {
  const items = RELEASES.map(
    ([title, summary], i) =>
      `<entry><title>${title}</title><link rel="alternate" href="https://example.com/releases/${i}"/><id>release-${i}</id>` +
      `<updated>${new Date(now - (i * 5 + 1) * HOUR).toISOString()}</updated><summary>${summary}</summary></entry>`
  );
  return `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Release notes</title>${items.join("")}</feed>`;
}

// A story's picture: a calm colour each.
const PICTURE_COLOURS = ["5b8def", "e3a857", "6cbf84", "c46fa0", "4fb3bf", "d9735b"];

// What a backup says of itself (#1416): a text longer than any figure, and a
// list of them longer than its card.
export const BACKUP_SAID =
  "Finished with two warnings: the photographs were open on the laptop while they were copied, so three of them are last night's, and the disk in the shed is nine tenths full. Both are tried again tonight at two, after the films, and nothing on the old disk goes until every copy has been read back.";
const BACKUP_JOBS = Array.from({ length: 12 }, (_, i) => ({ name: `Job ${i + 1}`, said: `${7 * (i + 1)} files copied, none of them left out, and read back from the other disk` }));
// A page an embed card shows (#1439): a graph its script draws, on a page of
// its own light or dark. It says so when its scripts are off, as an app does.
const GRAPH_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Solar panels</title>
<style>
:root { color-scheme: light dark; }
body { margin: 0; padding: 1rem; font: 15px/1.4 system-ui, sans-serif; background: Canvas; color: CanvasText; }
h1 { margin: 0 0 0.75rem; font-size: 1rem; }
svg { display: block; width: 100%; height: 12rem; }
rect { fill: #d08a1d; }
</style>
</head>
<body>
<h1>Solar panels today</h1>
<div id="graph">This page needs its scripts.</div>
<script>
const hours = [0, 0, 1, 4, 9, 14, 18, 20, 19, 15, 10, 5, 2, 0];
document.getElementById("graph").innerHTML =
  '<svg viewBox="0 0 140 24" preserveAspectRatio="none" role="img" aria-label="Most at one in the afternoon">' +
  hours.map((h, i) => '<rect x="' + (i * 10 + 1) + '" y="' + (22 - h) + '" width="8" height="' + (h + 1) + '"/>').join("") +
  "</svg>";
</script>
</body>
</html>
`;

function household(req, res, bare, now, zone) {
  // One that's shown, one that refuses to be, and one that sends whoever
  // opens it on to another address.
  if (bare === "/graph" || bare === "/graph-refuses") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", ...(bare === "/graph" ? {} : { "x-frame-options": "SAMEORIGIN" }) });
    return res.end(GRAPH_PAGE);
  }
  if (bare === "/graph-moves") {
    const at = new URL(`http://${req.headers.host}/household/graph`);
    at.hostname = at.hostname === "localhost" ? "127.0.0.1" : "localhost";
    res.writeHead(302, { location: at.href });
    return res.end();
  }
  if (bare === "/power.json") return send(res, 200, { watts: 412, today: { kwh: 8.6 } });
  if (bare === "/backup.json")
    return send(res, 200, { size: 1_319_413_953_331, speed: 48_234_496, done_pct: 62.4183, took: 5_460, last: new Date(now - 7 * HOUR).toISOString(), next: new Date(now + 17 * HOUR).toISOString(), offsite: "never", said: BACKUP_SAID, jobs: BACKUP_JOBS });
  const picture = /^\/pictures\/(\d)\.png$/.exec(bare);
  if (picture && PICTURE_COLOURS[picture[1]]) {
    res.writeHead(200, { "content-type": "image/png" });
    // The first is a thumbnail, as many feeds have for a picture; the rest
    // are a size a page can set large.
    return res.end(png(PICTURE_COLOURS[picture[1]], picture[1] === "0" ? [720, 480] : picture[1] === "4" ? [200, 134] : [640, 420], Number(picture[1])));
  }
  if (bare === "/releases.xml") {
    res.writeHead(200, { "content-type": "application/atom+xml; charset=utf-8" });
    return res.end(householdReleases(now));
  }
  const match = /^\/(calendar|news)(-\w+)?\.(ics|xml)$/.exec(bare);
  const state = Object.keys(SOURCE_STATES).find((s) => SOURCE_STATES[s] === (match?.[2] ?? ""));
  if (!match || !state) return send(res, 404, { error: "Not found" });
  if (state === "broken") return send(res, 500, { error: "Broken on purpose" });
  const calendar = match[1] === "calendar";
  const answer = () => {
    res.writeHead(200, { "content-type": calendar ? "text/calendar; charset=utf-8" : "application/rss+xml; charset=utf-8" });
    res.end(calendar ? householdCalendar(state, now, zone) : householdNews(state, now, `http://${req.headers.host}/household`));
  };
  if (state === "slow") setTimeout(answer, SLOW_SOURCE_MS);
  else answer();
}

function handle(req, res, actions) {
  const url = new URL(req.url ?? "/", "http://fake.local");
  const [, service, ...rest] = url.pathname.split("/");
  const path = `/${rest.join("/")}${url.search}`;
  const bare = `/${rest.join("/")}`;
  const now = Date.now();

  // Sign-ins: qBittorrent's form login and UniFi OS's JSON one.
  if (service === "qbittorrent" && bare === "/api/v2/auth/login") {
    return send(res, 200, "Ok.", { "set-cookie": "SID=fake-session; HttpOnly; path=/" });
  }
  if (service === "unifi" && bare === "/api/auth/login") {
    return send(res, 200, {}, { "set-cookie": "TOKEN=fake-session; Path=/; HttpOnly" });
  }
  // Nginx Proxy Manager: its version for anyone, and a sign-in by email and
  // password, which it refuses with a 400.
  if (service === "npm" && bare === "/api/") {
    return send(res, 200, { status: "OK", setup: true, version: { major: 2, minor: 12, revision: 3 } });
  }
  if (service === "npm" && bare === "/api/tokens" && req.method === "POST") {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      let body = {};
      try {
        body = JSON.parse(raw);
      } catch {
        // An empty or broken body is a wrong sign-in.
      }
      if (body.identity !== FAKE_USER || body.secret !== FAKE_PASSWORD) {
        return send(res, 400, { error: { code: 400, message: "Invalid email or password" } });
      }
      send(res, 200, { token: NPM_TOKEN, expires: new Date(Date.now() + DAY).toISOString() });
    });
    return;
  }
  // The lite integrations (#755). Uptime Kuma sits under /uptimekuma, as
  // behind a proxy's subpath: its status page is /uptimekuma/status/home,
  // and the page's JSON is read from its root, /uptimekuma/api/….
  if (url.pathname === "/uptimekuma/api/status-page/heartbeat/home") return send(res, 200, uptimeKuma(now));
  if (url.pathname === "/uptimekuma/api/status-page/home") return send(res, 200, uptimeKumaPage());
  if (LITE_SERVICES.has(service)) return liteService(service, req, res, bare, now);
  if (service === "household") return household(req, res, bare, now, actions.zone);
  // Unraid's GraphQL API (#1133) answers a wrong key itself.
  if (service === "unraid") return unraid(req, res, bare, actions);
  // And Proxmox VE's (#651) a wrong token.
  if (service === "proxmox") return proxmox(req, res, bare, url.searchParams, now);
  // So does Home Assistant's REST API (#651).
  if (service === "homeassistant") return homeAssistant(req, res, bare, now);
  // The socket proxy asks no one for anything (#650).
  if (service === "docker") {
    const { status, body } = dockerProxy(req.method ?? "GET", path, actions);
    if (status === 204) {
      res.writeHead(204);
      return res.end();
    }
    return send(res, status, body);
  }
  if (!authorized(service, req, url)) return send(res, 401, { error: "Unauthorized" });
  const poster = service === "jellyfin" ? /^\/Items\/([0-9a-f]{32})\/Images\/Primary$/.exec(bare) : null;
  if (poster) {
    res.writeHead(200, { "content-type": "image/png" });
    return res.end(png(poster[1]));
  }
  // An *arr's own copy of a poster (#840).
  const arrCover = service === "sonarr" || service === "radarr" ? /^\/api\/v3\/mediacover\/(\d+)\/poster-250\.jpg$/.exec(bare) : null;
  if (arrCover) {
    res.writeHead(200, { "content-type": "image/png" });
    return res.end(png(jid(`${service}-${arrCover[1]}`)));
  }
  // Plex's image resizer, for an item's artwork by its path.
  if (service === "plex" && bare === "/photo/:/transcode") {
    const art = url.searchParams.get("url") ?? "";
    if (!/^\/library\/metadata\/\d+\/thumb\/\d+$/.test(art)) return send(res, 404, { error: "Not found" });
    res.writeHead(200, { "content-type": "image/png" });
    return res.end(png(jid(art)));
  }

  // The integrations' actions (#692): qBittorrent 5's stop, start, recheck
  // (#869) and delete, and Seerr's approve and decline.
  const torrentVerb = service === "qbittorrent" && req.method === "POST" ? /^\/api\/v2\/torrents\/(stop|start|recheck|delete)$/.exec(bare) : null;
  if (torrentVerb) {
    readForm(req).then((form) => {
      torrentAction(actions, torrentVerb[1], form.get("hashes") ?? "");
      send(res, 200, "");
    });
    return;
  }
  const decision = service === "seerr" && req.method === "POST" ? /^\/api\/v1\/request\/(\d+)\/(approve|decline)$/.exec(bare) : null;
  if (decision) {
    const id = Number(decision[1]);
    if (!SEERR_REQUESTS[id - 100]) return send(res, 404, { message: "Request not found." });
    if (seerrRequests(actions).find((x) => x.id === id).status !== 1) return send(res, 409, { message: "Only pending requests can be approved or declined." });
    actions.requests.set(id, decision[2] === "approve" ? 2 : 3);
    const r = seerrRequests(actions).find((x) => x.id === id);
    return send(res, 200, { id, status: r.status, type: r.type, media: { tmdbId: 5000 + r.i, status: r.mediaStatus } });
  }

  // A waiting request changed before it's approved (#985), as Seerr's own page
  // does: to another server, quality profile and folder.
  const change = service === "seerr" && req.method === "PUT" ? /^\/api\/v1\/request\/(\d+)$/.exec(bare) : null;
  if (change) {
    readJson(req).then((asked) => {
      const r = seerrRequests(actions).find((x) => x.id === Number(change[1]));
      if (!r) return send(res, 404, { message: "Request not found." });
      if (r.status !== 1) return send(res, 409, { message: "Only pending requests can be modified." });
      if (r.type === "tv" && !asked.seasons?.length) return send(res, 400, { message: "Missing seasons. If you want to cancel a series request, use the DELETE method." });
      const { serverId, profileId, rootFolder, tags, languageProfileId = null } = asked;
      actions.chosen.set(r.id, { serverId, profileId, rootFolder, tags, languageProfileId });
      send(res, 200, seerrRequest(r, now, actions));
    });
    return;
  }

  let body;
  switch (service) {
    case "sonarr":
      body = sonarr(path, now);
      break;
    case "radarr":
      body = radarr(path, now);
      break;
    case "seerr":
      body = seerr(path, now, actions);
      break;
    case "tautulli":
      body = bare === "/api/v2" ? tautulli(url.searchParams.get("cmd") ?? "", now) : undefined;
      break;
    case "jellyfin":
      body = jellyfin(bare, url.searchParams, now);
      break;
    case "plex":
      body = plex(bare, url.searchParams, now);
      break;
    case "npm":
      body = npm(bare, now);
      break;
    case "qbittorrent":
      if (bare === "/api/v2/sync/maindata") body = qbittorrentMaindata(actions);
      else if (bare === "/api/v2/app/version") body = "v5.0.4";
      // Its own port, not the one the sample Gluetun forwards (#802), among
      // settings with a password in them, as the real ones have.
      else if (bare === "/api/v2/app/preferences") body = { listen_port: 6881, random_port: false, web_ui_port: 8080, proxy_password: "sample-proxy-password" };
      break;
    case "portainer":
      body = portainer(path);
      break;
    case "truenas":
      body = truenas(path);
      break;
    case "adguard":
      body = adguard(bare);
      break;
    case "unifi":
      body = unifi(bare);
      break;
    case "gluetun":
      body = gluetun(bare);
      break;
  }
  if (body === undefined) return send(res, 404, { error: "Not found" });
  return send(res, 200, body);
}

// The integrations that use this server, in the shape PUT /api/integrations
// takes: one of each type, named as a real install might.
export function fakeIntegrations(base) {
  const row = (id, type, name, over = {}) => ({
    id,
    type,
    name,
    enabled: true,
    url: `${base}/${type}`,
    username: "",
    password: "",
    apiKey: "",
    allowInsecureTls: false,
    allowActions: false,
    ...over,
  });
  const key = { apiKey: FAKE_KEY };
  const login = { username: FAKE_USER, password: FAKE_PASSWORD };
  return [
    row("sonarr", "sonarr", "", key),
    row("radarr", "radarr", "", key),
    row("seerr", "seerr", "", key),
    row("tautulli", "tautulli", "", key),
    row("jellyfin", "jellyfin", "", key),
    row("plex", "plex", "", key),
    row("qbittorrent", "qbittorrent", "", login),
    row("portainer", "portainer", "", key),
    row("docker", "docker", "Compose box", { portsHost: "compose.home.lan" }),
    row("truenas", "truenas", "", key),
    row("unraid", "unraid", "", key),
    row("proxmox", "proxmox", "", { username: PROXMOX_TOKEN, apiKey: FAKE_KEY }),
    row("homeassistant", "homeassistant", "", key),
    row("adguard", "adguard", "", login),
    row("npm", "npm", "", login),
    row("unifi", "unifi", "", login),
    row("gluetun", "gluetun", "", key),
    // The lite integrations (#755).
    row("pihole", "pihole", "", key),
    row("uptimekuma", "uptimekuma", "", { url: `${base}/uptimekuma/status/home` }),
    row("speedtest", "speedtest", "", key),
    row("glances", "glances", ""),
    row("beszel", "beszel", "", login),
    row("scrutiny", "scrutiny", ""),
    row("immich", "immich", "", key),
    row("audiobookshelf", "audiobookshelf", "", key),
    row("lidarr", "lidarr", "", key),
    row("prowlarr", "prowlarr", "", key),
    row("transmission", "transmission", "", login),
    row("deluge", "deluge", "", key),
    row("sabnzbd", "sabnzbd", "", key),
    row("nzbget", "nzbget", "", login),
    row("bazarr", "bazarr", "", key),
    row("komga", "komga", "", key),
    row("tdarr", "tdarr", ""),
    row("syncthing", "syncthing", "", key),
    row("netdata", "netdata", ""),
    row("technitium", "technitium", "", key),
    row("changedetection", "changedetection", "", key),
    // The /metrics readers (#818).
    row("traefik", "traefik", ""),
    row("caddy", "caddy", ""),
    row("nodeexporter", "nodeexporter", ""),
    row("nextcloud", "nextcloud", "", login),
    row("emby", "emby", "", key),
    row("prometheus", "prometheus", ""),
    row("grafana", "grafana", "", key),
    row("healthchecks", "healthchecks", "", key),
    row("gatus", "gatus", ""),
    row("kavita", "kavita", "", key),
    row("autobrr", "autobrr", "", key),
    row("mealie", "mealie", "", key),
    row("gotify", "gotify", "", key),
    row("wud", "wud", "", login),
    row("paperless", "paperless", "", key),
    row("freshrss", "freshrss", "", login),
    row("navidrome", "navidrome", "", login),
    row("peanut", "peanut", "", login),
  ];
}

// Start the server on `port` (0 for any free one). Resolves to its base URL
// and a close function.
// `zone`: the site's time zone, whose days the household's calendar is
// written in (Chicago, the sample home's, unless told otherwise).
export function startFakeServices(port = 0, host = "127.0.0.1", { zone = "America/Chicago" } = {}) {
  const actions = { ...actionState(), zone };
  const server = http.createServer((req, res) => handle(req, res, actions));
  // TrueNAS's JSON-RPC API (#230) and Home Assistant's WebSocket API
  // (#651); anything else asking to upgrade is refused.
  server.on("upgrade", (req, socket) => {
    const at = new URL(req.url ?? "/", "http://fake.local").pathname;
    if (at === "/truenas/api/current") return truenasRpc(req, socket);
    if (at === "/homeassistant/api/websocket") return homeAssistantSocket(req, socket);
    socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const { port: bound } = server.address();
      resolve({ base: `http://${host}:${bound}`, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

// On its own: serve until stopped, and say how to connect.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { base } = await startFakeServices(Number(process.argv[2] ?? 4010));
  console.log(`Fake services on ${base}. Add these integrations (PUT /api/integrations, or by hand in Admin → Integrations):`);
  console.log(JSON.stringify(fakeIntegrations(base), null, 2));
}
