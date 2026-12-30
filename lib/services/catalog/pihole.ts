// Pi-hole v6 (#755): its REST API, signed in with the app password (or the
// web password) for a session id, sent as X-FTL-SID. A Pi-hole with no
// password answers without one.
import { defineLite } from "./schema";

export const pihole = defineLite({
  id: "pihole",
  label: "Pi-hole",
  tagline: "Network ad blocking",
  icon: "pi-hole",
  group: "Network",
  intro: "Today's queries, how many were blocked, and whether blocking is on. Needs Pi-hole 6.",
  placeholder: "http://192.168.1.10:80",
  credentials: "apiKey",
  keyLabel: "App password",
  keyHint: "Pi-hole → Settings → Web interface / API → Configure app password. Its web password works too. Leave it blank if Pi-hole has none.",
  keyOptional: true,
  images: ["pihole", "pi-hole"],
  webPorts: [80],
  liveMs: 30_000,
  // Its https is self-signed out of the box.
  selfSignedTls: true,
  auth: {
    type: "session",
    login: {
      path: "/api/auth",
      body: { password: "{apiKey}" },
      token: { path: "$.session.sid", header: "X-FTL-SID" },
      ok: { path: "$.session.valid", test: "== true" },
      tokenOptional: true,
      // It has a few sessions to hand out (its seats): each is ended when
      // it's replaced, and Test connection ends its own.
      logout: { path: "/api/auth", method: "DELETE" },
      maxAgeMinutes: 25,
    },
  },
  requests: {
    summary: { path: "/api/stats/summary" },
    blocking: { path: "/api/dns/blocking", optional: true },
  },
  probe: { from: "summary", expect: "$.queries" },
  fields: [
    { label: "Blocked", from: "summary", path: "$.queries.percent_blocked", format: "percent", decimals: 1 },
    // FTL counts the last 24 hours, not since midnight (its gc.c drops what's
    // older), as Technitium does and AdGuard Home by default (#1136).
    { label: "Queries in 24 hours", one: "Query in 24 hours", from: "summary", path: "$.queries.total", format: "compact" },
    { label: "Clients", from: "summary", path: "$.clients.active" },
    { label: "On the blocklist", from: "summary", path: "$.gravity.domains_being_blocked", format: "compact" },
  ],
  // Its own pauses, five minutes at most unless a time is typed, end by
  // themselves.
  alertAfter: 10,
  health: [
    { from: "blocking", path: "$.blocking", test: '== "disabled"', says: "Blocking is off", well: "Blocking is on" },
    { from: "blocking", path: "$.blocking", test: '== "failed"', says: "Blocking failed to start", well: "Blocking is on" },
  ],
});
