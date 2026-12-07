// The catalogue of lite integrations (#755): every definition in this
// folder, by id. Adding a service: write its file (copy one that signs in
// the same way), add it here and to LITE_IDS, give it sample data in
// scripts/fake-services.mjs, and add its line to README's list. The
// typecheck and lib/services/catalog/catalog.test.ts walk you through the
// rest.
//
// Pure data, safe for client components. Each definition is checked
// against the schema as this module loads, so a bad one fails the build.

import { liteDefinitionSchema, type LiteDefinition } from "./schema";
import { pihole } from "./pihole";
import { beszel } from "./beszel";
import { immich } from "./immich";
import { lidarr } from "./lidarr";
import { readarr } from "./readarr";
import { prowlarr } from "./prowlarr";
import { transmission } from "./transmission";
import { deluge } from "./deluge";
import { uptimekuma } from "./uptimekuma";
import { glances } from "./glances";
import { scrutiny } from "./scrutiny";
import { speedtest } from "./speedtest";
import { audiobookshelf } from "./audiobookshelf";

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
  "readarr",
  "prowlarr",
  "transmission",
  "deluge",
] as const;
export type LiteServiceId = (typeof LITE_IDS)[number];

const WRITTEN = {
  pihole,
  beszel,
  immich,
  lidarr,
  readarr,
  prowlarr,
  transmission,
  deluge,
  uptimekuma,
  glances,
  scrutiny,
  speedtest,
  audiobookshelf,
} satisfies Record<LiteServiceId, { id: LiteServiceId }>;

export const LITE_CATALOG: Record<LiteServiceId, LiteDefinition> = Object.fromEntries(
  LITE_IDS.map((id) => [id, liteDefinitionSchema.parse(WRITTEN[id])])
) as Record<LiteServiceId, LiteDefinition>;

export function isLiteId(id: string): id is LiteServiceId {
  return (LITE_IDS as readonly string[]).includes(id);
}
