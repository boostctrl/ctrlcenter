// Audiobookshelf (#755): its libraries and how many are listening, read
// with an API token, and to what (#1177): a book and its author, or an
// episode and its podcast. It doesn't say which are paused. A start on
// #817, which asks for more.
import { defineLite } from "./schema";

export const audiobookshelf = defineLite({
  id: "audiobookshelf",
  label: "Audiobookshelf",
  tagline: "Audiobooks and podcasts",
  icon: "audiobookshelf",
  group: "Media",
  intro: "Its libraries, how many people are listening now, and to what.",
  placeholder: "http://192.168.1.10:13378",
  credentials: "apiKey",
  keyLabel: "API key",
  keyHint: "Audiobookshelf → Settings → API Keys (version 2.26 or later). The key acts as the user you choose for it, who must be an admin for the listening count.",
  images: ["audiobookshelf"],
  webPorts: [80, 13378],
  liveMs: 30_000,
  auth: { type: "bearer" },
  requests: {
    libraries: { path: "/api/libraries" },
    online: { path: "/api/users/online", optional: true },
  },
  probe: { from: "libraries", expect: "$.libraries" },
  playing: { from: "online", path: "$.openSessions[*]", title: ["{displayTitle} · {displayAuthor}", "{displayTitle}"] },
  fields: [
    { label: "Listening", from: "online", path: "$.openSessions[*]", reduce: "count" },
    { label: "Libraries", from: "libraries", path: "$.libraries[*]", reduce: "count" },
    { label: "Online", from: "online", path: "$.usersOnline[*]", reduce: "count" },
  ],
});
