import net from "node:net";
import { createHash } from "node:crypto";
import { fetchPicture, LAN_NAME, type Picture, type Reach } from "./outside-fetch";
import { globalSingleton } from "./singleton";
import { log, hostOf, errorReason } from "./log";
import { turns } from "./turns";

export { isPublicAddress, pictureType } from "./outside-fetch";

// A feed story's picture for the reading page (#841), and those in its text
// where it's read in the app (#1432), fetched by the server
// and passed on, so a visitor's browser reaches only CtrlCenter (the
// content-security policy's img-src) and never the hosts a feed names.
//
// The address comes from a feed the server already read (lib/feed.ts keeps
// an entry's picture), never from the browser: /api/feed/picture names a
// feed widget and a picture's id, and the route looks the address up among
// that widget's stories, or among one story's own. A feed is outside text, so what it names is held
// to lib/outside-fetch.ts's rules, but for one at that feed's own
// address (its scheme, host and port), which the admin chose: it may
// be on any port there, and at any address when that's held to its name some
// other way: over https (the certificate is the name's), by an IP address,
// or by a name only a LAN has (nas.lan, localhost). Not over plain http by
// any other name, whose owner could point it at your network between the
// feed and its picture. Each story is held to its own feed's address, never
// to another feed's on the same card.

export const MAX_PICTURE_BYTES = 3 * 1024 * 1024;
const LIMITS = { maxBytes: MAX_PICTURE_BYTES, timeoutMs: 6_000, redirects: 3 };
// Kept in memory for an hour, up to CACHE_BYTES in all, so a page of
// pictures read by the household costs one download each, not one a visit.
// The Reading page's own, some thirty a feed at a thumbnail's size, fitted in
// 32 MB. A story opened in the app has its pictures at the width of the page
// (#1432), some ten of 200 to 300 KB: another 32 MB holds a dozen such stories
// beside the page's, so going back to one asks for nothing again.
const PICTURE_TTL_MS = 60 * 60_000;
const CACHE_BYTES = 64 * 1024 * 1024;
// Fetched at once, whoever asks: a story can name a hundred, and each may be
// MAX_PICTURE_BYTES while it's coming in. The rest wait their turn. One card's
// are no more than half of them, so the others' still come while a story on it
// has a hundred that are slow.
const AT_ONCE = 8;
const EACH_CARD = 4;
// A picture that couldn't be had isn't asked for again for five minutes.
const FAILURE_TTL_MS = 5 * 60_000;
const MAX_FAILURES = 1_000;

// A picture's id in its address on this server: short, and saying nothing
// of where it's from.
export function pictureId(url: string): string {
  return createHash("sha256").update(url).digest("base64url").slice(0, 22);
}

// Where a browser asks for a story's picture: by its feed card and its id,
// never its own address (app/api/feed/picture). One in a story's text names
// the story too, by its id (lib/story.ts).
export function pictureSrc(card: string, url: string, story?: string): string {
  return `/api/feed/picture?feed=${encodeURIComponent(card)}${story ? `&story=${encodeURIComponent(story)}` : ""}&p=${pictureId(url)}`;
}

// --- The fetch ---

// What a fetch from `url` may reach, given the origins of the story's feed:
// any port and any address at the feed's own address where that's held to
// its name, any port alone where it isn't (plain http by a public-looking
// name), and elsewhere neither.
export function pictureReach(url: URL, feedOrigins: readonly string[]): Reach {
  if (!feedOrigins.includes(url.origin)) return { anyPort: false, anyAddress: false };
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const heldToName = url.protocol === "https:" || net.isIP(host) !== 0 || LAN_NAME.test(host);
  return { anyPort: true, anyAddress: heldToName };
}

// The origins (scheme, host and port) of feeds' addresses, sorted.
export function feedOrigins(urls: readonly string[]): string[] {
  const origins = urls.flatMap((u) => {
    try {
      const url = new URL(u.trim());
      return url.protocol === "http:" || url.protocol === "https:" ? [url.origin] : [];
    } catch {
      return [];
    }
  });
  return [...new Set(origins)].sort();
}

type Cached = { picture: Picture; at: number };
const state = globalSingleton("__ctrlcenterFeedPictures", () => ({
  cache: new Map<string, Cached>(),
  bytes: 0,
  failures: new Map<string, number>(),
  inflight: new Map<string, Promise<Picture | null>>(),
}));
const inTurn = turns("feed-pictures", AT_ONCE, { each: EACH_CARD });

function remember(key: string, picture: Picture): void {
  const old = state.cache.get(key);
  if (old) {
    state.bytes -= old.picture.bytes.length;
    state.cache.delete(key);
  }
  state.cache.set(key, { picture, at: Date.now() });
  state.bytes += picture.bytes.length;
  // The oldest go first: a Map keeps the order things were put in.
  for (const [key, entry] of state.cache) {
    if (state.bytes <= CACHE_BYTES) break;
    state.cache.delete(key);
    state.bytes -= entry.picture.bytes.length;
  }
}

// The picture at `address`, from memory or fetched, or null when it can't
// be had (and why is logged, by host). Never throws. `feedUrls` are the
// addresses of the feeds whose stories name it. What's kept is kept by the
// address and the feed origins it was fetched as trusting: a picture a feed on
// the LAN could have isn't one for a feed that can't, and one refused for the
// second isn't refused for the first. `card` is whose turn it's fetched in.
export async function feedPicture(address: string, feedUrls: readonly string[], card = ""): Promise<Picture | null> {
  const origins = feedOrigins(feedUrls);
  return cachedPicture(`${origins.join(" ")}\n${address}`, address, origins, card);
}

async function cachedPicture(key: string, address: string, origins: string[], card: string): Promise<Picture | null> {
  const now = Date.now();
  const cached = state.cache.get(key);
  if (cached && now - cached.at < PICTURE_TTL_MS) return cached.picture;
  const failed = state.failures.get(key);
  if (failed !== undefined && now - failed < FAILURE_TTL_MS) return null;
  let pending = state.inflight.get(key);
  if (!pending) {
    pending = inTurn(() => fetchPicture(address, LIMITS, (url) => pictureReach(url, origins)), card)
      .then((picture) => {
        state.failures.delete(key);
        remember(key, picture);
        return picture;
      })
      .catch((e) => {
        log.debug("feed picture not fetched", { host: hostOf(address), reason: errorReason(e) });
        if (state.failures.size >= MAX_FAILURES) state.failures.delete(state.failures.keys().next().value!);
        state.failures.set(key, Date.now());
        return null;
      })
      .finally(() => state.inflight.delete(key));
    state.inflight.set(key, pending);
  }
  return pending;
}

// For the tests: forget every picture and failure.
export function forgetFeedPictures(): void {
  state.cache.clear();
  state.bytes = 0;
  state.failures.clear();
}
