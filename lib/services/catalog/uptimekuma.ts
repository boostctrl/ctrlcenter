// Uptime Kuma (#755): a status page's own JSON, which needs no sign-in. The
// address saved is the status page's (".../status/home"); its last part
// names it. Its heartbeats go by each monitor's id, and the page itself has
// their names (#1482).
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
    beats: {
      path: "/api/status-page/heartbeat/{slug}",
      fromOrigin: true,
      named: { at: "$.heartbeatList", from: "page", path: "$.publicGroupList[*].monitorList[*]", id: "id", name: "name" },
    },
    page: { path: "/api/status-page/{slug}", fromOrigin: true, optional: true },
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
    {
      from: "beats",
      path: "$.heartbeatList.*[-1]",
      reduce: "count",
      where: ".status == 0",
      names: "{name}",
      test: "> 0",
      says: "{n} {monitor is|monitors are} down",
    },
  ],
  // Its numbers for each are in its source (src/util.ts): 2 while it tries one
  // again before calling it down, 3 in a maintenance window.
  listed: {
    title: "Monitors",
    from: "beats",
    path: "$.heartbeatList.*[-1]",
    names: "{name}",
    is: [
      { where: ".status == 1", says: "Up", tone: "up" },
      { where: ".status == 0", says: "Down", tone: "down" },
      { where: ".status == 2", says: "Pending", tone: "warn" },
      { where: ".status == 3", says: "In maintenance", tone: "info" },
    ],
  },
});
