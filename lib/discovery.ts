import { dashedSet } from "./icon-sets";
import { OWN_ICON } from "./icons";
import type { Integration } from "./schema";
import { SERVICE_META, serviceOfImage, type ServiceId } from "./services/ids";

// Services found on the admin's servers (#542): the TrueNAS app list, and
// Docker containers labelled for a dashboard (ctrlcenter.*, or Homepage's
// homepage.*) or routed by Traefik or Caddy, read through Portainer. Each
// becomes a FoundService for the admin's inbox on the Apps page, where it is
// added, edited then added, or ignored; nothing reaches a board until it is
// added. Plain functions, safe on the client: the reading is in
// lib/discovery-server.ts.

// The integrations that can say what runs on them, each once it's set up.
const SOURCE_TYPES = ["truenas", "portainer", "docker", "npm"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];
export const isDiscoverySource = (i: Integration): i is Integration & { type: SourceType } =>
  (SOURCE_TYPES as readonly string[]).includes(i.type) && i.enabled && i.url.trim() !== "";

export type FoundSource = "truenas" | "docker" | "npm";

// How a found service's address was found.
export type FoundVia = "label" | "traefik" | "caddy" | "npm" | "portal" | "port";

export type FoundService = {
  // Stays the same between readings, so an ignored one stays ignored:
  // "truenas:<integration>:<app>", "docker:<integration>:<environment>:<name>".
  key: string;
  source: FoundSource;
  // Where it was found, for its row: the integration, and for Docker its
  // environment ("Portainer (local)").
  from: string;
  name: string;
  subtitle: string;
  url: string;
  // Where it answers without the proxy in front of it, when its address is
  // a proxy's (#653): what an integration for it is pointed at, past the
  // proxy's own sign-in or access list.
  direct?: string;
  // The machine it runs on, by the host its integration reaches it at,
  // when known: two services of one name are one only where they share a
  // host (#658).
  machine?: string;
  // A dashboard-icons slug or an address, or "" for none.
  icon: string;
  // The group its labels name, or "".
  group: string;
  via: FoundVia;
  // The integration its image is (#543), offered when none is set up for
  // it yet; null for one CtrlCenter has none for.
  integration: ServiceId | null;
  // The check suggested for it: HTTP on its address, or, for a port no web
  // page was named on, whether the port answers.
  // `signIn`: behind a proxy's access list, where a sign-in page's 401 or
  // 403 means it's up (#653).
  check: { type: "http"; signIn?: true } | { type: "tcp"; port: number };
};

// One server read for services: a TrueNAS or a Portainer, and why it
// couldn't be read, when it couldn't.
export type DiscoverySource = {
  integration: string;
  name: string;
  type: SourceType;
  error?: string;
};

const NAME_MAX = 80;
const SUBTITLE_MAX = 120;
const GROUP_MAX = 60;

const clip = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

// "home-assistant" → "Home Assistant". A TrueNAS app's compose project is
// "ix-<app>", which is no part of its name.
export function prettyName(raw: string): string {
  const words = raw
    .trim()
    .replace(/^ix-/, "")
    .split(/[-_.\s]+/)
    .filter(Boolean);
  return words
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ")
    .slice(0, NAME_MAX);
}

// An http(s) address as it is stored: a bare "/" path dropped.
function httpAddress(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const s = u.toString();
  return u.pathname === "/" && !u.search && !u.hash ? s.replace(/\/$/, "") : s;
}

// A machine's address, as a host in a URL: an IPv6 address bracketed.
const urlHost = (host: string): string => (host.includes(":") && !host.startsWith("[") ? `[${host}]` : host);

// Hosts that stand for "this machine" in a published address: the machine's
// own address goes in their place, as a browser elsewhere can't reach them.
const ANY_HOST = new Set(["0.0.0.0", "[::]", "localhost", "127.0.0.1", "[::1]"]);

// A web portal's address (TrueNAS lists "Web UI": "http://0.0.0.0:30013/"),
// on the machine's own address.
export function portalAddress(portal: string, machineHost: string): string | null {
  let u: URL;
  try {
    u = new URL(portal.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (ANY_HOST.has(u.hostname) && machineHost) u.hostname = urlHost(machineHost);
  return httpAddress(u.toString());
}

export const portAddress = (machineHost: string, port: number): string => `http://${urlHost(machineHost)}:${port}`;

// The address a Traefik router gives a container: its rule's first Host,
// and PathPrefix when it has one. https unless the router is only on an
// entrypoint named for plain http ("web", "http").
export function traefikAddress(labels: Record<string, string>): string | null {
  if (labels["traefik.enable"]?.trim().toLowerCase() === "false") return null;
  const routers = new Map<string, { rule?: string; tls?: boolean; entrypoints?: string }>();
  for (const [k, v] of Object.entries(labels)) {
    const m = /^traefik\.http\.routers\.([^.]+)\.(rule|tls|tls\.certresolver|entrypoints)$/.exec(k);
    if (!m) continue;
    const r = routers.get(m[1]) ?? {};
    if (m[2] === "rule") r.rule = v;
    else if (m[2] === "entrypoints") r.entrypoints = v;
    else if (m[2] === "tls.certresolver" || v.trim().toLowerCase() === "true") r.tls = true;
    routers.set(m[1], r);
  }
  const candidates = [...routers.values()]
    .map((r) => ({ ...r, host: r.rule ? /Host\(\s*`([^`]+)`/.exec(r.rule)?.[1] : undefined }))
    .filter((r): r is typeof r & { host: string } => Boolean(r.host));
  if (candidates.length === 0) return null;
  // A router with TLS first: the other is often the one that redirects to it.
  const r = candidates.find((c) => c.tls) ?? candidates[0];
  const entrypoints = (r.entrypoints ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const plain = !r.tls && entrypoints.length > 0 && entrypoints.every((e) => e === "web" || e === "http");
  const path = r.rule ? /PathPrefix\(\s*`([^`]+)`/.exec(r.rule)?.[1] : undefined;
  return httpAddress(`${plain ? "http" : "https"}://${r.host}${path && path.startsWith("/") ? path : ""}`);
}

// The address caddy-docker-proxy serves a container on: its `caddy` (or
// `caddy_0`, …) label's first site address. Ones that aren't a site (a
// snippet, a placeholder, a bare port, a wildcard) are passed over.
export function caddyAddress(labels: Record<string, string>): string | null {
  const keys = Object.keys(labels)
    .filter((k) => /^caddy(_\d+)?$/.test(k))
    .sort();
  for (const k of keys) {
    const first = labels[k].trim().split(/[\s,]+/)[0] ?? "";
    if (!first || /[{}*()]/.test(first) || first.startsWith(":")) continue;
    const address = httpAddress(/^https?:\/\//i.test(first) ? first : `https://${first}`);
    if (address) return address;
  }
  return null;
}

// --- Icons ---

// The dashboard-icons set by name and alias, squashed ("Home Assistant",
// "home-assistant" and "homeassistant" are one), built from its
// metadata.json, without the few this server doesn't serve (REFUSED_ICONS).
// Then the other sets' (#1418, lib/icon-sets.ts): selfh.st's the same way,
// for what the first doesn't have, and every one of either by its whole name
// ("sh-plex", "mdi-printer"), which a squashed one, without its dash, is
// never taken for.
export type IconIndex = Map<string, string>;
export type OtherSets = { selfhst?: Iterable<string>; mdi?: Iterable<string> };

const squash = (v: string): string => v.toLowerCase().replace(/[^a-z0-9]/g, "");

// Whether an alias is another form of the icon's own name: the name with
// more ("surfshark-vpn", "cachyos" for cachyos-linux), or its initials ("pbs"
// for proxmox-backup-server). Most of the set's aliases describe what the
// thing is instead ("cloud" for Alibaba Cloud, "NAS" for TerraMaster's TOS,
// "wiki", "calendar", "monitor"), and those named an app called Cloud, from
// cloud.home.lan, after another brand (#759): a letter tile is better.
export function namesItself(slug: string, alias: string): boolean {
  const a = squash(alias);
  const words = slug.split("-").filter(Boolean);
  const first = squash(words[0] ?? "");
  if (a.startsWith(squash(slug))) return true;
  if (first.length >= 3 && a.startsWith(first)) return true;
  return words.length >= 2 && a === words.map((w) => w[0]).join("");
}

export function iconIndexOf(metadata: unknown, refused: ReadonlySet<string> = new Set(), others: OtherSets = {}): IconIndex {
  const index: IconIndex = new Map();
  if (!metadata || typeof metadata !== "object") return index;
  const entries = Object.entries(metadata as Record<string, unknown>).filter(([slug]) => !refused.has(slug));
  for (const [slug] of entries) index.set(squash(slug), slug);
  for (const [slug, entry] of entries) {
    const aliases = (entry as { aliases?: unknown } | null)?.aliases;
    if (!Array.isArray(aliases)) continue;
    for (const a of aliases)
      if (typeof a === "string" && namesItself(slug, a) && !index.has(squash(a))) index.set(squash(a), slug);
  }
  for (const name of others.mdi ?? []) index.set(`mdi-${name}`, `mdi-${name}`);
  for (const name of others.selfhst ?? []) {
    index.set(`sh-${name}`, `sh-${name}`);
    if (!/-(light|dark)$/.test(name) && !index.has(squash(name))) index.set(squash(name), `sh-${name}`);
  }
  return index;
}

// Words that name a part of an app, not the app: "immich-server" is Immich,
// and "vaultwarden/server" is too.
const PART_SUFFIX = /-(server|web|app|frontend|backend|ui)$/;
const GENERIC = new Set(["server", "app", "web", "core", "ui"]);

// The names an image goes by: "ghcr.io/immich-app/immich-server:release"
// is immich-server, and so immich; "vaultwarden/server" is vaultwarden.
export function imageNames(image: string): string[] {
  const path = image.trim().toLowerCase().split("@")[0].replace(/:[^/]*$/, "");
  const parts = path.split("/").filter(Boolean);
  const last = parts[parts.length - 1];
  if (!last) return [];
  const out = [last];
  if (PART_SUFFIX.test(last)) out.push(last.replace(PART_SUFFIX, ""));
  if (GENERIC.has(last) && parts.length > 1) out.push(parts[parts.length - 2].replace(PART_SUFFIX, ""));
  return out;
}

// The first of the names the icon set has an icon for, or "".
// CtrlCenter's own isn't in the set, and is served from here (#1400).
export function guessIcon(names: string[], index: IconIndex | null): string {
  for (const n of names) {
    const name = squash(n);
    const hit = name === "ctrlcenter" ? OWN_ICON : index?.get(name);
    if (hit) return hit;
  }
  return "";
}

// An icon a label names, as CtrlCenter stores one: an address as it is, or a
// set's name for it: "sonarr.png" is sonarr, and Material's and selfh.st's
// ("mdi-nas", or "mdi:nas", and "sh-sonarr") are named the same way here
// (#1418), when the set has one, without the color Homepage can end one with ("mdi-nas-#f0d453").
// Simple Icons' ("si-sonarr") aren't here (lib/icon-sets.ts), so one is the
// same thing's icon in another set. An image in Homepage's own folder has no
// equivalent, and is left to the guess. Without the sets at hand (offline), a
// name they may have is kept as it is.
export function labelIcon(raw: string | undefined, icons: IconIndex | null): string {
  const v = raw?.trim() ?? "";
  if (/^https?:\/\//i.test(v)) return v;
  const slug = dashedSet(v).toLowerCase().replace(/\.(png|svg|webp)$/, "").replace(/-#[0-9a-f]{3,8}$/, "");
  if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug)) return "";
  const [, set, name] = /^(mdi|sh|si)-(.+)$/.exec(slug) ?? [];
  if (!set) return slug;
  if (!icons) return set === "si" ? "" : slug;
  if (set === "mdi") return icons.get(slug) ?? "";
  // Theirs writes "Node.js" nodedotjs.
  return icons.get(slug) ?? icons.get(squash(name)) ?? icons.get(squash(name.replaceAll("dot", ""))) ?? "";
}

// --- From what the sources list ---

// A Docker container as Portainer's Docker proxy lists it.
export type DockerListing = {
  name: string;
  image: string;
  labels: Record<string, string>;
  ports: { public: number; private: number; type: string }[];
};

// Where the container runs: the integration, its environment, and the
// address its published ports are reached at.
export type DockerPlace = { integration: string; from: string; environment: number; host: string };

// The first of the labels set: CtrlCenter's own, then Homepage's.
const label = (labels: Record<string, string>, field: string, ...aliases: string[]): string | undefined => {
  for (const prefix of ["ctrlcenter", "homepage"]) {
    for (const f of [field, ...aliases]) {
      const v = labels[`${prefix}.${f}`];
      if (typeof v === "string" && v.trim()) return v;
    }
  }
  return undefined;
};

// Ports whose page speaks https.
const HTTPS_PORTS = new Set([443, 8443, 9443]);

// The published port a container's page is likeliest on: the one its
// integration's page listens on (#543), else the first published over TCP.
function webPort(ports: DockerListing["ports"], kind: ServiceId | null): DockerListing["ports"][number] | undefined {
  const tcp = ports.filter((p) => p.public > 0 && p.type === "tcp");
  for (const port of (kind && SERVICE_META[kind].webPorts) || []) {
    const hit = tcp.find((p) => p.private === port);
    if (hit) return hit;
  }
  return tcp[0];
}

// A container found: one labelled for a dashboard, or routed by Traefik or
// Caddy, which makes it a web app, or running the image of a service
// CtrlCenter has an integration for, which has a page (#543). Other
// containers (databases, workers) are left alone, and so is one labelled
// ctrlcenter.enable=false.
export function foundFromContainer(c: DockerListing, place: DockerPlace, icons: IconIndex | null): FoundService | null {
  const labels = c.labels;
  if (labels["ctrlcenter.enable"]?.trim().toLowerCase() === "false") return null;
  const labelled = Boolean(label(labels, "name") || label(labels, "url", "href"));
  const traefik = traefikAddress(labels);
  const caddy = traefik ? null : caddyAddress(labels);
  const kind = serviceOfImage(c.image);
  const known = kind !== null && !SERVICE_META[kind].noWebUi;
  if (!labelled && !traefik && !caddy && !known) return null;

  const service = labels["com.docker.compose.service"]?.trim() || c.name;
  const labelUrl = label(labels, "url", "href");
  const fromLabel = labelUrl ? httpAddress(labelUrl) : null;
  const published = webPort(c.ports, kind);
  let url: string;
  let via: FoundVia;
  if (fromLabel) [url, via] = [fromLabel, "label"];
  else if (traefik) [url, via] = [traefik, "traefik"];
  else if (caddy) [url, via] = [caddy, "caddy"];
  else if (published && place.host) {
    url = portAddress(place.host, published.public);
    if (HTTPS_PORTS.has(published.private)) url = url.replace(/^http:/, "https:");
    via = "port";
  } else return null;

  const name = clip(label(labels, "name"), NAME_MAX) || prettyName(service);
  const project = labels["com.docker.compose.project"]?.trim();
  const id = project ? `${project}/${service}` : c.name;
  return {
    key: `docker:${place.integration}:${place.environment}:${id}`,
    source: "docker",
    from: place.from,
    name,
    subtitle: clip(label(labels, "description"), SUBTITLE_MAX),
    url,
    ...(place.host ? { machine: place.host } : {}),
    icon: labelIcon(label(labels, "icon"), icons) || guessIcon([name, service, ...imageNames(c.image)], icons),
    group: clip(label(labels, "group"), GROUP_MAX),
    via,
    integration: kind,
    check: { type: "http" },
  };
}

// An app as the TrueNAS app list gives it: its name, its catalog entry's
// title, name and icon, its web portals, the ports it publishes, and its
// images.
export type TruenasListing = {
  name: string;
  title: string;
  catalog: string;
  icon: string;
  portals: [string, string][];
  ports: number[];
  images: string[];
};

export type TruenasPlace = { integration: string; from: string; host: string };

// An app found on TrueNAS: at its web portal ("Web UI" first), else at the
// first port it publishes, checked by whether that answers, as nothing says
// a web page is there. One with neither is no service to add.
export function foundFromTruenasApp(a: TruenasListing, place: TruenasPlace, icons: IconIndex | null): FoundService | null {
  const portals = [...a.portals].sort(([x], [y]) => Number(y === "Web UI") - Number(x === "Web UI"));
  let url: string | null = null;
  let via: FoundVia = "portal";
  let check: FoundService["check"] = { type: "http" };
  for (const [, address] of portals) {
    url = portalAddress(address, place.host);
    if (url) break;
  }
  if (!url && a.ports.length > 0 && place.host) {
    url = portAddress(place.host, a.ports[0]);
    via = "port";
    check = { type: "tcp", port: a.ports[0] };
  }
  if (!url) return null;
  // The catalog's title, when the app is the catalog's under its own name
  // ("jellyfin" is "Jellyfin"); one the admin named is said as they named it.
  const titled = a.title && (squash(a.title) === squash(a.name) || a.name === a.catalog);
  const name = titled ? a.title.slice(0, NAME_MAX) : prettyName(a.name);
  const guessed = guessIcon([a.name, a.catalog, a.title, ...a.images.flatMap(imageNames)], icons);
  const kind = [a.catalog, ...a.images].map(serviceOfImage).find(Boolean) ?? null;
  return {
    key: `truenas:${place.integration}:${a.name}`,
    source: "truenas",
    from: place.from,
    name,
    subtitle: "",
    url,
    ...(place.host ? { machine: place.host } : {}),
    icon: guessed || (/^https:\/\//i.test(a.icon) ? a.icon : ""),
    group: "",
    via,
    integration: kind,
    check,
  };
}

// --- Against what's there already ---

// An address as compared: host, port (the scheme's own when none is given)
// and path, so http://nas:80 and http://NAS/ are one.
export function addressKey(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  const port = u.port || (u.protocol === "https:" ? "443" : "80");
  return `${u.hostname.toLowerCase()}:${port}${u.pathname.replace(/\/+$/, "")}`;
}

const nameKey = (name: string) => name.trim().toLowerCase();

const hostOfAddress = (url: string): string | null => {
  try {
    return new URL(url.trim()).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    return null;
  }
};

// An app checked at an address of its own (#1406) answers there too.
type Comparable = { name: string; url: string; direct?: string; checkUrl?: string; machine?: string };

// Whether an app already stands for the service: the same address, or the
// same name on the same host (#658), so a Jellyfin on a second TrueNAS, or
// a Plex found on a machine other than the app named Plex, is still
// offered. The hosts are its address's, the one it answers at past a
// proxy, and the machine it runs on.
// One found behind a proxy (#653) is added too when an app has the address
// it answers at past the proxy: one added before the proxy was connected.
export function isAdded(f: Comparable, apps: Comparable[]): boolean {
  const keys = (x: Comparable) =>
    [x.url, x.direct, x.checkUrl].flatMap((u) => (u ? [addressKey(u)] : [])).filter((k): k is string => k !== null);
  const hosts = (x: Comparable) =>
    [...[x.url, x.direct, x.checkUrl].flatMap((u) => (u ? [hostOfAddress(u)] : [])), x.machine?.toLowerCase()].filter(
      (h): h is string => Boolean(h)
    );
  const mine = keys(f);
  const myHosts = hosts(f);
  const name = nameKey(f.name);
  return apps.some(
    (a) => keys(a).some((k) => mine.includes(k)) || (nameKey(a.name) === name && hosts(a).some((h) => myHosts.includes(h)))
  );
}

// The services an integration is offered for (#543), by key: each whose
// image CtrlCenter has an integration for, unless one of that type is set up
// at its address. One set up at another address (an IP where the service
// was found by its name) counts against the services of its type found at
// none, so the one Sonarr found and the one connected are taken to be the
// same; a second Sonarr found is offered.
export function integrationOffers(
  found: Pick<FoundService, "key" | "url" | "direct" | "integration">[],
  integrations: { type: string; url: string }[]
): Set<string> {
  const origin = (url: string) => addressKey(url)?.replace(/\/.*$/, "") ?? null;
  // At the service's address, or at the one it answers at past a proxy.
  const at = (i: { url: string }, f: { url: string; direct?: string }) =>
    origin(i.url) !== null && [f.url, f.direct].some((u) => u !== undefined && origin(u) === origin(i.url));
  const offered = new Set<string>();
  for (const type of new Set(found.map((f) => f.integration).filter((t): t is ServiceId => Boolean(t)))) {
    const mine = found.filter((f) => f.integration === type);
    const set = integrations.filter((i) => i.type === type);
    const unmatched = mine.filter((f) => !set.some((i) => at(i, f)));
    const elsewhere = set.filter((i) => !mine.some((f) => at(i, f)));
    if (unmatched.length > elsewhere.length) for (const f of unmatched) offered.add(f.key);
  }
  return offered;
}

// The inbox's two lists (#542, #663): what isn't an app yet, or is one
// that could be connected (#543), split by whether the admin ignored it.
// The Apps page shows them; the Overview and the sidebar count `waiting`.
export function inboxOf<F extends Pick<FoundService, "key" | "name" | "url" | "direct" | "machine" | "integration">>(
  found: F[],
  apps: Comparable[],
  integrations: { type: string; url: string }[],
  ignored: ReadonlySet<string>
): { offers: Set<string>; waiting: F[]; ignored: F[] } {
  const offers = integrationOffers(found, integrations);
  const fresh = found.filter((f) => !isAdded(f, apps) || offers.has(f.key));
  return { offers, waiting: fresh.filter((f) => !ignored.has(f.key)), ignored: fresh.filter((f) => ignored.has(f.key)) };
}

// An app here has its name, at another address: this may be the same one, met
// by another way, or a second of it on another machine.
export const sharesName = (f: { name: string }, apps: { name: string }[]): boolean => apps.some((a) => nameKey(a.name) === nameKey(f.name));

// The lists as one, each service once: the first list to name an address,
// or a name on a host, keeps it, so a container's labels, which the admin
// wrote, beat TrueNAS's guess at the same app on the same machine.
export function mergeFound(lists: FoundService[][]): FoundService[] {
  const out: FoundService[] = [];
  const keys = new Set<string>();
  for (const f of lists.flat()) {
    if (keys.has(f.key) || isAdded(f, out)) continue;
    keys.add(f.key);
    out.push(f);
  }
  return out;
}

// What a row says of where its address came from.
export const VIA_WORDS: Record<FoundVia, string> = {
  label: "its label",
  traefik: "Traefik",
  caddy: "Caddy",
  npm: "Nginx Proxy Manager",
  portal: "its web portal",
  port: "a published port",
};

// --- Behind Nginx Proxy Manager (#653) ---

// A proxy host as discovery reads it: its domains, and where it forwards.
export type ProxyRoute = {
  integration: string;
  from: string;
  id: number;
  domains: string[];
  https: boolean;
  // Behind an access list of the proxy's own: a sign-in or an address rule.
  restricted: boolean;
  forwardScheme: "http" | "https";
  forwardHost: string;
  forwardPort: number;
};

// A route's own address: its first domain that isn't a wildcard.
export function routeAddress(r: ProxyRoute): string | null {
  const domain = r.domains.find((d) => !d.includes("*"));
  return domain ? httpAddress(`${r.https ? "https" : "http"}://${domain}`) : null;
}

// Where a route forwards, as an address.
export const routeTarget = (r: ProxyRoute): string | null =>
  httpAddress(`${r.forwardScheme}://${urlHost(r.forwardHost)}:${r.forwardPort}`);

// A service found at a port or a web portal, offered at the domain the proxy
// gives it instead; one whose labels or a Traefik or Caddy route named an
// address keeps that, as the admin wrote it.
export function behindProxy(f: FoundService, r: ProxyRoute): FoundService {
  if (f.via !== "port" && f.via !== "portal") return f;
  const url = routeAddress(r);
  if (!url) return f;
  return { ...f, url, direct: f.url, via: "npm", check: r.restricted ? { type: "http", signIn: true } : { type: "http" } };
}

// A proxy host that forwards to nothing found: a service of its own, named
// for its domain ("sonarr.home.lan" is Sonarr) or where it forwards.
export function foundFromRoute(r: ProxyRoute, icons: IconIndex | null): FoundService | null {
  const url = routeAddress(r);
  if (!url) return null;
  const label = new URL(url).hostname.split(".")[0];
  const target = r.forwardHost.includes(".") || /^[\d:[\]]+$/.test(r.forwardHost) ? "" : r.forwardHost;
  const direct = routeTarget(r);
  return {
    key: `npm:${r.integration}:${r.id}`,
    source: "npm",
    from: r.from,
    name: prettyName(label),
    subtitle: "",
    url,
    ...(direct ? { direct } : {}),
    icon: guessIcon([label, target].filter(Boolean), icons),
    group: "",
    via: "npm",
    integration: serviceOfImage(label) ?? (target ? serviceOfImage(target) : null),
    check: r.restricted ? { type: "http", signIn: true } : { type: "http" },
  };
}
