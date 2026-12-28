import http from "node:http";
import https from "node:https";
import net from "node:net";
import { lookup, type LookupAddress } from "node:dns";
import { Readable } from "node:stream";
import { isPublicAddress, LAN_NAME, publicLookup, Refused } from "./feed-picture";
import { timeoutSignal } from "./fetch-body";

// A feed's or a calendar's address, fetched with its redirects followed one
// at a time. The address is the admin's choice and is fetched as it always
// was. Where it sends the server next is the other side's choice, so a
// feed on the internet can't send the server into the admin's network:
//
// - a redirect on the admin's own host (any scheme or port, as a service
//   moving itself to https does) is followed as the address itself is:
//   whoever runs that name already decides where the first request goes;
// - so is any redirect when the admin's own address is on their network (a
//   private IP address, a name only a LAN has, or another name when the
//   server that sent the redirect was reached at a private address): that's
//   the admin's network sending the server around itself;
// - anywhere else, only a public address on a standard port, checked as the
//   connection is made (lib/feed-picture.ts's check), over a connection of
//   its own;
// - always http(s), never with a sign-in in the address, at most
//   MAX_REDIRECTS times, and the Authorization and Cookie headers go no
//   further than the admin's own origin.
//
// One time budget covers every hop and the body, as fetchWithTimeout's does,
// and a timeout rejects with an "AbortError" the callers already read as
// "Timed out".

const MAX_REDIRECTS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const STANDARD_PORTS = new Set(["", "80", "443"]);
// Statuses a Response can't be given a body for.
const NULL_BODY = new Set([204, 205, 304]);

// A redirect this won't follow, which the callers say in words.
export class RedirectRefused extends Error {}
export const REDIRECT_REFUSED = "Redirected to an address it won't follow";

const abortError = () => new DOMException("This operation was aborted", "AbortError");

// Whether the admin's own address is on their network, as far as it says: a
// name that could be either is null, and told by the server it reaches.
export function onTheirNetwork(host: string): boolean | null {
  const bare = host.replace(/^\[|\]$/g, "");
  if (net.isIP(bare)) return !isPublicAddress(bare);
  return LAN_NAME.test(bare) ? true : null;
}

// dns.lookup, answering only with private addresses: publicLookup's other
// half, so the check and the connection see the same address here too.
const privateLookup: net.LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = addresses as LookupAddress[];
    if (list.length === 0 || list.some((a) => isPublicAddress(a.address))) return callback(new Refused(`${hostname} is a public address`), "", 4);
    if ((options as { all?: boolean }).all) (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    else callback(null, list[0].address, list[0].family);
  });
};

// Whether a hop to `url` is followed as the admin's own address is (true),
// or held to public addresses on standard ports (false).
export function trustedHop(url: URL, own: URL, ownOnTheirNetwork: boolean): boolean {
  return ownOnTheirNetwork || url.hostname === own.hostname;
}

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

// One GET held to public addresses on standard ports.
async function guardedGet(url: URL, headers: Record<string, string>, signal: AbortSignal): Promise<Response> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!STANDARD_PORTS.has(url.port)) throw new RedirectRefused("redirected to a port that isn't standard");
  if (net.isIP(host) && !isPublicAddress(host)) throw new RedirectRefused("redirected to an address that isn't public");
  try {
    return await heldGet(url, headers, signal, publicLookup);
  } catch (e) {
    throw e instanceof Refused ? new RedirectRefused(e.message) : e;
  }
}

// One GET to an address `held` allows, as a Response, its body streamed so
// the caller's readCapped still caps it.
function heldGet(url: URL, headers: Record<string, string>, signal: AbortSignal, held: net.LookupFunction): Promise<Response> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortError());
    const sent = { ...headers };
    if (!Object.keys(sent).some((name) => name.toLowerCase() === "user-agent")) sent["User-Agent"] = "CtrlCenter";
    const get = url.protocol === "https:" ? https.get : http.get;
    const req = get(url, { headers: sent, agent: false, lookup: held }, (res) => {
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

// Where `res`, from `url`, redirects to, if it does.
function redirectOf(res: Response, url: URL): URL | null {
  const location = REDIRECTS.has(res.status) ? res.headers.get("location") : null;
  return location ? new URL(location, url) : null;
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
      : await guardedGet(url, headers, signal);
    let next = redirectOf(res, url);
    if (next && next.hostname !== own.hostname && ownOnTheirNetwork === null) {
      // The admin's own name sends the server elsewhere. Asked once more over
      // a connection held to private addresses, it's their network's answer,
      // and that answer is the one followed. A name reached at a public
      // address isn't theirs.
      const theirs = await heldGet(url, headers, signal, privateLookup).catch((e: unknown) => {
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
