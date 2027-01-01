// Homepage (gethomepage.dev, #544): services.yaml, bookmarks.yaml,
// widgets.yaml and docker.yaml (#750). Each is a list of one-key maps: a group and what's in it, or
// an information widget and its options. Services become apps, with a
// status check where Homepage had one (siteMonitor, ping); their widgets
// CtrlCenter has an integration for become integrations; bookmarks become
// bookmarks.
import { SERVICE_META, type ServiceId } from "../services/ids";
import { LITE_CATALOG } from "../services/catalog";
import { lowerFirst } from "../services/catalog/schema";
import {
  HTTP_CHECK,
  UNCHECKED,
  checkedAt,
  cutText,
  groupName,
  hasPlaceholder,
  hostOf,
  iconFor,
  isObject,
  noteTwin,
  secretValue,
  text,
  webAddress,
  wholeEnd,
  wholeStart,
  PROXMOX_TLS_NOTE,
  type ReadContext,
} from "./common";
import { emptyItems, type ImportCheck, type ImportItems } from "./types";

// Homepage's service widgets CtrlCenter has an integration for.
const WIDGETS: Record<string, ServiceId> = {
  sonarr: "sonarr",
  radarr: "radarr",
  qbittorrent: "qbittorrent",
  adguard: "adguard",
  tautulli: "tautulli",
  jellyfin: "jellyfin",
  plex: "plex",
  npm: "npm",
  overseerr: "seerr",
  jellyseerr: "seerr",
  seerr: "seerr",
  portainer: "portainer",
  truenas: "truenas",
  unraid: "unraid",
  proxmox: "proxmox",
  homeassistant: "homeassistant",
  unifi: "unifi",
  gluetun: "gluetun",
  // The lighter integrations (#755).
  pihole: "pihole",
  uptimekuma: "uptimekuma",
  speedtest: "speedtest",
  glances: "glances",
  beszel: "beszel",
  scrutiny: "scrutiny",
  immich: "immich",
  audiobookshelf: "audiobookshelf",
  lidarr: "lidarr",
  prowlarr: "prowlarr",
  transmission: "transmission",
  deluge: "deluge",
  // #1131. Homepage has no Syncthing widget, only its relay server's.
  sabnzbd: "sabnzbd",
  nzbget: "nzbget",
  bazarr: "bazarr",
  komga: "komga",
  tdarr: "tdarr",
  netdata: "netdata",
  technitium: "technitium",
  changedetectionio: "changedetection",
  // #818: at the address Homepage's widget reads, CtrlCenter reads their
  // Prometheus metrics instead of their APIs.
  traefik: "traefik",
  caddy: "caddy",
  // #1116. Homepage's Grafana widget signs in with a password where
  // CtrlCenter takes a service account's token, and its Nextcloud widget
  // may read with serverinfo's token where CtrlCenter signs in as an admin.
  nextcloud: "nextcloud",
  emby: "emby",
  prometheus: "prometheus",
  grafana: "grafana",
  healthchecks: "healthchecks",
  gatus: "gatus",
  // Homepage's Kavita widget signs in with a password, or a key.
  kavita: "kavita",
  autobrr: "autobrr",
  // Homepage's Mealie widget reads Mealie 1 unless it's given a version
  // other than 1 (2, for Mealie 2 or later).
  mealie: "mealie",
  // #1166, #1415 and #1419. Homepage's Paperless-ngx widget signs in with a
  // password or a token, and its What's Up Docker one with a password or a
  // bearer token.
  gotify: "gotify",
  whatsupdocker: "wud",
  paperlessngx: "paperless",
  freshrss: "freshrss",
  navidrome: "navidrome",
  peanut: "peanut",
};

// Why an information widget (widgets.yaml) isn't brought in.
function widgetWhy(type: string): string {
  if (type === "search") return "The search is in the site bar: its engine is set on Admin → General.";
  if (["openmeteo", "openweathermap", "weatherapi"].includes(type)) return "The weather's place is set on Admin → General.";
  if (type === "datetime") return "The date and time are on every board.";
  return "Homepage's information widgets have no counterpart to bring in: add CtrlCenter's own on Admin → Boards & widgets.";
}

type Entry = [string, unknown];
// A one-key map's key and value.
const entryOf = (v: unknown): Entry | null => {
  if (!isObject(v)) return null;
  const keys = Object.keys(v);
  return keys.length === 1 ? [keys[0], v[keys[0]]] : null;
};

// A bookmark's value: a list holding one map with its address.
const isBookmark = (v: unknown) => Array.isArray(v) && isObject(v[0]) && ("href" in v[0] || "abbr" in v[0]);

// Homepage's information widgets (widgets.yaml), by the name each is
// listed under.
const INFO_WIDGETS = new Set([
  "datetime",
  "glances",
  "greeting",
  "kubernetes",
  "logo",
  "longhorn",
  "openmeteo",
  "openweathermap",
  "resources",
  "search",
  "stocks",
  "unifi_console",
  "weatherapi",
]);

// Which of Homepage's files this is, by its shape, or null for none of them.
export function homepageKind(doc: unknown): "services" | "bookmarks" | "widgets" | null {
  if (!Array.isArray(doc) || doc.length === 0) return null;
  const entries = doc.map(entryOf);
  if (entries.some((e) => e === null)) return null;
  const values = (entries as Entry[]).map(([, v]) => v);
  // Names with nothing under any of them are a services.yaml's empty
  // groups, unless one is an information widget's (#1073): they read as
  // widgets ("The Media widget") where there's nothing to bring in.
  const bare = values.every((v) => v === null || (Array.isArray(v) && v.length === 0));
  if (bare) return (entries as Entry[]).some(([k]) => INFO_WIDGETS.has(k.toLowerCase())) ? "widgets" : "services";
  if (values.every((v) => isObject(v) || v === null)) return "widgets";
  // A group with nothing under it (`- Empty group:`) has nothing to bring
  // in, and leaves the rest to come in (#900).
  const lists = values.filter((v) => v !== null);
  if (!lists.every(Array.isArray)) return null;
  // Each list once: one can stand under many names (a YAML alias).
  const each = [...new Set(lists as unknown[][])];
  if (each.every((l) => l.length === 0) || each.some((l) => l.some((i) => entryOf(i) === null))) return null;
  return each.every((l) => l.every((i) => isBookmark(entryOf(i)![1]))) ? "bookmarks" : "services";
}

export function readHomepage(doc: unknown, ctx: ReadContext): { as: string; items: ImportItems } | null {
  const kind = homepageKind(doc);
  if (!kind) return null;
  const out = emptyItems();
  const entries = (doc as unknown[]).map(entryOf) as Entry[];
  if (kind === "widgets") {
    for (const [type] of entries) out.skipped.push({ what: `The ${type} widget`, why: widgetWhy(type.toLowerCase()) });
    return { as: "Homepage widgets", items: out };
  }
  const budget = { left: MAX_ENTRIES };
  for (const [group, list] of entries) if (Array.isArray(list)) walk(groupName(group, ctx), list, out, ctx, 0, budget);
  return { as: kind === "services" ? "Homepage services" : "Homepage bookmarks", items: out };
}

// How deep groups are followed, and how many entries a file is read for in
// all: a YAML alias can point back at the list it's in, or be repeated
// into far more entries than the file holds (#657).
const MAX_DEPTH = 8;
const MAX_ENTRIES = 5000;

// A group's entries: services, bookmarks, or groups inside it, whose own
// names are used (CtrlCenter's groups don't nest). The groups inside come
// after the group's own entries, so the groups come in the order the file
// names them, the outer first (#900).
function walk(group: string, list: unknown[], out: ImportItems, ctx: ReadContext, depth: number, budget: { left: number }) {
  if (depth > MAX_DEPTH) return;
  const inner: [unknown, unknown[]][] = [];
  for (const item of list) {
    if (budget.left-- <= 0) break;
    const e = entryOf(item);
    if (!e) continue;
    const [name, v] = [cutText(e[0], 80), e[1]];
    if (isBookmark(v)) bookmark(name, group, (v as Record<string, unknown>[])[0], out, ctx);
    else if (Array.isArray(v)) inner.push([e[0], v]);
    else if (isObject(v)) service(name, group, v, out, ctx);
  }
  for (const [name, v] of inner) walk(groupName(name, ctx), v, out, ctx, depth + 1, budget);
}

// An item's icon. An icon can't be given a color here, so the one that
// Homepage's name for it can end with ("mdi-nas-#f0d453") is left behind
// (#1418).
function icon(raw: unknown, name: string, ctx: ReadContext): string {
  const out = iconFor(raw, [name], ctx.icons);
  if (out && /-#[0-9a-f]{3,8}$/i.test(text(raw))) ctx.plainIcons?.add(name);
  return out;
}

function bookmark(name: string, group: string, b: Record<string, unknown>, out: ImportItems, ctx: ReadContext) {
  const url = webAddress(b.href);
  if (!url) {
    out.skipped.push({ what: `The bookmark ${name}`, why: "Its address isn't a web address." });
    return;
  }
  out.bookmarks.push({ ref: "", name, url, icon: icon(b.icon, name, ctx), group: group || "Bookmarks" });
}

function service(name: string, group: string, s: Record<string, unknown>, out: ImportItems, ctx: ReadContext) {
  const widgets = [s.widget, ...(Array.isArray(s.widgets) ? s.widgets : [])].filter(isObject);
  for (const w of widgets) integration(name, w, out);
  if (s.href === undefined || s.href === null || s.href === "") {
    if (widgets.length === 0) out.skipped.push({ what: name, why: "It has no address." });
    return;
  }
  if (hasPlaceholder(s.href)) {
    out.skipped.push({ what: name, why: "Its address is a Homepage variable, which CtrlCenter can't read in an address." });
    return;
  }
  const url = webAddress(s.href);
  if (!url) {
    out.skipped.push({ what: name, why: "Its address isn't a web address." });
    return;
  }
  const { check, note } = checkOf(s, url);
  out.apps.push({
    ref: "",
    name,
    subtitle: text(s.description, 120),
    url,
    icon: icon(s.icon, name, ctx),
    group,
    check,
    ...(note ? { note } : {}),
  });
}

// Homepage's checks: siteMonitor asks an address over HTTP, ping pings a
// host. One aimed elsewhere than the app's own address keeps its own (#1406).
// Neither: Homepage didn't check it, and nor will CtrlCenter until it's
// turned on.
function checkOf(s: Record<string, unknown>, url: string): { check: ImportCheck; note?: string } {
  const monitor = text(s.siteMonitor, 2000);
  if (monitor) {
    const at = webAddress(monitor);
    return at ? checkedAt(HTTP_CHECK, at, url, "Homepage") : { check: HTTP_CHECK, note: `Homepage's siteMonitor, ${cutText(monitor, 80)}, isn't a web address, so its own is checked.` };
  }
  const ping = text(s.ping, 2000);
  if (ping) {
    const host = /^https?:\/\//i.test(ping) ? hostOf(ping) : ping.toLowerCase();
    const check: ImportCheck = { monitor: true, checkType: "icmp" };
    if (!host || host === hostOf(url)) return { check };
    const at = webAddress(`http://${host}`);
    return at ? checkedAt(check, at, url, "Homepage") : { check, note: `Homepage pinged ${host}; CtrlCenter pings its address's host.` };
  }
  return { check: UNCHECKED };
}

function integration(service: string, w: Record<string, unknown>, out: ImportItems) {
  const widget = text(w.type, 40).toLowerCase();
  const type = WIDGETS[widget];
  if (!type) {
    out.skipped.push({ what: `${service}'s ${widget || "unnamed"} widget`, why: "CtrlCenter has no integration for it." });
    return;
  }
  const label = SERVICE_META[type].label;
  if (hasPlaceholder(w.url) || (type === "uptimekuma" && hasPlaceholder(w.slug))) {
    out.skipped.push({ what: `${service}'s ${label} widget`, why: "Its address is a Homepage variable, which CtrlCenter can't read in an address." });
    return;
  }
  // Uptime Kuma's widget names its status page apart from the address;
  // CtrlCenter takes the page's own address.
  const base = webAddress(w.url);
  const slug = text(w.slug, 100);
  if (type === "uptimekuma" && base && !slug) {
    out.skipped.push({ what: `${service}'s ${label} widget`, why: `It names no status page. ${LITE_CATALOG.uptimekuma.slugMissing}.` });
    return;
  }
  const url = type === "uptimekuma" && base ? `${base.replace(/\/+$/, "")}/status/${encodeURIComponent(slug)}` : base;
  if (!url) {
    out.skipped.push({ what: `${service}'s ${label} widget`, why: "It has no web address." });
    return;
  }
  const byKey = SERVICE_META[type].credentials === "apiKey";
  // Deluge's web password is its key here; Homepage calls it a password. So
  // is Proxmox VE's token secret, whose ID Homepage calls the username.
  const key = secretValue(type === "deluge" || type === "proxmox" ? w.password : w.key);
  const signs = SERVICE_META[type].credentials !== "none" && !SERVICE_META[type].keyOptional;
  // Navidrome's widget calls its username `user`.
  const user = secretValue(type === "navidrome" ? w.user : w.username);
  // A key's own user, beside it (Proxmox VE's token ID).
  const keyUser = type === "proxmox" ? user : null;
  const pass = secretValue(w.password);
  const twin = out.integrations.find((i) => i.type === type && i.url === url);
  if (twin) {
    const other = byKey
      ? !!key.value && key.value !== twin.apiKey && "key"
      : !!(user.value || pass.value) && (user.value !== twin.username || pass.value !== twin.password) && "sign-in";
    noteTwin(twin, service, "widget", other || null);
    return;
  }
  if (byKey && !key.value && !key.file && type === "truenas") {
    out.skipped.push({ what: `${service}'s TrueNAS widget`, why: "It signs in with a username and password; CtrlCenter signs in to TrueNAS with an API key." });
    return;
  }
  const used = byKey ? [key, ...(keyUser ? [keyUser] : [])] : [user, pass];
  const envs = used.flatMap((s) => (s.env ? [s.env] : []));
  const files = used.flatMap((s) => (s.file ? [s.file] : []));
  // What's left to add, then what's read otherwise than Homepage read it.
  const todo = [
    ...(envs.length > 0 ? [`Set ${envs.join(" and ")} for CtrlCenter too: it's read the same way.`] : []),
    ...(files.length > 0 ? [`Homepage read ${files.length === 1 ? "a secret" : "its secrets"} from the file ${files.join(" and ")} names: paste ${files.length === 1 ? "it" : "them"} in here.`] : []),
    ...(byKey && !key.value && !key.file && signs ? [type === "proxmox" ? "Add its token's secret." : pass.value || pass.env || pass.file ? keyInPlace(type) : "Add its key."] : []),
    ...(keyUser && !keyUser.value && !keyUser.file && !keyUser.env ? ["Add its token ID."] : []),
    // Nextcloud's says which: an admin's, as its widget may read with a
    // token of serverinfo's own.
    ...(!byKey && !user.value && !user.file && signs ? [type === "nextcloud" ? "Add its sign-in: an admin's username and an app password." : "Add its sign-in."] : []),
    // Homepage's Gatus widget sends none, so one behind a sign-in came
    // across refused without a word (#1116's try-out).
    ...(type === "gatus" ? ["Homepage's widget sent no sign-in: add one if this Gatus asks for it."] : []),
    ...(type === "navidrome" ? ["Add its password: Homepage had a token made from it."] : []),
    ...(type === "wud" && w.key !== undefined && !user.value ? ["Add its username and password: Homepage signed in with a token."] : []),
  ];
  const notes = [
    ...todo,
    ...(type === "portainer" && w.env !== undefined ? ["Homepage read one environment; CtrlCenter reads them all."] : []),
    ...(type === "unraid" && [w.pool1, w.pool2, w.pool3, w.pool4].some((p) => p !== undefined) ? ["Homepage showed the pools it named; CtrlCenter shows every disk and pool."] : []),
    ...(type === "proxmox" && w.node !== undefined ? ["Homepage showed one node; CtrlCenter shows every node."] : []),
    ...(type === "healthchecks" && w.uuid !== undefined ? ["Homepage showed one check; CtrlCenter shows every check in its project."] : []),
    // A key made for Homepage may have only the permissions its widget read.
    ...(type === "autobrr" && (key.value || key.file) ? ["Its key needs Read-only access to Application config, Releases, Filters and IRC: autobrr → Settings → API keys → Edit key."] : []),
    ...(type === "mealie" && (w.version ?? 1) === 1 ? ["Homepage's widget read Mealie 1; CtrlCenter reads Mealie 2 or later."] : []),
    ...(type === "peanut" && w.key !== undefined ? ["Homepage showed one UPS; CtrlCenter reads them all."] : []),
    ...(type === "proxmox" && /^https:/i.test(url) ? [PROXMOX_TLS_NOTE] : []),
    ...(type === "traefik" ? ["CtrlCenter reads Traefik's metrics at this address, where Homepage read its dashboard's API: turn them on with metrics.prometheus if they aren't."] : []),
    ...(type === "caddy" ? ["CtrlCenter reads Caddy's metrics (/metrics) at this address, where Homepage read its upstreams. If that's its admin endpoint, best kept off the network, serve the metrics on a site of their own, such as :9180 { metrics }, and change the address to it."] : []),
    ...(type === "homeassistant" && (w.custom !== undefined || w.fields !== undefined)
      ? ["Homepage showed the states it was told to; CtrlCenter shows Home Assistant's repairs, notifications and entities."]
      : []),
  ];
  out.integrations.push({
    ref: "",
    type,
    name: service.toLowerCase() === label.toLowerCase() ? "" : cutText(service, 60),
    url,
    username: byKey ? (keyUser?.value ?? "") : user.value,
    password: byKey ? "" : pass.value,
    apiKey: byKey ? key.value : "",
    ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
    ...(todo.length > 0 ? { todo: todo.join(" ") } : {}),
  });
}

// A key asked for where Homepage signed in with a password, which worked: why
// it's wanted, and where one is made, as its form's hint starts.
function keyInPlace(type: ServiceId): string {
  const { keyLabel = "API key", keyHint = "" } = SERVICE_META[type];
  const where = keyHint.split(/[.:] /)[0].replace(/\.$/, "");
  return `Add its ${lowerFirst(keyLabel)}, as CtrlCenter takes one where Homepage signed in with a username and password${where ? `: ${where}` : ""}.`;
}

// docker.yaml (#750): Homepage's Docker hosts, a map of a name to where it
// reaches one: `host` and `port` (a socket proxy, or Docker over TCP), or
// `socket`, a socket on Homepage's own machine. Null when the file isn't
// one: every entry has to name a host or a socket. One that can't come in
// (a socket, a host without its port) is left behind with why (#914), and
// the way to connect it by hand.
export function readHomepageDocker(doc: unknown): { as: string; items: ImportItems; notes?: string[] } | null {
  if (!isObject(doc)) return null;
  const entries = Object.entries(doc);
  const isHost = (v: unknown) => isObject(v) && ("host" in v || "socket" in v);
  if (entries.length === 0 || !entries.every(([, v]) => isHost(v))) return null;
  const out = emptyItems();
  const names = new Set<string>();
  const leave = (name: string, why: string) => out.skipped.push({ what: `The Docker host ${name}`, why, page: "integrations" });
  for (const [key, raw] of entries.slice(0, MAX_ENTRIES)) {
    const v = raw as Record<string, unknown>;
    const name = dockerName(key, names);
    if ("socket" in v && !("host" in v)) {
      leave(name, "It's a socket on Homepage's machine, which CtrlCenter's container can't reach. Run a Docker socket proxy there and connect it as a Docker integration.");
      continue;
    }
    const host = text(v.host, 253);
    if (hasPlaceholder(v.host) || hasPlaceholder(v.port)) {
      leave(name, "Its address comes from one of Homepage's variables: connect it as a Docker integration by hand.");
      continue;
    }
    if (v.port === undefined || v.port === null || v.port === "") {
      leave(name, "It names no port: connect it as a Docker integration by hand, at the port Docker or its socket proxy listens on.");
      continue;
    }
    const port = Number(v.port);
    if (!/^[A-Za-z0-9.:\[\]_-]+$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) {
      leave(name, "Its host or port isn't one CtrlCenter can read.");
      continue;
    }
    // One reached with TLS won't answer as it comes, so it starts unpicked.
    const tls = "tls" in v;
    out.integrations.push({
      ref: "",
      type: "docker",
      name,
      url: `http://${host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}:${port}`,
      username: "",
      password: "",
      apiKey: "",
      ...(tls
        ? {
            held: true,
            note: "Homepage reached it with TLS certificates, which CtrlCenter's Docker integration doesn't use: point it at a socket proxy there instead, then tick it.",
          }
        : {}),
    });
  }
  // Said once, not on every row; Homepage may read Docker's own port rather
  // than a socket proxy (#914).
  const notes =
    out.integrations.length > 0
      ? ["Each host is read where Homepage read it, at its host and port: Docker's own API there, or a socket proxy that allows CONTAINERS=1."]
      : [];
  return { as: "Homepage Docker hosts", items: out, notes };
}

// A Docker host's name, Homepage's key for it, within an integration's 60
// characters (#914): cut in the middle, as long names often differ only at
// the end ("…-host-01", "…-host-02"), and numbered if it would still read the
// same as another.
function dockerName(key: string, taken: Set<string>): string {
  const max = 60;
  const full = text(key, Infinity);
  // Each cut keeps a character written as two (an emoji) whole.
  const base = full.length <= max ? full : `${wholeEnd(full.slice(0, 39)).trimEnd()}…${wholeStart(full.slice(-(max - 40))).trimStart()}`;
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${wholeEnd(base.slice(0, max - String(n).length - 1))} ${n}`;
  taken.add(name.toLowerCase());
  return name;
}
