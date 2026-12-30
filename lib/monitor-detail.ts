// The data plane for the per-service Monitor detail pages (#208): given a
// service id, fetch the richer "detail" payload its detail page renders — the
// full lists, extra fields, and session/history the glance card sheds. Shared
// by the detail route (app/api/monitor/[id]) and the detail page's server
// render, both admin-gated.
//
// Detail is a live read, not the SWR-cached snapshot: a detail page is open one
// at a time and polls at the same cadence as the cockpit, so a direct per-poll
// fetch is fine. (qBittorrent rides its shared maindata sync state, so it adds
// no extra load at all.)
//
// Integrations are instances since 3.0 (#300): a detail page is one
// integration's, addressed by its id; its type picks the fetch (the
// registry's `detail`) and the body.

import type { Integration } from "./schema";
import { isServiceConfigured, serviceFingerprint, SERVICES, type DetailData, type ServiceDefinition, type ServiceId } from "./services/registry";
import { guardedBy, integrationLabels, SERVICE_META } from "./services/ids";
import { getMonitorSnapshot, guardedClient, lastSnapshot } from "./monitor";
import { resolveIntegration } from "./services/resolve";
import { expandEnvRefs } from "./secrets";
import { openAddress, type OpenableApp } from "./integration-open";
import { ServiceError } from "./services/http";
import { log, errorReason } from "./log";
import { globalSingleton } from "./singleton";
import { INTEGRATIONS_PATH } from "./admin-nav";

export type { DetailData };

// One integration's detail read: which integration (id, type, label), whether
// its write actions are on (the same `allowActions` opt-in the card gates on —
// the flag, not the credentials, crosses to the browser), its payload, and the
// error (null on success) — the same data/error shape the snapshot uses: both,
// when a read fails and an earlier one is kept (#1138), and no payload when
// there's none, so the detail body can show a calm offline state.
export type DetailResultFor<K extends ServiceId> = {
  id: string;
  service: K;
  label: string;
  actionsAllowed: boolean;
  // Where "Open Sonarr" leads (#522, #1409: lib/integration-open.ts); null
  // when there's nowhere a browser can go. Any credentials in it are left out.
  openUrl: string | null;
  data: DetailData[K] | null;
  error: string | null;
  // When `data` was read (epoch ms), where that was before this read, which
  // failed.
  readAt?: number;
};

// The discriminated union over every type, so switching on `service` narrows
// `data` to that type's payload (what the per-type detail body needs).
export type DetailResult = {
  [K in ServiceId]: DetailResultFor<K>;
}[ServiceId];

// Where a lite integration's page address leads (#755): it has no page of
// its own, so to the service itself, or to the list when it has no address a
// browser can open, to its settings there. Undefined when the id isn't a
// lite integration.
export function liteIntegrationTarget(id: string, integrations: Integration[], apps: OpenableApp[] = []): string | undefined {
  const integration = integrations.find((i) => i.id === id);
  if (!integration || !SERVICE_META[integration.type].lite) return undefined;
  return openAddress(integration, integrations, apps, expandEnvRefs) ?? `${INTEGRATIONS_PATH}?edit=${encodeURIComponent(id)}`;
}

// The last detail that came back from each integration, by its id, with the
// fingerprint of the config that read it (#1138): a page opened or reloaded
// during an outage said only "Can't reach …", while its card kept its last
// reading. In memory, as the card's is.
type LastDetail = { fingerprint: string; data: unknown; at: number };
const lastDetails = globalSingleton<Map<string, LastDetail>>("__ctrlcenterLastDetails", () => new Map());

// The newer of the page's last reading and its card's, where the card's can
// stand in for the page's (#1484): the card is read on while the page isn't
// open, so an Unraid's page showed its disks as they were the day before,
// and its card as they were a minute ago.
function newest(integration: Integration, own: LastDetail | null): Pick<LastDetail, "data" | "at"> | null {
  const card = lastSnapshot(integration);
  if (!card || (own && own.at >= card.at)) return own;
  const { fromCard } = SERVICES[integration.type] as ServiceDefinition<unknown, unknown>;
  const data = fromCard?.(card.data, own?.data ?? null);
  return data ? { data, at: card.at } : own;
}

// Fetch one configured integration's detail, by id (its Monitor URL, #300).
// Returns null when there's no such integration or it isn't configured (the
// page 404s); an unreachable one resolves to a result carrying the error,
// with what it last sent when there is any, never throws.
export async function getServiceDetail(
  id: string,
  integrations: Integration[],
  // Whether the admin reading may run dashboard actions at all (their own
  // second factor, #367, #1089).
  actionsEnabled: boolean,
  // The apps, whose address its Open takes when one is the same service.
  apps: OpenableApp[] = []
): Promise<DetailResult | null> {
  const integration = integrations.find((i) => i.id === id);
  // One disconnected or turned off since takes what was kept of it along.
  for (const kept of lastDetails.keys())
    if (!integrations.some((i) => i.id === kept && isServiceConfigured(i))) lastDetails.delete(kept);
  // A lite integration (#755) has no page, so no detail read.
  if (!integration || !isServiceConfigured(integration) || SERVICE_META[integration.type].lite) return null;
  const head = {
    id,
    service: integration.type,
    label: integrationLabels(integrations)[id],
    actionsAllowed: integration.allowActions === true && actionsEnabled,
  };
  const openUrl = openAddress(integration, integrations, apps, expandEnvRefs);
  const resolved = { ...resolveIntegration(integration), ...(openUrl ? { openUrl } : {}) };
  const base = { ...head, openUrl };
  const fingerprint = serviceFingerprint(integration);
  const read = (data: unknown): DetailResult => {
    lastDetails.set(id, { fingerprint, data, at: Date.now() });
    return { ...base, data, error: null } as DetailResult;
  };
  // A Gluetun's page shows what it guards too (#205): the qBittorrent behind
  // it, from the snapshot the Monitor's cache holds. As it is now, as on the
  // card, beside a kept reading of the tunnel too: an older one of it said it
  // was exposed once the VPN had come back at another address.
  const guarded = async (data: unknown): Promise<unknown> => {
    if (integration.type !== "gluetun") return data;
    const { guarding: _old, guardingUnread: _unread, ...tunnel } = data as DetailData["gluetun"];
    void [_old, _unread];
    const behind = guardedBy(integration, integrations);
    const client = behind ? guardedClient((await getMonitorSnapshot([behind], actionsEnabled))[0]) : null;
    // Named as the whole list names it ("qBittorrent 2").
    const label = behind ? integrationLabels(integrations)[behind.id] : "";
    if (client) return { ...tunnel, guarding: { ...client, label } };
    return behind && isServiceConfigured(behind) ? { ...tunnel, guardingUnread: label } : tunnel;
  };
  try {
    const data = await SERVICES[integration.type].detail(resolved);
    // A UniFi's page counts its devices against those it allows offline
    // (#723).
    if (integration.type === "unifi") {
      const d = data as DetailData["unifi"];
      return read({ ...d, devices: { ...d.devices, allowed: integration.offlineAllowed ?? 0 } });
    }
    return read(await guarded(data));
  } catch (e) {
    const reason = e instanceof ServiceError ? e.message : "Detail failed";
    if (!(e instanceof ServiceError)) {
      log.warn("monitor detail error", { integration: id, reason: errorReason(e) });
    }
    // Another config's is the wrong target's now.
    const own = lastDetails.get(id);
    const last = newest(integration, own?.fingerprint === fingerprint ? own : null);
    if (last) return { ...base, data: await guarded(last.data), error: reason, readAt: last.at } as DetailResult;
    return { ...base, data: null, error: reason } as DetailResult;
  }
}
