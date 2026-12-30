// Caddy (#818): its Prometheus metrics, served on a site that has only
// `metrics` in it, or by its admin endpoint (which can also change its
// config, so it's better kept off the network). Its HTTP figures need
// `metrics` in the global options. Caddy counts a request under each
// handler at the top of a site's routes: a site with a host name, as most
// are, has one (its own route), so each request is counted once. A site of
// metrics alone counts its own under `metrics`, CtrlCenter's reads among
// them, which aren't Caddy's traffic.
import { defineLite } from "./schema";

const DURATIONS = 'caddy_http_request_duration_seconds_count{handler!="metrics"}';
const UPSTREAMS_DOWN = { from: "metrics", metric: "caddy_reverse_proxy_upstreams_healthy", where: "== 0", reduce: "count" } as const;

export const caddy = defineLite({
  id: "caddy",
  label: "Caddy",
  tagline: "Web server and proxy",
  icon: "caddy",
  group: "Network",
  intro:
    "Requests a second, the share that failed on its side (5xx), its memory, and the upstreams its health checks find down. Reads its Prometheus metrics: add metrics to the Caddyfile's global options, and serve them on a site of their own, such as :9180 { metrics }.",
  placeholder: "http://192.168.1.10:9180",
  credentials: "userPass",
  signInHint: "Leave both blank unless the metrics site asks for a sign-in (basic_auth).",
  images: ["caddy"],
  noWebUi: true,
  liveMs: 30_000,
  auth: { type: "basic" },
  requests: { metrics: { path: "/metrics", format: "prometheus" } },
  probe: { from: "metrics", expect: "caddy_config_last_reload_successful" },
  fields: [
    { label: "Requests", from: "metrics", metric: 'caddy_http_requests_total{handler!="metrics"}', rate: true, format: "perSecond" },
    {
      label: "Server errors",
      from: "metrics",
      metric: 'caddy_http_request_duration_seconds_count{handler!="metrics",code=~"5.."}',
      rate: true,
      per: { metric: DURATIONS, rate: true },
      format: "ratio",
      decimals: 1,
    },
    { label: "Memory", from: "metrics", metric: "process_resident_memory_bytes", format: "bytes" },
    { label: "Upstreams down", ...UPSTREAMS_DOWN },
  ],
  // An upstream that restarts is down until its next health check.
  alertAfter: 2,
  health: [
    { from: "metrics", metric: "caddy_config_last_reload_successful", test: "== 0", says: "Its last config reload failed", well: "Its last config reload worked" },
    { ...UPSTREAMS_DOWN, test: "> 0", says: "{n} {upstream is|upstreams are} down", names: "{upstream}" },
  ],
});
