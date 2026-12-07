import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { configSchema, integrationsUpdateSchema } from "./schema";
import { SERVICE_IDS, SERVICE_META, alertConditionsOn } from "./services/ids";
import type { MonitorEntry } from "./monitor";
import type { LiteSnapshot } from "./services/lite";
import type { TruenasSnapshot } from "./services/truenas";
import type { ArrSnapshot } from "./services/arr";
import type { QbittorrentSnapshot } from "./services/qbittorrent";
import type { UnifiSnapshot } from "./services/unifi";
import type { GluetunSnapshot, GuardedClient } from "./services/gluetun";
import { listContainerStates, type ContainerState, type PortainerSnapshot } from "./services/portainer";
import type { DockerContainer, DockerSnapshot } from "./services/docker";
import { alertStateSaved, resetAlertState } from "./alert-state";
import {
  CONDITION_READERS,
  checkIntegrationAlerts,
  evaluateHealth,
  mergeEvents,
  resetCountedSnapshots,
  type ConditionReading,
  type HealthEvent,
  type HealthState,
  type ItemReading,
  type PortainerContainers,
  type ReaderContext,
} from "./integration-alerts";

// Alerts from the integrations' health (#540).
vi.mock("./log", () => ({ log: { warn: vi.fn(), info: vi.fn() }, errorReason: (e: unknown) => String(e) }));
vi.mock("./alerts", async (original) => ({
  ...(await original<typeof import("./alerts")>()),
  dispatchAlerts: vi.fn(async () => {}),
}));
// Portainer's condition lists an environment's containers itself.
vi.mock("./services/portainer", async (original) => ({
  ...(await original<typeof import("./services/portainer")>()),
  listContainerStates: vi.fn(async () => []),
}));

describe("the conditions", () => {
  it("has a reader for every switch a type offers, and no reader without one", () => {
    for (const type of SERVICE_IDS) {
      const offered = (SERVICE_META[type].alertConditions ?? []).map((c) => c.id).sort();
      expect(Object.keys(CONDITION_READERS[type] ?? {}).sort(), type).toEqual(offered);
    }
  });

  it("are on only when listed, known to the type, and the integration is on with an address", () => {
    const nas = { type: "truenas" as const, enabled: true, url: "https://nas" };
    expect(alertConditionsOn({ ...nas, alertOn: ["app", "pool", "nonsense"] })).toEqual(["pool", "app"]);
    expect(alertConditionsOn(nas)).toEqual([]);
    expect(alertConditionsOn({ ...nas, enabled: false, alertOn: ["pool"] })).toEqual([]);
    expect(alertConditionsOn({ ...nas, url: " ", alertOn: ["pool"] })).toEqual([]);
    expect(alertConditionsOn({ type: "sonarr", enabled: true, url: "http://s", alertOn: ["pool"] })).toEqual([]);
  });

  it("are stored only when some are on, and an integration saved without them still saves", () => {
    const row = { id: "nas", type: "truenas", url: "https://nas" };
    const [stored] = configSchema.parse({ integrations: [row] }).integrations;
    expect("alertOn" in stored).toBe(false);
    expect(integrationsUpdateSchema.safeParse([stored]).success).toBe(true);
    expect(integrationsUpdateSchema.safeParse([{ ...stored, alertOn: ["pool"] }]).success).toBe(true);
    expect(integrationsUpdateSchema.safeParse([{ ...stored, alertOn: "pool" }]).success).toBe(false);
  });
});

// A lighter integration's health rules (#755): a rule whose request didn't
// answer is unread, so its warning is neither cleared nor sent again.
describe("a lite integration's health", () => {
  const read = CONDITION_READERS.pihole!.health as (d: LiteSnapshot, ctx?: ReaderContext) => ConditionReading | null;
  const ctx = { integration: { type: "pihole" as const }, known: () => true };
  const snap = (over: Partial<LiteSnapshot>): LiteSnapshot => ({ fields: [], share: null, trouble: [], ...over });

  it("names each tripped rule, and leaves an unread one alone", () => {
    const reading = read(snap({ trouble: [{ rule: 0, text: "Blocking is off" }] }), ctx)!;
    expect([...reading.items.keys()]).toEqual(["rule-0"]);
    expect(reading.unread).toBeUndefined();
    const partial = read(snap({ unread: [1] }), ctx)!;
    expect(partial.unread?.("rule-1")).toBe(true);
    expect(partial.unread?.("rule-0")).toBe(false);
  });

  it("is no reading when none of its rules could be read", () => {
    expect(read(snap({ unread: [0, 1] }), ctx)).toBeNull();
  });

  it("keeps a warning on through a poll its rule couldn't read, and clears it after", () => {
    const step = (prev: Map<string, HealthState>, d: LiteSnapshot) => {
      const reading = read(d, ctx);
      return reading ? evaluateHealth(prev, [{ integration: "dns", condition: "health", reading }], 1) : { next: prev, events: [] };
    };
    const warned = step(new Map(), snap({ trouble: [{ rule: 0, text: "Blocking is off" }] }));
    expect(warned.events.map((e) => e.type)).toEqual(["warning"]);
    // Its first rule couldn't be read this time; the other could.
    const held = step(warned.next, snap({ unread: [0] }));
    expect(held.events).toEqual([]);
    const cleared = step(held.next, snap({}));
    expect(cleared.events.map((e) => e.type)).toEqual(["cleared"]);
  });
});

describe("TrueNAS's conditions", () => {
  const snap = (over: Partial<TruenasSnapshot> = {}): TruenasSnapshot => ({ pools: [], apps: [], alerts: [], ...over });
  const items = (r: ConditionReading | null) => Object.fromEntries(r?.items ?? []);
  const app = (name: string, state: string) => ({
    name,
    state,
    running: state === "RUNNING",
    upgradeAvailable: false,
    containers: 1,
    containerList: [],
  });

  it("reads each pool", () => {
    const pool = (name: string, status: string, healthy: boolean) => ({ name, status, healthy, usedRatio: null, free: null });
    const r = CONDITION_READERS.truenas!.pool(
      snap({ pools: [pool("tank", "ONLINE", true), pool("backup", "DEGRADED", false), pool("odd", "ONLINE", false)] })
    );
    expect(items(r)).toEqual({
      tank: { bad: false, text: "pool tank is healthy again", fact: { label: "Pool tank", value: "Healthy" } },
      backup: { bad: true, text: "pool backup is DEGRADED", fact: { label: "Pool backup", value: "DEGRADED" } },
      odd: { bad: true, text: "pool odd isn't healthy", fact: { label: "Pool odd", value: "Not healthy" } },
    });
    expect(r?.gone).toBeNull();
  });

  it("reads TrueNAS's alerts by their ids, one gone as resolved", () => {
    const r = CONDITION_READERS.truenas!.alert(snap({ alerts: [{ id: "u1", level: "warning", message: "Disk sda is failing" }] }));
    expect(items(r)).toEqual({ u1: { bad: true, text: "Disk sda is failing" } });
    expect(r?.gone?.("Disk sda is failing")).toBe("resolved: Disk sda is failing");
    // A list that couldn't be read is no reading.
    expect(CONDITION_READERS.truenas!.alert(snap({ unread: ["alerts"] }))).toBeNull();
  });

  it("reads each app, one deploying as neither", () => {
    const r = CONDITION_READERS.truenas!.app(
      snap({ apps: [app("plex", "RUNNING"), app("immich", "CRASHED"), app("sonarr", "STOPPED"), app("radarr", "DEPLOYING")] })
    );
    expect(items(r)).toEqual({
      plex: { bad: false, text: "app plex is running again", fact: { label: "App plex", value: "Running" } },
      immich: { bad: true, text: "app immich crashed", fact: { label: "App immich", value: "Crashed" } },
      sonarr: { bad: true, text: "app sonarr stopped", fact: { label: "App sonarr", value: "Stopped" } },
      radarr: "hold",
    });
    expect(CONDITION_READERS.truenas!.app(snap({ unread: ["apps"] }))).toBeNull();
    expect(CONDITION_READERS.truenas!.app(snap({ unread: ["alerts"] }))).not.toBeNull();
  });
});

describe("the other types' conditions", () => {
  const items = (r: ConditionReading | null) => Object.fromEntries(r?.items ?? []);
  const ctx = (over: Partial<ReaderContext> = {}): ReaderContext => ({
    integration: { type: "qbittorrent" },
    known: () => false,
    ...over,
  });

  it("reads Sonarr's and Radarr's failing health checks, one gone as resolved", () => {
    const snap = (over: Partial<ArrSnapshot> = {}): ArrSnapshot => ({ upcoming: [], recent: [], health: [], ...over });
    for (const type of ["sonarr", "radarr"] as const) {
      const r = CONDITION_READERS[type]!.health(
        snap({
          health: [
            { type: "error", message: "All indexers are unavailable" },
            { type: "warning", message: "Indexer X is slow" },
            { type: "notice", message: "Update available" },
          ],
        })
      );
      // A warning or a notice is on the service's page, not an alert.
      expect(items(r)).toEqual({ "All indexers are unavailable": { bad: true, text: "All indexers are unavailable" } });
      expect(r?.gone?.("All indexers are unavailable")).toBe("resolved: All indexers are unavailable");
      expect(CONDITION_READERS[type]!.health(snap({ unread: ["health"] }))).toBeNull();
    }
  });

  it("reads qBittorrent's stalled downloads, waiting the integration's own time", () => {
    const snap = (stalled: QbittorrentSnapshot["stalled"], count = stalled.length): QbittorrentSnapshot => ({
      downSpeed: 0,
      upSpeed: 0,
      counts: { total: 9, downloading: count, seeding: 0, paused: 0, errored: 0, stalled: count },
      torrents: [],
      stalled,
      errored: [],
      external: null,
    });
    const read = CONDITION_READERS.qbittorrent!.stalled;
    const r = read(snap([{ hash: "h1", name: "Ubuntu 24.04" }]), ctx());
    expect(items(r)).toEqual({ h1: { bad: true, text: "download stalled: Ubuntu 24.04" } });
    // Moving again, finished, paused or removed all read the same.
    expect(r?.gone?.("download stalled: Ubuntu 24.04")).toBe("no longer stalled: Ubuntu 24.04");
    expect(r?.holdMs).toBe(30 * 60_000);
    expect(read(snap([]), ctx({ integration: { type: "qbittorrent", alertAfter: { stalled: 90 } } }))?.holdMs).toBe(90 * 60_000);
    // Out of range, it is held to the condition's limits.
    expect(read(snap([]), ctx({ integration: { type: "qbittorrent", alertAfter: { stalled: 1 } } }))?.holdMs).toBe(5 * 60_000);
    // More stalled than the snapshot names: one dropping off the list may
    // only have been crowded out, so it says nothing.
    expect(read(snap([{ hash: "h1", name: "a" }], 80), ctx())?.gone).toBeNull();
  });

  // #722: an errored torrent never raised an alert.
  it("reads qBittorrent's errored torrents, at once", () => {
    const snap = (errored: QbittorrentSnapshot["errored"], count = errored.length): QbittorrentSnapshot => ({
      downSpeed: 0,
      upSpeed: 0,
      counts: { total: 9, downloading: 0, seeding: 0, paused: 0, errored: count, stalled: 0 },
      torrents: [],
      stalled: [],
      errored,
      external: null,
    });
    const read = CONDITION_READERS.qbittorrent!.errored;
    const r = read(snap([{ hash: "h2", name: "Debian 13" }]), ctx());
    expect(items(r)).toEqual({ h2: { bad: true, text: "download errored: Debian 13" } });
    expect(r?.gone?.("download errored: Debian 13")).toBe("no longer errored: Debian 13");
    expect(r?.holdMs ?? 0).toBe(0);
    expect(read(snap([{ hash: "h2", name: "a" }], 80), ctx())?.gone).toBeNull();
  });

  // #723: within the devices allowed offline, a device going offline isn't
  // news; past them, every offline one is.
  it("reads UniFi's devices within the number allowed offline as no news", () => {
    const snap = (down: string[], allowed: number): UnifiSnapshot => ({
      internet: { up: true, isp: null, wanIp: null, latencyMs: null, downRate: null, upRate: null },
      clients: { total: 0, wireless: 0, wired: 0, guests: 0 },
      devices: { online: 1, disconnected: down.length, pending: 0, allowed },
      issues: [],
      deviceStates: [{ id: "ap", name: "Office AP", up: true }, ...down.map((id) => ({ id, name: id, up: false }))],
    });
    const read = CONDITION_READERS.unifi!.device;
    const known = ctx({ integration: { type: "unifi" }, known: () => true });
    expect(items(read(snap(["cam1", "cam2"], 2), known))).toEqual({
      ap: { bad: false, text: "Office AP is back online", fact: { label: "Office AP", value: "Online" } },
      cam1: "hold",
      cam2: "hold",
    });
    expect(items(read(snap(["cam1", "cam2", "cam3"], 2), known))).toMatchObject({
      cam1: { bad: true, text: "cam1 is offline" },
      cam3: { bad: true, text: "cam3 is offline" },
    });
  });

  it("reads UniFi's devices, one never seen connected as no news", () => {
    const snap = (deviceStates?: UnifiSnapshot["deviceStates"]): UnifiSnapshot => ({
      internet: { up: true, isp: null, wanIp: null, latencyMs: null, downRate: null, upRate: null },
      clients: { total: 0, wireless: 0, wired: 0, guests: 0 },
      devices: { online: 1, disconnected: 2, pending: 0 },
      issues: [],
      ...(deviceStates ? { deviceStates } : {}),
    });
    const states = [
      { id: "m1", name: "Office AP", up: true },
      { id: "m2", name: "Garage AP", up: false },
      { id: "m3", name: "Spare AP", up: false },
    ];
    const r = CONDITION_READERS.unifi!.device(snap(states), ctx({ known: (item) => item === "m2" }));
    expect(items(r)).toEqual({
      m1: { bad: false, text: "Office AP is back online", fact: { label: "Office AP", value: "Online" } },
      m2: { bad: true, text: "Garage AP is offline", fact: { label: "Garage AP", value: "Offline" } },
    });
    expect(r?.gone).toBeNull();
    // Without the device list the counts came from the health summary.
    expect(CONDITION_READERS.unifi!.device(snap(), ctx())).toBeNull();
  });

  it("reads Portainer's containers from the lists its loader read", () => {
    const endpoint = (id: number, name: string) => ({ id, name, running: 1, stopped: 1, unhealthy: 0, total: 2, hasSnapshot: true });
    const totals = { running: 0, stopped: 0, unhealthy: 0, total: 0 };
    const one: PortainerSnapshot = { endpoints: [endpoint(1, "local")], totals };
    const lists = (m: [number, ContainerState[] | null][]): PortainerContainers => new Map(m);
    const read = CONDITION_READERS.portainer!.container;
    const detail = lists([
      [
        1,
        [
          { name: "web", health: "ok" },
          { name: "api", health: "unhealthy" },
          { name: "db", health: "stopped", exitCode: 137 },
          { name: "old-job", health: "stopped" },
          { name: "looping", health: "other" },
          { name: "backup", health: "other", exitCode: 0 },
        ],
      ],
    ]);
    const r = read(one, ctx({ detail, known: (item) => item === "1/db" }));
    expect(items(r)).toEqual({
      "1/web": { bad: false, text: "container web is running normally again", fact: { label: "web", value: "Running" } },
      // A failing health check is a problem whenever it's seen.
      "1/api": { bad: true, text: "container api is unhealthy", fact: { label: "api", value: "Unhealthy" } },
      "1/db": {
        bad: true,
        text: "container db stopped (exit code 137)",
        fact: { label: "db", value: "Stopped (exit code 137)" },
      },
      // old-job was never seen running: how it was left, not news.
      "1/looping": "hold",
      // A job that finished is neither a problem nor a recovery.
      "1/backup": "hold",
    });
    expect(r?.gone).toBeNull();

    // With several environments each says where, and one that couldn't be
    // listed is unread: its containers aren't gone.
    const two: PortainerSnapshot = { endpoints: [endpoint(1, "local"), endpoint(2, "nas")], totals };
    const partial = read(two, ctx({ detail: lists([[1, [{ name: "api", health: "unhealthy" }]], [2, null]]) }));
    expect(items(partial)).toEqual({
      "1/api": { bad: true, text: "container api on local is unhealthy", fact: { label: "api on local", value: "Unhealthy" } },
    });
    expect(partial?.unread?.("2/anything")).toBe(true);
    expect(partial?.unread?.("1/api")).toBe(false);
    // Nothing loaded is no reading.
    expect(read(one, ctx())).toBeNull();
  });
});

// #205: the VPN guard's two conditions.
describe("Gluetun's conditions", () => {
  const items = (r: ConditionReading | null) => Object.fromEntries(r?.items ?? []);
  const VPN = "203.0.113.42";
  const client = (over: Partial<GuardedClient> = {}): GuardedClient => ({
    id: "qb",
    label: "qBittorrent",
    transferring: true,
    active: 2,
    address: { v4: VPN, v6: null },
    ...over,
  });
  const snap = (over: Partial<GluetunSnapshot> = {}): GluetunSnapshot => ({
    tunnel: "running",
    publicIp: VPN,
    location: null,
    forwardedPort: null,
    ...over,
  });
  const ctx: ReaderContext = { integration: { type: "gluetun" }, known: () => false };
  const elsewhere = { v4: "198.51.100.7", v6: null };

  it("reads the tunnel, saying so when the client is still moving data", () => {
    const read = CONDITION_READERS.gluetun!.tunnel;
    const up = { label: "VPN tunnel", value: "Up" };
    const down = { label: "VPN tunnel", value: "Down" };
    expect(items(read(snap()))).toEqual({ tunnel: { bad: false, text: "the VPN tunnel is back up", fact: up } });
    expect(items(read(snap({ tunnel: "stopped", publicIp: null })))).toEqual({
      tunnel: { bad: true, text: "the VPN tunnel is down", fact: down },
    });
    expect(items(read(snap({ tunnel: "stopped", publicIp: null, guarding: client() })))).toEqual({
      tunnel: { bad: true, text: "the VPN tunnel is down, and qBittorrent is still moving data", fact: down },
    });
    // A status Gluetun doesn't name as either is no reading.
    expect(items(read(snap({ tunnel: "unknown" })))).toEqual({ tunnel: "hold" });
  });

  it("reads a client moving data from another address, and nothing while that can't be told", () => {
    const read = CONDITION_READERS.gluetun!.leak;
    expect(items(read(snap({ guarding: client() }), ctx))).toEqual({
      leak: {
        bad: false,
        text: "qBittorrent is going through the VPN again",
        fact: { label: "qBittorrent", value: "Through the VPN" },
      },
    });
    const exposed = read(snap({ guarding: client({ address: elsewhere }) }), ctx);
    // The addresses stay out of the message: one may be the home's.
    expect(items(exposed)).toEqual({
      leak: {
        bad: true,
        text: "qBittorrent is moving data from an address that isn't the VPN's",
        fact: { label: "qBittorrent", value: "Outside the VPN" },
      },
    });
    expect(JSON.stringify(items(exposed))).not.toMatch(/198\.51|203\.0/);
    expect(exposed?.holdMs).toBe(5 * 60_000);
    // Not moving data, its last-seen address may be stale; unreported, or
    // with the tunnel down, there is nothing to compare.
    expect(items(read(snap({ guarding: client({ address: elsewhere, transferring: false }) }), ctx))).toEqual({ leak: "hold" });
    expect(items(read(snap({ guarding: client({ address: null }) }), ctx))).toEqual({ leak: "hold" });
    expect(items(read(snap({ tunnel: "stopped", publicIp: null, guarding: client({ address: elsewhere }) }), ctx))).toEqual({ leak: "hold" });
    // Nothing behind it is no reading at all.
    expect(read(snap(), ctx)).toBeNull();
  });
});

describe("mergeEvents", () => {
  const ev = (item: string, over: Partial<HealthEvent> = {}): HealthEvent => ({
    key: `net|device|${item}`,
    integration: "net",
    condition: "device",
    type: "warning",
    detail: `${item} is offline`,
    ...over,
  });

  it("leaves a single finding as it is", () => {
    expect(mergeEvents([ev("ap1")])).toEqual([ev("ap1")]);
    expect(mergeEvents([])).toEqual([]);
  });

  it("makes one message of what one reading found under one condition", () => {
    const merged = mergeEvents([ev("ap1"), ev("ap2"), ev("ap3")]);
    expect(merged).toEqual([
      {
        key: "net|device|",
        integration: "net",
        condition: "device",
        type: "warning",
        detail: "ap1 is offline; ap2 is offline; ap3 is offline",
        // The report (#534): a headline short enough to be one, over what
        // each said, a line apiece, when not every one brought a row.
        headline: "ap1 is offline and 2 more",
        facts: [{ label: "Problems", value: "ap1 is offline\nap2 is offline\nap3 is offline" }],
      },
    ]);
  });

  it("lists each item's own row in the report, twenty at most (#534)", () => {
    const row = (item: string) => ev(item, { facts: [{ label: item, value: "Offline" }] });
    expect(mergeEvents([row("ap1"), row("ap2")])[0].facts).toEqual([
      { label: "ap1", value: "Offline" },
      { label: "ap2", value: "Offline" },
    ]);
    const [many] = mergeEvents(Array.from({ length: 23 }, (_, i) => row(`ap${i + 1}`)));
    expect(many.facts).toHaveLength(21);
    expect(many.facts?.at(-1)).toEqual({ label: "And", value: "3 more" });
    expect(many.headline).toBe("ap1 is offline and 22 more");
    // A message that ends its own sentence doesn't end it twice.
    const said = (item: string) => ev(item, { detail: `Disk ${item} is failing. ` });
    expect(mergeEvents([said("sda"), said("sdb")])[0].headline).toBe("Disk sda is failing and 1 more");
    // A clearing that brought no rows is listed as what it said.
    const cleared = (item: string) => ev(item, { type: "cleared", detail: `resolved: ${item}` });
    expect(mergeEvents([cleared("a"), cleared("b")])[0].facts).toEqual([{ label: "Cleared", value: "resolved: a\nresolved: b" }]);
  });

  it("names five and counts the rest", () => {
    const [merged] = mergeEvents(Array.from({ length: 12 }, (_, i) => ev(`ap${i + 1}`)));
    expect(merged.detail).toBe("ap1 is offline; ap2 is offline; ap3 is offline; ap4 is offline; ap5 is offline; and 7 more");
  });

  it("keeps apart another integration, another condition, and a clearing", () => {
    const merged = mergeEvents([
      ev("ap1"),
      ev("ap2", { type: "cleared", detail: "ap2 is back online" }),
      ev("ap3", { integration: "net2", key: "net2|device|ap3" }),
      ev("ap4"),
      ev("x", { condition: "other", key: "net|other|x" }),
    ]);
    expect(merged.map((e) => [e.integration, e.condition, e.type, e.detail])).toEqual([
      ["net", "device", "warning", "ap1 is offline; ap4 is offline"],
      ["net", "device", "cleared", "ap2 is back online"],
      ["net2", "device", "warning", "ap3 is offline"],
      ["net", "other", "warning", "x is offline"],
    ]);
  });
});

describe("evaluateHealth", () => {
  type Step = Record<string, ItemReading>;
  const run = (steps: Step[], opts: { confirmations?: number; gone?: ConditionReading["gone"] } = {}) => {
    let state = new Map<string, HealthState>();
    const out: string[][] = [];
    for (const step of steps) {
      const reading = { items: new Map(Object.entries(step)), gone: opts.gone ?? null };
      const { next, events } = evaluateHealth(state, [{ integration: "nas", condition: "app", reading }], opts.confirmations ?? 2);
      state = next;
      out.push(events.map((e) => `${e.type} ${e.detail}`));
    }
    return { state, out };
  };
  const bad = (text: string): ItemReading => ({ bad: true, text });
  const ok = (text: string): ItemReading => ({ bad: false, text });

  it("warns after the confirmations and clears at once", () => {
    expect(run([{ a: bad("a stopped") }, { a: bad("a stopped") }, { a: bad("a stopped") }, { a: ok("a runs") }]).out).toEqual([
      [],
      ["warning a stopped"],
      [],
      ["cleared a runs"],
    ]);
    // One reading is a blip, and clears quietly.
    expect(run([{ a: bad("a stopped") }, { a: ok("a runs") }]).out).toEqual([[], []]);
    expect(run([{ a: bad("a stopped") }], { confirmations: 1 }).out).toEqual([["warning a stopped"]]);
  });

  it("holds an item between states", () => {
    expect(run([{ a: bad("x") }, { a: "hold" }, { a: bad("x") }]).out).toEqual([[], [], ["warning x"]]);
    expect(run([{ a: bad("x") }, { a: bad("x") }, { a: "hold" }, { a: ok("back") }]).out).toEqual([
      [],
      ["warning x"],
      [],
      ["cleared back"],
    ]);
  });

  it("clears an item that's gone only when its condition says so", () => {
    const steps: Step[] = [{ a: bad("Disk failing") }, { a: bad("Disk failing") }, {}];
    expect(run(steps, { gone: (t) => `resolved: ${t}` }).out[2]).toEqual(["cleared resolved: Disk failing"]);
    const quiet = run(steps);
    expect(quiet.out[2]).toEqual([]);
    expect(quiet.state.size).toBe(0);
  });

  it("keeps an entry only while a problem is open or being confirmed, its streak capped", () => {
    expect(run([{ a: bad("x") }, { a: bad("x") }, { a: bad("x") }, { a: bad("y") }]).state.get("nas|app|a")).toEqual({
      warned: true,
      streak: 2,
      text: "y",
    });
    expect(run([{ a: bad("x") }, { a: ok("x") }]).state.size).toBe(0);
  });

  it("waits out a condition's own time before warning, however many readings come", () => {
    const MIN = 60_000;
    let state = new Map<string, HealthState>();
    const out: string[][] = [];
    const step = (minute: number, items: Step) => {
      const reading = { items: new Map(Object.entries(items)), gone: (t: string) => `gone: ${t}`, holdMs: 30 * MIN };
      const r = evaluateHealth(state, [{ integration: "qb", condition: "stalled", reading }], 2, minute * MIN);
      state = r.next;
      out.push(r.events.map((e) => `${e.type} ${e.detail}`));
    };
    step(0, { a: bad("a stalled") });
    step(1, { a: bad("a stalled") });
    step(29, { a: bad("a stalled") });
    expect(out).toEqual([[], [], []]);
    // When the run began is kept, so a restart doesn't start the wait over.
    expect(state.get("qb|stalled|a")).toEqual({ warned: false, streak: 2, text: "a stalled", since: 0 });
    step(30, { a: bad("a stalled") });
    expect(out[3]).toEqual(["warning a stalled"]);
    step(31, {});
    expect(out[4]).toEqual(["cleared gone: a stalled"]);

    // One that moves again before its time was never a problem.
    out.length = 0;
    step(40, { b: bad("b stalled") });
    step(50, {});
    step(60, { b: bad("b stalled") });
    step(85, { b: bad("b stalled") });
    expect(out).toEqual([[], [], [], []]);
    step(90, { b: bad("b stalled") });
    expect(out[4]).toEqual(["warning b stalled"]);
  });

  it("doesn't take an item it couldn't see for one that's gone", () => {
    const prev = new Map<string, HealthState>([
      ["ptr|container|1/db", { warned: true, streak: 2, text: "container db stopped" }],
      ["ptr|container|2/web", { warned: true, streak: 2, text: "container web stopped" }],
    ]);
    const reading: ConditionReading = { items: new Map(), gone: (t) => `gone: ${t}`, unread: (item) => item.startsWith("2/") };
    const { next, events } = evaluateHealth(prev, [{ integration: "ptr", condition: "container", reading }], 2);
    expect(events.map((e) => e.detail)).toEqual(["gone: container db stopped"]);
    expect([...next.keys()]).toEqual(["ptr|container|2/web"]);
  });

  it("leaves the other integrations and conditions alone", () => {
    const prev = new Map<string, HealthState>([
      ["nas|pool|tank", { warned: true, streak: 2, text: "pool tank is DEGRADED" }],
      ["nas2|app|a", { warned: true, streak: 2, text: "app a stopped" }],
    ]);
    const { next, events } = evaluateHealth(prev, [{ integration: "nas", condition: "app", reading: { items: new Map(), gone: () => "gone" } }], 2);
    expect(events).toEqual([]);
    expect([...next.keys()]).toEqual(["nas|pool|tank", "nas2|app|a"]);
  });
});

describe("checkIntegrationAlerts", () => {
  let dir: string;
  let alertOn: string[] | undefined;
  let enabled: boolean;

  const config = () =>
    configSchema.parse({
      settings: {
        siteUrl: "https://home.example",
        alerts: { enabled, confirmations: 2, channels: [{ id: "c", type: "webhook", url: "https://hook" }] },
      },
      integrations: [{ id: "nas", type: "truenas", name: "NAS", url: "https://nas.lan", alertOn }],
    });
  const entry = (at: number, data: Partial<TruenasSnapshot> | null, error: string | null = null): MonitorEntry => ({
    id: "nas",
    type: "truenas",
    label: "NAS",
    configured: true,
    enabled: true,
    urlSet: true,
    actionsAllowed: false,
    data: data && { pools: [], apps: [], alerts: [], ...data },
    error,
    at,
  });
  const failing = (at: number) => entry(at, { alerts: [{ id: "u1", level: "critical", message: "Disk sda is failing" }] });
  const sent = async () => {
    const { dispatchAlerts } = await import("./alerts");
    const all = vi.mocked(dispatchAlerts).mock.calls.flatMap((c) => c[1]);
    vi.mocked(dispatchAlerts).mockClear();
    return all;
  };
  const restart = async () => {
    await alertStateSaved();
    resetAlertState();
    resetCountedSnapshots();
  };

  beforeEach(async () => {
    resetAlertState();
    resetCountedSnapshots();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-integration-alerts-"));
    vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
    alertOn = ["alert"];
    enabled = true;
    await sent();
  });
  afterEach(async () => {
    await alertStateSaved();
    resetAlertState();
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("counts new snapshots, not runs of the sampler, and links the integration's page", async () => {
    await checkIntegrationAlerts(config(), [failing(1)]);
    // The same cached snapshot, read again, confirms nothing.
    await checkIntegrationAlerts(config(), [failing(1)]);
    expect(await sent()).toEqual([]);
    await checkIntegrationAlerts(config(), [failing(2)]);
    expect(await sent()).toEqual([
      {
        event: { id: "nas|alert|u1", type: "warning", detail: "Disk sda is failing" },
        subject: { kind: "integration", id: "nas", name: "NAS", url: "https://home.example/admin/integrations/nas" },
      },
    ]);
    await checkIntegrationAlerts(config(), [entry(3, {})]);
    expect((await sent()).map((a) => [a.event.type, a.event.detail])).toEqual([["cleared", "resolved: Disk sda is failing"]]);
  });

  it("reads nothing from a snapshot that failed, or a list it couldn't read", async () => {
    await checkIntegrationAlerts(config(), [failing(1)]);
    await checkIntegrationAlerts(config(), [failing(2)]);
    await sent();
    // Stale data beside an error, then a snapshot without its alert list.
    await checkIntegrationAlerts(config(), [entry(3, {}, "Timed out")]);
    await checkIntegrationAlerts(config(), [entry(4, { unread: ["alerts"] })]);
    await checkIntegrationAlerts(config(), [entry(5, null, "Couldn't connect")]);
    expect(await sent()).toEqual([]);
    await checkIntegrationAlerts(config(), [entry(6, {})]);
    expect((await sent()).map((a) => a.event.type)).toEqual(["cleared"]);
  });

  it("doesn't announce a problem again after a restart, and still clears it", async () => {
    await checkIntegrationAlerts(config(), [failing(1)]);
    await checkIntegrationAlerts(config(), [failing(2)]);
    expect((await sent()).map((a) => a.event.type)).toEqual(["warning"]);
    await restart();
    await checkIntegrationAlerts(config(), [failing(3)]);
    expect(await sent()).toEqual([]);
    await checkIntegrationAlerts(config(), [entry(4, {})]);
    expect((await sent()).map((a) => a.event.type)).toEqual(["cleared"]);
    await alertStateSaved();
    expect(fs.existsSync(path.join(dir, "alert-state.json"))).toBe(false);
  });

  it("forgets a condition switched off, quietly", async () => {
    await checkIntegrationAlerts(config(), [failing(1)]);
    await checkIntegrationAlerts(config(), [failing(2)]);
    await sent();
    alertOn = ["pool"];
    await checkIntegrationAlerts(config(), [entry(3, {})]);
    expect(await sent()).toEqual([]);
    await alertStateSaved();
    expect(fs.existsSync(path.join(dir, "alert-state.json"))).toBe(false);
    alertOn = ["alert"];
    await checkIntegrationAlerts(config(), [failing(4)]);
    // Switched back on, it starts over: one reading isn't a warning yet.
    expect(await sent()).toEqual([]);
  });

  it("does nothing while alerts are off", async () => {
    enabled = false;
    await checkIntegrationAlerts(config(), [failing(1)]);
    enabled = true;
    await checkIntegrationAlerts(config(), [failing(2)]);
    // Only the second counted, so no warning yet.
    expect(await sent()).toEqual([]);
  });
});

describe("checkIntegrationAlerts, the other types", () => {
  let dir: string;
  const MIN = 60_000;

  const config = (integrations: Record<string, unknown>[], confirmations = 2) =>
    configSchema.parse({
      settings: { alerts: { enabled: true, confirmations, channels: [{ id: "c", type: "webhook", url: "https://hook" }] } },
      integrations,
    });
  const entry = <T,>(id: string, type: MonitorEntry["type"], at: number, data: T): MonitorEntry =>
    ({ id, type, label: id, configured: true, enabled: true, urlSet: true, actionsAllowed: false, data, error: null, at }) as MonitorEntry;
  const sent = async () => {
    const { dispatchAlerts } = await import("./alerts");
    const all = vi.mocked(dispatchAlerts).mock.calls.flatMap((c) => c[1]);
    vi.mocked(dispatchAlerts).mockClear();
    return all.map((a) => `${a.event.type}: ${a.event.detail}`);
  };
  const restart = async () => {
    await alertStateSaved();
    resetAlertState();
    resetCountedSnapshots();
  };

  beforeEach(async () => {
    resetAlertState();
    resetCountedSnapshots();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-integration-alerts-"));
    vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
    vi.mocked(listContainerStates).mockReset();
    await sent();
  });
  afterEach(async () => {
    await alertStateSaved();
    resetAlertState();
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  describe("UniFi", () => {
    const net = config([{ id: "net", type: "unifi", url: "https://unifi.lan", alertOn: ["device"] }]);
    const snap = (at: number, up: Record<string, boolean>): MonitorEntry =>
      entry<UnifiSnapshot>("net", "unifi", at, {
        internet: { up: true, isp: null, wanIp: null, latencyMs: null, downRate: null, upRate: null },
        clients: { total: 0, wireless: 0, wired: 0, guests: 0 },
        devices: { online: 0, disconnected: 0, pending: 0 },
        issues: [],
        deviceStates: Object.entries(up).map(([name, isUp]) => ({ id: `mac-${name}`, name, up: isUp })),
      });

    it("says nothing about a device that was offline all along, and warns when one drops", async () => {
      await checkIntegrationAlerts(net, [snap(1, { Office: true, Spare: false })]);
      await checkIntegrationAlerts(net, [snap(2, { Office: true, Spare: false })]);
      await checkIntegrationAlerts(net, [snap(3, { Office: true, Spare: false })]);
      expect(await sent()).toEqual([]);
      await checkIntegrationAlerts(net, [snap(4, { Office: false, Spare: false })]);
      expect(await sent()).toEqual([]);
      await checkIntegrationAlerts(net, [snap(5, { Office: false, Spare: false })]);
      expect(await sent()).toEqual(["warning: Office is offline"]);
      await checkIntegrationAlerts(net, [snap(6, { Office: true, Spare: false })]);
      expect(await sent()).toEqual(["cleared: Office is back online"]);
      // The spare comes up and later drops: now it is news.
      await checkIntegrationAlerts(net, [snap(7, { Office: true, Spare: true })]);
      await checkIntegrationAlerts(net, [snap(8, { Office: true, Spare: false })]);
      await checkIntegrationAlerts(net, [snap(9, { Office: true, Spare: false })]);
      expect(await sent()).toEqual(["warning: Spare is offline"]);
    });

    it("sends one message when several drop together", async () => {
      const all = (up: boolean) => ({ "AP 1": up, "AP 2": up, "AP 3": up });
      await checkIntegrationAlerts(net, [snap(1, all(true))]);
      await checkIntegrationAlerts(net, [snap(2, all(false))]);
      await checkIntegrationAlerts(net, [snap(3, all(false))]);
      expect(await sent()).toEqual(["warning: AP 1 is offline; AP 2 is offline; AP 3 is offline"]);
      await checkIntegrationAlerts(net, [snap(4, all(true))]);
      expect(await sent()).toEqual(["cleared: AP 1 is back online; AP 2 is back online; AP 3 is back online"]);
    });

    it("still clears, after a restart, a device it warned about before", async () => {
      await checkIntegrationAlerts(net, [snap(1, { Office: true })]);
      await checkIntegrationAlerts(net, [snap(2, { Office: false })]);
      await checkIntegrationAlerts(net, [snap(3, { Office: false })]);
      expect(await sent()).toEqual(["warning: Office is offline"]);
      await restart();
      // Nothing was seen since the restart, but the book holds its problem.
      await checkIntegrationAlerts(net, [snap(4, { Office: false })]);
      expect(await sent()).toEqual([]);
      await checkIntegrationAlerts(net, [snap(5, { Office: true })]);
      expect(await sent()).toEqual(["cleared: Office is back online"]);
    });
  });

  describe("Portainer", () => {
    const ptr = config([{ id: "ptr", type: "portainer", url: "https://portainer.lan", apiKey: "k", alertOn: ["container"] }]);
    const endpoint = (id: number, name: string, running: number, stopped: number, hasSnapshot = true) => ({
      id,
      name,
      running,
      stopped,
      unhealthy: 0,
      total: running + stopped,
      hasSnapshot,
    });
    const snap = (at: number, endpoints: ReturnType<typeof endpoint>[]): MonitorEntry =>
      entry<PortainerSnapshot>("ptr", "portainer", at, { endpoints, totals: { running: 0, stopped: 0, unhealthy: 0, total: 0 } });
    const serve = (lists: Record<number, ContainerState[] | Error>) =>
      vi.mocked(listContainerStates).mockImplementation(async (_cfg, id) => {
        const list = lists[id];
        if (list instanceof Error) throw list;
        return list ?? [];
      });
    const ok = (name: string): ContainerState => ({ name, health: "ok" });
    const stopped = (name: string): ContainerState => ({ name, health: "stopped" });

    it("lists an environment's containers once, and again only when its counts change", async () => {
      serve({ 1: [ok("web"), ok("db"), stopped("old-job")] });
      await checkIntegrationAlerts(ptr, [snap(1, [endpoint(1, "local", 2, 1)])]);
      await checkIntegrationAlerts(ptr, [snap(2, [endpoint(1, "local", 2, 1)])]);
      await checkIntegrationAlerts(ptr, [snap(3, [endpoint(1, "local", 2, 1)])]);
      expect(listContainerStates).toHaveBeenCalledTimes(1);
      expect(vi.mocked(listContainerStates).mock.calls[0]).toEqual([expect.objectContaining({ url: "https://portainer.lan", apiKey: "k" }), 1]);
      // The job that had exited before the watch began is no news.
      expect(await sent()).toEqual([]);

      // db stops: the counts change, the list is read again and names it.
      serve({ 1: [ok("web"), stopped("db"), stopped("old-job")] });
      await checkIntegrationAlerts(ptr, [snap(4, [endpoint(1, "local", 1, 2)])]);
      expect(listContainerStates).toHaveBeenCalledTimes(2);
      expect(await sent()).toEqual([]);
      // The second reading confirms it, from the list already read.
      await checkIntegrationAlerts(ptr, [snap(5, [endpoint(1, "local", 1, 2)])]);
      expect(listContainerStates).toHaveBeenCalledTimes(2);
      expect(await sent()).toEqual(["warning: container db stopped"]);

      serve({ 1: [ok("web"), ok("db"), stopped("old-job")] });
      await checkIntegrationAlerts(ptr, [snap(6, [endpoint(1, "local", 2, 1)])]);
      expect(await sent()).toEqual(["cleared: container db is running normally again"]);
    });

    it("keeps what it knew of an environment whose list fails, and of one Portainer has no counts for", async () => {
      serve({ 1: [ok("web")], 2: [ok("nas-app")] });
      await checkIntegrationAlerts(ptr, [snap(1, [endpoint(1, "local", 1, 0), endpoint(2, "nas", 1, 0)])]);
      serve({ 1: [stopped("web")], 2: [stopped("nas-app")] });
      await checkIntegrationAlerts(ptr, [snap(2, [endpoint(1, "local", 0, 1), endpoint(2, "nas", 0, 1)])]);
      await checkIntegrationAlerts(ptr, [snap(3, [endpoint(1, "local", 0, 1), endpoint(2, "nas", 0, 1)])]);
      expect(await sent()).toEqual(["warning: container web on local stopped; container nas-app on nas stopped"]);

      // local comes back; nas's agent drops, then its list fails: its warning
      // stays open, and nothing says it cleared.
      serve({ 1: [ok("web")], 2: new Error("Timed out") });
      await checkIntegrationAlerts(ptr, [snap(4, [endpoint(1, "local", 1, 0), endpoint(2, "nas", 0, 0, false)])]);
      expect(await sent()).toEqual(["cleared: container web on local is running normally again"]);
      await checkIntegrationAlerts(ptr, [snap(5, [endpoint(1, "local", 1, 0), endpoint(2, "nas", 1, 0)])]);
      expect(await sent()).toEqual([]);
      const { log } = await import("./log");
      expect(vi.mocked(log.warn).mock.calls.filter(([m]) => String(m).includes("can't list"))).toHaveLength(1);
      serve({ 1: [ok("web")], 2: [ok("nas-app")] });
      await checkIntegrationAlerts(ptr, [snap(6, [endpoint(1, "local", 1, 0), endpoint(2, "nas", 1, 0)])]);
      expect(await sent()).toEqual(["cleared: container nas-app on nas is running normally again"]);
    });

    it("leaves an environment unread, after a restart, until its list can be had", async () => {
      serve({ 1: [ok("web")] });
      await checkIntegrationAlerts(ptr, [snap(1, [endpoint(1, "local", 1, 0)])]);
      serve({ 1: [stopped("web")] });
      await checkIntegrationAlerts(ptr, [snap(2, [endpoint(1, "local", 0, 1)])]);
      await checkIntegrationAlerts(ptr, [snap(3, [endpoint(1, "local", 0, 1)])]);
      expect(await sent()).toEqual(["warning: container web stopped"]);
      await restart();
      serve({ 1: new Error("Couldn't connect") });
      await checkIntegrationAlerts(ptr, [snap(4, [endpoint(1, "local", 0, 1)])]);
      // The warning is still on the books for when the list is back.
      serve({ 1: [ok("web")] });
      await checkIntegrationAlerts(ptr, [snap(5, [endpoint(1, "local", 1, 0)])]);
      expect(await sent()).toEqual(["cleared: container web is running normally again"]);
    });
  });

  describe("Docker (#650)", () => {
    const host = config([{ id: "box", type: "docker", url: "http://socket-proxy:2375", alertOn: ["container"] }]);
    const c = (name: string, health: DockerContainer["health"], exitCode?: number): DockerContainer => ({
      id: name.padEnd(64, "0").replace(/[^0-9a-f]/g, "0"),
      name,
      image: "",
      project: "",
      state: health === "ok" || health === "unhealthy" ? "running" : "exited",
      status: "",
      health,
      ...(exitCode === undefined ? {} : { exitCode }),
    });
    const snap = (at: number, containers: DockerContainer[], total = containers.length): MonitorEntry =>
      entry<DockerSnapshot>("box", "docker", at, { totals: { running: 0, stopped: 0, unhealthy: 0, total }, containers });

    it("reads its containers from the snapshot, which is the list itself", async () => {
      await checkIntegrationAlerts(host, [snap(1, [c("immich_server", "ok"), c("zigbee2mqtt", "ok"), c("certbot", "other", 0)])]);
      await checkIntegrationAlerts(host, [snap(2, [c("immich_server", "stopped", 137), c("zigbee2mqtt", "unhealthy"), c("certbot", "other", 0)])]);
      expect(await sent()).toEqual([]);
      await checkIntegrationAlerts(host, [snap(3, [c("immich_server", "stopped", 137), c("zigbee2mqtt", "unhealthy"), c("certbot", "other", 0)])]);
      expect(await sent()).toEqual(["warning: container immich_server stopped (exit code 137); container zigbee2mqtt is unhealthy"]);
      // Nothing is asked of the proxy beyond the snapshot.
      expect(listContainerStates).not.toHaveBeenCalled();
      await checkIntegrationAlerts(host, [snap(4, [c("immich_server", "ok"), c("zigbee2mqtt", "ok"), c("certbot", "other", 0)])]);
      expect(await sent()).toEqual(["cleared: container immich_server is running normally again; container zigbee2mqtt is running normally again"]);
    });

    it("doesn't take one crowded off a capped list for gone", async () => {
      await checkIntegrationAlerts(host, [snap(1, [c("web", "unhealthy")])]);
      await checkIntegrationAlerts(host, [snap(2, [c("web", "unhealthy")])]);
      expect(await sent()).toEqual(["warning: container web is unhealthy"]);
      // More containers than the list holds, web not among them: still warned.
      await checkIntegrationAlerts(host, [snap(3, [c("api", "ok")], 600)]);
      await checkIntegrationAlerts(host, [snap(4, [c("web", "ok")])]);
      expect(await sent()).toEqual(["cleared: container web is running normally again"]);
    });
  });

  describe("qBittorrent", () => {
    const qb = (alertAfter?: Record<string, number>) =>
      config([{ id: "qb", type: "qbittorrent", url: "http://qb.lan", username: "u", password: "p", alertOn: ["stalled"], alertAfter }]);
    const snap = (at: number, stalled: string[]): MonitorEntry =>
      entry<QbittorrentSnapshot>("qb", "qbittorrent", at, {
        downSpeed: 0,
        upSpeed: 0,
        counts: { total: 5, downloading: stalled.length, seeding: 0, paused: 0, errored: 0, stalled: stalled.length },
        torrents: [],
        stalled: stalled.map((name) => ({ hash: `h-${name}`, name })),
        errored: [],
        external: null,
      });

    it("warns once a download has been stalled for half an hour, and when it no longer is", async () => {
      for (let minute = 0; minute < 30; minute++) await checkIntegrationAlerts(qb(), [snap(minute + 1, ["Ubuntu"])], minute * MIN);
      expect(await sent()).toEqual([]);
      await checkIntegrationAlerts(qb(), [snap(31, ["Ubuntu"])], 30 * MIN);
      expect(await sent()).toEqual(["warning: download stalled: Ubuntu"]);
      await checkIntegrationAlerts(qb(), [snap(32, [])], 31 * MIN);
      expect(await sent()).toEqual(["cleared: no longer stalled: Ubuntu"]);
    });

    it("waits the time the integration sets, and not again after a restart", async () => {
      await checkIntegrationAlerts(qb({ stalled: 10 }), [snap(1, ["Debian"])], 0);
      await checkIntegrationAlerts(qb({ stalled: 10 }), [snap(2, ["Debian"])], 5 * MIN);
      await restart();
      await checkIntegrationAlerts(qb({ stalled: 10 }), [snap(3, ["Debian"])], 10 * MIN);
      expect(await sent()).toEqual(["warning: download stalled: Debian"]);
    });

    it("says nothing of a download that moves again before its time", async () => {
      await checkIntegrationAlerts(qb(), [snap(1, ["Fedora"])], 0);
      await checkIntegrationAlerts(qb(), [snap(2, ["Fedora"])], 20 * MIN);
      await checkIntegrationAlerts(qb(), [snap(3, [])], 21 * MIN);
      await checkIntegrationAlerts(qb(), [snap(4, ["Fedora"])], 40 * MIN);
      expect(await sent()).toEqual([]);
    });
  });
});

describe("what the check remembers of an item (#540)", () => {
  let dir: string;
  const net = configSchema.parse({
    settings: { alerts: { enabled: true, confirmations: 1, channels: [{ id: "c", type: "webhook", url: "https://hook" }] } },
    integrations: [{ id: "net", type: "unifi", url: "https://unifi.lan", alertOn: ["device"] }],
  });
  const snap = (at: number, up: Record<string, boolean>): MonitorEntry =>
    ({
      id: "net",
      type: "unifi",
      label: "net",
      configured: true,
      enabled: true,
      urlSet: true,
      actionsAllowed: false,
      error: null,
      at,
      data: {
        internet: { up: true, isp: null, wanIp: null, latencyMs: null, downRate: null, upRate: null },
        clients: { total: 0, wireless: 0, wired: 0, guests: 0 },
        devices: { online: 0, disconnected: 0, pending: 0 },
        issues: [],
        deviceStates: Object.entries(up).map(([name, isUp]) => ({ id: name, name, up: isUp })),
      },
    }) as MonitorEntry;
  const sent = async () => {
    const { dispatchAlerts } = await import("./alerts");
    const all = vi.mocked(dispatchAlerts).mock.calls.flatMap((c) => c[1]);
    vi.mocked(dispatchAlerts).mockClear();
    return all.map((a) => `${a.event.type}: ${a.event.detail}`);
  };

  beforeEach(async () => {
    resetAlertState();
    resetCountedSnapshots();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-integration-alerts-"));
    vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
    await sent();
  });
  afterEach(async () => {
    await alertStateSaved();
    resetAlertState();
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("forgets one that is no longer listed, so it is new if it comes back offline", async () => {
    await checkIntegrationAlerts(net, [snap(1, { Camera: true })]);
    // Forgotten in UniFi, then adopted again while unplugged.
    await checkIntegrationAlerts(net, [snap(2, {})]);
    await checkIntegrationAlerts(net, [snap(3, { Camera: false })]);
    expect(await sent()).toEqual([]);
    await checkIntegrationAlerts(net, [snap(4, { Camera: true })]);
    await checkIntegrationAlerts(net, [snap(5, { Camera: false })]);
    expect(await sent()).toEqual(["warning: Camera is offline"]);
  });

  it("forgets everything about a condition that is switched off", async () => {
    await checkIntegrationAlerts(net, [snap(1, { Camera: true })]);
    const off = configSchema.parse({ ...net, integrations: [{ ...net.integrations[0], alertOn: undefined }] });
    await checkIntegrationAlerts(off, [snap(2, { Camera: true })]);
    // Back on with the camera offline: it wasn't seen connected under this watch.
    await checkIntegrationAlerts(net, [snap(3, { Camera: false })]);
    expect(await sent()).toEqual([]);
  });
});

describe("checkIntegrationAlerts, the VPN guard (#205)", () => {
  let dir: string;
  const MIN = 60_000;
  const VPN = "203.0.113.42";
  const vpn = configSchema.parse({
    settings: { alerts: { enabled: true, confirmations: 2, channels: [{ id: "c", type: "webhook", url: "https://hook" }] } },
    integrations: [{ id: "vpn", type: "gluetun", name: "VPN", url: "http://gluetun.lan:8000", alertOn: ["tunnel", "leak"] }],
  });
  const snap = (at: number, over: Partial<GluetunSnapshot> = {}, address: string | null = VPN): MonitorEntry =>
    ({
      id: "vpn",
      type: "gluetun",
      label: "VPN",
      configured: true,
      enabled: true,
      urlSet: true,
      actionsAllowed: false,
      error: null,
      at,
      data: {
        tunnel: "running",
        publicIp: VPN,
        location: null,
        forwardedPort: null,
        guarding: { id: "qb", label: "qBittorrent", transferring: true, active: 1, address: address ? { v4: address, v6: null } : null },
        ...over,
      },
    }) as MonitorEntry;
  const sent = async () => {
    const { dispatchAlerts } = await import("./alerts");
    const all = vi.mocked(dispatchAlerts).mock.calls.flatMap((c) => c[1]);
    vi.mocked(dispatchAlerts).mockClear();
    return all.map((a) => `${a.event.type}: ${a.event.detail}`);
  };

  beforeEach(async () => {
    resetAlertState();
    resetCountedSnapshots();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-integration-alerts-"));
    vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
    await sent();
  });
  afterEach(async () => {
    await alertStateSaved();
    resetAlertState();
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("warns when the tunnel goes down, and when it is back", async () => {
    await checkIntegrationAlerts(vpn, [snap(1)], 0);
    await checkIntegrationAlerts(vpn, [snap(2, { tunnel: "stopped", publicIp: null })], MIN);
    await checkIntegrationAlerts(vpn, [snap(3, { tunnel: "stopped", publicIp: null })], 2 * MIN);
    expect(await sent()).toEqual(["warning: the VPN tunnel is down, and qBittorrent is still moving data"]);
    await checkIntegrationAlerts(vpn, [snap(4)], 3 * MIN);
    expect(await sent()).toEqual(["cleared: the VPN tunnel is back up"]);
  });

  it("rides out a change of exit, and warns when the mismatch lasts", async () => {
    await checkIntegrationAlerts(vpn, [snap(1)], 0);
    // The VPN reconnects elsewhere; qBittorrent catches up two minutes on.
    await checkIntegrationAlerts(vpn, [snap(2, {}, "198.51.100.7")], MIN);
    await checkIntegrationAlerts(vpn, [snap(3, {}, "198.51.100.7")], 2 * MIN);
    await checkIntegrationAlerts(vpn, [snap(4)], 3 * MIN);
    expect(await sent()).toEqual([]);

    for (let m = 4; m <= 8; m++) await checkIntegrationAlerts(vpn, [snap(m + 1, {}, "198.51.100.7")], m * MIN);
    expect(await sent()).toEqual([]);
    await checkIntegrationAlerts(vpn, [snap(10, {}, "198.51.100.7")], 9 * MIN);
    expect(await sent()).toEqual(["warning: qBittorrent is moving data from an address that isn't the VPN's"]);
    await checkIntegrationAlerts(vpn, [snap(11)], 10 * MIN);
    expect(await sent()).toEqual(["cleared: qBittorrent is going through the VPN again"]);
  });
});
