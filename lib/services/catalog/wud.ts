// What's Up Docker: its REST API, with one of its accounts by basic auth.
// Every container it watches, whether it has found a newer image for it (one
// that's snoozed or cooling down has none, as on its own page), and the ones
// it couldn't check: a registry that refuses it would read as nothing to
// update. Its version is on a page open to anyone, so Test connection reads
// the containers as well, which need the sign-in.
import { defineLite } from "./schema";

export const wud = defineLite({
  id: "wud",
  label: "What's Up Docker",
  tagline: "Container updates",
  icon: "whats-up-docker",
  group: "Storage & Containers",
  intro: "Which of your containers have an update waiting, and how many it watches. Read-only: it updates nothing.",
  placeholder: "http://192.168.1.10:3000",
  credentials: "userPass",
  signInHint: "One of its own accounts: a read-only one is enough. Leave both blank if it asks for none, as an older one may.",
  images: ["getwud/wud", "wud", "whats-up-docker"],
  webPorts: [3000],
  liveMs: 60_000,
  auth: { type: "basic" },
  requests: {
    app: { path: "/api/app" },
    containers: { path: "/api/containers" },
  },
  probe: { from: "app", expect: "$.version", version: "$.version", signedIn: "containers" },
  fields: [
    { label: "Updates", one: "Update", from: "containers", path: "$[*]", reduce: "count", where: ".updateAvailable == true", none: "Everything is up to date" },
    { label: "Containers", from: "containers", path: "$[*]", reduce: "count" },
  ],
  health: [
    {
      from: "containers",
      path: "$[*]",
      reduce: "count",
      where: ".updateAvailable == true",
      // A newer one for the same container is another update.
      names: ["{displayName} {result.tag}", "{name}"],
      known: "{name} {updateKind.remoteValue}",
      test: "> 0",
      says: "{n} {container has|containers have} an update",
      well: "Every container is up to date",
      news: { id: "update", label: "A container has an update", hint: "What's Up Docker finds a newer image for a container it watches, and again when there's a newer one still. Cleared when they're all up to date." },
    },
    {
      from: "containers",
      path: "$[*]",
      reduce: "count",
      where: ".error.message != null",
      names: ["{displayName}", "{name}"],
      test: "> 0",
      says: "{n} {container|containers} couldn't be checked",
      well: "Every container could be checked",
      warn: true,
    },
  ],
});
