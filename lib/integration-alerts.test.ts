import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { configSchema, integrationsUpdateSchema } from "./schema";
import { SERVICE_IDS, SERVICE_META, alertConditionsOn } from "./services/ids";
import type { MonitorEntry } from "./monitor";
import { mapLiteSnapshot, type LiteSnapshot } from "./services/lite";
import { LITE_CATALOG } from "./services/catalog";
import { tileContent } from "@/components/monitor/glances";
import type { TruenasSnapshot } from "./services/truenas";
import { getUnraidSnapshot, type UnraidContainer, type UnraidDisk, type UnraidNotice, type UnraidSnapshot } from "./services/unraid";
import { FAKE_KEY, startFakeServices } from "../scripts/fake-services.mjs";
import type { ProxmoxBackup, ProxmoxNode, ProxmoxSnapshot, ProxmoxStorage } from "./services/proxmox";
import type { ArrSnapshot } from "./services/arr";
import type { QbittorrentSnapshot } from "./services/qbittorrent";
import type { UnifiSnapshot } from "./services/unifi";
import type { GluetunSnapshot, GuardedClient } from "./services/gluetun";
import { getArrStuck, type ArrStuckDownload } from "./services/arr";
import { listContainerStates, type ContainerState, type PortainerSnapshot } from "./services/portainer";
import type { DockerContainer, DockerSnapshot } from "./services/docker";
import type { AdguardSnapshot } from "./services/adguard";
import { getPlexUpdate, type PlexSnapshot } from "./services/plex";
import { getJellyfinTaskEnds, mapJellyfinTaskEnds, type JellyfinSnapshot, type JellyfinTaskEnd } from "./services/jellyfin";
import type { NpmSnapshot } from "./services/npm";
import type { SeerrSnapshot } from "./services/seerr";
import { alertStateSaved, resetAlertState } from "./alert-state";
import {
  CONDITION_READERS,
  alertsStanding,
  checkIntegrationAlerts,
  evaluateHealth,
  healthKey,
  liteHealth,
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
vi.mock("./log", () => ({ log: { warn: vi.fn(), info: vi.fn(), debug: vi.fn() }, hostOf: (u: string) => u, errorReason: (e: unknown) => String(e) }));
vi.mock("./alerts", async (original) => ({
  ...(await original<typeof import("./alerts")>()),
  dispatchAlerts: vi.fn(async () => {}),
}));
// Portainer's condition lists an environment's containers itself.
vi.mock("./services/arr", async (original) => ({
  ...(await original<typeof import("./services/arr")>()),
  getArrStuck: vi.fn(async () => ({ stuck: [], complete: true })),
}));
vi.mock("./services/plex", async (original) => ({
  ...(await original<typeof import("./services/plex")>()),
  getPlexUpdate: vi.fn(async () => null),
}));
vi.mock("./services/jellyfin", async (original) => ({
  ...(await original<typeof import("./services/jellyfin")>()),
  getJellyfinTaskEnds: vi.fn(async () => []),
}));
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
  // One with two rules that alerts at once (#1162).
  const read = CONDITION_READERS.speedtest!.health as (d: LiteSnapshot, ctx?: ReaderContext) => ConditionReading | null;
  const ctx = { integration: { type: "speedtest" as const }, known: () => true };
  const of = (type: "healthchecks" | "caddy" | "pihole"): ReaderContext => ({ integration: { type }, known: () => true });
  const snap = (over: Partial<LiteSnapshot>): LiteSnapshot => ({ fields: [], share: null, trouble: [], ...over });

  it("names each tripped rule, and leaves an unread one alone", () => {
    const reading = read(snap({ trouble: [{ rule: 0, text: "Blocking is off" }] }), ctx)!;
    expect([...reading.items.keys()]).toEqual(["rule-0"]);
    expect(reading.unread).toBeUndefined();
    const partial = read(snap({ unread: [1] }), ctx)!;
    expect(partial.unread?.("rule-1")).toBe(true);
    expect(partial.unread?.("rule-0")).toBe(false);
  });

  // #1160: "1 server is down behind it" of twenty.
  it("says which ones it found, and which are still wrong", () => {
    const down = { rule: 0, text: "2 servers are down behind it", names: "api@file, web@docker", level: 2 };
    const reading = read(snap({ trouble: [down] }), ctx)!;
    expect(reading.items.get("rule-0")).toMatchObject({ text: "2 servers are down behind it: api@file, web@docker" });
    expect(reading.gone!("1 check is late: Backup")).toBe("resolved: 1 check was late: Backup, though 2 servers are down behind it: api@file, web@docker");
  });

  // #1482: "Resolved: 1 endpoint is failing" read as if it still was. What a
  // name says is left as it is.
  it("says what cleared as something past", () => {
    const { gone } = read(snap({}), ctx)!;
    expect(gone!("2 checks are down: What is up, Backup")).toBe("resolved: 2 checks were down: What is up, Backup");
    expect(gone!("Its server says it isn't well")).toBe("resolved: Its server said it wasn't well");
    expect(gone!("2 errors need a look")).toBe("resolved: 2 errors needed a look");
    expect(gone!("The last speed test failed")).toBe("resolved: The last speed test failed");
  });

  // #1081: a Lidarr's warnings are shown, as Sonarr's are, and not sent.
  it("leaves out what's only shown", () => {
    const failing = { rule: 0, text: "1 health check is failing", level: 1 };
    const held = { rule: 1, text: "Downloads may be held up", names: "No download client is available", warn: true as const, alerts: false as const };
    expect([...read(snap({ trouble: [failing, held] }), ctx)!.items.keys()]).toEqual(["rule-0"]);
    expect(read(snap({ trouble: [held] }), ctx)!.items.size).toBe(0);
  });

  // #1443: "resolved: Blocking was off" was read twice.
  it("says how it is now where a rule is about one state", () => {
    const pihole = read(snap({}), of("pihole"))!.gone!;
    expect(pihole("Blocking is off", "rule-0")).toBe("resolved: Blocking is on");
    expect(read(snap({}), ctx)!.gone!("The last speed test failed: Timed out", "rule-0")).toBe("resolved: The last speed test didn't fail");
    // Off, and then not starting: the other rule on it still stands.
    const failed = read(snap({ trouble: [{ rule: 1, text: "Blocking failed to start" }] }), of("pihole"))!.gone!;
    expect(failed("Blocking is off", "rule-0")).toBe("resolved: Blocking was off, though blocking failed to start");
    expect(read(snap({}), of("caddy"))!.gone!("2 upstreams are down: a, b", "rule-1")).toBe("resolved: 2 upstreams were down: a, b");
  });

  it("is no reading when none of its rules could be read", () => {
    expect(read(snap({ unread: [0, 1] }), ctx)).toBeNull();
  });

  // #1163: Healthchecks' late check went down. "1 check is down" grew to 2,
  // which went unsaid, and the late rule's clearing came alone, in green.
  it("says a count that grows, and what's still wrong when a rule clears", () => {
    let state = new Map<string, HealthState>();
    const step = (trouble: LiteSnapshot["trouble"]) => {
      const { next, events } = evaluateHealth(state, [{ integration: "hc", condition: "health", reading: { ...read(snap({ trouble }), of("healthchecks"))!, holdMs: 0 } }], 2);
      state = next;
      return events.map((e) => `${e.type} ${e.detail}`);
    };
    const down = (n: number) => ({ rule: 0, text: `${n} ${n === 1 ? "check is" : "checks are"} down`, level: n });
    const late = { rule: 1, text: "1 check is late", level: 1, warn: true as const };
    expect(step([down(1), late])).toEqual([]);
    expect(step([down(1), late])).toEqual(["warning 1 check is down", "warning 1 check is late"]);
    expect(step([down(2)])).toEqual(["warning 2 checks are down", "cleared resolved: 1 check was late, though 2 checks are down"]);
    // Down again to one, and back up to two: nothing new to say.
    expect(step([down(1)])).toEqual([]);
    expect(step([down(2)])).toEqual([]);
    expect(step([down(3)])).toEqual(["warning 3 checks are down"]);
    expect(step([])).toEqual(["cleared resolved: 3 checks were down"]);
  });

  // #1159: "resolved: Its last config reload failed; resolved: 1 upstream
  // is down" under a "Cleared:" heading.
  it("says resolved once, and what's still wrong once, when rules clear together", () => {
    let state = new Map<string, HealthState>();
    const step = (trouble: LiteSnapshot["trouble"]) => {
      const { next, events } = evaluateHealth(state, [{ integration: "c", condition: "health", reading: { ...read(snap({ trouble }), of("caddy"))!, holdMs: 0 } }], 1);
      state = next;
      return mergeEvents(events);
    };
    const reload = { rule: 0, text: "Its last config reload failed" };
    const upstream = { rule: 1, text: "1 upstream is down" };
    const blocking = { rule: 2, text: "Blocking is off" };
    step([reload, upstream, blocking]);
    expect(step([blocking])).toEqual([
      expect.objectContaining({
        detail: "resolved: Its last config reload worked; 1 upstream was down, though blocking is off",
        headline: "resolved: Its last config reload worked and 1 more, though blocking is off",
        facts: [{ label: "Cleared", value: "Its last config reload worked\n1 upstream was down, though blocking is off" }],
      }),
    ]);
    step([reload, upstream]);
    expect(step([])).toEqual([
      expect.objectContaining({
        detail: "resolved: Its last config reload worked; 1 upstream was down",
        facts: [{ label: "Cleared", value: "Its last config reload worked\n1 upstream was down" }],
      }),
    ]);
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
    expect(r?.gone?.("Disk sda is failing")).toBe("resolved: “Disk sda is failing”");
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

describe("Unraid's conditions (#1133)", () => {
  const items = (r: ConditionReading | null) => Object.fromEntries(r?.items ?? []);
  const d = (name: string, label: string, over: Partial<UnraidDisk> = {}): UnraidDisk => ({
    id: name,
    name,
    label,
    kind: "data",
    device: "sdb",
    status: "DISK_OK",
    problem: null,
    errors: 0,
    temperature: 35,
    spunDown: false,
    ssd: false,
    size: null,
    fsSize: null,
    fsUsed: null,
    fsFree: null,
    fsType: "",
    ...over,
  });
  const snap = (over: Partial<UnraidSnapshot> = {}): UnraidSnapshot => ({
    array: { state: "STARTED", started: true, size: null, used: null, free: null, usedRatio: null },
    disks: [],
    parity: { status: "COMPLETED", running: false, paused: false, operation: "check", progress: null, errors: 0, startedAt: null, duration: null, speed: null },
    containers: [],
    containerTotals: { running: 0, paused: 0, stopped: 0, unhealthy: 0, total: 0 },
    notifications: { unread: { alert: 0, warning: 0, info: 0, total: 0 }, notices: [], complete: true },
    ...over,
  });
  const read = (condition: string, s: UnraidSnapshot, ctx?: ReaderContext) =>
    (CONDITION_READERS.unraid as Record<string, (d: UnraidSnapshot, ctx?: ReaderContext) => ConditionReading | null>)[condition](s, ctx);

  it("reads the array, and why it won't start", () => {
    expect(items(read("array", snap()))).toEqual({ array: { bad: false, text: "the array is started again", fact: { label: "Array", value: "Started" } } });
    expect(items(read("array", snap({ array: { state: "STOPPED", started: false, size: null, used: null, free: null, usedRatio: null } })))).toEqual({
      array: { bad: true, text: "the array is stopped", fact: { label: "Array", value: "Stopped" } },
    });
    expect(
      items(read("array", snap({ array: { state: "TOO_MANY_MISSING_DISKS", started: false, size: null, used: null, free: null, usedRatio: null } }))).array
    ).toMatchObject({ bad: true, text: "the array isn't started: too many disks are missing" });
    // A server not set up yet is neither.
    expect(items(read("array", snap({ array: { state: "NO_DATA_DISKS", started: false, size: null, used: null, free: null, usedRatio: null } }))).array).toBe("hold");
  });

  it("reads each disk, by its name", () => {
    const r = read("disk", snap({ disks: [d("disk1", "Disk 1"), d("disk2", "Disk 2", { errors: 12 }), d("parity", "Parity", { status: "DISK_DSBL", problem: "disabled" })] }));
    expect(items(r)).toEqual({
      disk1: { bad: false, text: "disk 1 is back to normal", fact: { label: "Disk 1", value: "OK" } },
      disk2: { bad: true, text: "disk 2 has 12 errors", fact: { label: "Disk 2", value: "12 errors" } },
      parity: { bad: true, text: "parity is disabled", fact: { label: "Parity", value: "Disabled" } },
    });
  });

  it("reads what the parity check found, one under way and clean as neither", () => {
    const withParity = [d("parity", "Parity", { kind: "parity" })];
    const parity = (p: Partial<UnraidSnapshot["parity"]>) => snap({ disks: withParity, parity: { ...snap().parity, ...p } });
    // With no parity disk, nothing to check: no item, whatever the figures say.
    expect(read("parity", snap({ parity: { ...snap().parity, errors: 0 } }))?.items.size).toBe(0);
    expect(items(read("parity", parity({ status: "CANCELLED", progress: 52, errors: 12 }))).parity).toMatchObject({
      bad: true,
      text: "the last parity check or sync was cancelled at 52%, having found 12 errors",
    });
    expect(items(read("parity", parity({ errors: 0 }))).parity).toMatchObject({ bad: false });
    expect(items(read("parity", parity({ errors: 5 }))).parity).toMatchObject({ bad: true, text: "the last parity check or sync found 5 errors" });
    expect(items(read("parity", parity({ status: "RUNNING", running: true, errors: 0 }))).parity).toBe("hold");
    expect(items(read("parity", parity({ status: "RUNNING", running: true, errors: 2 }))).parity).toMatchObject({ bad: true });
    expect(read("parity", snap({ unread: ["parity"] }))).toBeNull();
  });

  // A review of #1133: a parity warning from before the parity disk went
  // held for good.
  it("drops a parity warning quietly once there's no parity disk", () => {
    const key = healthKey("tower", "parity", "parity");
    const prev = new Map<string, HealthState>([[key, { warned: true, streak: 2, text: "the last parity check or sync found 5 errors" }]]);
    const reading = read("parity", snap({ parity: { ...snap().parity, errors: 5 } }))!;
    expect(reading.items.size).toBe(0);
    const { next, events } = evaluateHealth(prev, [{ integration: "tower", condition: "parity", reading }], 2);
    expect(next.has(key)).toBe(false);
    expect(events).toEqual([]);
  });

  // #1133's review: one that stops being listed may be pulled, renamed or
  // taken out on purpose, and there's no telling which. A pulled one
  // reaches you as Unraid's own alert, through the notification condition.
  it("drops a disk's warning quietly once Unraid stops listing it", () => {
    const key = (item: string) => healthKey("tower", "disk", item);
    const prev = new Map<string, HealthState>([
      [key("disk3"), { warned: true, streak: 2, text: "disk 3 is disabled" }],
      [key("disk1"), { warned: false, streak: 1, text: "disk 1 has 2 errors" }],
    ]);
    const reading = read("disk", snap({ disks: [d("disk2", "Disk 2")] }))!;
    expect(reading.gone).toBeNull();
    const { next, events } = evaluateHealth(prev, [{ integration: "tower", condition: "disk", reading }], 2);
    expect([...next.keys()]).toEqual([]);
    expect(events).toEqual([]);
  });

  it("reads the disk lists that came back, and keeps the disks of one that didn't as they were", () => {
    const parity = d("parity", "Parity", { kind: "parity" });
    const key = (item: string) => healthKey("tower", "disk", item);
    const prev = new Map<string, HealthState>([
      [key("parity"), { warned: true, streak: 2, text: "parity is disabled" }],
      [key("disk3"), { warned: true, streak: 2, text: "disk 3 is disabled" }],
      [key("cache2"), { warned: true, streak: 2, text: "cache 2 has 4 errors" }],
    ]);
    // The data disks' list didn't come back: disk 3 stands; the parity
    // disk is read, fine again; cache 2 is no longer listed, and goes.
    const reading = read("disk", snap({ disks: [parity], unread: ["disks:data"] }))!;
    const { next, events } = evaluateHealth(prev, [{ integration: "tower", condition: "disk", reading }], 2);
    expect([...next.keys()]).toEqual([key("disk3")]);
    expect(events.map((e) => `${e.type}: ${e.detail}`)).toEqual(["cleared: parity is back to normal"]);
    // None came back: no reading.
    const none = snap({ unread: ["disks:parity", "disks:data", "disks:cache"] });
    expect(read("disk", none)).toBeNull();
    expect(read("parity", none)).toBeNull();
    // The parity disks' list alone: no parity reading, as whether there's
    // one isn't known; the data disks' alone leaves parity read.
    expect(read("parity", snap({ disks: [d("disk1", "Disk 1")], unread: ["disks:parity"] }))).toBeNull();
    expect(read("parity", snap({ disks: [parity], unread: ["disks:data"] }))?.items.has("parity")).toBe(true);
  });

  // As many disks as a snapshot keeps: a pool's device past them may only
  // have been crowded out, so it keeps its state.
  it("keeps a pool device's warning when the snapshot holds as many disks as it keeps", () => {
    const pools = Array.from({ length: 64 }, (_, i) => d(`pool${String.fromCharCode(97 + (i % 26))}${i + 1}`, `Pool ${i + 1}`, { kind: "cache" }));
    const reading = read("disk", snap({ disks: pools }))!;
    expect(reading.unread?.("zpool")).toBe(true);
    expect(reading.unread?.("disk3")).toBe(false);
    expect(read("disk", snap({ disks: pools.slice(1) }))?.unread?.("zpool")).toBe(false);
  });

  it("reads the unread notifications by their ids, one archived as over", () => {
    const n = (id: string, level: UnraidNotice["level"], message: string): UnraidNotice => ({ id, level, title: "", message, description: "", at: null });
    const r = read("notification", snap({ notifications: { unread: { alert: 1, warning: 1, info: 0, total: 2 }, notices: [n("a", "alert", "Disk 4 has read errors"), n("b", "warning", "Disk 2 is hot (51 C)")], complete: true } }));
    expect(items(r)).toEqual({ a: { bad: true, text: "Disk 4 has read errors" }, b: { bad: true, text: "Disk 2 is hot (51 C)" } });
    expect(r?.gone?.("Disk 2 is hot (51 C)")).toBe("archived in Unraid: Disk 2 is hot (51 C)");
    expect(r?.unread).toBeUndefined();
    // Past the latest it lists, one not listed isn't over.
    expect(read("notification", snap({ notifications: { ...snap().notifications, complete: false } }))?.unread?.("a")).toBe(true);
    expect(read("notification", snap({ unread: ["notifications"] }))).toBeNull();
  });

  it("reads the containers as a Docker host's", () => {
    const c = (name: string, health: UnraidContainer["health"], exitCode?: number): UnraidContainer => ({
      id: name,
      name,
      image: "",
      state: health === "ok" || health === "unhealthy" ? "running" : "exited",
      status: "",
      autoStart: true,
      updateAvailable: false,
      health,
      ...(exitCode === undefined ? {} : { exitCode }),
    });
    const s = snap({ containers: [c("web", "ok"), c("db", "stopped", 137), c("job", "other", 0)], containerTotals: { running: 1, paused: 0, stopped: 2, unhealthy: 0, total: 3 } });
    expect(items(read("container", s, { integration: { type: "unraid" }, known: () => true }))).toEqual({
      web: { bad: false, text: "container web is running normally again", fact: { label: "web", value: "Running" } },
      db: { bad: true, text: "container db stopped (exit code 137)", fact: { label: "db", value: "Stopped (exit code 137)" } },
      job: "hold",
    });
    expect(read("container", snap({ unread: ["containers"] }))).toBeNull();
  });

  // #1482: it turned the card red, and none of its alerts was about one.
  it("reads the VMs that crashed, and nothing while they can't be read", () => {
    const r = read("vm", snap({ crashed: ["Ubuntu", "Home"] }));
    expect(items(r)).toEqual({
      Ubuntu: { bad: true, text: "the VM Ubuntu crashed", fact: { label: "Ubuntu", value: "Crashed" } },
      Home: { bad: true, text: "the VM Home crashed", fact: { label: "Home", value: "Crashed" } },
    });
    expect(r?.gone?.("the VM Ubuntu crashed", "Ubuntu")).toBe("the VM Ubuntu is no longer crashed");
    expect(read("vm", snap({ crashed: [] }))?.items.size).toBe(0);
    // As with the VM Manager off: a warning on one stands.
    expect(read("vm", snap())).toBeNull();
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
      expect(r?.gone?.("All indexers are unavailable")).toBe("resolved: “All indexers are unavailable”");
      expect(CONDITION_READERS[type]!.health(snap({ unread: ["health"] }))).toBeNull();
    }
  });

  it("reads qBittorrent's stalled downloads, waiting the integration's own time", () => {
    const snap = (stalled: QbittorrentSnapshot["stalled"], count = stalled.length): QbittorrentSnapshot => ({
      downSpeed: 0,
      upSpeed: 0,
      counts: { total: 9, downloading: count, seeding: 0, paused: 0, errored: 0, stalled: count, active: 0 },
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
      counts: { total: 9, downloading: 0, seeding: 0, paused: 0, errored: count, stalled: 0, active: 0 },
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
          { name: "web", status: "Up 3 hours", health: "ok" },
          { name: "api", status: "Up 3 hours (unhealthy)", health: "unhealthy" },
          { name: "db", status: "Exited (137) 4 minutes ago", health: "stopped", exitCode: 137 },
          { name: "old-job", status: "", health: "stopped" },
          { name: "again", status: "Restarting (1) 1 second ago", health: "other" },
          { name: "looping", status: "Restarting (1) 12 seconds ago", health: "restarting", exitCode: 1 },
          { name: "backup", status: "Exited (0) 2 hours ago", health: "other", exitCode: 0 },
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
      // Restarted this once.
      "1/again": "hold",
      // And over and over (#1528), whether or not it was ever seen running.
      "1/looping": { bad: true, text: "container looping keeps restarting (exit code 1)", fact: { label: "looping", value: "Keeps restarting (exit code 1)" } },
      // A job that finished is neither a problem nor a recovery.
      "1/backup": "hold",
    });
    expect(r?.gone).toBeNull();

    // With several environments each says where, and one that couldn't be
    // listed is unread: its containers aren't gone.
    const two: PortainerSnapshot = { endpoints: [endpoint(1, "local"), endpoint(2, "nas")], totals };
    const partial = read(two, ctx({ detail: lists([[1, [{ name: "api", status: "Up 3 hours (unhealthy)", health: "unhealthy" }]], [2, null]]) }));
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
describe("the conditions of the ones that had none (#1443)", () => {
  const items = (r: ConditionReading | null) => Object.fromEntries(r?.items ?? []);
  const ctx = (type: ReaderContext["integration"]["type"], over: Partial<ReaderContext> = {}): ReaderContext => ({ integration: { type }, known: () => true, ...over });
  const NOW = Date.UTC(2027, 0, 10);
  const DAY = 86_400_000;

  it("reads AdGuard's protection, giving a pause time to end", () => {
    const read = CONDITION_READERS.adguard!.protection;
    const snap = (protectionEnabled: boolean) => ({ protectionEnabled }) as AdguardSnapshot;
    expect(items(read(snap(false), ctx("adguard")))).toMatchObject({ protection: { bad: true, text: "protection is off, so nothing is being blocked" } });
    expect(items(read(snap(true), ctx("adguard")))).toMatchObject({ protection: { bad: false, text: "protection is on again" } });
    expect(read(snap(false), ctx("adguard"))?.holdMs).toBe(10 * 60_000);
    expect(read(snap(false), ctx("adguard", { integration: { type: "adguard", alertAfter: { protection: 60 } } }))?.holdMs).toBe(60 * 60_000);
  });

  it("reads NPM's certificates near their end or past it, and none when they couldn't be read", () => {
    const read = CONDITION_READERS.npm!.certificate;
    const snap = (ends?: Record<string, number>) =>
      ({ ...(ends ? { certificateEnds: Object.entries(ends).map(([name, days], id) => ({ id, name, expiresAt: NOW + days * DAY })) } : {}) }) as NpmSnapshot;
    const r = read(snap({ "a.lan": 60, "b.lan": 14, "c.lan": 1.5, "d.lan": 0.2, "e.lan": -3 }), ctx("npm", { now: NOW }));
    expect(items(r)).toMatchObject({
      0: { bad: false, text: "the certificate for a.lan is renewed" },
      1: { bad: true, text: "the certificate for b.lan expires in 14 days", level: 1 },
      2: { bad: true, text: "the certificate for c.lan expires in 1 day" },
      3: { bad: true, text: "the certificate for d.lan expires within a day" },
      4: { bad: true, text: "the certificate for e.lan has expired", level: 2, rank: 0 },
    });
    // One deleted in NPM says nothing.
    expect(r?.gone).toBeNull();
    expect(read(snap(), ctx("npm", { now: NOW }))).toBeNull();
  });

  it("reads Plex's update, once for each version, and none when it couldn't ask", () => {
    const read = CONDITION_READERS.plex!.update;
    const snap = { version: "1.41.3" } as PlexSnapshot;
    expect(items(read(snap, ctx("plex", { detail: { latest: "1.41.4" } })))).toMatchObject({ update: { bad: true, text: "version 1.41.4 is out, and it runs 1.41.3", which: ["1.41.4"] } });
    expect(items(read(snap, ctx("plex", { detail: { latest: null } })))).toMatchObject({ update: { bad: false, text: "it's up to date, on version 1.41.3" } });
    expect(read(snap, ctx("plex", { detail: null }))).toBeNull();
    expect(read(snap, ctx("plex"))).toBeNull();
  });

  it("reads how Jellyfin's scheduled tasks last ended, one cut short as neither", () => {
    const read = CONDITION_READERS.jellyfin!.task;
    const tasks = mapJellyfinTaskEnds([
      { Id: "scan", Name: "Scan Media Library", IsHidden: false, LastExecutionResult: { Status: "Completed" } },
      { Id: "chapters", Name: "Extract Chapter Images", IsHidden: false, LastExecutionResult: { Status: "Failed", ErrorMessage: "ffmpeg exited with code 1" } },
      { Id: "backup", Name: "Back up", LastExecutionResult: { Status: "Aborted" } },
      { Id: "new", Name: "Never ran", LastExecutionResult: null },
      { Id: "hidden", Name: "Hidden", IsHidden: true, LastExecutionResult: { Status: "Failed" } },
    ]);
    const r = read({} as JellyfinSnapshot, ctx("jellyfin", { detail: tasks }));
    expect(items(r)).toEqual({
      scan: { bad: false, text: "the task Scan Media Library finished without errors", fact: { label: "Scan Media Library", value: "Finished" } },
      chapters: {
        bad: true,
        text: "the task Extract Chapter Images failed (“ffmpeg exited with code 1”)",
        fact: { label: "Extract Chapter Images", value: "ffmpeg exited with code 1" },
        warn: true,
      },
      backup: "hold",
      new: "hold",
    });
    expect(read({} as JellyfinSnapshot, ctx("jellyfin", { detail: null }))).toBeNull();
    // Something else at its address is no reading of its tasks.
    expect(() => mapJellyfinTaskEnds({ error: "not found" })).toThrow();
  });

  it("reads Seerr's requests waiting over the number the admin sets", () => {
    const read = CONDITION_READERS.seerr!.waiting;
    const at = (pending: number, over?: number) =>
      items(read({ pending } as SeerrSnapshot, ctx("seerr", { integration: { type: "seerr", ...(over === undefined ? {} : { alertOver: { waiting: over } }) } }))).waiting;
    expect(at(6)).toMatchObject({ bad: true, text: "6 requests are waiting for approval" });
    expect(at(5)).toMatchObject({ bad: false, text: "only 5 requests are waiting for approval" });
    expect(at(0)).toMatchObject({ bad: false, text: "no requests are waiting for approval" });
    expect(at(1, 0)).toMatchObject({ bad: true, text: "1 request is waiting for approval" });
    expect(at(12, 20)).toMatchObject({ bad: false });
  });

  it("reads UniFi's internet, one that was never up as no news", () => {
    const read = CONDITION_READERS.unifi!.internet;
    const snap = (up: boolean) => ({ internet: { up } }) as UnifiSnapshot;
    expect(items(read(snap(false), ctx("unifi")))).toMatchObject({ internet: { bad: true, text: "the internet is down" } });
    expect(items(read(snap(true), ctx("unifi")))).toMatchObject({ internet: { bad: false, text: "the internet is back" } });
    expect(items(read(snap(false), ctx("unifi", { known: () => false })))).toEqual({});
  });
});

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
        // So one kept for a channel goes once all of them have cleared (#875).
        covers: ["net|device|ap1", "net|device|ap2", "net|device|ap3"],
      },
    ]);
  });

  // #1133's try-out: "archived in Unraid:" said before each of them.
  it("says once what each clearing opens with, where its reading gives it", () => {
    const lead = "archived in Unraid: ";
    const cleared = (item: string) => ev(item, { type: "cleared", detail: `${lead}${item} is hot`, lead });
    expect(mergeEvents([cleared("Disk 2"), cleared("Disk 3")])).toEqual([
      expect.objectContaining({
        detail: "archived in Unraid: Disk 2 is hot; Disk 3 is hot",
        headline: "archived in Unraid: Disk 2 is hot and 1 more",
        facts: [{ label: "Cleared", value: "Disk 2 is hot\nDisk 3 is hot" }],
      }),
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
    expect(many.facts?.at(-1)).toEqual({ label: "Not listed", value: "3 more" });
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
    expect((await sent()).map((a) => [a.event.type, a.event.detail])).toEqual([["cleared", "resolved: “Disk sda is failing”"]]);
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

  describe("the ones that had none (#1443)", () => {
    const DAY = 86_400_000;
    const NOW = Date.UTC(2027, 0, 10);

    it("warns of a certificate near its end, again once it has expired, and clears it renewed", async () => {
      const npm = config([{ id: "npm", type: "npm", url: "http://npm.lan:81", username: "a@b.c", password: "p", alertOn: ["certificate"] }], 1);
      const look = (now: number, expiresAt: number) =>
        checkIntegrationAlerts(npm, [entry("npm", "npm", now, { certificateEnds: [{ id: 7, name: "photos.lan", expiresAt }] } as NpmSnapshot)], now);
      const end = NOW + 20 * DAY;
      await look(NOW, end);
      expect(await sent()).toEqual([]);
      await look(NOW + 7 * DAY, end);
      expect(await sent()).toEqual(["warning: the certificate for photos.lan expires in 13 days"]);
      await look(NOW + 12 * DAY, end);
      expect(await sent()).toEqual([]);
      await look(NOW + 21 * DAY, end);
      expect(await sent()).toEqual(["warning: the certificate for photos.lan has expired"]);
      await look(NOW + 22 * DAY, end + 90 * DAY);
      expect(await sent()).toEqual(["cleared: the certificate for photos.lan is renewed"]);
    });

    it("tells of each Plex update once, asking for it every few minutes at most", async () => {
      const plex = config([{ id: "plex", type: "plex", url: "http://plex.lan:32400", apiKey: "t", alertOn: ["update"] }], 1);
      const look = (at: number) => checkIntegrationAlerts(plex, [entry("plex", "plex", at, { version: "1.41.3" } as PlexSnapshot)]);
      vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
      try {
        vi.mocked(getPlexUpdate).mockClear().mockResolvedValue("1.41.4");
        await look(1);
        await look(2);
        expect(getPlexUpdate).toHaveBeenCalledTimes(1);
        expect(await sent()).toEqual(["warning: version 1.41.4 is out, and it runs 1.41.3"]);
        // A newer one, before the first was installed.
        vi.setSystemTime(NOW + 6 * 60_000);
        vi.mocked(getPlexUpdate).mockResolvedValue("1.41.5");
        await look(3);
        expect(await sent()).toEqual(["warning: version 1.41.5 is out, and it runs 1.41.3"]);
        // Plex turning the question down says nothing either way.
        vi.setSystemTime(NOW + 12 * 60_000);
        vi.mocked(getPlexUpdate).mockRejectedValueOnce(new Error("HTTP 403"));
        await look(4);
        expect(await sent()).toEqual([]);
        vi.mocked(getPlexUpdate).mockResolvedValue(null);
        await look(5);
        expect(await sent()).toEqual(["cleared: it's up to date, on version 1.41.3"]);
      } finally {
        vi.useRealTimers();
        vi.mocked(getPlexUpdate).mockReset().mockResolvedValue(null);
      }
    });

    it("sends Jellyfin's failed tasks in one message, and each that finishes later", async () => {
      const jelly = config([{ id: "jf", type: "jellyfin", url: "http://jf.lan:8096", apiKey: "k", alertOn: ["task"] }], 1);
      const task = (id: string, ok: boolean): JellyfinTaskEnd => ({ id, name: id, ok, error: "" });
      const look = (at: number) => checkIntegrationAlerts(jelly, [entry("jf", "jellyfin", at, {} as JellyfinSnapshot)]);
      vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
      try {
        vi.mocked(getJellyfinTaskEnds).mockResolvedValue([task("Scan", false), task("Chapters", false)]);
        await look(1);
        expect(await sent()).toEqual(["warning: 2 tasks failed: Scan; Chapters"]);
        vi.setSystemTime(NOW + 6 * 60_000);
        vi.mocked(getJellyfinTaskEnds).mockResolvedValue([task("Scan", true), task("Chapters", false)]);
        await look(2);
        expect(await sent()).toEqual(["cleared: the task Scan finished without errors"]);
      } finally {
        vi.useRealTimers();
        vi.mocked(getJellyfinTaskEnds).mockReset().mockResolvedValue([]);
      }
    });

    // The page a warning led to said "Live", in green.
    it("says on an integration's own page what its alerts that are on say of it now", async () => {
      const [on, off] = [["on"], []].map(([is]) => (type: "npm" | "plex" | "jellyfin" | "seerr" | "unifi", condition: string) =>
        config([{ id: type, type, url: "http://x.lan", alertOn: is ? [condition] : [] }], 1).integrations[0]
      );
      const says = async (i: unknown, data: object) => (await alertsStanding(i as Parameters<typeof alertsStanding>[0], data as never, NOW)).map((s) => `${s.warn ? "amber" : "red"}: ${s.text}`);
      const jellyfin = { failedTasks: [{ name: "Scan Media Library", error: "Disk full" }, { name: "Clean Cache", error: "" }] };
      expect(await says(on("jellyfin", "task"), jellyfin)).toEqual(["amber: The task Scan Media Library failed (“Disk full”)", "amber: The task Clean Cache failed"]);
      expect(await says(off("jellyfin", "task"), jellyfin)).toEqual([]);
      expect(await says(on("seerr", "waiting"), { pending: 23 })).toEqual(["amber: 23 requests are waiting for approval"]);
      // Not over the number its admin set.
      expect(await says(on("seerr", "waiting"), { pending: 5 })).toEqual([]);
      expect(await says(on("plex", "update"), { version: "1.41.3", latest: "1.41.4", updateAvailable: true })).toEqual(["amber: Version 1.41.4 is out, and it runs 1.41.3"]);
      expect(await says(on("plex", "update"), { version: "1.41.3", latest: null, updateAvailable: false })).toEqual([]);
      // The one that has expired first.
      const ends = [{ id: 1, name: "a.lan", expiresAt: NOW + 3 * DAY }, { id: 2, name: "b.lan", expiresAt: NOW - DAY }];
      expect(await says(on("npm", "certificate"), { certificateEnds: ends })).toEqual(["red: The certificate for b.lan has expired", "amber: The certificate for a.lan expires in 3 days"]);
      // Never seen online by the alert, one that's offline is no news here either.
      const unifi = config([{ id: "unifi", type: "unifi", url: "http://x.lan", alertOn: ["device"] }], 1);
      const site = (up: boolean) => ({ devices: { online: up ? 1 : 0, total: 1 }, deviceStates: [{ id: "ap", name: "Attic", up }] });
      expect(await says(unifi.integrations[0], site(false))).toEqual([]);
      await checkIntegrationAlerts(unifi, [entry("unifi", "unifi", 1, site(true) as unknown as UnifiSnapshot)]);
      expect(await says(unifi.integrations[0], site(false))).toEqual(["red: Attic is offline"]);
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
    const ok = (name: string, status = "Up 3 hours"): ContainerState => ({ name, status, health: "ok" });
    const stopped = (name: string): ContainerState => ({ name, status: "", health: "stopped" });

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

    // #1528.
    it("reads the list each minute while one keeps restarting, until it's well", async () => {
      const looping = (status: string): ContainerState => ({ name: "db", status, health: "restarting", exitCode: 1 });
      const between = [{ ...endpoint(1, "local", 1, 0), total: 2, restarting: 1 }];
      serve({ 1: [ok("web"), looping("Restarting (1) 40 seconds ago")] });
      await checkIntegrationAlerts(ptr, [snap(1, between)]);
      expect(await sent()).toEqual([]);
      await checkIntegrationAlerts(ptr, [snap(2, between)]);
      expect(listContainerStates).toHaveBeenCalledTimes(2);
      expect(await sent()).toEqual(["warning: container db keeps restarting (exit code 1)"]);
      // Up for a moment, which is how each restart begins, and then for good.
      serve({ 1: [ok("web"), ok("db", "Up 4 seconds")] });
      await checkIntegrationAlerts(ptr, [snap(3, between)]);
      expect(await sent()).toEqual([]);
      serve({ 1: [ok("web"), ok("db", "Up About a minute")] });
      await checkIntegrationAlerts(ptr, [snap(4, between)]);
      expect(await sent()).toEqual(["cleared: container db is running normally again"]);
      await checkIntegrationAlerts(ptr, [snap(5, between)]);
      expect(listContainerStates).toHaveBeenCalledTimes(4);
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

  // #1162: autobrr restarted, and its IRC network was still rejoining when
  // it was read: "1 IRC network is down", then "resolved".
  describe("a lighter integration's passing state (#1162)", () => {
    const row = (over: Record<string, unknown> = {}) => config([{ id: "irc", type: "autobrr", url: "http://autobrr.lan", apiKey: "k", alertOn: ["health"], ...over }]);
    const snap = (at: number, healthy: boolean[], errors = 0): MonitorEntry =>
      entry("irc", "autobrr", at, mapLiteSnapshot(LITE_CATALOG.autobrr, {
        irc: healthy.map((h, i) => ({ name: ["Alpha", "Beta"][i], enabled: true, healthy: h, connected: h })),
        activity: { daily: [{ push_approved_count: 1, push_error_count: errors }] },
        filters: [],
      }));
    const check = (minute: number, healthy: boolean[], cfg = row()) => checkIntegrationAlerts(cfg, [snap(minute * MIN + 1, healthy)], minute * MIN + 1);

    it("turns the card red at once, and alerts only on one that lasts", async () => {
      expect(tileContent(snap(1, [false]), 1, "admin").alert).toBe(true);
      await check(0, [false]);
      await check(1, [false]);
      await check(1.9, [true]);
      expect(await sent()).toEqual([]);
      await check(3, [false]);
      await check(4, [false]);
      expect(await sent()).toEqual([]);
      await check(5, [false]);
      expect(await sent()).toEqual(["warning: 1 IRC network is down: Alpha"]);
      await check(6, [true]);
      expect(await sent()).toEqual(["cleared: resolved: 1 IRC network was down: Alpha"]);
    });

    // Its looks are a minute apart, give or take: at two minutes it was as
    // often a moment under, and waited for a third.
    it("alerts at the look nearest to the time set", async () => {
      const at = (ms: number) => checkIntegrationAlerts(row(), [snap(ms, [false])], ms);
      for (const ms of [1, MIN + 40, 2 * MIN - 900]) await at(ms);
      expect(await sent()).toEqual(["warning: 1 IRC network is down: Alpha"]);
    });

    it("waits as long as the admin says", async () => {
      const slow = row({ alertAfter: { health: 10 } });
      for (const m of [0, 2, 9]) await check(m, [false], slow);
      expect(await sent()).toEqual([]);
      await check(10, [false], slow);
      expect(await sent()).toEqual(["warning: 1 IRC network is down: Alpha"]);
    });

    it("waits as long for a second one, and forgets one that passes", async () => {
      for (const m of [0, 1, 2]) await check(m, [false, true]);
      expect(await sent()).toEqual(["warning: 1 IRC network is down: Alpha"]);
      await check(3, [false, false]);
      await check(4, [false, true]);
      await check(5, [false, false]);
      await check(6, [false, false]);
      expect(await sent()).toEqual([]);
      // Across a restart, the time it has been two still counts.
      await restart();
      await check(7, [false, false]);
      expect(await sent()).toEqual(["warning: 2 IRC networks are down: Beta (new), Alpha"]);
      await check(8, [false, false]);
      expect(await sent()).toEqual([]);
    });

    it("sends a critical one at once, beside others that wait", async () => {
      const prom = config([{ id: "prom", type: "prometheus", url: "http://prom.lan", alertOn: ["health"] }]);
      const at = (minute: number) =>
        checkIntegrationAlerts(prom, [
          entry("prom", "prometheus", minute * MIN + 1, mapLiteSnapshot(LITE_CATALOG.prometheus, {
            targets: { data: { activeTargets: [{ health: "down" }] } },
            alerts: { data: { alerts: [{ state: "firing", labels: { severity: "critical" } }] } },
          })),
        ], minute * MIN + 1);
      await at(0);
      await at(1);
      expect(await sent()).toEqual(["warning: 1 critical alert is firing"]);
      await at(2);
      expect(await sent()).toEqual(["warning: 1 target is down"]);
    });

    // The review of #1162: down once, out of reach for half an hour, and down
    // once more as it came back was a problem that had lasted.
    it("doesn't count the time it couldn't be read", async () => {
      const unread = (m: number) => checkIntegrationAlerts(row(), [{ ...entry("irc", "autobrr", m * MIN + 1, null), error: "Timed out" } as MonitorEntry], m * MIN + 1);
      await check(0, [false]);
      for (const m of [1, 2, 15, 30]) await unread(m);
      await restart();
      await check(31, [false]);
      expect(await sent()).toEqual([]);
      await check(32, [false]);
      expect(await sent()).toEqual(["warning: 1 IRC network is down: Alpha"]);
      // A second one's wait the same, and what was told of stays told of.
      await check(33, [false, false]);
      for (const m of [34, 50]) await unread(m);
      await check(51, [false, false]);
      expect(await sent()).toEqual([]);
      await check(52, [false, false]);
      expect(await sent()).toEqual(["warning: 2 IRC networks are down: Beta (new), Alpha"]);
    });

    // The review of #1162: it went by how many. A was down and told of; B
    // went down and A came back; B stayed down ten hours, unsaid, and then
    // "resolved: 1 target is down: B" was the first word on it.
    describe("goes by which are down, not how many", () => {
      const prom = config([{ id: "prom", type: "prometheus", url: "http://prom.lan", alertOn: ["health"] }]);
      const targets = async (minute: number, ...down: string[]) => {
        const activeTargets = [{ health: "up", labels: { instance: "ok" } }, ...down.map((instance) => ({ health: "down", labels: { instance } }))];
        const data = mapLiteSnapshot(LITE_CATALOG.prometheus, { targets: { data: { activeTargets } }, alerts: { data: { alerts: [] } } });
        await checkIntegrationAlerts(prom, [entry("prom", "prometheus", minute * MIN + 1, data)], minute * MIN + 1);
        return sent();
      };
      const quiet = async (from: number, to: number, ...down: string[]) => {
        for (let m = from; m <= to; m++) expect(await targets(m, ...down), `minute ${m}`).toEqual([]);
      };

      it("tells of one that takes another's place", async () => {
        await quiet(0, 1, "a");
        expect(await targets(2, "a")).toEqual(["warning: 1 target is down: a"]);
        await quiet(3, 3, "a", "b");
        await quiet(4, 4, "b");
        expect(await targets(5, "b")).toEqual(["warning: 1 target is down: b"]);
        await quiet(6, 12, "b");
        await restart();
        await quiet(13, 14, "b");
        // Both were told of, so both are said to be over.
        expect(await targets(15)).toEqual(["cleared: resolved: 2 targets were down: b, a"]);
      });

      it("says at the end which were over before the last, and none that's down again with it", async () => {
        await quiet(0, 1, "a", "b", "c");
        expect(await targets(2, "a", "b", "c")).toEqual(["warning: 3 targets are down: a, b, c"]);
        await quiet(3, 4, "c");
        expect(await targets(5)).toEqual(["cleared: resolved: 3 targets were down: a, b, c"]);
        await quiet(6, 7, "a", "b");
        expect(await targets(8, "a", "b")).toEqual(["warning: 2 targets are down: a, b"]);
        await quiet(9, 9, "a");
        await quiet(10, 11, "a", "b");
        expect(await targets(12)).toEqual(["cleared: resolved: 2 targets were down: a, b"]);
      });

      it("waits for each on its own, so a round of restarts isn't one that lasts", async () => {
        await quiet(0, 0, "a");
        await quiet(1, 1, "b");
        await quiet(2, 2, "c");
        await quiet(3, 4, "d");
        expect(await targets(5, "d")).toEqual(["warning: 1 target is down: d"]);
      });

      it("doesn't tell again of one that comes and goes beside one that stays down", async () => {
        await quiet(0, 1, "a", "b");
        expect(await targets(2, "a", "b")).toEqual(["warning: 2 targets are down: a, b"]);
        await quiet(3, 4, "a");
        await quiet(5, 9, "a", "b");
        // Once they're all back, it's news again.
        expect(await targets(10)).toEqual(["cleared: resolved: 2 targets were down: a, b"]);
        await quiet(11, 12, "b");
        expect(await targets(13, "b")).toEqual(["warning: 1 target is down: b"]);
      });

      it("names the new one, among more than it names", async () => {
        await quiet(0, 1, "a", "b", "c", "d");
        expect(await targets(2, "a", "b", "c", "d")).toEqual(["warning: 4 targets are down: a, b, c and 1 more"]);
        await quiet(3, 4, "a", "b", "c", "d", "e");
        expect(await targets(5, "a", "b", "c", "d", "e")).toEqual(["warning: 5 targets are down: e (new), a, b and 2 more"]);
      });

      it("tells two of one name apart", async () => {
        await quiet(0, 1, "a");
        expect(await targets(2, "a")).toEqual(["warning: 1 target is down: a"]);
        await quiet(3, 4, "a", "a");
        expect(await targets(5, "a", "a")).toEqual(["warning: 2 targets are down: a (new), a"]);
      });

      it("goes by how many past two hundred, where which aren't kept", async () => {
        const many = Array.from({ length: 210 }, (_, i) => `n${i}`);
        await quiet(0, 1, "n0");
        expect(await targets(2, "n0")).toEqual(["warning: 1 target is down: n0"]);
        await quiet(3, 4, ...many);
        expect(await targets(5, ...many)).toEqual(["warning: 210 targets are down: n0, n1, n2 and 207 more"]);
        await quiet(6, 10, ...many.slice(0, 20));
      });

      // An *arr's check says which indexers it means, so its words change as
      // they come back.
      it("knows a health check by its source, whatever it says now", async () => {
        const row = config([{ id: "music", type: "lidarr", url: "http://lidarr.lan", apiKey: "k", alertOn: ["health"] }]);
        const at = (m: number, health: { source: string; message: string }[]) =>
          checkIntegrationAlerts(row, [entry("music", "lidarr", m * MIN + 1, mapLiteSnapshot(LITE_CATALOG.lidarr, { health: health.map((h) => ({ type: "error", ...h })) }))], m * MIN + 1);
        const indexers = (...names: string[]) => ({ source: "IndexerStatusCheck", message: `Unavailable: ${names.join(", ")}` });
        const root = { source: "RootFolderCheck", message: "Missing root folder" };
        for (const m of [0, 1, 2]) await at(m, [indexers("a", "b")]);
        expect(await sent()).toEqual(["warning: 1 health check is failing: Unavailable: a, b"]);
        for (const m of [3, 4, 5, 6]) await at(m, [indexers("a")]);
        expect(await sent()).toEqual([]);
        for (const m of [7, 8, 9]) await at(m, [indexers("a"), root]);
        expect((await sent()).join()).toMatch(/^warning: .*Missing root folder/);
        // Known by its source, it isn't named by it.
        await at(10, [root]);
        await at(11, []);
        expect(await sent()).toEqual(["cleared: resolved: 1 health check was failing: Missing root folder"]);
      });

      it("reads a problem saved before it went by which", () => {
        const down = (...names: string[]) => liteHealth({ fields: [], share: null, trouble: [{ rule: 0, text: `${names.length} down`, names: names.join(", "), found: names, level: names.length }] })!;
        const step = (state: HealthState, now: number, ...names: string[]) => {
          const reading = { ...down(...names), holdMs: 2 * MIN };
          return evaluateHealth(new Map([["p|health|rule-0", state]]), [{ integration: "p", condition: "health", reading }], 2, now);
        };
        const told: HealthState = { warned: true, streak: 2, text: "2 down: a, b", since: 0, peak: 2 };
        // Those there are now are taken for the ones it told of…
        const same = step(told, 10 * MIN, "a", "b");
        expect(same.events).toEqual([]);
        expect(step(same.next.get("p|health|rule-0")!, 30 * MIN, "a", "b").events).toEqual([]);
        // …unless there are more, whose wait goes on.
        expect(step({ ...told, grewSince: 9 * MIN }, 10 * MIN, "a", "b", "c").events).toEqual([]);
        expect(step({ ...told, grewSince: 7 * MIN }, 10 * MIN, "a", "b", "c").events.map((e) => e.detail)).toEqual(["3 down: a, b, c"]);
        // One still waiting for its first warning keeps its time.
        expect(step({ warned: false, streak: 1, text: "1 down: a", since: 0 }, 2 * MIN, "a").events).toHaveLength(1);
      });
    });

    it("alerts as soon as it's confirmed where nothing passes by itself", async () => {
      const drives = config([{ id: "smart", type: "scrutiny", url: "http://scrutiny.lan", alertOn: ["health"] }]);
      const at = (n: number, name: string) =>
        checkIntegrationAlerts(drives, [entry("smart", "scrutiny", n, mapLiteSnapshot(LITE_CATALOG.scrutiny, { summary: { data: { summary: { a: { device: { device_status: 1, device_name: name } } } } } }))], n);
      await at(1, "sda");
      await at(2, "sda");
      expect(await sent()).toEqual(["warning: 1 drive is failing SMART checks: sda"]);
      // Another in its place is confirmed too.
      await at(3, "sdb");
      expect(await sent()).toEqual([]);
      await at(4, "sdb");
      expect(await sent()).toEqual(["warning: 1 drive is failing SMART checks: sdb"]);
    });
  });

  // #1415: an update waiting, told of once for each, on a switch of its own.
  it("alerts on a container's update, and again on one that's new", async () => {
    const wud = (...alertOn: string[]) => config([{ id: "wud", type: "wud", url: "http://wud.lan", alertOn }]);
    const at = (n: number, tags: Record<string, string | null>, site = wud("update")) =>
      checkIntegrationAlerts(
        site,
        [entry("wud", "wud", n, mapLiteSnapshot(LITE_CATALOG.wud, { app: {}, containers: Object.entries(tags).map(([name, tag]) => ({ name, displayName: name, updateAvailable: tag !== null, result: { tag }, updateKind: { remoteValue: tag } })) }))],
        n
      );
    for (const n of [1, 2, 3]) await at(n, { jellyfin: "10.11.2", mealie: null });
    expect(await sent()).toEqual(["warning: 1 container has an update: jellyfin 10.11.2"]);
    // Another container's, then a newer one for the first.
    for (const n of [4, 5, 6]) await at(n, { jellyfin: "10.11.2", mealie: "3.1.0" });
    expect(await sent()).toEqual(["warning: 2 containers have an update: mealie 3.1.0 (new), jellyfin 10.11.2"]);
    for (const n of [7, 8, 9]) await at(n, { jellyfin: "10.11.3", mealie: "3.1.0" });
    expect(await sent()).toEqual(["warning: 2 containers have an update: jellyfin 10.11.3 (new), mealie 3.1.0"]);
    // One updated is no news while another waits.
    for (const n of [10, 11]) await at(n, { jellyfin: null, mealie: "3.1.0" });
    expect(await sent()).toEqual([]);
    for (const n of [12, 13]) await at(n, { jellyfin: null, mealie: null });
    expect(await sent()).toEqual(["cleared: every container is up to date"]);
    // Its try-out: from 4 to 123 at once, it named three of the 4.
    const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`app-${i}`, `1.${i}`]));
    for (const n of [20, 21]) await at(n, many(4));
    expect(await sent()).toEqual(["warning: 4 containers have an update: app-0 1.0, app-1 1.1, app-2 1.2 and 1 more"]);
    for (const n of [22, 23]) await at(n, many(123));
    expect(await sent()).toEqual(["warning: 123 containers have an update: app-4 1.4 (new), app-5 1.5 (new), app-6 1.6 (new) and 120 more"]);
    for (const n of [24, 25]) await at(n, {});
    expect(await sent()).toEqual(["cleared: every container is up to date"]);
    // The switch about its problems says nothing of an update.
    for (const n of [34, 35, 36]) await at(n, { jellyfin: "10.11.4" }, wud("health"));
    expect(await sent()).toEqual([]);
  });

  // #1419: a power cut waited for a second reading, and quiet hours held it.
  describe("a power cut, by a UPS", () => {
    const site = config([{ id: "ups", type: "peanut", url: "http://peanut.lan", alertOn: ["health"] }]);
    type Ups = { status: string; charge?: number; left?: number };
    const at = (n: number, all: Record<string, Ups>) =>
      checkIntegrationAlerts(
        site,
        [entry("ups", "peanut", n * MIN + 1, mapLiteSnapshot(LITE_CATALOG.peanut, { devices: Object.entries(all).map(([id, u]) => ({ "peanut.device_id": id, "ups.status": u.status, "battery.charge": u.charge, "battery.runtime": u.left })) }))],
        n * MIN + 1
      );
    const events = async () => {
      const { dispatchAlerts } = await import("./alerts");
      const all = vi.mocked(dispatchAlerts).mock.calls.flatMap((c) => c[1].map((a) => a.event));
      vi.mocked(dispatchAlerts).mockClear();
      return all;
    };

    it("goes out at the first reading that has it, as an outage to quiet hours, and so does its end", async () => {
      await at(0, { ups: { status: "OL" } });
      expect(await events()).toEqual([]);
      await at(1, { ups: { status: "OB DISCHRG" } });
      expect(await events()).toMatchObject([{ type: "warning", quiet: "outages" }]);
      await at(2, { ups: { status: "OB DISCHRG LB" } });
      expect(await events()).toMatchObject([{ type: "warning", quiet: "outages" }]);
      await restart();
      await at(3, { ups: { status: "OL CHRG" } });
      expect(await events()).toMatchObject([{ type: "cleared", quiet: "outages" }]);
    });

    // #1503: the computer that runs Network UPS Tools shuts down in a cut.
    it("isn't said to be over because PeaNUT can't reach the UPS server any more", async () => {
      const read = (n: number, replies: Record<string, unknown>) => checkIntegrationAlerts(site, [entry("ups", "peanut", n * MIN + 1, mapLiteSnapshot(LITE_CATALOG.peanut, replies))], n * MIN + 1);
      await at(0, { ups: { status: "OL" } });
      await at(1, { ups: { status: "OB DISCHRG" } });
      expect(await events()).toMatchObject([{ type: "warning", quiet: "outages" }]);
      const out = { info: { version: "6.5.0" }, "devices.out": 1 };
      for (const n of [2, 3]) await read(n, out);
      for (const n of [4, 5]) await read(n, out);
      expect((await events()).map((e) => [e.type, e.detail])).toEqual([["warning", "PeaNUT can't reach your UPS server"]]);
      await at(6, { ups: { status: "OL CHRG" } });
      const over = await events();
      expect(over.every((e) => e.type === "cleared")).toBe(true);
      expect(over.map((e) => e.detail).join(" ")).toMatch(/ups was on battery/);
    });

    it("leaves the others to a second reading, the time set and quiet hours, in a message of their own", async () => {
      const old = { office: { status: "OL RB" }, rack: { status: "OL" } };
      await at(0, old);
      await at(1, old);
      expect(await events()).toEqual([]);
      await at(2, { ...old, rack: { status: "OB" } });
      const said = await events();
      expect(said).toHaveLength(2);
      expect(said.map((e) => [e.detail?.includes("on battery"), e.quiet])).toEqual(expect.arrayContaining([[true, "outages"], [false, undefined]]));
      await at(3, { office: { status: "OL" }, rack: { status: "OL" } });
      expect((await events()).map((e) => [e.type, e.quiet])).toEqual(expect.arrayContaining([["cleared", "outages"], ["cleared", undefined]]));
    });

    it("says which one, how full it is and how long is left, as far as it says", async () => {
      const said = async (n: number, all: Record<string, Ups>) => {
        await at(n, all);
        return (await events()).map((e) => [e.as, e.detail]);
      };
      const cut = { status: "OB DISCHRG", charge: 62, left: 870 };
      expect(await said(1, { ups: cut })).toEqual([["On battery power", "ups is on battery: 62% full, about 14 minutes left"]]);
      expect(await said(2, { ups: { ...cut, charge: 60 } })).toEqual([]);
      expect(await said(3, { ups: { status: "OB DISCHRG LB", charge: 8.4, left: 59 } })).toEqual([["Battery nearly empty", "ups is nearly empty: 8% full, less than a minute left"]]);
      // What it said then isn't so any more.
      expect(await said(4, { ups: { status: "OL CHRG LB", charge: 9 } })).toEqual([[undefined, "resolved: ups was on battery, though ups is nearly empty"]]);
      expect(await said(5, { ups: { status: "OL CHRG", charge: 40 } })).toEqual([[undefined, "resolved: ups was nearly empty"]]);
      // Both at once: how it is, once.
      expect(await said(6, { ups: { status: "OB LB", charge: 5, left: 60 } })).toEqual([["On battery power", "ups is on battery and nearly empty: 5% full, about 1 minute left"]]);
      expect(await said(7, { ups: { status: "OL", charge: 100 } })).toEqual([[undefined, "resolved: ups was on battery and nearly empty"]]);
      expect(await said(8, { ups: { status: "OB", left: 4_800 } })).toEqual([["On battery power", "ups is on battery: about 1 hour 20 minutes left"]]);
      expect(await said(9, { ups: { status: "OL" } })).toHaveLength(1);
      expect(await said(10, { ups: { status: "OB", charge: 100, left: 3_600 } })).toEqual([["On battery power", "ups is on battery: 100% full, about 1 hour left"]]);
      expect(await said(11, { ups: { status: "OL" } })).toHaveLength(1);
      expect(await said(12, { ups: { status: "OB" } })).toEqual([["On battery power", "ups is on battery"]]);
    });

    // Its second try-out: "Ups is on battery and 1 more", of someone's only UPS,
    // which the title of its clearing said too.
    it("says both of one UPS in one sentence, under its name as it's written", async () => {
      const { alertSheet } = await import("./alerts");
      const heads = async (n: number, all: Record<string, Ups>) => {
        await at(n, all);
        return (await events()).map((e) => [alertSheet(e, { name: "PeaNUT", url: "" }).headline, e.facts]);
      };
      const low = { status: "OB LB", charge: 5, left: 200 };
      expect(await heads(1, { ups: low, rack: { status: "OL" } })).toEqual([["ups is on battery and nearly empty: 5% full, about 3 minutes left", undefined]]);
      expect(await heads(2, { ups: { status: "OL" }, rack: { status: "OL" } })).toEqual([["Resolved: ups was on battery and nearly empty", undefined]]);
      expect(await heads(3, { ups: { status: "OB" }, rack: { status: "OL" } })).toEqual([["ups is on battery", undefined]]);
    });

    // Its try-out: "Resolved: 1 UPS was on battery: rack, and ups before it and
    // 1 more".
    it("says it of each of several, and which were over in the end", async () => {
      const said = async (n: number, all: Record<string, Ups>) => {
        await at(n, all);
        return (await events()).map((e) => [e.detail, e.headline]);
      };
      const on = { status: "OL", charge: 100, left: 3_000 };
      const off = { status: "OB", charge: 62, left: 870 };
      expect(await said(1, { ups: off, rack: on })).toEqual([["ups is on battery: 62% full, about 14 minutes left", undefined]]);
      expect(await said(2, { ups: off, rack: { status: "OB", charge: 100 } })).toEqual([["2 UPSes are on battery: rack (new, 100% full); ups (62% full, about 14 minutes left)", undefined]]);
      await said(3, { ups: on, rack: { status: "OB LB", charge: 5 } });
      expect(await said(4, { ups: on, rack: on })).toEqual([
        ["resolved: 2 UPSes were on battery: ups, rack; rack was nearly empty", "resolved: 2 UPSes were on battery: ups, rack; and 1 other problem"],
      ]);
    });
  });

  // #1419: a document's file name can say what's in it.
  it("says how many of Paperless-ngx's imports failed, and never which", async () => {
    const site = config([{ id: "papers", type: "paperless", url: "http://papers.lan", alertOn: ["health"] }]);
    const at = (n: number, ...failed: string[]) =>
      checkIntegrationAlerts(
        site,
        [entry("papers", "paperless", n, mapLiteSnapshot(LITE_CATALOG.paperless, { statistics: { documents_total: 9 }, failed: { results: failed.map((name) => ({ task_id: `id-${name}`, task_type: "consume_file", input_data: { filename: `${name}.pdf` } })) } }))],
        n
      );
    for (const n of [1, 2, 3]) await at(n, "results");
    expect(await sent()).toEqual(["warning: 1 import has failed"]);
    for (const n of [4, 5, 6]) await at(n, "results", "letter");
    expect(await sent()).toEqual(["warning: 2 imports have failed"]);
    for (const n of [7, 8, 9]) await at(n);
    expect(await sent()).toEqual(["cleared: resolved: 2 imports had failed"]);
  });

  // #1398: Sonarr's and Radarr's pages showed a failed download and a stuck
  // import, and nothing alerted on either.
  describe("Sonarr's and Radarr's stuck downloads (#1398)", () => {
    const tv = config([{ id: "tv", type: "sonarr", url: "http://sonarr.lan", apiKey: "k", alertOn: ["stuck"] }]);
    const MIN = 60_000;
    const snap = (at: number): MonitorEntry => entry<ArrSnapshot>("tv", "sonarr", at, { upcoming: [], recent: [], health: [] });
    const check = (minute: number) => checkIntegrationAlerts(tv, [snap(minute * MIN + 1)], minute * MIN + 1);
    const queue = (stuck: ArrStuckDownload[] | Error, complete = true) =>
      vi.mocked(getArrStuck).mockImplementation(async () => {
        if (stuck instanceof Error) throw stuck;
        return { stuck, complete };
      });
    const office: ArrStuckDownload = { key: "a", name: "The Office (US) S03E01", failed: false, state: "Import blocked", message: "Not an upgrade (HDTV-720p): kept" };
    const failed: ArrStuckDownload = { key: "b", name: "Severance S02E03", failed: true, state: "Download failed" };

    it("warns once it has lasted, the failed first, and clears by name alone", async () => {
      queue([office, failed]);
      for (const m of [0, 1, 14]) await check(m);
      expect(await sent()).toEqual([]);
      await check(15);
      expect(await sent()).toEqual(["warning: 2 downloads are stuck: Severance S02E03; The Office (US) S03E01"]);
      expect(vi.mocked(getArrStuck).mock.lastCall).toEqual(["sonarr", expect.objectContaining({ url: "http://sonarr.lan", apiKey: "k" })]);
      queue([]);
      await check(16);
      expect(await sent()).toEqual(["cleared: The Office (US) S03E01; Severance S02E03 left the queue"]);
    });

    it("waits only while the queue is read", async () => {
      queue([failed]);
      for (const m of [0, 1]) await check(m);
      queue(new Error("Timed out"));
      for (const m of [2, 10, 20]) await check(m);
      queue([failed]);
      for (const m of [21, 33]) await check(m);
      expect(await sent()).toEqual([]);
      await check(34);
      expect(await sent()).toHaveLength(1);
    });

    it("says nothing of one put right in time, nor clears one it can't see", async () => {
      queue([failed]);
      await check(0);
      await check(10);
      queue([]);
      await check(11);
      queue([office]);
      for (const m of [12, 20, 27]) await check(m);
      expect(await sent()).toEqual(["warning: The Office (US) S03E01 is stuck: import blocked (“Not an upgrade (HDTV-720p): kept”)"]);
      // The queue can't be read: no news, and logged once.
      queue(new Error("Timed out"));
      await check(28);
      await check(29);
      expect(await sent()).toEqual([]);
      const { log } = await import("./log");
      expect(vi.mocked(log.warn).mock.calls.filter(([m]) => String(m).includes("can't read a download queue"))).toHaveLength(1);
      // Out of sight in a queue longer than what's read: dropped quietly.
      queue([], false);
      await check(30);
      expect(await sent()).toEqual([]);
    });

    // The name comes first, for a phone's lock screen, and never its reason
    // in the clearing.
    it("names one, what's wrong with it, and that it left", async () => {
      const said = async (d: ArrStuckDownload, from: number) => {
        queue([d]);
        await check(from);
        await check(from + 16);
        const warned = await sent();
        queue([]);
        await check(from + 17);
        return [...warned, ...(await sent())];
      };
      expect(await said({ ...failed, message: "qBittorrent is reporting an error" }, 0)).toEqual([
        "warning: Severance S02E03 failed to download (“qBittorrent is reporting an error”)",
        "cleared: Severance S02E03 left the queue",
      ]);
      expect(await said({ key: "p", name: "Severance S01 (9 episodes)", failed: false, state: "Import pending" }, 40)).toEqual([
        "warning: Severance S01 (9 episodes) is stuck: import pending",
        "cleared: Severance S01 (9 episodes) left the queue",
      ]);
      expect(await said({ key: "q", name: "Dune", failed: false }, 80)).toEqual(["warning: Dune is stuck", "cleared: Dune left the queue"]);
    });

    it("doesn't read the queue with the switch off", async () => {
      vi.mocked(getArrStuck).mockClear();
      const off = config([{ id: "tv", type: "sonarr", url: "http://sonarr.lan", apiKey: "k", alertOn: ["health"] }]);
      await checkIntegrationAlerts(off, [snap(1)], 1);
      expect(getArrStuck).not.toHaveBeenCalled();
    });
  });

  // #1133's try-out: notifications already unread when the switch went on
  // were never sent. Each is sent, whenever Unraid raised it: nothing goes
  // by its time, so one raised while CtrlCenter was down, or Unraid out of
  // reach, is sent at the next reading.
  describe("Unraid (#1133)", () => {
    const tower = config([{ id: "tower", type: "unraid", url: "http://tower.lan", apiKey: "k", alertOn: ["notification"] }]);
    const notice = (id: string, level: UnraidNotice["level"], message: string, at: number | null): UnraidNotice => ({ id, level, title: "", message, description: "", at });
    const snap = (at: number, notices: UnraidNotice[]): MonitorEntry =>
      entry<UnraidSnapshot>("tower", "unraid", at, {
        array: { state: "STARTED", started: true, size: null, used: null, free: null, usedRatio: null },
        disks: [],
        parity: { status: "COMPLETED", running: false, paused: false, operation: "check", progress: null, errors: 0, startedAt: null, duration: null, speed: null },
        containers: [],
        containerTotals: { running: 0, paused: 0, stopped: 0, unhealthy: 0, total: 0 },
        notifications: {
          unread: { alert: notices.filter((n) => n.level === "alert").length, warning: notices.filter((n) => n.level === "warning").length, info: 0, total: notices.length },
          notices,
          complete: true,
        },
      });
    const DAY = 86_400_000;
    const old = [
      notice("a1", "alert", "Disk 4 has read errors", Date.now() - 3 * DAY),
      notice("a2", "alert", "Disk 3 is disabled", Date.now() - DAY),
      notice("w1", "warning", "Disk 2 is hot (51 C)", Date.now() - 2 * 3_600_000),
      notice("w2", "warning", "Disk 2 is high on usage (91%)", null),
    ];

    it("sends what's already unread when the switch goes on, whenever Unraid raised it", async () => {
      await checkIntegrationAlerts(tower, [snap(1, old)]);
      expect(await sent()).toEqual([]);
      await checkIntegrationAlerts(tower, [snap(2, old)]);
      expect(await sent()).toEqual([
        "warning: Disk 4 has read errors; Disk 3 is disabled; Disk 2 is hot (51 C); Disk 2 is high on usage (91%)",
      ]);
      // One raised while CtrlCenter was down, hours before it's read.
      await restart();
      const late = notice("w3", "warning", "Parity check found 3 errors", Date.now() - 5 * 3_600_000);
      await checkIntegrationAlerts(tower, [snap(3, [...old, late])]);
      await checkIntegrationAlerts(tower, [snap(4, [...old, late])]);
      expect(await sent()).toEqual(["warning: Parity check found 3 errors"]);
      // Archived in Unraid: over.
      await checkIntegrationAlerts(tower, [snap(5, old)]);
      expect(await sent()).toEqual(["cleared: archived in Unraid: Parity check found 3 errors"]);
    });

    it("tells of a VM that crashed, once turned on, and that it's over (#1482)", async () => {
      const at = (n: number, crashed: string[] | undefined): MonitorEntry =>
        entry<UnraidSnapshot>("tower", "unraid", n, { ...(snap(n, []).data as UnraidSnapshot), ...(crashed ? { crashed } : {}) });
      await checkIntegrationAlerts(tower, [at(1, ["Ubuntu"])]);
      await checkIntegrationAlerts(tower, [at(2, ["Ubuntu"])]);
      expect(await sent()).toEqual([]);
      const on = config([{ id: "tower", type: "unraid", url: "http://tower.lan", apiKey: "k", alertOn: ["vm"] }]);
      await checkIntegrationAlerts(on, [at(3, ["Ubuntu"])]);
      await checkIntegrationAlerts(on, [at(4, ["Ubuntu"])]);
      expect(await sent()).toEqual(["warning: the VM Ubuntu crashed"]);
      // The VMs not read isn't the end of it.
      await checkIntegrationAlerts(on, [at(5, undefined)]);
      await checkIntegrationAlerts(on, [at(6, undefined)]);
      expect(await sent()).toEqual([]);
      await checkIntegrationAlerts(on, [at(7, [])]);
      expect(await sent()).toEqual(["cleared: the VM Ubuntu is no longer crashed"]);
    });

    // #1133's review: a pulled disk isn't in Unraid's API's lists. Its
    // warning goes quietly, not as cleared, and Unraid's own alert about it
    // is what reaches you.
    it("says nothing of a disk Unraid stops listing, and passes on Unraid's own alert about it", async () => {
      const watching = config([{ id: "tower", type: "unraid", url: "http://tower.lan", apiKey: "k", alertOn: ["disk", "notification"] }]);
      const disk = (name: string, over: Partial<UnraidDisk> = {}): UnraidDisk => ({
        id: name,
        name,
        label: name.replace(/^disk/, "Disk "),
        kind: "data",
        device: "sdb",
        status: "DISK_OK",
        problem: null,
        errors: 0,
        temperature: 35,
        spunDown: false,
        ssd: false,
        size: null,
        fsSize: null,
        fsUsed: null,
        fsFree: null,
        fsType: "",
        ...over,
      });
      const at = (n: number, disks: UnraidDisk[], notices: UnraidNotice[] = []): MonitorEntry =>
        entry<UnraidSnapshot>("tower", "unraid", n, { ...(snap(n, notices).data as UnraidSnapshot), disks });
      const disabled = [disk("disk1"), disk("disk3", { status: "DISK_DSBL", problem: "disabled" })];
      await checkIntegrationAlerts(watching, [at(1, disabled)]);
      await checkIntegrationAlerts(watching, [at(2, disabled)]);
      expect(await sent()).toEqual(["warning: disk 3 is disabled"]);
      const pulled = [notice("m1", "alert", "Disk 3 in error state (disk missing)", Date.now())];
      await checkIntegrationAlerts(watching, [at(3, [disk("disk1")], pulled)]);
      await checkIntegrationAlerts(watching, [at(4, [disk("disk1")], pulled)]);
      expect(await sent()).toEqual(["warning: Disk 3 in error state (disk missing)"]);
    });

    it("reads the sample Unraid's notifications as the same ones each time", async () => {
      const server = await startFakeServices();
      try {
        const cfg = { url: `${server.base}/unraid`, apiKey: FAKE_KEY };
        await checkIntegrationAlerts(tower, [entry<UnraidSnapshot>("tower", "unraid", 1, await getUnraidSnapshot(cfg))]);
        await new Promise((r) => setTimeout(r, 1100));
        await checkIntegrationAlerts(tower, [entry<UnraidSnapshot>("tower", "unraid", 2, await getUnraidSnapshot(cfg))]);
        expect(await sent()).toEqual([expect.stringMatching(/^warning: Disk 4 has read errors; Disk 2 is hot \(51 C\); Disk 2 is high on usage \(91%\)$/)]);
      } finally {
        await server.close();
      }
    });
  });

  // #651: what's already wrong when a switch goes on is sent, as
  // TrueNAS's and Unraid's is; a guest stopped on purpose says nothing.
  describe("Proxmox VE (#651)", () => {
    const pve = config([{ id: "pve", type: "proxmox", url: "https://pve.lan:8006", username: "root@pam!ctrlcenter", apiKey: "k", alertOn: ["quorum", "node", "ha", "storage", "backup"] }]);
    const node = (name: string, online: boolean | null): ProxmoxNode => ({ name, online, cpu: 0.1, cpus: 4, mem: 1, maxmem: 4, uptime: 60 });
    const store = (name: string, usedRatio: number | null): ProxmoxStorage => ({ key: name, name, node: null, shared: true, type: "nfs", status: "available", used: usedRatio, size: 1, usedRatio });
    // A backup task, by its node, when it ended (UNIX seconds) and its own
    // id.
    const ENDED = 100_000;
    const backup = (upid: string, outcome: ProxmoxBackup["outcome"], status: string, on = "pve2", ended = ENDED): ProxmoxBackup => ({
      key: `${on}/${ended}/${upid}`,
      node: on,
      vmid: null,
      guest: null,
      startedAt: (ended - 60) * 1000,
      at: ended * 1000,
      outcome,
      status,
    });
    const JOB = "UPID:pve2:1";
    const snap = (at: number, over: Partial<ProxmoxSnapshot> = {}): MonitorEntry =>
      entry<ProxmoxSnapshot>("pve", "proxmox", at, {
        version: "9.1.4",
        release: "9.1",
        cluster: { name: "homelab", quorate: true, standalone: false, local: "pve1" },
        nodes: [node("pve1", true), node("pve2", true)],
        guests: { running: 2, total: 3, vms: 2, vmsRunning: 1, containers: 1, containersRunning: 1, templates: 0 },
        haErrors: [],
        storages: [store("nas", 0.5)],
        storageCount: 1,
        backups: [backup(JOB, "ok", "OK")],
        // The day read began before every task here ended.
        backupsFrom: (ENDED - 3600) * 1000,
        backupCount: 0,
        ...over,
      });
    const bad: Partial<ProxmoxSnapshot> = {
      cluster: { name: "homelab", quorate: false, standalone: false, local: "pve1" },
      nodes: [node("pve1", true), node("pve2", false)],
      haErrors: [{ vmid: 200, kind: "lxc", name: "dns", node: "pve2" }],
      storages: [store("nas", 0.93)],
      backups: [backup(JOB, "failed", "job errors")],
    };

    it("sends what's already wrong when the switches go on, and clears each when it's over", async () => {
      await checkIntegrationAlerts(pve, [snap(1, bad)]);
      await checkIntegrationAlerts(pve, [snap(2, bad)]);
      expect(await sent()).toEqual([
        "warning: the cluster has lost quorum",
        "warning: node pve2 is offline",
        "warning: dns (CT 200) is in HA's error state",
        "warning: storage nas is 93% full",
        "warning: a backup on pve2 failed: job errors",
      ]);
      // A storage between the lines holds; under 88% it's over.
      await checkIntegrationAlerts(pve, [snap(3, { ...bad, storages: [store("nas", 0.89)] })]);
      expect(await sent()).toEqual([]);
      await checkIntegrationAlerts(pve, [snap(4)]);
      expect(await sent()).toEqual([
        "cleared: the cluster is quorate again",
        "cleared: node pve2 is back online",
        "cleared: no longer in HA's error state: dns (CT 200)",
        "cleared: storage nas is down to 50%",
      ]);
    });

    // #651's review: each failed backup task is its own, sent once and
    // forgotten quietly when it leaves the day read. A later one that
    // succeeded doesn't clear it, as Proxmox VE doesn't say it was the same
    // job.
    it("sends each failed backup task once, keeps it past a later success, and drops it quietly with the day", async () => {
      const failed = backup(JOB, "failed", "job errors");
      const later = backup("UPID:pve2:2", "ok", "OK");
      await checkIntegrationAlerts(pve, [snap(1, { backups: [failed] })]);
      await checkIntegrationAlerts(pve, [snap(2, { backups: [failed] })]);
      expect(await sent()).toEqual(["warning: a backup on pve2 failed: job errors"]);
      await checkIntegrationAlerts(pve, [snap(3, { backups: [failed, later] })]);
      await checkIntegrationAlerts(pve, [snap(4, { backups: [failed, later] })]);
      expect(await sent()).toEqual([]);
      // Another failure is news of its own.
      const again = backup("UPID:pve2:3", "failed", "job errors");
      await checkIntegrationAlerts(pve, [snap(5, { backups: [again, failed, later] })]);
      await checkIntegrationAlerts(pve, [snap(6, { backups: [again, failed, later] })]);
      expect(await sent()).toEqual(["warning: a backup on pve2 failed: job errors"]);
      // A day on, out of the window: forgotten, with nothing sent.
      await checkIntegrationAlerts(pve, [snap(7, { backups: [later] })]);
      expect(await sent()).toEqual([]);
    });

    it("holds only the items of a node it couldn't read, or that listed as many as it was asked for", async () => {
      const on2 = backup(JOB, "failed", "job errors");
      const on1 = backup("UPID:pve1:1", "failed", "job errors", "pve1");
      await checkIntegrationAlerts(pve, [snap(1, { backups: [on2, on1] })]);
      await checkIntegrationAlerts(pve, [snap(2, { backups: [on2, on1] })]);
      expect(await sent()).toEqual(["warning: a backup on pve2 failed: job errors; a backup on pve1 failed: job errors"]);
      // pve2 didn't answer, pve1 did and lists its failure no more: pve2's
      // holds, and pve1's goes, though another node wasn't read.
      await checkIntegrationAlerts(pve, [snap(3, { backups: [], unread: ["backups:pve2"] })]);
      await checkIntegrationAlerts(pve, [snap(4, { backups: [on2] })]);
      expect(await sent()).toEqual([]);
      // An offline node, and one that listed as many as it was asked for,
      // hold theirs too.
      await checkIntegrationAlerts(pve, [snap(5, { backups: [on1] })]);
      await checkIntegrationAlerts(pve, [snap(6, { backups: [on1] })]);
      expect(await sent()).toEqual(["warning: a backup on pve1 failed: job errors"]);
      await checkIntegrationAlerts(pve, [snap(7, { nodes: [node("pve1", false), node("pve2", true)], backups: [], backupsCut: ["pve2"] })]);
      await checkIntegrationAlerts(pve, [snap(8, { backups: [on1, on2] })]);
      await checkIntegrationAlerts(pve, [snap(9, { backups: [on1, on2] })]);
      expect(await sent()).toEqual(["warning: a backup on pve2 failed: job errors"]);
      // pve2 listed as many as it was asked for: its own holds, pve1's goes.
      await checkIntegrationAlerts(pve, [snap(10, { backups: [], backupsCut: ["pve2"] })]);
      await checkIntegrationAlerts(pve, [snap(11, { backups: [on1, on2] })]);
      await checkIntegrationAlerts(pve, [snap(12, { backups: [on1, on2] })]);
      expect(await sent()).toEqual(["warning: a backup on pve1 failed: job errors"]);
    });

    // #651's review: a node offline or not read whole held every missing
    // item for good. One is held only while it could still be in the day
    // read; past it (and a margin for the clocks), it's let go.
    it("lets go of a held node's item once it could no longer be in the day read", async () => {
      const failed = backup(JOB, "failed", "job errors");
      await checkIntegrationAlerts(pve, [snap(1, { backups: [failed] })]);
      await checkIntegrationAlerts(pve, [snap(2, { backups: [failed] })]);
      expect(await sent()).toEqual(["warning: a backup on pve2 failed: job errors"]);
      const offline = { nodes: [node("pve1", true), node("pve2", false)], backups: [] };
      // Within the day, and within the margin past it: held.
      await checkIntegrationAlerts(pve, [snap(3, { ...offline, backupsFrom: ENDED * 1000 + 5 * 60_000 })]);
      await checkIntegrationAlerts(pve, [snap(4, { backups: [failed] })]);
      expect(await sent()).toEqual([]);
      // Past it: let go, so it's news if it's ever listed again.
      await checkIntegrationAlerts(pve, [snap(5, { ...offline, backupsFrom: ENDED * 1000 + 11 * 60_000 })]);
      await checkIntegrationAlerts(pve, [snap(6, { backups: [failed] })]);
      await checkIntegrationAlerts(pve, [snap(7, { backups: [failed] })]);
      expect(await sent()).toEqual(["warning: a backup on pve2 failed: job errors"]);
    });

    // #651's review: many backups that succeed across the nodes held every
    // missing failure, as if the list were cut.
    it("isn't held by many backups that succeed", async () => {
      const failed = backup(JOB, "failed", "job errors");
      const ok = (on: string) => Array.from({ length: 150 }, (_, i) => backup(`UPID:${on}:ok${i}`, "ok", "OK", on));
      await checkIntegrationAlerts(pve, [snap(1, { backups: [failed, ...ok("pve1"), ...ok("pve2")] })]);
      await checkIntegrationAlerts(pve, [snap(2, { backups: [failed, ...ok("pve1"), ...ok("pve2")] })]);
      expect(await sent()).toEqual(["warning: a backup on pve2 failed: job errors"]);
      await checkIntegrationAlerts(pve, [snap(3, { backups: [...ok("pve1"), ...ok("pve2")] })]);
      await checkIntegrationAlerts(pve, [snap(4, { backups: [failed] })]);
      await checkIntegrationAlerts(pve, [snap(5, { backups: [failed] })]);
      expect(await sent()).toEqual(["warning: a backup on pve2 failed: job errors"]);
    });

    // #1357: a job switched off fails nothing, so nothing said so.
    describe("a day with no backup", () => {
      const watch = (alertAfter?: Record<string, number>) =>
        config([{ id: "pve", type: "proxmox", url: "https://pve.lan:8006", username: "root@pam!ctrlcenter", apiKey: "k", alertOn: ["noBackup"], alertAfter }]);
      const none = { backups: [] };

      it("is said once it has lasted, and over when one runs", async () => {
        await checkIntegrationAlerts(watch(), [snap(1)], 0);
        await checkIntegrationAlerts(watch(), [snap(2, none)], MIN);
        await checkIntegrationAlerts(watch(), [snap(3, none)], 180 * MIN);
        expect(await sent()).toEqual([]);
        await checkIntegrationAlerts(watch(), [snap(4, none)], 181 * MIN);
        expect(await sent()).toEqual(["warning: no backup has run in the last day"]);
        await checkIntegrationAlerts(watch(), [snap(5, none)], 2000 * MIN);
        expect(await sent()).toEqual([]);
        // One that failed did run: its own switch says so.
        await checkIntegrationAlerts(watch(), [snap(6, { backups: [backup(JOB, "failed", "job errors")] })], 2001 * MIN);
        expect(await sent()).toEqual(["cleared: a backup has run again"]);
      });

      it("isn't said of one that only took longer than the day before's", async () => {
        await checkIntegrationAlerts(watch({ noBackup: 60 }), [snap(1, none)], 0);
        await checkIntegrationAlerts(watch({ noBackup: 60 }), [snap(2, none)], 40 * MIN);
        await checkIntegrationAlerts(watch({ noBackup: 60 }), [snap(3)], 50 * MIN);
        await checkIntegrationAlerts(watch({ noBackup: 60 }), [snap(4)], 70 * MIN);
        expect(await sent()).toEqual([]);
      });

      it("isn't judged while a node that may have run one can't be read", async () => {
        const unknown: Partial<ProxmoxSnapshot>[] = [
          { ...none, nodes: [node("pve1", false), node("pve2", false)] },
          { ...none, unread: ["backups:pve2"] },
          { ...none, backupsCut: ["pve1"] },
          { ...none, refused: { nodes: "The token can't read the nodes' tasks" } },
        ];
        for (const over of unknown) {
          await checkIntegrationAlerts(watch({ noBackup: 5 }), [snap(1, over)], 0);
          await checkIntegrationAlerts(watch({ noBackup: 5 }), [snap(2, over)], 60 * MIN);
          await checkIntegrationAlerts(watch({ noBackup: 5 }), [snap(3, over)], 120 * MIN);
          expect(await sent()).toEqual([]);
        }
      });

      // One that's off most days held it for good.
      it("is said of the rest where a node is offline, which it names", async () => {
        const off = { ...none, nodes: [node("pve1", true), node("pve2", false), node("pve3", false)] };
        await checkIntegrationAlerts(watch({ noBackup: 5 }), [snap(1, off)], 0);
        await checkIntegrationAlerts(watch({ noBackup: 5 }), [snap(2, off)], 5 * MIN);
        expect(await sent()).toEqual(["warning: no backup has run in the last day, not counting pve2 and pve3, which are offline"]);
      });
    });

    it("says nothing of a guest stopped, a node that says neither, or a part it couldn't read", async () => {
      const quiet: Partial<ProxmoxSnapshot> = {
        guests: { running: 0, total: 3, vms: 2, vmsRunning: 0, containers: 1, containersRunning: 0, templates: 0 },
        nodes: [node("pve1", true), node("pve2", null)],
        cluster: { name: null, quorate: null, standalone: null, local: null },
        storages: [],
        unread: ["cluster", "guests", "storages"],
        refused: { nodes: "The token can't read the nodes' tasks" },
        backups: [],
      };
      for (const at of [1, 2, 3]) await checkIntegrationAlerts(pve, [snap(at, quiet)]);
      expect(await sent()).toEqual([]);
      // A node on its own has no quorum to lose.
      const alone: Partial<ProxmoxSnapshot> = { cluster: { name: null, quorate: null, standalone: true, local: "pve" }, nodes: [node("pve", true)] };
      for (const at of [4, 5]) await checkIntegrationAlerts(pve, [snap(at, alone)]);
      expect(await sent()).toEqual([]);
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
        counts: { total: 5, downloading: stalled.length, seeding: 0, paused: 0, errored: 0, stalled: stalled.length, active: 0 },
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
