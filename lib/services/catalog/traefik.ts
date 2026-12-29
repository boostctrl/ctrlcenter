// Traefik (#818): its Prometheus metrics, which it serves once
// `metrics.prometheus` is on, at /metrics on the entrypoint they're given
// (`traefik`, its dashboard's, unless it says). Traefik 3 names its open
// connections apart from Traefik 2's entrypoints. A server is down when its
// service's health check says so; a service without one counts its servers
// up. The `traefik` entrypoint serves only its own dashboard, API and
// metrics, which Traefik 2 counts: its requests, CtrlCenter's own reads of
// the metrics among them, aren't the proxy's.
import { defineLite } from "./schema";

const REQUESTS = 'traefik_entrypoint_requests_total{entrypoint!="traefik"}';
const DOWN = { from: "metrics", metric: "traefik_service_server_up", where: "== 0", reduce: "count" } as const;

export const traefik = defineLite({
  id: "traefik",
  label: "Traefik",
  tagline: "Reverse proxy",
  icon: "traefik",
  group: "Network",
  intro:
    "Requests a second through it, the share that failed on its side (5xx), its open connections, and the servers behind it that its health checks find down. Reads its Prometheus metrics: turn them on with metrics.prometheus in its static configuration, then give the address of its dashboard's port, 8080, or of the entrypoint you gave them.",
  placeholder: "http://192.168.1.10:8080",
  credentials: "userPass",
  signInHint: "Leave both blank unless its metrics are behind a sign-in (basic auth).",
  images: ["traefik"],
  webPorts: [8080],
  liveMs: 30_000,
  auth: { type: "basic" },
  requests: { metrics: { path: "/metrics", format: "prometheus" } },
  probe: { from: "metrics", expect: "traefik_config_reloads_total" },
  fields: [
    { label: "Requests", from: "metrics", metric: REQUESTS, rate: true, format: "perSecond" },
    {
      label: "Server errors",
      from: "metrics",
      metric: 'traefik_entrypoint_requests_total{entrypoint!="traefik",code=~"5.."}',
      rate: true,
      per: { metric: REQUESTS, rate: true },
      format: "ratio",
      decimals: 1,
    },
    { label: "Open connections", from: "metrics", metric: ["traefik_open_connections", "traefik_entrypoint_open_connections"] },
    { label: "Servers down", ...DOWN },
  ],
  // A server that restarts is down until its next health check.
  alertAfter: 2,
  health: [{ ...DOWN, test: "> 0", says: "{n} {server is|servers are} down behind it", names: "{service}" }],
});
