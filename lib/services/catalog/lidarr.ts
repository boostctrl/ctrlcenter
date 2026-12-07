// Lidarr (#755): the Servarr API (v1), as a lite integration. Sonarr and
// Radarr, which people live in, are full ones (lib/services/arr.ts).
import { defineLite } from "./schema";
import { servarr } from "./servarr";

export const lidarr = defineLite({
  id: "lidarr",
  label: "Lidarr",
  tagline: "Music",
  icon: "lidarr",
  placeholder: "http://192.168.1.10:8686",
  keyHint: "Lidarr → Settings → General → API Key.",
  images: ["lidarr"],
  webPorts: [8686],
  ...servarr,
});
