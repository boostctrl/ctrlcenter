// What the Servarr family's lite entries share (#755): the Servarr API
// (v1), as Lidarr speaks it, read the same way for each (Readarr's went
// with it, #1129). Not a definition of its own.
import type { LiteDefinitionInput } from "./schema";

// The checks whose warning means nothing is found or fetched, by the name
// each gives as its `source`: an indexer or a download client set aside, or
// none to use. Its message is in the language it's set to, so it isn't gone
// by. The rest are routine (an update, a sorting setting), and a missing
// root folder is always at error.
const STOPS_DOWNLOADS = [
  "IndexerRssCheck",
  "IndexerSearchCheck",
  "IndexerStatusCheck",
  "IndexerLongTermStatusCheck",
  "DownloadClientCheck",
  "DownloadClientStatusCheck",
];

export const servarr = {
  group: "Downloads",
  intro: "The download queue, what's missing, and its health warnings.",
  credentials: "apiKey",
  liveMs: 60_000,
  auth: { type: "header", name: "X-Api-Key" },
  requests: {
    status: { path: "/api/v1/system/status" },
    queue: { path: "/api/v1/queue?pageSize=1" },
    missing: { path: "/api/v1/wanted/missing?pageSize=1", optional: true },
    health: { path: "/api/v1/health" },
    // A kind of event at a time: all of a busy week's, an import listed again
    // for every track, came to more than an answer may be (#1081).
    grabbed: { path: "/api/v1/history/since?date={weekAgo}&eventType=grabbed", optional: true },
    imported: { path: "/api/v1/history/since?date={weekAgo}&eventType=downloadImported", optional: true },
  },
  probe: { from: "status", expect: "$.version", version: "$.version" },
  fields: [
    { label: "In the queue", from: "queue", path: "$.totalRecords" },
    { label: "Missing", from: "missing", path: "$.totalRecords" },
    { label: "Warnings", from: "health", path: "$[*].type", reduce: "count", where: '!= "ok"' },
    // Albums, for the deck's Library (#1081), which adds the two up.
    { label: "Imported this week", from: "imported", path: "$[*]", reduce: "count", where: '.eventType == "downloadImported"' },
    { label: "Grabbed this week", from: "grabbed", path: "$[*]", reduce: "count", where: '.eventType == "grabbed"' },
  ],
  health: [
    { from: "health", path: "$[*]", reduce: "count", where: '.type == "error"', test: "> 0", says: "{n} health {check is|checks are} failing", well: "No health check reports an error", names: "{message}", known: "{source}" },
    // Amber, and not sent, as Sonarr's and Radarr's are (#804, #1081).
    {
      from: "health",
      path: "$[*]",
      reduce: "count",
      where: ['.type == "warning"', `.source in ${JSON.stringify(STOPS_DOWNLOADS)}`],
      test: "> 0",
      says: "Downloads may be held up",
      well: "None of its warnings hold up downloads",
      names: "{message}",
      warn: true,
      alerts: false,
    },
  ],
  // The routine ones, which its figure counts too (#1442).
  noted: [
    {
      from: "health",
      path: "$[*]",
      reduce: "count",
      where: ['.type != "ok"', '.type != "error"', `.source not in ${JSON.stringify(STOPS_DOWNLOADS)}`],
      test: "> 0",
      says: "{n} routine {warning|warnings}",
      names: "{message}",
    },
  ],
} satisfies Partial<LiteDefinitionInput>;
