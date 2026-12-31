// Navidrome: its Subsonic API, which any of its users may read, with the
// username and password in the body of each request, a web form, rather than
// in the address, where a proxy in front would log them. (Its own API counts
// the library for its admins alone.) A refused sign-in is a 200 with an error
// inside. What's playing is by title alone: the reply names who and on what,
// which isn't read. A scan's error isn't either: one that says what's playing
// has no health rules.
import { defineLite } from "./schema";

export const navidrome = defineLite({
  id: "navidrome",
  label: "Navidrome",
  tagline: "Music",
  icon: "navidrome",
  group: "Media",
  intro: "How many people are listening now, and to what, by title. The songs in its library, and how long ago it last looked for new ones.",
  placeholder: "http://192.168.1.10:4533",
  credentials: "userPass",
  signInHint: "Any of Navidrome's users will do: make one for CtrlCenter that isn't an admin. The songs counted are the whole library's.",
  images: ["navidrome/navidrome", "navidrome"],
  webPorts: [4533],
  liveMs: 30_000,
  auth: { type: "form", fields: { u: "{username}", p: "{password}", v: "1.16.1", c: "CtrlCenter", f: "json" } },
  // Its codes for a sign-in that's missing, wrong, or of a kind it won't take.
  refused: { path: '$["subsonic-response"].error.code', test: "in [10, 40, 41, 42, 43, 44, 50]" },
  requests: {
    scan: { path: "/rest/getScanStatus", method: "POST" },
    playing: { path: "/rest/getNowPlaying", method: "POST", optional: true },
  },
  probe: { from: "scan", expect: '$["subsonic-response"].scanStatus.count', version: '$["subsonic-response"].serverVersion' },
  playing: { from: "playing", path: '$["subsonic-response"].nowPlaying.entry[*]', title: ["{artist} · {title}", "{title}"], paused: '.state == "paused"' },
  fields: [
    { label: "Listening", from: "playing", path: '$["subsonic-response"].nowPlaying.entry[*]', reduce: "count" },
    { label: "Songs", one: "Song", from: "scan", path: '$["subsonic-response"].scanStatus.count' },
    // While it scans, what it has counted is of the songs found so far.
    { label: "Last scan", from: "scan", path: '$["subsonic-response"].scanStatus.lastScan', format: "since", missing: "Not scanned yet", state: [{ where: ".scanning == true", says: "Scanning now" }] },
  ],
});
