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
  ServiceError,
  linkBase,
  serviceBase,
  serviceRequest,
  parseJson,
  notTheService,
  throwForStatus,
  runProbe,
  type ProbeResult,
} from "./http";
import { DNS_REASONS } from "../check-failure";
import { placeOf } from "../seerr-place";
import { MAYBE_DONE, TIMED_OUT } from "../service-errors";
import { swrCache } from "../swr-cache";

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
  // On the page only, and only for who may approve (#985, withoutServers):
  // the server approving sends it to, or that it went to once approved, with
  // the quality profile where it isn't that server's own.
  server?: string;
  profile?: string;
  // That server and profile by Seerr's ids, which approving it is held to:
  // the page never names one and sends to another.
  to?: string;
  // Waiting, and approving it sends it nowhere: none of Seerr's servers is
  // the default for its kind.
  nowhere?: true;
  // Waiting, and the server chosen for it isn't one it can go to any more.
  gone?: true;
  // Waiting, and Seerr has servers of its kind to choose from.
  choose?: true;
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
// `serversUnread`: Seerr didn't list its servers this time, so what's waiting
// doesn't say where it goes.
export type SeerrDetail = SeerrSnapshot & { waiting: SeerrRequest[]; serversUnread?: true };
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
  // Where it's to go, where that was chosen for it (null when not): for its
  // server's defaults otherwise.
  serverId?: number | null;
  profileId?: number | null;
  rootFolder?: string | null;
  languageProfileId?: number | null;
  tags?: number[] | null;
  // The chosen profile's name: Jellyseerr's and Seerr's lists have it.
  profileName?: string;
  media?: {
    tmdbId?: number;
    mediaType?: string;
    // 2 = pending, 3 = processing, 4 = partially available, 5 = available;
    // `status4k` the same of its 4K copy.
    status?: number;
    status4k?: number;
    // The Radarr or Sonarr it's in, and that of its 4K copy.
    serviceId?: number | null;
    serviceId4k?: number | null;
  };
  requestedBy?: RawUser;
  // Who approved, declined or changed it last.
  modifiedBy?: RawUser | null;
};
type RawUser = { displayName?: string; username?: string; plexUsername?: string };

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

const userName = (u: RawUser | null | undefined): string => u?.displayName?.trim() || u?.plexUsername?.trim() || u?.username?.trim() || "";
const requester = (raw: RawRequest): string => userName(raw.requestedBy) || "(unknown)";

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

// --- Where a request goes (#985) ---
//
// Seerr sends an approved request to one of the Radarrs or Sonarrs it has:
// the one chosen for the request, or else the default for its kind (a film or
// a series, 4K or not). Its `/service` endpoints name them to any account,
// without their addresses or keys. Read in Overseerr 1.35.0, Jellyseerr 2.7.3
// and Seerr 3.5.2, whose lists are the same.
export type RawServer = {
  id?: number;
  name?: string;
  is4k?: boolean;
  isDefault?: boolean;
  activeProfileId?: number;
  // A Sonarr's for anime, where it has one of its own.
  activeAnimeProfileId?: number;
};
type RawServerDetails = { server?: RawServer; profiles?: { id?: number; name?: string }[] };

const serviceOf = (raw: { type?: string }) => (raw.type === "tv" ? "sonarr" : "radarr");
// Those a request can go to: a 4K one only to a 4K server, and the rest to
// the others.
const ofItsKind = (raw: RawRequest, servers: RawServer[]) => servers.filter((s) => (s.is4k === true) === (raw.is4k === true));
// The server chosen for it, by whoever asked or in Seerr.
const chosenOf = (raw: RawRequest) => (typeof raw.serverId === "number" && raw.serverId >= 0 ? raw.serverId : null);

// The server it goes to as it stands, where Seerr says.
const goesTo = (raw: RawRequest, kind: RawServer[]) => {
  const chosen = chosenOf(raw);
  return kind.find((s) => (chosen === null ? s.isDefault === true : s.id === chosen));
};
// The server an approved one went to: the one chosen for it, or the one that
// has it by now.
const wentTo = (raw: RawRequest, servers: RawServer[]) => {
  const holds = raw.is4k === true ? raw.media?.serviceId4k : raw.media?.serviceId;
  return ofItsKind(raw, servers).find((s) => s.id === chosenOf(raw)) ?? servers.find((s) => s.id === holds);
};

// The quality profile it has at that server, where it isn't the server's own:
// one asked for with it, or that a rule of Seerr's gave it. By the name Seerr
// gives with the request, or the server's list of them.
type Profile = { id: number; name: string };
type ProfileLists = ReadonlyMap<string, readonly Profile[]>;
const listKey = (raw: RawRequest, s: RawServer) => `${serviceOf(raw)}/${s.id}`;
const ownProfile = (raw: RawRequest, s: RawServer) => (typeof raw.profileId === "number" && raw.profileId > 0 && raw.profileId !== s.activeProfileId ? raw.profileId : null);
function profileOf(raw: RawRequest, s: RawServer, lists: ProfileLists): string | undefined {
  const given = s.id === chosenOf(raw) ? raw.profileName?.trim() : "";
  if (given) return given;
  const own = ownProfile(raw, s);
  return own === null ? undefined : (lists.get(listKey(raw, s))?.find((p) => p.id === own)?.name ?? "not its default profile");
}
const placed = (raw: RawRequest, s: RawServer | undefined, lists: ProfileLists): Pick<SeerrRequest, "server" | "profile"> => {
  const name = s?.name?.trim();
  const profile = s && profileOf(raw, s, lists);
  return name ? { server: name, ...(profile ? { profile } : {}) } : {};
};
const whereId = (raw: RawRequest, kind: RawServer[]) => {
  const s = goesTo(raw, kind);
  return s ? `${s.id}:${ownProfile(raw, s) ?? ""}` : "";
};

// What a row says of it. A server chosen that Seerr no longer has, or of the
// other kind, goes to the default in one version and as chosen in another, so
// the row says to choose again.
export function whereTo(raw: RawRequest, servers: RawServer[], lists: ProfileLists = new Map()): Pick<SeerrRequest, "server" | "profile" | "to" | "nowhere" | "gone" | "choose"> {
  if (servers.length === 0) return {};
  const status = requestStatus(raw);
  if (status === "pending") {
    const kind = ofItsKind(raw, servers);
    const at = goesTo(raw, kind);
    return {
      ...placed(raw, at, lists),
      to: whereId(raw, kind),
      ...(at ? {} : chosenOf(raw) === null ? { nowhere: true as const } : { gone: true as const }),
      ...(kind.length > 0 ? { choose: true as const } : {}),
    };
  }
  // One that failed didn't get there.
  if (status === "declined" || status === "failed") return {};
  return placed(raw, wentTo(raw, servers), lists);
}

// The page's requests for who may not approve them, without what names Seerr's
// servers: only who may choose one is told of them.
export function withoutServers(d: SeerrDetail): SeerrDetail {
  const plain = (r: SeerrRequest): SeerrRequest => {
    const { server: _server, profile: _profile, to: _to, nowhere: _nowhere, gone: _gone, choose: _choose, ...rest } = r;
    void [_server, _profile, _to, _nowhere, _gone, _choose];
    return rest;
  };
  const { serversUnread: _unread, ...rest } = d;
  void _unread;
  return { ...rest, requests: d.requests.map(plain), waiting: d.waiting.map(plain) };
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

async function readServers(cfg: SeerrConfig, service: "radarr" | "sonarr"): Promise<RawServer[]> {
  const list = await seerrJson<RawServer[] | null>(cfg, `/api/v1/service/${service}`);
  if (!Array.isArray(list)) throw notTheService("Seerr");
  return list.filter((s) => typeof s?.id === "number");
}

// A server's quality profiles, which Seerr asks the Radarr or Sonarr for.
async function readProfiles(cfg: SeerrConfig, raw: RawRequest, server: number): Promise<Profile[]> {
  const { profiles } = await seerrJson<RawServerDetails>(cfg, `/api/v1/service/${serviceOf(raw)}/${server}`);
  return (Array.isArray(profiles) ? profiles : []).flatMap((p) =>
    typeof p?.id === "number" && typeof p.name === "string" ? [{ id: p.id, name: p.name.trim() || `#${p.id}` }] : []
  );
}

// The lists that name the profiles these have, where one isn't its server's
// own and Seerr didn't name it. Held a while, one that can't be read too, as
// that takes Seerr seconds, and not waited for long: it's there the next time.
const PROFILES_MS = 5 * 60_000;
const PROFILES_WAIT_MS = 1_500;
const profileLists = swrCache<Profile[]>("seerr-profiles", PROFILES_MS);
export const forgetSeerrProfiles = () => profileLists.deleteWhere(() => true);
async function listsFor(cfg: SeerrConfig, of: { raw: RawRequest; at: RawServer | undefined }[], all = false): Promise<ProfileLists> {
  const lists = new Map<string, Profile[]>();
  const wanted = new Map(of.flatMap(({ raw, at }) => (at && ownProfile(raw, at) !== null && !raw.profileName?.trim() ? [[listKey(raw, at), { raw, id: at.id! }] as const] : [])));
  if (wanted.size === 0) return lists;
  const here = `${serviceBase(cfg.url)}|`;
  // `all`: these are all there are, so a list none of them is about goes.
  if (all) profileLists.deleteWhere((k) => k.startsWith(here) && !wanted.has(k.slice(here.length)));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => (timer = setTimeout(resolve, PROFILES_WAIT_MS)));
  const read = Promise.all(
    [...wanted].map(async ([key, { raw, id }]) => {
      const list = await profileLists.get(here + key, () => readProfiles(cfg, raw, id).catch(() => []));
      if (list) lists.set(key, list);
    })
  );
  await Promise.race([read, late]).finally(() => clearTimeout(timer));
  return lists;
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
//
// With `servers`, where each request goes or went, for the page: one that
// can't be read (a proxy that lets only some of Seerr's API through) leaves
// the rows without, and approving as it is.
export async function getSeerrDetail(cfg: SeerrConfig, { servers = false }: { servers?: boolean } = {}): Promise<SeerrDetail> {
  const unread = new Set<string>();
  const serversOf = async (service: "radarr" | "sonarr"): Promise<RawServer[]> =>
    servers
      ? readServers(cfg, service).catch(() => {
          unread.add(service);
          return [];
        })
      : [];
  const [count, page, pending, radarrs, sonarrs] = await Promise.all([
    readCount(cfg),
    seerrJson<RawRequestPage>(cfg, `/api/v1/request?take=${SEERR_DETAIL_RECENT}&skip=0&sort=added`),
    seerrJson<RawRequestPage>(
      cfg,
      `/api/v1/request?take=${SEERR_DETAIL_WAITING}&skip=0&sort=added&filter=pending`
    ),
    serversOf("radarr"),
    serversOf("sonarr"),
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
  const serversFor = (raw: RawRequest) => (raw.type === "tv" ? sonarrs : radarrs);
  const lists = await listsFor(
    cfg,
    [...rows(page), ...rows(pending)].map((raw) => ({ raw, at: requestStatus(raw) === "pending" ? goesTo(raw, ofItsKind(raw, serversFor(raw))) : wentTo(raw, serversFor(raw)) })),
    true
  );
  // Each row with its poster and its page in Seerr.
  const map = (list: RawRequest[]) =>
    Promise.all(
      list.map(async (raw) => {
        const { title, poster } = await mediaOf(raw);
        const tmdbId = raw.media?.tmdbId;
        return {
          ...mapSeerrRequest(raw, title),
          ...whereTo(raw, serversFor(raw), lists),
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
    ...(waiting.some((r) => unread.has(serviceOf(r))) ? { serversUnread: true as const } : {}),
  };
}

// --- Write actions (#202) ---
//
// Approve or decline a pending request, each a keyed POST to the request's own
// endpoint. Reachable only through the admin-gated /api/monitor/action route,
// behind the allowActions opt-in.
//
// Seerr is asked first, as the page may be half a minute old: one that's no
// longer waiting is left as it is, with who got there first (older versions
// would approve what somebody had declined), and one that goes elsewhere by
// now isn't sent there under the name the page had.

// Where an approved one goes, as Seerr has it: nowhere, or not said, too.
export type SeerrWent = Pick<SeerrRequest, "server" | "profile" | "nowhere">;

async function readRequest(cfg: SeerrConfig, id: number): Promise<RawRequest> {
  const raw = await seerrJson<RawRequest | null>(cfg, `/api/v1/request/${id}`).catch((e: unknown) => {
    throw e instanceof ServiceError && e.message === "HTTP 404" ? new ServiceError("the request isn't in Seerr any more") : e;
  });
  if (typeof raw?.id !== "number") throw notTheService("Seerr");
  return raw;
}

const kindWords = (raw: RawRequest) => `${raw.is4k === true ? "4K " : ""}${raw.type === "tv" ? "series" : "movies"}`;

// Why one isn't waiting any more: what was done with it, by whom, and where
// it went.
async function settled(cfg: SeerrConfig, raw: RawRequest): Promise<ServiceError> {
  if (raw.status === 1) return new ServiceError("it's no longer waiting for approval");
  const declined = raw.status === 3;
  const who = userName(raw.modifiedBy);
  const did = declined ? "declined" : "approved";
  const first = who ? `${who} has already ${did} it` : `it's already ${did}`;
  const went = declined ? {} : whereTo(raw, await readServers(cfg, serviceOf(raw)).catch(() => []));
  return new ServiceError(went.server ? `${first}, and it went to ${placeOf(went.server, went.profile)}` : first);
}

async function readWaiting(cfg: SeerrConfig, id: number): Promise<RawRequest> {
  const raw = await readRequest(cfg, id);
  if (raw.status !== 1) throw await settled(cfg, raw);
  return raw;
}

// The press itself, and the request as it is after. With no answer, whether it
// went through is asked for, and where that can't be told, it's said that it
// may have.
async function decide(cfg: SeerrConfig, id: number, verb: "approve" | "decline"): Promise<RawRequest | null> {
  const wanted = verb === "decline" ? [3] : [2, 4, 5];
  let answer: Awaited<ReturnType<typeof serviceRequest>>;
  try {
    answer = await serviceRequest(`${serviceBase(cfg.url)}/api/v1/request/${id}/${verb}`, { method: "POST", headers: { "X-Api-Key": cfg.apiKey } });
  } catch (e) {
    const now = await readRequest(cfg, id).catch(() => null);
    if (now && wanted.includes(now.status ?? 0)) return now;
    // Seerr had just answered, so a name that can't be found since is as late.
    const late = e instanceof ServiceError && (e.message === TIMED_OUT || DNS_REASONS.has(e.message));
    if (now && !late) throw e;
    throw new ServiceError(MAYBE_DONE);
  }
  // Somebody else's, a moment before (Seerr's own answer since 3.5).
  if (answer.res.status === 409) throw await settled(cfg, await readRequest(cfg, id));
  // An error of its own may have come after it was done.
  if (!answer.res.ok) {
    const now = await readRequest(cfg, id).catch(() => null);
    if (now && wanted.includes(now.status ?? 0)) return now;
  }
  // The key has just read it, so a 403 is about this alone.
  throwForStatus(answer.res);
  try {
    const now = JSON.parse(answer.text) as RawRequest | null;
    return typeof now?.id === "number" ? now : null;
  } catch {
    return null;
  }
}

// Where it went, by Seerr's answer to the approval, or as it was asked for
// where that had nothing of it.
async function whereItWent(cfg: SeerrConfig, raw: RawRequest, servers: RawServer[]): Promise<SeerrWent> {
  if (servers.length === 0) return {};
  const at = goesTo(raw, ofItsKind(raw, servers));
  if (at) return placed(raw, at, await listsFor(cfg, [{ raw, at }]));
  return chosenOf(raw) === null ? { nowhere: true } : {};
}

// `to`: where the page said it goes (SeerrRequest.to). Without one, it's
// approved to wherever Seerr has for it.
export async function approveRequest(cfg: SeerrConfig, id: number, to?: string): Promise<SeerrWent> {
  const raw = await readWaiting(cfg, id);
  const servers = await readServers(cfg, serviceOf(raw)).catch((e: unknown) => {
    if (to === undefined) return [];
    throw e;
  });
  if (to !== undefined && whereId(raw, ofItsKind(raw, servers)) !== to) {
    const now = await whereItWent(cfg, raw, servers);
    throw new ServiceError(now.server ? `it goes to ${placeOf(now.server, now.profile)} now. Approve it again to send it there` : `it goes nowhere now, as Seerr has no server for ${kindWords(raw)} to send it to`);
  }
  const after = await decide(cfg, id, "approve");
  return whereItWent(cfg, after ?? raw, servers);
}

export async function declineRequest(cfg: SeerrConfig, id: number): Promise<void> {
  await readWaiting(cfg, id);
  await decide(cfg, id, "decline");
}

// --- Approving to a server of one's own choosing (#985) ---
//
// Seerr's approve takes no choice: its own page changes the waiting request
// (PUT /request/{id}) and then approves it, and so does this. What's offered,
// and what's accepted, is what Seerr has for that request, asked again each
// time.
export type SeerrChoice = { server: number; profile: number };
export type SeerrChoices = {
  servers: { id: number; name: string; usual?: true }[];
  // The one whose profiles these are, and which is picked for it as it stands.
  server: number;
  // Null when Seerr couldn't read them from that server.
  profiles: { id: number; name: string; usual?: true }[] | null;
  profile: number | null;
};

const NO_SUCH_SERVER = "Seerr doesn't offer that server for it";

// TMDB's keyword for anime, which Seerr goes by to pick a Sonarr's profile
// for it. Not known, it's taken for any other series.
const ANIME = 210024;
async function isAnime(cfg: SeerrConfig, raw: RawRequest): Promise<boolean> {
  if (raw.type !== "tv" || typeof raw.media?.tmdbId !== "number") return false;
  const show = await seerrJson<{ keywords?: { id?: number }[] }>(cfg, `/api/v1/tv/${raw.media.tmdbId}`).catch(() => null);
  return Array.isArray(show?.keywords) && show.keywords.some((k) => k?.id === ANIME);
}

// What a waiting request can be sent to: every server of its kind, and the
// profiles of `server`, or of the one it goes to as it stands.
export async function getSeerrChoices(cfg: SeerrConfig, id: number, server?: number): Promise<SeerrChoices> {
  const raw = await readWaiting(cfg, id);
  const kind = ofItsKind(raw, await readServers(cfg, serviceOf(raw)));
  const now = goesTo(raw, kind);
  const at = server === undefined ? (now ?? kind[0]) : kind.find((s) => s.id === server);
  if (!at) throw new ServiceError(server === undefined ? "Seerr has no server for it" : NO_SUCH_SERVER);
  const [profiles, anime] = await Promise.all([
    readProfiles(cfg, raw, at.id!).catch((e) => {
      if (e instanceof ServiceError) return null;
      throw e;
    }),
    isAnime(cfg, raw),
  ]);
  const usual = (anime && at.activeAnimeProfileId) || at.activeProfileId;
  const has = (p: number | null | undefined) => profiles?.some((x) => x.id === p) === true;
  // The profile it was asked for in, or that a rule of Seerr's gave it.
  const asked = at.id === now?.id && has(raw.profileId) ? raw.profileId! : null;
  return {
    servers: kind.map((s) => ({ id: s.id!, name: s.name?.trim() || `#${s.id}`, ...(s.isDefault === true ? { usual: true as const } : {}) })),
    server: at.id!,
    profiles: profiles && profiles.map((p) => ({ ...p, ...(p.id === usual ? { usual: true as const } : {}) })).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true })),
    profile: asked ?? (has(usual) ? usual! : (profiles?.[0]?.id ?? null)),
  };
}

// How often, and how far apart, a change is looked for before it's taken as
// not made: Overseerr and Jellyseerr answer for a film before they've saved it.
const KEPT_TRIES = 6;
const KEPT_WAIT_MS = 250;

export async function approveRequestTo(cfg: SeerrConfig, id: number, choice: SeerrChoice): Promise<SeerrWent> {
  const raw = await readWaiting(cfg, id);
  const kind = ofItsKind(raw, await readServers(cfg, serviceOf(raw)));
  const server = kind.find((s) => s.id === choice.server);
  if (!server) throw new ServiceError(NO_SUCH_SERVER);
  const profile = (await readProfiles(cfg, raw, choice.server)).find((p) => p.id === choice.profile);
  if (!profile) throw new ServiceError("that server has no such quality profile");
  // Its folder, language and tags are the server's own, so they go with it
  // only where that stays the same. "" and 0 (its schema has no null) and
  // null tags are Seerr's defaults for the server, an anime's among them.
  const stays = goesTo(raw, kind)?.id === choice.server;
  const { res, text } = await serviceRequest(`${serviceBase(cfg.url)}/api/v1/request/${id}`, {
    method: "PUT",
    headers: { "X-Api-Key": cfg.apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      mediaType: raw.type === "tv" ? "tv" : "movie",
      serverId: choice.server,
      profileId: choice.profile,
      rootFolder: (stays && raw.rootFolder) || "",
      tags: stays ? (raw.tags ?? null) : null,
      ...(raw.type === "tv"
        ? {
            languageProfileId: (stays && raw.languageProfileId) || 0,
            seasons: (raw.seasons ?? []).flatMap((s) => (typeof s?.seasonNumber === "number" ? [s.seasonNumber] : [])),
          }
        : {}),
    }),
  });
  // Seerr counts a series' seasons against its requester's quota again.
  if (res.status === 403 && /quota/i.test(text)) throw new ServiceError("whoever asked for it is over their quota in Seerr");
  if (res.status === 409) throw await settled(cfg, await readRequest(cfg, id));
  throwForStatus(res);
  // Its answer is the change as asked for, so what it kept is read back: one
  // it didn't would be approved to wherever it was going before.
  for (let tries = 1; ; tries++) {
    const kept = await readWaiting(cfg, id);
    if (kept.serverId === choice.server && kept.profileId === choice.profile) break;
    if (tries === KEPT_TRIES) throw new ServiceError("it didn't keep the server and profile, so it wasn't approved");
    await new Promise((r) => setTimeout(r, KEPT_WAIT_MS));
  }
  const after = await decide(cfg, id, "approve");
  // By Seerr's answer, should it have sent it elsewhere all the same.
  if (after && chosenOf(after) !== null && chosenOf(after) !== choice.server) return whereItWent(cfg, after, kind);
  return { server: server.name?.trim() || `#${server.id}`, profile: profile.name };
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
