// What the integrations know that the household wants (#840): what's new to
// watch and what's coming, shown outside the admin. Off until an admin turns
// it on, choosing who sees it and which integrations feed it.
//
// The section is named for the data rather than for one page, so any page
// that shows the integrations' media to people who aren't admins (the
// Media page, the calendar's releases, #839) goes by the same `who` and the
// same list of integrations.
import { z } from "zod";
import { lenientArray, writtenAs } from "./shared";
import { MAX_INTEGRATIONS } from "./integrations";

// Who sees it once it's on: every signed-in account, or everyone, signed
// out too. An admin always does.
export const MEDIA_AUDIENCES = ["members", "everyone"] as const;
export type MediaAudience = (typeof MEDIA_AUDIENCES)[number];

// The kinds of integration that can feed it: the media servers for what's
// new, the *arrs for what's coming.
export const MEDIA_SOURCES = ["plex", "jellyfin", "sonarr", "radarr"] as const;
export type MediaSource = (typeof MEDIA_SOURCES)[number];
export const isMediaSource = (type: string): type is MediaSource => (MEDIA_SOURCES as readonly string[]).includes(type);

const leftOutSchema = z.object({
  integration: z.string().min(1).max(64),
  // Plex's are numbers, which YAML reads as one.
  library: z
    .union([z.string(), z.number()])
    .transform(String)
    .pipe(z.string().min(1).max(64))
    .register(writtenAs, { as: z.union([z.string().min(1).max(64), z.number()]) }),
  name: z.string().max(200).catch("").default(""),
});
export type LeftOutLibrary = z.infer<typeof leftOutSchema>;
export const MAX_LEFT_OUT = 200;

export const mediaSchema = z.object({
  // The Media page, /media.
  enabled: z.boolean().catch(false).default(false),
  who: z.enum(MEDIA_AUDIENCES).catch("members").default("members"),
  // The integrations that feed it, by id. One that isn't a Plex, Jellyfin,
  // Sonarr or Radarr, or is no longer there, is passed over.
  integrations: lenientArray(z.string().min(1).max(64)).default([]),
  // The Plex and Jellyfin libraries that don't (#1151), each by its server's
  // id for it, which stays as it's renamed, with its name for whoever reads
  // this.
  leaveOut: lenientArray(leftOutSchema).default([]),
});
export type MediaSettings = z.infer<typeof mediaSchema>;

export const mediaUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  who: z.enum(MEDIA_AUDIENCES).optional(),
  integrations: z.array(z.string().min(1).max(64)).max(MAX_INTEGRATIONS).optional(),
  leaveOut: z.array(leftOutSchema).max(MAX_LEFT_OUT).optional(),
});
