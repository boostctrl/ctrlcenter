// A snapshot of each kind of integration, for tests of what reaches someone
// who isn't an admin (#301): every name, title, host, user and message in one
// is a marker, so none of them on a page is a search for "LEAK".
import { LITE_IDS, type ServiceId } from "../services/ids";

export const NOW = Date.UTC(2026, 9, 10, 12);
export const L = (what: string) => `LEAK-${what}`;

// What an admin's pages say of a stream besides (#802), and no one else's.
const DETAILS = { kbps: 8420, video: { size: L("file-size"), codec: L("file-codec") }, to: { size: L("sent-size"), codec: L("sent-codec") }, decoded: "hardware", encoded: "hardware" };

// A snapshot per type with every free-text field holding a marker.
export const SNAPSHOTS: Record<ServiceId, unknown> = {
  qbittorrent: {
    downSpeed: 1000,
    upSpeed: 500,
    counts: { total: 3, downloading: 1, seeding: 1, paused: 1, errored: 0 },
    torrents: [{ name: L("torrent"), state: "downloading", progress: 0.5, eta: 60, hash: L("hash") }],
  },
  sonarr: {
    upcoming: [{ title: L("series"), subtitle: L("episode"), at: NOW + 3600_000 }],
    recent: [{ title: L("recent"), subtitle: L("sub"), event: "grabbed", at: NOW - 3600_000 }],
    health: [{ type: "error", message: L("health") }],
  },
  radarr: {
    upcoming: [{ title: L("movie"), subtitle: L("kind"), at: NOW + 3600_000 }],
    recent: [],
    health: [{ type: "warning", message: L("health") }],
  },
  adguard: {
    protectionEnabled: true,
    totalQueries: 12000,
    blocked: 1200,
    blockedRatio: 0.1,
    avgProcessingMs: null,
    windowLabel: L("window"),
    series: [1, 2, 3],
    blockedSeries: [0, 1, 0],
    topBlocked: [{ domain: L("domain.example"), count: 4 }],
  },
  tautulli: {
    streamCount: 2,
    transcodeCount: 1,
    totalBandwidthKbps: 8000,
    sessions: [{ title: L("title"), user: L("user"), state: "playing", progress: 0.2, details: DETAILS }],
  },
  npm: {
    hosts: 12,
    enabled: 11,
    offline: 1,
    certificates: 4,
    expiring: 1,
    expired: 0,
    soonest: { name: L("certificate"), expiresAt: NOW + 3 * 86_400_000 },
  },
  plex: {
    version: L("version"),
    server: L("server"),
    streamCount: 2,
    transcodeCount: 1,
    sessions: [{ title: L("title"), user: L("user"), playback: "transcode", paused: false, progress: 20, player: L("player"), remote: false, details: DETAILS }],
  },
  jellyfin: {
    version: L("version"),
    streamCount: 2,
    transcodeCount: 1,
    sessions: [{ title: L("title"), user: L("user"), playback: "transcode", paused: false, progress: 20, player: L("player"), remote: false, details: DETAILS }],
  },
  seerr: {
    pending: 1,
    processing: 2,
    available: 3,
    declined: 0,
    totalRequests: 6,
    requests: [{ id: 1, title: L("request"), requester: L("requester"), status: "processing" }],
  },
  portainer: {
    endpoints: [{ id: 1, name: L("endpoint"), running: 3, stopped: 1, unhealthy: 0, total: 5, restarting: 1, hasSnapshot: true }],
    totals: { running: 3, stopped: 1, unhealthy: 0, total: 5, restarting: 1 },
  },
  docker: {
    totals: { running: 2, stopped: 1, unhealthy: 1, total: 3 },
    containers: [
      { id: "a".repeat(64), name: L("container"), image: L("image"), project: L("project"), state: "running", status: L("status"), health: "unhealthy" },
    ],
  },
  truenas: {
    pools: [{ name: L("pool"), status: "ONLINE", healthy: true, usedRatio: 0.5, free: 1e12 }],
    apps: [{ name: L("app"), running: true, upgradeAvailable: false, containers: 2 }],
    alerts: [{ id: "a1", level: "critical", message: L("alert") }],
    figures: { load: 2.4, memory: { services: 0.25, cache: 0.55 }, temperatures: { [L("disk-line")]: 40 } },
  },
  unraid: {
    load: { cpu: 17.4, memory: 33.3 },
    array: { state: "STARTED", started: true, size: 1e13, used: 6e12, free: 4e12, usedRatio: 0.6 },
    disks: [
      {
        id: L("disk-id"),
        name: L("disk"),
        label: L("Disk"),
        kind: "data",
        device: L("device"),
        status: "DISK_OK",
        problem: null,
        errors: 2,
        temperature: 40,
        spunDown: false,
        ssd: false,
        size: 1e13,
        fsSize: 1e13,
        fsUsed: 6e12,
        fsFree: 4e12,
        fsType: L("fs"),
      },
    ],
    parity: { status: "RUNNING", running: true, paused: false, operation: "check", progress: 40, errors: 0, startedAt: NOW - 3600_000, duration: 3600, speed: 150 },
    containers: [{ id: "b".repeat(64), name: L("container"), image: L("image"), state: "running", status: L("status"), autoStart: true, updateAvailable: true, health: "ok" }],
    containerTotals: { running: 1, stopped: 0, unhealthy: 0, total: 1 },
    notifications: {
      unread: { alert: 1, warning: 1, info: 2, total: 4 },
      notices: [{ id: L("notice-id"), level: "alert", title: L("title"), message: L("notice"), description: L("description"), at: NOW }],
      complete: true,
    },
    crashed: [L("vm")],
  },
  proxmox: {
    version: L("version"),
    release: "9.1",
    cluster: { name: L("cluster"), quorate: false, standalone: false, local: L("local") },
    nodes: [
      { name: L("node"), online: true, cpu: 0.2, cpus: 8, mem: 1e9, maxmem: 4e9, uptime: 3600 },
      { name: L("node-2"), online: false, cpu: null, cpus: null, mem: null, maxmem: null, uptime: null },
    ],
    guests: { running: 3, total: 5, vms: 2, vmsRunning: 1, containers: 3, containersRunning: 2, templates: 1 },
    haErrors: [{ vmid: 101, kind: "qemu", name: L("guest"), node: L("node") }],
    busiest: [
      { id: "qemu/101", vmid: 101, kind: "qemu", name: L("guest"), node: L("node"), status: "stopped", running: false, ha: "error", cpu: null, cpus: 2, mem: null, maxmem: 4e9, uptime: null },
      { id: "lxc/102", vmid: 102, kind: "lxc", name: L("guest-2"), node: L("node"), status: "running", running: true, ha: null, cpu: 0.3, cpus: 2, mem: 1e9, maxmem: 4e9, uptime: 60 },
    ],
    storages: [{ key: L("storage-key"), name: L("storage"), node: L("node"), shared: false, type: L("type"), status: L("status"), used: 95, size: 100, usedRatio: 0.95 }],
    storageCount: 1,
    backupsFrom: NOW - 86_400_000,
    backupCount: 0,
    backupsCut: [L("cut-node")],
    backups: [{ key: L("backup-key"), node: L("node"), vmid: 101, guest: L("guest"), startedAt: NOW, at: NOW, outcome: "failed", status: L("error") }],
  },
  // A home with every list holding a name, and one of each kind of
  // trouble: none of it reaches a visitor, nor what's on (#651).
  homeassistant: {
    version: L("version"),
    location: L("location"),
    state: "RUNNING",
    recoveryMode: false,
    safeMode: false,
    entities: { total: 120, unavailable: 1, unknown: 1 },
    domains: [{ domain: "light", name: "", count: 10 }],
    unavailable: [{ id: L("entity-id"), name: L("entity"), state: "unavailable", since: NOW }],
    unknown: [{ id: L("unknown-id"), name: L("unknown"), state: "unknown", since: NOW }],
    automations: { total: 8, on: 7, unavailable: 1 },
    automationsOff: [],
    updates: [{ id: L("update-id"), name: L("update"), installed: L("installed"), latest: L("latest"), installing: false }],
    updateCount: 1,
    batteries: [{ id: L("battery-id"), name: L("battery"), level: 9 }],
    lowBatteries: 1,
    repairs: [{ id: L("repair-id"), domain: L("domain"), integration: L("integration"), severity: "error", title: L("repair"), at: NOW, breaksIn: null }],
    repairCounts: { red: 1, amber: 0 },
    notifications: [{ id: L("notice-id"), title: L("notice"), message: L("message"), at: NOW }],
    notificationCount: 1,
    integrations: { total: 20, failed: 1, retrying: 1, unloadFailed: 0, troubled: [
      { id: L("entry-id"), domain: L("domain"), integration: L("failed"), entry: "", name: L("failed"), state: "failed", reason: L("reason") },
      { id: L("entry-2"), domain: L("domain"), integration: L("retrying"), entry: "", name: L("retrying"), state: "retrying", reason: L("reason") },
    ] },
  },
  unifi: {
    internet: { up: true, isp: L("isp"), wanIp: L("wan-ip"), latencyMs: 12 },
    clients: { total: 10, wireless: 7, wired: 3, guests: 1 },
    devices: { online: 4, disconnected: 1, pending: 0 },
    issues: [{ level: "warning", message: L("issue") }],
  },
  gluetun: {
    tunnel: "running",
    publicIp: L("exit-ip"),
    location: L("city"),
    forwardedPort: 51413,
    guarding: { id: "qb", label: L("client"), transferring: true, active: 2, address: { v4: L("home-ip"), v6: null } },
  },
  // A lite integration's snapshot (#755) is numbers under its definition's
  // labels, its rules' own sentences, and which ones they found.
  ...Object.fromEntries(
    LITE_IDS.map((id) => [
      id,
      {
        fields: [
          // Whose each is, of several UPSes (#1419), is a name as well.
          { label: "Blocked", value: "12.5%", number: 12.5, whose: { name: L("emptiest"), most: "Emptiest" } },
          { label: "Clients", value: "8", number: 8, whose: { name: L("shortest"), most: "Shortest" } },
        ],
        share: 0.125,
        // Which ones a rule found are the service's own names (#1160).
        trouble: [{ rule: 0, text: "2 servers are down", names: L("10.0.0.5:9100"), found: [L("found")], one: `${L("alone")} is down`, outage: true, figures: ["62% full"] }],
        // What its own page has room for (#1442), which no card has.
        page: { found: { 0: { names: [L("page-name")], more: 0 } }, noted: [{ rule: 0, text: L("routine"), names: [L("page-noted")], more: 0 }], listed: { rows: [{ name: L("page-row"), says: "Down", tone: "down" }], more: 0 } },
        // And what a media server plays (#1177), for those who may know.
        playing: [{ title: L("title"), details: DETAILS }],
      },
    ])
  ),
} as Record<ServiceId, unknown>;
