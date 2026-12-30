// Shared plumbing for the integration service clients (lib/services/*): a
// timeout-bounded, size-capped request whose failures map to short reasons
// that are safe to render in the admin UI (no URLs, no credentials — those
// stay in the server log, host-only). Every caller is server-side and
// admin-gated (the monitor cache, the test-connection route); nothing here
// ever runs in the browser.

import { lookup } from "node:dns/promises";
import https from "node:https";
import { isIP } from "node:net";
import { readCapped, timeoutSignal } from "../fetch-body";
import { readAnswered, readFailed } from "../failure-log";
import { log, errorReason } from "../log";
import { DNS_REASONS, failureReason } from "../check-failure";
import { COULDNT_CONNECT, NOT_JSON, TIMED_OUT } from "../service-errors";

export const SERVICE_TIMEOUT_MS = 6000;
// Default cap on a service response body — enough for the small status/queue
// payloads. A specific call that legitimately returns a larger body (the
// qBittorrent torrent list on a big instance) passes its own higher cap; see
// serviceRequest's `maxBytes` and QBITTORRENT_MAX_BYTES.
export const SERVICE_MAX_BYTES = 4 * 1024 * 1024;

// A failure whose message is written for the admin's eyes — thrown by the
// clients, shown verbatim on the monitor cards and the test-connection button.
export class ServiceError extends Error {}

// The base URL with trailing slashes trimmed, so path joins are uniform.
// Throws when it isn't an http(s) URL that parses: integration URLs are
// checked on the admin path, but a hand-edited config, or an address that
// only looks right (`http://192.168.1.300:8181`), must fail with a message
// here, not inside the fetch — whose own error quotes the whole URL, an
// `?apikey=` in it included, against this module's host-only logging (#402).
export function serviceBase(url: string): string {
  const base = url.trim().replace(/\/+$/, "");
  let parsed: URL | undefined;
  try {
    parsed = new URL(base);
  } catch {
    // Not a URL at all; refused below.
  }
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
    throw new ServiceError("Set a valid http(s) URL");
  }
  return base;
}

// What a page's links into the service start with: where its Open leads
// (#1409), without the page of it that may name, or else where it's read.
export function linkBase(cfg: { url: string; openUrl?: string }): string {
  if (!cfg.openUrl || !URL.canParse(cfg.openUrl)) return serviceBase(cfg.url);
  const u = new URL(cfg.openUrl);
  return serviceBase(`${u.origin}${u.pathname}`);
}

// Redirects (#389). fetch follows them on its own, and on a hop to another
// host undici drops only Authorization and Cookie: a service's X-Api-Key, an
// API widget's headers and, on a 307/308, a login body would all go along to
// wherever the service points (a Sonarr behind an auth proxy that bounces to
// its sign-in host, a LAN URL that 301s to a public name). So a service
// request follows a redirect by hand, and only on the same host: a trailing
// slash, a moved path, or an upgrade to https. Anything else stops with a
// message for the admin, and the credentials stay where they were saved.
export const MAX_SERVICE_REDIRECTS = 5;
export const REDIRECTED_AWAY = "Redirected to another host — check the URL";

const isRedirect = (status: number) => [301, 302, 303, 307, 308].includes(status);

// Whether a redirect from `from` to `to` keeps to the saved service: the same
// host name (any port), and never from https down to plain http.
function sameService(from: URL, to: URL): boolean {
  if (to.protocol !== "http:" && to.protocol !== "https:") return false;
  if (from.protocol === "https:" && to.protocol === "http:") return false;
  return to.hostname === from.hostname;
}

// fetch a service URL, time-boxed to `timeoutMs` (the body read included,
// as with fetchWithTimeout), following only same-service redirects. A 303,
// or a 301/302 to a POST, carries on as a body-less GET, as fetch would.
export async function serviceFetch(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = SERVICE_TIMEOUT_MS
): Promise<Response> {
  const timeout = timeoutSignal(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  const saved = new URL(url);
  let at = saved;
  let req: RequestInit = { ...init, redirect: "manual", signal };
  for (let hops = 0; ; hops++) {
    const res = await fetch(hops === 0 ? url : at.href, req);
    const location = res.headers.get("location");
    if (!isRedirect(res.status) || location === null) return res;
    void res.body?.cancel().catch(() => {});
    let next: URL;
    try {
      next = new URL(location, at);
    } catch {
      throw new ServiceError(REDIRECTED_AWAY);
    }
    if (!sameService(saved, next)) {
      readFailed("service", url, new Error(`redirected to ${next.hostname}`));
      throw new ServiceError(REDIRECTED_AWAY);
    }
    if (hops >= MAX_SERVICE_REDIRECTS) throw new ServiceError("Too many redirects");
    const method = (req.method ?? "GET").toUpperCase();
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) {
      req = { ...req, method: method === "HEAD" ? "HEAD" : "GET", body: undefined };
    }
    at = next;
  }
}

// Fetch a service endpoint and read its body, both inside one timeout window
// (clearing the timer before the body arrives would let a slow-lorised body
// hang the caller — the same reason lib/feed.ts reads inside its timer). The
// Response's status/headers are still needed by callers (qBittorrent's 403 →
// re-login, its login set-cookie), so both come back. `timeoutMs` is for a
// call that waits on the service's own work (Unraid stopping a container
// gives it ten seconds to stop, #1133).
export async function serviceRequest(
  url: string,
  init: RequestInit = {},
  maxBytes: number = SERVICE_MAX_BYTES,
  timeoutMs: number = SERVICE_TIMEOUT_MS
): Promise<{ res: Response; text: string }> {
  let answered = false;
  try {
    const res = await serviceFetch(url, init, timeoutMs);
    answered = true;
    // Read the actual body and cap on its real size — do NOT reject on a
    // declared Content-Length that may not match (a service or a middlebox in
    // front of it can send a header far larger than the body, which used to
    // fail even a few-byte login response as "too large").
    const text = await readCapped(res, maxBytes, { trustContentLength: false });
    readAnswered("service", url);
    if (text === null) throw new ServiceError("Response too large");
    return { res, text };
  } catch (e) {
    if (e instanceof ServiceError) throw e;
    readFailed("service", url, e);
    const aborted = e instanceof Error && e.name === "AbortError";
    // Why, in an app check's words, where it can tell (#916): a refused
    // port, a name that doesn't resolve, a port fetch won't use.
    if (aborted) throw new ServiceError(answered ? TIMED_OUT : await whyTimedOut(new URL(url).hostname));
    throw new ServiceError(failureReason(e) ?? COULDNT_CONNECT);
  }
}

// How long a request that timed out asks again for its host's address.
const NAME_RECHECK_MS = 1500;

// The lookups asked again, one per host while it's unanswered: a lookup
// can't be called off, and a few that hang hold every thread Node looks
// names up on, so many requests timing out at a name that hangs would hold
// up every other integration's (#1159's review).
const rechecks = new Map<string, Promise<unknown>>();
function lookupOnce(host: string): Promise<unknown> {
  let asked = rechecks.get(host);
  if (!asked) {
    asked = lookup(host).finally(() => rechecks.delete(host));
    asked.catch(() => {});
    rechecks.set(host, asked);
  }
  return asked;
}

// Why a request timed out before anything answered, where its host's name
// is to blame (#1159). A name that doesn't exist can take longer to say so
// than a request waits (fifteen seconds on some home networks), and "Timed
// out" sent the admin looking at the service. So it's asked again, briefly:
// a name the lookup now says doesn't exist is "Name not found", and one
// still unanswered "DNS server didn't answer". One that resolves (an answer
// the system kept comes back at once) leaves it the service's: "Timed out".
export async function whyTimedOut(hostname: string, recheckMs = NAME_RECHECK_MS): Promise<string> {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) !== 0 || host === "localhost") return TIMED_OUT;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), recheckMs);
    timer.unref?.();
  });
  try {
    const found = await Promise.race([lookupOnce(host).then(() => "found" as const), late]);
    return found === "late" ? "DNS server didn't answer" : TIMED_OUT;
  } catch (e) {
    const reason = failureReason(e);
    return reason !== null && DNS_REASONS.has(reason) ? reason : TIMED_OUT;
  } finally {
    clearTimeout(timer);
  }
}

export type InsecureResponse = {
  status: number;
  ok: boolean;
  // Raw Set-Cookie headers (an array, unlike fetch's combined single string) —
  // a session login needs the individual cookies intact.
  setCookie: string[];
  // Any other response header, by name (a session id a service hands back
  // on a 409, #755).
  header: (name: string) => string | null;
  text: string;
};

// A timeout-bounded, size-capped HTTPS request that does NOT verify the
// server's certificate. Only for an integration the admin has explicitly
// marked `allowInsecureTls`, and only reachable for an https URL — it exists
// for controllers that ship a self-signed cert with no plaintext-HTTP
// alternative (a UniFi gateway). node:https rather than fetch because Node's
// global fetch (undici) can't be told to skip certificate verification
// without pulling undici's Agent in as a dependency. Same failure vocabulary
// as serviceRequest so callers map errors identically.
export async function insecureHttpsRequest(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  maxBytes: number = SERVICE_MAX_BYTES,
  timeoutMs: number = SERVICE_TIMEOUT_MS
): Promise<InsecureResponse> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new ServiceError("Set a valid http(s) URL");
  }
  return new Promise<InsecureResponse>((resolve, reject) => {
    let settled = false;
    let answered = false;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      fn();
    };
    // A failed exchange, before or during the body: a refused connection, or a
    // socket that closed mid-body — the response then ends with `close` but
    // no `end`, which used to leave this promise pending for good (#402).
    const fail = (e: unknown) =>
      settle(() => {
        readFailed("service", url, e);
        reject(new ServiceError(failureReason(e) ?? COULDNT_CONNECT));
      });
    const req = https.request(
      target,
      {
        method: init.method ?? "GET",
        headers: init.headers,
        rejectUnauthorized: false,
      },
      (res) => {
        answered = true;
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            settle(() => {
              readAnswered("service", url);
              reject(new ServiceError("Response too large"));
            });
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () =>
          settle(() => {
            readAnswered("service", url);
            const status = res.statusCode ?? 0;
            resolve({
              status,
              ok: status >= 200 && status < 300,
              setCookie: res.headers["set-cookie"] ?? [],
              header: (name) => {
                const v = res.headers[name.toLowerCase()];
                return v === undefined ? null : Array.isArray(v) ? v.join(", ") : v;
              },
              text: Buffer.concat(chunks).toString("utf8"),
            });
          })
        );
        res.on("error", fail);
        res.on("close", () => {
          if (!res.complete) fail(new Error("connection closed before the body ended"));
        });
      }
    );
    // One deadline for the whole exchange, body included — what timeoutSignal
    // does for fetch. node:https's `timeout` option is a socket *idle* timeout:
    // a body that dribbled a byte at a time reset it forever, and the swr
    // cache's in-flight entry never cleared (#402).
    const deadline = setTimeout(() => {
      if (settled) return;
      settled = true;
      req.destroy();
      readFailed("service", url, new Error("timeout"));
      // Before anything answered, perhaps its name's lookup (#1159).
      if (answered) reject(new ServiceError(TIMED_OUT));
      else void whyTimedOut(target.hostname).then((why) => reject(new ServiceError(why)));
    }, timeoutMs);
    deadline.unref?.();
    req.on("error", fail);
    if (init.body !== undefined) req.write(init.body);
    req.end();
  });
}

// GET a service endpoint and parse the JSON body. `maxBytes` lets a call that
// legitimately returns a large body (a TrueNAS host with many apps) raise the
// default cap so it isn't rejected as "Response too large".
export async function serviceJson<T>(
  url: string,
  init: RequestInit = {},
  maxBytes: number = SERVICE_MAX_BYTES
): Promise<T> {
  const { res, text } = await serviceRequest(url, init, maxBytes);
  throwForStatus(res);
  return parseJson<T>(text);
}

// Throw the admin-facing ServiceError for a failed response. `messages` maps
// the statuses a service uses to mean something specific (a rejected API key,
// a banned IP) to a message in the admin's terms; any other non-2xx becomes
// `HTTP <status>`. A 2xx passes. Takes any { status, ok } so the fetch
// Response and insecureHttpsRequest's result map identically.
export function throwForStatus(
  res: { status: number; ok: boolean },
  messages: Readonly<Record<number, string>> = {}
): void {
  const message = messages[res.status];
  if (message !== undefined) throw new ServiceError(message);
  if (!res.ok) throw new ServiceError(`HTTP ${res.status}`);
}

export function parseJson<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ServiceError(NOT_JSON);
  }
}

// What's said of an address whose answer is JSON, and not the service's:
// something else is there, or answers for it.
export const aOrAn = (label: string) => `${/^[AEIOU]/i.test(label) ? "an" : "a"} ${label}`;
export const notTheService = (label: string) => new ServiceError(`Is the URL ${aOrAn(label)}?`);

// The uniform shape of a "Test connection" probe: `detail` names what
// answered ("qBittorrent v5.0.1") so the admin knows the right service is on
// the other end, not just that something spoke HTTP.
// `warning`: what works but isn't all there, said apart from the detail
// (a part the key can't read, and so isn't watched: Proxmox VE's, #651).
export type ProbeResult = { ok: boolean; detail?: string; error?: string; warning?: string };

// Run a probe body, folding a thrown ServiceError into the result shape. An
// unexpected error is logged and reported generically — its message wasn't
// written for the UI and could echo internals.
export async function runProbe(
  service: string,
  fn: () => Promise<string>
): Promise<ProbeResult> {
  try {
    return { ok: true, detail: await fn() };
  } catch (e) {
    if (e instanceof ServiceError) return { ok: false, error: e.message };
    log.warn("integration probe error", { service, reason: errorReason(e) });
    return { ok: false, error: "Probe failed" };
  }
}
