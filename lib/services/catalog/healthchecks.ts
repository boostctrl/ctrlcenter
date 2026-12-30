// Healthchecks (self-hosted healthchecks.io): its v3 API, with a project's
// API key in a header; its read-only key is enough. One project's checks,
// by their state: a check that's late is in its grace time (amber, as it
// often pings in the end), and one that's down has run out of it.
import { defineLite } from "./schema";

export const healthchecks = defineLite({
  id: "healthchecks",
  label: "Healthchecks",
  tagline: "Cron job checks",
  icon: "healthchecks",
  group: "Network",
  intro: "How many of a project's checks are up, the ones that are late or down, and those paused or not yet pinged.",
  placeholder: "http://192.168.1.10:8000",
  credentials: "apiKey",
  keyHint: "Healthchecks → the project → Settings → API Access → API key (read-only) → Create. Each key reads one project's checks.",
  images: ["healthchecks"],
  webPorts: [8000],
  liveMs: 60_000,
  auth: { type: "header", name: "X-Api-Key" },
  requests: {
    checks: { path: "/api/v3/checks/" },
  },
  probe: { from: "checks", expect: "$.checks" },
  fields: [
    { label: "Up", from: "checks", path: "$.checks[*].status", reduce: "count", where: '== "up"' },
    { label: "Checks", from: "checks", path: "$.checks[*]", reduce: "count" },
    { label: "Paused", from: "checks", path: "$.checks[*].status", reduce: "count", where: '== "paused"' },
    // Never pinged: "Up 2, Checks 7" left two unaccounted for.
    { label: "New", from: "checks", path: "$.checks[*].status", reduce: "count", where: '== "new"' },
  ],
  // A check whose ping comes a little late is late until it does.
  alertAfter: 2,
  health: [
    { from: "checks", path: "$.checks[*]", reduce: "count", where: '.status == "down"', test: "> 0", says: "{n} {check is|checks are} down", names: "{name}" },
    { from: "checks", path: "$.checks[*]", reduce: "count", where: '.status == "grace"', test: "> 0", says: "{n} {check is|checks are} late", names: "{name}", warn: true },
  ],
  listed: {
    title: "Checks",
    from: "checks",
    path: "$.checks[*]",
    names: "{name}",
    is: [
      { where: '.status == "up"', says: "Up", tone: "up" },
      { where: '.status == "down"', says: "Down", tone: "down" },
      { where: '.status == "grace"', says: "Late", tone: "warn" },
      { where: '.status == "new"', says: "New", tone: "muted" },
      { where: '.status == "paused"', says: "Paused", tone: "muted" },
    ],
  },
});
