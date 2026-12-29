// Beszel (#755): its hub is PocketBase, signed in with a user's email and
// password for a token, then read its systems.
import { defineLite } from "./schema";

export const beszel = defineLite({
  id: "beszel",
  label: "Beszel",
  tagline: "Server monitoring",
  icon: "beszel",
  group: "Storage & Containers",
  intro: "How many of the systems Beszel watches are up, and the busiest one's CPU.",
  placeholder: "http://192.168.1.10:8090",
  credentials: "userPass",
  usernameLabel: "Email",
  signInHint: "A Beszel user that can see the systems. A read-only user is enough.",
  images: ["beszel"],
  webPorts: [8090],
  liveMs: 30_000,
  auth: {
    type: "session",
    login: {
      path: "/api/collections/users/auth-with-password",
      body: { identity: "{username}", password: "{password}" },
      token: { path: "$.token", header: "Authorization" },
      // PocketBase answers a wrong password with 400.
      refused: [400, 401, 403],
    },
  },
  requests: {
    systems: { path: "/api/collections/systems/records?perPage=200" },
  },
  probe: { from: "systems", expect: "$.items" },
  fields: [
    { label: "Up", from: "systems", path: "$.items[*].status", reduce: "count", where: '== "up"' },
    { label: "Systems", from: "systems", path: "$.totalItems" },
    { label: "Down", from: "systems", path: "$.items[*].status", reduce: "count", where: '== "down"' },
    { label: "Busiest CPU", from: "systems", path: "$.items[*].info.cpu", reduce: "max", format: "percent", decimals: 0 },
  ],
  // A system that restarts is down until its agent is back.
  alertAfter: 2,
  health: [
    { from: "systems", path: "$.items[*]", reduce: "count", where: '.status == "down"', test: "> 0", says: "{n} {system is|systems are} down", names: "{name}" },
  ],
});
