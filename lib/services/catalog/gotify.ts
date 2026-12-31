// Gotify: its REST API, with a client's token in a header. An application's
// token only sends, so it's refused. The newest message comes first, and only
// when it came is read: never its title or its text, which can say anything.
// Its version is on a page open to anyone, so Test connection reads the
// messages as well, which need the token.
import { defineLite } from "./schema";

export const gotify = defineLite({
  id: "gotify",
  label: "Gotify",
  tagline: "Push notifications",
  icon: "gotify",
  group: "Network",
  intro: "How long ago the last message came, and how many applications send to it and clients listen. Never what a message says.",
  placeholder: "http://192.168.1.10:8070",
  credentials: "apiKey",
  keyLabel: "Client token",
  keyHint: "Gotify → Clients → Create client. An application's token can only send, so it won't do. It reads when that user's last message came, never what it says, and counts their applications and clients.",
  images: ["gotify/server", "gotify"],
  webPorts: [80],
  liveMs: 60_000,
  auth: { type: "header", name: "X-Gotify-Key" },
  requests: {
    version: { path: "/version" },
    newest: { path: "/message?limit=1" },
    applications: { path: "/application", optional: true },
    clients: { path: "/client", optional: true },
  },
  probe: { from: "version", expect: "$.version", version: "$.version", signedIn: "newest" },
  fields: [
    { label: "Last message", from: "newest", path: "$.messages[0].date", format: "since", missing: "No messages yet" },
    { label: "Applications", from: "applications", path: "$[*]", reduce: "count" },
    { label: "Clients", from: "clients", path: "$[*]", reduce: "count" },
  ],
});
