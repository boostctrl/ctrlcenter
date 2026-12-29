// Komga (#1131): its API, with one of its API keys (Komga 1.20 or later)
// in a header.
import { defineLite } from "./schema";

export const komga = defineLite({
  id: "komga",
  label: "Komga",
  tagline: "Comics and books",
  icon: "komga",
  group: "Media",
  intro: "Its libraries, series and books, and any library whose folder it can't reach.",
  placeholder: "http://192.168.1.10:25600",
  credentials: "apiKey",
  keyHint: "Komga → your account → API Keys (Komga 1.20 or later).",
  images: ["komga"],
  webPorts: [25600],
  liveMs: 300_000,
  auth: { type: "header", name: "X-API-Key" },
  requests: {
    libraries: { path: "/api/v1/libraries" },
    series: { path: "/api/v1/series?size=1" },
    books: { path: "/api/v1/books?size=1" },
  },
  probe: { from: "series", expect: "$.totalElements" },
  fields: [
    { label: "Books", one: "Book", from: "books", path: "$.totalElements", format: "compact", none: "No books yet" },
    { label: "Series", from: "series", path: "$.totalElements", format: "compact" },
    { label: "Libraries", from: "libraries", path: "$[*]", reduce: "count" },
  ],
  health: [
    { from: "libraries", path: "$[*]", reduce: "count", where: ".unavailable == true", test: "> 0", says: "{n} {library is|libraries are} out of reach", names: "{name}" },
  ],
});
