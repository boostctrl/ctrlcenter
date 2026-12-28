import http from "node:http";
import https from "node:https";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import net from "node:net";
import { createHash } from "node:crypto";
import { globalSingleton } from "./singleton";
import { log, hostOf, errorReason } from "./log";

// A feed story's picture for the reading page (#841), fetched by the server
// and passed on, so a visitor's browser reaches only CtrlCenter (the
// content-security policy's img-src) and never the hosts a feed names.
//
// The address comes from a feed the server already read (lib/feed.ts keeps
// an entry's picture), never from the browser: /api/feed/picture names a
// feed widget and a picture's id, and the route looks the address up among
// that widget's stories. A feed is outside text, so what it names is held
// to this:
//
// - only http(s), on the standard ports, unless it's at one of the
//   widget's own feed addresses (its scheme, host and port), which the
//   admin chose;
// - only a public address, checked as the connection is made (so a name
//   that resolves differently the second time can't get past it): a feed
//   can't point the server at the LAN, a camera's snapshot or the router's
//   page. At the feed's own address it may be anywhere when that's held to
//   its name some other way: over https (the certificate is the name's), by
//   an IP address, or by a name only a LAN has (nas.lan, localhost). Not
//   over plain http by any other name, whose owner could point it at your
//   network between the feed and its picture;
// - at most three redirects, each held to the same;
// - at most MAX_PICTURE_BYTES, within PICTURE_TIMEOUT_MS from the request
//   to its last byte;
// - over a connection of its own, never a kept-alive one another fetch
//   opened, which wasn't checked for this one;
// - only a PNG, JPEG, GIF, WebP or AVIF, by its own first bytes (never an
//   SVG, which can carry script), sent on as the type those bytes say.

export const MAX_PICTURE_BYTES = 3 * 1024 * 1024;
const PICTURE_TIMEOUT_MS = 6_000;
const MAX_REDIRECTS = 3;
// Kept in memory for an hour, up to CACHE_BYTES in all, so a page of
// pictures read by the household costs one download each, not one a visit.
const PICTURE_TTL_MS = 60 * 60_000;
const CACHE_BYTES = 32 * 1024 * 1024;
// A picture that couldn't be had isn't asked for again for five minutes.
const FAILURE_TTL_MS = 5 * 60_000;
const MAX_FAILURES = 1_000;

// A picture's id in its address on this server: short, and saying nothing
// of where it's from.
export function pictureId(url: string): string {
  return createHash("sha256").update(url).digest("base64url").slice(0, 22);
}

// Where a browser asks for a story's picture: by its feed card and its id,
// never its own address (app/api/feed/picture).
export function pictureSrc(card: string, url: string): string {
  return `/api/feed/picture?feed=${encodeURIComponent(card)}&p=${pictureId(url)}`;
}

// --- Which addresses a feed may send the server to ---

const blocked = (() => {
  const list = new net.BlockList();
  for (const [net4, prefix] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.88.99.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
  ] as const)
    list.addSubnet(net4, prefix, "ipv4");
  for (const [net6, prefix] of [
    // The unspecified and loopback addresses, and the old IPv4-compatible
    // ones (::a.b.c.d) around them.
    ["::", 96],
    ["100::", 64],
    // NAT64's local-use prefix, whose IPv4 address could be anyone's, and
    // 6to4, which can carry a private one.
    ["64:ff9b:1::", 48],
    ["2002::", 16],
    ["2001:db8::", 32],
    ["fc00::", 7],
    ["fe80::", 10],
    ["fec0::", 10],
    ["ff00::", 8],
  ] as const)
    list.addSubnet(net6, prefix, "ipv6");
  return list;
})();

// The IPv4 address an IPv6 one carries: mapped (::ffff:a.b.c.d), or
// NAT64's (64:ff9b::a.b.c.d), which a network without IPv4 reaches every
// IPv4 host by. Null when it carries none.
function embeddedIpv4(address: string): string | null {
  const lower = address.toLowerCase();
  const prefix = ["::ffff:", "64:ff9b::"].find((p) => lower.startsWith(p));
  if (!prefix) return null;
  const rest = lower.slice(prefix.length);
  if (net.isIPv4(rest)) return rest;
  // The same written in hex: ::ffff:7f00:1.
  const m = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(rest);
  if (!m) return null;
  const hi = parseInt(m[1], 16);
  const lo = parseInt(m[2], 16);
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

// Whether an address is on the public internet: not loopback, private,
// link-local, shared (CGNAT), documentation, multicast or reserved.
export function isPublicAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) {
    const v4 = embeddedIpv4(address);
    if (v4) return isPublicAddress(v4);
    return !blocked.check(address, "ipv6");
  }
  return false;
}

export class Refused extends Error {}

// dns.lookup, answering only with public addresses: the socket connects to
// what this returns, so the check and the connection see the same address.
export const publicLookup: net.LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = addresses as LookupAddress[];
    if (list.length === 0 || !list.every((a) => isPublicAddress(a.address))) {
      return callback(new Refused(`${hostname} isn't a public address`), "", 4);
    }
    if ((options as { all?: boolean }).all) {
      (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    } else callback(null, list[0].address, list[0].family);
  });
};

// --- What a picture's first bytes say it is ---

export function pictureType(bytes: Uint8Array): string | null {
  const at = (i: number, ...want: number[]) => want.every((b, j) => bytes[i + j] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (at(4, 0x66, 0x74, 0x79, 0x70) && (at(8, 0x61, 0x76, 0x69, 0x66) || at(8, 0x61, 0x76, 0x69, 0x73))) return "image/avif";
  return null;
}

// --- The fetch ---

export type Picture = { bytes: Uint8Array; type: string };

const STANDARD_PORTS = new Set(["", "80", "443"]);

// A name only a LAN has: one label (nas, localhost) or a suffix no public
// name ends in.
export const LAN_NAME = /^(?:[^.]+|.+\.(?:local|lan|home|internal|localdomain|intranet|home\.arpa))\.?$/i;

// What a fetch from `url` may reach, given the widget's own feed origins:
// any port and any address at the feed's own address where that's held to
// its name, any port alone where it isn't (plain http by a public-looking
// name), and elsewhere neither.
export type PictureReach = { anyPort: boolean; anyAddress: boolean };
export function pictureReach(url: URL, feedOrigins: readonly string[]): PictureReach {
  if (!feedOrigins.includes(url.origin)) return { anyPort: false, anyAddress: false };
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const heldToName = url.protocol === "https:" || net.isIP(host) !== 0 || LAN_NAME.test(host);
  return { anyPort: true, anyAddress: heldToName };
}

// The origins (scheme, host and port) of a widget's feed addresses, sorted.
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

// One request, no redirects followed: the picture, a redirect's target, or
// why not.
function requestOnce(url: URL, reach: PictureReach): Promise<Picture | { redirect: string }> {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!reach.anyPort && !STANDARD_PORTS.has(url.port)) return reject(new Refused("not a standard port"));
    if (!reach.anyAddress && net.isIP(host) && !isPublicAddress(host)) return reject(new Refused("not a public address"));
    const get = url.protocol === "https:" ? https.get : http.get;
    const req = get(
      url,
      {
        headers: { Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9", "User-Agent": "CtrlCenter" },
        timeout: PICTURE_TIMEOUT_MS,
        // No pooled socket: one opened for the feed's own host wasn't
        // checked, and mustn't carry a fetch that should be.
        agent: false,
        ...(reach.anyAddress ? {} : { lookup: publicLookup }),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          return resolve({ redirect: res.headers.location });
        }
        if (status !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${status}`));
        }
        const declared = Number(res.headers["content-length"]);
        if (Number.isFinite(declared) && declared > MAX_PICTURE_BYTES) {
          res.destroy();
          return reject(new Refused("too large"));
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_PICTURE_BYTES) {
            res.destroy();
            reject(new Refused("too large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          const bytes = new Uint8Array(Buffer.concat(chunks));
          const type = pictureType(bytes);
          if (!type) return reject(new Refused("not a picture"));
          resolve({ bytes, type });
        });
        res.on("error", reject);
      }
    );
    // `timeout` is how long the socket may sit idle; this is the whole
    // fetch, against a host that sends a byte every few seconds.
    const deadline = setTimeout(() => req.destroy(new Error("Timed out")), PICTURE_TIMEOUT_MS);
    req.on("close", () => clearTimeout(deadline));
    req.on("timeout", () => req.destroy(new Error("Timed out")));
    req.on("error", reject);
  });
}

// The picture at `address`, following up to three redirects. `origins`
// are the widget's own feed addresses' (feedOrigins): a picture there is
// the admin's own choice, and pictureReach says how far it's trusted.
async function download(address: string, origins: readonly string[]): Promise<Picture> {
  let url = new URL(address);
  for (let hop = 0; ; hop++) {
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Refused("not http(s)");
    if (url.username || url.password) throw new Refused("carries a sign-in");
    const got = await requestOnce(url, pictureReach(url, origins));
    if (!("redirect" in got)) return got;
    if (hop >= MAX_REDIRECTS) throw new Refused("too many redirects");
    url = new URL(got.redirect, url);
  }
}

type Cached = { picture: Picture; at: number };
const state = globalSingleton("__ctrlcenterFeedPictures", () => ({
  cache: new Map<string, Cached>(),
  bytes: 0,
  failures: new Map<string, number>(),
  inflight: new Map<string, Promise<Picture | null>>(),
}));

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
// widget's own feed addresses. What's kept is kept by the address and the
// feed origins it was fetched as trusting: a picture a widget on the LAN
// could have isn't one for a widget that can't, and one refused for the
// second isn't refused for the first.
export async function feedPicture(address: string, feedUrls: readonly string[]): Promise<Picture | null> {
  const origins = feedOrigins(feedUrls);
  return cachedPicture(`${origins.join(" ")}\n${address}`, address, origins);
}

async function cachedPicture(key: string, address: string, origins: string[]): Promise<Picture | null> {
  const now = Date.now();
  const cached = state.cache.get(key);
  if (cached && now - cached.at < PICTURE_TTL_MS) return cached.picture;
  const failed = state.failures.get(key);
  if (failed !== undefined && now - failed < FAILURE_TTL_MS) return null;
  let pending = state.inflight.get(key);
  if (!pending) {
    pending = download(address, origins)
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
