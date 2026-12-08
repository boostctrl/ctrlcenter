// The engine behind the integration definitions (#755): one client that
// runs any definition in lib/services/catalog/. It signs in the way the
// definition says, reads its requests, and turns the replies into a tile's
// fields and the health rules that tripped. Server-side only.
//
// Every request goes through lib/services/http.ts, so the rules the full
// clients keep hold here too: redirects only to the same host (#389), the
// size cap (#214), a deadline on each request (#402), and logs that name the
// host and never the key. `${ENV}` secrets are resolved by the caller
// (lib/services/resolve.ts) and are withheld from a probe of an unsaved URL
// by the test route (#378, #711).

import { createHash } from "node:crypto";
import { formatBytes, formatSpeed } from "../format";
import { log, hostOf, errorReason } from "../log";
import { LITE_CATALOG, type LiteServiceId } from "./catalog";
import { lowerFirst, sayRule, type LiteDefinition, type LiteFormat } from "./catalog/schema";
import { globalSingleton } from "../singleton";
import {
  ServiceError,
  insecureHttpsRequest,
  parseJson,
  runProbe,
  serviceBase,
  serviceRequest,
  type ProbeResult,
} from "./http";
import { asNumber, hasWildcard, parseLitePath, parseTest, passes, readPath, reduceValues, type PathStep, type Test } from "./lite-path";
import type { ResolvedIntegration } from "./resolve";

// A lite integration's snapshot: its fields, formatted, and what needs a
// look. `value` is null when the service didn't say (an optional request
// that failed, a field it doesn't report). `share` is the headline field's
// proportion, 0 to 1, when it is a percentage: the tile's ring.
export type LiteSnapshot = {
  fields: { label: string; value: string | null; number: number | null }[];
  share: number | null;
  trouble: { rule: number; text: string }[];
  // The health rules whose request didn't answer this time: neither
  // tripped nor clear.
  unread?: number[];
};

export type LiteConfig = Pick<ResolvedIntegration, "id" | "url" | "username" | "password" | "apiKey" | "allowInsecureTls">;

// --- Reading the replies -------------------------------------------------

const grouped = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const fixed = (n: number, decimals: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);

function compact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 999_950_000) return `${(n / 1e9).toFixed(1)}B`;
  if (abs >= 999_500) return `${(n / 1e6).toFixed(1)}M`;
  if (abs >= 10_000) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
}

function bits(n: number): string {
  const units = ["bps", "Kbps", "Mbps", "Gbps"];
  let v = n;
  let u = 0;
  while (v >= 1000 && u < units.length - 1) {
    v /= 1000;
    u++;
  }
  return `${v >= 100 || u === 0 ? Math.round(v) : v.toFixed(1)} ${units[u]}`;
}

export function formatLiteValue(value: unknown, format: LiteFormat, decimals?: number, scale?: number): string | null {
  if (value === undefined || value === null) return null;
  // Numbers only (LITE_FORMATS): anything else reads as not reported.
  const raw = asNumber(value);
  if (raw === null) return null;
  const n = raw * (scale ?? 1);
  const d = decimals ?? 0;
  switch (format) {
    case "compact":
      return compact(n);
    case "percent":
      return `${fixed(n, d)}%`;
    case "ratio":
      return `${fixed(n * 100, d)}%`;
    case "bytes":
      return formatBytes(Math.max(0, n));
    case "rate":
      return formatSpeed(Math.max(0, n));
    case "bits":
      return bits(Math.max(0, n));
    case "ms":
      return `${fixed(n, d)} ms`;
    case "celsius":
      return `${fixed(n, d)} °C`;
    default:
      return fixed(n, d);
  }
}


type Measure = { from: string; path: string | string[]; reduce?: "count" | "sum" | "max" | "min" | "first"; where?: string | string[] };

// Whether a measure's request answered this time: a rule whose request
// didn't is unread, neither tripped nor clear.
const answered = (m: { from: string }, replies: Record<string, unknown>) => Object.hasOwn(replies, m.from) && replies[m.from] !== undefined;

// The value a field or a rule reads; undefined when its request has no reply
// or the path reaches nothing (a count of nothing is 0). Of several paths,
// the first that reaches anything is read.
export function readMeasure(m: Measure, replies: Record<string, unknown>): unknown {
  if (!answered(m, replies)) return undefined;
  const where: Test[] = [];
  for (const source of m.where === undefined ? [] : Array.isArray(m.where) ? m.where : [m.where]) {
    const test = parseTest(source);
    if ("error" in test) return undefined;
    where.push(test);
  }
  const paths = Array.isArray(m.path) ? m.path : [m.path];
  let steps: PathStep[] = [];
  let values: unknown[] = [];
  for (const path of paths) {
    const parsed = parseLitePath(path);
    if ("error" in parsed) return undefined;
    steps = parsed;
    values = readPath(replies[m.from], parsed);
    if (values.length > 0) break;
  }
  const reduce = m.reduce ?? (hasWildcard(steps) ? "first" : undefined);
  return reduceValues(values, reduce, where);
}

// Fold the replies (by request name; undefined for an optional one that
// failed) into the snapshot. Exported for the unit tests.
export function mapLiteSnapshot(def: LiteDefinition, replies: Record<string, unknown>): LiteSnapshot {
  const fields = def.fields.map((f) => {
    const value = readMeasure(f, replies);
    const number = asNumber(value);
    return {
      label: f.label,
      value: formatLiteValue(value, f.format, f.decimals, f.scale),
      number: number === null ? null : number * (f.scale ?? 1),
    };
  });
  const trouble: LiteSnapshot["trouble"] = [];
  const unread: number[] = [];
  for (const [index, rule] of def.health.entries()) {
    // Unread: its request didn't answer, or the reply doesn't hold what it
    // reads (Deluge's `result: null` beside an error). Neither tripped nor
    // clear, so a warning on it isn't called resolved. A count of nothing
    // is 0, which is a reading.
    const value = answered(rule, replies) ? readMeasure(rule, replies) : undefined;
    if (value === undefined) {
      unread.push(index);
      continue;
    }
    const test = parseTest(rule.test);
    if ("error" in test || !passes(test, value)) continue;
    const n = asNumber(value);
    trouble.push({ rule: index, text: sayRule(rule.says, n !== null ? grouped.format(n) : String(value)) });
  }
  const head = def.fields[0];
  const headNumber = fields[0].number;
  const share =
    headNumber === null || (head.format !== "percent" && head.format !== "ratio")
      ? null
      : Math.min(1, Math.max(0, head.format === "percent" ? headNumber / 100 : headNumber));
  return { fields, share, trouble, ...(unread.length > 0 ? { unread } : {}) };
}

// --- Talking to the service ---------------------------------------------

type Reply = { status: number; ok: boolean; header: (name: string) => string | null; setCookie: string[]; text: string };

async function send(
  cfg: LiteConfig,
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string }
): Promise<Reply> {
  if (cfg.allowInsecureTls && url.startsWith("https:")) return insecureHttpsRequest(url, init);
  const { res, text } = await serviceRequest(url, init);
  return {
    status: res.status,
    ok: res.ok,
    header: (name) => res.headers.get(name),
    setCookie: res.headers.getSetCookie?.() ?? [],
    text,
  };
}

// The address a request goes to: the saved address with its path joined,
// or with `fromOrigin` the service's own root: the origin, and any path
// before `/<slugAfter>/` (a service behind a proxy's subpath,
// https://proxy.lan/kuma/status/home). `{slug}` is the part after
// `/<slugAfter>/`; an address that names none is refused in the
// definition's words.
export function requestUrl(saved: string, path: string, fromOrigin: boolean, def?: Pick<LiteDefinition, "slugAfter" | "slugMissing">): string {
  const base = serviceBase(saved);
  const parsed = new URL(base);
  const parts = parsed.pathname.split("/").filter(Boolean);
  const at = def?.slugAfter ? parts.indexOf(def.slugAfter) : -1;
  let filled = path;
  if (path.includes("{slug}")) {
    const raw = at >= 0 ? (parts[at + 1] ?? "") : "";
    if (!raw) throw new ServiceError(def?.slugMissing ?? "The address doesn't name a page");
    // Taken as it was typed when it isn't valid percent-encoding (a stray %).
    let slug = raw;
    try {
      slug = decodeURIComponent(raw);
    } catch {
      // Kept raw.
    }
    filled = path.replaceAll("{slug}", encodeURIComponent(slug));
  }
  const root = at > 0 ? `${parsed.origin}/${parts.slice(0, at).join("/")}` : parsed.origin;
  return `${fromOrigin ? root : base}${filled}`;
}

// Fill "{username}", "{password}" and "{apiKey}" into a login body, in one
// pass: what's filled in is never read again, so a password holding "$&"
// or "{apiKey}" goes as typed.
const PLACEHOLDER = /\{(username|password|apiKey)\}/g;
export function fillBody(body: unknown, cfg: LiteConfig): unknown {
  if (typeof body === "string") return body.replace(PLACEHOLDER, (_, name: "username" | "password" | "apiKey") => cfg[name]);
  if (Array.isArray(body)) return body.map((b) => fillBody(b, cfg));
  if (body && typeof body === "object") {
    return Object.fromEntries(Object.entries(body).map(([k, v]) => [k, fillBody(v, cfg)]));
  }
  return body;
}

// Signed-in sessions and CSRF tokens, kept between polls so a service with
// few sessions to hand out (Pi-hole) isn't signed in once a minute. Keyed by
// the integration, the address and a hash of the credentials, so an edited
// credential starts afresh, and two integrations for one service signed in
// as different people keep a session each (#855); used for the definition's maxAgeMinutes, then replaced; bounded,
// oldest first out. On globalThis, as Next bundles the routes and the
// Monitor's poller apart (lib/singleton.ts), with one sign-in in flight per
// key that every request waiting on it shares.
//
// Every session that leaves the store (replaced, too old, crowded out, or
// left behind by an edited credential) is ended once, after a grace that
// lets requests already using it finish. `id` tells one session from the
// next, so a request's late change (an older API path, a CSRF token) is
// merged into the session it was made with and never brings an ended one
// back.
type Session = {
  id: number;
  headers: Record<string, string>;
  csrf?: string;
  at: number;
  maxAgeMs: number;
  signedIn: boolean;
  alternates?: Record<string, string>;
  // The service is an older version (`newerFrom`), as its last CSRF
  // challenge said: requests send their `olderBody`.
  older?: boolean;
  // Ends it at the service, where the definition says how.
  end?: () => Promise<void>;
};
type SessionChange = Partial<Pick<Session, "csrf" | "alternates" | "older">>;
const SESSIONS = globalSingleton("__ctrlcenterLiteSessions", () => new Map<string, Session>());
const SIGNING_IN = globalSingleton("__ctrlcenterLiteSignIns", () => new Map<string, Promise<Session>>());
const NEXT_ID = globalSingleton("__ctrlcenterLiteSessionIds", () => ({ n: 0 }));
const MAX_SESSIONS = 100;
// Longer than a request's deadline (SERVICE_TIMEOUT_MS) and its retries.
let signOutGraceMs = 30_000;

function sessionKey(type: string, cfg: LiteConfig): string {
  const credentials = createHash("sha256").update(`${cfg.username}\0${cfg.password}\0${cfg.apiKey}`).digest("hex");
  return `${type}\0${cfg.id ?? ""}\0${cfg.url.trim()}\0${credentials}`;
}
// The part of the key before the credentials: another key with it is the
// same integration under credentials since edited.
const servicePart = (key: string) => key.slice(0, key.lastIndexOf("\0") + 1);

// End a session that has left the store, once its requests are done.
function retire(session: Session) {
  if (!session.end) return;
  const end = session.end;
  session.end = undefined;
  if (signOutGraceMs <= 0) return void end();
  setTimeout(() => void end(), signOutGraceMs).unref?.();
}

// Store `session` under `key`, retiring the one it replaces, any left
// under the same service with other credentials, any past its age, and the
// oldest past MAX_SESSIONS.
function remember(key: string, session: Session) {
  const now = Date.now();
  for (const [k, s] of SESSIONS) {
    if (k === key ? s.id !== session.id : servicePart(k) === servicePart(key) || now - s.at >= s.maxAgeMs) {
      SESSIONS.delete(k);
      retire(s);
    }
  }
  SESSIONS.set(key, session);
  while (SESSIONS.size > MAX_SESSIONS) {
    const [k, s] = SESSIONS.entries().next().value as [string, Session];
    SESSIONS.delete(k);
    retire(s);
  }
}

// Merge a request's change into the session it was made with, while that
// is still the one stored; a later session keeps its own.
function amend(key: string, base: Session, change: SessionChange): Session {
  const stored = SESSIONS.get(key);
  const merge = (s: Session): Session => ({ ...s, ...change, alternates: { ...s.alternates, ...change.alternates } });
  if (stored?.id !== base.id) return merge(base);
  const next = merge(stored);
  SESSIONS.set(key, next);
  return next;
}

// Exported for the tests.
export function forgetLiteSessions() {
  SESSIONS.clear();
  SIGNING_IN.clear();
}
export function setLiteSignOutGrace(ms: number) {
  signOutGraceMs = ms;
}

const signInRefused = (def: LiteDefinition) =>
  def.credentials === "apiKey" ? `Sign-in refused — check the ${lowerFirst(def.keyLabel ?? "API key")}` : "Sign-in refused — check the username and password";

const cookiePairs = (setCookie: string[]) =>
  setCookie
    .map((c) => c.split(";")[0].trim())
    .filter((c) => c.includes("="))
    .join("; ");

const loginOf = (def: LiteDefinition) => (def.auth.type === "session" ? def.auth.login : null);

async function signIn(def: LiteDefinition, cfg: LiteConfig): Promise<SignedIn> {
  const login = loginOf(def);
  if (!login) return { headers: {}, signedIn: false };
  // Nothing to sign in with, where the service may have no password.
  if (login.tokenOptional && !cfg.username && !cfg.password && !cfg.apiKey) return { headers: {}, signedIn: false };
  const reply = await send(cfg, requestUrl(cfg.url, login.path, false), {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(fillBody(login.body, cfg)),
  });
  if (login.refused.includes(reply.status)) throw new ServiceError(signInRefused(def));
  if (!reply.ok) throw new ServiceError(`Sign-in failed: HTTP ${reply.status}`);
  const data = reply.text.trim() === "" ? null : parseJson<unknown>(reply.text);
  if (login.ok) {
    const value = readMeasure({ from: "login", path: login.ok.path }, { login: data });
    const test = parseTest(login.ok.test);
    if ("error" in test || !passes(test, value)) throw new ServiceError(signInRefused(def));
  }
  const headers: Record<string, string> = {};
  if (login.token) {
    const token = readMeasure({ from: "login", path: login.token.path }, { login: data });
    if (typeof token === "string" && token !== "") headers[login.token.header] = `${login.token.prefix}${token}`;
    else if (!login.tokenOptional) throw new ServiceError("Signed in, but no session came back");
  } else {
    const cookies = cookiePairs(reply.setCookie);
    if (cookies) headers.Cookie = cookies;
  }
  return { headers, signedIn: Object.keys(headers).length > 0 };
}

// What a sign-in hands back: the headers that carry it.
type SignedIn = { headers: Record<string, string>; signedIn: boolean };

// A session from a sign-in, carrying over what the one before it learned
// (its CSRF token, the API paths that answered). Ending it, where the
// definition says how, is a request sent with it; a failure only means the
// service ends it itself, later.
function newSession(def: LiteDefinition, cfg: LiteConfig, fresh: SignedIn, carry: Session | undefined): Session {
  const logout = loginOf(def)?.logout;
  const end =
    logout && fresh.signedIn
      ? async () => {
          try {
            await send(cfg, requestUrl(cfg.url, logout.path, false), { method: logout.method, headers: { Accept: "application/json", ...fresh.headers } });
          } catch (e) {
            log.debug("lite integration sign-out failed", { host: hostOf(cfg.url), reason: errorReason(e) });
          }
        }
      : undefined;
  return {
    id: ++NEXT_ID.n,
    headers: fresh.headers,
    csrf: carry?.csrf,
    alternates: carry?.alternates,
    older: carry?.older,
    at: Date.now(),
    maxAgeMs: (loginOf(def)?.maxAgeMinutes ?? 30) * 60_000,
    signedIn: fresh.signedIn,
    end,
  };
}

function authHeaders(def: LiteDefinition, cfg: LiteConfig): Record<string, string> {
  switch (def.auth.type) {
    case "header":
      return cfg.apiKey ? { [def.auth.name]: cfg.apiKey } : {};
    case "bearer":
      return cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {};
    case "basic":
      return cfg.username.trim()
        ? { Authorization: "Basic " + Buffer.from(`${cfg.username}:${cfg.password}`).toString("base64") }
        : {};
    default:
      return {};
  }
}

function withQueryKey(def: LiteDefinition, cfg: LiteConfig, url: string): string {
  if (def.auth.type !== "query" || !cfg.apiKey) return url;
  const u = new URL(url);
  u.searchParams.set(def.auth.name, cfg.apiKey);
  return u.href;
}

// Where a session lives: the shared store for the Monitor's polls, or a
// probe's own, which is ended when the probe is done.
type Holder = {
  current(): Session | undefined;
  // A session in place of `stale` (none, too old, or refused): one stored
  // since, else a fresh sign-in.
  renew(stale: Session | undefined): Promise<Session>;
  // A request's change to the session it was made with.
  amend(base: Session, change: SessionChange): Session;
};

const fresh = (s: Session | undefined): s is Session => s !== undefined && Date.now() - s.at < s.maxAgeMs;

function sharedHolder(type: LiteServiceId, def: LiteDefinition, cfg: LiteConfig): Holder {
  const key = sessionKey(type, cfg);
  return {
    current() {
      const s = SESSIONS.get(key);
      return fresh(s) ? s : undefined;
    },
    renew(stale) {
      // Another request renewed it already: use that one.
      const stored = SESSIONS.get(key);
      if (fresh(stored) && stored.id !== stale?.id) return Promise.resolve(stored);
      const pending = SIGNING_IN.get(key);
      if (pending) return pending;
      // On failure the stored session stays where it is, so the renewal
      // that does replace it ends it.
      const run = signIn(def, cfg)
        .then((signed) => {
          const session = newSession(def, cfg, signed, SESSIONS.get(key));
          remember(key, session);
          return session;
        })
        .finally(() => SIGNING_IN.delete(key));
      SIGNING_IN.set(key, run);
      return run;
    },
    amend: (base, change) => amend(key, base, change),
  };
}

function probeHolder(def: LiteDefinition, cfg: LiteConfig): Holder & { session?: Session } {
  const h: Holder & { session?: Session } = {
    current: () => h.session,
    async renew() {
      const session = newSession(def, cfg, await signIn(def, cfg), h.session);
      if (h.session) retire(h.session);
      h.session = session;
      return session;
    },
    amend(base, change) {
      const merge = (s: Session): Session => ({ ...s, ...change, alternates: { ...s.alternates, ...change.alternates } });
      if (h.session?.id !== base.id) return merge(base);
      h.session = merge(h.session);
      return h.session;
    },
  };
  return h;
}

const refusedStatus = (status: number) => status === 401 || status === 403;

// Whether a 2xx reply says the session is over (Deluge's error code 1).
function saysExpired(def: LiteDefinition, text: string): boolean {
  const expired = loginOf(def)?.expired;
  if (!expired) return false;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return false;
  }
  const test = parseTest(expired.test);
  return !("error" in test) && passes(test, readMeasure({ from: "r", path: expired.path }, { r: data }));
}

// Whether a CSRF challenge's version header says the service is older than
// `newerFrom`: no header (a version from before it was sent) is older.
export function isOlder(newerFrom: { major: number }, header: string | null): boolean {
  const major = Number(/^\s*(\d+)/.exec(header ?? "")?.[1]);
  return !Number.isFinite(major) || major < newerFrom.major;
}

// One request of the definition's, signing in (again) when it's refused or
// told its session is over, answering a CSRF challenge, and trying older
// paths on a 404, each at most once.
async function fetchRequest(def: LiteDefinition, cfg: LiteConfig, name: string, holder: Holder): Promise<unknown> {
  const req = def.requests[name];
  let session = holder.current();
  let resignTried = false;
  if (!session) {
    session = await holder.renew(undefined);
    resignTried = true;
  }
  const paths = [req.path, ...(req.alternates ?? [])];
  let pathAt = Math.max(0, paths.indexOf(session.alternates?.[name] ?? req.path));
  let csrfTried = false;
  for (;;) {
    const url = withQueryKey(def, cfg, requestUrl(cfg.url, paths[pathAt], req.fromOrigin, def));
    const headers: Record<string, string> = { Accept: "application/json", ...authHeaders(def, cfg), ...session.headers };
    if (def.csrfHeader && session.csrf) headers[def.csrfHeader] = session.csrf;
    const sent = session.older && req.olderBody !== undefined ? req.olderBody : req.body;
    const body = req.method === "POST" ? JSON.stringify(sent ?? {}) : undefined;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const reply = await send(cfg, url, { method: req.method, headers, body });
    if (reply.status === 409 && def.csrfHeader && !csrfTried) {
      const token = reply.header(def.csrfHeader);
      if (token) {
        csrfTried = true;
        session = holder.amend(session, { csrf: token, ...(def.newerFrom ? { older: isOlder(def.newerFrom, reply.header(def.newerFrom.header)) } : {}) });
        continue;
      }
    }
    const expired = refusedStatus(reply.status) || (reply.ok && saysExpired(def, reply.text));
    if (expired && def.auth.type === "session" && !resignTried) {
      resignTried = true;
      session = await holder.renew(session);
      continue;
    }
    if (refusedStatus(reply.status) || expired) {
      throw new ServiceError(def.credentials === "none" ? `HTTP ${reply.status}` : signInRefused(def));
    }
    // An older version's API, where the definition knows one.
    if (reply.status === 404 && pathAt < paths.length - 1) {
      pathAt++;
      continue;
    }
    if (!reply.ok) throw new ServiceError(`HTTP ${reply.status}`);
    if (paths[pathAt] !== (session.alternates?.[name] ?? req.path)) {
      session = holder.amend(session, { alternates: { [name]: paths[pathAt] } });
    }
    return parseJson<unknown>(reply.text);
  }
}

// The requests the fields and rules read, all at once. A required one that
// fails fails the tile; an optional one leaves its fields empty.
async function readAll(type: LiteServiceId, def: LiteDefinition, cfg: LiteConfig): Promise<Record<string, unknown>> {
  const used = new Set([...def.fields.map((f) => f.from), ...def.health.map((h) => h.from)]);
  const names = Object.keys(def.requests).filter((n) => used.has(n));
  const holder = sharedHolder(type, def, cfg);
  // A session is opened before the requests fan out, so they share it.
  if (!holder.current()) await holder.renew(undefined);
  const results = await Promise.all(
    names.map(async (name) => {
      try {
        return [name, await fetchRequest(def, cfg, name, holder)] as const;
      } catch (e) {
        if (!def.requests[name].optional) throw e;
        log.debug("lite integration optional read failed", { type, request: name, host: hostOf(cfg.url), reason: errorReason(e) });
        return [name, undefined] as const;
      }
    })
  );
  return Object.fromEntries(results);
}

export async function getLiteSnapshot(type: LiteServiceId, cfg: LiteConfig): Promise<LiteSnapshot> {
  const def = LITE_CATALOG[type];
  return mapLiteSnapshot(def, await readAll(type, def, cfg));
}

// Test connection: a sign-in of its own, as the form's values may not be
// the saved ones, ended when it's done so it takes none of the service's
// sessions for long.
export async function probeLite(type: LiteServiceId, cfg: LiteConfig): Promise<ProbeResult> {
  const def = LITE_CATALOG[type];
  const holder = probeHolder(def, cfg);
  try {
    return await runProbe(type, async () => {
      const data = await fetchRequest(def, cfg, def.probe.from, holder);
      if (readMeasure({ from: "p", path: def.probe.expect }, { p: data }) === undefined) {
        throw new ServiceError(`Is the URL ${/^[AEIOU]/.test(def.label) ? "an" : "a"} ${def.label}?`);
      }
      const version = def.probe.version ? readMeasure({ from: "p", path: def.probe.version }, { p: data }) : undefined;
      return typeof version === "string" && version !== "" ? `${def.label} ${version.slice(0, 32)}` : def.label;
    });
  } finally {
    // Its own session, which nothing else uses: ended at once.
    await holder.session?.end?.();
  }
}
