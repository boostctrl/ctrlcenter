// Deluge (#755): its web UI's JSON-RPC, signed in with the web password for
// a session cookie.
import { defineLite } from "./schema";

export const deluge = defineLite({
  id: "deluge",
  label: "Deluge",
  tagline: "Downloads",
  icon: "deluge",
  group: "Downloads",
  intro: "Transfer speeds, and how many torrents are downloading.",
  placeholder: "http://192.168.1.10:8112",
  credentials: "apiKey",
  keyLabel: "Web password",
  keyHint: "The password Deluge's web UI asks for.",
  images: ["deluge"],
  webPorts: [8112],
  liveMs: 10_000,
  auth: {
    type: "session",
    login: {
      path: "/json",
      body: { method: "auth.login", params: ["{apiKey}"], id: 1 },
      ok: { path: "$.result", test: "== true" },
      // An expired session still answers 200, with error code 1.
      expired: { path: "$.error.code", test: "== 1" },
    },
  },
  requests: {
    ui: {
      path: "/json",
      method: "POST",
      body: { method: "web.update_ui", params: [["state"], {}], id: 2 },
    },
    // Those in error alone, and why, for its page (#1442): every torrent's
    // name with each reading of its card would be most of the answer.
    errored: {
      path: "/json",
      method: "POST",
      body: { method: "web.update_ui", params: [["name", "state", "message"], { state: ["Error"] }], id: 3 },
    },
  },
  probe: { from: "ui", expect: "$.result.stats" },
  fields: [
    { label: "Down", from: "ui", path: "$.result.stats.download_rate", format: "rate" },
    { label: "Up", from: "ui", path: "$.result.stats.upload_rate", format: "rate" },
    { label: "Downloading", from: "ui", path: "$.result.torrents.*.state", reduce: "count", where: '== "Downloading"' },
    { label: "Torrents", from: "ui", path: "$.result.torrents.*", reduce: "count" },
  ],
  // Its web UI is without its daemon while that restarts.
  alertAfter: 2,
  health: [
    { from: "ui", path: "$.result.connected", test: "== false", says: "Not connected to its daemon", well: "It's connected to its daemon" },
    // Amber, as qBittorrent's errored torrents are (#722).
    {
      from: "ui",
      path: "$.result.torrents.*.state",
      reduce: "count",
      where: '== "Error"',
      test: "> 0",
      says: "{n} {torrent has|torrents have} errored",
      which: { from: "errored", path: "$.result.torrents.*", where: '.state == "Error"', names: ["{name}: {message}", "{name}"] },
      warn: true,
    },
  ],
});
