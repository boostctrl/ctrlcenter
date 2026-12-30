// Prometheus's node exporter (#818): a Linux host's CPU, memory, load and
// root disk, from its metrics. CPU is the share of the host's CPU time
// that wasn't idle (or waiting on a disk) since the last reading; memory,
// what isn't available of all there is; the root disk, what isn't free of
// "/", which node exporter in a container reports only when it's run as its
// documentation says (the host's root at /host, --path.rootfs=/host).
// Without that it leaves "/" out, or gives the container's own (#1160): the
// files a container's engine mounts in it are how that shows, or its overlay.
// Run so but without the host's PIDs (`pid: host`), it reports those files
// and the host's "/" as well, and nothing is missing.
import { defineLite } from "./schema";

const ROOT_USED = {
  from: "metrics",
  metric: 'node_filesystem_avail_bytes{mountpoint="/"}',
  per: { metric: 'node_filesystem_size_bytes{mountpoint="/"}' },
  complement: true,
} as const;

export const nodeexporter = defineLite({
  id: "nodeexporter",
  label: "Node exporter",
  tagline: "Host metrics",
  icon: "prometheus-node-exporter",
  group: "Storage & Containers",
  intro:
    "A Linux host's CPU, memory, load and root disk, from Prometheus's node exporter. In a container, run it as its documentation does, with the host's root mounted at /host and --path.rootfs=/host, so it reports the host's disk rather than its own.",
  placeholder: "http://192.168.1.10:9100",
  credentials: "userPass",
  signInHint: "Leave both blank unless you gave it a sign-in (basic_auth_users in its web configuration file).",
  images: ["node-exporter"],
  noWebUi: true,
  liveMs: 15_000,
  auth: { type: "basic" },
  requests: { metrics: { path: "/metrics", format: "prometheus" } },
  probe: {
    from: "metrics",
    expect: "node_exporter_build_info",
    version: { metric: "node_exporter_build_info", label: "version" },
    host: { metric: "node_uname_info", label: "nodename" },
    caution: {
      metric: ['node_filesystem_size_bytes{mountpoint=~"/etc/hostname|/etc/hosts"}', 'node_filesystem_size_bytes{mountpoint="/",fstype="overlay"}'],
      unless: 'node_filesystem_size_bytes{mountpoint="/",fstype!="overlay"}',
      says: "It runs in a container and can't see the host's root disk: mount the host's root at /host and start it with --path.rootfs=/host",
    },
  },
  fields: [
    {
      label: "CPU",
      from: "metrics",
      metric: 'node_cpu_seconds_total{mode!~"idle|iowait"}',
      rate: true,
      per: { metric: "node_cpu_seconds_total", rate: true },
      format: "ratio",
      decimals: 0,
    },
    { label: "Memory", from: "metrics", metric: "node_memory_MemAvailable_bytes", per: { metric: "node_memory_MemTotal_bytes" }, complement: true, format: "ratio", decimals: 0 },
    { label: "Load (5 min)", from: "metrics", metric: "node_load5", decimals: 2 },
    { label: "Root disk", ...ROOT_USED, format: "ratio", decimals: 0, missing: "Can't see the root disk" },
  ],
  health: [{ ...ROOT_USED, test: ">= 0.95", says: "The root disk is over 95% full", well: "The root disk is under 95% full" }],
});
