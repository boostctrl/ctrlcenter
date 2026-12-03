// The command palette's actions (#546): what an admin can run from the site
// bar's search, built from what the Monitor's integrations hold right now:
// the Seerr requests waiting, the qBittorrent torrents and the Portainer
// containers, on each integration with actions turned on (and the site's
// two-factor, which every action needs, #367). Each runs through the
// Monitor's own action route (/api/monitor/action), with its checks and its
// step-up for the destructive verbs. Admins only: the route that serves
// these is.
import type { Integration } from "./schema";
import { isServiceConfigured } from "./services/registry";
import { integrationLabels } from "./services/ids";
import { resolveIntegration } from "./services/resolve";
import { getSeerrDetail } from "./services/seerr";
import { getQbittorrentDetail } from "./services/qbittorrent";
import { getPortainerSnapshot, listContainers, PORTAINER_ENDPOINT_CAP } from "./services/portainer";
import { log, errorReason } from "./log";

// What /api/monitor/action takes.
export type ActionRequest =
  | { integration: string; service: "qbittorrent"; action: "pause" | "resume" | "delete"; hash: string }
  | { integration: string; service: "seerr"; action: "approve" | "decline"; id: number }
  | { integration: string; service: "portainer"; action: "start" | "stop" | "restart"; endpoint: number; container: string };

// One action as the palette lists it: what it says ("Restart plex"), what
// it's on ("Portainer · Up 2 hours"), the words a search finds it by, and
// whether it asks to be confirmed first.
export type PaletteAction = {
  id: string;
  label: string;
  meta: string;
  words: string;
  destructive: boolean;
  request: ActionRequest;
};

const ACTING = new Set(["seerr", "qbittorrent", "portainer"]);

export async function paletteActions(config: {
  integrations: Integration[];
  auth: { totp: { enabled: boolean } };
}): Promise<PaletteAction[]> {
  if (!config.auth.totp.enabled) return [];
  const labels = integrationLabels(config.integrations);
  const live = config.integrations.filter((i) => i.allowActions && isServiceConfigured(i) && ACTING.has(i.type));
  const lists = await Promise.all(
    live.map(async (i) => {
      try {
        return await actionsOf(i, labels[i.id]);
      } catch (e) {
        // One integration out of reach leaves the others' actions.
        log.info("palette actions unavailable", { integration: i.id, reason: errorReason(e) });
        return [];
      }
    })
  );
  return lists.flat();
}

async function actionsOf(i: Integration, label: string): Promise<PaletteAction[]> {
  const cfg = resolveIntegration(i);
  const out: PaletteAction[] = [];
  const add = (a: Omit<PaletteAction, "words">, also: string) =>
    out.push({ ...a, words: `${a.label} ${a.meta} ${also}`.toLowerCase() });
  if (i.type === "seerr") {
    for (const r of (await getSeerrDetail(cfg)).waiting.filter((r) => r.status === "pending")) {
      const base = { integration: i.id, service: "seerr" as const, id: r.id };
      const meta = `${label} · requested by ${r.requester}`;
      add({ id: `${i.id}:approve:${r.id}`, label: `Approve “${r.title}”`, meta, destructive: false, request: { ...base, action: "approve" } }, `request ${r.type}`);
      add({ id: `${i.id}:decline:${r.id}`, label: `Decline “${r.title}”`, meta, destructive: true, request: { ...base, action: "decline" } }, `request ${r.type}`);
    }
  } else if (i.type === "qbittorrent") {
    for (const t of (await getQbittorrentDetail(cfg)).torrents) {
      const base = { integration: i.id, service: "qbittorrent" as const, hash: t.hash };
      const meta = `${label} · ${t.state}`;
      if (t.state === "paused") add({ id: `${i.id}:resume:${t.hash}`, label: `Resume ${t.name}`, meta, destructive: false, request: { ...base, action: "resume" } }, "torrent");
      else add({ id: `${i.id}:pause:${t.hash}`, label: `Pause ${t.name}`, meta, destructive: false, request: { ...base, action: "pause" } }, "torrent");
      add({ id: `${i.id}:delete:${t.hash}`, label: `Delete ${t.name}`, meta: `${label} · keeps its files`, destructive: true, request: { ...base, action: "delete" } }, "torrent remove");
    }
  } else if (i.type === "portainer") {
    const endpoints = (await getPortainerSnapshot(cfg)).endpoints.filter((e) => e.hasSnapshot).slice(0, PORTAINER_ENDPOINT_CAP);
    const lists = await Promise.all(endpoints.map(async (e) => ({ e, containers: await listContainers(cfg, e.id) })));
    for (const { e, containers } of lists) {
      for (const c of containers) {
        const base = { integration: i.id, service: "portainer" as const, endpoint: e.id, container: c.id };
        const meta = `${label}${endpoints.length > 1 ? ` · ${e.name}` : ""} · ${c.status}`;
        if (c.state === "running") {
          add({ id: `${i.id}:restart:${c.id}`, label: `Restart ${c.name}`, meta, destructive: true, request: { ...base, action: "restart" } }, "container");
          add({ id: `${i.id}:stop:${c.id}`, label: `Stop ${c.name}`, meta, destructive: true, request: { ...base, action: "stop" } }, "container");
        } else if (c.state === "exited" || c.state === "created") {
          add({ id: `${i.id}:start:${c.id}`, label: `Start ${c.name}`, meta, destructive: false, request: { ...base, action: "start" } }, "container");
        }
      }
    }
  }
  return out;
}
