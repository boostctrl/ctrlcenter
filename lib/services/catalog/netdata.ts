// Netdata (#1131): its agent's API, which answers without a key. Its
// alerts, by how bad they are.
import { defineLite } from "./schema";

export const netdata = defineLite({
  id: "netdata",
  label: "Netdata",
  tagline: "System monitor",
  icon: "netdata",
  group: "Storage & Containers",
  intro: "Its critical alerts and warnings, and the hosts it can see.",
  placeholder: "http://192.168.1.10:19999",
  credentials: "none",
  signInHint: "Netdata's agent answers without a key.",
  images: ["netdata"],
  webPorts: [19999],
  liveMs: 30_000,
  requests: {
    info: { path: "/api/v1/info" },
  },
  probe: { from: "info", expect: "$.alarms", version: "$.version" },
  fields: [
    { label: "Critical", from: "info", path: "$.alarms.critical" },
    { label: "Warnings", from: "info", path: "$.alarms.warning" },
    { label: "Hosts", from: "info", path: '$["hosts-available"]' },
  ],
  health: [{ from: "info", path: "$.alarms.critical", test: "> 0", says: "{n} critical {alert|alerts}", well: "It has no critical alerts", pressing: true }],
});
