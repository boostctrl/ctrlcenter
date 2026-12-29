// Typed client for the Seerr API (#196). Seerr is the unified successor to
// Overseerr and Jellyseerr (the two projects merged in 2026); it keeps their
// `/api/v1` API and `X-Api-Key` auth, so one client covers a Seerr instance
// migrated from either. Server-side only — calls happen inside admin-gated
// routes via the monitor cache, and the API key never reaches the browser.
//
// The card answers "what's waiting on me to approve": the pending-request
// count and a capped list of the most recent requests, each with its title,
// who asked, and where it stands. A request payload carries only the media's
// tmdbId, not its title, so each shown request's title is resolved with a
// follow-up movie/tv lookup (bounded by the list cap, failures tolerated).

import {
  linkBase,
  serviceBase,
  serviceRequest,
  parseJson,
  notTheService,
  throwForStatus,
  runProbe,
  type ProbeResult,
} from "./http";

export type SeerrConfig = { url: string; apiKey: string; openUrl?: string };

// A request's standing: its approval state, or — once approved — how far the
// media has progressed toward being available.
export type SeerrRequestStatus =
  | "pending"
  | "declined"
  | "approved"
  | "processing"
  | "available"
  | "failed";

export type SeerrRequest = {
  // The request's id — what the approve/decline actions target (#202). A row
  // is actionable only while it's pending.
  id: number;
  title: string;
  requester: string;
  type: "movie" | "tv";
  status: SeerrRequestStatus;
  // When the request was made (epoch ms), or null.
  at: number | null;
  // A request for the 4K server, and a series' seasons asked for (#800), as
  // Seerr shows them before approving.
  is4k?: true;
  seasons?: number[];
  // On the page only (#522): the title's poster, and its page in Seerr.
  poster?: string;
  href?: string;
};

export type SeerrSnapshot = {
  pending: number;
  processing: number;
  available: number;
  declined: number;
  // All of them: what's none of the four failed.
  totalRequests: number;
  requests: SeerrRequest[];
};

export const SEERR_REQUEST_CAP = 6;

// The page's read (#511): the requests waiting for approval, which are what
// ask something of the admin, and a longer run of the latest.
export type SeerrDetail = SeerrSnapshot & { waiting: SeerrRequest[] };
export const SEERR_DETAIL_RECENT = 15;
export const SEERR_DETAIL_WAITING = 20;

// --- Raw API shapes (only the fields the snapshot uses) ---

type RawCount = {
  pending?: number;
  approved?: number;
  declined?: number;
  processing?: number;
  available?: number;
  completed?: number;
  total?: number;
};
// Seerr turns a request into a completed one once what it asked for is there,
// and counts only the others as available: "Available" said 1 of 41.
const availableOf = (c: RawCount) => num(c.available) + num(c.completed);
type RawRequestPage = { results?: RawRequest[] };
type RawRequest = {
  id?: number;
  // 1 = pending approval, 2 = approved, 3 = declined, 4 = failed,
  // 5 = completed: what it asked for is there.
  status?: number;
  type?: string;
  createdAt?: string;
  is4k?: boolean;
  seasons?: { seasonNumber?: number }[];
  media?: {
    tmdbId?: number;
    mediaType?: string;
    // 2 = pending, 3 = processing, 4 = partially available, 5 = available;
    // `status4k` the same of its 4K copy.
    status?: number;
    status4k?: number;
  };
  requestedBy?: {
    displayName?: string;
    username?: string;
    plexUsername?: string;
  };
};

const num = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
const toMs = (s?: string): number | null => {
  if (typeof s !== "string" || s === "") return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
};

// Combine the request's approval state with the media's availability into the
// single status the card shows: a declined/pending request reads as such; an
// approved one reflects how far the download has progressed.
//
// Approved and not yet available is what Seerr itself counts as processing
// (its request count, and its Processing filter), whether or not the
// download has started (#1072): rows that said "Approved" for some of them
// stood under a Processing figure that counted them. A 4K request goes by
// its 4K copy, as Seerr counts it: the HD one being there doesn't make it
// available.
export function requestStatus(raw: RawRequest): SeerrRequestStatus {
  if (raw.status === 3) return "declined";
  if (raw.status === 1) return "pending";
  if (raw.status === 4) return "failed";
  if (raw.status === 5) return "available";
  const media = raw.is4k === true ? (raw.media?.status4k ?? raw.media?.status) : raw.media?.status;
  if (media === 5) return "available";
  if (raw.status === 2 || media === 4 || media === 3) return "processing";
  // An unexpected code: the media's progress said nothing either.
  return "approved";
}

function requester(raw: RawRequest): string {
  const u = raw.requestedBy;
  return (
    u?.displayName?.trim() ||
    u?.plexUsername?.trim() ||
    u?.username?.trim() ||
    "(unknown)"
  );
}

// Exported for the unit tests: fold one raw request + its resolved title into
// the card's row shape.
export function mapSeerrRequest(raw: RawRequest, title: string): SeerrRequest {
  return {
    id: typeof raw.id === "number" ? raw.id : 0,
    title,
    requester: requester(raw),
    type: raw.type === "tv" ? "tv" : "movie",
    status: requestStatus(raw),
    at: toMs(raw.createdAt),
    ...(raw.is4k === true ? { is4k: true as const } : {}),
    ...(raw.type === "tv" && Array.isArray(raw.seasons)
      ? (() => {
          const seasons = [...new Set(raw.seasons.map((s) => s?.seasonNumber).filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0))].sort((a, b) => a - b);
          return seasons.length > 0 ? { seasons } : {};
        })()
      : {}),
  };
}

// Seerr answers 403 to a bad API key.
const KEY_ERRORS = { 403: "Invalid API key" };

async function seerrJson<T>(cfg: SeerrConfig, path: string): Promise<T> {
  const base = serviceBase(cfg.url);
  const { res, text } = await serviceRequest(`${base}${path}`, {
    headers: { "X-Api-Key": cfg.apiKey },
  });
  throwForStatus(res, KEY_ERRORS);
  return parseJson<T>(text);
}

// Resolve a request's media title (and its poster, #522) from its tmdbId.
// Best-effort: a failed or title-less lookup falls back to a stable
// placeholder, never failing the whole snapshot over one unresolved item.
async function resolveMedia(cfg: SeerrConfig, raw: RawRequest): Promise<{ title: string; poster?: string }> {
  const tmdbId = raw.media?.tmdbId;
  const type = raw.type === "tv" ? "tv" : "movie";
  if (typeof tmdbId !== "number") {
    return { title: type === "tv" ? "TV request" : "Movie request" };
  }
  try {
    const detail = await seerrJson<{ title?: string; name?: string; posterPath?: string }>(
      cfg,
      `/api/v1/${type}/${tmdbId}`
    );
    // Movies report `title`, TV reports `name`.
    const name = (detail.title ?? detail.name ?? "").trim();
    // TMDB's public artwork, at a row's size.
    const path = typeof detail.posterPath === "string" && /^\/[\w.-]+$/.test(detail.posterPath) ? detail.posterPath : "";
    if (name) return { title: name, ...(path ? { poster: `https://image.tmdb.org/t/p/w154${path}` } : {}) };
  } catch {
    // fall through to the placeholder
  }
  return { title: `${type === "tv" ? "TV" : "Movie"} #${tmdbId}` };
}
const resolveTitle = async (cfg: SeerrConfig, raw: RawRequest) => (await resolveMedia(cfg, raw)).title;

// How many requests there are of each kind, which some other service that
// speaks JSON doesn't count: that read as a Seerr with none (#1489).
async function readCount(cfg: SeerrConfig): Promise<RawCount> {
  const count = await seerrJson<RawCount | null>(cfg, "/api/v1/request/count");
  if (typeof count?.total !== "number" && typeof count?.pending !== "number") throw notTheService("Seerr");
  return count;
}

export async function getSeerrSnapshot(cfg: SeerrConfig): Promise<SeerrSnapshot> {
  const [count, page] = await Promise.all([
    readCount(cfg),
    seerrJson<RawRequestPage>(
      cfg,
      `/api/v1/request?take=${SEERR_REQUEST_CAP}&skip=0&sort=added`
    ),
  ]);
  const rows = Array.isArray(page.results) ? page.results : [];
  const requests = await Promise.all(
    rows.map(async (raw) => mapSeerrRequest(raw, await resolveTitle(cfg, raw)))
  );
  return {
    pending: num(count.pending),
    processing: num(count.processing),
    available: availableOf(count),
    declined: num(count.declined),
    totalRequests: num(count.total),
    requests,
  };
}

// The page's read (#511). One title lookup per media, however many of the
// requests shown name it.
export async function getSeerrDetail(cfg: SeerrConfig): Promise<SeerrDetail> {
  const [count, page, pending] = await Promise.all([
    readCount(cfg),
    seerrJson<RawRequestPage>(cfg, `/api/v1/request?take=${SEERR_DETAIL_RECENT}&skip=0&sort=added`),
    seerrJson<RawRequestPage>(
      cfg,
      `/api/v1/request?take=${SEERR_DETAIL_WAITING}&skip=0&sort=added&filter=pending`
    ),
  ]);
  const base = linkBase(cfg);
  const media = new Map<string, Promise<{ title: string; poster?: string }>>();
  const mediaOf = (raw: RawRequest) => {
    const key = `${raw.type === "tv" ? "tv" : "movie"}:${raw.media?.tmdbId ?? `request-${raw.id}`}`;
    let found = media.get(key);
    if (!found) media.set(key, (found = resolveMedia(cfg, raw)));
    return found;
  };
  const rows = (p: RawRequestPage) => (Array.isArray(p.results) ? p.results : []);
  // Each row with its poster and its page in Seerr.
  const map = (list: RawRequest[]) =>
    Promise.all(
      list.map(async (raw) => {
        const { title, poster } = await mediaOf(raw);
        const tmdbId = raw.media?.tmdbId;
        return {
          ...mapSeerrRequest(raw, title),
          ...(poster ? { poster } : {}),
          ...(typeof tmdbId === "number" ? { href: `${base}/${raw.type === "tv" ? "tv" : "movie"}/${tmdbId}` } : {}),
        };
      })
    );
  const [requests, waiting] = await Promise.all([
    map(rows(page)),
    // Seerr's filter decides what's pending; the status check keeps a
    // version that ignores the filter from listing everything here.
    map(rows(pending).filter((raw) => requestStatus(raw) === "pending")),
  ]);
  return {
    pending: num(count.pending),
    processing: num(count.processing),
    available: availableOf(count),
    declined: num(count.declined),
    totalRequests: num(count.total),
    requests,
    waiting,
  };
}

// --- Write actions (#202) ---
//
// Approve or decline a pending request. Both are keyed POSTs to the request's
// own endpoint; Seerr answers with the updated request, which the card doesn't
// need — a 2xx is success. Reachable only through the admin-gated
// /api/monitor/action route, behind the allowActions opt-in.
async function seerrAction(cfg: SeerrConfig, path: string): Promise<void> {
  const base = serviceBase(cfg.url);
  const { res } = await serviceRequest(`${base}${path}`, {
    method: "POST",
    headers: { "X-Api-Key": cfg.apiKey },
  });
  throwForStatus(res, KEY_ERRORS);
}

export function approveRequest(cfg: SeerrConfig, id: number): Promise<void> {
  return seerrAction(cfg, `/api/v1/request/${id}/approve`);
}

export function declineRequest(cfg: SeerrConfig, id: number): Promise<void> {
  return seerrAction(cfg, `/api/v1/request/${id}/decline`);
}

// --- Requesting from the command palette (#546) ---
//
// "request dune" searches Seerr for what can be requested; picking one asks
// for it, as the admin, whose request Seerr approves itself. A series is
// asked for whole.
export type SeerrFound = { mediaType: "movie" | "tv"; mediaId: number; title: string; year: string };
type RawFound = {
  id?: number;
  mediaType?: string;
  title?: string;
  name?: string;
  releaseDate?: string;
  firstAirDate?: string;
  mediaInfo?: { status?: number };
};
// Seerr's media statuses: 2 pending, 3 processing, 4 partly and 5 fully
// available. Partly available can still be asked for (more seasons).
const ASKED_FOR = new Set([2, 3, 5]);
export const SEERR_FOUND_CAP = 6;

export async function searchSeerr(cfg: SeerrConfig, query: string): Promise<SeerrFound[]> {
  const data = await seerrJson<{ results?: RawFound[] }>(cfg, `/api/v1/search?query=${encodeURIComponent(query)}&page=1`);
  return (data.results ?? [])
    .filter((r) => (r.mediaType === "movie" || r.mediaType === "tv") && typeof r.id === "number" && !ASKED_FOR.has(r.mediaInfo?.status ?? 0))
    .slice(0, SEERR_FOUND_CAP)
    .map((r) => ({
      mediaType: r.mediaType as "movie" | "tv",
      mediaId: r.id!,
      title: (r.title ?? r.name ?? "").trim() || `#${r.id}`,
      year: (r.releaseDate ?? r.firstAirDate ?? "").slice(0, 4),
    }));
}

export async function requestMedia(cfg: SeerrConfig, mediaType: "movie" | "tv", mediaId: number): Promise<void> {
  const base = serviceBase(cfg.url);
  const { res } = await serviceRequest(`${base}/api/v1/request`, {
    method: "POST",
    headers: { "X-Api-Key": cfg.apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ mediaType, mediaId, ...(mediaType === "tv" ? { seasons: "all" } : {}) }),
  });
  throwForStatus(res, KEY_ERRORS);
}

// Fresh reachability check for the admin's "Test connection" button. The
// /status endpoint needs the key and names the version, so success proves
// both the key and that Seerr is on the other end.
export async function probeSeerr(cfg: SeerrConfig): Promise<ProbeResult> {
  return runProbe("seerr", async () => {
    const status = await seerrJson<{ version?: unknown } | null>(cfg, "/api/v1/status");
    if (typeof status?.version !== "string") throw notTheService("Seerr");
    return `Seerr ${status.version}`.trim();
  });
}
