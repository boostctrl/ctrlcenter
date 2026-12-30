// Syncthing (#1131): its REST API, with the key in a header.
import { defineLite } from "./schema";

export const syncthing = defineLite({
  id: "syncthing",
  label: "Syncthing",
  tagline: "File sync",
  icon: "syncthing",
  group: "Storage & Containers",
  intro: "The devices it's connected to, its folders, and the errors it has raised.",
  placeholder: "http://192.168.1.10:8384",
  credentials: "apiKey",
  keyHint: "Syncthing → Actions → Settings → General → API Key.",
  images: ["syncthing"],
  webPorts: [8384],
  liveMs: 60_000,
  auth: { type: "header", name: "X-API-Key" },
  requests: {
    version: { path: "/rest/system/version" },
    connections: { path: "/rest/system/connections" },
    folders: { path: "/rest/config/folders" },
    errors: { path: "/rest/system/error", optional: true },
  },
  probe: { from: "version", expect: "$.version", version: "$.version" },
  fields: [
    { label: "Connected", from: "connections", path: "$.connections.*.connected", reduce: "count", where: "== true" },
    { label: "Devices", from: "connections", path: "$.connections.*", reduce: "count" },
    { label: "Folders", from: "folders", path: "$[*]", reduce: "count" },
  ],
  health: [{ from: "errors", path: "$.errors[*]", reduce: "count", test: "> 0", says: "{n} {error needs|errors need} a look", names: "{message}" }],
});
