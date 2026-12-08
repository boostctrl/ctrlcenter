// Transmission (#755): its RPC, which refuses a first request with 409 and
// a session id to send back; basic auth when it has a username set.
// Transmission 4.1 (RPC 6.0.0) speaks JSON-RPC 2.0 with snake_case names and
// says so on that 409 (X-Transmission-Rpc-Version); an older one gets its
// own RPC, which 4.x still takes but has deprecated.
import { defineLite } from "./schema";

export const transmission = defineLite({
  id: "transmission",
  label: "Transmission",
  tagline: "Downloads",
  icon: "transmission",
  group: "Downloads",
  intro: "Transfer speeds, and how many torrents are active.",
  placeholder: "http://192.168.1.10:9091",
  credentials: "userPass",
  signInHint: "Leave both blank if Transmission asks for no sign-in.",
  images: ["transmission"],
  webPorts: [9091],
  liveMs: 10_000,
  auth: { type: "basic" },
  csrfHeader: "X-Transmission-Session-Id",
  newerFrom: { header: "X-Transmission-Rpc-Version", major: 6 },
  requests: {
    stats: {
      path: "/transmission/rpc",
      method: "POST",
      body: { jsonrpc: "2.0", method: "session_stats", id: 1 },
      olderBody: { method: "session-stats" },
    },
  },
  probe: { from: "stats", expect: ["$.result.torrent_count", "$.arguments"] },
  fields: [
    { label: "Down", from: "stats", path: ["$.result.download_speed", "$.arguments.downloadSpeed"], format: "rate" },
    { label: "Up", from: "stats", path: ["$.result.upload_speed", "$.arguments.uploadSpeed"], format: "rate" },
    { label: "Active", from: "stats", path: ["$.result.active_torrent_count", "$.arguments.activeTorrentCount"] },
    { label: "Torrents", from: "stats", path: ["$.result.torrent_count", "$.arguments.torrentCount"] },
  ],
});
