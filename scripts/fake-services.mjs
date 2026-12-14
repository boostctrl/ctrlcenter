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

function sonarr(path, now) {
  if (path.startsWith("/api/v3/calendar")) {
    return SERIES.map((title, i) => ({
      airDateUtc: iso(now + (i * 37 + 5) * HOUR),
      seasonNumber: 1 + (i % 3),
      episodeNumber: 2 + i,
      title: `Episode ${2 + i}`,
      series: { title, titleSlug: slug(title) },
    }));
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
      records: rows.map(([title, s, e, status, tracked, done, timeleft]) => ({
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

function radarr(path, now) {
  if (path.startsWith("/api/v3/calendar")) {
    return MOVIES.map(([title, year, tmdbId], i) => ({
      title,
      year,
      tmdbId,
      inCinemas: iso(now - 90 * DAY + i * DAY),
      digitalRelease: iso(now + (i * 2 + 1) * DAY),
      physicalRelease: iso(now + (i * 3 + 20) * DAY),
    }));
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
        { status: "downloading", trackedDownloadStatus: "ok", size: 58 * GB, sizeleft: 53 * GB, timeleft: "00:52:00", movie: { title: "Dune: Part Two", year: 2024, tmdbId: 693134 } },
        { status: "paused", trackedDownloadStatus: "ok", size: 12 * GB, sizeleft: 9 * GB, timeleft: null, movie: { title: "Aftersun", year: 2022, tmdbId: 965150 } },
        // A download that failed, as Radarr says it, so "Download failed"
        // can be seen beside Sonarr's "Import pending" (#918).
        {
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
// The requests as they stand: an approved one's media is processing.
function seerrRequests(actions) {
  return SEERR_REQUESTS.map(([status, mediaStatus, type], i) => {
    const now = actions.requests.get(100 + i) ?? status;
    return { id: 100 + i, status: now, mediaStatus: now === 2 && status === 1 ? 3 : mediaStatus, type, i };
  });
}
function seerr(path, now, actions = actionState()) {
  const requests = seerrRequests(actions);
  if (path === "/api/v1/request/count") {
    const n = (status) => requests.filter((r) => r.status === status).length;
    // Processing as Seerr counts it, approved and not yet available (#1072),
    // which the rows say too: from the list, so an approval here moves it
    // (#868: it stayed at 2 while the rows said 3, and 5 after two).
    const processing = requests.filter((r) => r.status === 2 && r.mediaStatus !== 5).length;
    return { pending: n(1), approved: n(2), processing, available: 41, total: 52 };
  }
  if (path.startsWith("/api/v1/request?")) {
    const filter = new URL(path, "http://x").searchParams.get("filter");
    return {
      results: requests
        .filter((r) => filter !== "pending" || r.status === 1)
        .map(({ id, status, mediaStatus, type, i }) => ({
          id,
          status,
          type,
          createdAt: iso(now - (i * 7 + 1) * HOUR),
          media: { tmdbId: 5000 + i, mediaType: type, status: mediaStatus },
          requestedBy: { displayName: REQUESTERS[i % REQUESTERS.length] },
        })),
    };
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

function tautulli(cmd, now) {
  const ok = (data) => ({ response: { result: "success", message: null, data } });
  if (cmd === "get_activity") {
    return ok({
      stream_count: "3",
      total_bandwidth: Math.round(31200 * drift(2)),
      sessions: [
        { friendly_name: "Alex", full_title: "Severance - Cold Harbor", state: "playing", transcode_decision: "direct play", progress_percent: String(Math.floor(Date.now() / 6_000) % 100), quality_profile: "Original", player: "Living Room", platform: "Apple TV", location: "lan" },
        { friendly_name: "Priya", full_title: "Dune: Part Two", state: "playing", transcode_decision: "transcode", video_decision: "transcode", audio_decision: "copy", subtitle_decision: "", progress_percent: "22", quality_profile: "8 Mbps 1080p", player: "Pixel 9", platform: "Android", location: "wan" },
        { friendly_name: "Jordan Lee", full_title: "The Long and Winding Chronicles of the Northern Lighthouse Keepers - The Keeper's Daughter", state: "paused", transcode_decision: "copy", progress_percent: "91", quality_profile: "Original" },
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
// torrent stopped, started or removed, a Seerr request approved or declined.
function actionState() {
  return { torrents: new Map(), removed: new Set(), requests: new Map(), docker: new Set() };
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

function jellyfin(bare, params, now) {
  if (bare === "/System/Info") return { ServerName: "media-box", Version: "10.10.3", OperatingSystem: "Linux", Id: jid("server") };
  if (bare === "/Sessions") {
    return [
      {
        UserName: "maya",
        Client: "Jellyfin Web",
        DeviceName: "Firefox",
        RemoteEndPoint: "192.168.1.42",
        NowPlayingItem: { Id: jid("ep"), Name: "The Long Night", Type: "Episode", SeriesName: "A Series With A Rather Long Name", ParentIndexNumber: 2, IndexNumber: 7, RunTimeTicks: 52 * 60 * TICKS },
        PlayState: { PositionTicks: 31 * 60 * TICKS, IsPaused: false, PlayMethod: "Transcode" },
        TranscodingInfo: { TranscodeReasons: ["AudioCodecNotSupported", "ContainerBitrateExceedsLimit"] },
      },
      {
        UserName: "sam",
        Client: "Jellyfin Android TV",
        DeviceName: "Living room",
        RemoteEndPoint: "203.0.113.9",
        NowPlayingItem: { Id: jid("film"), Name: "Arrival", Type: "Movie", ProductionYear: 2016, RunTimeTicks: 116 * 60 * TICKS },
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
      ["Dune: Part Two", "Movie", null, 2 * HOUR],
      ["Chapter 3", "Episode", "Shogun", 5 * HOUR],
      ["Chapter 2", "Episode", "Shogun", 5 * HOUR + MIN],
      ["Perfect Days", "Movie", null, DAY],
      ["The Holdovers", "Movie", null, 2 * DAY],
      ["Pilot", "Episode", "A Series With A Rather Long Name", 3 * DAY],
      ["Past Lives", "Movie", null, 4 * DAY],
      ["Aftersun", "Movie", null, 6 * DAY],
    ];
    return {
      Items: added.map(([name, type, series, ago], i) => ({
        Id: jid(`added-${i}`),
        Name: name,
        Type: type,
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

// A poster: a small PNG of one colour, from the item's id, so each looks
// its own.
function png(id) {
  const [w, h] = [52, 78];
  const [r, g, b] = [parseInt(id.slice(0, 2), 16), parseInt(id.slice(2, 4), 16), parseInt(id.slice(4, 6), 16)];
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row.set([r, g, b], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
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
          title: "Cold Harbor",
          grandparentTitle: "Severance",
          parentIndex: 2,
          index: 10,
          duration: 62 * MIN_MS,
          viewOffset: (Math.floor(now / 6_000) % 60) * MIN_MS,
          User: { title: "Alex" },
          Player: { title: "Living Room", product: "Plex for Apple TV", state: "playing", local: true },
          Session: { location: "lan" },
        },
        {
          type: "movie",
          title: "Dune: Part Two",
          year: 2024,
          duration: 166 * MIN_MS,
          viewOffset: 37 * MIN_MS,
          User: { title: "Priya" },
          Player: { title: "Pixel 9", product: "Plex for Android (Mobile)", state: "playing", local: false },
          Session: { location: "wan" },
          TranscodeSession: { videoDecision: "transcode", audioDecision: "copy", subtitleDecision: "burn", sourceVideoCodec: "hevc", videoCodec: "h264" },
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
          TranscodeSession: { videoDecision: "copy", audioDecision: "copy" },
        },
      ],
    });
  }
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
  const one = /^\/containers\/([0-9a-f]{64})\/(start|stop|restart|logs)(\?|$)/.exec(path);
  if (!one) return forbidden;
  if (!DOCKER_HOST.some(([name]) => dockerId(name) === one[1])) return { status: 404, body: { message: `No such container: ${one[1]}` } };
  if (one[2] === "logs" && method === "GET") return { status: 200, body: "[info] Listening on :8080\n[warn] Coordinator not answering, retrying in 30s\n" };
  if (method !== "POST" || one[2] === "stop") return forbidden;
  actions.docker.add(one[1]);
  return { status: 204, body: "" };
}

// --- TrueNAS (/api/v2.0) ---

function truenas(path) {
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
    return [
      ...["sda", "sdb", "sdc", "sdd", "sde", "sdf"].map((name) => ({ name, model: "WDC WD80EFPX-68C4ZN0", size: 8 * TB, type: "HDD" })),
      { name: "sdg", model: "ST12000VN0008-2YS101", size: 12 * TB, type: "HDD" },
      { name: "sdh", model: "ST12000VN0008-2YS101", size: 12 * TB, type: "HDD" },
      { name: "nvme0n1", model: "Samsung SSD 990 PRO 2TB", size: 2 * TB, type: "SSD" },
      { name: "nvme1n1", model: "Samsung SSD 990 PRO 2TB", size: 2 * TB, type: "SSD" },
      { name: "sdi", model: "Kingston DataTraveler (boot)", size: 64 * GB, type: "SSD" },
    ];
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
    return { version: "TrueNAS-SCALE-25.04.1", hostname: "nas", model: "AMD Ryzen 7 5700G", uptime_seconds: 12 * 86400 + 4 * 3600, cores: 16, physmem: 64 * GB, loadavg: [2.41, 1.98, 1.76] };
  }
  return undefined;
}

// --- TrueNAS over its WebSocket API (/api/current, #230) ---

// A WebSocket's server side, as little of it as a test needs (RFC 6455):
// the handshake, a client's masked text frames — whole, as Node's client
// sends them — a ping answered, and a close. `onText` gets each message and
// a `send` for text back. Exported for the tests of the JSON-RPC client.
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

function servarrLite(bare, version, queue, missing, health) {
  if (bare === "/api/v1/system/status") return { appName: "", version };
  if (bare === "/api/v1/queue") return { page: 1, pageSize: 1, totalRecords: queue, records: [] };
  if (bare === "/api/v1/wanted/missing") return { page: 1, pageSize: 1, totalRecords: missing, records: [] };
  if (bare === "/api/v1/health") return health;
  return undefined;
}

// The body of a lite service's request, or undefined when it has none
// there. `json` is a POST's parsed body.
function liteBody(service, bare, json, now) {
  switch (service) {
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
      return servarrLite(bare, "2.9.6.4552", 3, 128, [{ source: "IndexerCheck", type: "warning", message: "No indexers available with RSS sync enabled" }]);
    case "readarr":
      return servarrLite(bare, "0.4.10.2734", 0, 42, []);
    case "prowlarr":
      if (bare === "/api/v1/system/status") return { version: "1.30.2.4939" };
      if (bare === "/api/v1/indexer") return Array.from({ length: 9 }, (_, i) => ({ id: i + 1, enable: i !== 8 }));
      if (bare === "/api/v1/indexerstatus") return [{ indexerId: 4, disabledTill: new Date(now + HOUR).toISOString() }];
      if (bare === "/api/v1/health") return [{ type: "warning", message: "Indexers unavailable due to failures: Nyaa" }];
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
              ["Downloading", "Downloading", "Seeding", "Seeding", "Seeding", "Paused", "Error"].map((state, i) => [`hash${i}`, { state }])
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
        return { data: { id: 812, ping: 11.4, download_bits: 912_400_000, upload_bits: 41_200_000, healthy: true, created_at: iso(now - 40 * MIN) } };
      return undefined;
    case "audiobookshelf":
      if (bare === "/api/libraries") return { libraries: [{ id: "l1", name: "Audiobooks" }, { id: "l2", name: "Podcasts" }] };
      if (bare === "/api/users/online") return { usersOnline: [{ id: "u1" }, { id: "u2" }], openSessions: [{ id: "s1" }] };
      return undefined;
  }
  return undefined;
}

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
    if (service === "transmission" && h["x-transmission-session-id"] !== TRANSMISSION_SESSION) {
      return send(res, 409, "<h1>409: Conflict</h1>", { "x-transmission-session-id": TRANSMISSION_SESSION, "x-transmission-rpc-version": "6.0.1" });
    }
    const ok = {
      pihole: h["x-ftl-sid"] === PIHOLE_SID,
      beszel: h.authorization === BESZEL_TOKEN,
      immich: h["x-api-key"] === FAKE_KEY,
      lidarr: h["x-api-key"] === FAKE_KEY,
      readarr: h["x-api-key"] === FAKE_KEY,
      prowlarr: h["x-api-key"] === FAKE_KEY,
      transmission: basicOk(h),
      deluge: /(?:^|;\s*)_session_id=fake-deluge/.test(h.cookie ?? ""),
      glances: true,
      scrutiny: true,
      speedtest: h.authorization === `Bearer ${FAKE_KEY}`,
      audiobookshelf: h.authorization === `Bearer ${FAKE_KEY}`,
    }[service];
    if (!ok) return send(res, 401, { error: "Unauthorized" });
    const body = liteBody(service, bare, json, now);
    if (body === undefined) return send(res, 404, { error: "Not found" });
    send(res, 200, body);
  });
}

const LITE_SERVICES = new Set([
  "pihole",
  "beszel",
  "immich",
  "lidarr",
  "readarr",
  "prowlarr",
  "transmission",
  "deluge",
  "glances",
  "scrutiny",
  "speedtest",
  "audiobookshelf",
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

// --- What a household's own cards read (#848) ---
//
// A calendar and a news feed, each in five states: an ordinary one; an empty
// one; one with far too much; one that's broken (HTTP 500); and a slow one,
// the ordinary one answered late (#883). And JSON for an API card.

const SOURCE_STATES = { ordinary: "", empty: "-empty", overfull: "-overfull", broken: "-broken", slow: "-slow" };
// How late the slow one answers: past the deadline the kiosk's ambient view
// gives a source, and inside the time a calendar or a feed is given at all,
// so it's late and not broken.
export const SLOW_SOURCE_MS = 4_000;

// Their addresses, for a widget's settings.
export function fakeSources(base) {
  const each = (name, ext) =>
    Object.fromEntries(Object.entries(SOURCE_STATES).map(([state, suffix]) => [state, `${base}/household/${name}${suffix}.${ext}`]));
  return { calendar: each("calendar", "ics"), news: each("news", "xml"), json: `${base}/household/power.json` };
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
// The day it is in Chicago, the sample site's zone (near enough: an hour out
// in summer). In the evening it's already tomorrow in UTC.
const icsDay = (ms) => iso(ms - 6 * HOUR).slice(0, 10).replaceAll("-", "");
function householdCalendar(state, now) {
  const overfull = Array.from({ length: 70 }, (_, i) => [Math.floor(i / 10), 13 + (i % 10), i % 5 === 0 ? LONG_TITLE : `Appointment ${i + 1}`]);
  const events = state === "empty" ? [] : state === "overfull" ? overfull : FAMILY_WEEK;
  const rows = events.flatMap(([days, hour, what], i) => {
    const day = icsDay(now + days * DAY);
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
function householdNews(state, now) {
  const titles = state === "empty" ? [] : state === "overfull" ? Array.from({ length: 60 }, (_, i) => `${HEADLINES[i % HEADLINES.length]} (${i + 1})`) : HEADLINES;
  const items = titles.map(
    (title, i) =>
      `<item><title>${title}</title><link>https://example.com/news/${i}</link><guid>news-${i}</guid>` +
      `<pubDate>${new Date(now - i * 3 * HOUR).toUTCString()}</pubDate><description>The first lines of the story, as a feed carries them.</description></item>`
  );
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Local news</title><link>https://example.com/news</link><description>Sample</description>${items.join("")}</channel></rss>`;
}

function household(res, bare, now) {
  if (bare === "/power.json") return send(res, 200, { watts: 412, today: { kwh: 8.6 } });
  const match = /^\/(calendar|news)(-\w+)?\.(ics|xml)$/.exec(bare);
  const state = Object.keys(SOURCE_STATES).find((s) => SOURCE_STATES[s] === (match?.[2] ?? ""));
  if (!match || !state) return send(res, 404, { error: "Not found" });
  if (state === "broken") return send(res, 500, { error: "Broken on purpose" });
  const calendar = match[1] === "calendar";
  const answer = () => {
    res.writeHead(200, { "content-type": calendar ? "text/calendar; charset=utf-8" : "application/rss+xml; charset=utf-8" });
    res.end(calendar ? householdCalendar(state, now) : householdNews(state, now));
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
  if (LITE_SERVICES.has(service)) return liteService(service, req, res, bare, now);
  if (service === "household") return household(res, bare, now);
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
    actions.requests.set(id, decision[2] === "approve" ? 2 : 3);
    const r = seerrRequests(actions).find((x) => x.id === id);
    return send(res, 200, { id, status: r.status, type: r.type, media: { tmdbId: 5000 + r.i, status: r.mediaStatus } });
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
    row("readarr", "readarr", "", key),
    row("prowlarr", "prowlarr", "", key),
    row("transmission", "transmission", "", login),
    row("deluge", "deluge", "", key),
  ];
}

// Start the server on `port` (0 for any free one). Resolves to its base URL
// and a close function.
export function startFakeServices(port = 0, host = "127.0.0.1") {
  const actions = actionState();
  const server = http.createServer((req, res) => handle(req, res, actions));
  // TrueNAS's JSON-RPC API (#230); anything else asking to upgrade is refused.
  server.on("upgrade", (req, socket) => {
    if (new URL(req.url ?? "/", "http://fake.local").pathname === "/truenas/api/current") return truenasRpc(req, socket);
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
