// Alerts from the integrations' health (#540): a TrueNAS pool that isn't
// healthy, a Sonarr health check failing, a container stopping, a UniFi
// device dropping off, a download stalling. Each condition is a switch on
// the integration (`alertOn`, the type's SERVICE_META alertConditions), off
// by default. Each problem it finds sends a warning, and a cleared warning
// when it's over, through the alert channels like any other alert
// (dispatchAlerts, lib/alerts.ts).
//
// Read from the Monitor's background sampler (lib/monitor-sampler.ts), so
// alerts add no requests: each minute's snapshot, as the Monitor shows it.
// (Portainer's snapshot holds counts and no names, so its condition reads an
// environment's containers when that environment's counts change. Docker's,
// #650, is the container list itself.) Only a
// new, good snapshot is a reading. An integration that can't be reached
// alerts nothing (its app's uptime check covers that) and leaves its state
// as it was, and so does a list a snapshot couldn't read. A problem takes as
// many readings in a row as an outage takes failed checks, and is over at
// the first reading without it. The state is kept in alert-state.json, so a
// restart announces nothing again.
import { integrationPath } from "@/lib/admin-nav";
import { devicesDown } from "./services/unifi-devices";
import type { Config, Integration } from "./schema";
import type { MonitorEntry, MonitorSnapshot } from "./monitor";
import type { LiteSnapshot, ServiceId, ServiceSnapshotMap } from "./services/registry";
import { alertAfterMinutes, alertConditionsOn, LITE_HEALTH_CONDITION, LITE_IDS, SERVICE_META, type LiteServiceId } from "./services/ids";
import { LITE_CATALOG } from "./services/catalog";
import { listContainerStates, type ContainerState, type PortainerSnapshot } from "./services/portainer";
import { resolveIntegration } from "./services/resolve";
import { guardVerdict, sameAddress } from "./vpn-guard";
import { activeChannels } from "./alert-channels";
import { dispatchAlerts } from "./alerts";
import { loadAlertState, readBook, writeBook } from "./alert-state";
import { siteLink } from "./urls";
import type { ReportFact } from "./webhooks";
import { globalSingleton } from "./singleton";
import { log, errorReason } from "./log";

// What one condition reads of one item in a snapshot: past the condition,
// with what the warning says, or not, with what the clearing says; or "hold"
// for an item between the two (an app deploying), which is no reading
// either way. `fact` is the item as a row of the alert's report (#534):
// what it is, and how it stands. A problem that is all message (a health
// check's, an alert's) has none.
export type ItemReading = { bad: boolean; text: string; fact?: ReportFact } | "hold";

// What one condition reads in one snapshot: each item it can see, by a key
// that stays the same while the item does (a pool's name, a TrueNAS alert's
// id). `gone` is what the clearing says for an item warned about that's no
// longer there: a TrueNAS alert that went away was resolved. Null when that
// only means the item was removed (a pool exported, an app deleted), which
// drops its warning quietly.
export type ConditionReading = {
  items: Map<string, ItemReading>;
  gone: ((warned: string) => string) | null;
  // For a condition about time (a download stalled): how long an item has
  // to stay past it before its warning, on top of the readings one takes.
  holdMs?: number;
  // The items this reading couldn't see (an environment whose containers
  // couldn't be listed): one of them missing from `items` is not gone.
  unread?: (item: string) => boolean;
};

// What a reader can ask beyond the snapshot.
export type ReaderContext = {
  // The integration as it is set up, for a condition's own options.
  integration: Pick<Integration, "type" | "alertAfter">;
  // Whether an item was read as fine before, or has a problem on the books
  // already. A condition about something that stops (a container, a device)
  // asks, so what was never seen running isn't announced as having stopped:
  // turning the switch on says nothing about what was off all along.
  known: (item: string) => boolean;
  // What the condition's loader read for this snapshot, when it has one.
  detail?: unknown;
};

type Reader<D> = (data: D, ctx?: ReaderContext) => ConditionReading | null;

// Each type's conditions, by the ids SERVICE_META lists. A reader returns
// null when the snapshot couldn't see that part this time.
type Readers = { [K in ServiceId]?: Record<string, Reader<ServiceSnapshotMap[K]>> };

// Sonarr's and Radarr's failing health checks. They carry no id, so each is
// known by its message; one that goes away has passed.
const arrHealth: Reader<ServiceSnapshotMap["sonarr"]> = (d) =>
  d.unread?.includes("health")
    ? null
    : {
        items: new Map(
          d.health.filter((h) => h.type === "error").map((h): [string, ItemReading] => [h.message, { bad: true, text: h.message }])
        ),
        gone: (warned) => `resolved: ${warned}`,
      };

const STALLED = "download stalled: ";
const ERRORED = "download errored: ";

// The containers of the environments a Portainer snapshot lists, as the
// loader below read them; null for an environment it couldn't read.
export type PortainerContainers = Map<number, ContainerState[] | null>;

// One container's reading, by `key`, named `what` in what the alert says:
// running and well, failing its health check, stopped with an error, or
// between the two. One that was never seen running is how it was left, not
// news.
function readContainer(items: Map<string, ItemReading>, key: string, what: string, c: ContainerState, known: (item: string) => boolean): void {
  const where = `container ${what}`;
  const fact = (value: string) => ({ label: what, value });
  if (c.health === "ok") items.set(key, { bad: false, text: `${where} is running normally again`, fact: fact("Running") });
  else if (c.health === "unhealthy") items.set(key, { bad: true, text: `${where} is unhealthy`, fact: fact("Unhealthy") });
  else if (c.health === "stopped") {
    const how = c.exitCode === undefined ? "" : ` (exit code ${c.exitCode})`;
    if (known(key)) items.set(key, { bad: true, text: `${where} stopped${how}`, fact: fact(`Stopped${how}`) });
  } else items.set(key, "hold");
}

// A lite integration's health rules (#755), as one condition: each rule
// that trips is a problem, known by its place in the definition, as what it
// says changes with its count. A rule whose request didn't answer this time
// is unread, so a warning on it is neither cleared nor sent again; with
// none read, there's no reading.
export const liteHealth: Reader<LiteSnapshot> = (d, ctx) => {
  const ruleCount = ctx ? (SERVICE_META[ctx.integration.type].lite ? LITE_CATALOG[ctx.integration.type as LiteServiceId].health.length : 0) : 0;
  const unread = new Set((d.unread ?? []).map((r) => `rule-${r}`));
  if (unread.size > 0 && unread.size >= ruleCount) return null;
  return {
    items: new Map(d.trouble.map((t): [string, ItemReading] => [`rule-${t.rule}`, { bad: true, text: t.text }])),
    gone: (warned) => `resolved: ${warned}`,
    ...(unread.size > 0 ? { unread: (item: string) => unread.has(item) } : {}),
  };
};

export const CONDITION_READERS: Readers = {
  ...(Object.fromEntries(LITE_IDS.filter((id) => SERVICE_META[id].alertConditions).map((id) => [id, { [LITE_HEALTH_CONDITION]: liteHealth } as Record<string, Reader<LiteSnapshot>>])) as {
    [K in LiteServiceId]?: Record<string, Reader<LiteSnapshot>>;
  }),
  qbittorrent: {
    stalled: (d, ctx) => ({
      items: new Map(d.stalled.map((t): [string, ItemReading] => [t.hash, { bad: true, text: STALLED + t.name }])),
      // Moving again, finished, paused or removed: none of them is stalled.
      // With more stalled than the snapshot names, one that drops off the
      // list may only have been crowded out, and is forgotten quietly.
      gone:
        d.counts.stalled > d.stalled.length
          ? null
          : (warned) => `no longer stalled: ${warned.startsWith(STALLED) ? warned.slice(STALLED.length) : warned}`,
      holdMs: (ctx ? alertAfterMinutes(ctx.integration, "stalled") : 0) * 60_000,
    }),
    // A torrent in error, missing files included (#722): said at once, as
    // nothing clears it but someone acting on it.
    errored: (d) => ({
      items: new Map(d.errored.map((t): [string, ItemReading] => [t.hash, { bad: true, text: ERRORED + t.name }])),
      gone:
        d.counts.errored > d.errored.length
          ? null
          : (warned) => `no longer errored: ${warned.startsWith(ERRORED) ? warned.slice(ERRORED.length) : warned}`,
    }),
  },
  sonarr: { health: arrHealth },
  radarr: { health: arrHealth },
  portainer: {
    container: (d, ctx) => {
      const lists = ctx?.detail as PortainerContainers | undefined;
      if (!lists) return null;
      const known = ctx?.known ?? (() => true);
      const several = d.endpoints.length > 1;
      const items = new Map<string, ItemReading>();
      const unread = new Set<string>();
      for (const e of d.endpoints) {
        const containers = lists.get(e.id);
        if (!containers) {
          unread.add(`${e.id}/`);
          continue;
        }
        for (const c of containers) readContainer(items, `${e.id}/${c.name}`, `${c.name}${several ? ` on ${e.name}` : ""}`, c, known);
      }
      return {
        items,
        gone: null,
        unread: (item) => unread.has(item.slice(0, item.indexOf("/") + 1)),
      };
    },
  },
  // A Docker host (#650): its snapshot is the list itself, read each time.
  docker: {
    container: (d, ctx) => {
      const known = ctx?.known ?? (() => true);
      const items = new Map<string, ItemReading>();
      for (const c of d.containers) readContainer(items, c.name, c.name, c, known);
      // Past the list's cap, one not on it may only have been crowded out.
      const unread = d.totals.total > d.containers.length;
      return { items, gone: null, ...(unread ? { unread: () => true } : {}) };
    },
  },
  unifi: {
    device: (d, ctx) => {
      if (!d.deviceStates) return null;
      const known = ctx?.known ?? (() => true);
      // Within the devices allowed offline (#723), one going offline is no
      // news either way; past them, every offline one is. With none allowed
      // every one is, whatever the count says.
      const down = !d.devices.allowed || devicesDown(d.devices);
      const items = new Map<string, ItemReading>();
      for (const dev of d.deviceStates) {
        if (dev.up) items.set(dev.id, { bad: false, text: `${dev.name} is back online`, fact: { label: dev.name, value: "Online" } });
        // Adopted but never seen connected (a spare in a drawer) isn't news.
        else if (known(dev.id))
          items.set(dev.id, down ? { bad: true, text: `${dev.name} is offline`, fact: { label: dev.name, value: "Offline" } } : "hold");
      }
      return { items, gone: null };
    },
  },
  gluetun: {
    // The VPN itself. A status Gluetun doesn't name as running or stopped is
    // neither.
    tunnel: (d) => ({
      items: new Map<string, ItemReading>([
        [
          "tunnel",
          d.tunnel === "running"
            ? { bad: false, text: "the VPN tunnel is back up", fact: { label: "VPN tunnel", value: "Up" } }
            : d.tunnel === "stopped"
              ? {
                  bad: true,
                  text: guardVerdict(d).unguarded
                    ? `the VPN tunnel is down, and ${d.guarding?.label} is still moving data`
                    : "the VPN tunnel is down",
                  fact: { label: "VPN tunnel", value: "Down" },
                }
              : "hold",
        ],
      ]),
      gone: null,
    }),
    // The qBittorrent behind it, reaching the internet some other way. It
    // reports the address it last detected, which trails a change of exit and
    // stands still while nothing moves: only a mismatch while it is moving
    // data counts, and only once it has lasted. Without a client to compare
    // (none set, or its snapshot couldn't be read) there is no reading. The
    // addresses stay out of the message: one of them may be the home's.
    leak: (d, ctx) => {
      const client = d.guarding;
      if (!client) return null;
      const same = d.tunnel === "running" ? sameAddress(d) : null;
      const item: ItemReading =
        same === true
          ? {
              bad: false,
              text: `${client.label} is going through the VPN again`,
              fact: { label: client.label, value: "Through the VPN" },
            }
          : same === false && client.transferring
            ? {
                bad: true,
                text: `${client.label} is moving data from an address that isn't the VPN's`,
                fact: { label: client.label, value: "Outside the VPN" },
              }
            : "hold";
      return {
        items: new Map([["leak", item]]),
        gone: null,
        holdMs: (ctx ? alertAfterMinutes(ctx.integration, "leak") : 0) * 60_000,
      };
    },
  },
  truenas: {
    pool: (d) => ({
      items: new Map(
        d.pools.map((p): [string, ItemReading] => [
          p.name,
          p.healthy
            ? { bad: false, text: `pool ${p.name} is healthy again`, fact: { label: `Pool ${p.name}`, value: "Healthy" } }
            : {
                bad: true,
                text: p.status === "ONLINE" ? `pool ${p.name} isn't healthy` : `pool ${p.name} is ${p.status}`,
                fact: { label: `Pool ${p.name}`, value: p.status === "ONLINE" ? "Not healthy" : p.status },
              },
        ])
      ),
      gone: null,
    }),
    alert: (d) =>
      d.unread?.includes("alerts")
        ? null
        : {
            items: new Map(d.alerts.map((a): [string, ItemReading] => [a.id, { bad: true, text: a.message }])),
            gone: (warned) => `resolved: ${warned}`,
          },
    app: (d) =>
      d.unread?.includes("apps")
        ? null
        : {
            items: new Map(
              d.apps.map((a): [string, ItemReading] => [
                a.name,
                a.running
                  ? { bad: false, text: `app ${a.name} is running again`, fact: { label: `App ${a.name}`, value: "Running" } }
                  : a.state === "STOPPED" || a.state === "CRASHED"
                    ? {
                        bad: true,
                        text: `app ${a.name} ${a.state === "CRASHED" ? "crashed" : "stopped"}`,
                        fact: { label: `App ${a.name}`, value: a.state === "CRASHED" ? "Crashed" : "Stopped" },
                      }
                    : "hold",
              ])
            ),
            gone: null,
          },
  },
};

function readCondition(e: MonitorEntry, condition: string, ctx: ReaderContext): ConditionReading | null {
  const read = (CONDITION_READERS[e.type] as Record<string, Reader<unknown>> | undefined)?.[condition];
  return read && e.data ? read(e.data, ctx) : null;
}

// One problem between readings: whether its warning went out, how many new
// readings in a row have found it (stopping at the confirmations a warning
// needs), and what the last one said, for the clearing of an item that
// goes away. `since` is when this run of readings began, kept for a
// condition about time.
export type HealthState = { warned: boolean; streak: number; text: string; since?: number };
// `facts` are the report's rows (#534): the item's own, or, for one message
// about several, each of theirs. `headline` is set on a merged one alone.
export type HealthEvent = {
  key: string;
  integration: string;
  condition: string;
  type: "warning" | "cleared";
  detail: string;
  facts?: ReportFact[];
  headline?: string;
};
export type HealthReading = { integration: string; condition: string; reading: ConditionReading };

// The book's key for one item of one condition of one integration.
// Integration and condition ids hold no "|".
export const healthKey = (integration: string, condition: string, item: string) =>
  `${integration}|${condition}|${item}`;

const TEXT_MAX = 300;

// Pure step, alongside evaluateThresholds (lib/widget-alerts.ts): each
// reading here is a new one.
export function evaluateHealth(
  prev: Map<string, HealthState>,
  readings: HealthReading[],
  confirmations: number,
  now = Date.now()
): { next: Map<string, HealthState>; events: HealthEvent[] } {
  const need = Math.max(1, Math.floor(confirmations));
  const next = new Map(prev);
  const events: HealthEvent[] = [];
  for (const { integration, condition, reading } of readings) {
    const prefix = healthKey(integration, condition, "");
    const holdMs = Math.max(0, reading.holdMs ?? 0);
    for (const [item, r] of reading.items) {
      if (r === "hold") continue;
      const key = prefix + item;
      const cur = next.get(key);
      if (r.bad) {
        const streak = Math.min(need, (cur?.streak ?? 0) + 1);
        const since = cur?.since ?? now;
        const warned = cur?.warned === true || (streak >= need && now - since >= holdMs);
        if (warned && !cur?.warned)
          events.push({ key, integration, condition, type: "warning", detail: r.text, ...(r.fact ? { facts: [r.fact] } : {}) });
        next.set(key, { warned, streak, text: r.text.slice(0, TEXT_MAX), ...(holdMs > 0 ? { since } : {}) });
      } else if (cur) {
        if (cur.warned)
          events.push({ key, integration, condition, type: "cleared", detail: r.text, ...(r.fact ? { facts: [r.fact] } : {}) });
        next.delete(key);
      }
    }
    for (const [key, cur] of next) {
      const item = key.slice(prefix.length);
      if (!key.startsWith(prefix) || reading.items.has(item) || reading.unread?.(item)) continue;
      if (cur.warned && reading.gone)
        events.push({ key, integration, condition, type: "cleared", detail: reading.gone(cur.text) });
      next.delete(key);
    }
  }
  return { next, events };
}

// How many problems one message names before it counts the rest, and how
// many its report lists.
const MERGE_NAMED = 5;
const MERGE_LISTED = 20;

// One message for what one reading found under one condition: a switch that
// drops takes every access point behind it, and that is one piece of news,
// not ten. Events come out in the order their first one was found.
export function mergeEvents(events: HealthEvent[]): HealthEvent[] {
  const groups = new Map<string, HealthEvent[]>();
  for (const e of events) {
    const group = `${e.integration}|${e.condition}|${e.type}`;
    groups.set(group, [...(groups.get(group) ?? []), e]);
  }
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0];
    const named = group.slice(0, MERGE_NAMED).map((e) => e.detail);
    const rest = group.length - named.length;
    // The report (#534): each item a row when every one has one, else what
    // each says, a line apiece; and a headline short enough to be one.
    const listed = group.slice(0, MERGE_LISTED);
    const unlisted = group.length - listed.length;
    const facts: ReportFact[] = group.every((e) => e.facts?.length)
      ? [...listed.flatMap((e) => e.facts ?? []), ...(unlisted > 0 ? [{ label: "And", value: `${unlisted} more` }] : [])]
      : [
          {
            label: group[0].type === "warning" ? "Problems" : "Cleared",
            value: [...listed.map((e) => e.detail), ...(unlisted > 0 ? [`and ${unlisted} more`] : [])].join("\n"),
          },
        ];
    return {
      ...group[0],
      key: healthKey(group[0].integration, group[0].condition, ""),
      detail: [...named, ...(rest > 0 ? [`and ${rest} more`] : [])].join("; "),
      facts,
      // A message that ends its own sentence (an alert's) doesn't end it twice.
      headline: `${group[0].detail.replace(/[\s.,;:!?]+$/, "")} and ${group.length - 1} more`,
    };
  });
}

// A problem as alert-state.json holds it.
function isHealthState(v: unknown): v is HealthState {
  const h = v as HealthState | null;
  return (
    !!h &&
    typeof h === "object" &&
    typeof h.warned === "boolean" &&
    typeof h.streak === "number" &&
    Number.isInteger(h.streak) &&
    h.streak >= 0 &&
    typeof h.text === "string" &&
    (h.since === undefined || (typeof h.since === "number" && Number.isFinite(h.since)))
  );
}

// When each integration's last counted snapshot was taken. Kept in memory
// only: the Monitor's cache starts empty after a restart, so its first
// snapshot then is a new one.
const counted = globalSingleton("__ctrlcenterHealthReadings", () => new Map<string, number>());
// The items read as fine at some reading, by their book key (see
// ReaderContext.known). In memory only: after a restart an item is known
// again at its first good reading, or by the problem the book holds for it.
const seen = globalSingleton("__ctrlcenterHealthSeen", () => new Set<string>());
// Each Portainer environment's containers as last listed, with the counts
// the snapshot showed then.
type ListedContainers = { counts: string; containers: ContainerState[] };
const listed = globalSingleton("__ctrlcenterHealthContainers", () => new Map<string, Map<number, ListedContainers>>());
// The environments whose list last failed, so the log says so once.
const unlisted = globalSingleton("__ctrlcenterHealthUnlisted", () => new Set<string>());

// For the tests: forget what was counted, seen and listed, as a restart would.
export function resetCountedSnapshots(): void {
  counted.clear();
  seen.clear();
  listed.clear();
  unlisted.clear();
}

// Portainer's snapshot has each environment's counts and no names, so the
// alert reads an environment's containers itself: once to begin with, and
// again whenever its counts change, not every minute. An environment
// Portainer holds no counts for (its agent is down), or whose list fails,
// keeps the list it had; with none, it is unread this time.
async function loadContainers(integration: Integration, data: PortainerSnapshot): Promise<PortainerContainers> {
  const cache = listed.get(integration.id) ?? new Map<number, ListedContainers>();
  listed.set(integration.id, cache);
  const live = new Set(data.endpoints.map((e) => e.id));
  for (const id of cache.keys()) if (!live.has(id)) cache.delete(id);
  const cfg = resolveIntegration(integration);
  await Promise.all(
    data.endpoints.map(async (e) => {
      if (!e.hasSnapshot) return;
      const counts = `${e.running}/${e.stopped}/${e.unhealthy}/${e.total}`;
      if (cache.get(e.id)?.counts === counts) return;
      const tag = `${integration.id}/${e.id}`;
      try {
        cache.set(e.id, { counts, containers: await listContainerStates(cfg, e.id) });
        unlisted.delete(tag);
      } catch (err) {
        if (!unlisted.has(tag)) {
          unlisted.add(tag);
          log.warn("integration alerts: can't list an environment's containers", {
            integration: integration.id,
            environment: e.name,
            reason: errorReason(err),
          });
        }
      }
    })
  );
  return new Map(data.endpoints.map((e) => [e.id, cache.get(e.id)?.containers ?? null]));
}

// What a condition reads beyond the snapshot, where it needs to.
const DETAIL_LOADERS: { [K in ServiceId]?: Record<string, (i: Integration, data: ServiceSnapshotMap[K]) => Promise<unknown>> } = {
  portainer: { container: loadContainers },
};

// One run of the check, on the snapshot the sampler just read.
export async function checkIntegrationAlerts(
  config: Pick<Config, "settings" | "integrations">,
  snapshot: MonitorSnapshot,
  now = Date.now()
): Promise<void> {
  const alerts = config.settings.alerts;
  if (!alerts.enabled || activeChannels(alerts).length === 0) return;
  await loadAlertState();
  const watched = new Map<string, string[]>();
  const byId = new Map<string, Integration>();
  for (const i of config.integrations) {
    const on = alertConditionsOn(i);
    if (on.length === 0) continue;
    watched.set(i.id, on);
    byId.set(i.id, i);
  }
  // A condition switched off, or an integration removed, takes its problems
  // along, quietly, and what was known of its items.
  const prev = readBook("health", isHealthState);
  const isWatched = (key: string) => {
    const [id, condition] = key.split("|");
    return watched.get(id)?.includes(condition) === true;
  };
  for (const key of prev.keys()) if (!isWatched(key)) prev.delete(key);
  for (const key of seen) if (!isWatched(key)) seen.delete(key);
  for (const id of counted.keys()) if (!watched.has(id)) counted.delete(id);
  for (const id of listed.keys()) if (!watched.get(id)?.includes("container")) listed.delete(id);
  const readings: HealthReading[] = [];
  const entries = new Map<string, MonitorEntry>();
  for (const e of snapshot) {
    const conditions = watched.get(e.id);
    const integration = byId.get(e.id);
    if (!conditions || !integration || !e.data || e.error !== null || e.at === null || e.at <= (counted.get(e.id) ?? 0)) continue;
    counted.set(e.id, e.at);
    entries.set(e.id, e);
    for (const condition of conditions) {
      const load = (DETAIL_LOADERS[e.type] as Record<string, (i: Integration, data: unknown) => Promise<unknown>> | undefined)?.[
        condition
      ];
      const prefix = healthKey(e.id, condition, "");
      const reading = readCondition(e, condition, {
        integration,
        known: (item) => seen.has(prefix + item) || prev.has(prefix + item),
        ...(load ? { detail: await load(integration, e.data) } : {}),
      });
      if (!reading) continue;
      for (const [item, r] of reading.items) if (r !== "hold" && !r.bad) seen.add(prefix + item);
      // What this reading no longer lists is no longer known: a host that
      // runs a job under a new name each night would otherwise be remembered
      // one name at a time.
      for (const key of seen) {
        const item = key.slice(prefix.length);
        if (key.startsWith(prefix) && !reading.items.has(item) && !reading.unread?.(item)) seen.delete(key);
      }
      readings.push({ integration: e.id, condition, reading });
    }
  }
  const { next, events } = evaluateHealth(prev, readings, alerts.confirmations, now);
  writeBook("health", next);
  if (events.length === 0) return;
  const siteUrl = config.settings.siteUrl;
  await dispatchAlerts(
    alerts,
    mergeEvents(events).flatMap((ev) => {
      const e = entries.get(ev.integration);
      if (!e) return [];
      return [
        {
          event: {
            id: ev.key,
            type: ev.type,
            detail: ev.detail,
            ...(ev.facts ? { facts: ev.facts } : {}),
            ...(ev.headline ? { headline: ev.headline } : {}),
          },
          subject: {
            kind: "integration" as const,
            id: e.id,
            name: e.label,
            url: siteLink(siteUrl, integrationPath(e.id)),
          },
        },
      ];
    }),
    now,
    { title: config.settings.title, timeZone: config.settings.timezone }
  );
}
