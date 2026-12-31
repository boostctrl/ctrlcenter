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
// environment's containers when that environment's counts change; Sonarr's
// and Radarr's have no queue, so theirs about a stuck download reads it, and
// Plex's update and Jellyfin's tasks are read every few minutes, #1443.
// Docker's, #650, is the container list itself.) Only a
// new, good snapshot is a reading. An integration that can't be reached
// alerts nothing (its app's uptime check covers that) and leaves its state
// as it was, and so does a list a snapshot couldn't read. A problem takes as
// many readings in a row as an outage takes failed checks, but for a power cut
// (#1419, `outage`), and is over at the first reading without it. The state is kept in alert-state.json, so a
// restart announces nothing again.
import { integrationPath } from "@/lib/admin-nav";
import { devicesDown } from "./services/unifi-devices";
import type { Config, Integration } from "./schema";
import type { MonitorEntry, MonitorSnapshot } from "./monitor";
import type { DetailData, LiteSnapshot, ServiceId, ServiceSnapshotMap } from "./services/registry";
import { alertAfterMinutes, alertConditionsOn, alertOverCount, LITE_HEALTH_CONDITION, LITE_IDS, SERVICE_META, type LiteServiceId } from "./services/ids";
import { LITE_CATALOG } from "./services/catalog";
import { listNames, namedRule, NAMED, sayRule, sayWell } from "./services/catalog/schema";
import { getPlexUpdate } from "./services/plex";
import { getJellyfinTaskEnds, type JellyfinTaskEnd } from "./services/jellyfin";
import { NPM_EXPIRING_DAYS } from "./services/npm";
import { getArrStuck, type ArrKind, type ArrStuckDownload, type ArrStuckQueue } from "./services/arr";
import { listContainerStates, type ContainerState, type PortainerSnapshot } from "./services/portainer";
import { arrayIssue, arraySetUp, arrayStateWords, diskIssue, diskState, grouped, kindOfName, parityIssue } from "./services/unraid-health";
import { UNRAID_DISK_CAP, type UnraidDiskKind } from "./services/unraid";
import { PROXMOX_HA_CAP } from "./services/proxmox";
import { PROXMOX_FULL_CLEARS, backupOf, backupsNotRead, guestName, storageFull, storageName } from "./services/proxmox-health";
import { entryIssue } from "./services/homeassistant-health";
import { HA_GONE_AFTER_MS, haEntityNow, haListed } from "./services/homeassistant";
import { serviceTrouble } from "./service-errors";
import { resolveIntegration } from "./services/resolve";
import { guardVerdict, sameAddress } from "./vpn-guard";
import { activeChannels } from "./alert-channels";
import { dispatchAlerts, forgetKept } from "./alerts";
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
// `rank` orders the items of one message, the worst first (a critical repair
// before a warning, #651's try-out); none ranks as 0. `level`: how many it
// counts, where that can grow (a lighter integration's "2 checks are
// down"): one warned about that grows past what was said is said again
// (#1163). `which`: each of those, where they can be told apart, so a warning
// goes by which have been told of and not how many, and one of them is
// waited for and confirmed on its own; `saying` is the text with some named
// first, and with what's only so now, which its clearing leaves out: `tail`,
// what it then ends with. `as`: what a report calls it (AlertEvent's). `holdMs`: how long this one lasts before its warning, where it
// isn't as long as its condition's others (a critical alert among them).
// `outage`: one that goes out at the first reading that has it, and is an
// outage to a channel's quiet hours, with its clearing (#1419).
// `warn`: on its own page it's worth a look, in amber, and not red (#1443).
// `about`: the name of the one thing it's about, which its text opens with, so
// that two things said of one UPS are one sentence (#1419).
export type ItemReading =
  | {
      bad: boolean;
      text: string;
      fact?: ReportFact;
      rank?: number;
      level?: number;
      which?: string[];
      saying?: (first: ReadonlySet<string>, more: boolean) => string;
      tail?: string;
      as?: string;
      holdMs?: number;
      outage?: true;
      warn?: true;
      about?: string;
    }
  | "hold";

// What one condition reads in one snapshot: each item it can see, by a key
// that stays the same while the item does (a pool's name, a TrueNAS alert's
// id). `gone` is what the clearing says for an item warned about that's no
// longer there, given what its warning said and its key: a TrueNAS alert
// that went away was resolved. Null, or a `gone` that answers null, when
// that only means the item was removed (a pool exported, an app deleted),
// which drops its warning quietly.
export type ConditionReading = {
  items: Map<string, ItemReading>;
  // `told`: which it told of, where they can be told apart.
  gone: ((warned: string, item?: string, told?: readonly string[]) => string | null) | null;
  // How long an item warned about has to stay gone before it clears, where
  // a reading or two without it says little (Home Assistant's repairs,
  // raised again as its integrations set up after a restart, #651), and
  // the earliest that wait may count from: when the service was last seen
  // running as itself again. Gone before it restarted, or before it went
  // unread for longer than the wait, the wait starts once it's back.
  goneAfterMs?: number;
  goneFrom?: number;
  // What each of `gone`'s clearings opens with ("archived in Unraid: "),
  // and ends with (", though 2 checks are down"), each said once where
  // several are merged into one message.
  goneLead?: string;
  goneTail?: string;
  // And what one of them was about, as an item's `about` is.
  goneAbout?: (item: string, told?: readonly string[]) => string | undefined;
  // How a message about several warnings opens, over their names alone:
  // "9 downloads are stuck: A; B" (#1398), where each one's reason, often the
  // same, left no room for how many. What's wrong with each is in the report.
  many?: (n: number) => string;
  // For a condition about time (a download stalled): how long an item has
  // to stay past it before its warning, on top of the readings one takes.
  holdMs?: number;
  // A condition whose items are events, not states (Home Assistant's
  // repairs and notifications, #651): each is sent at the first reading
  // that sees it, without the readings in a row a state takes to confirm.
  // A notification raised doesn't flap the way a check does.
  atOnce?: boolean;
  // The items this reading couldn't see (an environment whose containers
  // couldn't be listed): one of them missing from `items` is not gone.
  unread?: (item: string) => boolean;
};

// What a reader can ask beyond the snapshot.
export type ReaderContext = {
  // The integration as it is set up, for a condition's own options.
  integration: Pick<Integration, "type" | "alertAfter" | "alertOver"> & { id?: string };
  // When the reading is taken, for a condition that minds how long ago
  // something began.
  now?: number;
  // Whether an item was read as fine before, or has a problem on the books
  // already. A condition about something that stops (a container, a device)
  // asks, so what was never seen running isn't announced as having stopped:
  // turning the switch on says nothing about what was off all along.
  known: (item: string) => boolean;
  // Whether a warning of it went out and it isn't over.
  warned?: (item: string) => boolean;
  // What the condition's loader read for this snapshot, when it has one.
  detail?: unknown;
};

type Reader<D> = (data: D, ctx?: ReaderContext) => ConditionReading | null;

// Each type's conditions, by the ids SERVICE_META lists. A reader returns
// null when the snapshot couldn't see that part this time.
type Readers = { [K in ServiceId]?: Record<string, Reader<ServiceSnapshotMap[K]>> };

// What a problem's clearing opens with, said once for several (#1159:
// "resolved: Its last config reload failed; resolved: 1 upstream is down").
const RESOLVED = "resolved: ";
// Then what was wrong, as something past: "Resolved: 1 endpoint is failing"
// read at a glance as if it still was (#1482). A lighter integration's rule is
// our own sentence, up to the names after it; what a service said itself is
// quoted.
const PAST: Record<string, string> = { is: "was", are: "were", "isn't": "wasn't", has: "had", have: "had", says: "said", needs: "needed", need: "needed" };
const inPast = (sentence: string): string => sentence.replace(/\b(?:isn't|is|are|has|have|says|needs?)(?![\w'])/g, (w) => PAST[w]);
const wasSo = (warned: string): string => {
  const [sentence, ...names] = warned.split(": ");
  return [inPast(sentence), ...names].join(": ");
};
const saidSo = (warned: string): string => `${RESOLVED}“${warned}”`;
// Or how it is now, where a rule is about one state and not a count (#1443):
// "Resolved: Blocking is on" says it at a glance, where "Blocking was off"
// was read twice. Unless another rule on the same thing still finds it wrong.
function wellNow(type: ServiceId | undefined, item: string | undefined, tripped: LiteSnapshot["trouble"]): string | null {
  const rules = type && SERVICE_META[type].lite ? LITE_CATALOG[type as LiteServiceId].health : [];
  const rule = item === undefined ? undefined : rules[Number(item.slice("rule-".length))];
  if (!rule || rule.reduce === "count") return null;
  const well = sayWell(rule);
  return tripped.some((t) => rules[t.rule] && sayWell(rules[t.rule]) === well) ? null : well;
}

// Sonarr's and Radarr's failing health checks. They carry no id, so each is
// known by its message; one that goes away has passed.
const arrHealth: Reader<ServiceSnapshotMap["sonarr"]> = (d) =>
  d.unread?.includes("health")
    ? null
    : {
        items: new Map(
          d.health.filter((h) => h.type === "error").map((h): [string, ItemReading] => [h.message, { bad: true, text: h.message }])
        ),
        gone: saidSo,
        goneLead: RESOLVED,
      };

// A download stuck in Sonarr's or Radarr's queue (#1398), by the download
// client's id for it, so a season pack is one and a retry isn't news. Theirs
// clears by itself now and then (an archive unpacked, a release tried
// again), which is what its wait is for. What the service says is wrong is
// quoted after the name, and left out of the clearing.
const LEFT_QUEUE = " left the queue";
const STUCK = " is stuck";
const FAILED = " failed to download";
// The name leads, so a phone's lock screen has it, then what's wrong in the
// words its page uses: "Slow Horses S04E02 is stuck: import pending".
const stuckText = (d: ArrStuckDownload) =>
  `${d.name}${d.failed ? FAILED : STUCK}${!d.failed && d.state ? `: ${lowerFirst(d.state)}` : ""}${d.message ? ` (“${d.message}”)` : ""}`;
const arrStuck: Reader<ServiceSnapshotMap["sonarr"]> = (_, ctx) => {
  const queue = ctx?.detail as ArrStuckQueue | null | undefined;
  if (!ctx || !queue) return null;
  return {
    items: new Map(
      queue.stuck.map((d): [string, ItemReading] => [
        d.key,
        {
          bad: true,
          text: stuckText(d),
          fact: { label: d.name, value: d.message ?? d.state ?? (d.failed ? "Failed" : "Needs a look") },
          rank: d.failed ? 0 : 1,
        },
      ])
    ),
    // With more queued than was read, one that drops out of sight may only
    // have been crowded out, and is forgotten quietly.
    // Not "no longer stuck", which reads as imported: it may only have been
    // removed.
    gone: queue.complete ? (warned) => `${warned.replace(/( is stuck| failed to download)(: [a-z ]+)?( \(“.*)?$/, "")}${LEFT_QUEUE}` : null,
    goneTail: LEFT_QUEUE,
    many: (n) => `${n} downloads are stuck`,
    holdMs: alertAfterMinutes(ctx.integration, "stuck") * 60_000,
  };
};

// Whether an update waits for Plex, as the loader below read it.
type PlexWaiting = { latest: string | null };
const DAY_MS = 86_400_000;

const STALLED = "download stalled: ";
const ERRORED = "download errored: ";

// The containers of the environments a Portainer snapshot lists, as the
// loader below read them; null for an environment it couldn't read.
export type PortainerContainers = Map<number, ContainerState[] | null>;

// One container's reading, by `key`, named `what` in what the alert says:
// running and well, failing its health check, restarting over and over
// (#1528), stopped with an error, or between the two. One that was never seen
// running is how it was left, not news. One warned about that has only just
// started isn't well again yet: it may be on its way to the next restart, which
// a restart of ours would otherwise read as its end.
const justStarted = (c: Pick<ContainerState, "status">) => /^Up (?:Less than a second|\d+ seconds?)\b/.test(c.status);
function readContainer(items: Map<string, ItemReading>, key: string, what: string, c: ContainerState, ctx: ReaderContext | undefined): void {
  const where = `container ${what}`;
  const fact = (value: string) => ({ label: what, value });
  const left = c.exitCode === undefined ? "" : ` (exit code ${c.exitCode})`;
  if (c.health === "ok" && justStarted(c) && ctx?.warned?.(key)) items.set(key, "hold");
  else if (c.health === "ok") items.set(key, { bad: false, text: `${where} is running normally again`, fact: fact("Running") });
  else if (c.health === "unhealthy") items.set(key, { bad: true, text: `${where} is unhealthy`, fact: fact("Unhealthy") });
  else if (c.health === "restarting") items.set(key, { bad: true, text: `${where} keeps restarting${left}`, fact: fact(`Keeps restarting${left}`) });
  else if (c.health === "stopped") {
    if (ctx?.known(key) ?? true) items.set(key, { bad: true, text: `${where} stopped${left}`, fact: fact(`Stopped${left}`) });
  } else items.set(key, "hold");
}

// What a rule found, each by a key of its own: the second of one name is
// not the first.
function tellApart(found: readonly string[]): string[] {
  const times = new Map<string, number>();
  return found.map((name) => {
    const n = (times.get(name) ?? 0) + 1;
    times.set(name, n);
    return n > 1 ? `${name}#${n}` : name;
  });
}

// What an alert says of a rule: which ones too, as alerts are an admin's
// (#1160), but for one that keeps its names to the admin's pages.
const toldRule = (t: LiteSnapshot["trouble"][number]) => (t.own ? t.text : (t.one ?? namedRule(t)));

// Which of a rule's there are, and its text with some of them named first:
// where some were told of before (`more`), those say they're new (#1482), as
// "2 targets are down: a, b" didn't say which had just gone. And each with
// what it says of itself (#1419), after the sentence where it's the only one:
// "ups is on battery: 62% full, about 14 minutes left".
function whichOf(t: LiteSnapshot["trouble"][number]): Pick<Exclude<ItemReading, "hold">, "which" | "saying" | "tail"> {
  const figures = t.figures ?? [];
  const tail = figures.length === 1 ? `: ${figures[0]}` : "";
  const ends = tail ? { tail } : {};
  if (!t.found) return { ...(tail ? { saying: () => t.text + tail } : {}), ...ends };
  const found = t.found;
  const which = tellApart(found.map((name, i) => t.known?.[i] || name));
  return {
    which,
    saying: (first, more) => {
      if (t.own) return t.text;
      if (tail) return toldRule(t) + tail;
      const places = found.map((_, i) => i);
      const part = (is: boolean) => places.filter((i) => first.has(which[i]) === is);
      const mark = more && part(false).length > 0;
      if (!mark && found.length <= NAMED && figures.length === 0) return toldRule(t);
      const said = (i: number, isNew: boolean) => {
        const notes = [isNew ? "new" : "", figures[i] ?? ""].filter(Boolean).join(", ");
        return found[i] && notes ? `${found[i]} (${notes})` : found[i];
      };
      return namedRule({ text: t.text, names: listNames([...part(true).map((i) => said(i, mark)), ...part(false).map((i) => said(i, false))]) });
    },
    ...ends,
  };
}

// A lite integration's health rules (#755), as one condition: each rule
// that trips is a problem, known by its place in the definition, as what it
// says changes with its count. A rule whose request didn't answer this time
// is unread, so a warning on it is neither cleared nor sent again; with
// none read, there's no reading. Where a reading can catch one that's
// passing (a network rejoining after a restart), it's warned about once it
// has lasted (#1162), but for a pressing one, which can't wait.
export const liteHealth: Reader<LiteSnapshot> = (d, ctx) => {
  const ruleCount = ctx ? (SERVICE_META[ctx.integration.type].lite ? LITE_CATALOG[ctx.integration.type as LiteServiceId].health.length : 0) : 0;
  const unread = new Set((d.unread ?? []).map((r) => `rule-${r}`));
  if (unread.size > 0 && unread.size >= ruleCount) return null;
  // A rule that clears beside one still tripped says so: "resolved: 1
  // check was late" alone read as all clear, of a check that had gone down
  // (#1163).
  const though = d.trouble.length > 0 ? `, though ${d.trouble.map((t) => (t.one && !t.own ? t.one : lowerFirst(toldRule(t)))).join("; ")}` : "";
  // All it told of, those that were over before the last among them: "resolved:
  // 1 target was down: b" left an a, that had been told of too, down as far as
  // anyone knew. Null where they aren't known by their names (tellApart).
  const ruleOf = (item: string) => (ctx && SERVICE_META[ctx.integration.type].lite ? LITE_CATALOG[ctx.integration.type as LiteServiceId].health[Number(item.slice("rule-".length))] : undefined);
  const namesOf = (told: readonly string[]) => told.map((key) => key.replace(/#\d+$/, ""));
  const goneAbout = (item: string, told: readonly string[] = []) => (ruleOf(item)?.each && told.length === 1 ? namesOf(told)[0] || undefined : undefined);
  const allBack = (item = "", told: readonly string[] = []): string | null => {
    const rule = ruleOf(item);
    if (!rule || rule.reduce !== "count" || rule.known || rule.own || told.length === 0) return null;
    const alone = goneAbout(item, told);
    if (alone) return inPast(rule.each!.one).replace("{name}", () => alone);
    const names = namesOf(told);
    return namedRule({ text: inPast(sayRule(rule.says, grouped(names.length))), names: listNames(names) });
  };
  return {
    items: new Map(
      d.trouble.filter((t) => t.alerts !== false).map((t): [string, ItemReading] => [
        `rule-${t.rule}`,
        { bad: true, text: toldRule(t), ...(t.level !== undefined ? { level: t.level } : {}), ...whichOf(t), ...(t.pressing || t.outage ? { holdMs: 0 } : {}), ...(t.outage ? { outage: true as const } : {}), ...(t.as ? { as: t.as } : {}), ...(t.one && t.found?.[0] ? { about: t.found[0] } : {}) },
      ])
    ),
    gone: (warned, item, told) => `${RESOLVED}${wellNow(ctx?.integration.type, item, d.trouble) ?? allBack(item, told) ?? wasSo(warned)}${though}`,
    goneLead: RESOLVED,
    ...(though ? { goneTail: though } : {}),
    goneAbout,
    ...(unread.size > 0 ? { unread: (item: string) => unread.has(item) } : {}),
    holdMs: (ctx ? alertAfterMinutes(ctx.integration, LITE_HEALTH_CONDITION) : 0) * 60_000,
  };
};

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

// What a lite integration's rule finds that's no problem (#1415), by the id of
// its own switch: told of once, and again for one that wasn't there.
const liteNews = (type: LiteServiceId, id: string): Reader<LiteSnapshot> => {
  const index = LITE_CATALOG[type].health.findIndex((h) => h.news?.id === id);
  const over = lowerFirst(sayWell(LITE_CATALOG[type].health[index]));
  return (d) => {
    if (d.unread?.includes(index)) return null;
    const found = d.news?.find((n) => n.rule === index);
    return { items: new Map<string, ItemReading>(found ? [[id, { bad: true, text: namedRule(found), ...(found.level !== undefined ? { level: found.level } : {}), ...whichOf(found) }]] : []), gone: () => over };
  };
};

// Every condition of a lite type's, from its definition.
const liteReaders = (type: LiteServiceId): Record<string, Reader<LiteSnapshot>> =>
  Object.fromEntries((SERVICE_META[type].alertConditions ?? []).map(({ id }) => [id, id === LITE_HEALTH_CONDITION ? liteHealth : liteNews(type, id)]));

// An Unraid's conditions (#1133), each read from its card's snapshot.
// How an unread notification's clearing opens, said once for several.
const ARCHIVED = "archived in Unraid: ";

const UNRAID_READERS: Record<string, Reader<ServiceSnapshotMap["unraid"]>> = {
  // The array, as one item: started, or not, and why. A server not set up
  // yet (no array, or one never started) is neither.
  array: (d) => ({
    items: new Map<string, ItemReading>([
      [
        "array",
        d.array.started
          ? { bad: false, text: "the array is started again", fact: { label: "Array", value: "Started" } }
          : !arraySetUp(d)
            ? "hold"
            : {
                bad: true,
                text: lowerFirst(arrayIssue(d)?.says ?? "the array is stopped"),
                fact: { label: "Array", value: arrayStateWords(d.array.state) },
              },
      ],
    ]),
    gone: null,
  }),
  // Each disk, by its name: disabled, missing, wrong, waiting for or under
  // a rebuild, or with errors; or fine. Unraid's API leaves out a disk with
  // no device, so one that stops being listed may have been pulled, or
  // renamed, or taken out on purpose: there's no telling which, so its
  // warning goes quietly. A pulled disk reaches you through Unraid's own
  // alert (the notification condition). A list that didn't come back says
  // nothing of its disks, and keeps them as they were.
  disk: (d) => {
    const unreadKind = (kind: UnraidDiskKind) => d.unread?.includes(`disks:${kind}`) === true;
    if (unreadKind("parity") && unreadKind("data") && unreadKind("cache")) return null;
    // Past the most a snapshot keeps, the pools' last devices are left out:
    // one not listed there may only have been crowded out.
    const crowded = d.disks.length >= UNRAID_DISK_CAP;
    return {
      items: new Map(
        d.disks.map((x): [string, ItemReading] => {
          const issue = diskIssue(x, d.parity);
          const state = diskState(x, d.parity);
          return [
            x.name,
            issue
              ? { bad: true, text: lowerFirst(issue), fact: { label: x.label, value: state ? state.pill : `${grouped(x.errors)} errors` } }
              : { bad: false, text: `${lowerFirst(x.label)} is back to normal`, fact: { label: x.label, value: "OK" } },
          ];
        })
      ),
      gone: null,
      unread: (item) => {
        const kind = kindOfName(item);
        return unreadKind(kind) || (crowded && kind === "cache");
      },
    };
  },
  // What the parity check found: errors, or a failure, warned as soon as
  // they're found; cleared by one that finishes clean. One under way that
  // has found nothing yet is neither.
  parity: (d) => {
    // While the parity disks couldn't be listed, whether there's one isn't
    // known: no reading.
    if (d.unread?.includes("parity") || d.unread?.includes("disks:parity")) return null;
    // With no parity disk there's no parity to check: no item, whatever
    // Unraid's figures for the last check say, so a warning from before the
    // parity disk went is dropped quietly.
    if (!d.disks.some((x) => x.kind === "parity")) return { items: new Map<string, ItemReading>(), gone: null };
    const issue = parityIssue(d.parity);
    const clean = d.parity.status === "COMPLETED" && d.parity.errors === 0;
    return {
      items: new Map<string, ItemReading>([
        [
          "parity",
          issue
            ? { bad: true, text: lowerFirst(issue), fact: { label: "Parity", value: d.parity.errors ? `${d.parity.errors} errors` : "Failed" } }
            : clean
              ? { bad: false, text: "a parity check finished without errors", fact: { label: "Parity", value: "No errors" } }
              : "hold",
        ],
      ]),
      gone: null,
    };
  },
  // Its unread notifications at warning or alert, by Unraid's id: one
  // archived is over. Past the latest it lists, one not listed may only
  // have been crowded out.
  notification: (d) =>
    d.unread?.includes("notifications")
      ? null
      : {
          items: new Map(d.notifications.notices.map((n): [string, ItemReading] => [n.id, { bad: true, text: n.message }])),
          gone: (warned) => `${ARCHIVED}${warned}`,
          goneLead: ARCHIVED,
          ...(d.notifications.complete ? {} : { unread: () => true }),
        },
  // Its Docker containers, as a Docker host's are read (#650).
  container: (d, ctx) => {
    if (d.unread?.includes("containers")) return null;
    const items = new Map<string, ItemReading>();
    for (const c of d.containers) readContainer(items, c.name, c.name, c, ctx);
    return { items, gone: null, ...(d.containerTotals.total > d.containers.length ? { unread: () => true } : {}) };
  },
  // The VMs that crashed (#1482), each by its name, which is one VM's alone.
  // With the VMs not read, as when the VM Manager stops, there's no reading.
  vm: (d) =>
    d.crashed
      ? {
          items: new Map(d.crashed.map((name): [string, ItemReading] => [name, { bad: true, text: `the VM ${name} crashed`, fact: { label: name, value: "Crashed" } }])),
          gone: (_, name) => `the VM ${name} is no longer crashed`,
        }
      : null,
};

// How long past the day read a backup on a node that isn't read is held:
// the two clocks, Proxmox VE's and this one, may differ a little.
const BACKUP_MARGIN_MS = 10 * 60_000;

// A Proxmox VE cluster's conditions (#651), each read from its card's
// snapshot. What was already wrong when a switch went on is sent, as
// TrueNAS's and Unraid's are: an offline node, a full storage, a failed
// backup.
const PROXMOX_READERS: Record<string, Reader<ServiceSnapshotMap["proxmox"]>> = {
  // Quorum, as one item. A node on its own has none to lose; while the
  // token can't read the cluster's status, there's no reading.
  quorum: (d) => {
    if (d.cluster.standalone === null) return null;
    const q = d.cluster.quorate;
    return {
      items: new Map<string, ItemReading>(
        d.cluster.standalone || q === null
          ? []
          : [
              [
                "quorum",
                q
                  ? { bad: false, text: "the cluster is quorate again", fact: { label: "Quorum", value: "Quorate" } }
                  : { bad: true, text: "the cluster has lost quorum", fact: { label: "Quorum", value: "Lost" } },
              ],
            ]
      ),
      gone: null,
    };
  },
  // Each node, by its name: offline, or back. One that says neither is
  // between the two. A node no longer listed was taken out of the cluster.
  node: (d) => ({
    items: new Map(
      d.nodes.map((n): [string, ItemReading] => [
        n.name,
        n.online === true
          ? { bad: false, text: `node ${n.name} is back online`, fact: { label: n.name, value: "Online" } }
          : n.online === false
            ? { bad: true, text: `node ${n.name} is offline`, fact: { label: n.name, value: "Offline" } }
            : "hold",
      ])
    ),
    gone: null,
  }),
  // Each guest in HA's error state, by its id; one that leaves it is no
  // longer listed, which clears it. Past the first PROXMOX_HA_CAP, one not
  // listed may only have been crowded out.
  ha: (d) => {
    if (d.unread?.includes("guests")) return null;
    return {
      items: new Map(d.haErrors.map((g): [string, ItemReading] => [String(g.vmid), { bad: true, text: `${guestName(g)} is in HA's error state` }])),
      gone: (warned) => `no longer in HA's error state: ${warned.replace(/ is in HA's error state$/, "")}`,
      ...(d.haErrors.length >= PROXMOX_HA_CAP ? { unread: () => true } : {}),
    };
  },
  // Each storage, by its key: over 90% used, or under 88% again; between
  // the two, or with no space reported, it holds. One no longer listed was
  // removed. Past the most listed, one not listed may only have been
  // crowded out.
  storage: (d) => {
    if (d.unread?.includes("storages")) return null;
    return {
      items: new Map(
        d.storages.map((s): [string, ItemReading] => {
          const pct = Math.round((s.usedRatio ?? 0) * 100);
          return [
            s.key,
            s.usedRatio === null
              ? "hold"
              : storageFull(s)
                ? { bad: true, text: `storage ${storageName(s)} is ${pct}% full`, fact: { label: storageName(s), value: `${pct}% used` } }
                : s.usedRatio < PROXMOX_FULL_CLEARS
                  ? { bad: false, text: `storage ${storageName(s)} is down to ${pct}%`, fact: { label: storageName(s), value: `${pct}% used` } }
                  : "hold",
          ];
        })
      ),
      gone: null,
      ...(d.storageCount > d.storages.length ? { unread: () => true } : {}),
    };
  },
  // Each backup task that failed in the last day, by its node, when it
  // ended and its own id: sent once, and forgotten quietly once it's a day
  // old. A later one that succeeded doesn't clear it, as Proxmox VE doesn't
  // say it was the same job. A node offline, not read this time, or not
  // read whole holds its own items, and no other node's, and only while
  // they could still be in the day read: the key says when each ended.
  backup: (d) => {
    if (d.refused?.nodes) return null;
    const held = new Set([
      ...d.nodes.filter((n) => n.online === false || d.unread?.includes(`backups:${n.name}`)).map((n) => n.name),
      ...(d.backupsCut ?? []),
    ]);
    const from = d.backupsFrom - BACKUP_MARGIN_MS;
    return {
      items: new Map(
        d.backups
          .filter((b) => b.outcome === "failed")
          .map((b): [string, ItemReading] => [
            b.key,
            {
              bad: true,
              text: `a backup ${backupOf(b)} failed: ${b.status}`,
              fact: { label: b.vmid === null ? `Backup on ${b.node}` : `Backup ${backupOf(b)}`, value: "Failed" },
            },
          ])
      ),
      gone: null,
      unread: (item) => {
        const [node, ended] = item.split("/");
        return held.has(node) && Number(ended) * 1000 >= from;
      },
    };
  },
  // Whether any backup task ended in the last day (#1357), as one item: a
  // job that was switched off, or never ran, fails nothing and so says
  // nothing. The wait is for one that takes longer than the day before's.
  // With none seen and a node's tasks not read, there may have been one. A
  // node that's offline is said instead: one that's off most days would hold
  // it for good, and what it ran before it went is all it can have run.
  noBackup: (d, ctx) => {
    if (d.refused?.nodes) return null;
    const ran = d.backups.length > 0;
    const unsure = !d.nodes.some((n) => n.online !== false) || backupsNotRead(d).length > 0;
    const off = d.nodes.filter((n) => n.online === false).map((n) => n.name);
    const named = off.length > 1 ? `${off.slice(0, -1).join(", ")} and ${off.at(-1)}, which are` : `${off[0]}, which is`;
    const but = off.length === 0 ? "" : `, not counting ${off.length > 3 ? `${off.length} nodes that are` : named} offline`;
    return {
      items: new Map<string, ItemReading>([
        [
          "any",
          ran
            ? { bad: false, text: "a backup has run again", fact: { label: "Backups", value: "One has run" } }
            : unsure
              ? "hold"
              : { bad: true, text: `no backup has run in the last day${but}`, fact: { label: "Backups", value: "None in the last day" } },
        ],
      ]),
      gone: null,
      holdMs: (ctx ? alertAfterMinutes(ctx.integration, "noBackup") : 0) * 60_000,
    };
  },
};

// A Home Assistant's conditions (#651), each read from its card's
// snapshot. Each is sent for what's there when its switch goes on: a repair
// waiting, a notification showing, an entity long unavailable, Home
// Assistant in recovery mode.
// A notification gone may have been dismissed, or dropped by a restart of
// Home Assistant, which keeps none across one: there's no telling which.
const NOT_SHOWN = "no longer shown in Home Assistant (dismissed, or Home Assistant restarted): ";
// A repair gone may have been fixed, ignored, or not raised again yet.
const NOT_A_REPAIR = "no longer on Home Assistant's Repairs page: ";
const SEVERITY_WORDS = { critical: "Critical", error: "Error", warning: "Warning" } as const;
// Home Assistant's alerts (#651) each say what they are: "Repair
// (critical): …", "Notification: …", "Shed hub (Try tools) didn't set up".
const SEVERITY_RANK = { critical: 0, error: 1, warning: 2 } as const;
const REPAIR = /^Repair \((?:critical|error|warning)\): /;
const NOTIFICATION = "Notification: ";
// How much of a notification's message its alert's text carries.
const NOTICE_SAID = 160;
const clipped = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const UNAVAILABLE = " is unavailable";
// A clear waits until what it's about has stayed gone this long: longer
// straight after Home Assistant has started, when its integrations raise
// their repairs again, and its entities come and go, as they set up.
const GONE_AFTER_MS = HA_GONE_AFTER_MS;
const GONE_AFTER_START_MS = 15 * 60_000;
const goneAfter = (d: ServiceSnapshotMap["homeassistant"], ctx?: ReaderContext) =>
  d.runningSince !== undefined && ctx?.now !== undefined && ctx.now - d.runningSince < GONE_AFTER_START_MS ? GONE_AFTER_START_MS : GONE_AFTER_MS;
// What the latest reading listed, by the integration's id: whether one gone
// was removed from Home Assistant, or is back to normal.
const entryNow = (ctx: ReaderContext | undefined, id: string | undefined) => (ctx?.integration.id && id !== undefined ? haListed(ctx.integration.id, id) : null);
const entityNow = (ctx: ReaderContext | undefined, id: string | undefined) => (ctx?.integration.id && id !== undefined ? haEntityNow(ctx.integration.id, id) : null);
// What's held while Home Assistant isn't running as itself, in an alert's words.
const NOT_RUNNING: Partial<Record<NonNullable<ServiceSnapshotMap["homeassistant"]["held"]>, { text: string; value: string }>> = {
  recovery: { text: "Home Assistant is in recovery mode: its configuration didn't load, so nothing in the home runs or is watched", value: "Recovery mode" },
  safe: { text: "Home Assistant is in safe mode, without its custom integrations: what they run isn't running or watched", value: "Safe mode" },
};

const HA_READERS: Record<string, Reader<ServiceSnapshotMap["homeassistant"]>> = {
  // Whether it runs as itself: recovery or safe mode is a problem, starting
  // or stopping is neither, and a token it turns down is read apart
  // (HA_FAILURE_READERS), as no snapshot comes of it.
  running: (d, ctx) => {
    const held = d.held ? NOT_RUNNING[d.held] : undefined;
    const item: ItemReading = held
      ? { bad: true, text: held.text, fact: { label: "Home Assistant", value: held.value } }
      : d.held
        ? "hold"
        : { bad: false, text: "Home Assistant is running and read normally again", fact: { label: "Home Assistant", value: "Running" } };
    return { items: new Map([["running", item]]), gone: null, holdMs: (ctx ? alertAfterMinutes(ctx.integration, "running") : 0) * 60_000 };
  },
  // Each issue on its Repairs page, by its integration and id, sent at the
  // first reading that sees it, the worst first: one gone is over once it
  // has stayed gone. Past the ones listed, one not listed may only have been
  // crowded out. Its report says whose it is and how severe.
  repair: (d, ctx) =>
    d.held || d.unread?.includes("repairs")
      ? null
      : {
          items: new Map(
            d.repairs.map((r): [string, ItemReading] => [
              r.id,
              { bad: true, text: `Repair (${r.severity}): ${r.title}`, fact: { label: r.integration, value: SEVERITY_WORDS[r.severity] }, rank: SEVERITY_RANK[r.severity] },
            ])
          ),
          // It doesn't say why: fixed, ignored, or not raised again yet.
          gone: (warned) => `${NOT_A_REPAIR}${warned.replace(REPAIR, "")}`,
          goneLead: NOT_A_REPAIR,
          goneAfterMs: goneAfter(d, ctx),
          goneFrom: d.runningSince,
          atOnce: true,
          ...(d.repairs.length < d.repairCounts.red + d.repairCounts.amber ? { unread: () => true } : {}),
        },
  // Each notification it shows, by its id, sent at the first reading that
  // sees it: its title and its message, cut to fit a title, which is all a
  // channel without the report's rows sends (#651's review), and its whole
  // message as the report's row.
  notification: (d, ctx) =>
    d.held || d.unread?.includes("notifications")
      ? null
      : {
          items: new Map(
            d.notifications.map((n): [string, ItemReading] => [
              n.id,
              {
                bad: true,
                text: `${NOTIFICATION}${n.title}${n.message ? `${/[.!?]$/.test(n.title) ? "" : "."} ${clipped(n.message, NOTICE_SAID)}` : ""}`,
                fact: { label: n.title, value: n.message || "Shown in Home Assistant" },
              },
            ])
          ),
          gone: (warned) => `${NOT_SHOWN}${warned.startsWith(NOTIFICATION) ? warned.slice(NOTIFICATION.length) : warned}`,
          goneLead: NOT_SHOWN,
          goneAfterMs: goneAfter(d, ctx),
          goneFrom: d.runningSince,
          atOnce: true,
          ...(d.notifications.length < d.notificationCount ? { unread: () => true } : {}),
        },
  // Each integration that failed to set up or keeps retrying, once it has
  // for the time set, the failed first. One set up again, or removed, is
  // over once it has stayed so: said as which. One that couldn't be
  // unloaded is still running: not this.
  integration: (d, ctx) => {
    if (d.held || d.unread?.includes("integrations")) return null;
    const failing = d.integrations.troubled.filter((e) => e.state !== "unloadFailed");
    return {
      items: new Map(
        failing.map((e): [string, ItemReading] => [
          e.id,
          { bad: true, text: entryIssue(e), fact: { label: e.name, value: e.state === "failed" ? "Didn't set up" : "Retrying setup" }, rank: e.state === "failed" ? 0 : 1 },
        ])
      ),
      gone: (warned, item) => {
        const name = warned.replace(/ (didn't set up|can't set up, and Home Assistant keeps retrying)\b[\s\S]*$/, "");
        const there = entryNow(ctx, item);
        return there === false ? `${name} was removed from Home Assistant` : there ? `${name} is no longer failing` : `${name} is no longer failing, or was removed`;
      },
      goneAfterMs: goneAfter(d, ctx),
      goneFrom: d.runningSince,
      holdMs: (ctx ? alertAfterMinutes(ctx.integration, "integration") : 0) * 60_000,
      ...(failing.length < d.integrations.failed + d.integrations.retrying ? { unread: () => true } : {}),
    };
  },
  // Each entity unavailable, by its id, once it has been for the time set:
  // the time runs from the first reading that sees it, so one already
  // unavailable when the switch goes on waits the whole of it. One that's
  // available again, or gone from Home Assistant, is over once it has
  // stayed so, and said as which. While the entities aren't read (Home
  // Assistant starting, stopping or recovering), nothing.
  unavailable: (d, ctx) =>
    d.held || d.unread?.includes("entities")
      ? null
      : {
          items: new Map(d.unavailable.map((x): [string, ItemReading] => [x.id, { bad: true, text: `${x.name}${UNAVAILABLE}`, fact: { label: x.name, value: "Unavailable" } }])),
          gone: (warned, item) => {
            const name = warned.endsWith(UNAVAILABLE) ? warned.slice(0, -UNAVAILABLE.length) : warned;
            // Unknown isn't available: it hasn't reported a value yet
            // (#651's review).
            const now = entityNow(ctx, item);
            return now === "absent"
              ? `${name} is no longer in Home Assistant`
              : now === "reporting"
                ? `${name} is available again`
                : now === "unknown"
                  ? `${name} is no longer unavailable, but hasn't reported a value yet`
                  : `${name} is no longer listed as unavailable`;
          },
          goneAfterMs: goneAfter(d, ctx),
          goneFrom: d.runningSince,
          holdMs: (ctx ? alertAfterMinutes(ctx.integration, "unavailable") : 0) * 60_000,
          ...(d.unavailable.length < d.entities.unavailable ? { unread: () => true } : {}),
        },
};

// What a condition reads of a reading that failed, where it's one of its
// own: Home Assistant's own condition hears a token it turned down, or an
// answer CtrlCenter can't read, both of which leave nothing in the home
// watched. Every other condition reads nothing of a failure, and one that
// can't be reached at all is for its app's uptime check to say.
type FailureReader = (error: string, ctx: ReaderContext) => ConditionReading | null;
const HA_FAILURE_READERS: Record<string, FailureReader> = {
  running: (error, ctx) => {
    const trouble = serviceTrouble(error);
    if (trouble === "unreachable") return null;
    const text =
      trouble === "refused"
        ? "Home Assistant turned CtrlCenter's token down, so nothing in the home is watched: make a new long-lived token in Home Assistant, on your profile's Security tab, and save it in CtrlCenter"
        : `CtrlCenter can't read Home Assistant, so nothing in the home is watched: ${error}`;
    const item: ItemReading = { bad: true, text, fact: { label: "Home Assistant", value: trouble === "refused" ? "Turned the token down" : "Can't be read" } };
    return { items: new Map([["running", item]]), gone: null, holdMs: alertAfterMinutes(ctx.integration, "running") * 60_000 };
  },
};
const FAILURE_READERS: { [K in ServiceId]?: Record<string, FailureReader> } = { homeassistant: HA_FAILURE_READERS };

export const CONDITION_READERS: Readers = {
  ...(Object.fromEntries(LITE_IDS.filter((id) => SERVICE_META[id].alertConditions).map((id) => [id, liteReaders(id)])) as {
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
  sonarr: { health: arrHealth, stuck: arrStuck },
  radarr: { health: arrHealth, stuck: arrStuck },
  portainer: {
    container: (d, ctx) => {
      const lists = ctx?.detail as PortainerContainers | undefined;
      if (!lists) return null;
      const several = d.endpoints.length > 1;
      const items = new Map<string, ItemReading>();
      const unread = new Set<string>();
      for (const e of d.endpoints) {
        const containers = lists.get(e.id);
        if (!containers) {
          unread.add(`${e.id}/`);
          continue;
        }
        for (const c of containers) readContainer(items, `${e.id}/${c.name}`, `${c.name}${several ? ` on ${e.name}` : ""}`, c, ctx);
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
      const items = new Map<string, ItemReading>();
      for (const c of d.containers) readContainer(items, c.name, c.name, c, ctx);
      // Past the list's cap, one not on it may only have been crowded out.
      const unread = d.totals.total > d.containers.length;
      return { items, gone: null, ...(unread ? { unread: () => true } : {}) };
    },
  },
  // AdGuard's protection, as one item. A pause ends by itself, which is what
  // its wait is for.
  adguard: {
    protection: (d, ctx) => ({
      items: new Map<string, ItemReading>([
        [
          "protection",
          d.protectionEnabled
            ? { bad: false, text: "protection is on again", fact: { label: "Protection", value: "On" } }
            : { bad: true, text: "protection is off, so nothing is being blocked", fact: { label: "Protection", value: "Off" } },
        ],
      ]),
      gone: null,
      holdMs: (ctx ? alertAfterMinutes(ctx.integration, "protection") : 0) * 60_000,
    }),
  },
  // Each certificate NPM keeps, by its id: near its end, then past it, which
  // is said again of one already warned about. One deleted is dropped quietly.
  npm: {
    certificate: (d, ctx) => {
      if (!d.certificateEnds) return null;
      const now = ctx?.now ?? Date.now();
      return {
        items: new Map(
          d.certificateEnds.map((c): [string, ItemReading] => {
            const days = Math.floor((c.expiresAt - now) / DAY_MS);
            const label = c.name;
            if (c.expiresAt <= now) return [String(c.id), { bad: true, text: `the certificate for ${c.name} has expired`, fact: { label, value: "Expired" }, rank: 0, level: 2 }];
            if (c.expiresAt - now > NPM_EXPIRING_DAYS * DAY_MS)
              return [String(c.id), { bad: false, text: `the certificate for ${c.name} is renewed`, fact: { label, value: "Renewed" } }];
            const when = days < 1 ? "within a day" : `in ${days} day${days === 1 ? "" : "s"}`;
            return [String(c.id), { bad: true, text: `the certificate for ${c.name} expires ${when}`, fact: { label, value: `Expires ${when}` }, rank: 1, level: 1, warn: true }];
          })
        ),
        gone: null,
        many: (n) => `${n} certificates need renewing`,
      };
    },
  },
  // The update Plex says is waiting: said once for each version, by which.
  plex: {
    update: (d, ctx) => {
      const waiting = ctx?.detail as PlexWaiting | null | undefined;
      if (!waiting) return null;
      const { latest } = waiting;
      const on = d.version ? ` ${d.version}` : "";
      return {
        items: new Map<string, ItemReading>([
          [
            "update",
            latest
              ? { bad: true, text: `version ${latest} is out${on ? `, and it runs${on}` : ""}`, fact: { label: "Update", value: latest }, which: [latest], warn: true }
              : { bad: false, text: `it's up to date${on ? `, on version${on}` : ""}`, fact: { label: "Version", value: d.version || "Up to date" } },
          ],
        ]),
        gone: null,
      };
    },
  },
  // Each scheduled task, by Jellyfin's id for it. One that never ran, or was
  // cut short, is neither; one removed with its plugin is dropped quietly.
  jellyfin: {
    task: (_, ctx) => {
      const tasks = ctx?.detail as JellyfinTaskEnd[] | null | undefined;
      if (!tasks) return null;
      return {
        items: new Map(
          tasks.map((t): [string, ItemReading] => [
            t.id,
            t.ok === null
              ? "hold"
              : t.ok
                ? { bad: false, text: `the task ${t.name} finished without errors`, fact: { label: t.name, value: "Finished" } }
                : { bad: true, text: `the task ${t.name} failed${t.error ? ` (“${t.error}”)` : ""}`, fact: { label: t.name, value: t.error || "Failed" }, warn: true },
          ])
        ),
        gone: null,
        many: (n) => `${n} tasks failed`,
      };
    },
  },
  // Seerr's requests waiting for approval, over the number the admin sets:
  // said once as it's passed, as Seerr itself tells of each request.
  seerr: {
    waiting: (d, ctx) => {
      const over = ctx ? alertOverCount(ctx.integration, "waiting") : 0;
      const are = `${d.pending === 0 ? "no" : d.pending} ${d.pending === 1 ? "request is" : "requests are"} waiting for approval`;
      return {
        items: new Map<string, ItemReading>([
          ["waiting", { bad: d.pending > over, text: d.pending > over || d.pending === 0 ? are : `only ${are}`, fact: { label: "Waiting for approval", value: String(d.pending) }, warn: true }],
        ]),
        gone: null,
      };
    },
  },
  unifi: {
    // The internet, as UniFi's own health has it. A site with no UniFi
    // gateway never says it's up, so that isn't it going down.
    internet: (d, ctx) => ({
      items: new Map<string, ItemReading>(
        d.internet.up
          ? [["internet", { bad: false, text: "the internet is back", fact: { label: "Internet", value: "Up" } }]]
          : (ctx?.known ?? (() => true))("internet")
            ? [["internet", { bad: true, text: "the internet is down", fact: { label: "Internet", value: "Down" } }]]
            : []
      ),
      gone: null,
    }),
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
  unraid: UNRAID_READERS,
  proxmox: PROXMOX_READERS,
  homeassistant: HA_READERS,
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
            gone: saidSo,
            goneLead: RESOLVED,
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
// `goneSince` is when an item warned about was first read gone, for a
// condition that waits before it clears (`goneAfterMs`). `peak` is the
// highest level said of an item warned about (#1163), and `grewSince` when
// it was first read above that, for a condition about time (#1162).
// For an item that says which ones it counts (`which`): `told`, those a
// warning has been sent for since it began, and `fresh`, those it hasn't,
// each with when it was first read and how many readings in a row have it.
// `unreadSince`: while a wait runs, when it could no longer be read.
// `outage`: what its reading said of it, for the clearing of one that's gone.
export type HealthState = {
  warned: boolean;
  streak: number;
  text: string;
  since?: number;
  goneSince?: number;
  peak?: number;
  grewSince?: number;
  told?: string[];
  fresh?: Record<string, [since: number, streak: number]>;
  unreadSince?: number;
  outage?: true;
};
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
  // What its detail opens and ends with, where its reading says
  // (`goneLead`, `goneTail`).
  lead?: string;
  tail?: string;
  // How a message about several warnings opens (`many`).
  many?: (n: number) => string;
  // An outage to a channel's quiet hours (its reading's `outage`), and what a
  // report calls it (`as`).
  quiet?: "outages";
  as?: string;
  // The one thing it's about (its reading's `about`).
  about?: string;
  // Its item's rank, the worst first in one message.
  rank?: number;
  // The keys of the items one message about several names.
  covers?: string[];
};
// `reading` is null when the condition couldn't be read this time.
export type HealthReading = { integration: string; condition: string; reading: ConditionReading | null };

// The book's key for one item of one condition of one integration.
// Integration and condition ids hold no "|".
export const healthKey = (integration: string, condition: string, item: string) =>
  `${integration}|${condition}|${item}`;

const TEXT_MAX = 300;

// Whether a problem has gone on as long as its wait says. A look comes once
// a minute, give or take how long the services take to answer: two minutes
// later it's as often a moment short of two, and went on for a third.
const LOOK_SLACK_MS = 15_000;
const lasted = (since: number, now: number, holdMs: number) => now - since >= holdMs - LOOK_SLACK_MS;

// A wait counts the time a problem was read, not the time nothing was: bad
// once, out of reach for half an hour and bad once more is two readings of
// it. So it stops at the first reading that fails, and goes on from the next
// that doesn't.
const paused = (s: HealthState, now: number): HealthState =>
  s.unreadSince !== undefined || (s.warned && s.grewSince === undefined && !s.fresh) ? s : { ...s, unreadSince: now };
function resumed(s: HealthState, now: number): HealthState {
  const { unreadSince, ...rest } = s;
  if (unreadSince === undefined) return s;
  const later = (since: number) => since + Math.max(0, now - unreadSince);
  return {
    ...rest,
    ...(rest.since !== undefined ? { since: later(rest.since) } : {}),
    ...(rest.grewSince !== undefined ? { grewSince: later(rest.grewSince) } : {}),
    ...(rest.fresh ? { fresh: Object.fromEntries(Object.entries(rest.fresh).map(([key, [since, streak]]) => [key, [later(since), streak]])) } : {}),
  };
}

// How many an item remembers having told of, those that are over included:
// one that's back is no news while the rest never cleared. Twice what a reading
// tells apart (FOUND_MAX).
const TOLD_MAX = 400;

// Which of an item's are due a warning, and what to remember of the rest.
// It went by how many there were, so one that took another's place was never
// told of: "1 target is down" was true of either.
function freshOf(
  cur: HealthState | undefined,
  r: Exclude<ItemReading, "hold">,
  which: string[],
  need: number,
  holdMs: number,
  now: number
): { due: Set<string>; told: string[]; fresh: NonNullable<HealthState["fresh"]> } {
  // A state from before this was kept says how many were told of, or how
  // long the wait has run, and those are taken to be the ones there are now.
  const grown = r.level !== undefined && cur?.peak !== undefined && r.level > cur.peak;
  const told = cur?.told ?? (cur?.warned && !grown ? which : []);
  const before = (key: string): [number, number] | undefined =>
    cur?.told || cur?.fresh ? cur.fresh && Object.hasOwn(cur.fresh, key) ? cur.fresh[key] : undefined : cur && [(cur.warned ? cur.grewSince : cur.since) ?? now, cur.streak];
  const known = new Set(told);
  const fresh = which
    .filter((key) => !known.has(key))
    .map((key): [string, [number, number]] => {
      const [since, streak] = before(key) ?? [now, 0];
      return [key, [since, Math.min(need, streak + 1)]];
    });
  const due = new Set(fresh.filter(([, [since, streak]]) => streak >= need && lasted(since, now, holdMs)).map(([key]) => key));
  // The warning says all there are, not only those that are due.
  if (due.size > 0) return { due, told: [...new Set([...which, ...told])].slice(0, TOLD_MAX), fresh: {} };
  return { due, told, fresh: Object.fromEntries(fresh) };
}

// What an event of it is to quiet hours, where that isn't a warning.
const quietOf = ({ outage }: { outage?: true }): Pick<HealthEvent, "quiet"> => (outage ? { quiet: "outages" } : {});

// Pure step, alongside evaluateThresholds (lib/widget-alerts.ts): each
// reading here is a new one.
export function evaluateHealth(
  prev: Map<string, HealthState>,
  readings: HealthReading[],
  confirmations: number,
  now = Date.now()
): { next: Map<string, HealthState>; events: HealthEvent[] } {
  const next = new Map(prev);
  const events: HealthEvent[] = [];
  for (const { integration, condition, reading } of readings) {
    const prefix = healthKey(integration, condition, "");
    for (const [key, s] of next) {
      if (!key.startsWith(prefix)) continue;
      const item = key.slice(prefix.length);
      const unread = !reading || (!reading.items.has(item) && reading.unread?.(item) === true);
      next.set(key, unread ? paused(s, now) : resumed(s, now));
    }
    if (!reading) continue;
    for (const [item, r] of reading.items) {
      if (r === "hold") continue;
      const holdMs = Math.max(0, r.holdMs ?? reading.holdMs ?? 0);
      const key = prefix + item;
      const cur = next.get(key);
      const need = reading.atOnce || (r.bad && r.outage) ? 1 : Math.max(1, Math.floor(confirmations));
      if (r.bad) {
        const streak = Math.min(need, (cur?.streak ?? 0) + 1);
        const since = cur?.since ?? now;
        const each = r.which && freshOf(cur, r, r.which, need, holdMs, now);
        const warned = cur?.warned === true || (each ? each.due.size > 0 : streak >= need && lasted(since, now, holdMs));
        // Grown past what its warning said: said again (#1163), once for
        // each new high, so a count that goes up and down isn't news each
        // time it's back up. In a condition about time, once it has stayed
        // grown as long: a second check that fails once is as passing as
        // the first would have been (#1162). Where it says which ones there
        // are, one it hasn't told of is said, whatever the count.
        const above = !each && cur?.warned === true && r.level !== undefined && cur.peak !== undefined && r.level > cur.peak;
        const grewSince = above ? (cur.grewSince ?? now) : undefined;
        const grew = each ? each.due.size > 0 : grewSince !== undefined && lasted(grewSince, now, holdMs);
        if ((warned && !cur?.warned) || grew)
          events.push({ key, integration, condition, type: "warning", detail: (each && r.saying?.(each.due, cur?.warned === true)) ?? r.text, ...(r.fact ? { facts: [r.fact] } : {}), ...(r.rank !== undefined ? { rank: r.rank } : {}), ...(reading.many ? { many: reading.many } : {}), ...(r.tail ? { tail: r.tail } : {}), ...quietOf(r), ...(r.as ? { as: r.as } : {}), ...(r.about ? { about: r.about } : {}) });
        const growing = grewSince !== undefined && !grew;
        const peak = warned && r.level !== undefined ? (growing || each?.due.size === 0 ? cur?.peak : Math.max(r.level, cur?.peak ?? r.level)) : undefined;
        next.set(key, {
          warned,
          streak,
          text: r.text.slice(0, TEXT_MAX),
          ...(holdMs > 0 ? { since } : {}),
          ...(peak !== undefined ? { peak } : {}),
          ...(growing ? { grewSince } : {}),
          ...(each && each.told.length > 0 ? { told: each.told } : {}),
          ...(each && Object.keys(each.fresh).length > 0 ? { fresh: each.fresh } : {}),
          ...(r.outage ? { outage: true as const } : {}),
        });
      } else if (cur) {
        if (cur.warned)
          events.push({ key, integration, condition, type: "cleared", detail: r.text, ...(r.fact ? { facts: [r.fact] } : {}), ...quietOf(cur) });
        next.delete(key);
      }
    }
    for (const [key, cur] of next) {
      const item = key.slice(prefix.length);
      if (!key.startsWith(prefix) || reading.items.has(item) || reading.unread?.(item)) continue;
      // Gone, but not for long enough yet: kept, and cleared only once it
      // has stayed gone. Seen again, its run starts afresh (above).
      const wait = Math.max(0, reading.goneAfterMs ?? 0);
      if (cur.warned && wait > 0) {
        const goneSince = cur.goneSince ?? now;
        const from = Math.max(goneSince, reading.goneFrom ?? goneSince);
        if (cur.goneSince === undefined || now - from < wait) {
          next.set(key, { ...cur, goneSince });
          continue;
        }
      }
      const said = cur.warned && reading.gone ? reading.gone(cur.text, item, cur.told) : null;
      const about = reading.goneAbout?.(item, cur.told);
      if (said)
        events.push({
          key,
          integration,
          condition,
          type: "cleared",
          detail: said,
          ...(reading.goneLead && said.startsWith(reading.goneLead) ? { lead: reading.goneLead } : {}),
          ...(reading.goneTail && said.endsWith(reading.goneTail) ? { tail: reading.goneTail } : {}),
          ...quietOf(cur),
          ...(about ? { about } : {}),
        });
      next.delete(key);
    }
  }
  return { next, events };
}

// The first of several, and how many more. A message that ends its own
// sentence (an alert's) doesn't end it twice. After a rule's, which ends in
// names (`names`), "2 UPSes were on battery: rack, ups and 1 more" read as a
// third of them (#1419).
function headed(first: string, more: number, names: boolean): string {
  const said = first.replace(/[\s.,;:!?]+$/, "");
  return names && said.includes(": ") ? `${said}; and ${more} other problem${more === 1 ? "" : "s"}` : `${said} and ${more} more`;
}

// Several things said of one and the same: "ups is on battery" and "ups is
// nearly empty" are "ups is on battery and nearly empty", as "ups is on battery
// and 1 more" read as another UPS to whoever has one (#1419).
function ofOne(about: string | undefined, said: string[]): string | undefined {
  const opens = about && [`${about} is `, `${about} was `].find((o) => said.every((s) => s.startsWith(o)));
  return opens ? `${opens}${said.map((s) => s.slice(opens.length)).join(" and ")}` : undefined;
}

// How many problems one message names before it counts the rest, and how
// many its report lists.
const MERGE_NAMED = 5;
const MERGE_LISTED = 20;

// One message for what one reading found under one condition: a switch that
// drops takes every access point behind it, and that is one piece of news,
// not ten. Events come out in the order their first one was found; within
// one, the worst first, so what's named isn't the least of it. An outage to
// quiet hours goes apart from what they hold.
export function mergeEvents(events: HealthEvent[]): HealthEvent[] {
  const groups = new Map<string, HealthEvent[]>();
  for (const e of events) {
    const group = `${e.integration}|${e.condition}|${e.type}|${e.quiet ?? ""}`;
    groups.set(group, [...(groups.get(group) ?? []), e]);
  }
  return [...groups.values()].map((found) => {
    const group = found.map((e, i) => ({ e, i })).sort((a, b) => (a.e.rank ?? 0) - (b.e.rank ?? 0) || a.i - b.i).map(({ e }) => e);
    if (group.length === 1) return group[0];
    // What every one of them opens with, said once: "archived in Unraid:
    // A; B", not before each.
    const lead = group.every((e) => e.lead && e.lead === group[0].lead && e.detail.startsWith(e.lead)) ? group[0].lead! : "";
    // And what every one ends with: "A; B, though C", not "A, though C; B,
    // though C" (#1159).
    const tail =
      group.every((e) => e.tail && e.tail === group[0].tail && e.detail.length >= lead.length + e.tail.length && e.detail.endsWith(e.tail))
        ? group[0].tail!
        : "";
    // How many there are, over their names alone, where the reading says how.
    const many = group.every((e) => e.type === "warning" && e.facts?.length) ? group[0].many?.(group.length) : undefined;
    const bare = (e: HealthEvent) => (many ? e.facts![0].label : e.detail.slice(lead.length, e.detail.length - tail.length));
    const merged = { ...group[0], key: healthKey(group[0].integration, group[0].condition, ""), covers: group.map((e) => e.key) };
    const one = group.every((e) => e.about === group[0].about) ? ofOne(group[0].about, group.map(bare)) : undefined;
    if (one) return { ...merged, detail: lead + one + tail };
    const named = group.slice(0, MERGE_NAMED).map(bare);
    const rest = group.length - named.length;
    // The report (#534): each item a row when every one has one, else what
    // each says, a line apiece; and a headline short enough to be one.
    const listed = group.slice(0, MERGE_LISTED);
    const unlisted = group.length - listed.length;
    const facts: ReportFact[] = group.every((e) => e.facts?.length)
      ? [...listed.flatMap((e) => e.facts ?? []), ...(unlisted > 0 ? [{ label: "Not listed", value: `${unlisted} more` }] : [])]
      : [
          {
            label: group[0].type === "warning" ? "Problems" : "Cleared",
            value: [...listed.map(bare), ...(unlisted > 0 ? [`and ${unlisted} more`] : [])].join("\n") + tail,
          },
        ];
    return {
      ...merged,
      detail: (many ? `${many}: ` : lead) + [...named, ...(rest > 0 ? [`and ${rest} more`] : [])].join("; ") + tail,
      facts,
      headline: many ?? lead + headed(bare(group[0]), group.length - 1, group[0].condition === LITE_HEALTH_CONDITION) + tail,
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
    (h.since === undefined || (typeof h.since === "number" && Number.isFinite(h.since))) &&
    (h.goneSince === undefined || (typeof h.goneSince === "number" && Number.isFinite(h.goneSince))) &&
    (h.peak === undefined || (typeof h.peak === "number" && Number.isFinite(h.peak))) &&
    (h.grewSince === undefined || (typeof h.grewSince === "number" && Number.isFinite(h.grewSince))) &&
    (h.unreadSince === undefined || (typeof h.unreadSince === "number" && Number.isFinite(h.unreadSince))) &&
    (h.outage === undefined || h.outage === true) &&
    (h.told === undefined || (Array.isArray(h.told) && h.told.every((t) => typeof t === "string"))) &&
    (h.fresh === undefined ||
      (!!h.fresh && typeof h.fresh === "object" && Object.values(h.fresh).every((f) => Array.isArray(f) && f.length === 2 && f.every((n) => Number.isFinite(n)))))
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
// The environments, and the queues, whose list last failed, so the log says
// so once.
const unlisted = globalSingleton("__ctrlcenterHealthUnlisted", () => new Set<string>());
// What a condition read beyond the snapshot, where that changes slowly.
const slowly = globalSingleton("__ctrlcenterHealthSlowly", () => new Map<string, { at: number; value: unknown }>());
const SLOW_MS = 5 * 60_000;

// What the alerts that are on for an integration say of it now, as its own page
// has it (#1443): the page one led to said "Live" in green over a task that had
// failed. Only of a condition that's on, as nobody else asked to be told. The
// page's reading is the snapshot and more, and has what Plex's and Jellyfin's
// conditions read of their own.
const PAGE_DETAIL: { [K in ServiceId]?: (data: DetailData[K]) => unknown } = {
  plex: (d) => ({ latest: d.latest }) satisfies PlexWaiting,
  jellyfin: (d) => d.failedTasks.map((t, i) => ({ id: String(i), name: t.name, ok: false, error: t.error })) satisfies JellyfinTaskEnd[],
};
export type Standing = { text: string; warn?: true };
export async function alertsStanding<K extends ServiceId>(integration: Integration & { type: K }, data: DetailData[K], now = Date.now()): Promise<Standing[]> {
  await loadAlertState();
  const book = readBook("health", isHealthState);
  const e = { id: integration.id, type: integration.type, data } as unknown as MonitorEntry;
  const detail = PAGE_DETAIL[integration.type]?.(data);
  return alertConditionsOn(integration).flatMap((condition) => {
    const known = (item: string) => [seen, book].some((l) => l.has(healthKey(integration.id, condition, item)));
    const reading = readCondition(e, condition, { integration, now, known, detail });
    return [...(reading?.items.values() ?? [])]
      .flatMap((r) => (r !== "hold" && r.bad ? [r] : []))
      .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
      .map((r) => ({ text: r.text.charAt(0).toUpperCase() + r.text.slice(1), ...(r.warn ? { warn: true as const } : {}) }));
  });
}

// For the tests: forget what was counted, seen and listed, as a restart would.
export function resetCountedSnapshots(): void {
  counted.clear();
  seen.clear();
  listed.clear();
  unlisted.clear();
  slowly.clear();
}

// Portainer's snapshot has each environment's counts and no names, so the
// alert reads an environment's containers itself: once to begin with, and
// again whenever its counts change, not every minute, but while one restarts or
// has only just started, which a minute may settle (#1528). An environment
// Portainer holds no counts for (its agent is down), or whose list fails,
// keeps the list it had; with none, it is unread this time.
const unsettled = (c: ContainerState) => c.health === "restarting" || c.status.startsWith("Restarting ") || justStarted(c);
async function loadContainers(integration: Integration, data: PortainerSnapshot): Promise<PortainerContainers> {
  const cache = listed.get(integration.id) ?? new Map<number, ListedContainers>();
  listed.set(integration.id, cache);
  const live = new Set(data.endpoints.map((e) => e.id));
  for (const id of cache.keys()) if (!live.has(id)) cache.delete(id);
  const cfg = resolveIntegration(integration);
  await Promise.all(
    data.endpoints.map(async (e) => {
      if (!e.hasSnapshot) return;
      const counts = `${e.running}/${e.stopped}/${e.unhealthy}/${e.total}/${e.restarting ?? 0}`;
      const had = cache.get(e.id);
      if (had?.counts === counts && !had.containers.some(unsettled)) return;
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

// What a snapshot leaves out, read beside it. One that can't be read is no
// reading.
const loadPart =
  <T>(part: string, what: string, read: (cfg: ReturnType<typeof resolveIntegration>) => Promise<T>) =>
  async (integration: Integration): Promise<T | null> => {
    const tag = `${integration.id}/${part}`;
    try {
      const value = await read(resolveIntegration(integration));
      unlisted.delete(tag);
      return value;
    } catch (err) {
      if (!unlisted.has(tag)) {
        unlisted.add(tag);
        log.warn(`integration alerts: can't read ${what}`, { integration: integration.id, reason: errorReason(err) });
      }
      return null;
    }
  };

// Sonarr's or Radarr's queue.
const loadStuck = (kind: ArrKind) => loadPart<ArrStuckQueue>("queue", "a download queue", (cfg) => getArrStuck(kind, cfg));

// One that changes slowly is asked for every few minutes, not every one.
const loadSlowly = <T>(load: (integration: Integration) => Promise<T | null>, part: string) => async (integration: Integration): Promise<T | null> => {
  const key = `${integration.id}/${part}/${integration.url}`;
  const had = slowly.get(key);
  if (had && Date.now() - had.at < SLOW_MS) return had.value as T;
  const value = await load(integration);
  if (value === null) slowly.delete(key);
  else slowly.set(key, { at: Date.now(), value });
  return value;
};

// What a condition reads beyond the snapshot, where it needs to.
const DETAIL_LOADERS: { [K in ServiceId]?: Record<string, (i: Integration, data: ServiceSnapshotMap[K]) => Promise<unknown>> } = {
  portainer: { container: loadContainers },
  sonarr: { stuck: loadStuck("sonarr") },
  radarr: { stuck: loadStuck("radarr") },
  plex: { update: loadSlowly(loadPart<PlexWaiting>("update", "whether an update is waiting", async (cfg) => ({ latest: await getPlexUpdate(cfg) })), "update") },
  jellyfin: { task: loadSlowly(loadPart("tasks", "the scheduled tasks", getJellyfinTaskEnds), "tasks") },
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
  forgetKept((o) => o.subject.kind === "integration" && !isWatched(o.event.id));
  for (const key of seen) if (!isWatched(key)) seen.delete(key);
  for (const id of counted.keys()) if (!watched.has(id)) counted.delete(id);
  for (const id of listed.keys()) if (!watched.get(id)?.includes("container")) listed.delete(id);
  for (const key of slowly.keys()) if (!watched.has(key.slice(0, key.indexOf("/")))) slowly.delete(key);
  const readings: HealthReading[] = [];
  const entries = new Map<string, MonitorEntry>();
  for (const e of snapshot) {
    const conditions = watched.get(e.id);
    const integration = byId.get(e.id);
    if (!conditions || !integration || e.at === null || e.at <= (counted.get(e.id) ?? 0)) continue;
    // A reading that failed is read only by a condition about failing (Home
    // Assistant's own, #651); every other keeps its items as they were.
    if (e.error !== null) {
      counted.set(e.id, e.at);
      entries.set(e.id, e);
      for (const condition of conditions) {
        const reading = FAILURE_READERS[e.type]?.[condition]?.(e.error, { integration, known: () => true, now }) ?? null;
        readings.push({ integration: e.id, condition, reading });
      }
      continue;
    }
    if (!e.data) continue;
    counted.set(e.id, e.at);
    entries.set(e.id, e);
    for (const condition of conditions) {
      const load = (DETAIL_LOADERS[e.type] as Record<string, (i: Integration, data: unknown) => Promise<unknown>> | undefined)?.[
        condition
      ];
      const prefix = healthKey(e.id, condition, "");
      const reading = readCondition(e, condition, {
        integration,
        now,
        known: (item) => seen.has(prefix + item) || prev.has(prefix + item),
        warned: (item) => prev.get(prefix + item)?.warned === true,
        ...(load ? { detail: await load(integration, e.data) } : {}),
      });
      if (!reading) {
        readings.push({ integration: e.id, condition, reading });
        continue;
      }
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
            ...(ev.covers ? { covers: ev.covers } : {}),
            ...(ev.quiet ? { quiet: ev.quiet } : {}),
            ...(ev.as ? { as: ev.as } : {}),
            ...(ev.about && (ev.headline ?? ev.detail).startsWith(ev.about) ? { named: true } : {}),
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
    { title: config.settings.title, timeZone: config.settings.timezone, timeFormat: config.settings.timeFormat }
  );
}
