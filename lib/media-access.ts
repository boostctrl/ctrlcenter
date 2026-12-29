// Who may see the integrations' media data outside the admin (#840): the
// Media page, and any other page that shows it (#839). Kept apart from
// lib/media.ts, which reads the services, so the public config and the
// navigation can ask without loading them.
import { MEDIA_SOURCES, isMediaSource, type MediaAudience, type MediaSettings, type MediaSource } from "./schema/media";
import type { Integration } from "./schema/integrations";
import type { Access } from "./permissions";

// Whoever's permission set has it (#1183), an admin's always, once it's on.
// Off is off for everyone, whatever else says.
export const canSeeMedia = (media: Pick<MediaSettings, "enabled">, access: Access): boolean => media.enabled && access.can.has("mediaPage");

// Whether an integration feeds the page: one the admin chose, of a kind
// that can, switched on and set up (as lib/services/registry's
// isServiceConfigured has it).
export function feedsMedia(media: Pick<MediaSettings, "integrations">, i: Pick<Integration, "id" | "type" | "enabled" | "url">): boolean {
  return media.integrations.includes(i.id) && isMediaSource(i.type) && i.enabled && i.url.trim() !== "";
}

// The kinds of integration that feed it, for what else shows theirs.
export const mediaKinds = (media: Pick<MediaSettings, "integrations">, integrations: readonly Pick<Integration, "id" | "type" | "enabled" | "url">[]): MediaSource[] =>
  MEDIA_SOURCES.filter((kind) => integrations.some((i) => i.type === kind && feedsMedia(media, i)));

// Whether anyone but an admin may open the page: it's on for them, and
// something feeds it. With nothing, "Nothing feeds this page yet" was all
// a visitor found behind the menu's Media (#840's try-out), so it isn't
// offered, nor there; an admin is still told what to do about it.
export function mediaOpenTo(media: MediaSettings, access: Access, integrations: readonly Pick<Integration, "id" | "type" | "enabled" | "url">[]): boolean {
  return canSeeMedia(media, access) && integrations.some((i) => feedsMedia(media, i));
}

// The settings as a viewer's public config carries them: whether the page
// is theirs to open, which the menu offers it by, and nothing of who else
// may or what feeds it.
export function mediaForViewer(media: MediaSettings, access: Access, integrations: readonly Pick<Integration, "id" | "type" | "enabled" | "url">[]): MediaSettings {
  return mediaOpenTo(media, access, integrations) ? { enabled: true, who: media.who, integrations: [], leaveOut: [] } : { enabled: false, who: "members", integrations: [], leaveOut: [] };
}

// The page's rows as cards a board can hold (#1202), each by the kinds of
// integration that feed it.
export const MEDIA_CARD_SOURCES = {
  mediaAdded: ["plex", "jellyfin"],
  mediaEpisodes: ["sonarr"],
  mediaFilms: ["radarr"],
} as const satisfies Record<string, readonly MediaSource[]>;
export type MediaCardType = keyof typeof MEDIA_CARD_SOURCES;
export const MEDIA_CARD_TYPES = Object.keys(MEDIA_CARD_SOURCES) as MediaCardType[];
export const isMediaCard = (type: string): type is MediaCardType => Object.hasOwn(MEDIA_CARD_SOURCES, type);

// Who a kind of card is for, beside the admin: the page's audience, or
// nobody, because the page is off or nothing feeds that row. It's the
// page's setting, never the board's.
export type MediaCardAudience = "off" | "unfed" | MediaAudience;
export type MediaCardAudiences = Record<MediaCardType, MediaCardAudience>;

export function mediaCardAudiences(media: MediaSettings, integrations: readonly Pick<Integration, "id" | "type" | "enabled" | "url">[]): MediaCardAudiences {
  const of = (type: MediaCardType): MediaCardAudience => {
    if (!media.enabled) return "off";
    const sources: readonly string[] = MEDIA_CARD_SOURCES[type];
    return integrations.some((i) => sources.includes(i.type) && feedsMedia(media, i)) ? media.who : "unfed";
  };
  return { mediaAdded: of("mediaAdded"), mediaEpisodes: of("mediaEpisodes"), mediaFilms: of("mediaFilms") };
}

// Where nobody has said: the cards are left out for everyone but an admin.
export const NO_MEDIA_CARDS: MediaCardAudiences = { mediaAdded: "off", mediaEpisodes: "off", mediaFilms: "off" };

// Whether this viewer gets a card. An admin always does: one that's for
// nobody says why.
export const mediaCardShownTo = (audience: MediaCardAudience, { who, can }: Access): boolean =>
  who === "admin" || (audience !== "off" && audience !== "unfed" && can.has("mediaPage"));
