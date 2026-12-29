// Changedetection.io (#1131): its API, with the key in a header (API
// access is on by default). A failing watch is amber (a page that's down
// for a while is common), said by its rule rather than a field as well.
import { defineLite } from "./schema";

export const changedetection = defineLite({
  id: "changedetection",
  label: "Changedetection.io",
  tagline: "Web page watcher",
  icon: "changedetection",
  group: "Network",
  intro: "The pages it watches, the changes not looked at yet, and the watches that are failing.",
  placeholder: "http://192.168.1.10:5000",
  credentials: "apiKey",
  keyHint: "Changedetection.io → Settings → API → API key.",
  images: ["changedetection.io", "changedetection"],
  webPorts: [5000],
  liveMs: 300_000,
  auth: { type: "header", name: "x-api-key" },
  requests: {
    info: { path: "/api/v1/systeminfo" },
    watches: { path: "/api/v1/watch" },
  },
  probe: { from: "info", expect: "$.version", version: "$.version" },
  fields: [
    { label: "Watching", from: "info", path: "$.watch_count" },
    { label: "Changed", from: "watches", path: "$.*", reduce: "count", where: [".viewed == false", ".last_changed > 0"] },
  ],
  health: [
    {
      from: "watches",
      path: "$.*",
      reduce: "count",
      where: ".last_error != false",
      test: "> 0",
      says: "{n} {watch is|watches are} failing",
      names: ["{title}", "{page_title}", "{url}"],
      warn: true,
    },
  ],
});
