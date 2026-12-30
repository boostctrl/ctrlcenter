// Prowlarr (#755): the Servarr API (v1), as a lite integration: its
// indexers and the ones it has had to set aside. It sets one aside for a
// minute after a failure, five after a second, and longer each time after
// (its IndexerStatus list is those set aside now), and goes on with the
// rest: worth a look rather than red (#1081), and an alert once it has
// lasted. All of them failing is one of its checks at error, which is red.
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
    // Each by its indexer's id, whose name the list of them has.
    failing: { path: "/api/v1/indexerstatus", named: { at: "$", by: "indexerId", from: "indexers", path: "$[*]", id: "id", name: "name" } },
    health: { path: "/api/v1/health" },
  },
  probe: { from: "status", expect: "$.version", version: "$.version" },
  fields: [
    { label: "Indexers on", one: "Indexer on", from: "indexers", path: "$[*].enable", reduce: "count", where: "== true" },
    { label: "Failing", from: "failing", path: "$[*]", reduce: "count" },
    { label: "Warnings", from: "health", path: "$[*].type", reduce: "count", where: '!= "ok"' },
  ],
  alertAfter: 10,
  health: [
    { from: "failing", path: "$[*]", reduce: "count", test: "> 0", says: "{n} {indexer is|indexers are} failing", names: "{name}", warn: true },
    { from: "health", path: "$[*]", reduce: "count", where: '.type == "error"', test: "> 0", says: "{n} health {check is|checks are} failing", well: "No health check reports an error", names: "{message}", known: "{source}" },
  ],
  noted: [{ from: "health", path: "$[*]", reduce: "count", where: ['.type != "ok"', '.type != "error"'], test: "> 0", says: "{n} health {warning|warnings}", names: "{message}" }],
});
