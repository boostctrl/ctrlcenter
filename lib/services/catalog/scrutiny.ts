// Scrutiny (#755): its summary of every drive's SMART state, open to
// whoever reaches its web UI. A drive's device_status is a set of flags:
// 1 failed SMART, 2 failed Scrutiny's own thresholds (a later flag, 8,
// marks one passed by override, so it's read by bits, not as "not 0").
// Archived drives aren't counted.
import { defineLite } from "./schema";

const DRIVES = "$.data.summary.*.device";
const KEPT = ".archived != true";
// Failing, and still in use: a failed drive that was pulled and archived
// no longer keeps the tile red (#854).
const FAILING = [KEPT, ".device_status & 3"];

export const scrutiny = defineLite({
  id: "scrutiny",
  label: "Scrutiny",
  tagline: "Drive health",
  icon: "scrutiny",
  group: "Storage & Containers",
  intro: "How many drives it watches, any failing their SMART checks, and the hottest one.",
  placeholder: "http://192.168.1.10:8080",
  credentials: "none",
  images: ["scrutiny", "scrutiny-web", "scrutiny-omnibus"],
  webPorts: [8080],
  liveMs: 300_000,
  requests: {
    summary: { path: "/api/summary" },
  },
  probe: { from: "summary", expect: "$.data.summary" },
  fields: [
    { label: "Failing", from: "summary", path: DRIVES, reduce: "count", where: FAILING },
    { label: "Drives", from: "summary", path: DRIVES, reduce: "count", where: KEPT },
    { label: "Hottest", from: "summary", path: "$.data.summary.*.smart.temp", reduce: "max", format: "celsius" },
  ],
  health: [
    {
      from: "summary",
      path: DRIVES,
      reduce: "count",
      where: FAILING,
      test: "> 0",
      says: "{n} {drive is|drives are} failing SMART checks",
      // What it's called in Scrutiny, else its device's name (sda).
      names: ["{friendly_name}", "{label}", "{device_name}"],
      pressing: true,
    },
  ],
});
