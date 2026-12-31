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
import { sayAny } from "./catalog/schema";

// The full integrations: each its own client, glance and page. Those of a
// group (MONITOR_GROUPS) are listed in this order.
export const FULL_SERVICE_IDS = [
  "adguard",
  "npm",
  "unifi",
  "truenas",
  "unraid",
  "proxmox",
  "portainer",
  "docker",
  "homeassistant",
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
// data file (lib/services/catalog/) by one engine.
export const SERVICE_IDS = [...FULL_SERVICE_IDS, ...LITE_IDS] as const;
export type ServiceId = FullServiceId | LiteServiceId;
export { LITE_IDS, type LiteServiceId };

// The media servers whose board tile, set to Members, names what's playing
// (#1165), the lighter ones whose definition says how among them (#1177);
// any other type's members see its public view.
export const PLAYING_IDS: readonly ServiceId[] = ["plex", "jellyfin", "tautulli", ...LITE_IDS.filter((id) => LITE_CATALOG[id].playing)];

// The kinds whose card has a power cut said under a wall screen's clock
// (#1419).
export const CUT_IDS: readonly ServiceId[] = LITE_IDS.filter((id) => LITE_CATALOG[id].health.some((h) => h.each?.wall));

// The kinds whose card can be a list (#1232): what's playing, what's coming
// up, or the machines, disks and containers its page lists.
export const LISTING_IDS: readonly ServiceId[] = [...PLAYING_IDS, "sonarr", "radarr", "proxmox", "unraid", "docker", "portainer"];

// A health condition an integration can send alerts about (#540): its id in
// the integration's `alertOn` list, and the switch's words. `after` makes it
// a condition about time: it alerts once it has lasted that many minutes,
// which the admin can change (the integration's `alertAfter`). `over` makes
// it one about a count: it alerts once there are more than that many, which
// the admin can change too (`alertOver`, #1443).
export type AlertCondition = {
  id: string;
  label: string;
  hint: string;
  after?: { label: string; minutes: number; min: number; max: number };
  over?: { label: string; count: number; min: number; max: number };
};

export type ServiceMeta = {
  label: string;
  // Run by the definitions engine (#755), its page made from its definition.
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
  // (TrueNAS's sign-in, #230): its field's hint. What that field is called
  // and its example, where they aren't TrueNAS's (Proxmox VE's token ID,
  // #651).
  keyUserHint?: string;
  keyUserLabel?: string;
  keyUserPlaceholder?: string;
  // That field before the key, where the service shows them that way.
  keyUserFirst?: true;
  // What a sign-in's name is called, when it isn't a username (Nginx Proxy
  // Manager signs in by email), and a line under the sign-in.
  usernameLabel?: string;
  signInHint?: string;
  // What its password is called, when it isn't the one people sign in to it
  // with (FreshRSS's API password).
  passwordLabel?: string;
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
  // What the service must allow for them, said beside the switch that
  // turns them on (Unraid's key, #1133).
  actionsHint?: string;
  // A key it turned down isn't sent again until it changes, as each one
  // sent is another failed sign-in that can get CtrlCenter banned (Home
  // Assistant, #651): its page says so, rather than that it tries again.
  asksOnce?: true;
  // Offers "allow self-signed certificate" (HTTPS-only controllers), and
  // that switch's hint where it isn't the shared one: Proxmox VE makes its
  // own certificate, so it's usually on (#651's try-out).
  insecureTls?: boolean;
  insecureTlsHint?: string;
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

// What the admin calls its credential, as its field's label does: a
// password, a token (Plex's, Home Assistant's), or a key.
export function credentialWord(type: ServiceId): "key" | "token" | "password" {
  const m = SERVICE_META[type];
  if (m.credentials !== "apiKey") return "password";
  const label = m.keyLabel ?? "";
  return /password/i.test(label) ? "password" : /token/i.test(label) ? "token" : "key";
}

// The integration a container image or a TrueNAS catalog app is (#543):
// "lscr.io/linuxserver/sonarr:latest" and "sonarr" are Sonarr's. One whose
// name alone says little goes by whose it is too ("gotify/server").
export function serviceOfImage(image: string): ServiceId | null {
  const parts = image.trim().toLowerCase().split("@")[0].replace(/:[^/]*$/, "").split("/");
  const name = parts[parts.length - 1];
  if (!name) return null;
  return SERVICE_IDS.find((id) => SERVICE_META[id].images.some((i) => i === name || i === parts.slice(-2).join("/"))) ?? null;
}

// The Monitor face's clusters, in order: the infrastructure leads, the
// home it runs (#651) and media follow, then what fetches it (#876), and
// last what a home runs for its own life, its recipes (#1116). The
// documentation lists the integrations by them too.
export const MONITOR_GROUPS = ["Network", "Storage & Containers", "Smart home", "Media", "Downloads", "Household"] as const;

// The types of each group, as Connect a service lists them (#876): its full
// integrations, then its lite ones, each by name (#1159), so one added
// later doesn't land at the end.
export function servicesByGroup(): { group: (typeof MONITOR_GROUPS)[number]; types: ServiceId[] }[] {
  const byName = (a: ServiceId, b: ServiceId) =>
    SERVICE_META[a].label.localeCompare(SERVICE_META[b].label, "en", { sensitivity: "base" });
  return MONITOR_GROUPS.map((group) => {
    const types = SERVICE_IDS.filter((t) => SERVICE_META[t].group === group);
    const full = types.filter((t) => !SERVICE_META[t].lite).sort(byName);
    const lite = types.filter((t) => SERVICE_META[t].lite).sort(byName);
    return { group, types: [...full, ...lite] };
  });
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
        hint: "It gets no data for longer than the time you set. Cleared when it moves again, finishes, or is paused or removed.",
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
      {
        id: "stuck",
        label: "A download gets stuck",
        hint: "It failed, or Sonarr can't import it, and it stays that way in the queue for longer than the time you set. One that's stuck already when you turn this on waits as long too. Cleared when it's put right or leaves the queue.",
        after: { label: "Stuck for (minutes)", minutes: 15, min: 5, max: 1440 },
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
      {
        id: "stuck",
        label: "A download gets stuck",
        hint: "It failed, or Radarr can't import it, and it stays that way in the queue for longer than the time you set. One that's stuck already when you turn this on waits as long too. Cleared when it's put right or leaves the queue.",
        after: { label: "Stuck for (minutes)", minutes: 15, min: 5, max: 1440 },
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
    alertConditions: [
      {
        id: "protection",
        label: "Protection is off",
        hint: "It has been off for longer than the time you set, so nothing is being blocked. A pause shorter than that sends nothing. Cleared when it's on again.",
        after: { label: "Off for (minutes)", minutes: 10, min: 1, max: 1440 },
      },
    ],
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
    alertConditions: [
      {
        id: "certificate",
        label: "A certificate is about to expire",
        hint: "Within 14 days of its end, and again once it has expired. Cleared when it's renewed.",
      },
    ],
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
    alertConditions: [
      {
        id: "update",
        label: "An update is waiting",
        hint: "Plex says a newer version is out, once for each. It needs the token of the server's owner. Cleared when Plex is up to date.",
      },
    ],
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
    icon: "tautulli",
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
    alertConditions: [
      {
        id: "task",
        label: "A scheduled task fails",
        hint: "Such as a library scan or a backup. Cleared when it next finishes without errors.",
      },
    ],
  },
  seerr: {
    label: "Seerr",
    credentials: "apiKey",
    intro:
      "Pending requests and their status on its page. Turn on actions to approve or decline requests, and to choose the server and quality profile each goes to. Seerr is the merged successor to Overseerr and Jellyseerr.",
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
    alertConditions: [
      {
        id: "waiting",
        label: "Requests pile up",
        hint: "More of them are waiting for approval than the number you set. Cleared when they're back to it, or under.",
        over: { label: "More than (requests)", count: 5, min: 0, max: 500 },
      },
    ],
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
        label: "A container stops, turns unhealthy or keeps restarting",
        hint: "One that was running stops with an error, one fails its health check, or Docker keeps starting one again. Cleared when it's running and healthy again. One that finishes, is stopped cleanly or is restarted once says nothing. Portainer counts its containers every few minutes, so this can follow a little behind, and one that runs for a while before each restart is found once its environment is opened.",
      },
    ],
  },
  docker: {
    label: "Docker",
    credentials: "none",
    intro:
      "A Docker host's containers, through a socket proxy: what's running, stopped, unhealthy or restarting over and over on its page, and discovery offers the services they run. Turn on actions to start, stop and restart containers and read their logs. For a host Portainer doesn't manage.",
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
    // The whale in Docker's blue (#914): the set's "docker" is a flat shape,
    // a dark blob on a light surface and a white one on a dark.
    icon: "docker-engine",
    // Docker isn't a container.
    images: [],
    liveMs: 15_000,
    alertConditions: [
      {
        id: "container",
        label: "A container stops, turns unhealthy or keeps restarting",
        hint: "One that was running stops with an error, one fails its health check, or Docker keeps starting one again. Cleared when it's running and healthy again. One that finishes, is stopped cleanly or is restarted once says nothing.",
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
      "Plain http: TrueNAS 25.04 and later revoke an API key that signs in to their WebSocket API over http, until you reset it. CtrlCenter reads the older REST API there instead, which later versions of TrueNAS remove. Use the https address.",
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
  unraid: {
    label: "Unraid",
    credentials: "apiKey",
    intro:
      "The array and each disk's health, the parity check, Docker containers, VMs and Unraid's unread alerts and warnings on its page. Turn on actions to start, stop and restart containers.",
    urlLabel: "URL",
    placeholder: "http://192.168.1.10",
    keyHint:
      "In Unraid 7.2 or later, Settings → Management Access → API Keys → Create, with the Viewer role: it reads everything and changes nothing. For actions, also give it Docker's update permission. On Unraid 7.0 or 7.1, install the Unraid Connect plugin for the API first.",
    httpWarning:
      "Plain http: the API key crosses your network readable. If Unraid's Use SSL/TLS is on (Settings → Management Access), use its https address, with Allow self-signed certificate on if Unraid made its certificate itself.",
    actions: true,
    actionsHint: "In Unraid, the API key needs Docker's update permission too, or the Admin role.",
    insecureTls: true,
    group: "Storage & Containers",
    tagline: "Storage",
    icon: "unraid",
    // Unraid isn't a container.
    images: [],
    liveMs: 30_000,
    alertConditions: [
      {
        id: "array",
        label: "The array isn't started",
        hint: "It's stopped, or Unraid won't start it, such as with too many disks missing. Cleared when it's started.",
      },
      {
        id: "disk",
        label: "A disk has a problem",
        hint: "Disabled, the wrong disk, or reporting read or write errors. Cleared when Unraid reports it fine and its errors are cleared. A pulled disk isn't in Unraid's API's lists: it reaches you as Unraid's own alert (\"Disk N in error state\"), sent when the notification alert is on.",
      },
      {
        id: "parity",
        label: "A parity check finds errors",
        hint: "The running or last check found errors, or failed. Cleared when one finishes without errors.",
      },
      {
        id: "notification",
        label: "Unraid raises a notification",
        hint: "Each of its own notifications at warning or alert while it's unread, such as a disk running hot, those already unread when you turn this on included. Cleared when it's archived in Unraid.",
      },
      {
        id: "container",
        label: "A container stops or turns unhealthy",
        hint: "One that was running stops with an error, or one fails its health check. Cleared when it's running and healthy again. One that finishes or is stopped cleanly says nothing.",
      },
      {
        id: "vm",
        label: "A VM crashes",
        hint: "Unraid reports one of its VMs as crashed. One that's shut down says nothing. Cleared when it's no longer crashed, as once you start it.",
      },
    ],
  },
  proxmox: {
    label: "Proxmox VE",
    credentials: "apiKey",
    intro:
      "The cluster's quorum and nodes, the VMs and LXC containers, each storage's space and the backups and tasks that failed, read-only, on its page.",
    urlLabel: "URL",
    placeholder: "https://192.168.1.10:8006",
    keyLabel: "Token secret",
    keyHint:
      "In Proxmox VE, Datacenter → Permissions → API Tokens → Add, for root@pam or a user of its own, with Privilege Separation ticked, and copy the secret: it's shown once. Then Permissions → Add → API Token Permission: path /, the token, role PVEAuditor, which reads everything and changes nothing. A user other than root@pam needs PVEAuditor on / too.",
    keyUserLabel: "Token ID",
    keyUserFirst: true,
    keyUserPlaceholder: "root@pam!ctrlcenter",
    keyUserHint: "Shown beside the secret when the token is made: its user, ! and its name, such as root@pam!ctrlcenter.",
    httpWarning:
      "Proxmox VE answers on https, at port 8006: use its https:// address, with Allow self-signed certificate on if it uses the certificate it made itself.",
    insecureTls: true,
    insecureTlsHint: "Proxmox VE makes its own certificate when it's installed: turn this on unless you gave it one CtrlCenter trusts.",
    group: "Storage & Containers",
    tagline: "Virtualization",
    icon: "proxmox",
    // Proxmox VE isn't a container: its port names an address (lib/setup.ts).
    images: [],
    webPorts: [8006],
    liveMs: 30_000,
    alertConditions: [
      {
        id: "quorum",
        label: "The cluster loses quorum",
        hint: "Too few of its nodes can reach each other for the cluster to make changes. Cleared when it's quorate again. A node on its own has no quorum to lose.",
      },
      {
        id: "node",
        label: "A node goes offline",
        hint: "Proxmox VE reports it offline, those already offline when you turn this on included. Cleared when it's back online.",
      },
      {
        id: "ha",
        label: "A guest fails under HA",
        hint: "Proxmox VE's HA manager puts a VM or container it manages into its error state, which needs you to step in. Cleared when it leaves it. A guest you stop yourself says nothing.",
      },
      {
        id: "storage",
        label: "A storage is nearly full",
        hint: "Over 90% used. Cleared once it's under 88%.",
      },
      {
        id: "backup",
        label: "A backup fails",
        hint: "A backup task that failed in the last day, those that failed before you turn this on included. Each is sent once, and dropped a day after it failed: a later backup that succeeds doesn't clear it, as Proxmox VE doesn't say it was the same job. One that ends with warnings isn't a failure.",
      },
      {
        id: "noBackup",
        label: "A day passes with no backup",
        hint: "No backup task has run anywhere in the cluster for 24 hours, and then for as long as you set here, as one may take longer than the day before's. One that failed did run: the switch above is for it. Said once, and cleared when one runs. A node that's offline isn't counted, and is named. Not judged while a node's tasks can't be read.",
        after: { label: "And then for (minutes)", minutes: 180, min: 5, max: 10_080 },
      },
    ],
  },
  homeassistant: {
    label: "Home Assistant",
    credentials: "apiKey",
    intro:
      "What needs a look in your home: Home Assistant's repairs, the notifications it shows (the ones your automations raise among them) and any integration that didn't set up, then its entities, the ones unavailable, the automations, low batteries and updates waiting, on its page. Read-only.",
    urlLabel: "URL",
    placeholder: "http://192.168.1.10:8123",
    keyLabel: "Access token",
    asksOnce: true,
    keyHint:
      "In Home Assistant, open your profile (bottom left) → Security → Long-lived access tokens → Create token. A user that isn't an administrator is enough: it reads everything CtrlCenter shows.",
    group: "Smart home",
    tagline: "Smart home",
    icon: "home-assistant",
    // Its own image (ghcr.io/home-assistant/home-assistant, and Docker
    // Hub's homeassistant/home-assistant) and LinuxServer's.
    images: ["home-assistant", "homeassistant"],
    webPorts: [8123],
    liveMs: 30_000,
    alertConditions: [
      {
        id: "running",
        label: "Home Assistant isn't running normally, or can't be read",
        hint: "It's in recovery mode (its configuration didn't load) or safe mode, or it turns CtrlCenter's token down or answers in a way CtrlCenter can't read, for longer than the time you set: while it is, nothing in the home is watched. The alert says which. Cleared when it's running and read normally again. One that can't be reached at all is for an uptime check on its app to say.",
        after: { label: "For (minutes)", minutes: 5, min: 1, max: 1440 },
      },
      {
        id: "repair",
        label: "Home Assistant raises a repair",
        hint: "Each issue on its Repairs page, such as an integration that needs signing in again or an automation that failed to set up, those already there when you turn this on included. Cleared when it's fixed or ignored in Home Assistant.",
      },
      {
        id: "notification",
        label: "Home Assistant shows a notification",
        hint: "Each notification it shows, such as one an automation of yours raises, those already showing when you turn this on included. Cleared when it's dismissed.",
      },
      {
        id: "integration",
        label: "An integration can't set up",
        hint: "One on its Devices & services page that failed to set up, or keeps retrying, for longer than the time you set. Cleared when it's set up, or removed.",
        after: { label: "For (minutes)", minutes: 15, min: 1, max: 1440 },
      },
      {
        id: "unavailable",
        label: "An entity stays unavailable",
        hint: "One that's unavailable for longer than the time you set, such as a device that lost power or dropped off its network, those already unavailable when you turn this on included. Cleared when it reports again.",
        after: { label: "Unavailable for (minutes)", minutes: 30, min: 5, max: 1440 },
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
        id: "internet",
        label: "The internet goes down",
        hint: "UniFi says the internet connection isn't working. An alert channel on the internet gets it once it's back. Cleared when it works again.",
      },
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
      "The VPN tunnel's status, where it comes out and the port it forwards, read-only, on its page. Beside a qBittorrent it stands guard: it says when torrents move while the tunnel is down, or from an address that isn't the VPN's. It also says when qBittorrent listens on another port than the forwarded one.",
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
        hint: "The qBittorrent behind it moves data from an address that isn't the tunnel's, for longer than the time you set. Needs qBittorrent 5.1 or later, which reports its own address. Cleared when the two match again.",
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
    passwordLabel: d.passwordLabel,
    // Basic auth is sent only with a username, so a sign-in may be left
    // blank, unless the definition says it's needed (Nextcloud's admin).
    keyOptional: d.keyOptional ?? (d.auth.type === "basic" || undefined),
    insecureTls: d.selfSignedTls,
    group: d.group,
    tagline: d.tagline,
    icon: d.icon,
    images: d.images,
    webPorts: d.webPorts,
    noWebUi: d.noWebUi,
    liveMs: d.liveMs,
  };
  // Not those it only shows (#1081).
  const rules = d.health.filter((h) => h.alerts && !h.news);
  if (rules.length > 0) {
    // "Health warnings", where it only names them: "some health warnings" of
    // a rule that says no more read oddly.
    // One that doesn't wait, beside ones that do, says so (#1162): only an
    // outage goes out at its first reading.
    const waits = d.alertAfter !== undefined;
    const watched = rules
      .map((h) => sayAny(h).replace(/^some ((?:[a-z]+ )?(?:warnings|alerts))$/, "$1") + (!waits ? "" : h.outage ? " (at once)" : h.pressing ? " (as soon as it's confirmed)" : ""))
      .join("; ");
    const one = rules.length === 1;
    // Without a wait, it's as soon as a second reading has it, which nothing
    // said (#1482).
    const when = waits ? `once ${one ? "it" : "one"} has lasted the time you set` : "as soon as it's confirmed";
    // What its card shows and no alert says, as Sonarr's own warnings.
    const quiet = d.health.filter((h) => !h.alerts && !h.news).map(sayAny);
    const outages = waits && rules.some((h) => h.outage) ? " What's sent at once is an outage to a channel's quiet hours: it goes out at night, unless the channel holds outages back too." : "";
    meta.alertConditions = [
      {
        id: LITE_HEALTH_CONDITION,
        label: `${d.label} reports a problem`,
        // What it looks for, said as that: the rules' words alone read as
        // what was so now, "Some upstreams are down." (#1159).
        hint: `It watches for ${one ? "this" : "any of these"}, and alerts ${when}: ${watched}. Cleared when it's well again.${outages}${quiet.length > 0 ? ` Shown on its card, and not sent: ${quiet.join("; ")}.` : ""}`,
        ...(d.alertAfter !== undefined ? { after: { label: "Alert after (minutes)", minutes: d.alertAfter, min: 1, max: 1440 } } : {}),
      },
    ];
  }
  // What isn't a problem has a switch of its own (#1415).
  const news = d.health.flatMap((h) => h.news ?? []);
  if (news.length > 0) meta.alertConditions = [...news, ...(meta.alertConditions ?? [])];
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

// How many there can be before a condition about a count alerts, as
// alertAfterMinutes has the time of one about time. Zero for any other.
export function alertOverCount(i: { type: ServiceId; alertOver?: Record<string, number> }, condition: string): number {
  const over = SERVICE_META[i.type].alertConditions?.find((c) => c.id === condition)?.over;
  if (!over) return 0;
  const set = i.alertOver?.[condition];
  return typeof set === "number" && Number.isFinite(set) ? Math.min(over.max, Math.max(over.min, Math.round(set))) : over.count;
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

// The integrations as an integration tile's editor offers them, by name:
// whether it's a lighter one, whether its tile tells members what's playing
// (#1165), whether it counts its health problems for them (Sonarr's and
// Radarr's), and whether it can be a list (#1232). Admin → Boards & widgets
// and a board's own edit mode both list them so.
export type TileChoice = { id: string; type: ServiceId; label: string; lite?: boolean; plays?: boolean; health?: boolean; lists?: boolean };
export function tileChoices(integrations: readonly { id: string; type: ServiceId; name: string }[]): TileChoice[] {
  const labels = integrationLabels(integrations);
  return integrations.map((i) => ({
    id: i.id,
    type: i.type,
    label: labels[i.id],
    lite: SERVICE_META[i.type].lite,
    plays: PLAYING_IDS.includes(i.type),
    health: i.type === "sonarr" || i.type === "radarr",
    lists: LISTING_IDS.includes(i.type),
  }));
}

// The list after a change (`after`), with each integration named for its
// type that a rename in it would renumber given the name it had (#916):
// renaming the first of two unnamed Audiobookshelfs made the second
// "Audiobookshelf", and a second rename meant for it hit the other. Only a
// rename's shift is kept from happening, worked out on the list as it was
// (`before`), so an addition, removal or reorder in the same change
// numbers as ever; one given a name in the change keeps that.
export function keepNumberedNames<T extends { id: string; type: ServiceId; name: string }>(before: readonly T[], after: readonly T[]): T[] {
  const named = new Map(after.map((i) => [i.id, i.name]));
  const renamed = new Set(before.filter((i) => named.has(i.id) && named.get(i.id)!.trim() !== i.name.trim()).map((i) => i.id));
  if (renamed.size === 0) return [...after];
  const was = integrationLabels(before);
  const now = integrationLabels(before.map((i) => (renamed.has(i.id) ? { ...i, name: named.get(i.id)! } : i)));
  const pin = new Map(before.filter((i) => !renamed.has(i.id) && !i.name.trim() && now[i.id] !== was[i.id]).map((i) => [i.id, was[i.id]]));
  return after.map((i) => (pin.has(i.id) && !i.name.trim() ? { ...i, name: pin.get(i.id)! } : i));
}

// A Portainer environment's page lists its containers whole, so cap it: a big
// host can run hundreds. As many as a Docker host's (#1138: at 100, one
// failing its health check could be past the end). Here, as the page says
// so when it's reached.
export const PORTAINER_CONTAINER_CAP = 500;
