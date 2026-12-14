// Server-side proxy cache for the dashboard-icons CDN set (#128). Slug icons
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
// (lowercase alphanumerics and dashes). No redirect following.

import fs from "fs/promises";
import path from "path";
import { readCappedBytes } from "./fetch-body";
import { log, hostOf, errorReason } from "./log";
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

const CDN_SVG_BASE =
  "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons@main/svg";
const CDN_METADATA_URL =
  "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons@main/metadata.json";

// Same per-file cap as uploaded icons; metadata.json is one big index and gets
// its own generous bound.
const MAX_CDN_ICON_BYTES = 512 * 1024;
const MAX_METADATA_BYTES = 8 * 1024 * 1024;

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
// How long a fetched metadata.json is considered fresh; after that the next
// request revalidates it (and keeps serving the stale copy if the CDN is
// unreachable — stale variants beat no variants).
const METADATA_TTL_MS = 24 * 3_600_000;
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
// slug share a single upstream fetch, one negative cache, one metadata memo,
// and one upstream-fetch semaphore.
type IconCacheState = {
  inflight: Map<string, Promise<Uint8Array | null>>;
  negativeUntil: Map<string, number>;
  metadata: { text: string; at: number } | null;
  metadataInflight: Promise<string | null> | null;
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
  metadata: null,
  metadataInflight: null,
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
// files count toward the budget — metadata.json, temp files, and anything else
// are ignored. Best-effort: an entry that races away between readdir and stat is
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
    if (!name.endsWith(".svg")) continue;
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

// One try at the CDN for an icon: validated and stored, its bytes; "again"
// for a refusal worth one more try after a pause (a 403 or a 5xx, #1084); or
// null when the upstream says no for good, or the response doesn't look like
// the SVG it must be.
async function fetchOnce(slug: string, file: string): Promise<Uint8Array | "again" | null> {
  const url = `${CDN_SVG_BASE}/${slug}.svg`;
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: "error",
    });
    if (!res.ok) {
      // Its error page isn't wanted: let the connection go.
      await res.body?.cancel().catch(() => undefined);
      return res.status === 403 || res.status >= 500 ? "again" : null;
    }
    // Size + shape sanity: every icon in the set is a small SVG document. A
    // CDN error page or truncated body must not be cached as an icon. The
    // body is read through the cap, so an oversized one is cancelled once it
    // passes it rather than buffered whole first (#479).
    const bytes: Uint8Array | null = await readCappedBytes(res, MAX_CDN_ICON_BYTES);
    const head = bytes ? new TextDecoder().decode(bytes.subarray(0, 512)).trimStart() : "";
    if (
      !bytes ||
      bytes.byteLength === 0 ||
      !(head.startsWith("<svg") || head.startsWith("<?xml"))
    ) {
      return null;
    }
    await writeFileAtomic(file, bytes);
    await accountForWrite(bytes.byteLength);
    return bytes;
  } catch (e) {
    // Network failure (offline, timeout): degrade — the client's
    // letter-avatar fallback takes over.
    log.debug("icon fetch failed", { host: hostOf(url), slug, reason: errorReason(e) });
    return null;
  }
}

// Fetch one icon from the CDN, store it, return its bytes — or null, with the
// slug negative-cached. A refusal is asked once more after a pause, with the
// upstream slot let go meanwhile. Only a good copy is ever written, so a
// refusal never touches an icon already stored; and one stored is served from
// disk without asking the CDN again (getCdnIcon).
async function fetchAndStore(slug: string, file: string): Promise<Uint8Array | null> {
  let got = await withUpstreamSlot(() => fetchOnce(slug, file));
  if (got === "again") {
    await new Promise((resolve) => setTimeout(resolve, RETRY_PAUSE_MS));
    got = await withUpstreamSlot(() => fetchOnce(slug, file));
  }
  if (got && got !== "again") return got;
  rememberNegative(slug);
  return null;
}

// One CDN icon's SVG bytes: from the disk cache when present, fetched-and-
// cached on first use, null when the slug is invalid/unknown or the CDN is
// unreachable with no cached copy.
export async function getCdnIcon(slug: string): Promise<Uint8Array | null> {
  if (!isCdnIconSlug(slug)) return null;
  const file = path.join(/* turbopackIgnore: true */ cacheDir(), `${slug}.svg`);
  try {
    const bytes = await fs.readFile(file);
    touchOnServe(slug, file);
    return bytes;
  } catch {
    // Not cached yet.
  }
  if (Date.now() < (state.negativeUntil.get(slug) ?? 0)) return null;
  let pending = state.inflight.get(slug);
  if (!pending) {
    pending = fetchAndStore(slug, file).finally(() => state.inflight.delete(slug));
    state.inflight.set(slug, pending);
  }
  return pending;
}

const metadataFile = () => path.join(/* turbopackIgnore: true */ cacheDir(), "metadata.json");

async function fetchMetadata(): Promise<string | null> {
  try {
    const res = await fetch(CDN_METADATA_URL, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: "error",
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (text.length === 0 || text.length > MAX_METADATA_BYTES) return null;
    JSON.parse(text); // must be valid JSON, not an error page
    await writeFileAtomic(metadataFile(), text);
    return text;
  } catch (e) {
    log.debug("icon metadata fetch failed", { reason: errorReason(e) });
    return null;
  }
}

// The icon set's metadata.json (theme-variant index) as text: served from
// memory while fresh, revalidated from the CDN after METADATA_TTL_MS, and
// falling back to whatever disk copy exists when the CDN is unreachable —
// null only when there has never been a successful fetch.
export async function getCdnIconMetadata(): Promise<string | null> {
  if (state.metadata && Date.now() - state.metadata.at < METADATA_TTL_MS) {
    return state.metadata.text;
  }
  // A fresh-enough disk copy (from a previous process) avoids refetching on
  // every boot; its mtime is the fetch time.
  try {
    const stat = await fs.stat(metadataFile());
    if (Date.now() - stat.mtimeMs < METADATA_TTL_MS) {
      const text = await fs.readFile(metadataFile(), "utf8");
      state.metadata = { text, at: stat.mtimeMs };
      return text;
    }
  } catch {
    // No disk copy yet.
  }
  if (!state.metadataInflight) {
    state.metadataInflight = fetchMetadata().finally(() => {
      state.metadataInflight = null;
    });
  }
  const fetched = await state.metadataInflight;
  if (fetched !== null) {
    state.metadata = { text: fetched, at: Date.now() };
    return fetched;
  }
  // Offline / CDN down: serve the stale disk copy when one exists, and
  // remember it in memory with a short-lived stamp so the next TTL check
  // retries the CDN soon rather than pinning stale data for a day.
  try {
    const text = await fs.readFile(metadataFile(), "utf8");
    state.metadata = { text, at: Date.now() - METADATA_TTL_MS + NEGATIVE_TTL_MS };
    return text;
  } catch {
    return null;
  }
}

// The dashboard pages only need one thing from metadata.json: which slugs have
// light/dark variants, and their names. The full index is ~1.2 MB (aliases,
// categories, authors for ~3,400 icons) and was downloaded by every public
// page that rendered an icon (#276); the variant-only subset is ~40 KB. Same
// `{ slug: { colors } }` shape, so the client's lookup is unchanged.
export function compactIconMetadata(text: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return "{}";
  }
  if (!parsed || typeof parsed !== "object") return "{}";
  const out: Record<string, { colors: { light?: string; dark?: string } }> = {};
  for (const [slug, entry] of Object.entries(parsed as Record<string, unknown>)) {
    const colors = (entry as { colors?: { light?: unknown; dark?: unknown } } | null)
      ?.colors;
    if (!colors || typeof colors !== "object") continue;
    const light = typeof colors.light === "string" ? colors.light : undefined;
    const dark = typeof colors.dark === "string" ? colors.dark : undefined;
    if (!light && !dark) continue;
    out[slug] = { colors: { ...(light && { light }), ...(dark && { dark }) } };
  }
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
