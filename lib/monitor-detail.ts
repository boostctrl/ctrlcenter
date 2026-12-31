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

import { wholeReading } from "./failure-log";
import type { Integration } from "./schema";
import { isServiceConfigured, serviceFingerprint, SERVICES, type DetailData, type ServiceDefinition, type ServiceId } from "./services/registry";
import { alertConditionsOn, guardedBy, integrationLabels, isLiteType, LITE_HEALTH_CONDITION } from "./services/ids";
import { getMonitorSnapshot, guardedClient, lastSnapshot, listeningPort, withBackupWait, type MonitorEntry } from "./monitor";
import { resolveIntegration, signInOf } from "./services/resolve";
import { expandEnvRefs } from "./secrets";
import { openAddress, type OpenableApp } from "./integration-open";
import { ServiceError } from "./services/http";
import { namingUnset } from "./services/unset";
import { getQbittorrentPort } from "./services/qbittorrent";
import { withoutServers } from "./services/seerr";
import { alertsStanding, type Standing } from "./integration-alerts";
import { withLiteWhich, type LitePage, type LiteSnapshot } from "./services/lite";
import { LITE_CATALOG, type LiteServiceId } from "./services/catalog";
import { fieldKey } from "./services/catalog/schema";
import { hasMoved } from "@/components/monitor/glances";
import { historyOf, loadHistory, type HistoryRange } from "./monitor-history";
import { globalSingleton } from "./singleton";
import { portTrouble } from "./vpn-guard";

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
  // Its actions are on, and this admin has no second factor of their own.
  needsTwoFactor?: true;
  // A qBittorrent that isn't on the port the Gluetun in front of it forwards
  // (#802), and that Gluetun's id.
  vpnPort?: { id: string; says: string; fix: string };
  // Where "Open Sonarr" leads (#522, #1409: lib/integration-open.ts); null
  // when there's nowhere a browser can go. Any credentials in it are left out.
  openUrl: string | null;
  data: DetailData[K] | null;
  error: string | null;
  // When `data` was read (epoch ms), where that was before this read, which
  // failed; a lighter one's always, whose page shows its card's reading.
  readAt?: number;
  // Whether a lighter one's health problems send alerts, as its page says.
  alerts?: boolean;
  // Of a full one whose page says which alerts it can send (SAYS_ALERTS): its
  // conditions that are on, and what those say of it now.
  alertsOn?: string[];
  standing?: Standing[];
  // Of a lighter one: whether its last day has something to draw.
  overTime?: boolean;
};

// The discriminated union over every type, so switching on `service` narrows
// `data` to that type's payload (what the per-type detail body needs).
export type DetailResult = {
  [K in ServiceId]: DetailResultFor<K>;
}[ServiceId];

// The full ones that had no alerts until 3.10 (#1443), whose pages say they
// can be had. The others' problems are on their pages in sections of their own.
const SAYS_ALERTS: readonly ServiceId[] = ["adguard", "npm", "plex", "jellyfin", "seerr", "unifi"];

// How long a lighter one's page waits for a reading that's due before it shows
// the one at hand, and then for which ones a problem is about.
const LITE_WAIT_MS = 3_000;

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

// What a lighter one's page has room for and its card hasn't (#1442): which ones
// each problem is about, all of them and in full. Where that takes a request of
// its own, it's asked for now, by the page alone, and of what's wrong alone;
// while the service doesn't answer, it's as it said of the reading shown.
async function litePage(integration: Integration, entry: MonitorEntry): Promise<LitePage | undefined> {
  if (!isLiteType(integration.type) || !entry.data) return undefined;
  const page = (lastSnapshot(integration)?.data as LiteSnapshot | undefined)?.page;
  if (!page) return undefined;
  const fingerprint = serviceFingerprint(integration);
  const { trouble, news = [] } = entry.data as LiteSnapshot;
  if (entry.error !== null) {
    const kept = lastDetails.get(integration.id);
    return kept?.fingerprint === fingerprint && kept.at >= (entry.readAt ?? Infinity) ? (kept.data as LitePage) : page;
  }
  const tripped = [...trouble, ...news].map((t) => t.rule);
  const asked = withLiteWhich(integration.type, resolveIntegration(integration), page, tripped);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<LitePage>((resolve) => (timer = setTimeout(() => resolve(page), LITE_WAIT_MS)));
  const whole = await Promise.race([asked, late]).finally(() => clearTimeout(timer));
  lastDetails.set(integration.id, { fingerprint, data: whole, at: Date.now() });
  return whole;
}

// Whether a lighter one's last day has something to draw, or is yet to have two
// readings: with every line flat, its charts were the figures above them again
// (#1442). By the hour until there's a day to go by, as the page shows it.
async function moved(id: string, type: LiteServiceId): Promise<boolean> {
  await loadHistory();
  const keys = LITE_CATALOG[type].fields.filter((f) => f.format !== "since").map((f) => fieldKey(f.label));
  const over = (range: HistoryRange) => {
    const { series } = historyOf(id, range);
    return keys.map((key) => (series[key] ?? []).filter((v) => v !== null)).filter((values) => values.length > 1);
  };
  const day = over("day");
  const lines = day.length > 0 ? day : over("hour");
  return lines.length === 0 || lines.some(hasMoved);
}

// What another service adds to a page, waited for this long: it's there the
// next time.
const SOON_MS = 1_500;
async function soon<T extends object>(value: Promise<T>): Promise<T | Record<string, never>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Record<string, never>>((resolve) => (timer = setTimeout(() => resolve({}), SOON_MS)));
  return Promise.race([value, late]).finally(() => clearTimeout(timer));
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
  if (!integration || !isServiceConfigured(integration)) return null;
  const head = {
    id,
    service: integration.type,
    label: integrationLabels(integrations)[id],
    actionsAllowed: integration.allowActions === true && actionsEnabled,
    ...(integration.allowActions === true && !actionsEnabled ? { needsTwoFactor: true as const } : {}),
  };
  const openUrl = openAddress(integration, integrations, apps, expandEnvRefs);
  const base = { ...head, openUrl };
  // A lighter one's page (#1442) is made from the reading its card shows, so
  // the two agree, a page left open asks its service for next to nothing more,
  // and a rate has the reading before it to go by.
  if (isLiteType(integration.type)) {
    const [entry] = await getMonitorSnapshot([integration], actionsEnabled, { waitMs: LITE_WAIT_MS });
    const alerts = alertConditionsOn(integration).includes(LITE_HEALTH_CONDITION);
    const page = await litePage(integration, entry);
    return { ...base, data: page ? { ...entry.data, page } : entry.data, error: entry.error, ...(entry.readAt ? { readAt: entry.readAt } : {}), alerts, overTime: await moved(id, integration.type) } as DetailResult;
  }
  const resolved = { ...resolveIntegration(integration), ...(openUrl ? { openUrl } : {}) };
  const fingerprint = serviceFingerprint(integration);
  const shown = (data: unknown) => {
    // As its card has it (#1482).
    if (integration.type === "proxmox") return withBackupWait(data as DetailData["proxmox"], integration);
    // Where Seerr's requests go is for who may choose it (#985).
    if (integration.type === "seerr" && !head.actionsAllowed) return withoutServers(data as DetailData["seerr"]);
    return data;
  };
  const alerting = async (data: DetailData[ServiceId] | null) =>
    SAYS_ALERTS.includes(integration.type) ? { alertsOn: alertConditionsOn(integration), standing: data ? await alertsStanding(integration, data) : [] } : {};
  // Said on qBittorrent's page too, where it's put right.
  const vpnPort = async (): Promise<Pick<DetailResult, "vpnPort">> => {
    const guard = integration.type === "qbittorrent" ? integrations.find((i) => i.type === "gluetun" && isServiceConfigured(i) && guardedBy(i, integrations)?.id === id) : undefined;
    if (!guard) return {};
    const [[vpn], listensOn] = await Promise.all([getMonitorSnapshot([guard], actionsEnabled, { all: integrations }), listeningPort(integration)]);
    if (vpn.type !== "gluetun" || !vpn.data || vpn.error !== null) return {};
    const trouble = portTrouble({ ...vpn.data, guarding: { id, label: head.label, transferring: false, active: 0, address: null, listensOn } });
    return trouble ? { vpnPort: { id: guard.id, ...trouble } } : {};
  };
  const read = async (data: unknown): Promise<DetailResult> => {
    lastDetails.set(id, { fingerprint, data, at: Date.now() });
    return { ...base, data: shown(data), error: null, ...(await alerting(data as DetailData[ServiceId])), ...(await soon(port)) } as DetailResult;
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
    // And the port it listens on (#802), as it is now: the cards' may be a
    // moment old.
    if (client && behind) {
      const listensOn = await getQbittorrentPort(resolveIntegration(behind)).catch(() => null);
      return { ...tunnel, guarding: { ...client, label, listensOn } };
    }
    return behind && isServiceConfigured(behind) ? { ...tunnel, guardingUnread: label } : tunnel;
  };
  // Read beside its own, which doesn't wait long for it.
  const port = vpnPort().catch(() => ({}));
  try {
    const show = async (): Promise<DetailResult> => {
      const data = await namingUnset<unknown>(resolved, () => SERVICES[integration.type].detail(resolved));
      // A UniFi's page counts its devices against those it allows offline
      // (#723).
      if (integration.type === "unifi") {
        const d = data as DetailData["unifi"];
        return read({ ...d, devices: { ...d.devices, allowed: integration.offlineAllowed ?? 0 } });
      }
      return read(await guarded(data));
    };
    return await wholeReading(resolved.url, { integration: id }, show, signInOf(resolved));
  } catch (e) {
    // The log has it already (wholeReading).
    const reason = e instanceof ServiceError ? e.message : "Detail failed";
    // Another config's is the wrong target's now.
    const own = lastDetails.get(id);
    const last = newest(integration, own?.fingerprint === fingerprint ? own : null);
    if (last) return { ...base, data: shown(await guarded(last.data)), error: reason, readAt: last.at, ...(await alerting(last.data as DetailData[ServiceId])) } as DetailResult;
    return { ...base, data: null, error: reason, ...(await alerting(null)) } as DetailResult;
  }
}
