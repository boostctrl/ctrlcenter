// NZBGet (#1131): its JSON-RPC API (`/jsonrpc`), signed in with the web
// UI's username and password as basic auth.
import { defineLite } from "./schema";

const call = (method: string, params: unknown[] = []) => ({ path: "/jsonrpc", method: "POST" as const, body: { method, params, id: 1 } });

export const nzbget = defineLite({
  id: "nzbget",
  label: "NZBGet",
  tagline: "Usenet downloads",
  icon: "nzbget",
  group: "Downloads",
  intro: "Its download speed, what's in the queue and left to fetch, its free space, and whether it's paused.",
  placeholder: "http://192.168.1.10:6789",
  credentials: "userPass",
  signInHint: "The username and password its web page asks for (Settings → Security). Its restricted user is enough.",
  images: ["nzbget"],
  webPorts: [6789],
  liveMs: 10_000,
  auth: { type: "basic" },
  requests: {
    version: call("version"),
    status: call("status"),
    groups: call("listgroups", [0]),
  },
  probe: { from: "version", expect: "$.result", version: "$.result" },
  fields: [
    // In bytes a second.
    { label: "Down", from: "status", path: "$.result.DownloadRate", format: "rate" },
    // Free space before the rest, as a pause's line takes the last one's place.
    { label: "Free space", from: "status", path: "$.result.FreeDiskSpaceMB", format: "bytes", scale: 1024 ** 2 },
    { label: "Left", from: "status", path: "$.result.RemainingSizeMB", format: "bytes", scale: 1024 ** 2 },
    { label: "In the queue", from: "groups", path: "$.result[*]", reduce: "count" },
  ],
  health: [{ from: "status", path: "$.result.DownloadPaused", test: "== true", says: "Downloads are paused", well: "Downloads aren't paused", warn: true }],
});
