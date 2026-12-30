// Glances (#755): its REST API, version 5 (Glances 5), falling back to
// version 4 (Glances 4), which answers the same questions in a slightly
// different shape. Open unless it was given a password, which it then asks
// for as basic auth.
import { defineLite } from "./schema";

export const glances = defineLite({
  id: "glances",
  label: "Glances",
  tagline: "System monitor",
  icon: "glances",
  group: "Storage & Containers",
  intro: "The host's CPU, memory and load, and its fullest disk. Needs Glances 4 or 5 in web server mode (-w).",
  placeholder: "http://192.168.1.10:61208",
  credentials: "userPass",
  signInHint:
    "Leave both blank unless Glances asks for a password (one set with its --password option, or under [outputs] in its configuration). The username is glances unless you changed it.",
  images: ["glances"],
  webPorts: [61208],
  liveMs: 10_000,
  auth: { type: "basic" },
  requests: {
    quicklook: { path: "/api/5/quicklook", alternates: ["/api/4/quicklook"] },
    load: { path: "/api/5/load", alternates: ["/api/4/load"], optional: true },
    fs: { path: "/api/5/fs", alternates: ["/api/4/fs"], optional: true },
  },
  probe: { from: "quicklook", expect: "$.cpu" },
  fields: [
    { label: "CPU", from: "quicklook", path: "$.cpu", format: "percent", decimals: 0 },
    { label: "Memory", from: "quicklook", path: "$.mem", format: "percent", decimals: 0 },
    { label: "Load", from: "load", path: "$.min5", decimals: 2 },
    // Version 5 wraps the disks in `data`; version 4 is the list itself.
    { label: "Fullest disk", from: "fs", path: ["$.data[*].percent", "$[*].percent"], reduce: "max", format: "percent", decimals: 0 },
  ],
  health: [
    { from: "fs", path: ["$.data[*].percent", "$[*].percent"], reduce: "max", test: ">= 95", says: "A disk is nearly full ({n}%)", well: "No disk is nearly full", names: ["{mnt_point}", "{device_name}"] },
  ],
});
