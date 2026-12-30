// Typed client for the Sonarr and Radarr v3 APIs (#191). One implementation —
// the two share nearly every shape — with small per-kind differences where the
// APIs genuinely diverge (episodes vs movies). Server-side only; the API key
// never reaches the browser.
//
// The card answers "what's coming to my library, and what just landed": the
// next couple of weeks of the calendar (upcoming episodes / movie releases),
// the most recent grabs and imports from history, and any health warnings.

import { swrCache } from "../swr-cache";
import { readCappedBytes } from "../fetch-body";
import { dayKeyAt } from "../calendar";
import {
  ServiceError,
  linkBase,
  serviceBase,
  serviceFetch,
  serviceRequest,
  parseJson,
  notTheService,
  throwForStatus,
  runProbe,
  type ProbeResult,
} from "./http";

export type ArrKind = "sonarr" | "radarr";

// `timeZone`: the site's, whose day a film's release is out for (#1485).
export type ArrConfig = { url: string; apiKey: string; openUrl?: string; timeZone?: string };

// One row of the "upcoming" list: a series/movie title, a short qualifier
// (episode code, or the release kind for a movie), and when it airs/releases.
export type ArrUpcomingItem = {
  title: string;
  subtitle: string;
  // The episode's own name, once it has one (#1487).
  name?: string;
  // Air/release time (epoch ms), or null when the record had no usable date.
  at: number | null;
} & ArrArt;

// A row's poster (the service's own https artwork address) and where it
// opens in the service, when the record carried them (#522).
export type ArrArt = { poster?: string; href?: string };

// One row of the "recent" list: something grabbed or imported, newest first.
export type ArrRecentItem = {
  title: string;
  subtitle: string;
  event: "grabbed" | "imported";
  // When the event happened (epoch ms), or null.
  at: number | null;
} & ArrArt;

export type ArrHealthItem = { type: "notice" | "warning" | "error"; message: string };

// One grab or import, for the "this week" counts (#702).
export type ArrActivity = { event: "grabbed" | "imported"; at: number };

export type ArrSnapshot = {
  // The soonest few of what's due in the next two weeks, and how many are due
  // in all, where that's more.
  upcoming: ArrUpcomingItem[];
  coming?: number;
  recent: ArrRecentItem[];
  // Every grab and import of the last ARR_WEEK_DAYS days, which "this week"
  // counts (#702): the list above keeps only its newest rows, so a busy
  // week counted from it read short. Absent when the service couldn't say;
  // the list's rows stand in.
  week?: ArrActivity[];
  // The most severe first, and every error among them (up to
  // HEALTH_ERROR_CAP): the health alert reads the errors (#540).
  health: ArrHealthItem[];
  // The lists this snapshot couldn't read, which are then empty here.
  // Absent when all were read. An unread list is no reading for the alert
  // that watches it: empty would look like every problem passing at once.
  // Its page adds the queue and what's missing (#1398). `history`: neither
  // the week nor the list above, so what landed isn't known at all.
  // `calendar`: what's coming up.
  unread?: ("health" | "history" | "calendar" | "queue" | "missing")[];
  // Of what its page lists, what a card says (#1475, #1486): the downloads in
  // the queue and which are stuck, how much is missing, and the room on the
  // disk with the least. Each absent when it couldn't be read.
  downloads?: { total: number; stuck: ArrStuckDownload[] };
  missingCount?: number;
  leastFree?: number;
};

export const ARR_UPCOMING_CAP = 12;
// Its page lists more of the two weeks (#1398: six, with no word of the rest).
export const ARR_UPCOMING_PAGE_CAP = 60;
// How far back the week's activity is read: the viewer's last seven days,
// counted from the start of their first, in any time zone.
export const ARR_WEEK_DAYS = 8;
// A ceiling on it all the same, against a service that answers with far more.
const ARR_WEEK_CAP = 5000;
// The glance headlines recent grab/import activity over the last week, so keep
// enough recent history for an accurate "this week" count and its bar strip.
export const ARR_RECENT_CAP = 14;
const HEALTH_CAP = 5;
// Errors are kept past the card's five, so the alert sees each one.
const HEALTH_ERROR_CAP = 20;
// How far ahead the "upcoming" window looks.
const UPCOMING_WINDOW_DAYS = 14;
// History page to scan before filtering down to grabs/imports (other event
// types — renames, deletions — are skipped).
const HISTORY_PAGE_SIZE = 25;

// --- Raw API shapes (only the fields the snapshot uses) ---

type RawImage = { coverType?: string; remoteUrl?: string };
type RawSeries = { title?: string; titleSlug?: string; images?: RawImage[] };
type RawMovie = { title?: string; year?: number; tmdbId?: number; images?: RawImage[] };
type RawCalendarEpisode = {
  airDateUtc?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  title?: string;
  series?: RawSeries;
};
type RawCalendarMovie = {
  title?: string;
  year?: number;
  tmdbId?: number;
  images?: RawImage[];
  inCinemas?: string;
  digitalRelease?: string;
  physicalRelease?: string;
  hasFile?: boolean;
};
// A film that's here already isn't coming (#1232's try-out), its disc's day
// or its digital one still ahead of it: as the Media page has it.
const stillComing = (raw: unknown): RawCalendarMovie[] => (Array.isArray(raw) ? (raw as RawCalendarMovie[]).filter((m) => m.hasFile !== true) : []);
type RawHistoryPage = { records?: RawHistoryRecord[] };
type RawHistoryRecord = {
  eventType?: string;
  date?: string;
  series?: RawSeries;
  episode?: { seasonNumber?: number; episodeNumber?: number };
  movie?: RawMovie;
};
type RawHealth = { type?: string; message?: string };

async function arrJson<T>(
  kind: ArrKind,
  cfg: ArrConfig,
  path: string,
  maxBytes?: number
): Promise<T> {
  const base = serviceBase(cfg.url);
  const { res, text } = await serviceRequest(`${base}${path}`, { headers: { "X-Api-Key": cfg.apiKey } }, maxBytes);
  // 401 has exactly one meaning here; say it in the admin's terms.
  throwForStatus(res, { 401: "Invalid API key" });
  return parseJson<T>(text);
}

// The same, of the shape this read always has. Some other service that speaks
// JSON answered every one of them, and read as an *arr with nothing coming up
// and nothing wrong (#1489).
async function arrShaped<T>(kind: ArrKind, cfg: ArrConfig, path: string, is: (raw: unknown) => boolean): Promise<T> {
  const raw = await arrJson<unknown>(kind, cfg, path);
  if (!is(raw)) throw notTheService(kind === "sonarr" ? "Sonarr" : "Radarr");
  return raw as T;
}
const isPage = (raw: unknown) => Array.isArray((raw as RawHistoryPage | null)?.records);

// --- Pure parse helpers ---

const toMs = (s?: string): number | null => {
  if (typeof s !== "string" || s === "") return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
};
const pad2 = (n: number) => String(n).padStart(2, "0");
const seasonEp = (s?: number, e?: number): string =>
  typeof s === "number" && typeof e === "number" ? `S${pad2(s)}E${pad2(e)}` : "";
// Radarr gives a release as its day's UTC midnight, so today is kept the same
// way, by the site's clock: by UTC's, a film out today was gone from what's
// coming up at 7 PM in New York (#1485).
const filmToday = (timeZone?: string) => Date.parse(dayKeyAt(Date.now(), timeZone || "UTC"));
// Earliest first; undated rows sort to the end.
const byAtAsc = (a: { at: number | null }, b: { at: number | null }) =>
  (a.at ?? Infinity) - (b.at ?? Infinity);

// The poster among a record's images: its public https address (the
// service's own copy needs the API key, which never reaches the browser).
function posterOf(images: unknown): string | undefined {
  if (!Array.isArray(images)) return undefined;
  const hit = (images as RawImage[]).find((i) => i?.coverType === "poster");
  const url = typeof hit?.remoteUrl === "string" ? hit.remoteUrl : "";
  return /^https:\/\//.test(url) && url.length <= 500 ? url : undefined;
}
// A series' or movie's poster and its page in the service. `base` is the
// integration's address; without one (the tile's snapshot) there's no link.
function seriesArt(series: RawSeries | undefined, base?: string): ArrArt {
  const poster = posterOf(series?.images);
  const slug = typeof series?.titleSlug === "string" ? series.titleSlug : "";
  return {
    ...(poster ? { poster } : {}),
    ...(base && slug ? { href: `${base}/series/${encodeURIComponent(slug)}` } : {}),
  };
}
function movieArt(movie: RawMovie | undefined, base?: string): ArrArt {
  const poster = posterOf(movie?.images);
  return {
    ...(poster ? { poster } : {}),
    ...(base && typeof movie?.tmdbId === "number" ? { href: `${base}/movie/${movie.tmdbId}` } : {}),
  };
}

export function mapSonarrCalendar(raw: unknown, base?: string, cap: number = ARR_UPCOMING_CAP): ArrUpcomingItem[] {
  const arr = Array.isArray(raw) ? (raw as RawCalendarEpisode[]) : [];
  return arr
    .map((e): ArrUpcomingItem => {
      // Sonarr calls an episode without a name yet "TBA".
      const name = typeof e.title === "string" ? e.title.trim() : "";
      return {
        title: e.series?.title?.trim() || "(unknown series)",
        subtitle: seasonEp(e.seasonNumber, e.episodeNumber),
        ...(name && !/^tba$/i.test(name) ? { name: name.slice(0, 120) } : {}),
        at: toMs(e.airDateUtc),
        ...seriesArt(e.series, base),
      };
    })
    .sort(byAtAsc)
    .slice(0, cap);
}

export function mapRadarrCalendar(raw: unknown, base?: string, cap: number = ARR_UPCOMING_CAP, today: number = filmToday()): ArrUpcomingItem[] {
  return stillComing(raw)
    .map((m): ArrUpcomingItem => {
      // A calendar movie can carry several release dates; show the soonest
      // one still ahead of us, else the soonest overall.
      const dates: { label: string; at: number }[] = [];
      for (const [label, value] of [
        ["Digital", m.digitalRelease],
        ["Physical", m.physicalRelease],
        ["Cinemas", m.inCinemas],
      ] as const) {
        const at = toMs(value);
        if (at !== null) dates.push({ label, at });
      }
      const ahead = dates.filter((d) => d.at >= today).sort((a, b) => a.at - b.at);
      const pick = ahead[0] ?? dates.sort((a, b) => a.at - b.at)[0];
      return {
        title: m.title?.trim() || "(unknown movie)",
        subtitle: [m.year ? String(m.year) : "", pick?.label ?? ""]
          .filter(Boolean)
          .join(" · "),
        at: pick?.at ?? null,
        ...movieArt(m, base),
      };
    })
    .sort(byAtAsc)
    .slice(0, cap);
}

// History event types that count as "imported" (the file landed in the
// library). Grabs are matched separately; every other event is skipped.
const IMPORT_EVENTS = new Set([
  "downloadFolderImported",
  "movieFileImported",
  "episodeFileImported",
  "seriesFolderImported",
]);

// A history record's event as the counts and the list read it, or null for
// one they skip (a rename, a deletion).
function historyEvent(eventType: unknown): ArrActivity["event"] | null {
  const et = typeof eventType === "string" ? eventType : "";
  if (et === "grabbed") return "grabbed";
  if (IMPORT_EVENTS.has(et) || /imported/i.test(et)) return "imported";
  return null;
}

// Exported for the unit tests: the week's grabs and imports from
// /history/since, a plain list of records (#702).
export function mapActivity(raw: unknown): ArrActivity[] {
  if (!Array.isArray(raw)) return [];
  const out: ArrActivity[] = [];
  for (const r of raw as { eventType?: unknown; date?: string }[]) {
    const event = historyEvent(r?.eventType);
    const at = toMs(typeof r?.date === "string" ? r.date : undefined);
    if (event && at !== null) out.push({ event, at });
    if (out.length >= ARR_WEEK_CAP) break;
  }
  return out;
}

export function mapHistory(
  kind: ArrKind,
  raw: unknown,
  cap: number = ARR_RECENT_CAP,
  base?: string
): ArrRecentItem[] {
  const page = (raw ?? {}) as RawHistoryPage;
  const records = Array.isArray(page.records) ? page.records : [];
  const out: ArrRecentItem[] = [];
  for (const r of records) {
    const event = historyEvent(r.eventType);
    if (!event) continue;
    const title =
      kind === "sonarr"
        ? r.series?.title?.trim() || "(unknown)"
        : r.movie?.title?.trim() || "(unknown)";
    const subtitle =
      kind === "sonarr"
        ? seasonEp(r.episode?.seasonNumber, r.episode?.episodeNumber)
        : r.movie?.year
          ? String(r.movie.year)
          : "";
    out.push({
      title,
      subtitle,
      event,
      at: toMs(r.date),
      ...(kind === "sonarr" ? seriesArt(r.series, base) : movieArt(r.movie, base)),
    });
    if (out.length >= cap) break;
  }
  return out;
}

const HEALTH_RANK: Record<ArrHealthItem["type"], number> = { error: 0, warning: 1, notice: 2 };

// Exported for the unit tests. The most severe first (in the service's own
// order within a level), so the cap drops notices before errors; the errors
// themselves are kept up to their own, higher cap.
export function mapHealth(raw: unknown): ArrHealthItem[] {
  if (!Array.isArray(raw)) return [];
  const all = (raw as RawHealth[])
    .filter((h) => !!h && typeof h.message === "string" && h.message !== "")
    .map(
      (h): ArrHealthItem => ({
        // A notice stays one (#491); anything else that isn't explicitly an
        // error reads as a warning.
        type: h.type === "error" || h.type === "notice" ? h.type : "warning",
        message: h.message as string,
      })
    )
    .sort((a, b) => HEALTH_RANK[a.type] - HEALTH_RANK[b.type]);
  const errors = all.filter((h) => h.type === "error").length;
  return all.slice(0, Math.max(HEALTH_CAP, Math.min(errors, HEALTH_ERROR_CAP)));
}

// The detail page (#223) shows a fuller grab/import history than the glance
// card's five most-recent — a bigger page scanned, capped higher.
export const ARR_DETAIL_RECENT_CAP = 30;
const DETAIL_HISTORY_PAGE_SIZE = 60;

export async function getArrSnapshot(
  kind: ArrKind,
  cfg: ArrConfig,
  // The detail read pulls a deeper history; the glance snapshot stays lean.
  // `short`: without what the page reads for itself, whole.
  opts: { recentCap?: number; upcomingCap?: number; historyPageSize?: number; links?: boolean; short?: boolean } = {}
): Promise<ArrSnapshot> {
  // Rows link into the service only on its own page (#522).
  const base = opts.links ? linkBase(cfg) : undefined;
  const recentCap = opts.recentCap ?? ARR_RECENT_CAP;
  const upcomingCap = opts.upcomingCap ?? ARR_UPCOMING_CAP;
  const historyPageSize = opts.historyPageSize ?? HISTORY_PAGE_SIZE;
  const now = Date.now();
  const today = filmToday(cfg.timeZone);
  const start = encodeURIComponent(new Date(kind === "radarr" ? today : now).toISOString());
  const end = encodeURIComponent(
    new Date(now + UPCOMING_WINDOW_DAYS * 86_400_000).toISOString()
  );
  const calendarPath =
    kind === "sonarr"
      ? `/api/v3/calendar?start=${start}&end=${end}&includeSeries=true`
      : `/api/v3/calendar?start=${start}&end=${end}`;
  const historyPath =
    kind === "sonarr"
      ? `/api/v3/history?page=1&pageSize=${historyPageSize}&sortKey=date&sortDirection=descending&includeSeries=true&includeEpisode=true`
      : `/api/v3/history?page=1&pageSize=${historyPageSize}&sortKey=date&sortDirection=descending&includeMovie=true`;

  // The week's activity (#702), every record since ARR_WEEK_DAYS ago.
  const sincePath = `/api/v3/history/since?date=${encodeURIComponent(new Date(now - ARR_WEEK_DAYS * 86_400_000).toISOString())}`;

  const beside = opts.short ? null : besideOf(kind, cfg);
  const [calR, histR, healthR, weekR] = await Promise.allSettled([
    arrShaped<unknown[]>(kind, cfg, calendarPath, Array.isArray),
    arrShaped<RawHistoryPage>(kind, cfg, historyPath, isPage),
    arrShaped<RawHealth[]>(kind, cfg, "/api/v3/health", Array.isArray),
    arrJson<unknown>(kind, cfg, sincePath),
  ]);
  // If every sub-request failed, the service is down or misconfigured (bad key,
  // unreachable host) — surface that as the card's error. If only some failed
  // (one flaky endpoint), show the sections that did load instead of blanking
  // the whole card.
  if (
    calR.status === "rejected" &&
    histR.status === "rejected" &&
    healthR.status === "rejected"
  ) {
    throw calR.reason;
  }
  const upcoming =
    calR.status === "fulfilled"
      ? kind === "sonarr"
        ? mapSonarrCalendar(calR.value, base, upcomingCap)
        : mapRadarrCalendar(calR.value, base, upcomingCap, today)
      : [];
  const calendar = calR.status === "fulfilled" ? calR.value : [];
  const coming = kind === "radarr" ? stillComing(calendar).length : calendar.length;
  const recent =
    histR.status === "fulfilled" ? mapHistory(kind, histR.value, recentCap, base) : [];
  const health = healthR.status === "fulfilled" ? mapHealth(healthR.value) : [];
  const week = weekR.status === "fulfilled" && Array.isArray(weekR.value) ? mapActivity(weekR.value) : null;
  const unread = [
    ...(healthR.status === "rejected" ? ["health" as const] : []),
    ...(histR.status === "rejected" && week === null ? ["history" as const] : []),
    ...(calR.status === "rejected" ? ["calendar" as const] : []),
  ];
  return {
    upcoming,
    ...(coming > upcoming.length ? { coming } : {}),
    recent,
    ...(week ? { week } : {}),
    health,
    ...(unread.length > 0 ? { unread } : {}),
    ...(await beside),
  };
}

// The queue, what's missing and the disks, as a card has them. Each is best
// effort: a card stands on the reads above. The queue is asked for without
// its series and films, a few KB to a row, which only a stuck one needs, to be
// named.
async function besideOf(kind: ArrKind, cfg: ArrConfig): Promise<Pick<ArrSnapshot, "downloads" | "missingCount" | "leastFree">> {
  const [queue, missing, disks] = await Promise.all(
    [queuePath(kind, false), "/api/v3/wanted/missing?page=1&pageSize=1&monitored=true", "/api/v3/diskspace"].map((path) => arrJson<unknown>(kind, cfg, path).catch(() => null))
  );
  const downloads = queue === null ? null : downloadsOf(kind, queue);
  const named = downloads && downloads.stuck.length > 0 ? await getArrStuck(kind, cfg).catch(() => null) : null;
  return {
    ...(downloads ? { downloads: { ...downloads, ...(named ? { stuck: named.stuck } : {}) } } : {}),
    ...countsBeside(missing, disks),
  };
}
const downloadsOf = (kind: ArrKind, queue: unknown): NonNullable<ArrSnapshot["downloads"]> => ({ total: queueCount(kind, queue), stuck: mapStuck(kind, queue).stuck });
function countsBeside(missing: unknown, disks: unknown): Pick<ArrSnapshot, "missingCount" | "leastFree"> {
  const free = mapDisks(disks).map((d) => d.free);
  return {
    ...(missing === null ? {} : { missingCount: total(missing, records(missing).length) }),
    ...(free.length > 0 ? { leastFree: Math.min(...free) } : {}),
  };
}

// --- The detail page's extras (#523): what's downloading, what's wanted
// and missing, and the room left on each root folder. ---

// One download: a season that came as one is one, not a row an episode.
export type ArrQueueItem = {
  title: string;
  // "S04E02", "S01 · 9 episodes"; a film's year.
  subtitle: string;
  // 0–1 of the download, or null when the client hasn't reported a size.
  progress: number | null;
  // "downloading", "paused", "queued", "completed", "warning", "failed".
  status: string;
  // What the *arr says is wrong with a stuck one, in its terms (#799):
  // "Import pending", "Import blocked", "Download failed". Absent otherwise.
  state?: string;
  // The *arr's first message about it, with any path on the server cut
  // (#799): "No files found are eligible for import".
  message?: string;
  // Time left as the service words it ("00:12:30"), or null.
  timeLeft: string | null;
  size: number | null;
} & ArrArt;
export type ArrMissingItem = { title: string; subtitle: string; at: number | null } & ArrArt;
export type ArrDisk = { path: string; free: number; total: number | null };

export type ArrDetail = ArrSnapshot & {
  queue: ArrQueueItem[];
  // The downloads in the queue; the service's own count, in episodes, of one
  // too long to read whole.
  queueTotal: number;
  missing: ArrMissingItem[];
  missingTotal: number;
  disks: ArrDisk[];
  // The library as parts of a whole, for the page's donut; null when the
  // service didn't answer for it.
  library: ArrLibrary | null;
  // The service's own pages, for "Open in Sonarr" (#522).
  links: { home: string; queue: string; missing: string };
};

export type ArrLibrary = {
  // Series or movies in the library.
  count: number;
  // Bytes on disk.
  size: number;
  // What "parts" counts: episodes for Sonarr, movies for Radarr.
  unit: "episodes" | "movies";
  parts: { label: string; value: number }[];
};

// How many downloads the page lists, and every stuck one past that, of how
// many rows are read: one that's stuck can be anywhere in the queue.
export const ARR_QUEUE_CAP = 20;
export const ARR_QUEUE_SCAN = 200;
// Each row brings its whole series or film with it, a few KB apiece.
const QUEUE_MAX_BYTES = 16 * 1024 * 1024;
export const ARR_MISSING_CAP = 8;
const DISK_CAP = 8;

type RawPage<T> = { totalRecords?: number; records?: T[] };
type RawQueueRecord = {
  id?: number;
  // Shared by every episode of one season pack: they're one download.
  downloadId?: string;
  title?: string;
  status?: string;
  trackedDownloadStatus?: string;
  trackedDownloadState?: string;
  statusMessages?: { title?: string; messages?: unknown }[];
  // What the download client says of it: "The download is stalled with no
  // connections".
  errorMessage?: string;
  size?: number;
  sizeleft?: number;
  timeleft?: string;
  series?: RawSeries;
  episode?: { seasonNumber?: number; episodeNumber?: number };
  movie?: RawMovie;
};
type RawMissingRecord = {
  title?: string;
  airDateUtc?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  series?: RawSeries;
  year?: number;
  tmdbId?: number;
  images?: RawImage[];
  digitalRelease?: string;
  physicalRelease?: string;
  inCinemas?: string;
};
type RawDisk = { path?: string; freeSpace?: number; totalSpace?: number };

const records = <T,>(raw: unknown): T[] => {
  const page = (raw ?? {}) as RawPage<T>;
  return Array.isArray(page.records) ? page.records : [];
};
const total = (raw: unknown, fallback: number): number => {
  const n = ((raw ?? {}) as RawPage<unknown>).totalRecords;
  return typeof n === "number" && n >= 0 ? n : fallback;
};

// A stuck download's tracked state, as the *arr names it in its queue (#799).
const TRACKED_STATE: Record<string, string> = {
  importblocked: "Import blocked",
  importpending: "Import pending",
  failedpending: "Download failed",
  failed: "Download failed",
};
// A path on the *arr's server (/downloads/…, D:\…), which says nothing to
// the household and something about the server to anyone: cut to "…".
const SERVER_PATH = /(?<![\w/])(?:[A-Za-z]:\\|\/)[^\s'"]*/g;
const QUEUE_MESSAGE_MAX = 200;

// The first thing the *arr says about a queued download (#799), or nothing.
export function queueMessage(raw: RawQueueRecord["statusMessages"]): string | undefined {
  if (!Array.isArray(raw)) return undefined;
  for (const m of raw) {
    const lines = Array.isArray(m?.messages) ? m.messages : [];
    for (const line of lines) {
      if (typeof line !== "string") continue;
      // The path goes, and the word that led to it: "eligible for import in
      // /downloads/x." reads "eligible for import." (#799's try-out).
      const text = line
        .replace(new RegExp(`(?:\\s+(?:in|at|from|to|under|on))?\\s*${SERVER_PATH.source}`, "g"), (path) => /[.,;:)]+$/.exec(path)?.[0] ?? "")
        .replace(/\s+/g, " ")
        .trim();
      if (text) return text.length > QUEUE_MESSAGE_MAX ? `${text.slice(0, QUEUE_MESSAGE_MAX - 1).trimEnd()}…` : text;
    }
  }
  // Sonarr says some in the title alone, over no messages: "One or more
  // episodes expected in this release were not imported or missing from the
  // release". A title in one piece is a file's or a release's name.
  const said = raw.find((m) => typeof m?.title === "string" && /\S\s+\S/.test(m.title) && !(Array.isArray(m.messages) && m.messages.length > 0));
  return said ? queueMessage([{ messages: [said.title] }]) : undefined;
}

// How a queued download stands. The tracked status says when an import is
// stuck; the plain status says what the download client is doing. One that's
// stuck comes with what's wrong, in the *arr's words (#799), or else the
// download client's.
function queueStanding(r: RawQueueRecord): { status: string; stuck: boolean; state?: string; message?: string } {
  const tracked = (r.trackedDownloadStatus ?? "").toLowerCase();
  const status = tracked === "error" ? "failed" : tracked === "warning" ? "warning" : (r.status ?? "queued").toLowerCase();
  if (status !== "warning" && status !== "failed") return { status, stuck: false };
  const state = TRACKED_STATE[(r.trackedDownloadState ?? "").toLowerCase()];
  const message = queueMessage(r.statusMessages) ?? queueMessage([{ messages: [r.errorMessage] }]);
  return { status, stuck: true, ...(state ? { state } : {}), ...(message ? { message } : {}) };
}

type Download = { key: string; rows: RawQueueRecord[]; name: string; standing: ReturnType<typeof queueStanding> };

// The queue's downloads: a season pack is a row for each of its episodes, all
// with the download client's one id. What's stuck comes first, so the page
// shows what an alert was about (#1398) however long the queue is: what
// failed, then the rest by name. The others keep the *arr's order.
function downloadsIn(kind: ArrKind, raw: unknown): Download[] {
  const byKey = new Map<string, RawQueueRecord[]>();
  for (const r of records<RawQueueRecord>(raw)) {
    const key = r.downloadId || (r.id !== undefined ? `#${r.id}` : "") || downloadName(kind, [r]);
    byKey.set(key, [...(byKey.get(key) ?? []), r]);
  }
  const all = [...byKey].map(([key, rows]): Download => {
    const standings = rows.map(queueStanding);
    return { key, rows, name: downloadName(kind, rows), standing: standings.find((s) => s.stuck) ?? standings[0] };
  });
  const rank = (d: Download) => (d.standing.stuck ? (d.standing.status === "failed" ? 0 : 1) : 2);
  return all.sort((a, b) => rank(a) - rank(b) || (a.standing.stuck ? a.name.localeCompare(b.name, "en", { numeric: true }) : 0));
}

const oneSeason = (rows: RawQueueRecord[]): string => {
  const season = rows[0].episode?.seasonNumber;
  return typeof season === "number" && rows.every((r) => r.episode?.seasonNumber === season) ? `S${pad2(season)}` : "";
};

// "Slow Horses S04E02", "Severance S01 (9 episodes)", "Dune: Part Two"; the
// release's own name for one that isn't matched to anything yet.
function downloadName(kind: ArrKind, rows: RawQueueRecord[]): string {
  const first = rows[0];
  const title = (kind === "sonarr" ? first.series?.title : first.movie?.title)?.trim();
  if (!title) return first.title?.trim() || "(unknown)";
  if (kind === "radarr") return title;
  if (rows.length === 1) return `${title} ${seasonEp(first.episode?.seasonNumber, first.episode?.episodeNumber)}`.trim();
  return [title, oneSeason(rows), `(${rows.length} episodes)`].filter(Boolean).join(" ");
}

export function mapQueue(kind: ArrKind, raw: unknown, base?: string): ArrQueueItem[] {
  return downloadsIn(kind, raw)
    .filter((d, i) => d.standing.stuck || i < ARR_QUEUE_CAP)
    .map(({ rows, standing: { status, stuck, state, message } }): ArrQueueItem => {
      // Each row of a season has the whole download's size and progress.
      const r = rows[0];
      const size = typeof r.size === "number" && r.size > 0 ? r.size : null;
      const left = typeof r.sizeleft === "number" ? r.sizeleft : null;
      const title = (kind === "sonarr" ? r.series?.title : r.movie?.title)?.trim();
      return {
        title: title || r.title?.trim() || "(unknown)",
        subtitle: !title
          ? `Not matched to a ${kind === "sonarr" ? "series" : "movie"}`
          : kind === "radarr"
            ? r.movie?.year
              ? String(r.movie.year)
              : ""
            : rows.length > 1
              ? [oneSeason(rows), `${rows.length} episodes`].filter(Boolean).join(" · ")
              : seasonEp(r.episode?.seasonNumber, r.episode?.episodeNumber),
        progress: size !== null && left !== null ? Math.min(1, Math.max(0, 1 - left / size)) : null,
        status,
        ...(state ? { state } : {}),
        ...(message ? { message } : {}),
        // Sonarr gives a download that's done "00:00:00", which read "1m
        // left" beside "Import blocked" (#1398).
        timeLeft: !stuck && typeof r.timeleft === "string" && /[1-9]/.test(r.timeleft) ? r.timeleft : null,
        size,
        ...(kind === "sonarr" ? seriesArt(r.series, base) : movieArt(r.movie, base)),
      };
    });
}

// The downloads a queue holds, or the *arr's count of one read in part.
function queueCount(kind: ArrKind, raw: unknown): number {
  const read = records<RawQueueRecord>(raw).length;
  const all = total(raw, read);
  return all > read ? all : downloadsIn(kind, raw).length;
}

// --- What's stuck in the queue, for the alert (#1398) ---

// A download that failed, or that needs a look before it's imported: the
// ones its page marks so.
export type ArrStuckDownload = {
  // The download client's id for it, which stays the same as it's retried.
  key: string;
  // "Slow Horses S04E02", "Severance S01 (9 episodes)", "Dune: Part Two".
  name: string;
  failed: boolean;
  state?: string;
  message?: string;
};
export type ArrStuckQueue = {
  stuck: ArrStuckDownload[];
  // Whether the whole queue was read. One longer than ARR_QUEUE_SCAN may
  // hold more of them than are listed.
  complete: boolean;
};

export function mapStuck(kind: ArrKind, raw: unknown): ArrStuckQueue {
  const read = records<RawQueueRecord>(raw).length;
  return {
    stuck: downloadsIn(kind, raw)
      .filter((d) => d.standing.stuck)
      .map(({ key, name, standing: { status, state, message } }) => ({
        key,
        name,
        failed: status === "failed" || state === "Download failed",
        ...(state ? { state } : {}),
        ...(message ? { message } : {}),
      })),
    complete: total(raw, read) <= read,
  };
}

// With what isn't matched to a series or a film, which the *arr leaves out
// unless it's asked: that's one kind of stuck, and nothing showed it (#1398).
const queuePath = (kind: ArrKind, named = true) =>
  `/api/v3/queue?page=1&pageSize=${ARR_QUEUE_SCAN}&${
    kind === "sonarr" ? `${named ? "includeSeries=true&includeEpisode=true&" : ""}includeUnknownSeriesItems=true` : `${named ? "includeMovie=true&" : ""}includeUnknownMovieItems=true`
  }`;

export async function getArrStuck(kind: ArrKind, cfg: ArrConfig): Promise<ArrStuckQueue> {
  return mapStuck(kind, await arrJson<unknown>(kind, cfg, queuePath(kind), QUEUE_MAX_BYTES));
}

export function mapMissing(kind: ArrKind, raw: unknown, base?: string): ArrMissingItem[] {
  return records<RawMissingRecord>(raw)
    .slice(0, ARR_MISSING_CAP)
    .map((r): ArrMissingItem =>
      kind === "sonarr"
        ? {
            title: r.series?.title?.trim() || "(unknown series)",
            subtitle: seasonEp(r.seasonNumber, r.episodeNumber),
            at: toMs(r.airDateUtc),
            ...seriesArt(r.series, base),
          }
        : {
            title: r.title?.trim() || "(unknown movie)",
            subtitle: r.year ? String(r.year) : "",
            at: toMs(r.digitalRelease) ?? toMs(r.physicalRelease) ?? toMs(r.inCinemas),
            ...movieArt(r, base),
          }
    );
}

export function mapDisks(raw: unknown): ArrDisk[] {
  if (!Array.isArray(raw)) return [];
  return (raw as RawDisk[])
    .filter((d) => typeof d.path === "string" && d.path !== "" && typeof d.freeSpace === "number")
    .slice(0, DISK_CAP)
    .map((d) => ({
      path: d.path as string,
      free: d.freeSpace as number,
      total: typeof d.totalSpace === "number" && d.totalSpace > 0 ? d.totalSpace : null,
    }));
}

type RawLibrarySeries = {
  statistics?: { episodeFileCount?: number; episodeCount?: number; totalEpisodeCount?: number; sizeOnDisk?: number };
};
type RawLibraryMovie = { hasFile?: boolean; monitored?: boolean; isAvailable?: boolean; sizeOnDisk?: number };
const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

// Sonarr: episodes on disk, aired and monitored but missing, and the rest
// (not aired yet, or not monitored). Radarr: movies downloaded, missing,
// not out yet, and not monitored.
export function mapLibrary(kind: ArrKind, raw: unknown): ArrLibrary | null {
  if (!Array.isArray(raw)) return null;
  if (kind === "sonarr") {
    let onDisk = 0;
    let missing = 0;
    let rest = 0;
    let size = 0;
    for (const s of raw as RawLibrarySeries[]) {
      const st = s?.statistics ?? {};
      const have = n(st.episodeFileCount);
      const wanted = Math.max(n(st.episodeCount), have);
      onDisk += have;
      missing += wanted - have;
      rest += Math.max(0, n(st.totalEpisodeCount) - wanted);
      size += n(st.sizeOnDisk);
    }
    return {
      count: raw.length,
      size,
      unit: "episodes",
      parts: [
        { label: "On disk", value: onDisk },
        { label: "Missing", value: missing },
        { label: "Unaired or unmonitored", value: rest },
      ],
    };
  }
  const tally = { downloaded: 0, missing: 0, unreleased: 0, unmonitored: 0 };
  let size = 0;
  for (const m of raw as RawLibraryMovie[]) {
    size += n(m?.sizeOnDisk);
    if (m?.hasFile) tally.downloaded += 1;
    else if (!m?.monitored) tally.unmonitored += 1;
    else if (m?.isAvailable) tally.missing += 1;
    else tally.unreleased += 1;
  }
  return {
    count: raw.length,
    size,
    unit: "movies",
    parts: [
      { label: "Downloaded", value: tally.downloaded },
      { label: "Missing", value: tally.missing },
      { label: "Not out yet", value: tally.unreleased },
      { label: "Not monitored", value: tally.unmonitored },
    ],
  };
}

// The library is the largest read and the slowest to change, so it's kept
// for ten minutes while the page refreshes the rest every half minute
// (#531). Keyed by kind and address: a stale-while-revalidate entry, so a
// failed refresh keeps the last library.
const libraries = swrCache<ArrLibrary>("arrLibrary", 10 * 60_000);
// The whole library at once: a series is about 4 KB of it, and a film, with
// its file, more, so a thousand don't fit the usual 4 MB.
const LIBRARY_MAX_BYTES = 32 * 1024 * 1024;
async function libraryOf(kind: ArrKind, cfg: ArrConfig): Promise<ArrLibrary | null> {
  const key = `${kind}|${serviceBase(cfg.url)}`;
  const value = await libraries.get(key, async () => {
    try {
      return mapLibrary(kind, await arrJson<unknown>(kind, cfg, kind === "sonarr" ? "/api/v3/series" : "/api/v3/movie", LIBRARY_MAX_BYTES)) ?? undefined;
    } catch {
      return undefined;
    }
  });
  return value ?? null;
}

// The detail read: the snapshot with a deeper recent history and rows that
// link into the service, plus the queue, what's missing and the disks. Each
// extra is best effort: one that fails leaves its section empty.
export async function getArrDetail(kind: ArrKind, cfg: ArrConfig): Promise<ArrDetail> {
  const base = linkBase(cfg);
  const [snapshot, library, queueR, missingR, diskR] = await Promise.all([
    getArrSnapshot(kind, cfg, {
      recentCap: ARR_DETAIL_RECENT_CAP,
      upcomingCap: ARR_UPCOMING_PAGE_CAP,
      historyPageSize: DETAIL_HISTORY_PAGE_SIZE,
      links: true,
      short: true,
    }),
    libraryOf(kind, cfg),
    arrJson<unknown>(kind, cfg, queuePath(kind), QUEUE_MAX_BYTES).catch(() => null),
    ...[
      `/api/v3/wanted/missing?page=1&pageSize=${ARR_MISSING_CAP}&sortKey=${kind === "sonarr" ? "airDateUtc" : "digitalRelease"}&sortDirection=descending&monitored=true${kind === "sonarr" ? "&includeSeries=true" : ""}`,
      "/api/v3/diskspace",
    ].map((path) => arrJson<unknown>(kind, cfg, path).catch(() => null)),
  ]);
  const missing = mapMissing(kind, missingR, base);
  // What couldn't be read is said, not shown as none: "The queue is empty",
  // over ten that were stuck (#1398).
  const unread = [...(snapshot.unread ?? []), ...(queueR === null ? ["queue" as const] : []), ...(missingR === null ? ["missing" as const] : [])];
  return {
    ...snapshot,
    ...(unread.length > 0 ? { unread } : {}),
    // So the page's own verdict is its card's.
    ...(queueR === null ? {} : { downloads: downloadsOf(kind, queueR) }),
    ...countsBeside(missingR, diskR),
    queue: mapQueue(kind, queueR, base),
    queueTotal: queueCount(kind, queueR),
    missing,
    missingTotal: total(missingR, missing.length),
    disks: mapDisks(diskR),
    library,
    links: { home: base, queue: `${base}/activity/queue`, missing: `${base}/wanted/missing` },
  };
}

// --- What's coming, for the household's Media page (#840) ---
//
// The calendar the card reads, over the household's horizon: this week's
// episodes, and the films of the next three months. Each row by its own
// name and year, and its poster by the *arr's own copy of it, named by the
// series' or film's id the *arr gave, so the page fetches it through
// CtrlCenter and never from elsewhere.

export type ArrComingItem = {
  id: string;
  name: string;
  year: number | null;
  // "S02E03 · The Hollow" for an episode; nothing for a film.
  detail: string;
  // When an episode airs; a film's soonest release in `releases`.
  at: number | null;
  // A film's releases from yesterday on, each as the day it names, kept as
  // that day's UTC midnight (Radarr keeps a date as an instant): the page
  // shows the next one from its own today, which a reader's zone can put a
  // day either side of UTC's.
  releases?: ArrRelease[];
  // Whether Radarr has the film's file already: it's out, not coming.
  hasFile?: boolean;
  // The series' or film's id in the *arr, for its poster.
  image: string | null;
  // Which episode or film it is, whichever *arr lists it: an HD and a 4K
  // Sonarr list the same episode, which the page shows once. By the
  // series' TheTVDB id or the film's TMDB id, which every *arr names it
  // by, else its title and year; an episode by its season and number too.
  same: string;
  // An episode's series, as `same` names it, and its season and number:
  // the page makes a show's episodes on one day one card.
  series?: string;
  season?: number;
  episode?: number;
};

// How a film comes out: in cinemas, digitally, or on disc.
export type ArrReleaseKind = "Cinemas" | "Digital" | "Physical";
export type ArrRelease = { kind: ArrReleaseKind; at: number };
export const RELEASE_KINDS: readonly ArrReleaseKind[] = ["Cinemas", "Digital", "Physical"];

// What one *arr gives the page at most: a busy week of television whole
// (#840's try-out: 150 episodes stopped at 24), and three months of films
// still to come. What a cap leaves out is counted (capComing), for the
// page's "And N more".
export const SONARR_COMING_CAP = 500;
export const RADARR_COMING_CAP = 200;
// With `includeSeries`, Sonarr sends each episode with its whole series.
const COMING_MAX_BYTES = 16 * 1024 * 1024;
export const SONARR_COMING_DAYS = 7;
export const RADARR_COMING_DAYS = 90;
// An episode that aired in the last day is still this week's news.
const DAY_MS = 86_400_000;
const COMING_BACK_MS = DAY_MS;

// The id the *arr's poster is fetched by (/api/v3/mediacover/<id>/…): the
// series' or film's own id, when the record lists a poster. The calendar's
// images carry only the artwork's address elsewhere (TheTVDB, TMDB), never
// the *arr's own copy, as a real Sonarr 4 and Radarr 6 answer it; that
// copy is named by the id alone.
export function posterId(id: unknown, images: unknown): string | null {
  if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || id > 999_999_999) return null;
  const listed = Array.isArray(images) && (images as { coverType?: unknown }[]).some((i) => i?.coverType === "poster");
  return listed ? String(id) : null;
}
const yearOf = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 1800 && v < 3000 ? v : null);
const text = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const idOf = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? String(v) : "");
// A title as two *arrs may write it differently: case and spacing aside.
const titleKey = (title: string) => title.toLowerCase().replace(/\s+/g, " ");

// A show's TVDB identity works across Sonarr instances. Local series ids do not.
export function episodeSeries(title: string, year: unknown, tvdbId: unknown): string {
  const tvdb = idOf(tvdbId);
  return tvdb ? `tvdb:${tvdb}` : `title:${titleKey(title)}\n${yearOf(year) ?? ""}`;
}

export function mapSonarrComing(raw: unknown): ArrComingItem[] {
  const list = Array.isArray(raw)
    ? (raw as (RawCalendarEpisode & { id?: unknown; seriesId?: unknown; series?: RawSeries & { id?: unknown; year?: unknown; images?: unknown; tvdbId?: unknown } })[])
    : [];
  return list
    .flatMap((e): ArrComingItem[] => {
      if (!e || typeof e !== "object") return [];
      const code = seasonEp(e.seasonNumber, e.episodeNumber);
      const id = typeof e.id === "number" ? String(e.id) : `${text(e.series?.title, 60)}-${code}`;
      const name = text(e.series?.title) || "(unknown series)";
      const year = yearOf(e.series?.year);
      // Sonarr calls an episode without a name yet "TBA".
      const title = /^tba$/i.test(text(e.title)) ? "" : text(e.title);
      const at = toMs(e.airDateUtc);
      const series = episodeSeries(name, year, e.series?.tvdbId);
      return [
        {
          id,
          name,
          year,
          detail: [code, title].filter(Boolean).join(" · "),
          at,
          image: posterId(e.seriesId ?? e.series?.id, e.series?.images),
          same: `${series}\n${code || `${titleKey(title)}\n${at ?? ""}`}`,
          series,
          ...(code ? { season: e.seasonNumber, episode: e.episodeNumber } : {}),
        },
      ];
    })
    .sort(byAtAsc);
}

// A film on Radarr's calendar, as a real Radarr 5 and 6 answer it: its
// dates as instants at the UTC midnight of the day each names
// ("2026-12-19T00:00:00Z"), any of them left out while it isn't known, and
// `hasFile` once Radarr has the film.
export function mapRadarrComing(raw: unknown, now = Date.now()): ArrComingItem[] {
  const list = Array.isArray(raw) ? (raw as (RawCalendarMovie & { id?: unknown; hasFile?: unknown })[]) : [];
  const yesterday = Math.floor(now / DAY_MS) * DAY_MS - DAY_MS;
  return list
    .flatMap((m): ArrComingItem[] => {
      if (!m || typeof m !== "object") return [];
      // Its releases from UTC's yesterday on: what's past everywhere is no
      // news. The page picks the next from its own today.
      const releases = (
        [
          ["Cinemas", toMs(m.inCinemas)],
          ["Digital", toMs(m.digitalRelease)],
          ["Physical", toMs(m.physicalRelease)],
        ] as const
      ).flatMap(([kind, t]): ArrRelease[] => {
        const day = t === null ? null : Math.floor(t / DAY_MS) * DAY_MS;
        return day !== null && day >= yesterday ? [{ kind, at: day }] : [];
      });
      if (releases.length === 0) return [];
      const name = text(m.title) || "(unknown movie)";
      const year = yearOf(m.year);
      const tmdb = idOf(m.tmdbId);
      return [
        {
          id: typeof m.id === "number" ? String(m.id) : `${text(m.title, 60)}-${m.year ?? ""}`,
          name,
          year,
          detail: "",
          at: Math.min(...releases.map((r) => r.at)),
          releases,
          hasFile: m.hasFile === true,
          image: posterId(m.id, m.images),
          same: tmdb ? `tmdb:${tmdb}` : `title:${titleKey(name)}\n${year ?? ""}`,
        },
      ];
    })
    .sort(byAtAsc);
}

// One *arr's list as the page keeps it, soonest first, and how many the
// cap left out. A Sonarr's episodes up to SONARR_COMING_CAP. A Radarr's
// films it hasn't got up to RADARR_COMING_CAP, so those it has (often its
// disc releases of films long downloaded) never take a coming one's place
// (#840's review); those are kept besides, outside the cap and bounded by
// the read's size, as the page leaves out a film any Radarr has.
export function capComing(kind: ArrKind, items: readonly ArrComingItem[]): { items: ArrComingItem[]; cut: number } {
  if (kind === "sonarr") return { items: items.slice(0, SONARR_COMING_CAP), cut: Math.max(0, items.length - SONARR_COMING_CAP) };
  const coming = items.filter((i) => !i.hasFile);
  return { items: [...coming.slice(0, RADARR_COMING_CAP), ...items.filter((i) => i.hasFile)].sort(byAtAsc), cut: Math.max(0, coming.length - RADARR_COMING_CAP) };
}

export async function getArrComing(kind: ArrKind, cfg: ArrConfig, now = Date.now()): Promise<{ items: ArrComingItem[]; cut: number }> {
  // A film's dates are days: from UTC's yesterday, where a reader's today
  // may still be.
  const start = encodeURIComponent(new Date(kind === "sonarr" ? now - COMING_BACK_MS : Math.floor(now / DAY_MS) * DAY_MS - DAY_MS).toISOString());
  const days = kind === "sonarr" ? SONARR_COMING_DAYS : RADARR_COMING_DAYS;
  const end = encodeURIComponent(new Date(now + days * 86_400_000).toISOString());
  const { res, text: body } = await serviceRequest(
    `${serviceBase(cfg.url)}/api/v3/calendar?start=${start}&end=${end}${kind === "sonarr" ? "&includeSeries=true" : ""}`,
    { headers: { "X-Api-Key": cfg.apiKey } },
    COMING_MAX_BYTES
  );
  throwForStatus(res, { 401: "Invalid API key" });
  const raw = parseJson<unknown>(body);
  // Something else at that address, answering in JSON of its own: that's
  // not "nothing coming".
  if (!Array.isArray(raw)) throw new ServiceError(`The address doesn't answer as a ${kind === "sonarr" ? "Sonarr" : "Radarr"} does`);
  return capComing(kind, kind === "sonarr" ? mapSonarrComing(raw) : mapRadarrComing(raw, now));
}

// A series' or film's poster from the *arr's own copy (#840), by its id
// alone, with the key, so the browser never needs it; the smaller copy the
// *arr keeps, read capped as it arrives, and only a raster image passed on.
export const ARR_POSTER_MAX_BYTES = 2 * 1024 * 1024;
const POSTER_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export async function arrPoster(kind: ArrKind, cfg: ArrConfig, id: string): Promise<{ type: string; body: Uint8Array<ArrayBuffer> }> {
  if (!/^\d{1,9}$/.test(id)) throw new ServiceError("Not a poster");
  const res = await serviceFetch(`${serviceBase(cfg.url)}/api/v3/mediacover/${id}/poster-250.jpg`, {
    headers: { "X-Api-Key": cfg.apiKey },
  });
  const refuse = async (e: unknown): Promise<never> => {
    await res.body?.cancel().catch(() => undefined);
    throw e;
  };
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  try {
    throwForStatus(res, { 401: "Invalid API key" });
    if (!POSTER_TYPES.has(type)) throw new ServiceError("Not an image");
  } catch (e) {
    return refuse(e);
  }
  const bytes = await readCappedBytes(res, ARR_POSTER_MAX_BYTES);
  if (bytes === null) return refuse(new ServiceError("Response too large"));
  return { type, body: new Uint8Array(bytes) };
}

// Fresh reachability check for the admin's "Test connection" button. The
// system/status endpoint requires the API key and names the app, so success
// proves both the key and that it's really a Sonarr/Radarr on the other end.
export async function probeArr(
  kind: ArrKind,
  cfg: ArrConfig
): Promise<ProbeResult> {
  return runProbe(kind, async () => {
    const status = await arrShaped<{ appName?: string; version: string }>(kind, cfg, "/api/v3/system/status", (raw) => typeof (raw as { version?: unknown } | null)?.version === "string");
    return `${status.appName || (kind === "sonarr" ? "Sonarr" : "Radarr")} ${status.version}`.trim();
  });
}
