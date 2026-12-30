// Typed client for Home Assistant (#651), read-only: its REST API for its
// configuration and every entity's state, and its WebSocket API
// (./homeassistant-ws.ts) for what REST doesn't have: the issues on its
// Repairs page, the notifications it shows (which recent versions no longer
// keep as entities), and whether each integration set up. A long-lived
// access token signs both in, as a Bearer token; a user that isn't an
// administrator can read all of it. Server-side only: calls happen inside
// admin-gated routes via the monitor cache, and the token never reaches the
// browser. Nothing here calls a service, changes a state or acts on the
// home.
//
// The card answers "does anything in the home need me": a repair, a
// notification, an integration that failed to set up. The page adds the
// entities by domain, the ones unavailable or unknown, the automations,
// updates waiting and low batteries.

import {
  REDIRECTED_AWAY,
  SERVICE_MAX_BYTES,
  ServiceError,
  runProbe,
  serviceBase,
  serviceRequest,
  throwForStatus,
  type ProbeResult,
} from "./http";
import { HaCommandError, HaSocketUnavailable, HaTokenRefused, openHaSession, type HaSession } from "./homeassistant-ws";
import { HA_BATTERY_LOW } from "./homeassistant-health";
import { STATELESS, isFigure, type HaReading } from "./homeassistant-words";
import { readAnswered, readFailed } from "../failure-log";
import { errorReason } from "../log";
import { globalSingleton } from "../singleton";
import { isPlainHttp } from "../urls";

// `id`: the integration read, where there is one (a connection test before
// saving has none): what's remembered between its readings is its.
export type HomeAssistantConfig = { url: string; apiKey: string; id?: string };

// --- What the card and the page read ---

// An entity that isn't reporting: `state` is Home Assistant's own word.
// `since` is when it last changed state, when Home Assistant says.
export type HaEntity = { id: string; name: string; state: "unavailable" | "unknown"; since: number | null };
// How many entities a domain has ("light", "sensor"), and its name as Home
// Assistant gives it ("To-do list" for "todo"), where it does.
export type HaDomain = { domain: string; name: string; count: number };
// An automation that isn't on: off, or unavailable.
export type HaAutomation = { id: string; name: string; state: "off" | "unavailable"; since: number | null };
// An update waiting (an `update` entity that's on): what it updates, from
// which version to which.
export type HaUpdate = { id: string; name: string; installed: string; latest: string; installing: boolean };
// A battery that's low: its level in percent, or null for a binary sensor
// that only says it's low.
export type HaBattery = { id: string; name: string; level: number | null };
// An issue on Home Assistant's Repairs page, its title in Home Assistant's
// own words. `integration` is the name of the one that raised it.
export type HaSeverity = "critical" | "error" | "warning";
export type HaRepair = { id: string; domain: string; integration: string; severity: HaSeverity; title: string; at: number | null; breaksIn: string | null };
// A notification Home Assistant shows: an automation's, an integration's
// or its own ("Login attempt failed"). `message` is its text without the
// Markdown.
export type HaNotification = { id: string; title: string; message: string; at: number | null };
// An integration that isn't as it should be, named by its entry and its
// integration ("Shed hub (Try tools)", or the integration's name alone where
// the entry's is the same): `failed` to set up (Home
// Assistant gave up on it), `retrying` (it keeps trying, such as for a
// device that's off), or `unloadFailed`: it couldn't be unloaded, for a
// reload or a change of its options, and is still loaded and running
// until Home Assistant restarts. `name` is the integration's and its
// entry's ("Met.no: Home").
export type HaEntry = {
  id: string;
  domain: string;
  integration: string;
  // The entry's own name ("Shed hub"), or "" where it's the integration's.
  entry: string;
  name: string;
  state: "failed" | "retrying" | "unloadFailed";
  reason: string;
};

// The parts read over the WebSocket API, each of which can go unread, and
// the entities (with the automations, updates and batteries among them),
// which go unread while Home Assistant isn't running as itself (`held`).
export type HaPart = "repairs" | "notifications" | "integrations" | "entities";
type SocketPart = Exclude<HaPart, "entities">;

// Why nothing it says is taken as it stands: it's starting or stopping,
// when its integrations and entities come and go; in recovery mode, when
// its configuration didn't load and they aren't running at all; or in safe
// mode, without its custom integrations. Read then, an integration would
// look set up, an entity gone, a notification dismissed, and their alerts
// clear for nothing anyone did.
export type HaHeld = "starting" | "stopping" | "recovery" | "safe";

export type HomeAssistantSnapshot = {
  version: string;
  location: string;
  // Home Assistant's own: RUNNING once it has started, else STARTING,
  // STOPPING and the like.
  state: string;
  // Its configuration didn't load, and it runs with the bare minimum to fix
  // it; and running with custom integrations left out (safe mode).
  recoveryMode: boolean;
  safeMode: boolean;
  // Set while what it says is held (HaHeld): every part is then unread,
  // its lists empty and its counts nought, none of which is news. Unless,
  // starting or stopping, its last reading as itself is carried: then
  // `carriedFrom` is when that was, and its lists are that reading's, shown
  // as they were and read for nothing (no alert, no history).
  held?: HaHeld;
  carriedFrom?: number;
  // Since when it has been running as itself, as far as CtrlCenter has
  // seen: a clear just after a restart waits longer (an integration raises
  // its repairs again as it sets up).
  runningSince?: number;
  entities: { total: number; unavailable: number; unknown: number };
  // Every domain with an entity, the most first.
  domains: HaDomain[];
  // The entities not reporting, by name: up to HA_ENTITY_CAP of each, the
  // counts above counting them all. An unknown one of a domain that has no
  // state of its own until it's used (a button, a scene) isn't one.
  unavailable: HaEntity[];
  unknown: HaEntity[];
  automations: { total: number; on: number; unavailable: number };
  // The automations off or unavailable, by name, the unavailable first: one
  // unavailable has an error in its configuration, and raises a repair.
  automationsOff: HaAutomation[];
  updates: HaUpdate[];
  updateCount: number;
  batteries: HaBattery[];
  lowBatteries: number;
  // The Repairs page's issues not ignored, the most severe first, and how
  // many there are at each tone, of them all: critical and error need
  // fixing, warning is worth a look. `critical` is how many of the red are
  // critical, counted past those listed (#651's review).
  repairs: HaRepair[];
  repairCounts: { red: number; amber: number; critical?: number };
  notifications: HaNotification[];
  notificationCount: number;
  // The integrations set up (config entries), not counting those turned
  // off; those that failed to set up, keep retrying or couldn't be
  // unloaded; and those, named, in that order.
  integrations: { total: number; failed: number; retrying: number; unloadFailed: number; troubled: HaEntry[] };
  // What couldn't be read this time and came back empty, so an empty list
  // there isn't news, and why, in words that say what to change.
  unread?: HaPart[];
  unreadWhy?: Partial<Record<HaPart, string>>;
};

// The most of each list a snapshot keeps; the counts count them all. Room
// enough that a home seldom runs past one, and a page cut short says so.
export const HA_ENTITY_CAP = 250;
export const HA_LIST_CAP = 100;
// /api/states is every entity with its attributes: a big home's runs to
// megabytes. Read with more room than a service's usual answer.
export const HA_STATES_MAX_BYTES = 24 * 1024 * 1024;
const STATES_TIMEOUT_MS = 10_000;

// --- Talking to it ---

// What to change, for each way it can fail to answer.
export const INVALID_TOKEN =
  "Invalid token: make a long-lived access token in Home Assistant, on your profile's Security tab. CtrlCenter won't send this one again, so Home Assistant doesn't ban its address";
export const NO_API = "No Home Assistant API at this address: use the one you open Home Assistant at, such as http://192.168.1.10:8123";
export const NOT_API =
  "This address doesn't answer as Home Assistant's API: if a sign-in page or a proxy is in front of Home Assistant, let CtrlCenter past it, or use Home Assistant's own address (port 8123)";
export const BAD_REQUEST =
  "Home Assistant refused the request (400): if CtrlCenter reaches it through a reverse proxy, add the proxy's address to trusted_proxies, with use_x_forwarded_for, in Home Assistant's http settings";
export const BANNED =
  "Home Assistant turned CtrlCenter away (403): if it banned CtrlCenter's address after failed sign-ins, take that address out of ip_bans.yaml in its config folder and restart it";
export const REDIRECTED_ELSEWHERE =
  "This address sends CtrlCenter on to another host, such as a sign-in page: use Home Assistant's own address, or let CtrlCenter past what's in front of it";
export const SOCKET_BLOCKED =
  "Its WebSocket API didn't answer: if a reverse proxy is in front of Home Assistant, let it pass WebSocket connections on to /api/websocket";

// What fetch says of a certificate it won't take (lib/check-failure.ts),
// and what to do about each from here.
function tlsWords(reason: string, base: string): string | null {
  if (isPlainHttp(base)) return null;
  if (reason === "TLS handshake failed") return "TLS handshake failed: Home Assistant serves plain http unless it's given a certificate, so try its http:// address";
  if (reason === "Certificate is for another name") return "Its certificate is for another name: use the name it's for, such as its DuckDNS or own domain";
  if (reason === "Certificate not trusted") return "Its certificate isn't one CtrlCenter trusts: use its http:// address on your network, or an address with a certificate from a known authority";
  if (reason === "Certificate expired") return "Its certificate has expired: renew it in Home Assistant, or use its http:// address on your network";
  return null;
}

function reached(e: unknown, base: string): unknown {
  if (!(e instanceof ServiceError)) return e;
  if (e.message === REDIRECTED_AWAY) return new ServiceError(REDIRECTED_ELSEWHERE);
  const tls = tlsWords(e.message, base);
  return tls ? new ServiceError(tls) : e;
}

// An address copied from the browser with a page's path after it
// ("http://ha.lan:8123/lovelace/0"): what to use instead. Home Assistant
// answers at its root alone.
function withoutPath(base: string): string | null {
  const u = new URL(base);
  if (u.pathname === "/" || u.pathname === "") return null;
  return `This address has a page's path after it (${u.pathname.length > 30 ? `${u.pathname.slice(0, 29)}…` : u.pathname}): use Home Assistant's address alone, such as ${u.origin}`;
}

// GET one REST path, and where it was answered from: a same-host redirect
// (http on to https) is followed, and the WebSocket API is asked there.
async function rest(cfg: HomeAssistantConfig, path: string, maxBytes = SERVICE_MAX_BYTES, timeoutMs?: number): Promise<{ body: unknown; at: string }> {
  const base = serviceBase(cfg.url);
  const url = `${base}${path}`;
  let answer: Awaited<ReturnType<typeof serviceRequest>>;
  try {
    answer = await serviceRequest(url, { headers: { Authorization: `Bearer ${cfg.apiKey}`, Accept: "application/json" } }, maxBytes, timeoutMs);
  } catch (e) {
    throw reached(e, base);
  }
  const { res, text } = answer;
  if (res.status === 404) throw new ServiceError(withoutPath(base) ?? NO_API);
  throwForStatus(res, { 400: BAD_REQUEST, 401: INVALID_TOKEN, 403: BANNED });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ServiceError(withoutPath(base) ?? NOT_API);
  }
  // The address it was answered at, less the path asked for.
  const at = res.url && res.url.endsWith(path) ? res.url.slice(0, -path.length) : base;
  return { body, at };
}

// Home Assistant's WebSocket API, at the address its REST API answered.
const socketUrl = (at: string) => `${at.replace(/^http/, "ws")}/api/websocket`;

// --- Reading what it says ---

const text = (v: unknown, max = 120): string => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};
const rawText = (v: unknown, max = 255): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const timeOf = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return v < 1e12 ? Math.round(v * 1000) : v;
  const at = typeof v === "string" && v ? Date.parse(v) : NaN;
  return Number.isFinite(at) ? at : null;
};
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" });
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

// What's left of a notification's Markdown when it's read as a line:
// links as their words, no emphasis, code or headings.
export function plainText(markdown: string, max = 300): string {
  const s = markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(^|\s)[*_]([^*_\s][^*_]*?)[*_](?=\s|$|[.,;:!?])/g, "$1$2")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "");
  return text(withoutTags(s), max);
}

// Tags taken out until none is left (one pass leaves "<script>" of
// "<<b>script>"), then any angle bracket still standing: the text goes out
// in alerts' Markdown as well as on the page.
function withoutTags(s: string): string {
  let out = s;
  for (let before = ""; before !== out; ) {
    before = out;
    out = out.replace(/<[^<>]*>/g, "");
  }
  return out.replace(/[<>]/g, "");
}

// How an entity stands: unknown only where a value is missing, which in
// those domains it isn't (#651's review).
function standing(domain: string, state: string): HaEntityNow {
  if (state === "unavailable") return "unavailable";
  return state === "unknown" && !STATELESS.has(domain) ? "unknown" : "reporting";
}

// Exported for the unit tests: Home Assistant's configuration
// (/api/config), as much of it as the card and the page say. Its location
// is read no further than its name.
export function mapHaConfig(raw: unknown): Pick<HomeAssistantSnapshot, "version" | "location" | "state" | "recoveryMode" | "safeMode"> {
  const c = obj(raw);
  const version = text(c.version, 40);
  // Something answered with JSON at /api/config, but not Home Assistant.
  if (!version) throw new ServiceError(NOT_API);
  return {
    version,
    location: text(c.location_name, 80),
    state: rawText(c.state, 20) || "RUNNING",
    recoveryMode: c.recovery_mode === true,
    safeMode: c.safe_mode === true,
  };
}

type StatesPart = Pick<
  HomeAssistantSnapshot,
  "entities" | "domains" | "unavailable" | "unknown" | "automations" | "automationsOff" | "updates" | "updateCount" | "batteries" | "lowBatteries"
>;

// Exported for the unit tests: every entity's state (/api/states), counted
// and sorted out.
export function mapHaStates(raw: unknown, titles: HaTexts = {}): StatesPart {
  if (!Array.isArray(raw)) throw new ServiceError(NOT_API);
  const domains = new Map<string, HaDomain>();
  const unavailable: HaEntity[] = [];
  const unknown: HaEntity[] = [];
  const updates: HaUpdate[] = [];
  const batteries: HaBattery[] = [];
  const automations = { total: 0, on: 0, unavailable: 0 };
  const automationsOff: HaAutomation[] = [];
  let total = 0;
  for (const e of raw) {
    const s = obj(e);
    const id = rawText(s.entity_id, 255);
    const dot = id.indexOf(".");
    if (dot <= 0) continue;
    total += 1;
    const domain = id.slice(0, dot);
    const state = rawText(s.state, 255);
    const a = obj(s.attributes);
    const name = text(a.friendly_name, 120) || id;
    const d = domains.get(domain) ?? { domain, name: "", count: 0 };
    d.count += 1;
    domains.set(domain, d);
    const now = standing(domain, state);
    if (now === "unavailable") unavailable.push({ id, name, state: now, since: timeOf(s.last_changed) });
    else if (now === "unknown") unknown.push({ id, name, state: now, since: timeOf(s.last_changed) });
    if (domain === "automation") {
      automations.total += 1;
      if (state === "on") automations.on += 1;
      if (state === "unavailable") automations.unavailable += 1;
      if (state === "off" || state === "unavailable") automationsOff.push({ id, name, state, since: timeOf(s.last_changed) });
    }
    // An update entity is on while an update waits; one skipped is off.
    if (domain === "update" && state === "on") {
      updates.push({
        id,
        name,
        installed: text(a.installed_version, 40),
        latest: text(a.latest_version, 40),
        installing: a.in_progress === true || typeof a.in_progress === "number",
      });
    }
    if (a.device_class === "battery") {
      if (domain === "sensor" && a.unit_of_measurement === "%") {
        const level = Number(state);
        if (state !== "" && Number.isFinite(level) && level >= 0 && level < HA_BATTERY_LOW) batteries.push({ id, name, level: Math.round(level) });
      } else if (domain === "binary_sensor" && state === "on") {
        // A battery binary sensor is on when it's low.
        batteries.push({ id, name, level: null });
      }
    }
  }
  return {
    entities: { total, unavailable: unavailable.length, unknown: unknown.length },
    domains: [...domains.values()]
      .map((d) => ({ ...d, name: titles[`component.${d.domain}.title`] ? text(titles[`component.${d.domain}.title`], 60) : "" }))
      .sort((x, y) => y.count - x.count || x.domain.localeCompare(y.domain)),
    unavailable: unavailable.sort(byName).slice(0, HA_ENTITY_CAP),
    unknown: unknown.sort(byName).slice(0, HA_ENTITY_CAP),
    automations,
    automationsOff: automationsOff
      .sort((x, y) => Number(x.state === "off") - Number(y.state === "off") || byName(x, y))
      .slice(0, HA_LIST_CAP),
    updates: updates.sort(byName).slice(0, HA_LIST_CAP),
    updateCount: updates.length,
    // The lowest first; one that only says it's low, before them.
    batteries: batteries.sort((x, y) => (x.level ?? -1) - (y.level ?? -1) || byName(x, y)).slice(0, HA_LIST_CAP),
    lowBatteries: batteries.length,
  };
}

// What Home Assistant's translations say, by key ("component.met.title").
export type HaTexts = Record<string, string>;

// "{name} failed" with {name} filled in, as Home Assistant's frontend does.
const fill = (template: string, values: Record<string, unknown>) =>
  template.replace(/\{(\w+)\}/g, (all, key: string) => (typeof values[key] === "string" || typeof values[key] === "number" ? String(values[key]) : all));

// An integration's name: Home Assistant's own, else its domain as words
// ("google_translate" → "Google translate").
export function domainName(domain: string, titles: HaTexts): string {
  const said = titles[`component.${domain}.title`];
  if (said) return text(said, 60);
  const words = domain.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const SEVERITY_ORDER: Record<HaSeverity, number> = { critical: 0, error: 1, warning: 2 };

// Exported for the unit tests: the Repairs page's issues
// (repairs/list_issues), those ignored left out, each titled as Home
// Assistant titles it.
export function mapHaRepairs(raw: unknown, issueTexts: HaTexts = {}, titles: HaTexts = {}): Pick<HomeAssistantSnapshot, "repairs" | "repairCounts"> {
  const list = Array.isArray(obj(raw).issues) ? (obj(raw).issues as unknown[]) : [];
  const repairs = list
    .map(obj)
    .filter((i) => i.ignored !== true && i.dismissed_version == null && rawText(i.domain))
    .map((i): HaRepair => {
      const domain = rawText(i.domain, 80);
      const key = rawText(i.translation_key, 120) || rawText(i.issue_id, 120);
      const severity: HaSeverity = i.severity === "critical" || i.severity === "error" ? i.severity : "warning";
      const template = issueTexts[`component.${domain}.issues.${key}.title`];
      const integration = domainName(domain, titles);
      const words = key.replace(/_/g, " ");
      return {
        id: `${domain}/${rawText(i.issue_id, 200)}`,
        domain,
        integration,
        severity,
        // Its title, else what it is in its integration's words.
        title: template ? plainText(fill(template, obj(i.translation_placeholders)), 160) : text(`${integration}: ${words}`, 160),
        at: timeOf(i.created),
        breaksIn: text(i.breaks_in_ha_version, 20) || null,
      };
    })
    .sort((x, y) => SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity] || (y.at ?? 0) - (x.at ?? 0));
  const red = repairs.filter((r) => r.severity !== "warning").length;
  const critical = repairs.filter((r) => r.severity === "critical").length;
  return { repairs: repairs.slice(0, HA_LIST_CAP), repairCounts: { red, amber: repairs.length - red, critical } };
}

// Exported for the unit tests: the notifications it shows
// (persistent_notification/get), newest first.
export function mapHaNotifications(raw: unknown): Pick<HomeAssistantSnapshot, "notifications" | "notificationCount"> {
  const list = (Array.isArray(raw) ? raw : []).map(obj).filter((n) => rawText(n.notification_id) || rawText(n.message));
  const notifications = list
    .map((n): HaNotification => {
      // Long enough to be read whole on the page, as Home Assistant shows it.
      const message = plainText(rawText(n.message, 4000), 1000);
      const title = plainText(rawText(n.title, 400), 200);
      return {
        id: rawText(n.notification_id) || `${title}|${message}`.slice(0, 255),
        // One with no title is known by its message.
        title: title || message || "A notification",
        message: title ? message : "",
        at: timeOf(n.created_at),
      };
    })
    .sort((x, y) => (y.at ?? 0) - (x.at ?? 0));
  return { notifications: notifications.slice(0, HA_LIST_CAP), notificationCount: notifications.length };
}

// What each of Home Assistant's own states for an integration means here:
// it didn't set up (an error, or a migration of its settings that
// failed), it keeps retrying, or it couldn't be unloaded. The last is
// still loaded and running: it didn't fail to set up.
const STATES: Record<string, HaEntry["state"]> = { setup_error: "failed", migration_error: "failed", setup_retry: "retrying", failed_unload: "unloadFailed" };
const ORDER: Record<HaEntry["state"], number> = { failed: 0, retrying: 1, unloadFailed: 2 };

// Exported for the unit tests: its integrations (config_entries/get), and
// those that didn't set up, named.
export function mapHaEntries(raw: unknown, titles: HaTexts = {}): HomeAssistantSnapshot["integrations"] {
  const list = (Array.isArray(raw) ? raw : []).map(obj).filter((e) => rawText(e.domain) && e.disabled_by == null);
  const troubled = list
    .filter((e) => STATES[rawText(e.state, 40)] !== undefined)
    .map((e): HaEntry => {
      const domain = rawText(e.domain, 80);
      const integration = domainName(domain, titles);
      const title = text(e.title, 80);
      const entry = title && title.toLowerCase() !== integration.toLowerCase() ? title : "";
      return {
        id: rawText(e.entry_id) || domain,
        domain,
        integration,
        entry,
        name: entry ? `${entry} (${integration})` : integration,
        state: STATES[rawText(e.state, 40)],
        // Home Assistant's own "Failed to set up…" says nothing the state
        // doesn't.
        reason: /^failed to set up\b/i.test(text(e.reason, 200)) ? "" : text(e.reason, 200),
      };
    })
    .sort((x, y) => ORDER[x.state] - ORDER[y.state] || byName(x, y));
  const of = (state: HaEntry["state"]) => troubled.filter((e) => e.state === state).length;
  return { total: list.length, failed: of("failed"), retrying: of("retrying"), unloadFailed: of("unloadFailed"), troubled: troubled.slice(0, HA_LIST_CAP) };
}

// Exported for the unit tests: how many decimals each entity's figure is
// shown with (config/entity_registry/list_for_display), by Home Assistant's
// own rule for its kind or as someone set it.
export function mapHaPrecisions(raw: unknown): Record<string, number> {
  const list = Array.isArray(obj(raw).entities) ? (obj(raw).entities as unknown[]) : [];
  return Object.fromEntries(
    list.map(obj).flatMap((e) => (typeof e.ei === "string" && Number.isInteger(e.dp) && (e.dp as number) >= 0 && (e.dp as number) <= 10 ? [[e.ei, e.dp as number]] : []))
  );
}

// Exported for the unit tests: every entity by its id, as it stands
// (/api/states), for a card of the few an admin picks (#1233). One whose text is a password isn't read at all.
// `degrees`: the unit of a thermostat's temperatures, which it doesn't say.
export function mapHaReadings(raw: unknown, degrees = ""): Map<string, HaReading> {
  const out = new Map<string, HaReading>();
  for (const x of Array.isArray(raw) ? raw : []) {
    const e = obj(x);
    const id = rawText(e.entity_id, 255);
    if (!id) continue;
    const domain = id.split(".")[0];
    const a = obj(e.attributes);
    const unit = text(a.unit_of_measurement, 20);
    const secret = a.mode === "password" && (domain === "text" || domain === "input_text");
    const state = text(e.state, 255);
    out.set(id, {
      state: secret && standing(domain, state) === "reporting" ? "" : state,
      name: text(a.friendly_name, 120),
      unit,
      deviceClass: rawText(a.device_class, 40),
      figure: isFigure(domain, unit, rawText(a.state_class, 40)),
      ...((domain === "climate" || domain === "water_heater") && typeof a.current_temperature === "number" ? { reads: { at: a.current_temperature, unit: degrees } } : {}),
      ...(secret ? { secret } : {}),
    });
  }
  return out;
}

// --- The reads ---

// Everything as it came back, for the snapshot to be made from: what the
// real one answered is recorded this way (lib/services/checked/).
export type HaReplies = {
  config: unknown;
  states: unknown;
  repairs?: unknown;
  notifications?: unknown;
  entries?: unknown;
  issueTexts?: HaTexts;
  titles?: HaTexts;
  // The decimals it shows each figure with, by entity, where any are set.
  precisions?: Record<string, number>;
  // The parts that couldn't be read, and why.
  unreadWhy?: Partial<Record<HaPart, string>>;
};

const PART_COMMAND: Record<SocketPart, string> = {
  repairs: "repairs/list_issues",
  notifications: "persistent_notification/get",
  integrations: "config_entries/get",
};
const PART_WORDS: Record<HaPart, string> = {
  repairs: "the repairs",
  notifications: "the notifications",
  integrations: "the integrations' state",
  entities: "the entities",
};

// Why one part couldn't be read, in words that say what to change.
function partWhy(part: HaPart, e: unknown): string {
  if (e instanceof HaCommandError) {
    if (e.code === "unauthorized") return `The token's user can't read ${PART_WORDS[part]}: make the token as an administrator`;
    if (e.code === "unknown_command") return `This Home Assistant doesn't answer for ${PART_WORDS[part]}: update it`;
    return `Home Assistant said: ${e.message}`;
  }
  if (e instanceof HaSocketUnavailable) return SOCKET_BLOCKED;
  return e instanceof ServiceError ? `Its WebSocket API: ${e.message}` : "Its WebSocket API didn't answer";
}

// Home Assistant's translations of one kind (category "issues" or
// "title") for some integrations, or for every one it has loaded (null);
// none when it won't say, and the names fall back to the domains.
async function texts(session: HaSession, category: string, domains: string[] | null): Promise<HaTexts> {
  if (domains?.length === 0) return {};
  try {
    const r = await session.call<{ resources?: unknown }>("frontend/get_translations", { language: "en", category, ...(domains ? { integration: domains } : {}) });
    const out: HaTexts = {};
    for (const [k, v] of Object.entries(obj(r?.resources))) if (typeof v === "string") out[k] = v;
    return out;
  } catch {
    return {};
  }
}

// The WebSocket API's parts: the repairs, the notifications and the
// integrations, each on its own, and the names they need: every loaded
// integration's, asked with them (the entities' domains are among them, so
// the states, which can take long on a big home, never hold the session
// up past its deadline, #651's review), then the repairs' titles, and by
// name the names of those the parts are about that it hadn't loaded: one
// that failed to set up, as Z-Wave JS does without its requirement, isn't
// among the loaded ones, and would read "Zwave js".
async function readSocket(cfg: HomeAssistantConfig, at: string, precisions: boolean): Promise<Omit<HaReplies, "config" | "states">> {
  let session: HaSession;
  try {
    session = await openHaSession(socketUrl(at), cfg.apiKey, { timeoutMs: 8_000 });
    readAnswered("home assistant websocket", cfg.url);
  } catch (e) {
    // Refused here, it's refused: the whole reading is.
    if (e instanceof HaTokenRefused) throw new ServiceError(INVALID_TOKEN);
    if (e instanceof HaSocketUnavailable) readFailed("home assistant websocket", cfg.url, new Error(e.reason || errorReason(e)));
    const why = partWhy("repairs", e);
    return { unreadWhy: { repairs: why, notifications: why, integrations: why } };
  }
  try {
    const parts = ["repairs", "notifications", "integrations"] as const;
    const titlesRead = texts(session, "title", null);
    const settled = await Promise.allSettled(parts.map((p) => session.call<unknown>(PART_COMMAND[p])));
    const got = Object.fromEntries(parts.map((p, i) => [p, settled[i]])) as Record<HaPart, PromiseSettledResult<unknown>>;
    const value = (p: HaPart) => (got[p].status === "fulfilled" ? (got[p] as PromiseFulfilledResult<unknown>).value : undefined);
    const unreadWhy: Partial<Record<HaPart, string>> = {};
    for (const p of parts) if (got[p].status === "rejected") unreadWhy[p] = partWhy(p, (got[p] as PromiseRejectedResult).reason);
    // The repairs' own titles, by the integrations that raised them.
    const issues = Array.isArray(obj(value("repairs")).issues) ? (obj(value("repairs")).issues as unknown[]).map(obj) : [];
    const repairDomains = [...new Set(issues.map((i) => rawText(i.domain, 80)).filter(Boolean))].slice(0, HA_LIST_CAP);
    const issuesRead = texts(session, "issues", repairDomains);
    const loaded = await titlesRead;
    const troubled = (Array.isArray(value("integrations")) ? (value("integrations") as unknown[]) : [])
      .map(obj)
      .filter((e) => e.disabled_by == null && STATES[rawText(e.state, 40)] !== undefined)
      .map((e) => rawText(e.domain, 80));
    const unnamed = [...new Set([...repairDomains, ...troubled])].filter((d) => d && loaded[`component.${d}.title`] === undefined).slice(0, HA_LIST_CAP);
    const [issueTexts, named] = await Promise.all([issuesRead, texts(session, "title", unnamed)]);
    const titles = { ...loaded, ...named };
    // Last, with the rest in hand: on a home of many thousands of entities
    // the answer may be more than a session takes, which ends it.
    const decimals = precisions ? await session.call<unknown>("config/entity_registry/list_for_display").then(mapHaPrecisions, () => undefined) : undefined;
    return {
      repairs: value("repairs"),
      notifications: value("notifications"),
      entries: value("integrations"),
      issueTexts,
      titles,
      ...(decimals ? { precisions: decimals } : {}),
      ...(Object.keys(unreadWhy).length > 0 ? { unreadWhy } : {}),
    };
  } finally {
    session.close();
  }
}

// The tokens Home Assistant refused, with the address each was refused at:
// in memory only, as the config that holds them is, and never logged. Each
// refusal is a failed sign-in to Home
// Assistant: it raises a "Login attempt failed" notification, and with
// `login_attempts_threshold` set it bans the address it came from, which
// may be a reverse proxy's, shared with everyone. So a refused token isn't
// sent again: each later reading returns the refusal at once, until the
// token or the address changes, or Test connection asks on purpose. Kept
// in memory, a few dozen at most: a restart asks once more.
const REFUSED_KEPT = 32;
const refused = globalSingleton("__ctrlcenterHaRefused", () => new Set<string>());
const refusalOf = (cfg: HomeAssistantConfig) => `${cfg.url.trim().replace(/\/+$/, "")}\n${cfg.apiKey}`;

// For the tests: forget every refusal, as a restart would.
export function forgetHaRefusals(): void {
  refused.clear();
}

// Everything the card and the page read, as Home Assistant answered it.
// The configuration and the states must answer; the WebSocket API's parts
// are each best effort. `ask`: send a token that was refused all the same
// (Test connection), and forget its refusal if it's taken now. `precisions`:
// ask for its figures' decimals too.
export async function readHomeAssistantReplies(cfg: HomeAssistantConfig, { ask = false, precisions = true } = {}): Promise<HaReplies> {
  const key = refusalOf(cfg);
  if (!ask && refused.has(key)) throw new ServiceError(INVALID_TOKEN);
  try {
    const config = await rest(cfg, "/api/config");
    const [states, socket] = await Promise.all([rest(cfg, "/api/states", HA_STATES_MAX_BYTES, STATES_TIMEOUT_MS), readSocket(cfg, config.at, precisions)]);
    refused.delete(key);
    return { config: config.body, states: states.body, ...socket };
  } catch (e) {
    if (e instanceof ServiceError && e.message === INVALID_TOKEN) {
      refused.delete(key);
      refused.add(key);
      // The oldest goes first.
      while (refused.size > REFUSED_KEPT) refused.delete(refused.values().next().value as string);
    }
    throw e;
  }
}

// Whether what it says is held, and why: its own state comes first.
export function heldOf(c: Pick<HomeAssistantSnapshot, "state" | "recoveryMode" | "safeMode">): HaHeld | undefined {
  if (c.recoveryMode) return "recovery";
  if (c.safeMode) return "safe";
  if (c.state === "RUNNING") return undefined;
  return /^(STOPPING|FINAL_WRITE|STOPPED)$/.test(c.state) ? "stopping" : "starting";
}

// What's said of each part while it's held, as Test connection and the page
// say it.
export const HELD_WHY: Record<HaHeld, string> = {
  starting: "Home Assistant is starting: it's read once it's running",
  stopping: "Home Assistant is stopping: it's read once it's running again",
  recovery: "Home Assistant is in recovery mode: its configuration didn't load, so its integrations and entities aren't running",
  safe: "Home Assistant is in safe mode, without its custom integrations: it's read once it's back to normal",
};

// The snapshot, from what Home Assistant answered.
export function mapHomeAssistant(r: HaReplies): HomeAssistantSnapshot {
  const config = mapHaConfig(r.config);
  const held = heldOf(config);
  if (held) {
    const parts: HaPart[] = ["repairs", "notifications", "integrations", "entities"];
    return {
      ...config,
      held,
      ...mapHaStates([]),
      ...mapHaRepairs(null),
      ...mapHaNotifications(null),
      integrations: mapHaEntries(null),
      unread: parts,
      unreadWhy: Object.fromEntries(parts.map((p) => [p, HELD_WHY[held]])),
    };
  }
  const why = r.unreadWhy ?? {};
  const unread = (Object.keys(why) as HaPart[]).filter((p) => why[p]);
  return {
    ...config,
    ...mapHaStates(r.states, r.titles),
    ...mapHaRepairs(why.repairs ? null : r.repairs, r.issueTexts, r.titles),
    ...mapHaNotifications(why.notifications ? null : r.notifications),
    integrations: mapHaEntries(why.integrations ? null : r.entries, r.titles),
    ...(unread.length > 0 ? { unread, unreadWhy: why } : {}),
  };
}

// What's kept of each integration's readings between them, by its id, a
// few at most, in memory (a restart of CtrlCenter starts afresh): since
// when it has been running as itself, its last such reading, and what that
// reading listed (every entity, as it stood, and integration entry), so an
// alert can tell one gone from Home Assistant from one back to normal, and a
// card can say how the few it's about are (#1233).
// Each is the Home Assistant it was read from, at its address with its
// token: repointed, what was kept of another is dropped (#651's review).
export type HaEntityNow = "reporting" | "unknown" | "unavailable";
type Kept = {
  target: string;
  runningSince: number | null;
  last: { snapshot: HomeAssistantSnapshot; at: number } | null;
  entities: Map<string, HaReading> | null;
  entries: Set<string> | null;
  precisions: { of: Record<string, number>; at: number } | null;
};
const KEPT_MAX = 16;
const kept = globalSingleton("__ctrlcenterHaKept", () => new Map<string, Kept>());
function keep(id: string, k: Kept): void {
  kept.delete(id);
  kept.set(id, k);
  while (kept.size > KEPT_MAX) kept.delete(kept.keys().next().value as string);
}
// What's kept for an integration, if it's of the Home Assistant read now.
function keptFor(cfg: HomeAssistantConfig): Kept | undefined {
  const k = cfg.id ? kept.get(cfg.id) : undefined;
  if (k && k.target !== refusalOf(cfg)) {
    kept.delete(cfg.id!);
    return undefined;
  }
  return k;
}

// For the tests: forget what's kept, as a restart would.
export function forgetHaReadings(): void {
  kept.clear();
}

// Whether an integration's entry was in the latest reading of an
// integration: null when that isn't known.
export function haListed(integration: string, id: string): boolean | null {
  const entries = kept.get(integration)?.entries;
  return entries ? entries.has(id) : null;
}

// How an entity stood in the latest reading of an integration, "absent"
// when it wasn't in it, null when that isn't known.
export function haEntityNow(integration: string, id: string): HaEntityNow | "absent" | null {
  const k = kept.get(integration);
  if (!k?.entities || k.runningSince === null) return null;
  const e = k.entities.get(id);
  return e ? standing(id.split(".")[0], e.state) : "absent";
}

// Every entity as of its last reading as itself, for the server to take the
// few an admin picked from (lib/widgets/sensors.ts), and when that was; null
// when there's been none. Never sent anywhere whole, but to the admin who's
// picking.
export type HaReadings = { entities: ReadonlyMap<string, HaReading>; precisions: Readonly<Record<string, number>>; at: number };
export function haReadings(cfg: HomeAssistantConfig): HaReadings | null {
  const k = cfg.id ? keptFor(cfg) : undefined;
  return k?.entities && k.last ? { entities: k.entities, precisions: k.precisions?.of ?? {}, at: k.last.at } : null;
}

// How long a carried reading stays shown while Home Assistant restarts.
export const CARRIED_MS = 30 * 60_000;
// How long a clear waits for what it's about to stay gone
// (lib/integration-alerts.ts), and so the longest gap between readings a
// run lasts across: a reading that fails now and then (a states read
// that timed out) leaves it running, but after longer than this unread,
// Home Assistant may have restarted unseen (#651's review).
export const HA_GONE_AFTER_MS = 5 * 60_000;

// A reading refused or dropped outright, its server not there (as while it
// restarts), as opposed to one that was slow or answered with an error, or
// that failed on CtrlCenter's side of the network (a name not found, a
// certificate): those say nothing of Home Assistant restarting (#651's
// review). "Connection refused" and "Connection dropped" are
// lib/check-failure's words for ECONNREFUSED and ECONNRESET.
const DOWN = /^(Connection refused|Connection dropped|Connection closed)\b/;
export const wasDown = (e: unknown) => e instanceof ServiceError && DOWN.test(e.message);

// How long its figures' decimals are taken to stay as they are: they change
// when someone sets one, and are the longest answer after the states.
const PRECISIONS_MS = 60 * 60_000;
// And how long before they're asked for again when they couldn't be read.
const PRECISIONS_AGAIN_MS = 10 * 60_000;

export async function getHomeAssistantSnapshot(cfg: HomeAssistantConfig, o: { ask?: boolean; now?: number } = {}): Promise<HomeAssistantSnapshot> {
  const now = o.now ?? Date.now();
  let replies: HaReplies;
  const said = cfg.id ? keptFor(cfg)?.precisions : undefined;
  const asksPrecisions = Boolean(cfg.id) && (!said || now - said.at >= PRECISIONS_MS);
  try {
    replies = await readHomeAssistantReplies(cfg, { ask: o.ask, precisions: asksPrecisions });
  } catch (e) {
    // Down, not merely slow: it restarted, whether or not a reading saw it
    // start, so its run starts afresh at the next one (#651's review). A
    // timeout or an error page leaves the run as it was.
    const k = cfg.id ? keptFor(cfg) : undefined;
    if (k && wasDown(e)) {
      k.runningSince = null;
      keep(cfg.id!, k);
    }
    throw e;
  }
  const snapshot = mapHomeAssistant(replies);
  if (!cfg.id) return snapshot;
  const k: Kept = keptFor(cfg) ?? { target: refusalOf(cfg), runningSince: null, last: null, entities: null, entries: null, precisions: null };
  if (snapshot.held) {
    k.runningSince = null;
    keep(cfg.id, k);
    // Starting or stopping, its last reading as itself stands, marked as
    // that, so its card keeps the colour it had (#651's try-out): nothing
    // it says now is taken as it stands, nor are the alerts read from it.
    if ((snapshot.held === "starting" || snapshot.held === "stopping") && k.last && now - k.last.at < CARRIED_MS) {
      return { ...k.last.snapshot, state: snapshot.state, held: snapshot.held, carriedFrom: k.last.at };
    }
    return snapshot;
  }
  // Its run starts afresh once it was seen starting, stopping or held
  // (above), or after longer without a reading than a clear waits.
  if (k.last && now - k.last.at > HA_GONE_AFTER_MS) k.runningSince = null;
  k.runningSince ??= now;
  k.entities = mapHaReadings(replies.states, rawText(obj(obj(replies.config).unit_system).temperature, 10));
  if (replies.precisions) k.precisions = { of: replies.precisions, at: now };
  else if (asksPrecisions) k.precisions = { of: k.precisions?.of ?? {}, at: now - PRECISIONS_MS + PRECISIONS_AGAIN_MS };
  k.entries = snapshot.unread?.includes("integrations")
    ? null
    : new Set((Array.isArray(replies.entries) ? replies.entries : []).map((x) => rawText(obj(x).entry_id, 255)).filter(Boolean));
  const out = { ...snapshot, runningSince: k.runningSince };
  k.last = { snapshot: out, at: now };
  keep(cfg.id, k);
  return out;
}

// "1,234 entities", the same on the server and in every browser.
export const grouped = (n: number) => n.toLocaleString("en-US");
const counted = (n: number, one: string, many = `${one}s`) => `${grouped(n)} ${n === 1 ? one : many}`;

// What Test connection says: what answered, and the counts its card
// shows. A part that couldn't be read is named, with what to change.
export function probeSummary(d: HomeAssistantSnapshot): string {
  const at = d.location ? ` at ${d.location}` : "";
  if (d.held) return `Home Assistant ${d.version}${at}. ${HELD_WHY[d.held]}`;
  const counts = [
    counted(d.entities.total, "entity", "entities"),
    d.unread?.includes("repairs") ? null : counted(d.repairCounts.red + d.repairCounts.amber, "repair"),
    d.unread?.includes("notifications") ? null : counted(d.notificationCount, "notification"),
  ].filter(Boolean);
  const reasons = [...new Set((d.unread ?? []).map((p) => d.unreadWhy?.[p]).filter((x): x is string => Boolean(x)))];
  const parts = (d.unread ?? []).map((p) => PART_WORDS[p]);
  const missed = parts.length
    ? `. It couldn't read ${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} or ${parts.at(-1)}`}. ${reasons.join(". ")}`
    : "";
  return `Home Assistant ${d.version}${at}: ${counts.join(", ")}${missed}`;
}

export async function probeHomeAssistant(cfg: HomeAssistantConfig): Promise<ProbeResult> {
  // Asked for, so it asks: once, even with a token refused before.
  return runProbe("homeassistant", async () => probeSummary(await getHomeAssistantSnapshot(cfg, { ask: true })));
}
