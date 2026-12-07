// Readarr (#755): the Servarr API (v1), as a lite integration.
import { defineLite } from "./schema";
import { servarr } from "./servarr";

export const readarr = defineLite({
  id: "readarr",
  label: "Readarr",
  tagline: "Books",
  icon: "readarr",
  placeholder: "http://192.168.1.10:8787",
  keyHint: "Readarr → Settings → General → API Key.",
  images: ["readarr"],
  webPorts: [8787],
  ...servarr,
  intro: "The download queue, what's missing, and its health warnings. Readarr is no longer developed upstream.",
});
