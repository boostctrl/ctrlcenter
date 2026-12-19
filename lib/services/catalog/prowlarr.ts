// Prowlarr (#755): the Servarr API (v1), as a lite integration: its
// indexers and the ones it has had to set aside.
import { defineLite } from "./schema";

export const prowlarr = defineLite({
  id: "prowlarr",
  label: "Prowlarr",
  tagline: "Indexers",
  icon: "prowlarr",
  group: "Downloads",
  intro: "Its indexers, the ones failing, and its health warnings.",
  placeholder: "http://192.168.1.10:9696",
  credentials: "apiKey",
  keyHint: "Prowlarr → Settings → General → API Key.",
  images: ["prowlarr"],
  webPorts: [9696],
  liveMs: 60_000,
  auth: { type: "header", name: "X-Api-Key" },
  requests: {
    status: { path: "/api/v1/system/status" },
    indexers: { path: "/api/v1/indexer" },
    failing: { path: "/api/v1/indexerstatus" },
    health: { path: "/api/v1/health" },
  },
  probe: { from: "status", expect: "$.version", version: "$.version" },
  fields: [
    { label: "Indexers on", one: "Indexer on", from: "indexers", path: "$[*].enable", reduce: "count", where: "== true" },
    { label: "Failing", from: "failing", path: "$[*]", reduce: "count" },
    { label: "Warnings", from: "health", path: "$[*].type", reduce: "count", where: '!= "ok"' },
  ],
  health: [
    { from: "failing", path: "$[*]", reduce: "count", test: "> 0", says: "{n} {indexer is|indexers are} failing" },
    { from: "health", path: "$[*].type", reduce: "count", where: '== "error"', test: "> 0", says: "{n} health {check is|checks are} failing" },
  ],
});
