// Technitium DNS Server (#1131): its HTTP API, with an API token as a query
// parameter. It answers a wrong token with 200 and "invalid-token", which
// `refused` reads as a refusal.
import { defineLite } from "./schema";

export const technitium = defineLite({
  id: "technitium",
  label: "Technitium DNS",
  tagline: "DNS and ad blocking",
  icon: "technitium",
  group: "Network",
  intro: "The queries it answered in the last day, how many it blocked, its clients, and the domains on its blocklists.",
  placeholder: "http://192.168.1.10:5380",
  credentials: "apiKey",
  keyLabel: "API token",
  keyHint: "Technitium → Administration → Sessions → Create Token. A token made there doesn't expire.",
  images: ["dns-server", "technitium"],
  webPorts: [5380],
  liveMs: 60_000,
  auth: { type: "query", name: "token" },
  refused: { path: "$.status", test: '== "invalid-token"' },
  requests: {
    session: { path: "/api/user/session/get" },
    stats: { path: "/api/dashboard/stats/get?type=LastDay" },
  },
  probe: { from: "session", expect: "$.info.version", version: "$.info.version" },
  fields: [
    { label: "Queries in 24 hours", one: "Query in 24 hours", from: "stats", path: "$.response.stats.totalQueries", format: "compact" },
    { label: "Blocked", from: "stats", path: "$.response.stats.totalBlocked", format: "compact" },
    { label: "Clients", from: "stats", path: "$.response.stats.totalClients" },
    { label: "On the blocklists", from: "stats", path: "$.response.stats.blockListZones", format: "compact" },
  ],
  health: [],
});
