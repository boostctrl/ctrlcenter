// Bazarr (#1131): its API, with the key in a header. Its badges are what
// its sidebar counts: what's still missing subtitles, its health warnings
// (`status`), and the providers it has had to rest. Both are amber, as an
// *arr's warnings are, the health warnings first: a fresh install has two.
import { defineLite } from "./schema";

export const bazarr = defineLite({
  id: "bazarr",
  label: "Bazarr",
  tagline: "Subtitles",
  icon: "bazarr",
  group: "Downloads",
  intro: "The episodes and films still missing subtitles, its health warnings, and the providers it has had to rest.",
  placeholder: "http://192.168.1.10:6767",
  credentials: "apiKey",
  keyHint: "Bazarr → Settings → General → Security → API Key.",
  images: ["bazarr"],
  webPorts: [6767],
  liveMs: 60_000,
  auth: { type: "header", name: "X-API-KEY" },
  requests: {
    status: { path: "/api/system/status" },
    badges: { path: "/api/badges" },
    // Which ones, for its page (#1442). A provider that isn't resting is
    // "Good".
    issues: { path: "/api/system/health" },
    providers: { path: "/api/providers" },
  },
  probe: { from: "status", expect: "$.data.bazarr_version", version: "$.data.bazarr_version" },
  fields: [
    { label: "Episodes to subtitle", one: "Episode to subtitle", from: "badges", path: "$.episodes", format: "compact" },
    { label: "Films to subtitle", from: "badges", path: "$.movies", format: "compact" },
  ],
  health: [
    {
      from: "badges",
      path: "$.status",
      test: "> 0",
      says: "{n} health {warning|warnings}",
      well: "It has no health warnings",
      which: { from: "issues", path: "$.data[*]", names: ["{object}: {issue}", "{object}"] },
      warn: true,
    },
    {
      from: "badges",
      path: "$.providers",
      test: "> 0",
      says: "{n} {provider is|providers are} resting",
      which: { from: "providers", path: "$.data[*]", where: '.status != "Good"', names: ["{name}: {status}, back {retry}", "{name}"] },
      warn: true,
    },
  ],
});
