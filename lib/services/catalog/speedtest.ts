// Speedtest Tracker (#755): its latest result, through its API (v1) with a
// token.
import { defineLite } from "./schema";

export const speedtest = defineLite({
  id: "speedtest",
  label: "Speedtest Tracker",
  tagline: "Internet speed",
  icon: "speedtest-tracker",
  group: "Network",
  intro: "The latest speed test: download, upload and ping.",
  placeholder: "http://192.168.1.10:8080",
  credentials: "apiKey",
  keyLabel: "API token",
  keyHint: "Speedtest Tracker → API tokens, with permission to read results.",
  images: ["speedtest-tracker"],
  webPorts: [80, 8080],
  liveMs: 300_000,
  auth: { type: "bearer" },
  requests: {
    latest: { path: "/api/v1/results/latest" },
  },
  probe: { from: "latest", expect: "$.data" },
  fields: [
    { label: "Download", from: "latest", path: "$.data.download_bits", format: "bits" },
    { label: "Upload", from: "latest", path: "$.data.upload_bits", format: "bits" },
    { label: "Ping", from: "latest", path: "$.data.ping", format: "ms", decimals: 0 },
  ],
  // The latest result may be one that failed, or is still running, with no
  // speeds: its fields are then empty. `healthy` is null without
  // thresholds set.
  health: [
    { from: "latest", path: "$.data.status", test: '== "failed"', says: "The last speed test failed", well: "The last speed test didn't fail", names: "{data.message}", known: "{status}" },
    // Where the thresholds are set, which nothing here offers (#916).
    { from: "latest", path: "$.data.healthy", test: "== false", says: "The last test was below the thresholds set in Speedtest Tracker", well: "The last test wasn't below a threshold set in Speedtest Tracker" },
  ],
});
