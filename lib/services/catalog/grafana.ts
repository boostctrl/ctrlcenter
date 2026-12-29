// Grafana: its HTTP API, with a service account's token as a bearer. A
// Viewer's is enough for what's read here: the dashboards and data sources
// it can see, and the alerts its own alerting is firing now (silenced ones
// left out), red for those labelled critical and amber for the rest, as
// Prometheus's are. Its alert rules aren't counted: a Viewer can't see
// them. Test connection reads its organisation, which needs the token,
// so a wrong one is caught there; its version is only on pages that are
// larger or open to anyone.
import { defineLite } from "./schema";

export const grafana = defineLite({
  id: "grafana",
  label: "Grafana",
  tagline: "Dashboards and alerts",
  icon: "grafana",
  group: "Storage & Containers",
  intro: "Its dashboards and data sources, and the alerts it's firing.",
  placeholder: "http://192.168.1.10:3000",
  credentials: "apiKey",
  keyLabel: "Service account token",
  keyHint:
    "Grafana → Administration → Users and access → Service accounts → Add service account, with the Viewer role, then Add service account token.",
  images: ["grafana", "grafana-oss", "grafana-enterprise"],
  webPorts: [3000],
  liveMs: 60_000,
  auth: { type: "bearer" },
  requests: {
    org: { path: "/api/org" },
    dashboards: { path: "/api/search?type=dash-db&limit=5000" },
    datasources: { path: "/api/datasources" },
    // Optional: a Grafana with its alerting off, or a role that can't read
    // it, still shows its dashboards; the rules are unread.
    alerts: { path: "/api/alertmanager/grafana/api/v2/alerts?active=true&silenced=false&inhibited=false", optional: true },
  },
  probe: { from: "org", expect: "$.id" },
  fields: [
    { label: "Dashboards", one: "Dashboard", from: "dashboards", path: "$[*]", reduce: "count" },
    { label: "Data sources", from: "datasources", path: "$[*]", reduce: "count" },
  ],
  health: [
    {
      from: "alerts",
      path: "$[*]",
      reduce: "count",
      where: '.labels.severity == "critical"',
      test: "> 0",
      says: "{n} critical {alert is|alerts are} firing",
      names: "{labels.alertname}",
      pressing: true,
    },
    // Not those that fire by design or only inform (severity none, as a
    // Watchdog is, or info).
    {
      from: "alerts",
      path: "$[*]",
      reduce: "count",
      where: ['.labels.severity != "critical"', '.labels.severity != "none"', '.labels.severity != "info"'],
      test: "> 0",
      says: "{n} {warning is|warnings are} firing",
      names: "{labels.alertname}",
      warn: true,
    },
  ],
});
