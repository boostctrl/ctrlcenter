// The day before the populated instance was started, for its charts and its
// cards' lines (#1441): CtrlCenter records a reading a minute, so a new
// instance had none to look at. Written as its own spool
// (lib/monitor-history.ts), each figure ending at what the sample service
// answers now (scripts/fake-services.mjs).
import { diskMetric } from "../../../lib/disk-metric.ts";
import { truenas, unraidRoot } from "../../../scripts/fake-services.mjs";

// A NAS's disks (#1444), by what their lines are called. One that's asleep now
// was read until an hour and a half ago.
const { parities, disks, caches } = unraidRoot().array;
const unraidDisks = Object.fromEntries([...parities, ...disks, ...caches].map((d) => [diskMetric(d.id), d.temp === null ? [33, 0.1, 90] : [d.temp, 0.12]]));
const temperatures = truenas("/api/v2.0/disk/temperatures");
const truenasDisks = Object.fromEntries(truenas("/api/v2.0/disk").flatMap((d) => (temperatures[d.name] ? [[diskMetric(d.identifier), [temperatures[d.name], 0.12]]] : [])));

// By kind: each figure's value now, how far it goes from there over the day,
// as a share of it, and how many minutes ago it was last read, if not now. A
// kind that isn't here has no day yet, as one added a moment ago does: Netdata,
// Tautulli and Komga among them.
const KINDS = {
  adguard: { queries: [34_992, 0.12] },
  audiobookshelf: { listening: [1, 1], libraries: [2, 0], online: [2, 0.6] },
  autobrr: { "approved-this-week": [23, 0.2], "filters-on": [7, 0], "irc-networks": [3, 0] },
  bazarr: { "episodes-to-subtitle": [37, 0.3], "films-to-subtitle": [4, 0.5] },
  beszel: { up: [4, 0], systems: [5, 0], down: [1, 0], "busiest-cpu": [28, 0.7] },
  caddy: { requests: [6.1, 0.8], "server-errors": [0.002, 1], memory: [64_127_000, 0.05], "upstreams-down": [0, 0] },
  changedetection: { watching: [14, 0], changed: [2, 1] },
  deluge: { down: [4_549_750, 1], up: [516_228, 0.9], downloading: [2, 1], torrents: [7, 0.2] },
  docker: { running: [10, 0], stopped: [2, 0], unhealthy: [1, 0] },
  emby: { streams: [2, 1], transcoding: [1, 1], movies: [812, 0], shows: [143, 0], paused: [0, 0] },
  gatus: { up: [6, 0], endpoints: [7, 0] },
  glances: { cpu: [27.6, 0.7], memory: [61.8, 0.1], load: [0.71, 0.7], "fullest-disk": [87.5, 0.01] },
  gotify: { applications: [4, 0], clients: [3, 0] },
  healthchecks: { up: [6, 0], checks: [8, 0], paused: [1, 0], new: [0, 0] },
  homeassistant: { entities: [159, 0], unavailable: [5, 0.6] },
  immich: { photos: [48_302, 0.001], videos: [2117, 0.001], storage: [871_878_000_000, 0.001], users: [3, 0] },
  jellyfin: { streams: [2, 1], transcodes: [1, 1] },
  kavita: { series: [214, 0], volumes: [1386, 0], files: [5311, 0], size: [196_312_000_000, 0] },
  lidarr: { "in-the-queue": [3, 1], missing: [128, 0.02], warnings: [2, 0], "imported-this-week": [5, 0], "grabbed-this-week": [4, 0] },
  mealie: { recipes: [186, 0], categories: [14, 0], tags: [52, 0], users: [4, 0] },
  nextcloud: { "active-today": [4, 0.5], files: [48_211, 0.002], "free-space": [871_878_000_000, 0.01], shares: [37, 0] },
  nodeexporter: { cpu: [0.23, 0.8], memory: [0.58, 0.12], "load-5-min": [1.37, 0.7], "root-disk": [0.72, 0.01] },
  nzbget: { down: [17_612_000, 1], "free-space": [671_089_000_000, 0.05], left: [9_663_680_000, 1], "in-the-queue": [3, 1] },
  pihole: { blocked: [15.4, 0.25], "queries-in-24-hours": [65_100, 0.12], clients: [23, 0.4], "on-the-blocklist": [1_284_900, 0] },
  plex: { streams: [3, 1], transcodes: [1, 1] },
  portainer: { running: [13, 0], stopped: [2, 0], unhealthy: [1, 0] },
  prometheus: { up: [7, 0], targets: [8, 0], series: [48_906, 0.03] },
  prowlarr: { "indexers-on": [8, 0], failing: [1, 0], warnings: [1, 0] },
  proxmox: { cpu: [0.19, 0.6], mem: [0.614, 0.08], guests: [17, 0] },
  qbittorrent: { down: [24_494_100, 1], up: [2_336_550, 0.8] },
  sabnzbd: { down: [35_223_800, 1], "free-space": [872_308_000_000, 0.05], left: [19_327_900_000, 1], "in-the-queue": [6, 1] },
  scrutiny: { failing: [1, 0], drives: [6, 0], hottest: [45, 0.15] },
  seerr: { pending: [3, 0.7], processing: [3, 0.4] },
  speedtest: { download: [912_400_000, 0.15], upload: [41_200_000, 0.1], ping: [11.4, 0.4] },
  syncthing: { connected: [2, 0.5], devices: [3, 0], folders: [5, 0] },
  tdarr: { transcoded: [1377, 0.01], "health-checked": [4790, 0.01], files: [4821, 0], "space-saved": [335_437_000_000, 0.01] },
  technitium: { "queries-in-24-hours": [80_400, 0.12], blocked: [12_900, 0.2], clients: [18, 0.4], "on-the-blocklists": [412_887, 0] },
  traefik: { requests: [14.2, 0.8], "server-errors": [0.0049, 1], "open-connections": [38, 0.7], "servers-down": [1, 0] },
  transmission: { down: [9_099_500, 1], up: [712_399, 0.9], active: [4, 0.8], torrents: [11, 0.1] },
  truenas: { used: [0.9128, 0.003], apps: [5, 0], load: [2.41, 0.7], services: [0.25, 0.12], cache: [0.55, 0.1], ...truenasDisks },
  unifi: { clients: [20, 0.5], wifi: [13, 0.6], wired: [7, 0], latency: [11, 0.5], down: [8_400_000, 1], up: [1_100_000, 0.9] },
  unraid: { used: [0.66, 0.004], containers: [8, 0], cpu: [0.17, 0.8], mem: [0.333, 0.1], ...unraidDisks },
  uptimekuma: { up: [7, 0], monitors: [8, 0], down: [1, 0] },
  wud: { updates: [3, 0.7], containers: [11, 0] },
  paperless: { documents: [1248, 0.002], "in-the-inbox": [3, 1] },
  freshrss: { unread: [127, 0.3], feeds: [7, 0] },
  peanut: { battery: [98, 0.01], load: [34, 0.2], "battery-time": [1980, 0.05] },
  navidrome: { listening: [2, 0.8], songs: [14382, 0.001] },
};

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

// From -1 to 1 over a day: a slow swell with quicker ones on it, the same each
// time, and 0 now. `seed` sets one figure's apart from the next's.
function wave(ago, seed) {
  const at = (t) => 0.55 * Math.sin((2 * Math.PI * t) / DAY + seed) + 0.3 * Math.sin((2 * Math.PI * t * 5) / DAY + seed * 2) + 0.15 * Math.sin((2 * Math.PI * t * 23) / DAY + seed * 3);
  return (at(ago) - at(0)) * Math.min(1, ago / (30 * MINUTE));
}

// `integrations`: the instance's own, of the config it's started with. One
// that's turned off has none.
export function sampleHistory(integrations, now = Date.now()) {
  const end = Math.floor(now / MINUTE) * MINUTE;
  // Every five minutes, and each minute of the last hour.
  const times = [];
  for (let ago = DAY - 5 * MINUTE; ago > 0; ago -= ago > 60 * MINUTE ? 5 * MINUTE : MINUTE) times.push(ago);
  /** @type {Record<string, { type: string; metrics: string[]; readings: (number | null)[][] } | undefined>} */
  const series = {};
  for (const i of integrations) {
    const kind = KINDS[i.type];
    if (!kind || i.enabled === false) continue;
    const metrics = Object.keys(kind);
    const valueAt = (key, ago) => {
      const [value, swing, until = 0] = kind[key];
      if (ago < until * MINUTE) return null;
      // No more transcoding than there are streams.
      if (key.startsWith("transcod") && kind.streams) return Math.min(value, valueAt("streams", ago));
      const v = Math.max(0, value * (1 + swing * wave(ago, key.length + value % 7)));
      return Number.isInteger(value) ? Math.round(v) : Number(v.toPrecision(6));
    };
    series[i.id] = { type: i.type, metrics, readings: times.map((ago) => [end - ago, ...metrics.map((key) => valueAt(key, ago))]) };
  }
  return { version: 2, series };
}
