import http from "node:http";
import https from "node:https";
import net from "node:net";
import { networkInterfaces } from "node:os";
import { lookup, type LookupAddress } from "node:dns";
import { Readable } from "node:stream";
import { timeoutSignal } from "./fetch-body";

// Every fetch of an address outside text chose goes through here (#1434): a
// feed's pictures (lib/feed-picture.ts), a story's page (lib/article-page.ts),
// and where a feed or a calendar of the admin's sends the server next
// (fetchFollowing, below). Whoever wrote the address, or answers at it,
// mustn't be able to point the server at the network it's on: a camera's
// snapshot, a router's page, a cloud host's own settings. So each of them is
// held to this, checked in one place (`guardedGet`):
//
// - only http(s), with no sign-in in the address, on a standard port;
// - only a public address, checked as the connection is made: the socket
//   connects to the very address that was checked, so a name that resolves
//   differently the second time gets nowhere;
// - a few redirects, each held to all of it again;
// - a cap on its size, and one on its time, from the first request to the
//   last byte, redirects included;
// - over a connection of its own, never a kept-alive one another fetch
//   opened, which wasn't checked for this one;
// - no cookies, and a user agent that says who's asking.
//
// `fetchPicture` and `fetchPage` are its two modes, and each takes only what
// it's for: a raster picture by its own first bytes, or a page of HTML.

// --- Which addresses are on the internet ---

// The one range of IPv6 anyone on the internet has an address in. Loopback,
// a network's own (fc00::/7, fe80::/10), multicast and NAT64's local-use
// prefix are all outside it.
const globalIpv6 = new net.BlockList();
globalIpv6.addSubnet("2000::", 3, "ipv6");

// What isn't a place on the internet: private, reserved, or for examples.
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
    // Protocols' own, Teredo's among them, which carries an IPv4 address.
    ["2001::", 23],
    ["2001:db8::", 32],
    // 6to4, which can carry a private one.
    ["2002::", 16],
    ["3fff::", 20],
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

// The IPv6 networks this server is on, whose devices have public addresses
// of their own: a home's, as much as its 192.168 ones are. Looked up once a
// minute, as a network can change.
let ownNetworks: { list: net.BlockList; at: number } | null = null;
function onOwnNetwork(address: string): boolean {
  if (!ownNetworks || Date.now() - ownNetworks.at > 60_000) {
    const list = new net.BlockList();
    for (const one of Object.values(networkInterfaces()).flatMap((i) => i ?? [])) {
      if (one.family === "IPv6" && !one.internal && !one.address.includes("%")) list.addSubnet(one.address, 64, "ipv6");
    }
    ownNetworks = { list, at: Date.now() };
  }
  return ownNetworks.list.check(address, "ipv6");
}

// Whether an address is on the public internet: not loopback, private,
// link-local, shared (CGNAT), documentation, multicast or reserved, nor on
// a network of the server's own.
export function isPublicAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) {
    const v4 = embeddedIpv4(address);
    if (v4) return isPublicAddress(v4);
    return globalIpv6.check(address, "ipv6") && !blocked.check(address, "ipv6") && !onOwnNetwork(address);
  }
  return false;
}

// A home's or an office's own addresses: this machine's, the private ranges,
// and the one Tailscale and others like it give theirs from. Not everything
// that isn't public: some of that is no one's network, such as what a proxy
// answers with in place of any name there is.
const homes = (() => {
  const list = new net.BlockList();
  for (const [net4, prefix] of [
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["172.16.0.0", 12],
    ["192.168.0.0", 16],
  ] as const)
    list.addSubnet(net4, prefix, "ipv4");
  list.addAddress("::1", "ipv6");
  list.addSubnet("fc00::", 7, "ipv6");
  return list;
})();

// Whether an address is on a network of the admin's: one of those, or beside
// this server on its own.
export function isHomeAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return homes.check(address, "ipv4");
  if (family !== 6) return false;
  const v4 = embeddedIpv4(address);
  return v4 ? isHomeAddress(v4) : homes.check(address, "ipv6") || onOwnNetwork(address);
}

// Outside text named an address the server won't ask, so nothing was sent
// there, or (Unfit) one whose answer it won't take.
export class Refused extends Error {}
export class Unfit extends Refused {}
export class TooLarge extends Unfit {
  constructor() {
    super("too large");
  }
}

// dns.lookup, answering only with public addresses: the socket connects to
// what this returns, so the check and the connection see the same address.
export const publicLookup: net.LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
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

// A name only a LAN has: one label (nas, localhost) or a suffix no public
// name ends in.
export const LAN_NAME = /^(?:[^.]+|.+\.(?:local|lan|home|internal|localdomain|intranet|home\.arpa))\.?$/i;

// --- One request ---

// How far an address is trusted past the rules: any port, any address. Only
// for one the admin chose (feed-picture.ts's pictureReach).
export type Reach = { anyPort: boolean; anyAddress: boolean };
const PUBLIC_ONLY: Reach = { anyPort: false, anyAddress: false };

const STANDARD_PORTS = new Set(["", "80", "443"]);
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
// Statuses a Response can't be given a body for.
const NULL_BODY = new Set([204, 205, 304]);

const abortError = () => new DOMException("This operation was aborted", "AbortError");

// An answer from node:http as a Response, its body streamed so the caller's
// readCapped still caps it. Throws on a status a Response can't have (the
// other side chooses it, and Node's parser takes up to 999), which the caller
// turns into a refusal, never an uncaught error.
export function asResponse(res: http.IncomingMessage): Response {
  const status = res.statusCode ?? 0;
  if (status < 200 || status > 599) throw new Error(`HTTP ${status}`);
  const headers = new Headers();
  for (const [name, value] of Object.entries(res.headers)) {
    for (const one of Array.isArray(value) ? value : value === undefined ? [] : [value]) headers.append(name, one);
  }
  let body: ReadableStream<Uint8Array> | null = null;
  if (NULL_BODY.has(status)) res.resume();
  else body = Readable.toWeb(res) as ReadableStream<Uint8Array>;
  return new Response(body, { status, statusText: res.statusMessage, headers });
}

// One GET over a connection of its own, to an address `held` allows (any, when
// there's none), as a Response, its body streamed so its reader caps it.
function heldGet(url: URL, headers: Record<string, string>, signal: AbortSignal, held?: net.LookupFunction): Promise<Response> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortError());
    const sent = { ...headers };
    if (!Object.keys(sent).some((name) => name.toLowerCase() === "user-agent")) sent["User-Agent"] = "CtrlCenter";
    const get = url.protocol === "https:" ? https.get : http.get;
    const req = get(url, { headers: sent, agent: false, ...(held ? { lookup: held } : {}) }, (res) => {
      const stop = () => res.destroy(abortError());
      signal.addEventListener("abort", stop, { once: true });
      res.on("close", () => signal.removeEventListener("abort", stop));
      try {
        resolve(asResponse(res));
      } catch (e) {
        res.destroy();
        reject(e);
      }
    });
    const stop = () => req.destroy(abortError());
    signal.addEventListener("abort", stop, { once: true });
    req.on("close", () => signal.removeEventListener("abort", stop));
    req.on("error", reject);
  });
}

// One GET held to the rules above, as far as `reach` doesn't set them aside.
async function guardedGet(url: URL, headers: Record<string, string>, signal: AbortSignal, reach: Reach = PUBLIC_ONLY): Promise<Response> {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Refused("not http(s)");
  if (url.username || url.password) throw new Refused("an address with a sign-in");
  if (!reach.anyPort && !STANDARD_PORTS.has(url.port)) throw new Refused("a port that isn't standard");
  // An address in place of a name is never looked up, so it's checked here.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!reach.anyAddress && net.isIP(host) && !isPublicAddress(host)) throw new Refused("an address that isn't public");
  return heldGet(url, headers, signal, reach.anyAddress ? undefined : publicLookup);
}

// Where `res`, from `url`, redirects to, if it does.
function redirectOf(res: Response, url: URL): URL | null {
  const location = REDIRECTS.has(res.status) ? res.headers.get("location") : null;
  return location ? new URL(location, url) : null;
}

// --- A picture or a page ---

// The server's answer wasn't the thing itself: its status says why.
export class NotGiven extends Error {
  // `againInMs`: how long it said to wait before asking again, when it did.
  constructor(
    readonly status: number,
    readonly againInMs = 0
  ) {
    super(`HTTP ${status}`);
  }
}

// A Retry-After, in seconds or as a date, or 0.
function retryAfterMs(said: string | null): number {
  if (!said) return 0;
  const ms = /^\s*\d+\s*$/.test(said) ? Number(said) * 1_000 : Date.parse(said) - Date.now();
  return ms > 0 ? ms : 0;
}

type Limits = { accept: string; maxBytes: number; timeoutMs: number; redirects: number };

// What's at `address`, within its limits, once `takes` has agreed to its
// headers. Throws a Refused, a NotGiven, an AbortError when its time is up,
// or the connection's own error.
async function outsideGet(
  address: string,
  { accept, maxBytes, timeoutMs, redirects }: Limits,
  { reach, takes }: { reach?: (url: URL) => Reach; takes?: (res: Response) => void }
): Promise<{ bytes: Buffer; url: URL; headers: Headers }> {
  const signal = timeoutSignal(timeoutMs);
  // Uncompressed, so the size cap is on what's read and not on what it
  // would unpack to.
  const headers = { Accept: accept, "Accept-Encoding": "identity" };
  let url = new URL(address);
  for (let hop = 0; ; hop++) {
    const res = await guardedGet(url, headers, signal, reach?.(url));
    try {
      const next = redirectOf(res, url);
      if (next) {
        if (hop >= redirects) throw new Unfit("too many redirects");
        url = next;
        continue;
      }
      if (res.status !== 200) throw new NotGiven(res.status, retryAfterMs(res.headers.get("retry-after")));
      takes?.(res);
      if (Number(res.headers.get("content-length")) > maxBytes) throw new TooLarge();
      const chunks: Uint8Array[] = [];
      let total = 0;
      for await (const chunk of res.body ?? []) {
        total += chunk.length;
        if (total > maxBytes) throw new TooLarge();
        chunks.push(chunk);
      }
      return { bytes: Buffer.concat(chunks), url, headers: res.headers };
    } finally {
      // Whatever wasn't read is let go, and the connection with it.
      await res.body?.cancel().catch(() => undefined);
    }
  }
}

// What a picture's first bytes say it is. Never an SVG, which can carry
// script.
export function pictureType(bytes: Uint8Array): string | null {
  const at = (i: number, ...want: number[]) => want.every((b, j) => bytes[i + j] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (at(4, 0x66, 0x74, 0x79, 0x70) && (at(8, 0x61, 0x76, 0x69, 0x66) || at(8, 0x61, 0x76, 0x69, 0x73))) return "image/avif";
  return null;
}

export type Picture = { bytes: Uint8Array; type: string };

// The picture at `address`, as the type its own bytes say. `reach` is how
// far each address on the way to it is trusted.
export async function fetchPicture(address: string, limits: Omit<Limits, "accept">, reach?: (url: URL) => Reach): Promise<Picture> {
  const accept = "image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9";
  const { bytes } = await outsideGet(address, { ...limits, accept }, { reach });
  const type = pictureType(bytes);
  if (!type) throw new Unfit("not a picture");
  return { bytes: new Uint8Array(bytes), type };
}

// A page's text and the address it was at in the end, which its links are
// relative to. No address on a network of the admin's is ever trusted here.
export async function fetchPage(address: string, limits: Omit<Limits, "accept">): Promise<{ html: string; url: string }> {
  const { bytes, url, headers } = await outsideGet(address, { ...limits, accept: "text/html" }, {
    takes: (res) => {
      if (!/^\s*text\/html\s*(?:;|$)/i.test(res.headers.get("content-type") ?? "")) throw new Unfit("not a page");
      if (!/^(?:identity)?$/i.test(res.headers.get("content-encoding")?.trim() ?? "")) throw new Unfit("compressed");
    },
  });
  return { html: decodePage(bytes, headers.get("content-type") ?? ""), url: url.href };
}

// A page's bytes as text, by the character set its first bytes, its header or
// its <meta> name, in that order; with none, UTF-8 when they are UTF-8, else
// what a browser takes an old page for.
export function decodePage(bytes: Uint8Array, contentType: string): string {
  const mark = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? "utf-8" : null;
  const header = /charset\s*=\s*["']?([\w:.-]{1,40})/i.exec(contentType)?.[1];
  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const meta = /<meta\s[^>]{0,500}?charset\s*=\s*["']?\s*([\w:.-]{1,40})/i.exec(start)?.[1];
  for (const label of [mark, header, meta && /^utf-?16/i.test(meta) ? "utf-8" : meta]) {
    if (!label) continue;
    try {
      return new TextDecoder(label).decode(bytes);
    } catch {
      // Not a character set there is: the next one that says.
    }
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

// --- A feed or a calendar, and where it sends the server next ---

// A feed's or a calendar's address, fetched with its redirects followed one
// at a time. The address is the admin's choice and is fetched as it always
// was. Where it sends the server next is the other side's choice, so a
// feed on the internet can't send the server into the admin's network:
//
// - a redirect on the admin's own host (any scheme or port, as a service
//   moving itself to https does) is followed as the address itself is:
//   whoever runs that name already decides where the first request goes;
// - so is any redirect when the admin's own address is on their network (a
//   home's IP address (isHomeAddress), a name only a LAN has, or another name
//   when the server that sent the redirect was reached at a home's address):
//   that's the admin's network sending the server around itself;
// - anywhere else, only as outside text's own addresses are, by the rules at
//   the top;
// - always http(s), never with a sign-in in the address, at most
//   MAX_REDIRECTS times, and the Authorization and Cookie headers go no
//   further than the admin's own origin.
//
// One time budget covers every hop and the body, as fetchWithTimeout's does,
// and a timeout rejects with an "AbortError" the callers already read as
// "Timed out".

const MAX_REDIRECTS = 5;

// A redirect this won't follow, which the callers say in words.
export class RedirectRefused extends Error {}
export const REDIRECT_REFUSED = "Redirected to an address it won't follow";

// Whether the admin's own address is on their network, as far as it says: a
// name that could be either is null, and told by the server it reaches.
export function onTheirNetwork(host: string): boolean | null {
  const bare = host.replace(/^\[|\]$/g, "");
  if (net.isIP(bare)) return isHomeAddress(bare);
  return LAN_NAME.test(bare) ? true : null;
}

// dns.lookup, answering only with a home's addresses, so the check and the
// connection see the same address here too, as publicLookup's do.
const homeLookup: net.LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = addresses as LookupAddress[];
    if (list.length === 0 || !list.every((a) => isHomeAddress(a.address))) return callback(new Refused(`${hostname} isn't on a network of yours`), "", 4);
    if ((options as { all?: boolean }).all) (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    else callback(null, list[0].address, list[0].family);
  });
};

// Whether a hop to `url` is followed as the admin's own address is (true),
// or held to public addresses on standard ports (false).
export function trustedHop(url: URL, own: URL, ownOnTheirNetwork: boolean): boolean {
  return ownOnTheirNetwork || url.hostname === own.hostname;
}

// GET `target`, following its redirects as above, within `timeoutMs` in all.
// `ownOnTheirNetwork` is worked out when it's not given (the tests give it).
export async function fetchFollowing(
  target: string,
  init: { headers?: HeadersInit },
  timeoutMs: number,
  opts: { ownOnTheirNetwork?: boolean } = {}
): Promise<Response> {
  const signal = timeoutSignal(timeoutMs);
  const own = new URL(target);
  // A plain object, with the names as the caller wrote them.
  const given = init.headers;
  let headers: Record<string, string> =
    given instanceof Headers || Array.isArray(given) ? Object.fromEntries(new Headers(given)) : { ...given };
  let ownOnTheirNetwork = opts.ownOnTheirNetwork ?? onTheirNetwork(own.hostname);
  let url = own;
  for (let hop = 0; ; hop++) {
    let res = trustedHop(url, own, ownOnTheirNetwork ?? false)
      ? await fetch(hop === 0 ? target : url.href, { headers, signal, redirect: "manual" })
      : await guardedGet(url, headers, signal).catch((e: unknown) => {
          throw e instanceof Refused ? new RedirectRefused(`redirected to ${e.message}`) : e;
        });
    let next = redirectOf(res, url);
    if (next && next.hostname !== own.hostname && ownOnTheirNetwork === null) {
      // The admin's own name sends the server elsewhere. Asked once more over
      // a connection held to a home's addresses, it's their network's answer,
      // and that answer is the one followed. A name reached at any other
      // address isn't theirs.
      const theirs = await heldGet(url, headers, signal, homeLookup).catch((e: unknown) => {
        if (e instanceof Refused) return null;
        throw e;
      });
      ownOnTheirNetwork = theirs !== null;
      if (theirs) {
        await res.body?.cancel();
        res = theirs;
        next = redirectOf(res, url);
      }
    }
    if (!next) return res;
    await res.body?.cancel();
    if (hop >= MAX_REDIRECTS) throw new RedirectRefused("too many redirects");
    if (next.protocol !== "http:" && next.protocol !== "https:") throw new RedirectRefused("redirected away from http(s)");
    if (next.username || next.password) throw new RedirectRefused("redirected to an address with a sign-in");
    if (next.origin !== own.origin) {
      headers = Object.fromEntries(
        Object.entries(headers).filter(([name]) => !["authorization", "cookie"].includes(name.toLowerCase()))
      );
    }
    url = next;
  }
}
