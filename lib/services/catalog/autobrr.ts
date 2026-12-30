// autobrr: its API, with one of its API keys in a header, read-only to what
// the card reads (its keys have a permission for each part). The releases
// it pushed on in the last seven days, today's included, by how each push
// went: approved, or errored (its download client or webhook couldn't be
// reached, or failed). An IRC network that's on but isn't connected and in
// its channels misses every announce, so it's red; a push that errored is
// amber, as the next may well go through. The week's numbers came in
// autobrr 1.84; before it, the tile would fail on them.
import { defineLite } from "./schema";

export const autobrr = defineLite({
  id: "autobrr",
  label: "autobrr",
  tagline: "Release automation",
  icon: "autobrr",
  group: "Downloads",
  intro: "The releases it sent on this week, its filters and IRC networks, a network that's down, and pushes that errored.",
  placeholder: "http://192.168.1.10:7474",
  credentials: "apiKey",
  keyHint: "autobrr → Settings → API keys → Add new (autobrr 1.84 or later), with Read-only access to Application config, Releases, Filters and IRC.",
  images: ["autobrr"],
  webPorts: [7474],
  liveMs: 60_000,
  auth: { type: "header", name: "X-API-Token" },
  requests: {
    config: { path: "/api/config" },
    activity: { path: "/api/release/stats/activity?days=7" },
    filters: { path: "/api/filters" },
    irc: { path: "/api/irc" },
  },
  probe: { from: "config", expect: "$.version", version: "$.version" },
  fields: [
    { label: "Approved this week", from: "activity", path: "$.daily[*].push_approved_count", reduce: "sum" },
    { label: "Filters on", from: "filters", path: "$[*].enabled", reduce: "count", where: "== true" },
    { label: "IRC networks", from: "irc", path: "$[*].enabled", reduce: "count", where: "== true" },
  ],
  // Its networks rejoin after a restart, and read as down until they have.
  alertAfter: 2,
  health: [
    {
      from: "irc",
      path: "$[*]",
      reduce: "count",
      where: [".enabled == true", ".healthy == false"],
      test: "> 0",
      says: "{n} IRC {network is|networks are} down",
      names: "{name}",
    },
    {
      from: "activity",
      path: "$.daily[*].push_error_count",
      reduce: "sum",
      test: "> 0",
      says: "{n} {push|pushes} errored this week",
      well: "No push has errored this week",
      warn: true,
    },
  ],
});
