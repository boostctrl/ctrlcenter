// Server-side proxy cache for the icon sets on the CDN (#128, and more sets
// than dashboard-icons since #1418: lib/icon-sets.ts). Slug icons
// used to be fetched from cdn.jsdelivr.net by every visitor's browser at
// render time, so an offline/air-gapped install showed no icons at all and a
// CDN hiccup blanked random tiles. Now the client asks this server
// (/api/icons/cdn/<slug>), which fetches an icon once, stores it beside the
// uploaded icons in the data volume, and serves it locally from then on — the
// dashboard works fully offline for every icon it actually uses. The on-disk
// cache is bounded (ICON_CACHE_MAX_BYTES) and evicts least-recently-served
// icons past that; an evicted icon is simply re-fetched next time it's used.
//
// SSRF posture: the upstream URL is a fixed template on one host; the only
// caller-controlled part is the slug, validated to the CDN set's own shape
// (lowercase alphanumerics and dashes). No redirect following. A name of
// another set than dashboard-icons has to be on the set's list too, which
// also keeps out Material's icons that its licence isn't for.
//
// Most of dashboard-icons' icons are drawings (SVG); some 800 exist only as a
// PNG (#1370). A drawing is always asked for first, and a PNG only for a name
// the set's own list has as nothing else, so an icon that has a drawing is
// never kept as the lesser one because the CDN turned it down for a moment.
// The few drawings known to be no use (PNG_INSTEAD) aren't asked for.

import fs from "fs/promises";
import path from "path";
import { readCapped, readCappedBytes } from "./fetch-body";
import { FAINT_ICONS, PNG_INSTEAD, REFUSED_ICONS, VARIANT_ICONS, rightPair } from "./icon-facts";
import { MATERIAL_VERSION, inSet, type IconSetId } from "./icon-sets";
import { log, hostOf, errorReason } from "./log";
import materialNames from "./material-icons/names.json" with { type: "json" };
import { pngSize } from "./png";
import { globalSingleton } from "./singleton";

// Cached CDN icons live in their own subdir (not uploads/ — an upload's name
// could otherwise collide with a slug) inside the same mounted volume. Untraced
// like CONFIG_PATH (lib/config/store.ts): a runtime dir, not a build input.
// Resolved per call and untraced, like the other runtime files beside
// config.yaml (#370): built on a module-level constant, Next's file tracing
// followed the directory and copied a dev checkout's icon cache into the standalone
// output (#554).
function cacheDir(): string {
  const configPath =
    process.env.CONFIG_PATH ||
    path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
  return path.join(/* turbopackIgnore: true */ path.dirname(configPath), "icons");
}

// Where each set's files are: an icon is under svg/ or png/ there.
const SETS: Record<IconSetId, string> = {
  "dashboard-icons": "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons@main",
  selfhst: "https://cdn.jsdelivr.net/gh/selfhst/icons@main",
  mdi: `https://cdn.jsdelivr.net/npm/@mdi/svg@${MATERIAL_VERSION}`,
};

// The sets' own files about themselves, kept beside the icons:
// dashboard-icons' index (compactIconMetadata), and the lists of what the sets
// have, of which only the names are kept (iconNames). Material's names don't
// change, and are the app's own.
type SetFile = { name: string; url: string; keep?: (text: string) => string };
const METADATA: SetFile = { name: "metadata.json", url: `${SETS["dashboard-icons"]}/metadata.json` };
const NAMES = {
  "dashboard-icons": { name: "names.json", url: `${SETS["dashboard-icons"]}/tree.json`, keep: namesInTree },
  selfhst: { name: "names-selfhst.json", url: `${SETS.selfhst}/index.json`, keep: namesInIndex },
} satisfies Record<string, SetFile>;

// Same per-file cap as uploaded icons; the set's own files are big indexes and
// get their own generous bound.
const MAX_CDN_ICON_BYTES = 512 * 1024;
const MAX_SET_FILE_BYTES = 8 * 1024 * 1024;

const FETCH_TIMEOUT_MS = 5_000;
// How long to wait before asking again for an icon the CDN refused with a 403
// or a 5xx (#1084). jsDelivr sometimes turns down a less-used file of the set
// ("Package size exceeded the configured limit of 50 MB") and serves it a
// moment later; a popular one, already in its cache, is served at once.
const RETRY_PAUSE_MS = 1_000;
// How long a failed slug is remembered before the CDN is asked again — keeps
// an offline install (or a typo'd slug on every render) from re-fetching per
// request, while recovering reasonably fast once connectivity returns.
const NEGATIVE_TTL_MS = 5 * 60_000;
// Hard cap on remembered failures. /api/icons/cdn/<slug> is public, and every
// well-formed slug the CDN doesn't have adds a negative-cache entry — so an
// unauthenticated visitor hitting a stream of DISTINCT bogus (but slug-shaped)
// names would otherwise grow this map without bound (memory-exhaustion DoS).
// The cap is far above any real dashboard's distinct-icon count, so bounding
// it only ever bites under that abuse, where evicting the oldest failures is
// the right trade: at worst an evicted bogus slug is re-fetched once.
const MAX_NEGATIVE_ENTRIES = 4096;
// How long the set's own files are considered fresh; after that the next
// request revalidates them (and keeps serving the stale copy if the CDN is
// unreachable — stale variants beat no variants).
const SET_FILE_TTL_MS = 24 * 3_600_000;
// Cap on concurrent upstream fetches: a cold icon-picker browse fans out ~120
// tiles at once, and this server shouldn't stampede the CDN (or exhaust its
// own sockets) relaying that.
const MAX_UPSTREAM_FETCHES = 8;

// On-disk cache budget (#183). /api/icons/cdn/<slug> is public and each fetched
// icon is stored "forever"; without a bound, an unauthenticated visitor
// enumerating the set's real slugs (its slug list is public) could pre-warm the
// whole set — thousands of files, on the order of 100 MB–1 GB — and crowd a
// small data volume. Cap the total bytes of cached icons and evict the
// least-recently-served when the cap is exceeded. The default comfortably fits
// any real dashboard (which uses a few MB of icons); set
// CTRLCENTER_ICON_CACHE_MAX_BYTES to shrink it for a tiny volume.
const ICON_CACHE_MAX_BYTES = (() => {
  const n = Number(process.env.CTRLCENTER_ICON_CACHE_MAX_BYTES);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 64 * 1024 * 1024;
})();
// Evict down to this low-water mark rather than just under the cap, so eviction
// — which scans the dir — runs once per many writes at capacity, not on every
// write. Floored at one icon's max size so a single fresh icon can never exceed
// it and get evicted the instant it's written.
const ICON_CACHE_EVICT_TO_BYTES = Math.min(
  ICON_CACHE_MAX_BYTES,
  Math.max(Math.floor(ICON_CACHE_MAX_BYTES * 0.9), MAX_CDN_ICON_BYTES)
);
// Debounce serve-time mtime bumps: an icon served within this window keeps its
// recency without another disk write (write wear matters on the SD/eMMC cards
// homelab hosts run on). mtime is the LRU key, so this is the resolution of
// "recently served".
const ICON_TOUCH_INTERVAL_MS = 6 * 3_600_000;
// Bound the in-memory last-served map like the negative cache, so serving a
// flood of distinct valid slugs can't grow it without limit.
const MAX_SERVED_ENTRIES = 8192;

// The dashboard-icons set names files with lowercase alphanumerics and dashes.
// Anything else can't be one of its icons — reject before touching disk or
// network (this is also what keeps the request path traversal-free).
export function isCdnIconSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,99}$/.test(slug);
}

// Cross-request state, on globalThis because Next bundles lib/* per route
// entry (see lib/config/store.ts): one in-flight map so concurrent requests for a
// slug share a single upstream fetch, one negative cache, the set's own files
// as last read, and one upstream-fetch semaphore.
export type CdnIcon = { bytes: Uint8Array; type: "image/svg+xml" | "image/png" };
type IconCacheState = {
  inflight: Map<string, Promise<CdnIcon | null>>;
  negativeUntil: Map<string, number>;
  files: Map<string, { text: string; at: number }>;
  filesInflight: Map<string, Promise<string | null>>;
  active: number;
  waiters: (() => void)[];
  // Running total of cached-icon bytes (null until first computed by a scan),
  // plus a dedupe handle so concurrent writes trigger at most one eviction pass.
  diskBytes: number | null;
  evictInFlight: Promise<void> | null;
  // slug → last time we bumped its file mtime, to debounce serve-time touches.
  lastServed: Map<string, number>;
};
const state = globalSingleton<IconCacheState>("__ctrlcenterIconCache", () => ({
  inflight: new Map(),
  negativeUntil: new Map(),
  files: new Map(),
  filesInflight: new Map(),
  active: 0,
  waiters: [],
  diskBytes: null,
  evictInFlight: null,
  lastServed: new Map(),
}));

// Remember a slug the CDN didn't serve, so the next request degrades instead
// of re-fetching for NEGATIVE_TTL_MS — bounding the map so a flood of distinct
// bogus slugs can't grow it without limit. At the cap, drop already-expired
// entries first (dead weight the hot path ignores anyway); if it's still full
// of live entries, evict oldest-inserted (Map keeps insertion order) until
// under the cap. Re-setting an existing slug keeps its position, which is fine.
function rememberNegative(slug: string): void {
  const now = Date.now();
  if (!state.negativeUntil.has(slug) && state.negativeUntil.size >= MAX_NEGATIVE_ENTRIES) {
    for (const [k, until] of state.negativeUntil) {
      if (until <= now) state.negativeUntil.delete(k);
    }
    while (state.negativeUntil.size >= MAX_NEGATIVE_ENTRIES) {
      const oldest = state.negativeUntil.keys().next().value;
      if (oldest === undefined) break;
      state.negativeUntil.delete(oldest);
    }
  }
  state.negativeUntil.set(slug, now + NEGATIVE_TTL_MS);
}

// Run `fn` holding one of the MAX_UPSTREAM_FETCHES slots; callers past the cap
// queue and are released one per completion.
async function withUpstreamSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (state.active >= MAX_UPSTREAM_FETCHES) {
    await new Promise<void>((resolve) => {
      state.waiters.push(() => resolve());
    });
  }
  state.active++;
  try {
    return await fn();
  } finally {
    state.active--;
    state.waiters.shift()?.();
  }
}

async function writeFileAtomic(dest: string, data: Uint8Array | string): Promise<void> {
  const tmp = `${dest}.tmp`;
  await fs.mkdir(cacheDir(), { recursive: true });
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, dest);
}

// Every cached icon with its size and mtime (the LRU key). Only `<slug>.svg`
// and `<slug>.png` files count toward the budget — the set's own files, temp
// files, and anything else are ignored. Best-effort: an entry that races away between readdir and stat is
// skipped. Returns [] when the cache dir doesn't exist yet.
async function listCachedIcons(): Promise<
  { file: string; slug: string; size: number; mtimeMs: number }[]
> {
  let names: string[];
  try {
    names = await fs.readdir(cacheDir());
  } catch {
    return [];
  }
  const out: { file: string; slug: string; size: number; mtimeMs: number }[] = [];
  for (const name of names) {
    if (!/\.(svg|png)$/.test(name)) continue;
    const file = path.join(/* turbopackIgnore: true */ cacheDir(), name);
    try {
      const st = await fs.stat(file);
      if (st.isFile())
        out.push({ file, slug: name.slice(0, -4), size: st.size, mtimeMs: st.mtimeMs });
    } catch {
      // Gone between readdir and stat — ignore.
    }
  }
  return out;
}

// Evict least-recently-served icons until the cache is at/under the low-water
// mark. Recency is the file mtime, bumped on serve (touchOnServe), so a
// write-once icon that's never served again ages out before ones in active use.
// Resyncs diskBytes from the fresh scan, self-healing any drift. Never throws.
async function evictToBudget(): Promise<void> {
  const entries = await listCachedIcons();
  entries.sort((a, b) => a.mtimeMs - b.mtimeMs); // oldest-served first
  let total = entries.reduce((sum, e) => sum + e.size, 0);
  for (const e of entries) {
    if (total <= ICON_CACHE_EVICT_TO_BYTES) break;
    try {
      await fs.unlink(e.file);
      total -= e.size;
      state.lastServed.delete(e.slug);
    } catch {
      // Couldn't remove (raced/locked): leave it counted and move on.
    }
  }
  state.diskBytes = total;
}

// Account for a freshly written icon and evict if the budget is now exceeded.
// The first call after boot scans the existing dir to seed the running total
// (which already includes the just-written file); later calls just add to it.
// Eviction is deduped so a burst of concurrent writes shares one pass.
async function accountForWrite(writtenBytes: number): Promise<void> {
  if (state.diskBytes === null) {
    state.diskBytes = (await listCachedIcons()).reduce((s, e) => s + e.size, 0);
  } else {
    state.diskBytes += writtenBytes;
  }
  if (state.diskBytes <= ICON_CACHE_MAX_BYTES) return;
  if (!state.evictInFlight) {
    state.evictInFlight = evictToBudget().finally(() => {
      state.evictInFlight = null;
    });
  }
  await state.evictInFlight;
}

// Refresh a served icon's mtime so LRU eviction keeps in-use icons over idle
// ones — debounced to at most once per ICON_TOUCH_INTERVAL_MS per slug so a
// busy dashboard doesn't rewrite mtimes on every render. Fire-and-forget: the
// bump never blocks or fails the response.
function touchOnServe(slug: string, file: string): void {
  const now = Date.now();
  if (now - (state.lastServed.get(slug) ?? 0) < ICON_TOUCH_INTERVAL_MS) return;
  // Bound the map: drop the oldest-inserted entry when full. That slug merely
  // loses its debounce memory, so it's touched once more than needed — harmless.
  if (!state.lastServed.has(slug) && state.lastServed.size >= MAX_SERVED_ENTRIES) {
    const oldest = state.lastServed.keys().next().value;
    if (oldest !== undefined) state.lastServed.delete(oldest);
  }
  state.lastServed.set(slug, now);
  const when = new Date(now);
  fs.utimes(file, when, when).catch(() => {});
}

// What a file is, by what's in it: a drawing, a PNG an icon can be, or neither
// (a CDN's error page, one cut short, one too large to draw). By its name
// alone it can't be told: ten of the set's .png files are drawings.
function kindOf(bytes: Uint8Array): keyof typeof TYPES | null {
  if (pngSize(bytes)) return "png";
  const head = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart();
  return head.startsWith("<svg") || head.startsWith("<?xml") ? "svg" : null;
}
const TYPES = { svg: "image/svg+xml", png: "image/png" } as const;
const KINDS = ["svg", "png"] as const;
const iconFile = (slug: string, kind: keyof typeof TYPES) => path.join(/* turbopackIgnore: true */ cacheDir(), `${slug}.${kind}`);

// One try at the CDN for an icon's file: validated and stored, the icon;
// "again" for a refusal worth one more try after a pause (a 403 or a 5xx,
// #1084); "none" when the set doesn't have it; or null when nothing came, or
// something that isn't an icon.
async function fetchOnce(slug: string, folder: keyof typeof TYPES): Promise<CdnIcon | "again" | "none" | null> {
  const { set, name } = inSet(slug);
  const url = `${SETS[set]}/${folder}/${name}.${folder}`;
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: "error",
    });
    if (!res.ok) {
      // Its error page isn't wanted: let the connection go.
      await res.body?.cancel().catch(() => undefined);
      return res.status === 404 ? "none" : res.status === 403 || res.status >= 500 ? "again" : null;
    }
    // The body is read through the cap, so an oversized one is cancelled once
    // it passes it rather than buffered whole first (#479).
    const bytes = await readCappedBytes(res, MAX_CDN_ICON_BYTES);
    const kind = bytes && kindOf(bytes);
    if (!bytes || !kind) return null;
    await writeFileAtomic(iconFile(slug, kind), bytes);
    await accountForWrite(bytes.byteLength);
    return { bytes, type: TYPES[kind] };
  } catch (e) {
    // Network failure (offline, timeout): degrade — the client's
    // letter-avatar fallback takes over.
    log.debug("icon fetch failed", { host: hostOf(url), slug, reason: errorReason(e) });
    return null;
  }
}

// The same, asked once more after a pause when it's refused, with the
// upstream slot let go meanwhile.
async function fetchFile(slug: string, folder: keyof typeof TYPES): Promise<CdnIcon | "again" | "none" | null> {
  const got = await withUpstreamSlot(() => fetchOnce(slug, folder));
  if (got !== "again") return got;
  await new Promise((resolve) => setTimeout(resolve, RETRY_PAUSE_MS));
  return withUpstreamSlot(() => fetchOnce(slug, folder));
}

// Fetch one icon from the CDN, store it, return it — or null, with the slug
// negative-cached. Its drawing is asked for first, and its PNG only when the
// set has no drawing of that name, or none that's any use. Only a good copy is
// ever written, so a refusal never touches an icon already stored; and one
// stored is served from disk without asking the CDN again (getCdnIcon).
async function fetchAndStore(slug: string): Promise<CdnIcon | null> {
  const { set, name } = inSet(slug);
  let got: Awaited<ReturnType<typeof fetchFile>> = null;
  if (set === "dashboard-icons") {
    got = await fetchFile(slug, PNG_INSTEAD.has(slug) ? "png" : "svg");
    if ((got === "none" || got === "again") && (await iconNames(set))?.png.has(slug)) got = await fetchFile(slug, "png");
  } else {
    // Asked for by the list alone: one that isn't on it isn't asked for.
    const names = await iconNames(set);
    if (names?.png.has(name) || PNG_INSTEAD.has(slug)) got = await fetchFile(slug, "png");
    else if (names?.svg.has(name)) got = await fetchFile(slug, "svg");
  }
  if (got && typeof got === "object") return got;
  rememberNegative(slug);
  return null;
}

// One CDN icon: from the disk cache when present, fetched-and-cached on first
// use, null when the slug is invalid/unknown or the CDN is unreachable with no
// cached copy.
export async function getCdnIcon(slug: string): Promise<CdnIcon | null> {
  if (!isCdnIconSlug(slug)) return null;
  for (const kind of KINDS) {
    // One stored before it was known to be no use.
    if (kind === "svg" && PNG_INSTEAD.has(slug)) continue;
    const file = iconFile(slug, kind);
    try {
      const bytes = await fs.readFile(file);
      touchOnServe(slug, file);
      return { bytes, type: TYPES[kind] };
    } catch {
      // Not cached yet.
    }
  }
  if (Date.now() < (state.negativeUntil.get(slug) ?? 0)) return null;
  let pending = state.inflight.get(slug);
  if (!pending) {
    pending = fetchAndStore(slug).finally(() => state.inflight.delete(slug));
    state.inflight.set(slug, pending);
  }
  return pending;
}

// --- The set's own files ---

const setFilePath = (file: SetFile) => path.join(/* turbopackIgnore: true */ cacheDir(), file.name);

// One of them from the CDN, stored; null when it can't be had. A refusal
// (a 403 or a 5xx) is asked once more after a pause, as an icon's is
// (#1084, #1093).
async function fetchSetFile(file: SetFile): Promise<string | null> {
  const got = await fetchSetFileOnce(file);
  if (got !== "again") return got;
  await new Promise((resolve) => setTimeout(resolve, RETRY_PAUSE_MS));
  const again = await fetchSetFileOnce(file);
  return again === "again" ? null : again;
}

async function fetchSetFileOnce(file: SetFile): Promise<string | null | "again"> {
  try {
    const res = await fetch(file.url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: "error",
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return res.status === 403 || res.status >= 500 ? "again" : null;
    }
    const text = await readCapped(res, MAX_SET_FILE_BYTES);
    if (!text) return null;
    JSON.parse(text); // must be valid JSON, not an error page
    const kept = file.keep ? file.keep(text) : text;
    await writeFileAtomic(setFilePath(file), kept);
    return kept;
  } catch (e) {
    log.debug("icon set file fetch failed", { file: file.name, reason: errorReason(e) });
    return null;
  }
}

// One of the set's files as text: served from memory while fresh, revalidated
// from the CDN after SET_FILE_TTL_MS, and falling back to whatever disk copy
// exists when the CDN is unreachable — null only when there has never been a
// successful fetch.
async function readSetFile(file: SetFile): Promise<string | null> {
  const held = state.files.get(file.name);
  if (held && Date.now() - held.at < SET_FILE_TTL_MS) return held.text;
  // A fresh-enough disk copy (from a previous process) avoids refetching on
  // every boot; its mtime is the fetch time.
  try {
    const stat = await fs.stat(setFilePath(file));
    if (Date.now() - stat.mtimeMs < SET_FILE_TTL_MS) {
      const text = await fs.readFile(setFilePath(file), "utf8");
      state.files.set(file.name, { text, at: stat.mtimeMs });
      return text;
    }
  } catch {
    // No disk copy yet.
  }
  let pending = state.filesInflight.get(file.name);
  if (!pending) {
    pending = fetchSetFile(file).finally(() => state.filesInflight.delete(file.name));
    state.filesInflight.set(file.name, pending);
  }
  const fetched = await pending;
  if (fetched !== null) {
    state.files.set(file.name, { text: fetched, at: Date.now() });
    return fetched;
  }
  // Offline / CDN down: serve the stale disk copy when one exists, and
  // remember it in memory with a short-lived stamp so the next TTL check
  // retries the CDN soon rather than pinning stale data for a day.
  try {
    const text = await fs.readFile(setFilePath(file), "utf8");
    state.files.set(file.name, { text, at: Date.now() - SET_FILE_TTL_MS + NEGATIVE_TTL_MS });
    return text;
  } catch {
    return null;
  }
}

// The icon set's metadata.json (theme-variant index).
export function getCdnIconMetadata(): Promise<string | null> {
  return readSetFile(METADATA);
}

// A set's names as its list gives them, by whether each is a drawing or only a
// PNG, without the few the app won't serve (REFUSED_ICONS).
function listed(prefix: string, svg: string[], png: string[]): string {
  const good = (names: string[]) => [...new Set(names)].filter((name) => isCdnIconSlug(prefix + name) && !REFUSED_ICONS.has(prefix + name)).sort();
  if (svg.length === 0) throw new Error("no names in the icon set's list");
  const drawn = new Set(svg);
  return JSON.stringify({ svg: good(svg), png: good(png.filter((name) => !drawn.has(name))) });
}

const isText = (v: unknown): v is string => typeof v === "string";

// dashboard-icons': its folders' files.
function namesInTree(text: string): string {
  const tree = JSON.parse(text) as { svg?: unknown; png?: unknown } | null;
  const names = (files: unknown, kind: string) =>
    (Array.isArray(files) ? files : []).filter((f): f is string => isText(f) && f.endsWith(`.${kind}`)).map((f) => f.slice(0, -kind.length - 1));
  return listed("", names(tree?.svg, "svg"), names(tree?.png, "png"));
}

// selfh.st's: a line an icon, which says whether it's an SVG, and whether it
// has a pale file and a dark one beside it.
function namesInIndex(text: string): string {
  const icons = JSON.parse(text) as unknown;
  const svg: string[] = [];
  const png: string[] = [];
  for (const icon of Array.isArray(icons) ? (icons as Record<string, unknown>[]) : []) {
    const name = icon?.Reference;
    if (!isText(name)) continue;
    const to = icon.SVG === "Yes" ? svg : png;
    to.push(name);
    if (icon.Light === "Yes") to.push(`${name}-light`);
    if (icon.Dark === "Yes") to.push(`${name}-dark`);
  }
  return listed("sh-", svg, png);
}

export type IconNames = { svg: ReadonlySet<string>; png: ReadonlySet<string> };
const material: IconNames = { svg: new Set(materialNames.flatMap((line) => line.split(" "))), png: new Set() };
const namesMemo = new Map<string, { source: string; names: IconNames }>();

// A set's names, or null when its list has never been had.
export async function iconNames(set: IconSetId): Promise<IconNames | null> {
  if (set === "mdi") return material;
  const text = await readSetFile(NAMES[set]);
  if (text === null) return null;
  const held = namesMemo.get(set);
  if (held?.source === text) return held.names;
  try {
    const { svg, png } = JSON.parse(text) as { svg: string[]; png: string[] };
    const names = { svg: new Set(svg), png: new Set(png) };
    namesMemo.set(set, { source: text, names });
    return names;
  } catch {
    return null; // a copy on disk that isn't ours
  }
}

// --- An icon for the card it's on ---

// Near white and near black, as text is on either card.
const INK = { dark: "#e6e7ec", light: "#383b44" };

// An icon of the sets the server draws for the card (lib/icon-sets.ts
// drawnForCard): Material's in the ink that shows on it, as each is one color
// and black as it comes, and selfh.st's by its pale or dark file where the
// first hardly shows. Any other is as it is. On no card, as in a browser's
// tab, Material's goes by the browser's own dark or light.
export async function getIconFor(slug: string, card: "dark" | "light" | null): Promise<CdnIcon | null> {
  const { set } = inSet(slug);
  if (card && set === "selfhst" && VARIANT_ICONS[card].has(slug)) {
    const other = await getCdnIcon(`${slug}-${card === "dark" ? "light" : "dark"}`);
    if (other) return other;
  }
  const icon = await getCdnIcon(slug);
  if (!icon || set !== "mdi") return icon;
  const svg = new TextDecoder().decode(icon.bytes);
  const inked = card
    ? svg.replace("<svg ", `<svg fill="${INK[card]}" `)
    : svg.replace(/<svg [^>]*>/, (tag) => `${tag}<style>path{fill:${INK.light}}@media(prefers-color-scheme:dark){path{fill:${INK.dark}}}</style>`);
  return { ...icon, bytes: new TextEncoder().encode(inked) };
}

// What a page needs of the icon set: from metadata.json, which slugs have
// light and dark variants, and their names; and from what the app has measured
// (lib/icon-facts.ts), which icons hardly show on a dark card or a light one
// (#1328), with the pairs the index has the wrong way round put right
// (#1304). The full index is ~1.2 MB (aliases, categories, authors for ~3,400
// icons) and was downloaded by every public page that rendered an icon (#276);
// this is ~14 KB gzipped.
export function compactIconMetadata(text: string, faint = FAINT_ICONS): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return "{}";
  }
  if (!parsed || typeof parsed !== "object") return "{}";
  const out: Record<string, { colors?: { light?: string; dark?: string }; faint?: "dark" | "light" }> = {};
  for (const [slug, entry] of Object.entries(parsed as Record<string, unknown>)) {
    const colors = (entry as { colors?: { light?: unknown; dark?: unknown } } | null)
      ?.colors;
    if (!colors || typeof colors !== "object") continue;
    const light = typeof colors.light === "string" ? colors.light : undefined;
    const dark = typeof colors.dark === "string" ? colors.dark : undefined;
    if (!light && !dark) continue;
    out[slug] = { colors: rightPair(slug, { ...(light && { light }), ...(dark && { dark }) }) };
  }
  // By file, so a variant's too: one can be chosen by its own name.
  for (const card of ["dark", "light"] as const) for (const name of faint[card]) out[name] = { ...out[name], faint: card };
  return JSON.stringify(out);
}

// compactIconMetadata over the cached index, memoized on the source text so the
// parse runs once per metadata refresh rather than per request.
let compactMemo: { source: string; compact: string } | null = null;

export async function getIconVariantIndex(): Promise<string | null> {
  const text = await getCdnIconMetadata();
  if (text === null) return null;
  if (compactMemo?.source !== text) {
    compactMemo = { source: text, compact: compactIconMetadata(text) };
  }
  return compactMemo.compact;
}
