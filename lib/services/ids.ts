// The catalog of integration types (#212, #300): ids, labels and everything
// the admin form and the Monitor face need to know about a type, safe to
// import from client components (no clients, no credentials, no node-only
// code). The server half — snapshot, probe, detail — lives in ./registry.ts,
// keyed by the same ids.
//
// Adding a type: add its id and its SERVICE_META entry here, its client
// module, and its line in the registry; TypeScript walks you through the
// glance (components/monitor/glances.ts) and the detail body. Integrations
// themselves are instances (lib/schema/integrations.ts): any number of each
// type, each with its own id.

import { LITE_CATALOG, LITE_IDS, type LiteServiceId } from "./catalog";
import { sayRule } from "./catalog/schema";

// The full integrations: each its own client, glance and page. Those of a
// group (MONITOR_GROUPS) are listed in this order.
export const FULL_SERVICE_IDS = [
  "adguard",
  "npm",
  "unifi",
  "truenas",
  "portainer",
  "docker",
  "plex",
  "jellyfin",
  "tautulli",
  "seerr",
  "sonarr",
  "radarr",
  "qbittorrent",
  "gluetun",
] as const;
export type FullServiceId = (typeof FULL_SERVICE_IDS)[number];

// Every type: the full ones, then the lite ones (#755), each run from a
// data file (lib/services/catalog/) by one engine, with a tile and no page.
export const SERVICE_IDS = [...FULL_SERVICE_IDS, ...LITE_IDS] as const;
export type ServiceId = FullServiceId | LiteServiceId;
export { LITE_IDS, type LiteServiceId };

// A health condition an integration can send alerts about (#540): its id in
// the integration's `alertOn` list, and the switch's words. `after` makes it
// a condition about time: it alerts once it has lasted that many minutes,
// which the admin can change (the integration's `alertAfter`).
export type AlertCondition = {
  id: string;
  label: string;
  hint: string;
  after?: { label: string; minutes: number; min: number; max: number };
};

export type ServiceMeta = {
  label: string;
  // Run by the definitions engine (#755): a tile, and no page of its own.
  lite?: true;
  // Which credentials it signs in with: a WebUI login, an API key, or none
  // (a Docker socket proxy, #650, lets in whoever reaches it).
  credentials: "userPass" | "apiKey" | "none";
  // The admin form's copy.
  intro: string;
  urlLabel: string;
  placeholder: string;
  // Where to find the API key (API-key types), and what it's called when
  // it isn't an API key (Plex's token, #664).
  keyHint?: string;
  keyLabel?: string;
  // An API-key type that also takes the user the key belongs to, beside it
  // (TrueNAS's sign-in, #230): its field's hint.
  keyUserHint?: string;
  // What a sign-in's name is called, when it isn't a username (Nginx Proxy
  // Manager signs in by email), and a line under the sign-in.
  usernameLabel?: string;
  signInHint?: string;
  // Shown beside an http:// address, when sending the credentials over
  // plain http costs more than their privacy (TrueNAS, #560).
  httpWarning?: string;
  // The pre-3.0 environment variable for its secret. It still applies to the
  // integration whose id is the type's (the one a 2.x config migrated to).
  // A type added since 3.0 has none.
  legacyEnv?: string;
  // The key may be left blank: the service can answer without one. On a
  // sign-in type, the sign-in may be (a lite one on basic auth, #755).
  keyOptional?: boolean;
  // Its address is an API with no page of its own to open (Gluetun's control
  // server), so its page offers no "Open …" link.
  noWebUi?: boolean;
  // Runs in front of an integration of another type, which the admin picks
  // (the integration's `guards`): Gluetun and the qBittorrent behind it.
  guards?: ServiceId;
  // Has dashboard actions behind the allowActions opt-in (#201/#202/#203).
  actions?: boolean;
  // Offers "allow self-signed certificate" (HTTPS-only controllers).
  insecureTls?: boolean;
  // Takes the address its host's published ports are reached at, for
  // discovery (the integration's `portsHost`): its field's hint. Docker
  // (#650), whose proxy has no address of the host to give.
  portsHostHint?: string;
  // Offers a number of its devices that may be offline without it counting
  // as trouble (#723): Wi-Fi cameras and other gear that comes and goes.
  offlineAllowed?: boolean;
  // The Monitor face's cluster.
  group: (typeof MONITOR_GROUPS)[number];
  // What the service is, in a few words, under its name on its page (#508).
  tagline: string;
  // Its logo in the icon set (dashboard-icons slug).
  icon: string;
  // The images it runs from (#543), by the last part of their name, so any
  // publisher's counts ("lscr.io/linuxserver/sonarr", "ghcr.io/hotio/sonarr"
  // and "ghcr.io/home-operations/sonarr" are all sonarr), and the name of
  // its TrueNAS catalog app. A service found running one is offered this
  // integration, at its address.
  images: string[];
  // The ports its web page is on inside the container, first the likeliest:
  // which of a container's published ports to offer it at.
  webPorts?: number[];
  // How often the Monitor refreshes it while a page is open (#531): about as
  // often as its numbers move, and no more than it can comfortably answer.
  liveMs: number;
  // What it can send alerts about (#540), each a switch on the integration,
  // off until it's turned on. Read on the server by lib/integration-alerts.ts.
  alertConditions?: AlertCondition[];
};

// The integration a container image or a TrueNAS catalog app is (#543):
// "lscr.io/linuxserver/sonarr:latest" and "sonarr" are Sonarr's.
export function serviceOfImage(image: string): ServiceId | null {
  const name = image.trim().toLowerCase().split("@")[0].replace(/:[^/]*$/, "").split("/").pop() ?? "";
  if (!name) return null;
  return SERVICE_IDS.find((id) => SERVICE_META[id].images.includes(name)) ?? null;
}

// The Monitor face's clusters, in order: the infrastructure leads, media
// follows, and what fetches it comes last (#876). The documentation lists the
// integrations by them too.
export const MONITOR_GROUPS = ["Network", "Storage & Containers", "Media", "Downloads"] as const;

// The types of each group, as Connect a service lists them (#876): its full
// integrations, then its lite ones.
export function servicesByGroup(): { group: (typeof MONITOR_GROUPS)[number]; types: ServiceId[] }[] {
  return MONITOR_GROUPS.map((group) => ({ group, types: SERVICE_IDS.filter((t) => SERVICE_META[t].group === group) }));
}

// The id an integration's `guards` holds for "nothing", where leaving it
// out means the first integration of the guarded type.
export const GUARDS_NOTHING = false;

const FULL_META: Record<FullServiceId, ServiceMeta> = {
  qbittorrent: {
    label: "qBittorrent",
    credentials: "userPass",
    intro:
      "Transfer speeds and the active torrent list on its page. Turn on actions to pause, resume, and delete torrents.",
    urlLabel: "WebUI URL",
    placeholder: "http://192.168.1.10:8080",
    legacyEnv: "CTRLCENTER_QBITTORRENT_PASS",
    actions: true,
    group: "Downloads",
    tagline: "Downloads",
    icon: "qbittorrent",
    images: ["qbittorrent", "qbittorrent-nox"],
    webPorts: [8080],
    liveMs: 3_000,
    alertConditions: [
      {
        id: "stalled",
        label: "A download stalls",
        hint: "It gets no data for longer than the time below. Cleared when it moves again, finishes, or is paused or removed.",
        after: { label: "Stalled for (minutes)", minutes: 30, min: 5, max: 1440 },
      },
      {
        id: "errored",
        label: "A torrent errors",
        hint: "qBittorrent marks it errored, or its files are missing. Cleared when it's rechecked, resumed or removed.",
      },
    ],
  },
  sonarr: {
    label: "Sonarr",
    credentials: "apiKey",
    intro: "Download queue, missing episodes, and health warnings, read-only, on its page.",
    urlLabel: "URL",
    placeholder: "http://192.168.1.10:8989",
    keyHint: "Sonarr → Settings → General → API Key.",
    legacyEnv: "CTRLCENTER_SONARR_KEY",
    group: "Downloads",
    tagline: "TV series",
    icon: "sonarr",
    images: ["sonarr"],
    webPorts: [8989],
    liveMs: 30_000,
    alertConditions: [
      {
        id: "health",
        label: "A health check fails",
        hint: "Sonarr's own checks at error level, such as an indexer or a download client it can't reach. Cleared when Sonarr clears it.",
      },
    ],
  },
  radarr: {
    label: "Radarr",
    credentials: "apiKey",
    intro: "Download queue, missing movies, and health warnings, read-only, on its page.",
    urlLabel: "URL",
    placeholder: "http://192.168.1.10:7878",
    keyHint: "Radarr → Settings → General → API Key.",
    legacyEnv: "CTRLCENTER_RADARR_KEY",
    group: "Downloads",
    tagline: "Movies",
    icon: "radarr",
    images: ["radarr"],
    webPorts: [7878],
    liveMs: 30_000,
    alertConditions: [
      {
        id: "health",
        label: "A health check fails",
        hint: "Radarr's own checks at error level, such as an indexer or a download client it can't reach. Cleared when Radarr clears it.",
      },
    ],
  },
  adguard: {
    label: "AdGuard Home",
    credentials: "userPass",
    intro: "DNS query volume, blocked share, and protection status, read-only, on its page.",
    urlLabel: "URL",
    placeholder: "http://192.168.1.10:3000",
    legacyEnv: "CTRLCENTER_ADGUARD_PASS",
    group: "Network",
    tagline: "DNS filtering",
    icon: "adguard-home",
    images: ["adguardhome", "adguard-home"],
    // Its page, once set up, and the setup page before that.
    webPorts: [80, 3000],
    liveMs: 10_000,
  },
  npm: {
    label: "Nginx Proxy Manager",
    credentials: "userPass",
    intro:
      "Proxy hosts and their certificates, read-only, on its page; and discovery offers the services it finds at the domains Nginx Proxy Manager gives them.",
    urlLabel: "URL",
    placeholder: "http://192.168.1.10:81",
    usernameLabel: "Email",
    signInHint:
      "An NPM user without two-factor authentication. One that can only view proxy hosts and certificates is enough (Users → Permissions in NPM), with Visibility set to All Items, or it sees only the hosts it made.",
    group: "Network",
    tagline: "Reverse proxy",
    icon: "nginx-proxy-manager",
    images: ["nginx-proxy-manager"],
    webPorts: [81],
    liveMs: 60_000,
  },
  plex: {
    label: "Plex",
    credentials: "apiKey",
    intro:
      "Who's watching and whether the server is transcoding, then the libraries, what was added lately, the version and whether an update is waiting on its page. Read-only. Connect Plex Media Server itself, at its own address.",
    urlLabel: "URL",
    placeholder: "http://192.168.1.10:32400",
    keyLabel: "Plex token",
    keyHint:
      "Signed in to Plex Web as the server's owner, open any item's ⋯ → Get Info → View XML: the address ends in X-Plex-Token=…, which is the token.",
    group: "Media",
    tagline: "Media server",
    icon: "plex",
    images: ["plex", "pms-docker"],
    webPorts: [32400],
    liveMs: 5_000,
  },
  tautulli: {
    label: "Tautulli",
    credentials: "apiKey",
    intro:
      "Active Plex streams — who's watching, progress, and transcodes — read-only, on its page.",
    urlLabel: "URL",
    placeholder: "http://192.168.1.10:8181",
    keyHint: "Tautulli → Settings → Web Interface → API Key.",
    legacyEnv: "CTRLCENTER_TAUTULLI_KEY",
    group: "Media",
    tagline: "Plex activity",
    // None: dashboard-icons dropped Tautulli's (#614), so its letter shows.
    icon: "",
    images: ["tautulli"],
    webPorts: [8181],
    liveMs: 5_000,
  },
  jellyfin: {
    label: "Jellyfin",
    credentials: "apiKey",
    intro:
      "Who's watching and whether the server is transcoding, then the libraries, what was added lately, the version and failed scheduled tasks on its page. Read-only.",
    urlLabel: "URL",
    placeholder: "http://192.168.1.10:8096",
    keyHint: "Jellyfin → Dashboard → API Keys → add one, named CtrlCenter.",
    group: "Media",
    tagline: "Media server",
    icon: "jellyfin",
    images: ["jellyfin"],
    webPorts: [8096],
    liveMs: 5_000,
  },
  seerr: {
    label: "Seerr",
    credentials: "apiKey",
    intro:
      "Pending requests and their status on its page. Turn on actions to approve or deny requests. Seerr is the merged successor to Overseerr and Jellyseerr.",
    urlLabel: "URL",
    placeholder: "http://192.168.1.10:5055",
    keyHint: "Seerr → Settings → General → API Key.",
    legacyEnv: "CTRLCENTER_SEERR_KEY",
    actions: true,
    group: "Media",
    tagline: "Media requests",
    icon: "seerr",
    images: ["seerr", "overseerr", "jellyseerr"],
    webPorts: [5055],
    liveMs: 30_000,
  },
  portainer: {
    label: "Portainer",
    credentials: "apiKey",
    intro:
      "Container states across every environment on its page. Turn on actions to start, stop, and restart containers and view their logs.",
    urlLabel: "URL",
    placeholder: "https://192.168.1.10:9443",
    keyHint: "Portainer → My account → Access tokens → Add access token.",
    legacyEnv: "CTRLCENTER_PORTAINER_KEY",
    actions: true,
    group: "Storage & Containers",
    tagline: "Containers",
    icon: "portainer",
    images: ["portainer", "portainer-ce", "portainer-ee"],
    webPorts: [9443, 9000],
    liveMs: 15_000,
    alertConditions: [
      {
        id: "container",
        label: "A container stops or turns unhealthy",
        hint: "One that was running stops with an error, or one fails its health check. Cleared when it's running and healthy again. One that finishes or is stopped cleanly says nothing. Portainer counts its containers every few minutes, so this can follow a little behind.",
      },
    ],
  },
  docker: {
    label: "Docker",
    credentials: "none",
    intro:
      "A Docker host's containers, through a socket proxy: what's running, stopped or unhealthy on its page, and discovery offers the services they run. Turn on actions to start, stop and restart containers and read their logs. For a host Portainer doesn't manage.",
    urlLabel: "Socket proxy URL",
    placeholder: "http://192.168.1.10:2375",
    signInHint:
      "A socket proxy such as linuxserver/socket-proxy with CONTAINERS=1. For actions, also ALLOW_START=1, ALLOW_STOP=1 and ALLOW_RESTARTS=1. Never POST=1: it lets anything that reaches the proxy create a container, and so run as root on the host.",
    portsHostHint:
      "Where a browser reaches this host's published ports, such as 192.168.1.10, for the services discovery finds there. Left blank, the proxy's own address, unless that's a container's name.",
    noWebUi: true,
    actions: true,
    group: "Storage & Containers",
    tagline: "Containers",
    icon: "docker",
    // Docker isn't a container.
    images: [],
    liveMs: 15_000,
    alertConditions: [
      {
        id: "container",
        label: "A container stops or turns unhealthy",
        hint: "One that was running stops with an error, or one fails its health check. Cleared when it's running and healthy again. One that finishes or is stopped cleanly says nothing.",
      },
    ],
  },
  truenas: {
    label: "TrueNAS",
    credentials: "apiKey",
    intro: "Pool health, capacity, and active alerts, read-only, on its page.",
    urlLabel: "URL",
    placeholder: "https://192.168.1.10",
    keyHint: "In TrueNAS, open your user menu (top right) → My API Keys → Add.",
    keyUserHint:
      "The TrueNAS user the key belongs to: the one signed in when it was added, such as truenas_admin. TrueNAS 25.04 and later sign a key in with its user, and TrueNAS 28 will need it. Test connection names it.",
    httpWarning:
      "Plain http: TrueNAS 25.04 and later revoke an API key the first time it arrives over http, and it stays unusable until you reset it in TrueNAS. Use the https address.",
    legacyEnv: "CTRLCENTER_TRUENAS_KEY",
    group: "Storage & Containers",
    tagline: "Storage",
    icon: "truenas",
    // TrueNAS isn't a container.
    images: [],
    liveMs: 30_000,
    alertConditions: [
      {
        id: "pool",
        label: "A pool isn't healthy",
        hint: "Degraded, faulted or offline. Cleared when it's healthy again.",
      },
      {
        id: "alert",
        label: "TrueNAS raises an alert",
        hint: "Its own alerts at warning or above, such as a failing disk or a degraded pool. Cleared when TrueNAS clears it.",
      },
      {
        id: "app",
        label: "An app stops or crashes",
        hint: "Cleared when it's running again.",
      },
    ],
  },
  unifi: {
    label: "UniFi",
    credentials: "userPass",
    intro:
      "Internet/WAN status, connected client count, and device health, read-only, on its page.",
    urlLabel: "Controller URL",
    placeholder: "https://192.168.1.1",
    legacyEnv: "CTRLCENTER_UNIFI_PASS",
    insecureTls: true,
    offlineAllowed: true,
    group: "Network",
    tagline: "Network",
    icon: "unifi",
    images: ["unifi", "unifi-controller", "unifi-network-application"],
    webPorts: [8443],
    liveMs: 10_000,
    alertConditions: [
      {
        id: "device",
        label: "A device goes offline",
        hint: "An access point, switch, gateway or other adopted device that was connected drops off. Cleared when it's back.",
      },
    ],
  },
  gluetun: {
    label: "Gluetun",
    credentials: "apiKey",
    intro:
      "The VPN tunnel's status, where it comes out and the port it forwards, read-only, on its page. Beside a qBittorrent it stands guard: it says when torrents move while the tunnel is down, or from an address that isn't the VPN's.",
    urlLabel: "Control server URL",
    placeholder: "http://192.168.1.10:8000",
    keyHint:
      'An apikey role in Gluetun\'s auth config (/gluetun/auth/config.toml) with the routes "GET /v1/vpn/status", "GET /v1/publicip/ip" and "GET /v1/portforward". Leave blank for a Gluetun that answers without one.',
    keyOptional: true,
    noWebUi: true,
    guards: "qbittorrent",
    // Beside the qBittorrent it guards.
    group: "Downloads",
    tagline: "VPN tunnel",
    icon: "gluetun",
    images: ["gluetun"],
    liveMs: 15_000,
    alertConditions: [
      {
        id: "tunnel",
        label: "The VPN tunnel goes down",
        hint: "Gluetun reports the VPN as stopped. Cleared when it's running again.",
      },
      {
        id: "leak",
        label: "qBittorrent isn't going through the VPN",
        hint: "The qBittorrent behind it moves data from an address that isn't the tunnel's, for longer than the time below. Needs qBittorrent 5.1 or later, which reports its own address. Cleared when the two match again.",
        after: { label: "For (minutes)", minutes: 5, min: 1, max: 120 },
      },
    ],
  },
};

// The id of a lite type's one alert condition: any of its health rules
// (#755).
export const LITE_HEALTH_CONDITION = "health";

// A lite type's facts, from its definition. What it can alert about, beyond
// being unreachable, is its health rules, as one switch.
function liteMeta(id: LiteServiceId): ServiceMeta {
  const d = LITE_CATALOG[id];
  const meta: ServiceMeta = {
    label: d.label,
    lite: true,
    credentials: d.credentials,
    intro: d.intro,
    urlLabel: d.urlLabel,
    placeholder: d.placeholder,
    keyHint: d.keyHint,
    keyLabel: d.keyLabel,
    usernameLabel: d.usernameLabel,
    signInHint: d.signInHint,
    // Basic auth is sent only with a username, so a sign-in may be left blank.
    keyOptional: d.keyOptional || d.auth.type === "basic" || undefined,
    insecureTls: d.selfSignedTls,
    group: d.group,
    tagline: d.tagline,
    icon: d.icon,
    images: d.images,
    webPorts: d.webPorts,
    liveMs: d.liveMs,
  };
  if (d.health.length > 0) {
    meta.alertConditions = [
      {
        id: LITE_HEALTH_CONDITION,
        label: `${d.label} reports a problem`,
        hint: `${d.health.map((h) => sayRule(h.says, null)).join("; ")}. Cleared when it no longer does.`,
      },
    ];
  }
  // Leave out what the definition doesn't set, as a hand-written entry would.
  for (const key of Object.keys(meta) as (keyof ServiceMeta)[]) if (meta[key] === undefined) delete meta[key];
  return meta;
}

export const SERVICE_META: Record<ServiceId, ServiceMeta> = {
  ...FULL_META,
  ...(Object.fromEntries(LITE_IDS.map((id) => [id, liteMeta(id)])) as Record<LiteServiceId, ServiceMeta>),
};

export function isLiteType(type: ServiceId): type is LiteServiceId {
  return SERVICE_META[type].lite === true;
}

// The integration one stands guard over (SERVICE_META's `guards`): the one
// its `guards` names when that is of the guarded type, the first of that type
// when it names none, and none when it says so (`guards: false`) or its own
// type guards nothing.
export function guardedBy<T extends { id: string; type: ServiceId }>(
  guard: { type: ServiceId; guards?: string | false },
  integrations: readonly T[]
): T | null {
  const type = SERVICE_META[guard.type].guards;
  if (!type || guard.guards === GUARDS_NOTHING) return null;
  const candidates = integrations.filter((i) => i.type === type);
  return (typeof guard.guards === "string" ? candidates.find((i) => i.id === guard.guards) : candidates[0]) ?? null;
}

// The conditions an integration sends alerts about: those its `alertOn`
// names that its type has, in the type's order. None while it's off or has
// no address, as the Monitor then reads nothing from it.
export function alertConditionsOn(i: {
  type: ServiceId;
  enabled: boolean;
  url: string;
  alertOn?: readonly string[];
}): string[] {
  if (!i.enabled || i.url.trim() === "" || !i.alertOn?.length) return [];
  return (SERVICE_META[i.type].alertConditions ?? []).map((c) => c.id).filter((id) => i.alertOn?.includes(id));
}

// How long one of an integration's conditions has to last before it alerts,
// in minutes: what the admin set, kept within the condition's limits, else
// the condition's own time. Zero for a condition that isn't about time.
export function alertAfterMinutes(i: { type: ServiceId; alertAfter?: Record<string, number> }, condition: string): number {
  const after = SERVICE_META[i.type].alertConditions?.find((c) => c.id === condition)?.after;
  if (!after) return 0;
  const set = i.alertAfter?.[condition];
  return typeof set === "number" && Number.isFinite(set) ? Math.min(after.max, Math.max(after.min, Math.round(set))) : after.minutes;
}

export const SERVICE_LABELS = Object.fromEntries(
  SERVICE_IDS.map((id) => [id, SERVICE_META[id].label])
) as Record<ServiceId, string>;

// What the admin and the Monitor call each integration: its own name, else
// its type's label, numbered when several share it ("Sonarr 2").
export function integrationLabels(
  integrations: readonly { id: string; type: ServiceId; name: string }[]
): Record<string, string> {
  const base = integrations.map((i) => i.name.trim() || SERVICE_LABELS[i.type]);
  const seen = new Map<string, number>();
  const out: Record<string, string> = {};
  integrations.forEach((i, idx) => {
    const n = (seen.get(base[idx]) ?? 0) + 1;
    seen.set(base[idx], n);
    out[i.id] = n === 1 ? base[idx] : `${base[idx]} ${n}`;
  });
  return out;
}
