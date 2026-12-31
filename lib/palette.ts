// The command palette's actions (#546): what an admin can run from the site
// bar's search, built from what the Monitor's integrations hold right now:
// the Seerr requests waiting, the qBittorrent torrents and the Portainer,
// Docker and Unraid containers, on each integration with actions turned on (and the
// admin's own second factor, which every action needs, #367, #1089), the
// admin's outbound buttons, and a Wake for each app with a MAC address. Each runs through
// its route (/api/monitor/action, with its checks and its step-up for the
// destructive verbs, /api/monitor/button or /api/monitor/wake).
// Admins only: the route that serves these is.
import type { AppItem, Integration, WebhookButton } from "./schema";
import { isServiceConfigured } from "./services/registry";
import { integrationLabels } from "./services/ids";
import { resolveIntegration } from "./services/resolve";
import { getSeerrDetail, searchSeerr } from "./services/seerr";
import { getQbittorrentDetail } from "./services/qbittorrent";
import { getPortainerSnapshot, listContainers, PORTAINER_ENDPOINT_CAP } from "./services/portainer";
import { getDockerSnapshot } from "./services/docker";
import { listUnraidContainers } from "./services/unraid";
import { log, errorReason } from "./log";

// What /api/monitor/action takes.
export type ActionRequest =
  | { integration: string; service: "qbittorrent"; action: "pause" | "resume" | "recheck" | "delete"; hash: string }
  | { integration: string; service: "seerr"; action: "approve" | "decline"; id: number }
  | { integration: string; service: "seerr"; action: "request"; mediaType: "movie" | "tv"; mediaId: number }
  | { integration: string; service: "portainer"; action: "start" | "stop" | "restart"; endpoint: number; container: string }
  | { integration: string; service: "docker" | "unraid"; action: "start" | "stop" | "restart"; container: string };

// One action as the palette lists it: what it says ("Restart plex"), what
// it's on ("Portainer · Up 2 hours"), the words a search finds it by,
// whether it asks to be confirmed first, and where it's sent, with what.
export type PaletteAction = {
  id: string;
  label: string;
  meta: string;
  words: string;
  destructive: boolean;
  // The integration it acts through, for its confirmation to name: "Stop
  // sonarr?" didn't say on which of two Unraids (#1138).
  on?: string;
} & (
  | { endpoint: "/api/monitor/action"; request: ActionRequest }
  | { endpoint: "/api/monitor/button"; request: { id: string } }
  | { endpoint: "/api/monitor/wake"; request: { app: string } }
);

const ACTING = new Set(["seerr", "qbittorrent", "portainer", "docker", "unraid"]);

// `actionsAllowed`: whether the admin asking may run actions (#367, #1089).
export async function paletteActions(config: {
  integrations: Integration[];
  actionsAllowed: boolean;
  settings: { webhooks: { buttons: WebhookButton[] } };
  apps: Pick<AppItem, "id" | "name" | "mac">[];
}): Promise<PaletteAction[]> {
  if (!config.actionsAllowed) return [];
  // The admin's buttons, each by its name ("Run Goodnight").
  const buttons = config.settings.webhooks.buttons
    .filter((b) => b.name.trim() && b.url.trim())
    .map(
      (b): PaletteAction => ({
        id: `button:${b.id}`,
        label: `Run ${b.name}`,
        meta: `Button · ${b.method}`,
        words: `run ${b.name} button webhook ${b.method}`.toLowerCase(),
        destructive: b.confirm,
        endpoint: "/api/monitor/button",
        request: { id: b.id },
      })
    );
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
  // Wake-on-LAN (#546): each app with its machine's MAC address.
  const wakes = config.apps
    .filter((a) => a.mac)
    .map(
      (a): PaletteAction => ({
        id: `wake:${a.id}`,
        label: `Wake ${a.name}`,
        meta: `Wake-on-LAN · ${a.mac}`,
        words: `wake ${a.name} wake-on-lan wol ${a.mac}`.toLowerCase(),
        destructive: false,
        endpoint: "/api/monitor/wake",
        request: { app: a.id },
      })
    );
  return [...buttons, ...wakes, ...lists.flat()];
}

async function actionsOf(i: Integration, label: string): Promise<PaletteAction[]> {
  const cfg = resolveIntegration(i);
  const out: PaletteAction[] = [];
  const add = (a: Omit<Extract<PaletteAction, { endpoint: "/api/monitor/action" }>, "words" | "endpoint" | "on">, also: string) =>
    out.push({ ...a, on: label, endpoint: "/api/monitor/action", words: `${a.label} ${a.meta} ${also}`.toLowerCase() });
  if (i.type === "seerr") {
    for (const r of (await getSeerrDetail(cfg)).waiting.filter((r) => r.status === "pending")) {
      const base = { integration: i.id, service: "seerr" as const, id: r.id };
      const meta = `${label} · requested by ${r.requester}`;
      const title = `“${r.title}”${r.is4k ? " in 4K" : ""}`;
      add({ id: `${i.id}:approve:${r.id}`, label: `Approve ${title}`, meta, destructive: false, request: { ...base, action: "approve" } }, `request ${r.type}`);
      add({ id: `${i.id}:decline:${r.id}`, label: `Decline ${title}`, meta, destructive: true, request: { ...base, action: "decline" } }, `request ${r.type}`);
    }
  } else if (i.type === "qbittorrent") {
    for (const t of (await getQbittorrentDetail(cfg)).torrents) {
      const base = { integration: i.id, service: "qbittorrent" as const, hash: t.hash };
      const meta = `${label} · ${t.state}`;
      if (t.state === "paused") add({ id: `${i.id}:resume:${t.hash}`, label: `Resume ${t.name}`, meta, destructive: false, request: { ...base, action: "resume" } }, "torrent");
      else add({ id: `${i.id}:pause:${t.hash}`, label: `Pause ${t.name}`, meta, destructive: false, request: { ...base, action: "pause" } }, "torrent");
      if (t.state === "error") add({ id: `${i.id}:recheck:${t.hash}`, label: `Recheck ${t.name}`, meta, destructive: false, request: { ...base, action: "recheck" } }, "torrent check verify");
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
  } else if (i.type === "docker" || i.type === "unraid") {
    const containers = i.type === "docker" ? (await getDockerSnapshot(cfg)).containers : await listUnraidContainers(cfg);
    for (const c of containers) {
      if (!c.id) continue;
      const base = { integration: i.id, service: i.type, container: c.id };
      const meta = `${label} · ${c.status || c.state}`;
      if (c.state === "running") {
        add({ id: `${i.id}:restart:${c.id}`, label: `Restart ${c.name}`, meta, destructive: true, request: { ...base, action: "restart" } }, "container");
        add({ id: `${i.id}:stop:${c.id}`, label: `Stop ${c.name}`, meta, destructive: true, request: { ...base, action: "stop" } }, "container");
      } else if (c.state === "exited" || c.state === "created") {
        add({ id: `${i.id}:start:${c.id}`, label: `Start ${c.name}`, meta, destructive: false, request: { ...base, action: "start" } }, "container");
      }
    }
  }
  return out;
}

// "request <title>" (#546): what Seerr finds that can still be asked for,
// on the first Seerr with actions on, as actions whose words are the search
// as typed, so each stays listed for it whatever Seerr matched on.
export async function requestActions(
  config: { integrations: Integration[]; actionsAllowed: boolean },
  query: string
): Promise<PaletteAction[]> {
  const q = query.trim();
  if (!config.actionsAllowed || q.length < 2) return [];
  const seerr = config.integrations.find((i) => i.type === "seerr" && i.allowActions && isServiceConfigured(i));
  if (!seerr) return [];
  const label = integrationLabels(config.integrations)[seerr.id];
  const found = await searchSeerr(resolveIntegration(seerr), q);
  return found.map((f) => ({
    id: `${seerr.id}:request:${f.mediaType}:${f.mediaId}`,
    label: `Request “${f.title}”${f.year ? ` (${f.year})` : ""}`,
    meta: `${label} · ${f.mediaType === "tv" ? "series" : "movie"}`,
    words: `request ${q} ${f.title}`.toLowerCase(),
    destructive: false,
    endpoint: "/api/monitor/action",
    request: { integration: seerr.id, service: "seerr", action: "request", mediaType: f.mediaType, mediaId: f.mediaId },
  }));
}
