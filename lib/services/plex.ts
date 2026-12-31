// Typed client for Plex Media Server's own API (#664), read directly rather
// than through Tautulli. Server-side only: calls happen inside admin-gated
// routes via the monitor cache, and the token (X-Plex-Token) never reaches
// the browser. Plex answers JSON when asked for it.
//
// The tile answers "is anyone watching, and is the server transcoding";
// the page adds the libraries, what was added lately, the version and
// whether Plex has an update waiting. Strictly read-only.

import { ServiceError, notTheService, serviceBase, serviceFetch, serviceRequest, parseJson, throwForStatus, runProbe, type ProbeResult } from "./http";
import { createHash } from "node:crypto";
import { globalSingleton } from "../singleton";
import { readCappedBytes } from "../fetch-body";
import { plexStreamMethod, type StreamMethod, type StreamReason } from "../stream-method";
import { bandwidthOf, plexDetails, plexSourceOf, plexSourceQuality, plexVersions, STREAMS_KEPT, type Bandwidth, type StreamDetails, type VideoQuality } from "../stream-details";
import { namedApart, shelfTitle, type MediaShelfKind, type ShelfItem, type ShelfLibrary } from "./shelf";

export type PlexConfig = { url: string; apiKey: string };

export type PlexSession = {
  user: string;
  title: string;
  playback: "direct" | "transcode";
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

export type PlexSnapshot = {
  version: string;
  // The server's machine identifier, by which a Tautulli watching the same
  // server is told apart, so its streams aren't counted twice; "" unread.
  server: string;
  streamCount: number;
  transcodeCount: number;
  // How many are paused, where it plays more than it lists: those listed say
  // it otherwise (pausedOf).
  pausedCount?: number;
  // What they take together, listed or not, where Plex says (#802).
  bandwidth?: Bandwidth;
  sessions: PlexSession[];
};

export type PlexLibrary = { name: string; kind: string; count: number | null };
// `image` is the artwork shown: an episode shows its series' poster, as a
// path on the server (/library/metadata/…/thumb/…).
export type PlexRecent = { id: string; title: string; kind: string; at: number | null; image: string | null };

export type PlexDetail = PlexSnapshot & {
  serverName: string;
  // The release Plex says is waiting, when it says so.
  latest: string | null;
  updateAvailable: boolean;
  libraries: PlexLibrary[];
  recent: PlexRecent[];
};

export const PLEX_SESSION_CAP = STREAMS_KEPT;
export const PLEX_LIBRARY_CAP = 12;
export const PLEX_RECENT_CAP = 12;

// --- Raw API shapes (only the fields read) ---

type Container<T> = { MediaContainer?: T | null };
type RawRoot = { friendlyName?: unknown; machineIdentifier?: unknown; version?: unknown };
type RawItem = {
  ratingKey?: unknown;
  type?: unknown;
  title?: unknown;
  parentTitle?: unknown;
  grandparentTitle?: unknown;
  parentIndex?: unknown;
  index?: unknown;
  year?: unknown;
  duration?: unknown;
  viewOffset?: unknown;
  addedAt?: unknown;
  thumb?: unknown;
  parentThumb?: unknown;
  grandparentThumb?: unknown;
  librarySectionID?: unknown;
};
type RawSession = RawItem & {
  User?: { title?: unknown } | null;
  Player?: { title?: unknown; product?: unknown; state?: unknown; local?: unknown } | null;
  Session?: { location?: unknown } | null;
  TranscodeSession?: {
    videoDecision?: unknown;
    audioDecision?: unknown;
    subtitleDecision?: unknown;
    sourceVideoCodec?: unknown;
    videoCodec?: unknown;
  } | null;
};
type RawSection = { key?: unknown; title?: unknown; type?: unknown };

const str = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "");
const num = (v: unknown) => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const pad = (n: number) => String(n).padStart(2, "0");
const items = <T,>(v: unknown, field: string): T[] => {
  const list = (v as Record<string, unknown> | null | undefined)?.[field];
  return Array.isArray(list) ? (list as T[]) : [];
};
// Plex's version without its build hash: "1.41.3.9314-a0bfb8370" is
// "1.41.3.9314".
const version = (v: unknown) => str(v, 60).split("-")[0];

// An item's artwork path on the server, and nothing else: no address, no
// query, so the image route can only ever fetch artwork (#664).
export const ARTWORK_PATH = /^\/library\/metadata\/\d{1,12}\/(thumb|art)(\/\d{1,15})?$/;
const artwork = (v: unknown) => {
  const s = str(v, 200);
  return ARTWORK_PATH.test(s) ? s : null;
};

// What an item is called in a list: an episode by its show and number, a
// season by its show, a film by its year, an album or a song by its artist.
export function itemTitle(i: RawItem): string {
  const name = str(i.title) || "(untitled)";
  const type = str(i.type);
  if (type === "episode") {
    const s = num(i.parentIndex);
    const e = num(i.index);
    const code = s !== null && e !== null ? `S${pad(s)}E${pad(e)}` : "";
    return [str(i.grandparentTitle), code, name].filter(Boolean).join(" · ");
  }
  if (type === "season") return [str(i.parentTitle), name].filter(Boolean).join(" · ");
  if (type === "movie" && num(i.year)) return `${name} (${num(i.year)})`;
  if (type === "album") return [str(i.parentTitle), name].filter(Boolean).join(" · ");
  if (type === "track") return [str(i.grandparentTitle), name].filter(Boolean).join(" · ");
  return name;
}

const playingIn = (raw: unknown) => items<RawSession>((raw as Container<unknown>)?.MediaContainer, "Metadata").filter((s) => s && typeof s === "object");

// Exported for the unit tests: the sessions playing something. `sources`: the
// quality of the file each converted one plays from, by the item's id.
export function mapPlexSessions(raw: unknown, sources: ReadonlyMap<string, VideoQuality | undefined> = new Map()): Pick<PlexSnapshot, "streamCount" | "transcodeCount" | "pausedCount" | "bandwidth" | "sessions"> {
  const playing = playingIn(raw);
  const sessions = playing.map((s): PlexSession => {
    const duration = num(s.duration);
    const offset = num(s.viewOffset);
    const how = plexStreamMethod(s.TranscodeSession);
    const from = plexSourceOf(s);
    const details = plexDetails(s, from ? sources.get(sourceKey(from)) : undefined);
    return {
      user: str(s.User?.title, 60) || "(unknown)",
      title: itemTitle(s),
      playback: how.method === "transcode" ? "transcode" : "direct",
      ...how,
      paused: str(s.Player?.state) === "paused",
      progress: duration && offset !== null ? Math.min(100, Math.max(0, (offset / duration) * 100)) : 0,
      player: [str(s.Player?.product, 40), str(s.Player?.title, 40)].filter(Boolean).join(" · "),
      remote: str(s.Session?.location) === "wan" || s.Player?.local === false,
      ...(details ? { details } : {}),
    };
  });
  const bandwidth = bandwidthOf(sessions);
  return {
    streamCount: sessions.length,
    transcodeCount: sessions.filter((s) => s.playback === "transcode").length,
    ...(sessions.length > PLEX_SESSION_CAP ? { pausedCount: sessions.filter((s) => s.paused).length } : {}),
    ...(bandwidth ? { bandwidth } : {}),
    sessions: sessions.slice(0, PLEX_SESSION_CAP),
  };
}

export function mapPlexRecent(raw: unknown): PlexRecent[] {
  return items<RawItem>((raw as Container<unknown>)?.MediaContainer, "Metadata")
    .slice(0, PLEX_RECENT_CAP)
    .flatMap((i): PlexRecent[] => {
      const id = str(i.ratingKey, 20);
      if (!/^\d+$/.test(id)) return [];
      const type = str(i.type, 20);
      const image = type === "episode" ? artwork(i.grandparentThumb) ?? artwork(i.thumb) : artwork(i.thumb) ?? artwork(i.parentThumb);
      const added = num(i.addedAt);
      return [{ id, title: itemTitle(i), kind: type, at: added !== null && added > 0 ? added * 1000 : null, image }];
    });
}

// What was added, for the household's Media page (#840): what there is to
// watch. Music, photos and home videos aren't, so they're passed over, and
// a longer page is read so that what's left still fills the row.
export const PLEX_SHELF_CAP = 24;
const PLEX_SHELF_READ = 60;
// With a library left out, whose own may be all of what's new (a holiday's
// clips), it's read on, a longer page at a time, till the row is full.
const PLEX_SHELF_READ_PART = 200;
const PLEX_SHELF_PARTS = 10;
const SHELF_KINDS: Record<string, MediaShelfKind> = { movie: "movie", show: "show", episode: "episode", season: "season" };

// `leftOut`: the libraries an admin left out, by id. An item that doesn't say
// which it's from may be from one of those, so it goes with them.
export function mapPlexShelf(raw: unknown, leftOut: readonly string[] = []): ShelfItem[] {
  return items<RawItem>((raw as Container<unknown>)?.MediaContainer, "Metadata")
    .slice(0, leftOut.length > 0 ? PLEX_SHELF_READ_PART : PLEX_SHELF_READ)
    .flatMap((i): ShelfItem[] => {
      if (leftOut.length > 0) {
        const library = num(i?.librarySectionID) ?? str(i?.librarySectionID, 12);
        if (library === "" || leftOut.includes(String(library))) return [];
      }
      const id = str(i?.ratingKey, 20);
      const kind = SHELF_KINDS[str(i?.type, 20)];
      if (!/^\d+$/.test(id) || !kind) return [];
      const title = shelfTitle(str(i.title, 1_000)).slice(0, 120) || "(untitled)";
      const added = num(i.addedAt);
      const at = added !== null && added > 0 ? added * 1000 : null;
      const year = num(i.year);
      if (kind === "episode") {
        const s = num(i.parentIndex);
        const e = num(i.index);
        const code = s !== null && e !== null ? `S${pad(s)}E${pad(e)}` : "";
        // With no show's name, the episode's own is the card's, and isn't
        // said again under it.
        const show = str(i.grandparentTitle);
        return [{ id, kind, name: show || title, year: null, detail: [code, show ? title : ""].filter(Boolean).join(" · "), at, image: artwork(i.grandparentThumb) ?? artwork(i.thumb) }];
      }
      if (kind === "season") {
        return [{ id, kind, name: str(i.parentTitle) || title, year: null, detail: title, at, image: artwork(i.thumb) ?? artwork(i.parentThumb) }];
      }
      return [{ id, kind, name: title, year: year && year > 1800 ? year : null, detail: "", at, image: artwork(i.thumb) }];
    })
    .slice(0, PLEX_SHELF_CAP);
}

// --- Reading Plex ---

const KEY_ERRORS = { 401: "Invalid token", 403: "Invalid token" };
const headers = (cfg: PlexConfig) => ({ "X-Plex-Token": cfg.apiKey, Accept: "application/json" });

async function plexJson<T>(cfg: PlexConfig, path: string): Promise<T> {
  const { res, text } = await serviceRequest(`${serviceBase(cfg.url)}${path}`, { headers: headers(cfg) });
  throwForStatus(res, KEY_ERRORS);
  return parseJson<T>(text);
}

// What a section counts: films, shows, albums (as Jellyfin's page does),
// or whatever the section holds.
const SECTION_TYPES: Record<string, number> = { movie: 1, show: 2, artist: 9 };

async function libraries(cfg: PlexConfig): Promise<PlexLibrary[]> {
  const raw = await plexJson<Container<unknown>>(cfg, "/library/sections");
  const list = items<RawSection>(raw?.MediaContainer, "Directory").slice(0, PLEX_LIBRARY_CAP);
  return Promise.all(
    list.map(async (s): Promise<PlexLibrary> => {
      const kind = str(s.type, 20);
      const key = str(s.key, 12);
      const type = SECTION_TYPES[kind];
      const count = /^\d+$/.test(key)
        ? await plexJson<Container<{ totalSize?: unknown }>>(
            cfg,
            `/library/sections/${key}/all?${type ? `type=${type}&` : ""}X-Plex-Container-Start=0&X-Plex-Container-Size=0`
          )
            .then((r) => num(r?.MediaContainer?.totalSize))
            .catch(() => null)
        : null;
      return { name: str(s.title, 60) || "Library", kind, count };
    })
  );
}

// What changes slowly: the server's name, version and identifier, and on
// the page the libraries with their counts, what was added lately and the
// update waiting. Read once every SLOW_MS a server, not at the page's live
// rate, as Jellyfin's is (#659); the sessions alone are read each time. A
// reading with a part that failed isn't kept, so it's tried again on the
// next poll.
const SLOW_MS = 5 * 60_000;
type Held = { at: number; value: Promise<unknown> };
const slowState = globalSingleton<Map<string, Held>>("__ctrlcenterPlexSlow", () => new Map());

const heldKey = (cfg: PlexConfig, part: string) => createHash("sha256").update(`${part}\n${serviceBase(cfg.url)}\n${cfg.apiKey}`).digest("hex");
const heldNow = (key: string) => {
  const hit = slowState.get(key);
  return hit && Date.now() - hit.at < SLOW_MS ? hit : null;
};
function held<T>(cfg: PlexConfig, part: string, read: () => Promise<T>, failed: (v: T) => boolean = () => false): Promise<T> {
  const key = heldKey(cfg, part);
  const hit = heldNow(key);
  if (hit) return hit.value as Promise<T>;
  const value = read();
  const entry = { at: Date.now(), value };
  slowState.set(key, entry);
  const drop = () => {
    if (slowState.get(key) === entry) slowState.delete(key);
  };
  value.then((v) => {
    if (failed(v)) drop();
  }, drop);
  // A stale one goes: a server since removed, or a token since changed.
  for (const [k, e] of slowState) if (Date.now() - e.at >= SLOW_MS) slowState.delete(k);
  return value;
}

// For the tests: forget what's held.
export function forgetPlexReadings(): void {
  slowState.clear();
}

// Everything Plex says is in a MediaContainer: with none, it's some other
// service that speaks JSON, which read as a Plex with nothing playing (#1489).
async function readRoot(cfg: PlexConfig): Promise<RawRoot> {
  const info = (await plexJson<Container<RawRoot> | null>(cfg, "/"))?.MediaContainer;
  if (!info || typeof info !== "object") throw notTheService("Plex");
  return info;
}
const root = (cfg: PlexConfig) => held(cfg, "root", () => readRoot(cfg));

// The sessions, and for each listed one whose video Plex converts, what its
// file is (#802): the session itself has only what's sent. One more request
// for each such film or episode, held as the rest of what changes slowly is,
// and one that fails isn't tried again till then. A slow answer isn't waited
// for: it's there by the next reading. With many, a few new ones are asked for
// each time, and the rest with the next.
const SOURCE_WAIT_MS = 1_500;
const SOURCES_AT_ONCE = 6;
const sourceKey = (from: { item: string; media: string }) => `${from.item}/${from.media}`;
async function readSessions(cfg: PlexConfig): Promise<ReturnType<typeof mapPlexSessions>> {
  const raw = await plexJson<unknown>(cfg, "/status/sessions");
  let asked = 0;
  const from = playingIn(raw)
    .slice(0, PLEX_SESSION_CAP)
    .flatMap((s) => plexSourceOf(s) ?? [])
    .filter((f) => heldNow(heldKey(cfg, `item:${f.item}`)) !== null || asked++ < SOURCES_AT_ONCE);
  if (from.length === 0) return mapPlexSessions(raw);
  const sources = new Map<string, VideoQuality | undefined>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => (timer = setTimeout(resolve, SOURCE_WAIT_MS)));
  const read = Promise.all(
    from.map(async (f) => {
      const versions = await held(cfg, `item:${f.item}`, () => plexJson<unknown>(cfg, `/library/metadata/${f.item}`).then(plexVersions, () => []));
      sources.set(sourceKey(f), plexSourceQuality(versions, f.media));
    })
  );
  await Promise.race([read, late]).finally(() => clearTimeout(timer));
  return mapPlexSessions(raw, sources);
}

export async function getPlexSnapshot(cfg: PlexConfig): Promise<PlexSnapshot> {
  const [info, sessions] = await Promise.all([root(cfg), readSessions(cfg)]);
  return { version: version(info.version), server: str(info.machineIdentifier, 80), ...sessions };
}

// Only a server's owner may ask; a shared user's token is turned down.
const readUpdate = (cfg: PlexConfig) => plexJson<Container<{ Release?: unknown }>>(cfg, "/updater/status");
const releaseOf = (update: Container<{ Release?: unknown }> | null): string | null => {
  const release = items<{ version?: unknown }>(update?.MediaContainer, "Release")[0];
  return release ? version(release.version) || null : null;
};
// The release Plex says is waiting, or null when it's up to date, for the
// alert about one (#1443): the card's snapshot leaves it out.
export const getPlexUpdate = async (cfg: PlexConfig): Promise<string | null> => releaseOf(await readUpdate(cfg));

type Slow = { libs: PlexLibrary[] | null; recent: unknown; update: Container<{ Release?: unknown }> | null };

export async function getPlexDetail(cfg: PlexConfig): Promise<PlexDetail> {
  const quiet = <T,>(p: Promise<T>) => p.catch(() => null);
  const [info, sessions, slow] = await Promise.all([
    root(cfg),
    readSessions(cfg),
    held<Slow>(
      cfg,
      "detail",
      () =>
        Promise.all([
          quiet(libraries(cfg)),
          quiet(plexJson<unknown>(cfg, `/library/recentlyAdded?X-Plex-Container-Start=0&X-Plex-Container-Size=${PLEX_RECENT_CAP}`)),
          quiet(readUpdate(cfg)),
        ]).then(([libs, recent, update]) => ({ libs, recent, update })),
      (v) => v.libs === null || v.recent === null
    ),
  ]);
  const latest = releaseOf(slow.update);
  return {
    version: version(info.version),
    server: str(info.machineIdentifier, 80),
    serverName: str(info.friendlyName, 60),
    latest,
    updateAvailable: latest !== null,
    ...sessions,
    libraries: slow.libs ?? [],
    recent: mapPlexRecent(slow.recent),
  };
}

// What was added lately, for the Media page (#840): the same list the
// page reads, a longer page of it. The Media page holds what it reads
// (lib/media.ts): held here too, a new film took minutes more to show.
export async function getPlexShelf(cfg: PlexConfig, leftOut: readonly string[] = []): Promise<ShelfItem[]> {
  const size = leftOut.length > 0 ? PLEX_SHELF_READ_PART : PLEX_SHELF_READ;
  const read = (start: number) => plexJson<Container<unknown>>(cfg, `/library/recentlyAdded?X-Plex-Container-Start=${start}&X-Plex-Container-Size=${size}`);
  const shelf: ShelfItem[] = [];
  for (let part = 0; part < (leftOut.length > 0 ? PLEX_SHELF_PARTS : 1); part++) {
    const page = await read(part * size);
    const seen = new Set(shelf.map((i) => i.id));
    shelf.push(...mapPlexShelf(page, leftOut).filter((i) => !seen.has(i.id)));
    if (shelf.length >= PLEX_SHELF_CAP || items(page?.MediaContainer, "Metadata").length < size) break;
  }
  return shelf.slice(0, PLEX_SHELF_CAP);
}

// The libraries that feed it: films and shows, a home video's among them.
export async function getPlexLibraries(cfg: PlexConfig): Promise<ShelfLibrary[]> {
  const raw = await plexJson<Container<unknown>>(cfg, "/library/sections");
  return namedApart(
    items<RawSection>(raw?.MediaContainer, "Directory").flatMap((s) => {
      const id = str(s.key, 12);
      const type = str(s.type, 20);
      if (!/^\d+$/.test(id) || !["movie", "show"].includes(type)) return [];
      return [{ id, name: str(s.title, 120) || "Library", holds: type === "movie" ? ("films" as const) : ("shows" as const) }];
    })
  );
}

// An item's artwork, for the page (#664): fetched with the token through
// Plex's own image resizer, so the browser never needs it, by the artwork's
// path on the server alone, and only a raster image is passed on. Read
// capped as it arrives, and a body not taken is cancelled, as Jellyfin's.
export const PLEX_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
// `size` is the poster's, in pixels: the Monitor page's small one, or the
// Media page's (#840).
export async function plexImage(
  cfg: PlexConfig,
  path: string,
  size: { width: number; height: number } = { width: 104, height: 156 }
): Promise<{ type: string; body: Uint8Array<ArrayBuffer> }> {
  if (!ARTWORK_PATH.test(path)) throw new ServiceError("Not artwork");
  const res = await serviceFetch(
    `${serviceBase(cfg.url)}/photo/:/transcode?width=${Math.round(size.width)}&height=${Math.round(size.height)}&minSize=1&upscale=1&url=${encodeURIComponent(path)}`,
    { headers: { "X-Plex-Token": cfg.apiKey } }
  );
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
  const bytes = await readCappedBytes(res, PLEX_IMAGE_MAX_BYTES);
  if (bytes === null) return refuse(new ServiceError("Response too large"));
  return { type, body: new Uint8Array(bytes) };
}

// Fresh reachability check for "Test connection": the server's root needs
// the token and names the server and its version.
export async function probePlex(cfg: PlexConfig): Promise<ProbeResult> {
  return runProbe("plex", async () => {
    const info = await readRoot(cfg);
    const v = version(info.version);
    const name = str(info.friendlyName, 60);
    return `Plex Media Server${v ? ` ${v}` : ""}${name ? ` on ${name}` : ""}`;
  });
}
