// The server-side service registry (#212, #300): everything the monitor cache
// (lib/monitor.ts), the detail pages (lib/monitor-detail.ts) and the
// test-connection route need to drive one integration type, in one entry per
// type. Typed as a complete record over ServiceId, so a type missing its entry
// fails the typecheck. Each entry takes resolved credentials
// (lib/services/resolve.ts); the clients never read the environment.

import { getSettings } from "../config";
import { SERVICE_IDS, SERVICE_LABELS, SERVICE_META, type ServiceId } from "./ids";
import {
  getQbittorrentSnapshot,
  probeQbittorrent,
  type QbittorrentSnapshot,
} from "./qbittorrent";
import { getArrSnapshot, probeArr, type ArrSnapshot } from "./arr";
import {
  getAdguardSnapshot,
  probeAdguard,
  type AdguardSnapshot,
} from "./adguard";
import {
  getTautulliSnapshot,
  probeTautulli,
  type TautulliSnapshot,
} from "./tautulli";
import { getSeerrDetail, getSeerrSnapshot, probeSeerr, type SeerrDetail, type SeerrSnapshot } from "./seerr";
import {
  getPortainerSnapshot,
  probePortainer,
  type PortainerSnapshot,
  getPortainerDetail,
  type PortainerDetail,
} from "./portainer";
import {
  getTruenasSnapshot,
  getTruenasDetail,
  type TruenasDetail,
  probeTruenas,
  type TruenasSnapshot,
} from "./truenas";
import { getUnraidDetail, getUnraidSnapshot, probeUnraid, unraidDetailFrom, type UnraidDetail, type UnraidSnapshot } from "./unraid";
import { getProxmoxDetail, getProxmoxSnapshot, probeProxmox, type ProxmoxDetail, type ProxmoxSnapshot } from "./proxmox";
import { getDockerDetail, getDockerSnapshot, probeDocker, type DockerDetail, type DockerSnapshot } from "./docker";
import { getHomeAssistantSnapshot, probeHomeAssistant, type HomeAssistantSnapshot } from "./homeassistant";
import { getUnifiSnapshot, probeUnifi, type UnifiSnapshot } from "./unifi";
import { getGluetunSnapshot, probeGluetun, type GluetunSnapshot } from "./gluetun";
import { getJellyfinDetail, getJellyfinSnapshot, probeJellyfin, type JellyfinDetail, type JellyfinSnapshot } from "./jellyfin";
import { getNpmDetail, getNpmSnapshot, probeNpm, type NpmDetail, type NpmSnapshot } from "./npm";
import { getPlexDetail, getPlexSnapshot, probePlex, type PlexDetail, type PlexSnapshot } from "./plex";
import type { ProbeResult } from "./http";

import {
  getQbittorrentDetail,
  type QbittorrentDetail,
} from "./qbittorrent";
import { getTautulliDetail, type TautulliDetail } from "./tautulli";
import { getArrDetail, type ArrDetail } from "./arr";
import { getUnifiDetail, type UnifiDetail } from "./unifi";
import type { ResolvedIntegration } from "./resolve";
import { LITE_IDS, type LiteServiceId } from "./catalog";
import { getLiteSnapshot, probeLite, type LiteSnapshot } from "./lite";

export { SERVICE_IDS, SERVICE_LABELS, SERVICE_META, type ServiceId };
export type { LiteSnapshot };

// Every lite type (#755) reads the same way: one engine, its definition.
type LiteMap<T> = { [K in LiteServiceId]: T };

// What each service's snapshot fetcher yields — the payload its Monitor card
// receives. Client components may import this with `import type` (erased at
// build time); a value import would pull the service clients into the bundle.
export type ServiceSnapshotMap = {
  qbittorrent: QbittorrentSnapshot;
  sonarr: ArrSnapshot;
  radarr: ArrSnapshot;
  adguard: AdguardSnapshot;
  npm: NpmSnapshot;
  plex: PlexSnapshot;
  tautulli: TautulliSnapshot;
  jellyfin: JellyfinSnapshot;
  seerr: SeerrSnapshot;
  portainer: PortainerSnapshot;
  docker: DockerSnapshot;
  homeassistant: HomeAssistantSnapshot;
  truenas: TruenasSnapshot;
  unraid: UnraidSnapshot;
  proxmox: ProxmoxSnapshot;
  unifi: UnifiSnapshot;
  gluetun: GluetunSnapshot;
} & LiteMap<LiteSnapshot>;

// The superset of credential fields a Test-connection probe can carry
// (mirrors the /api/monitor/test body); each service reads the ones it
// authenticates with and ignores the rest.
export type ProbeFields = {
  url: string;
  username: string;
  password: string;
  apiKey: string;
  allowInsecureTls: boolean;
  // The variables named in them that aren't set (lib/services/resolve.ts).
  unset?: string[];
};

// Each type's detail payload (#208): the snapshot type, except the types with
// a richer detail read — qBittorrent (uncapped list + session totals),
// Tautulli (activity + watch history), UniFi and Seerr (the requests waiting
// for approval, #511).
export type DetailData = Omit<ServiceSnapshotMap, "qbittorrent" | "tautulli" | "jellyfin" | "plex" | "npm" | "unifi" | "seerr" | "sonarr" | "radarr" | "truenas" | "unraid" | "proxmox" | "portainer" | "docker"> & {
  jellyfin: JellyfinDetail;
  plex: PlexDetail;
  npm: NpmDetail;
  portainer: PortainerDetail;
  docker: DockerDetail;
  truenas: TruenasDetail;
  unraid: UnraidDetail;
  proxmox: ProxmoxDetail;
  sonarr: ArrDetail;
  radarr: ArrDetail;
  qbittorrent: QbittorrentDetail;
  tautulli: TautulliDetail;
  unifi: UnifiDetail;
  seerr: SeerrDetail;
};

export type ServiceDefinition<T, D> = {
  // Fetch the Monitor tile's data.
  snapshot: (cfg: ResolvedIntegration) => Promise<T>;
  // The detail page's data; a type without a richer read reuses its snapshot.
  detail: (cfg: ResolvedIntegration) => Promise<D>;
  // The page's data from a reading of the card's, and the page's own last
  // one, where the card reads all the page does or nearly: what the page
  // falls back on in an outage when the card's reading is the newer (#1484).
  fromCard?: (snapshot: T, last: D | null) => D | null;
  // Fresh reachability check with as-typed (unsaved) form values.
  probe: (fields: ProbeFields) => Promise<ProbeResult>;
};

// Radarr's films are out by the day, and the day is the site's (#1485).
const siteZone = async () => (await getSettings()).timezone;

export const SERVICES: {
  [K in ServiceId]: ServiceDefinition<ServiceSnapshotMap[K], DetailData[K]>;
} = {
  qbittorrent: {
    snapshot: (cfg) => getQbittorrentSnapshot(cfg),
    detail: (cfg) => getQbittorrentDetail(cfg),
    probe: ({ url, username, password }) => probeQbittorrent({ url, username, password }),
  },
  sonarr: {
    snapshot: (cfg) => getArrSnapshot("sonarr", cfg),
    detail: (cfg) => getArrDetail("sonarr", cfg),
    probe: ({ url, apiKey }) => probeArr("sonarr", { url, apiKey }),
  },
  radarr: {
    snapshot: async (cfg) => getArrSnapshot("radarr", { ...cfg, timeZone: await siteZone() }),
    detail: async (cfg) => getArrDetail("radarr", { ...cfg, timeZone: await siteZone() }),
    probe: ({ url, apiKey }) => probeArr("radarr", { url, apiKey }),
  },
  adguard: {
    snapshot: (cfg) => getAdguardSnapshot(cfg),
    detail: (cfg) => getAdguardSnapshot(cfg),
    fromCard: (s) => s,
    probe: ({ url, username, password }) => probeAdguard({ url, username, password }),
  },
  npm: {
    snapshot: (cfg) => getNpmSnapshot(cfg),
    detail: (cfg) => getNpmDetail(cfg),
    probe: ({ url, username, password }) => probeNpm({ url, username, password }),
  },
  plex: {
    snapshot: (cfg) => getPlexSnapshot(cfg),
    detail: (cfg) => getPlexDetail(cfg),
    probe: ({ url, apiKey }) => probePlex({ url, apiKey }),
  },
  tautulli: {
    snapshot: (cfg) => getTautulliSnapshot(cfg),
    detail: (cfg) => getTautulliDetail(cfg),
    probe: ({ url, apiKey }) => probeTautulli({ url, apiKey }),
  },
  jellyfin: {
    snapshot: (cfg) => getJellyfinSnapshot(cfg),
    detail: (cfg) => getJellyfinDetail(cfg),
    probe: ({ url, apiKey }) => probeJellyfin({ url, apiKey }),
  },
  seerr: {
    snapshot: (cfg) => getSeerrSnapshot(cfg),
    detail: (cfg) => getSeerrDetail(cfg, { servers: true }),
    probe: ({ url, apiKey }) => probeSeerr({ url, apiKey }),
  },
  portainer: {
    snapshot: (cfg) => getPortainerSnapshot(cfg),
    detail: (cfg) => getPortainerDetail(cfg),
    probe: ({ url, apiKey }) => probePortainer({ url, apiKey }),
  },
  docker: {
    snapshot: (cfg) => getDockerSnapshot(cfg),
    detail: (cfg) => getDockerDetail(cfg),
    probe: ({ url }) => probeDocker({ url }),
  },
  // Its page reads what its card does: every list is in the snapshot.
  homeassistant: {
    snapshot: (cfg) => getHomeAssistantSnapshot(cfg),
    detail: (cfg) => getHomeAssistantSnapshot(cfg),
    fromCard: (s) => s,
    probe: ({ url, apiKey }) => probeHomeAssistant({ url, apiKey }),
  },
  truenas: {
    snapshot: (cfg) => getTruenasSnapshot(cfg),
    detail: (cfg) => getTruenasDetail(cfg),
    probe: ({ url, apiKey, username }) => probeTruenas({ url, apiKey, username }),
  },
  unraid: {
    snapshot: (cfg) => getUnraidSnapshot(cfg),
    detail: (cfg) => getUnraidDetail(cfg),
    fromCard: unraidDetailFrom,
    probe: ({ url, apiKey, allowInsecureTls }) => probeUnraid({ url, apiKey, allowInsecureTls }),
  },
  proxmox: {
    snapshot: (cfg) => getProxmoxSnapshot(cfg),
    detail: (cfg) => getProxmoxDetail(cfg),
    probe: ({ url, username, apiKey, allowInsecureTls, unset }) => probeProxmox({ url, username, apiKey, allowInsecureTls, unset }),
  },
  unifi: {
    snapshot: (cfg) => getUnifiSnapshot(cfg),
    detail: (cfg) => getUnifiDetail(cfg),
    probe: ({ url, username, password, allowInsecureTls }) =>
      probeUnifi({ url, username, password, allowInsecureTls }),
  },
  gluetun: {
    snapshot: (cfg) => getGluetunSnapshot(cfg),
    detail: (cfg) => getGluetunSnapshot(cfg),
    // What it guards is put on both by lib/monitor-detail.ts.
    fromCard: (s) => s,
    probe: ({ url, apiKey }) => probeGluetun({ url, apiKey }),
  },
  ...(Object.fromEntries(
    LITE_IDS.map((type) => [
      type,
      {
        snapshot: (cfg: ResolvedIntegration) => getLiteSnapshot(type, cfg),
        // Its page is made from this too, by way of the Monitor's cache
        // (lib/monitor-detail.ts).
        detail: (cfg: ResolvedIntegration) => getLiteSnapshot(type, cfg),
        probe: (fields: ProbeFields) => probeLite(type, fields),
      },
    ])
  ) as LiteMap<ServiceDefinition<LiteSnapshot, LiteSnapshot>>),
};

// An integration is configured when it's enabled and has a URL. An
// unconfigured one renders as a set-up hint, never as an error.
export function isServiceConfigured(cfg: {
  enabled: boolean;
  url: string;
}): boolean {
  return cfg.enabled && cfg.url.trim() !== "";
}

// Cache fingerprint of the config that produced a snapshot: every field
// except the ones that don't change the target — `enabled`, `allowActions`,
// the display name, the alert switches, what it guards and where its host's
// ports are reached (Docker, #650) — so an edited URL or credential
// invalidates the cached data immediately (it may belong to a different
// target) while toggling a service off and on, or turning actions on and
// off, doesn't discard still-valid data. Keys are sorted so property order
// can't fake a config change.
const NON_TARGET_FIELDS = new Set(["enabled", "allowActions", "name", "alertOn", "alertAfter", "alertOver", "guards", "portsHost", "openUrl"]);
export function serviceFingerprint(cfg: object): string {
  return JSON.stringify(
    Object.entries(cfg)
      .filter(([key]) => !NON_TARGET_FIELDS.has(key))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  );
}
