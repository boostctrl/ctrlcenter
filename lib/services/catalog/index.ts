// The catalogue of lite integrations (#755): every definition in this
// folder, by id. Adding a service: write its file (copy one that signs in
// the same way), add it here and to LITE_IDS, give it sample data in
// scripts/fake-services.mjs, and add its line to README's list. Then check
// it against the real service: a recipe in scripts/real-service.mjs, and
// `node scripts/real-service.mjs <id> --record` (new-integration skill).
// The typecheck and the tests beside this file walk you through the rest.
//
// Pure data, safe for client components. Each definition is checked
// against the schema as this module loads, so a bad one fails the build.

import { liteDefinitionSchema, type LiteDefinition } from "./schema";
import { pihole } from "./pihole";
import { beszel } from "./beszel";
import { immich } from "./immich";
import { lidarr } from "./lidarr";
import { prowlarr } from "./prowlarr";
import { transmission } from "./transmission";
import { deluge } from "./deluge";
import { uptimekuma } from "./uptimekuma";
import { glances } from "./glances";
import { scrutiny } from "./scrutiny";
import { speedtest } from "./speedtest";
import { audiobookshelf } from "./audiobookshelf";
import { sabnzbd } from "./sabnzbd";
import { nzbget } from "./nzbget";
import { bazarr } from "./bazarr";
import { komga } from "./komga";
import { tdarr } from "./tdarr";
import { syncthing } from "./syncthing";
import { netdata } from "./netdata";
import { technitium } from "./technitium";
import { changedetection } from "./changedetection";
import { traefik } from "./traefik";
import { caddy } from "./caddy";
import { nodeexporter } from "./nodeexporter";
import { nextcloud } from "./nextcloud";
import { emby } from "./emby";
import { prometheus } from "./prometheus";
import { grafana } from "./grafana";
import { healthchecks } from "./healthchecks";
import { gatus } from "./gatus";
import { kavita } from "./kavita";
import { autobrr } from "./autobrr";
import { mealie } from "./mealie";
import { gotify } from "./gotify";
import { wud } from "./wud";
import { paperless } from "./paperless";
import { freshrss } from "./freshrss";
import { navidrome } from "./navidrome";
import { peanut } from "./peanut";

export const LITE_IDS = [
  "pihole",
  "uptimekuma",
  "speedtest",
  "glances",
  "beszel",
  "scrutiny",
  "immich",
  "audiobookshelf",
  "lidarr",
  "prowlarr",
  "transmission",
  "deluge",
  "sabnzbd",
  "nzbget",
  "bazarr",
  "komga",
  "tdarr",
  "syncthing",
  "netdata",
  "technitium",
  "changedetection",
  "traefik",
  "caddy",
  "nodeexporter",
  "nextcloud",
  "emby",
  "prometheus",
  "grafana",
  "healthchecks",
  "gatus",
  "kavita",
  "autobrr",
  "mealie",
  "gotify",
  "wud",
  "paperless",
  "freshrss",
  "navidrome",
  "peanut",
] as const;
export type LiteServiceId = (typeof LITE_IDS)[number];

const WRITTEN = {
  pihole,
  beszel,
  immich,
  lidarr,
  prowlarr,
  transmission,
  deluge,
  uptimekuma,
  glances,
  scrutiny,
  speedtest,
  audiobookshelf,
  sabnzbd,
  nzbget,
  bazarr,
  komga,
  tdarr,
  syncthing,
  netdata,
  technitium,
  changedetection,
  traefik,
  caddy,
  nodeexporter,
  nextcloud,
  emby,
  prometheus,
  grafana,
  healthchecks,
  gatus,
  kavita,
  autobrr,
  mealie,
  gotify,
  wud,
  paperless,
  freshrss,
  navidrome,
  peanut,
} satisfies Record<LiteServiceId, { id: LiteServiceId }>;

export const LITE_CATALOG: Record<LiteServiceId, LiteDefinition> = Object.fromEntries(
  LITE_IDS.map((id) => [id, liteDefinitionSchema.parse(WRITTEN[id])])
) as Record<LiteServiceId, LiteDefinition>;

export function isLiteId(id: string): id is LiteServiceId {
  return (LITE_IDS as readonly string[]).includes(id);
}
