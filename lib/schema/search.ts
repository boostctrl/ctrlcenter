// Search settings: engine, custom URL template, and `!key` bangs, and
// whether the site bar shows the search field (#640: search is a fixture of
// the site bar, not a widget).
import { z } from "zod";
import { SEARCH_ENGINE_KEYS, isValidCustomUrl } from "../search";
import { patchOf } from "./input";
import { lenientArray } from "./shared";

// Stored search config is lenient (so a hand-edited file always parses); the
// custom URL is validated on the admin-input path and at use time instead.
// A `!key` search shortcut → `%s` URL template. Stored leniently (validated on
// the admin path); malformed entries are simply ignored when resolving a query.
export const bangSchema = z.object({
  key: z.string().default(""),
  url: z.string().default(""),
});

export const searchSchema = z.object({
  engine: z.enum(SEARCH_ENGINE_KEYS).default("duckduckgo"),
  customUrl: z.string().default(""),
  // A bad row (or a non-list) is dropped, not the whole config load (#459).
  bangs: lenientArray(bangSchema).default([]),
  // Off hides the field; the site bar and its menu stay.
  field: z.boolean().catch(true).default(true),
});

// Admin input, derived from the stored schema (lib/schema/input.ts). Bang
// rows stay lenient in content, so a half-typed one doesn't block autosave
// (bad rows are ignored at resolve time). A "custom" engine needs a valid
// http(s) `%s` template sent with it, so a broken search bar can't be saved.
export const searchUpdateSchema = patchOf(searchSchema).refine(
  (s) => s.engine !== "custom" || isValidCustomUrl(s.customUrl ?? ""),
  { message: "Custom search URL must start with http(s) and contain %s", path: ["customUrl"] }
);
