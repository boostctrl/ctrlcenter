// Kavita: its API, with one of a user's Auth Keys in a header (Kavita 0.9
// or later: 0.8's API key isn't taken there), an admin's, as the server's
// statistics are an admin's to read. Test connection reads its version,
// which needs an admin's key too: a reader's gets 403.
import { defineLite } from "./schema";

export const kavita = defineLite({
  id: "kavita",
  label: "Kavita",
  tagline: "Comics and books",
  icon: "kavita",
  group: "Media",
  intro: "The series, volumes and files in its libraries, and the space they take.",
  placeholder: "http://192.168.1.10:5000",
  credentials: "apiKey",
  keyLabel: "Auth key",
  keyHint: "Kavita → Settings → Auth Keys / OPDS → New (Kavita 0.9 or later), signed in as an admin: the server's statistics are an admin's to read.",
  images: ["kavita"],
  webPorts: [5000],
  liveMs: 300_000,
  auth: { type: "header", name: "x-api-key" },
  requests: {
    info: { path: "/api/Server/server-info-slim" },
    stats: { path: "/api/Stats/server/stats" },
  },
  probe: { from: "info", expect: "$.kavitaVersion", version: "$.kavitaVersion" },
  fields: [
    { label: "Series", from: "stats", path: "$.seriesCount", format: "compact", none: "No series yet" },
    { label: "Volumes", from: "stats", path: "$.volumeCount", format: "compact" },
    { label: "Files", from: "stats", path: "$.totalFiles", format: "compact" },
    { label: "Size", from: "stats", path: "$.totalSize", format: "bytes" },
  ],
});
