// Transmission (#755): its RPC, which refuses a first request with 409 and
// a session id to send back; basic auth when it has a username set.
import { defineLite } from "./schema";

export const transmission = defineLite({
  id: "transmission",
  label: "Transmission",
  tagline: "Downloads",
  icon: "transmission",
  group: "Media",
  intro: "Transfer speeds, and how many torrents are active.",
  placeholder: "http://192.168.1.10:9091",
  credentials: "userPass",
  signInHint: "Leave both blank if Transmission asks for no sign-in.",
  images: ["transmission"],
  webPorts: [9091],
  liveMs: 10_000,
  auth: { type: "basic" },
  csrfHeader: "X-Transmission-Session-Id",
  requests: {
    stats: { path: "/transmission/rpc", method: "POST", body: { method: "session-stats" } },
  },
  probe: { from: "stats", expect: "$.arguments" },
  fields: [
    { label: "Down", from: "stats", path: "$.arguments.downloadSpeed", format: "rate" },
    { label: "Up", from: "stats", path: "$.arguments.uploadSpeed", format: "rate" },
    { label: "Active", from: "stats", path: "$.arguments.activeTorrentCount" },
    { label: "Torrents", from: "stats", path: "$.arguments.torrentCount" },
  ],
});
