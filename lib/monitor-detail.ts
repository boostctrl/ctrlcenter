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
import { isServiceConfigured, SERVICES, type DetailData, type ServiceId } from "./services/registry";
import { guardedBy, integrationLabels, SERVICE_META } from "./services/ids";
import { getMonitorSnapshot, guardedClient } from "./monitor";
import { resolveIntegration } from "./services/resolve";
import { ServiceError } from "./services/http";
import { log, errorReason } from "./log";
import { INTEGRATIONS_PATH } from "./admin-nav";

export type { DetailData };

// One integration's detail read: which integration (id, type, label), whether
// its write actions are on (the same `allowActions` opt-in the card gates on —
// the flag, not the credentials, crosses to the browser), its payload (null
// when unreachable), and the error (null on success) — the same data/error
// shape the snapshot uses, so the detail body can show a calm offline state.
export type DetailResultFor<K extends ServiceId> = {
  id: string;
  service: K;
  label: string;
  actionsAllowed: boolean;
  // The service's own address, for "Open Sonarr" (#522); null when it isn't
  // a usable one. Any credentials in it are left out.
  openUrl: string | null;
  data: DetailData[K] | null;
  error: string | null;
};

// The discriminated union over every type, so switching on `service` narrows
// `data` to that type's payload (what the per-type detail body needs).
export type DetailResult = {
  [K in ServiceId]: DetailResultFor<K>;
}[ServiceId];

// Where a lite integration's page address leads (#755): it has no page of
// its own, so to the service itself, or to the list when its address isn't
// one a browser can open, to its settings there. Undefined when the id
// isn't a lite integration.
//
// Its address is the one CtrlCenter's server reads, often a container's name
// or an API path a browser can't open, so the app for the same service is
// preferred when there's one: the app at the same host and port, or else the one app
// named for it (#755's try-out: Open on Pi-hole showed {"error":
// "Unauthorized"}).
export function liteIntegrationTarget(
  id: string,
  integrations: Integration[],
  apps: { name: string; url: string }[] = []
): string | undefined {
  const integration = integrations.find((i) => i.id === id);
  if (!integration || !SERVICE_META[integration.type].lite) return undefined;
  const url = resolveIntegration(integration).url;
  const app = appFor(url, [integration.name, SERVICE_META[integration.type].label], apps);
  return (app && openUrlOf(app.url)) ?? openUrlOf(url) ?? `${INTEGRATIONS_PATH}?edit=${encodeURIComponent(id)}`;
}

// Host and port: services often share a host on different ports.
const hostOf = (url: string): string | null => {
  try {
    const u = new URL(url.trim());
    return `${u.hostname.toLowerCase()}:${u.port || (u.protocol === "https:" ? "443" : "80")}`;
  } catch {
    return null;
  }
};
const nameKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

// The one app at the integration's host and port, or else the one named
// as it is.
function appFor<A extends { name: string; url: string }>(url: string, names: string[], apps: A[]): A | undefined {
  const host = hostOf(url);
  const one = (list: A[]) => (list.length === 1 ? list[0] : undefined);
  const keys = names.map(nameKey).filter(Boolean);
  return (host ? one(apps.filter((a) => hostOf(a.url) === host)) : undefined) ?? one(apps.filter((a) => keys.includes(nameKey(a.name))));
}

function openUrlOf(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.username = "";
    u.password = "";
    return u.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

// Fetch one configured integration's detail, by id (its Monitor URL, #300).
// Returns null when there's no such integration or it isn't configured (the
// page 404s); an unreachable one resolves to a result carrying the error,
// never throws.
export async function getServiceDetail(
  id: string,
  integrations: Integration[],
  // Whether the site lets dashboard actions run at all (two-factor
  // authentication on, #367).
  actionsEnabled: boolean
): Promise<DetailResult | null> {
  const integration = integrations.find((i) => i.id === id);
  // A lite integration (#755) has no page, so no detail read.
  if (!integration || !isServiceConfigured(integration) || SERVICE_META[integration.type].lite) return null;
  const head = {
    id,
    service: integration.type,
    label: integrationLabels(integrations)[id],
    actionsAllowed: integration.allowActions === true && actionsEnabled,
  };
  const resolved = resolveIntegration(integration);
  const base = { ...head, openUrl: SERVICE_META[integration.type].noWebUi ? null : openUrlOf(resolved.url) };
  try {
    const data = await SERVICES[integration.type].detail(resolved);
    // A Gluetun's page shows what it guards too (#205): the qBittorrent
    // behind it, from the snapshot the Monitor's cache holds.
    if (integration.type === "gluetun") {
      const behind = guardedBy(integration, integrations);
      const client = behind ? guardedClient((await getMonitorSnapshot([behind], actionsEnabled))[0]) : null;
      // Named as the whole list names it ("qBittorrent 2").
      if (client) {
        const guarding = { ...client, label: integrationLabels(integrations)[client.id] };
        return { ...base, data: { ...data, guarding }, error: null } as DetailResult;
      }
    }
    // A UniFi's page counts its devices against those it allows offline
    // (#723).
    if (integration.type === "unifi") {
      const d = data as DetailData["unifi"];
      return { ...base, data: { ...d, devices: { ...d.devices, allowed: integration.offlineAllowed ?? 0 } }, error: null } as DetailResult;
    }
    return { ...base, data, error: null } as DetailResult;
  } catch (e) {
    const reason = e instanceof ServiceError ? e.message : "Detail failed";
    if (!(e instanceof ServiceError)) {
      log.warn("monitor detail error", { integration: id, reason: errorReason(e) });
    }
    return { ...base, data: null, error: reason } as DetailResult;
  }
}
