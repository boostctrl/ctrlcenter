// Gatus: its API's endpoint statuses, each with its latest result only
// (pageSize=1); an endpoint is failing when that result failed its
// conditions. Open unless its configuration sets security.basic, which it
// then asks for as basic auth. Its answers don't say its version. Until its
// first check is done, or with suites alone, it lists no endpoints.
import { defineLite } from "./schema";

export const gatus = defineLite({
  id: "gatus",
  label: "Gatus",
  tagline: "Uptime checks",
  icon: "gatus",
  group: "Network",
  intro: "How many of the endpoints it checks are up, and the ones failing their checks now.",
  placeholder: "http://192.168.1.10:8080",
  credentials: "userPass",
  signInHint:
    "Leave both blank unless Gatus asks for a sign-in (security.basic in its configuration). One that signs in through an OpenID provider can't be read.",
  images: ["gatus"],
  webPorts: [8080],
  liveMs: 60_000,
  auth: { type: "basic" },
  requests: {
    statuses: { path: "/api/v1/endpoints/statuses?pageSize=1" },
  },
  probe: { from: "statuses", expect: "$[0].key", emptyList: true },
  fields: [
    { label: "Up", from: "statuses", path: "$[*].results[-1].success", reduce: "count", where: "== true" },
    { label: "Endpoints", from: "statuses", path: "$[*]", reduce: "count" },
  ],
  // A check that fails once is often fine at the next.
  alertAfter: 2,
  health: [
    {
      from: "statuses",
      path: "$[*]",
      reduce: "count",
      where: ".results[-1].success == false",
      test: "> 0",
      says: "{n} {endpoint is|endpoints are} failing",
      names: ["{group}/{name}", "{name}"],
    },
  ],
  listed: {
    title: "Endpoints",
    from: "statuses",
    path: "$[*]",
    names: ["{group}/{name}", "{name}"],
    is: [
      { where: ".results[-1].success == true", says: "Up", tone: "up" },
      { where: ".results[-1].success == false", says: "Failing", tone: "down" },
    ],
  },
});
