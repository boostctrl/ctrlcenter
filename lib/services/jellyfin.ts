// Typed client for Jellyfin's API (#545). Server-side only: calls happen
// inside admin-gated routes via the monitor cache, and the API key (made
// under Jellyfin → Dashboard → API Keys) never reaches the browser. It goes
// in the Authorization header as Jellyfin's own clients send it.
//
// The tile answers "is anyone watching, and is the server transcoding";
// the page adds the libraries, what was added lately, the version, and the
// scheduled tasks that failed. Strictly read-only.

import { ServiceError, notTheService, serviceBase, serviceFetch, serviceRequest, parseJson, throwForStatus, runProbe, type ProbeResult } from "./http";
import { createHash } from "node:crypto";
import { globalSingleton } from "../singleton";
import { log, errorReason } from "../log";
import { readCappedBytes } from "../fetch-body";
import { jellyfinStreamMethod, type StreamMethod, type StreamReason } from "../stream-method";
import { bandwidthOf, jellyfinDetails, STREAMS_KEPT, type Bandwidth, type StreamDetails } from "../stream-details";
import { namedApart, shelfTitle, type MediaShelfKind, type ShelfItem, type ShelfLibrary } from "./shelf";

export type JellyfinConfig = { url: string; apiKey: string };

export type JellyfinSession = {
  user: string;
  title: string;
  // Neither this nor the method, when Jellyfin doesn't say how it plays
  // (#1495).
  playback?: "direct" | "transcode";
  // How it plays, and why it isn't direct play (#721).
  method?: StreamMethod;
  reasons?: StreamReason[];
  paused: boolean;
  // Completion 0..100.
  progress: number;
  // The app and device playing it, and whether it's outside the network.
  player: string;
  remote: boolean;
  // Its bandwidth and quality, and what converts it (#802).
  details?: StreamDetails;
};

export type JellyfinSnapshot = {
  version: string;
  // The server's own id, so two integrations connected to one server count
  // its streams once (#1357); "" unread.
  server: string;
  streamCount: number;
  transcodeCount: number;
  // How many are paused, where it plays more than it lists: those listed say
  // it otherwise (pausedOf).
  pausedCount?: number;
  // How many of them don't say how they play, when some don't.
  unsaid?: number;
  // What they take together, listed or not, where Jellyfin says (#802).
  bandwidth?: Bandwidth;
  sessions: JellyfinSession[];
};

export type JellyfinLibrary = { name: string; kind: string; count: number | null };
// `image` is the item whose poster shows: an episode shows its series'.
export type JellyfinRecent = { id: string; title: string; kind: string; at: number | null; image: string | null };
export type JellyfinTask = { name: string; at: number | null; error: string };

export type JellyfinDetail = JellyfinSnapshot & {
  serverName: string;
  // The newest Jellyfin release, when it could be read, and whether this
  // server is behind it.
  latest: string | null;
  updateAvailable: boolean;
  libraries: JellyfinLibrary[];
  recent: JellyfinRecent[];
  failedTasks: JellyfinTask[];
};

export const JELLYFIN_SESSION_CAP = STREAMS_KEPT;
export const JELLYFIN_LIBRARY_CAP = 12;
export const JELLYFIN_RECENT_CAP = 12;

// --- Raw API shapes (only the fields read) ---

type RawInfo = { ServerName?: unknown; Version?: unknown; Id?: unknown };
type RawItem = {
  Id?: unknown;
  Name?: unknown;
  Type?: unknown;
  SeriesName?: unknown;
  SeriesId?: unknown;
  SeriesPrimaryImageTag?: unknown;
  ParentIndexNumber?: unknown;
  IndexNumber?: unknown;
  ProductionYear?: unknown;
  AlbumArtist?: unknown;
  RunTimeTicks?: unknown;
  DateCreated?: unknown;
  ImageTags?: { Primary?: unknown } | null;
};
type RawSession = {
  UserName?: unknown;
  Client?: unknown;
  DeviceName?: unknown;
  RemoteEndPoint?: unknown;
  NowPlayingItem?: RawItem | null;
  PlayState?: { PositionTicks?: unknown; IsPaused?: unknown; PlayMethod?: unknown } | null;
  TranscodingInfo?: { TranscodeReasons?: unknown } | null;
};
type RawFolder = { Name?: unknown; CollectionType?: unknown; ItemId?: unknown };
type RawTask = {
  Id?: unknown;
  Name?: unknown;
  IsHidden?: unknown;
  LastExecutionResult?: { Status?: unknown; EndTimeUtc?: unknown; ErrorMessage?: unknown } | null;
};

const str = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const pad = (n: number) => String(n).padStart(2, "0");
const ITEM_ID = /^[0-9a-f]{32}$/;
const itemId = (v: unknown) => {
  const s = str(v, 64).toLowerCase().replace(/-/g, "");
  return ITEM_ID.test(s) ? s : null;
};
const time = (v: unknown) => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) && t > 0 ? t : null;
};

// What an item is called in a list: an episode by its series and number, a
// film by its year, a song by its artist.
export function itemTitle(i: RawItem): string {
  const name = str(i.Name) || "(untitled)";
  const type = str(i.Type);
  if (type === "Episode") {
    const s = num(i.ParentIndexNumber);
    const e = num(i.IndexNumber);
    const code = s !== null && e !== null ? `S${pad(s)}E${pad(e)}` : "";
    return [str(i.SeriesName), code, name].filter(Boolean).join(" · ");
  }
  if (type === "Movie" && num(i.ProductionYear)) return `${name} (${num(i.ProductionYear)})`;
  if (type === "Audio" && str(i.AlbumArtist)) return `${str(i.AlbumArtist)} · ${name}`;
  return name;
}

// A private or local address: a viewer at home.
function isLocal(ip: string): boolean {
  const v = ip.replace(/^::ffff:/, "");
  return (
    v === "" ||
    v === "::1" ||
    /^(10|127)\./.test(v) ||
    /^192\.168\./.test(v) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(v) ||
    /^169\.254\./.test(v) ||
    /^f[cd][0-9a-f]{2}:/i.test(v) ||
    /^fe80:/i.test(v)
  );
}

// Exported for the unit tests: the sessions playing something.
export function mapJellyfinSessions(raw: unknown): Pick<JellyfinSnapshot, "streamCount" | "transcodeCount" | "pausedCount" | "unsaid" | "bandwidth" | "sessions"> {
  const playing = (Array.isArray(raw) ? (raw as RawSession[]) : []).filter((s) => s && s.NowPlayingItem);
  const sessions = playing.map((s): JellyfinSession => {
    const item = s.NowPlayingItem as RawItem;
    const runtime = num(item.RunTimeTicks);
    const position = num(s.PlayState?.PositionTicks);
    const how = jellyfinStreamMethod(s.PlayState?.PlayMethod, s.TranscodingInfo);
    const details = jellyfinDetails(s);
    return {
      user: str(s.UserName, 60) || "(unknown)",
      title: itemTitle(item),
      ...(how ? { playback: how.method === "transcode" ? "transcode" : "direct", ...how } : {}),
      paused: s.PlayState?.IsPaused === true,
      progress: runtime && position !== null ? Math.min(100, Math.max(0, (position / runtime) * 100)) : 0,
      player: [str(s.Client, 40), str(s.DeviceName, 40)].filter(Boolean).join(" · "),
      remote: !isLocal(str(s.RemoteEndPoint, 64)),
      ...(details ? { details } : {}),
    };
  });
  const bandwidth = bandwidthOf(sessions);
  const unsaid = sessions.filter((s) => !s.playback).length;
  return {
    streamCount: sessions.length,
    transcodeCount: sessions.filter((s) => s.playback === "transcode").length,
    ...(unsaid > 0 ? { unsaid } : {}),
    ...(sessions.length > JELLYFIN_SESSION_CAP ? { pausedCount: sessions.filter((s) => s.paused).length } : {}),
    ...(bandwidth ? { bandwidth } : {}),
    sessions: sessions.slice(0, JELLYFIN_SESSION_CAP),
  };
}

export function mapJellyfinRecent(raw: unknown): JellyfinRecent[] {
  const items = Array.isArray((raw as { Items?: unknown })?.Items) ? ((raw as { Items: RawItem[] }).Items) : [];
  return items.slice(0, JELLYFIN_RECENT_CAP).flatMap((i): JellyfinRecent[] => {
    const id = itemId(i.Id);
    if (!id) return [];
    const series = itemId(i.SeriesId);
    const image = series && str(i.SeriesPrimaryImageTag) ? series : str(i.ImageTags?.Primary) ? id : null;
    return [{ id, title: itemTitle(i), kind: str(i.Type, 20), at: time(i.DateCreated), image }];
  });
}

// What was added, for the household's Media page (#840): what there is to
// watch, so the films and episodes alone are asked for, never music.
export const JELLYFIN_SHELF_CAP = 24;
// The most libraries of films and shows chosen from, each asked for its own
// once one is left out.
const JELLYFIN_SHELF_LIBRARIES = 30;
const SHELF_KINDS: Record<string, MediaShelfKind> = { Movie: "movie", Series: "show", Episode: "episode", Season: "season" };

export function mapJellyfinShelf(raw: unknown): ShelfItem[] {
  const list = Array.isArray((raw as { Items?: unknown })?.Items) ? (raw as { Items: RawItem[] }).Items : [];
  return list.slice(0, JELLYFIN_SHELF_CAP).flatMap((i): ShelfItem[] => {
    const id = itemId(i?.Id);
    const kind = SHELF_KINDS[str(i?.Type, 20)];
    if (!id || !kind) return [];
    const name = shelfTitle(str(i.Name, 1_000)).slice(0, 120) || "(untitled)";
    const at = time(i.DateCreated);
    if (kind === "episode" || kind === "season") {
      const series = itemId(i.SeriesId);
      const s = num(i.ParentIndexNumber);
      const e = num(i.IndexNumber);
      const code = kind === "episode" && s !== null && e !== null ? `S${pad(s)}E${pad(e)}` : "";
      const image = series && str(i.SeriesPrimaryImageTag) ? series : str(i.ImageTags?.Primary) ? id : null;
      // With no series' name, the episode's own is the card's, and isn't
      // said again under it.
      const show = str(i.SeriesName);
      return [{ id, kind, name: show || name, year: null, detail: [code, show ? name : ""].filter(Boolean).join(" · "), at, image }];
    }
    const year = num(i.ProductionYear);
    return [
      {
        id,
        kind,
        name,
        year: year && year > 1800 ? year : null,
        detail: "",
        at,
        image: str(i.ImageTags?.Primary) ? id : null,
      },
    ];
  });
}

export function mapJellyfinTasks(raw: unknown): JellyfinTask[] {
  return (Array.isArray(raw) ? (raw as RawTask[]) : [])
    .filter((t) => t && t.IsHidden !== true && ["Failed", "Aborted"].includes(str(t.LastExecutionResult?.Status)))
    .map((t) => ({
      name: str(t.Name, 80) || "A task",
      at: time(t.LastExecutionResult?.EndTimeUtc),
      error: str(t.LastExecutionResult?.ErrorMessage, 300) || (str(t.LastExecutionResult?.Status) === "Aborted" ? "Aborted" : "Failed"),
    }))
    .slice(0, 10);
}

// How each scheduled task last ended, for the alert about one that fails
// (#1443): well, or not, with what Jellyfin says of it. `ok` is null for one
// that never ran, or was cut short by Jellyfin stopping or by a person.
export type JellyfinTaskEnd = { id: string; name: string; ok: boolean | null; error: string };
export function mapJellyfinTaskEnds(raw: unknown): JellyfinTaskEnd[] {
  if (!Array.isArray(raw)) throw notTheService("Jellyfin");
  return (raw as RawTask[])
    .filter((t) => t && t.IsHidden !== true)
    .map((t) => {
      const status = str(t.LastExecutionResult?.Status);
      const name = str(t.Name, 80) || "A task";
      return { id: str(t.Id, 80) || name, name, ok: status === "Completed" ? true : status === "Failed" ? false : null, error: str(t.LastExecutionResult?.ErrorMessage, 200) };
    });
}

// --- Reading Jellyfin ---

const KEY_ERRORS = { 401: "Invalid API key", 403: "Invalid API key" };
const headers = (cfg: JellyfinConfig) => ({ Authorization: `MediaBrowser Token="${cfg.apiKey}"`, Accept: "application/json" });

async function jellyfinJson<T>(cfg: JellyfinConfig, path: string): Promise<T> {
  const { res, text } = await serviceRequest(`${serviceBase(cfg.url)}${path}`, { headers: headers(cfg) });
  throwForStatus(res, KEY_ERRORS);
  return parseJson<T>(text);
}

// Its name for itself, which some other service that speaks JSON has none of:
// that read as a Jellyfin with nothing playing (#1489).
async function readInfo(cfg: JellyfinConfig): Promise<RawInfo> {
  const info = await jellyfinJson<RawInfo | null>(cfg, "/System/Info");
  if (typeof info?.Version !== "string") throw notTheService("Jellyfin");
  return info;
}

export async function getJellyfinSnapshot(cfg: JellyfinConfig): Promise<JellyfinSnapshot> {
  const [info, sessions] = await Promise.all([
    readInfo(cfg),
    jellyfinJson<unknown>(cfg, "/Sessions?activeWithinSeconds=960"),
  ]);
  return { version: str(info?.Version, 40), server: str(info?.Id, 80), ...mapJellyfinSessions(sessions) };
}

const readTasks = (cfg: JellyfinConfig) => jellyfinJson<unknown>(cfg, "/ScheduledTasks?isHidden=false");
export const getJellyfinTaskEnds = async (cfg: JellyfinConfig): Promise<JellyfinTaskEnd[]> => mapJellyfinTaskEnds(await readTasks(cfg));

// The item kinds a library of each type counts.
const LIBRARY_COUNTS: Record<string, string> = {
  movies: "Movie",
  tvshows: "Series",
  music: "MusicAlbum",
  books: "Book",
  musicvideos: "MusicVideo",
  homevideos: "Video",
  boxsets: "BoxSet",
};

async function libraries(cfg: JellyfinConfig): Promise<JellyfinLibrary[]> {
  const folders = await jellyfinJson<unknown>(cfg, "/Library/VirtualFolders");
  const list = (Array.isArray(folders) ? (folders as RawFolder[]) : []).slice(0, JELLYFIN_LIBRARY_CAP);
  return Promise.all(
    list.map(async (f): Promise<JellyfinLibrary> => {
      const kind = str(f.CollectionType, 20);
      const id = itemId(f.ItemId);
      const types = LIBRARY_COUNTS[kind];
      const count = id
        ? await jellyfinJson<{ TotalRecordCount?: unknown }>(
            cfg,
            `/Items?ParentId=${id}&Recursive=true&Limit=0${types ? `&IncludeItemTypes=${types}` : ""}`
          )
            .then((r) => num(r?.TotalRecordCount))
            .catch(() => null)
        : null;
      return { name: str(f.Name, 60) || "Library", kind, count };
    })
  );
}

// The newest Jellyfin release, read from GitHub at most twice a day (an
// hour after a failure), for "update available": Jellyfin itself no longer
// says. Nothing about this install is sent.
const LATEST_MS = 12 * 3_600_000;
const latestState = globalSingleton<{ at: number; version: string | null; ok: boolean }>("__ctrlcenterJellyfinLatest", () => ({
  at: 0,
  version: null,
  ok: false,
}));
async function latestRelease(): Promise<string | null> {
  const s = latestState;
  if (Date.now() - s.at < (s.ok ? LATEST_MS : 3_600_000)) return s.version;
  s.at = Date.now();
  try {
    const res = await serviceFetch("https://api.github.com/repos/jellyfin/jellyfin/releases/latest", {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "CtrlCenter" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const tag = str(((await res.json()) as { tag_name?: unknown })?.tag_name, 40).replace(/^v/, "");
    s.version = /^\d+(\.\d+)*$/.test(tag) ? tag : null;
    s.ok = s.version !== null;
  } catch (e) {
    s.ok = false;
    log.debug("jellyfin latest release unread", { reason: errorReason(e) });
  }
  return s.version;
}

// Whether `version` is behind `latest`, part by part ("10.10.3" < "10.10.7").
export function isBehind(version: string, latest: string | null): boolean {
  if (!latest) return false;
  const a = version.split(".").map(Number);
  const b = latest.split(".").map(Number);
  if (a.some(Number.isNaN) || b.some(Number.isNaN)) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d < 0;
  }
  return false;
}

// What the page shows that changes slowly: the server's name and version,
// the libraries and their counts, what was added lately and the failed
// tasks, a dozen requests between them. Read once every SLOW_MS a server,
// not at the page's live rate (#659); the sessions alone are read each
// time. A reading with a part that failed isn't kept, so it's tried again
// on the next poll.
const SLOW_MS = 5 * 60_000;
type Slow = { info: RawInfo | null; libs: JellyfinLibrary[] | null; recent: unknown; tasks: unknown };
const slowState = globalSingleton<Map<string, { at: number; value: Promise<Slow> }>>("__ctrlcenterJellyfinSlow", () => new Map());

function slowParts(cfg: JellyfinConfig): Promise<Slow> {
  const key = createHash("sha256").update(`${serviceBase(cfg.url)}\n${cfg.apiKey}`).digest("hex");
  const held = slowState.get(key);
  if (held && Date.now() - held.at < SLOW_MS) return held.value;
  const quiet = <T,>(p: Promise<T>) => p.catch(() => null);
  const value = Promise.all([
    readInfo(cfg),
    quiet(libraries(cfg)),
    quiet(
      jellyfinJson<unknown>(
        cfg,
        `/Items?SortBy=DateCreated&SortOrder=Descending&Recursive=true&IncludeItemTypes=Movie,Episode&Limit=${JELLYFIN_RECENT_CAP}&Fields=DateCreated&EnableImageTypes=Primary&ImageTypeLimit=1`
      )
    ),
    quiet(readTasks(cfg)),
  ]).then(([info, libs, recent, tasks]) => ({ info, libs, recent, tasks }));
  const entry = { at: Date.now(), value };
  slowState.set(key, entry);
  const drop = () => {
    if (slowState.get(key) === entry) slowState.delete(key);
  };
  value.then((v) => {
    if (v.libs === null || v.recent === null || v.tasks === null) drop();
  }, drop);
  // A stale one goes: a server since removed, or a key since changed.
  for (const [k, e] of slowState) if (Date.now() - e.at >= SLOW_MS) slowState.delete(k);
  return value;
}

// For the tests: forget what's held.
export function forgetJellyfinReadings(): void {
  slowState.clear();
}

export async function getJellyfinDetail(cfg: JellyfinConfig): Promise<JellyfinDetail> {
  const [slow, sessions, latest] = await Promise.all([
    slowParts(cfg),
    jellyfinJson<unknown>(cfg, "/Sessions?activeWithinSeconds=960"),
    latestRelease(),
  ]);
  const version = str(slow.info?.Version, 40);
  return {
    version,
    server: str(slow.info?.Id, 80),
    serverName: str(slow.info?.ServerName, 60),
    latest,
    updateAvailable: isBehind(version, latest),
    ...mapJellyfinSessions(sessions),
    libraries: slow.libs ?? [],
    recent: mapJellyfinRecent(slow.recent),
    failedTasks: mapJellyfinTasks(slow.tasks),
  };
}

// What was added lately, for the Media page (#840): the list the page
// reads, a longer page of it. The Media page holds what it reads
// (lib/media.ts): held here too, a new film took minutes more to show.
const shelfOf = (cfg: JellyfinConfig, library?: string) =>
  jellyfinJson<unknown>(
    cfg,
    `/Items?SortBy=DateCreated&SortOrder=Descending&Recursive=true&IncludeItemTypes=Movie,Episode&Limit=${JELLYFIN_SHELF_CAP}&Fields=DateCreated,ProductionYear&EnableImageTypes=Primary&ImageTypeLimit=1${library ? `&ParentId=${library}` : ""}`
  ).then(mapJellyfinShelf);
// An item doesn't say which library it's from, so with some left out
// (`leftOut`, by id) each of the others is asked for its own.
export async function getJellyfinShelf(cfg: JellyfinConfig, leftOut: readonly string[] = []): Promise<ShelfItem[]> {
  if (leftOut.length === 0) return shelfOf(cfg);
  const wanted = (await getJellyfinLibraries(cfg)).filter((l) => !leftOut.includes(l.id));
  const each = await Promise.all(wanted.map((l) => shelfOf(cfg, l.id)));
  return each
    .flat()
    .sort((x, y) => (y.at ?? 0) - (x.at ?? 0))
    .slice(0, JELLYFIN_SHELF_CAP);
}

// The libraries that can feed it: of films, of shows, or of both, which has
// no type. Not the collections, whose films are in the others.
export async function getJellyfinLibraries(cfg: JellyfinConfig): Promise<ShelfLibrary[]> {
  const raw = await jellyfinJson<unknown>(cfg, "/Library/VirtualFolders");
  // Music, books and photos first out, so a server with many of those has its
  // films and shows all there.
  const found = (Array.isArray(raw) ? (raw as RawFolder[]) : [])
    .flatMap((f) => {
      const id = itemId(f?.ItemId);
      const type = str(f?.CollectionType, 20);
      if (!id || !["movies", "tvshows", "mixed", ""].includes(type)) return [];
      const holds = type === "movies" ? ("films" as const) : type === "tvshows" ? ("shows" as const) : ("films and shows" as const);
      return [{ id, name: str(f.Name, 120) || "Library", holds }];
    })
    .slice(0, JELLYFIN_SHELF_LIBRARIES);
  return namedApart(found);
}

// An item's poster, for the page's artwork (#545): fetched with the key, so
// the browser never needs it, and only a raster image is passed on.
export const JELLYFIN_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
// Read capped as it arrives, and a body not taken is cancelled (#659),
// rather than read whole before its size was known, or left open.
// `size` is the poster's, in pixels: the Monitor page's small one, or the
// Media page's (#840).
export async function jellyfinImage(
  cfg: JellyfinConfig,
  item: string,
  size: { width: number; height: number } = { width: 104, height: 156 }
): Promise<{ type: string; body: Uint8Array<ArrayBuffer> }> {
  if (!ITEM_ID.test(item)) throw new ServiceError("Not an item");
  const res = await serviceFetch(`${serviceBase(cfg.url)}/Items/${item}/Images/Primary?fillHeight=${Math.round(size.height)}&fillWidth=${Math.round(size.width)}&quality=85`, {
    headers: headers(cfg),
  });
  const refuse = async (e: unknown): Promise<never> => {
    await res.body?.cancel().catch(() => undefined);
    throw e;
  };
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  try {
    throwForStatus(res, KEY_ERRORS);
    if (!IMAGE_TYPES.has(type)) throw new ServiceError("Not an image");
  } catch (e) {
    return refuse(e);
  }
  const bytes = await readCappedBytes(res, JELLYFIN_IMAGE_MAX_BYTES);
  if (bytes === null) return refuse(new ServiceError("Response too large"));
  return { type, body: new Uint8Array(bytes) };
}

// Fresh reachability check for "Test connection": /System/Info needs the
// key and names the version.
export async function probeJellyfin(cfg: JellyfinConfig): Promise<ProbeResult> {
  return runProbe("jellyfin", async () => {
    const info = await readInfo(cfg);
    const version = str(info?.Version, 40);
    const name = str(info?.ServerName, 60);
    return `Jellyfin${version ? ` ${version}` : ""}${name ? ` on ${name}` : ""}`;
  });
}
