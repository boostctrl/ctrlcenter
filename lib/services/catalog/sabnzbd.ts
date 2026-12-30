// SABnzbd (#1131): its API (`/api?mode=…&output=json`), with the key as a
// query parameter. It answers its numbers as strings ("12.50"), which the
// fields read as numbers. Its free space comes first after the speed, as a
// problem's line takes the last field's place, and SABnzbd pauses itself
// when the disk fills; a pause and its warnings are amber, often chosen.
import { defineLite } from "./schema";

export const sabnzbd = defineLite({
  id: "sabnzbd",
  label: "SABnzbd",
  tagline: "Usenet downloads",
  icon: "sabnzbd",
  group: "Downloads",
  intro: "Its download speed, what's in the queue and left to fetch, its free space, and whether it's paused or warning.",
  placeholder: "http://192.168.1.10:8080",
  credentials: "apiKey",
  keyHint: "SABnzbd → Config → General → Security → API Key.",
  images: ["sabnzbd"],
  webPorts: [8080],
  liveMs: 10_000,
  auth: { type: "query", name: "apikey" },
  requests: {
    queue: { path: "/api?mode=queue&output=json&limit=1" },
    warnings: { path: "/api?mode=warnings&output=json", optional: true },
  },
  probe: { from: "queue", expect: "$.queue.version", version: "$.queue.version" },
  fields: [
    // In kilobytes a second.
    { label: "Down", from: "queue", path: "$.queue.kbpersec", format: "rate", scale: 1024 },
    { label: "Free space", from: "queue", path: "$.queue.diskspace1", format: "bytes", scale: 1024 ** 3 },
    { label: "Left", from: "queue", path: "$.queue.mbleft", format: "bytes", scale: 1024 ** 2 },
    { label: "In the queue", from: "queue", path: "$.queue.noofslots_total" },
  ],
  health: [
    { from: "queue", path: "$.queue.paused", test: "== true", says: "Downloads are paused", well: "Downloads aren't paused", warn: true },
    { from: "warnings", path: "$.warnings[*]", reduce: "count", test: "> 0", says: "{n} {warning|warnings}", well: "It has no warnings", names: "{text}", warn: true },
  ],
});
