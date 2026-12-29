// Prometheus, the server: its HTTP API, which answers without a sign-in
// unless its web config file asks for one (basic auth). Its targets, by
// whether its last scrape of each worked, and its alerts that are firing:
// red for those labelled critical, amber for the rest, as most rule sets
// mark a warning (severity: warning). A pending alert hasn't fired yet.
// Its series are the head block's, what it holds in memory now.
import { defineLite } from "./schema";

export const prometheus = defineLite({
  id: "prometheus",
  label: "Prometheus",
  tagline: "Metrics",
  icon: "prometheus",
  group: "Storage & Containers",
  intro: "How many of the targets it scrapes are up, the alerts that are firing, and the series it holds.",
  placeholder: "http://192.168.1.10:9090",
  credentials: "userPass",
  signInHint: "Leave both blank unless Prometheus asks for a sign-in (basic_auth_users in its web config file).",
  images: ["prometheus"],
  webPorts: [9090],
  liveMs: 60_000,
  auth: { type: "basic" },
  requests: {
    build: { path: "/api/v1/status/buildinfo" },
    targets: { path: "/api/v1/targets?state=active" },
    alerts: { path: "/api/v1/alerts" },
    tsdb: { path: "/api/v1/status/tsdb?limit=1", optional: true },
  },
  probe: { from: "build", expect: "$.data.version", version: "$.data.version" },
  fields: [
    { label: "Up", from: "targets", path: "$.data.activeTargets[*].health", reduce: "count", where: '== "up"' },
    { label: "Targets", from: "targets", path: "$.data.activeTargets[*]", reduce: "count" },
    { label: "Series", from: "tsdb", path: "$.data.headStats.numSeries", format: "compact" },
  ],
  // A target that misses one scrape is down until the next.
  alertAfter: 2,
  health: [
    {
      from: "targets",
      path: "$.data.activeTargets[*]",
      reduce: "count",
      where: '.health == "down"',
      test: "> 0",
      says: "{n} {target is|targets are} down",
      names: ["{labels.instance}", "{scrapeUrl}"],
    },
    {
      from: "alerts",
      path: "$.data.alerts[*]",
      reduce: "count",
      where: ['.state == "firing"', '.labels.severity == "critical"'],
      test: "> 0",
      says: "{n} critical {alert is|alerts are} firing",
      names: "{labels.alertname}",
      pressing: true,
    },
    {
      from: "alerts",
      path: "$.data.alerts[*]",
      reduce: "count",
      // Not those that fire by design or only inform: kube-prometheus's
      // Watchdog and InfoInhibitor (severity none) always fire.
      where: ['.state == "firing"', '.labels.severity != "critical"', '.labels.severity != "none"', '.labels.severity != "info"'],
      test: "> 0",
      says: "{n} {warning is|warnings are} firing",
      names: "{labels.alertname}",
      warn: true,
    },
  ],
});
