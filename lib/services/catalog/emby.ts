// Emby: its REST API, which Jellyfin's grew from, with an API key in a
// header. What's playing (sessions active in the last 16 minutes, as
// Jellyfin's are read), called what Jellyfin's page calls it (#1177), and
// what its libraries hold.
import { defineLite } from "./schema";

export const emby = defineLite({
  id: "emby",
  label: "Emby",
  tagline: "Media server",
  icon: "emby",
  group: "Media",
  intro: "What's playing now, by title, and how much of it is transcoding, and the films and shows in its libraries.",
  placeholder: "http://192.168.1.10:8096",
  credentials: "apiKey",
  keyHint: "Emby → Settings (the gear) → Advanced → Api Keys → New Api Key, named CtrlCenter.",
  images: ["emby", "embyserver"],
  webPorts: [8096],
  liveMs: 30_000,
  auth: { type: "header", name: "X-Emby-Token" },
  requests: {
    info: { path: "/emby/System/Info" },
    sessions: { path: "/emby/Sessions?ActiveWithinSeconds=960" },
    counts: { path: "/emby/Items/Counts" },
  },
  probe: { from: "info", expect: "$.Version", version: "$.Version", server: "$.Id", host: "$.ServerName" },
  playing: {
    from: "sessions",
    path: "$[*]",
    where: ".NowPlayingItem != null",
    title: [
      "{NowPlayingItem.SeriesName} · S{NowPlayingItem.ParentIndexNumber:2}E{NowPlayingItem.IndexNumber:2} · {NowPlayingItem.Name}",
      "{NowPlayingItem.SeriesName} · {NowPlayingItem.Name}",
      "{NowPlayingItem.AlbumArtist} · {NowPlayingItem.Name}",
      "{NowPlayingItem.Name} ({NowPlayingItem.ProductionYear})",
      "{NowPlayingItem.Name}",
    ],
    paused: ".PlayState.IsPaused == true",
    transcoding: '.PlayState.PlayMethod == "Transcode"',
    how: ".PlayState.PlayMethod != null",
    details: "emby",
  },
  fields: [
    { label: "Streams", one: "Stream", from: "sessions", path: "$[*].NowPlayingItem", reduce: "count", where: "!= null" },
    // Of the streams: a session that stopped keeps its last PlayMethod.
    { label: "Transcoding", of: "Streams", from: "sessions", path: "$[*]", reduce: "count", where: [".NowPlayingItem != null", '.PlayState.PlayMethod == "Transcode"'] },
    { label: "Movies", from: "counts", path: "$.MovieCount", format: "compact" },
    { label: "Shows", from: "counts", path: "$.SeriesCount", format: "compact" },
    // For the Streams page's paused count (#1116's try-out), past the
    // three lines its card shows.
    { label: "Paused", of: "Streams", from: "sessions", path: "$[*]", reduce: "count", where: [".NowPlayingItem != null", ".PlayState.IsPaused == true"] },
  ],
});
