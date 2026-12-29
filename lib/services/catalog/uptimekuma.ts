// Uptime Kuma (#755): a status page's own JSON, which needs no sign-in. The
// address saved is the status page's (".../status/home"); its last part
// names it.
import { defineLite } from "./schema";

export const uptimekuma = defineLite({
  id: "uptimekuma",
  label: "Uptime Kuma",
  tagline: "Uptime checks",
  icon: "uptime-kuma",
  group: "Network",
  intro: "How many of a status page's monitors are up and how many are down. It reads a status page, so it sees what's on that page.",
  urlLabel: "Status page URL",
  slugAfter: "status",
  slugMissing: "Use a status page's address, …/status/<name>",
  placeholder: "http://192.168.1.10:3001/status/home",
  credentials: "none",
  images: ["uptime-kuma"],
  webPorts: [3001],
  liveMs: 30_000,
  requests: {
    beats: { path: "/api/status-page/heartbeat/{slug}", fromOrigin: true },
  },
  probe: { from: "beats", expect: "$.heartbeatList" },
  fields: [
    { label: "Up", from: "beats", path: "$.heartbeatList.*[-1].status", reduce: "count", where: "== 1" },
    { label: "Monitors", from: "beats", path: "$.heartbeatList.*", reduce: "count" },
    { label: "Down", from: "beats", path: "$.heartbeatList.*[-1].status", reduce: "count", where: "== 0" },
  ],
  // A check that fails once is often fine at the next.
  alertAfter: 2,
  health: [
    { from: "beats", path: "$.heartbeatList.*[-1].status", reduce: "count", where: "== 0", test: "> 0", says: "{n} {monitor is|monitors are} down" },
  ],
});
