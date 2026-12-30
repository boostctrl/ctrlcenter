// PeaNUT: what Network UPS Tools (NUT) says of each UPS, through its web page's
// API, with that page's sign-in unless it's turned off. Of several, the
// emptiest battery, the heaviest load and the one that would run out first. A
// UPS's status is several words ("OB DISCHRG LB"): on battery, low, a battery
// to replace. One it can't read stays in the list with a status that says so,
// and none of the figures.
import { defineLite } from "./schema";

export const peanut = defineLite({
  id: "peanut",
  label: "PeaNUT",
  tagline: "Battery backup (UPS)",
  icon: "peanut",
  group: "Storage & Containers",
  intro: "How full your UPS's battery is, how much it carries and how long it would last, with an alert when the power goes. Of several, the emptiest, the most loaded and the shortest. It reads through PeaNUT, a page for Network UPS Tools.",
  placeholder: "http://192.168.1.10:8080",
  credentials: "userPass",
  signInHint: "What you sign in to PeaNUT with. Leave both blank if it asks for none.",
  images: ["brandawg93/peanut", "peanut"],
  webPorts: [8080],
  liveMs: 15_000,
  auth: { type: "basic" },
  requests: {
    // `meta` adds each one's name in NUT.
    devices: { path: "/api/v1/devices?meta=true" },
    info: { path: "/api/v1/info", optional: true },
  },
  probe: { from: "devices", expect: '$[0]["ups.status"]', emptyList: true, version: "$.version", versionFrom: "info" },
  fields: [
    { label: "Battery", from: "devices", path: '$[*]["battery.charge"]', reduce: "min", format: "percent", decimals: 0 },
    { label: "Load", from: "devices", path: '$[*]["ups.load"]', reduce: "max", format: "percent", decimals: 0, missing: "Your UPS doesn't say" },
    { label: "Battery time", from: "devices", path: '$[*]["battery.runtime"]', reduce: "min", format: "duration", missing: "Your UPS doesn't say" },
  ],
  alertAfter: 2,
  health: [
    { from: "devices", path: "$[*]", reduce: "count", where: '["ups.status"] has "OB"', names: ["{peanut.device_id}", "{device.model}"], test: "> 0", says: "{n} {UPS is|UPSes are} on battery", pressing: true },
    { from: "devices", path: "$[*]", reduce: "count", where: '["ups.status"] has "LB"', names: ["{peanut.device_id}", "{device.model}"], test: "> 0", says: "{n} UPS {battery is|batteries are} nearly empty", pressing: true },
    {
      from: "devices",
      path: "$[*]",
      reduce: "count",
      where: '["ups.status"] == "Device Unreachable"',
      names: ["{peanut.device_id}", "{device.model}"],
      test: "> 0",
      says: "{n} {UPS doesn't|UPSes don't} answer",
      well: "Every UPS answers",
    },
    { from: "devices", path: "$[*]", reduce: "count", where: '["ups.status"] has "RB"', names: ["{peanut.device_id}", "{device.model}"], test: "> 0", says: "{n} {UPS needs|UPSes need} a new battery", warn: true },
  ],
});
