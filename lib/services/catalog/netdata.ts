// Netdata (#1131): its agent's API, which answers without a key. Its
// alerts, by how bad they are: how many from its info, and which from the
// list of those raised, for its page (#1442). An alert of someone's own may
// have no summary, and one older than Netdata 1.44 has none.
import { defineLite } from "./schema";

const NAMES = ["{summary}: {value_string}", "{info}: {value_string}", "{name} on {chart}"];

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
    raised: { path: "/api/v1/alarms" },
  },
  probe: { from: "info", expect: "$.alarms", version: "$.version" },
  fields: [
    { label: "Critical", from: "info", path: "$.alarms.critical" },
    { label: "Warnings", from: "info", path: "$.alarms.warning" },
    { label: "Hosts", from: "info", path: '$["hosts-available"]' },
  ],
  health: [
    {
      from: "info",
      path: "$.alarms.critical",
      test: "> 0",
      says: "{n} critical {alert|alerts}",
      well: "It has no critical alerts",
      which: { from: "raised", path: "$.alarms.*", where: '.status == "CRITICAL"', names: NAMES },
      pressing: true,
    },
  ],
  noted: [{ from: "info", path: "$.alarms.warning", test: "> 0", says: "{n} {warning|warnings}", which: { from: "raised", path: "$.alarms.*", where: '.status == "WARNING"', names: NAMES } }],
});
