// Immich (#755): the server's statistics, read with an admin's API key.
import { defineLite } from "./schema";

export const immich = defineLite({
  id: "immich",
  label: "Immich",
  tagline: "Photos and videos",
  icon: "immich",
  group: "Media",
  intro: "How many photos and videos it holds, and the space they take.",
  placeholder: "http://192.168.1.10:2283",
  credentials: "apiKey",
  keyHint: "Immich → Account settings → API keys, made by an admin (the statistics are an admin's to read).",
  images: ["immich-server", "immich"],
  webPorts: [2283],
  liveMs: 300_000,
  auth: { type: "header", name: "x-api-key" },
  requests: {
    stats: { path: "/api/server/statistics" },
  },
  probe: { from: "stats", expect: "$.photos" },
  fields: [
    { label: "Photos", one: "Photo", from: "stats", path: "$.photos", format: "compact", none: "No photos yet" },
    { label: "Videos", from: "stats", path: "$.videos", format: "compact" },
    { label: "Storage", from: "stats", path: "$.usage", format: "bytes" },
    { label: "Users", from: "stats", path: "$.usageByUser[*]", reduce: "count" },
  ],
});
