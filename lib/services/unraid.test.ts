import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// Unraid's API through its own HTTPS path, when the admin allows its own
// certificate: the rest of the module as it is.
const { insecure } = vi.hoisted(() => ({ insecure: vi.fn() }));
vi.mock("./http", async (importOriginal) => {
  const real = await importOriginal<typeof import("./http")>();
  return { ...real, insecureHttpsRequest: (...args: Parameters<typeof real.insecureHttpsRequest>) => insecure(...args) };
});

import { FAKE_KEY, startFakeServices } from "../../scripts/fake-services.mjs";
import {
  INVALID_KEY,
  NOT_API,
  NO_API,
  REDIRECTED,
  REDIRECTED_ELSEWHERE,
  UNRAID_CONTAINER_ID_PATTERN,
  diskLabel,
  getUnraidDetail,
  getUnraidSnapshot,
  mapUnraidArray,
  mapUnraidContainers,
  mapUnraidNotifications,
  mapUnraidParity,
  mapUnraidSystem,
  mapUnraidVms,
  probeUnraid,
  redirectedTo,
  restartUnraidContainer,
  startUnraidContainer,
  stopUnraidContainer,
} from "./unraid";
import { arraySetUp, arrayStateWords, diskIssue, diskState, parityIssue, unraidProblemList, unraidProblems, unraidTrouble } from "./unraid-health";
import type { UnraidParity } from "./unraid";
import { UNRAID_DOCUMENTS } from "./unraid-queries";

// Unraid as a full integration (#1133). Its API can't run here: the sample
// Unraid answers as its schema says it would (scripts/check-unraid-schema.mjs
// holds it to that), and the rest is Unraid's answers as its schema and
// documentation give them.

const TB = 1e12;
const disk = (name: string, type: string, extra: Record<string, unknown> = {}) => ({
  id: `server:${name}-serial`,
  idx: 1,
  name,
  device: "sdb",
  type,
  status: "DISK_OK",
  temp: 35,
  isSpinning: true,
  rotational: true,
  numErrors: 0,
  size: 7814026584,
  fsSize: null,
  fsFree: null,
  fsUsed: null,
  fsType: null,
  ...extra,
});
const arrayOf = (extra: Record<string, unknown> = {}, parity: Record<string, unknown> = { status: "COMPLETED", progress: 0, date: "2026-12-01T02:00:00Z", duration: 68_400, speed: "0" }) => ({
  array: {
    state: "STARTED",
    capacity: { kilobytes: { free: "4000000000", used: "6000000000", total: "10000000000" } },
    parityCheckStatus: parity,
    parities: [disk("parity", "PARITY")],
    disks: [disk("disk1", "DATA", { fsSize: 10_000_000_000, fsUsed: 6_000_000_000, fsFree: 4_000_000_000, fsType: "xfs" })],
    caches: [disk("cache", "CACHE", { rotational: false, temp: 44 }), disk("cache2", "CACHE", { rotational: false })],
    ...extra,
  },
});

describe("reading the array", () => {
  it("takes its space in thousands of bytes, and each disk's size in 1024-byte blocks", () => {
    const { array, disks } = mapUnraidArray(arrayOf());
    expect(array).toEqual({ state: "STARTED", started: true, size: 10 * TB, used: 6 * TB, free: 4 * TB, usedRatio: 0.6 });
    expect(disks.map((d) => [d.name, d.label, d.kind])).toEqual([
      ["parity", "Parity", "parity"],
      ["disk1", "Disk 1", "data"],
      ["cache", "Cache", "cache"],
      ["cache2", "Cache 2", "cache"],
    ]);
    expect(disks[0].size).toBe(7814026584 * 1024);
    expect(disks[1]).toMatchObject({ fsSize: 10 * TB, fsUsed: 6 * TB, fsFree: 4 * TB, fsType: "xfs", ssd: false });
    expect(disks[2]).toMatchObject({ ssd: true, temperature: 44, fsSize: null });
  });

  it("counts no space while the array is stopped, and says why it won't start", () => {
    const { array } = mapUnraidArray(arrayOf({ state: "TOO_MANY_MISSING_DISKS", capacity: { kilobytes: { free: "0", used: "0", total: "0" } } }));
    expect(array).toMatchObject({ started: false, size: null, free: null, usedRatio: null });
    expect(arrayStateWords(array.state)).toBe("Stopped: too many disks are missing");
    expect(arrayStateWords("SOMETHING_NEW")).toBe("Something new");
  });

  it("reads a disk's trouble from its status and its errors, and a spun-down disk's missing temperature", () => {
    const { disks } = mapUnraidArray(
      arrayOf({
        disks: [
          disk("disk1", "DATA", { status: "DISK_DSBL", numErrors: "3" }),
          disk("disk2", "DATA", { numErrors: 12 }),
          disk("disk3", "DATA", { temp: null, isSpinning: false }),
          disk("disk4", "DATA", { status: "DISK_NEW" }),
          disk("disk5", "DATA", { status: "DISK_NP_MISSING", temp: null }),
        ],
      })
    );
    const by = Object.fromEntries(disks.map((d) => [d.name, d]));
    expect(diskIssue(by.disk1)).toBe("Disk 1 is disabled, with 3 errors");
    expect(diskIssue(by.disk2)).toBe("Disk 2 has 12 errors");
    expect(by.disk3).toMatchObject({ temperature: null, spunDown: true });
    expect(diskIssue(by.disk3)).toBeNull();
    // A new disk, clearing or waiting to be added, isn't a problem.
    expect(diskIssue(by.disk4)).toBeNull();
    expect(diskIssue(by.disk5)).toBe("Disk 5 is missing");
  });

  it("leaves out an empty slot, such as a second parity disk never added", () => {
    const { disks } = mapUnraidArray(
      arrayOf({ parities: [disk("parity", "PARITY"), disk("parity2", "PARITY", { device: "", status: "DISK_NP_DSBL" })], disks: [disk("disk2", "DATA", { device: "", status: "DISK_NP" })] })
    );
    expect(disks.map((d) => d.name)).toEqual(["parity", "cache", "cache2"]);
  });

  // The review of #1133: a disabled data disk since pulled went from the
  // page, the card and its alert, though it's the worst a disk can be.
  it("keeps a disabled data disk that's been pulled", () => {
    const { disks } = mapUnraidArray(arrayOf({ disks: [disk("disk3", "DATA", { device: "", status: "DISK_NP_DSBL" })] }));
    expect(disks.find((d) => d.name === "disk3")).toMatchObject({ problem: "disabled and missing" });
  });

  it("names disks as Unraid's pages do", () => {
    expect(["disk12", "parity2", "cache", "nvme_pool", "fast2"].map(diskLabel)).toEqual(["Disk 12", "Parity 2", "Cache", "Nvme_pool", "Fast 2"]);
  });

  it("says something other than Unraid's array answered", () => {
    expect(() => mapUnraidArray({ hello: "world" })).toThrow(NOT_API);
  });
});

describe("reading the parity check", () => {
  const running = { status: "RUNNING", progress: 63.4, date: "2026-12-16T02:00:00Z", duration: 33_120, speed: "187" };

  it("shows its progress while it runs, and what's running from Unraid's own variables", () => {
    const { parity } = mapUnraidArray(arrayOf({}, running));
    expect(parity).toMatchObject({ running: true, progress: 63, speed: 187, startedAt: Date.parse("2026-12-16T02:00:00Z") });
    expect(mapUnraidParity(parity, { vars: { sbSyncErrs: 0, mdResyncAction: "check P Q" } }).operation).toBe("check");
    expect(mapUnraidParity(parity, { vars: { sbSyncErrs: 0, mdResyncAction: "recon P" } }).operation).toBe("sync");
    expect(mapUnraidParity(parity, { vars: { sbSyncErrs: 0, mdResyncAction: "recon D5" } }).operation).toBe("rebuild");
    expect(mapUnraidParity(parity, { vars: { sbSyncErrs: 0, mdResyncAction: "clear" } }).operation).toBe("clear");
  });

  it("takes what the check found from its own field where Unraid fills it", () => {
    const { parity } = mapUnraidArray(arrayOf({}, { status: "COMPLETED", progress: 0, errors: 17 }));
    expect(parity.errors).toBe(17);
    expect(mapUnraidParity(parity, { vars: { sbSyncErrs: 0 } }).errors).toBe(17);
    expect(parityIssue(mapUnraidParity(parity, null))).toBe("The last parity check or sync found 17 errors");
  });

  it("doesn't take the operation Unraid would start next for one that ran", () => {
    const { parity } = mapUnraidArray(arrayOf());
    expect(parity).toMatchObject({ running: false, progress: null, speed: null });
    expect(mapUnraidParity(parity, { vars: { sbSyncErrs: 0, mdResyncAction: "recon D5" } }).operation).toBe("check");
  });

  it("says what a check found, and that a rebuild's count isn't of parity errors", () => {
    const done = mapUnraidArray(arrayOf()).parity;
    expect(parityIssue(mapUnraidParity(done, { vars: { sbSyncErrs: 3 } }))).toBe("The last parity check or sync found 3 errors");
    expect(parityIssue(mapUnraidParity(done, { vars: { sbSyncErrs: 0 } }))).toBeNull();
    const now = mapUnraidArray(arrayOf({}, running)).parity;
    expect(parityIssue(mapUnraidParity(now, { vars: { sbSyncErrs: 1, mdResyncAction: "check P" } }))).toBe("The parity check has found 1 error so far");
    expect(parityIssue(mapUnraidParity(now, { vars: { sbSyncErrs: 4, mdResyncAction: "recon D2" } }))).toBeNull();
    const failed = mapUnraidArray(arrayOf({}, { status: "FAILED", progress: 0 })).parity;
    expect(parityIssue(failed)).toBe("The last parity check or sync failed");
    // Errors that couldn't be read aren't zero.
    expect(mapUnraidParity(done, null).errors).toBeNull();
  });
});

describe("a parity check that stopped", () => {
  it("says it was cancelled or failed, where, and what it had found", () => {
    const stopped = (status: string, errors: number) => mapUnraidArray(arrayOf({}, { status, progress: 52, date: "2026-12-16T02:00:00Z", duration: 30_000, speed: "0", errors })).parity;
    expect(stopped("CANCELLED", 12).progress).toBe(52);
    expect(parityIssue(stopped("CANCELLED", 12))).toBe("The last parity check or sync was cancelled at 52%, having found 12 errors");
    expect(parityIssue(stopped("CANCELLED", 0))).toBeNull();
    expect(parityIssue(stopped("FAILED", 0))).toBe("The last parity check or sync failed at 52%");
    expect(unraidProblemList({ ...mapUnraidArray(arrayOf()), parity: stopped("CANCELLED", 12) }).map((p) => p.line)).toEqual(["Parity stopped at 52%: 12 errors"]);
    // A completed one's progress is no news.
    expect(mapUnraidArray(arrayOf({}, { status: "COMPLETED", progress: 100 })).parity.progress).toBeNull();
  });
});

describe("what's shown cut", () => {
  it("says it's cut, past Unraid's longest pool name and a subpool's", () => {
    const long = `${"a".repeat(40)}~special2`;
    expect(mapUnraidArray(arrayOf({ caches: [disk(long, "CACHE")] })).disks.find((d) => d.kind === "cache")?.name).toBe(long);
    const longer = "b".repeat(80);
    const name = mapUnraidArray(arrayOf({ caches: [disk(longer, "CACHE")] })).disks.find((d) => d.kind === "cache")!.name;
    expect(name).toHaveLength(64);
    expect(name.endsWith("…")).toBe(true);
  });

  it("lists VMs and containers in the order a person counts", () => {
    const vms = mapUnraidVms({ vms: { domains: ["vm-11", "vm-2", "vm-1"].map((name) => ({ id: name, name, state: "SHUTOFF" })) } });
    expect(vms.map((v) => v.name)).toEqual(["vm-1", "vm-2", "vm-11"]);
    const { containers } = mapUnraidContainers({ docker: { containers: ["app10", "app9", "App1"].map((n) => ({ id: n, names: [`/${n}`], state: "RUNNING", status: "Up" })) } });
    expect(containers.map((c) => c.name)).toEqual(["App1", "app9", "app10"]);
  });
});

describe("a disk's words", () => {
  const p = (over: Partial<UnraidParity> = {}): UnraidParity => ({
    status: "COMPLETED",
    running: false,
    paused: false,
    operation: "check",
    progress: null,
    errors: 0,
    startedAt: null,
    duration: null,
    speed: null,
    ...over,
  });
  const one = (name: string, type: string, status: string) => mapUnraidArray(arrayOf({ disks: [], parities: [], caches: [], [type === "PARITY" ? "parities" : "disks"]: [disk(name, type, { status })] })).disks[0];

  it("says a disk waits for a rebuild, and is being rebuilt while one runs", () => {
    const rebuild = p({ status: "RUNNING", running: true, operation: "rebuild", progress: 40 });
    expect(diskState(one("disk3", "DATA", "DISK_INVALID"))).toMatchObject({ pill: "To rebuild" });
    expect(diskIssue(one("disk3", "DATA", "DISK_INVALID"), rebuild)).toBe("Disk 3 is being rebuilt");
    expect(diskIssue(one("disk3", "DATA", "DISK_DSBL_NEW"))).toBe("Disk 3 is replaced, waiting to be rebuilt");
    expect(diskIssue(one("disk3", "DATA", "DISK_DSBL_NEW"), rebuild)).toBe("Disk 3 is being rebuilt");
    expect(diskIssue(one("parity", "PARITY", "DISK_INVALID"))).toBe("Parity is out of sync, waiting for a parity sync");
    expect(diskIssue(one("parity", "PARITY", "DISK_INVALID"), p({ status: "RUNNING", running: true, operation: "sync" }))).toBe("Parity is being synced");
  });

  it("groups a large count", () => {
    expect(diskIssue({ ...one("disk1", "DATA", "DISK_OK"), errors: 123456 })).toBe("Disk 1 has 123,456 errors");
  });
});

describe("a server not set up yet", () => {
  it("isn't stopped, and has nothing wrong", () => {
    for (const state of ["NO_DATA_DISKS", "NEW_ARRAY"]) {
      const { array, disks, parity } = mapUnraidArray(
        arrayOf({ state, disks: [], parities: [], caches: [], capacity: { kilobytes: { free: "0", used: "0", total: "0" } } })
      );
      expect(arraySetUp({ array, disks })).toBe(false);
      expect(unraidProblems({ array, disks, parity })).toEqual([]);
    }
    // #1133's review: Unraid 7 runs on pools alone, so with a pool assigned
    // "no data disks" is a server in use, and stopped is stopped.
    const pools = mapUnraidArray(arrayOf({ state: "NO_DATA_DISKS", disks: [], parities: [] }));
    expect(arraySetUp(pools)).toBe(true);
    expect(unraidProblems(pools)).toEqual(["The array is stopped"]);
    expect(arrayStateWords("NO_DATA_DISKS")).toBe("Not set up yet: no data disks");
  });
});

describe("what's wrong, in a sentence", () => {
  it("names the array, the disks, the parity check and the space", () => {
    const base = mapUnraidArray(arrayOf());
    expect(unraidProblems({ ...base, parity: { ...base.parity, errors: 0 } })).toEqual([]);
    const stopped = mapUnraidArray(arrayOf({ state: "STOPPED" }));
    expect(unraidTrouble(stopped)).toBe("The array is stopped");
    const many = mapUnraidArray(
      arrayOf({
        capacity: { kilobytes: { free: "500000000", used: "9500000000", total: "10000000000" } },
        disks: [disk("disk1", "DATA", { numErrors: 2 }), disk("disk2", "DATA", { status: "DISK_DSBL" }), disk("disk3", "DATA", { status: "DISK_WRONG" })],
      })
    );
    expect(unraidTrouble({ ...many, parity: { ...many.parity, errors: 7 } })).toBe(
      "Disk 1 has 2 errors, and 2 more disks have a problem, and the last parity check or sync found 7 errors, and the array is 95% full"
    );
  });
});

describe("reading the containers", () => {
  const c = (name: string, state: string, status: string, extra: Record<string, unknown> = {}) => ({
    id: `server:${name}`,
    names: [`/${name}`],
    image: `example/${name}:latest`,
    state,
    status,
    autoStart: true,
    isUpdateAvailable: false,
    ...extra,
  });

  it("counts them and reads each one's health from Docker's status line", () => {
    const { containers, containerTotals } = mapUnraidContainers({
      docker: {
        containers: [
          c("web", "RUNNING", "Up 2 hours (healthy)", { isUpdateAvailable: true }),
          c("worker", "RUNNING", "Up 5 minutes (unhealthy)"),
          c("backup", "EXITED", "Exited (0) 2 hours ago", { autoStart: false }),
          c("db", "EXITED", "Exited (137) 4 minutes ago"),
          c("paused", "PAUSED", "Up 1 hour (Paused)"),
        ],
      },
    });
    expect(containerTotals).toEqual({ running: 2, paused: 1, stopped: 2, unhealthy: 1, total: 5 });
    const by = Object.fromEntries(containers.map((x) => [x.name, x]));
    expect(by.web).toMatchObject({ id: "server:web", state: "running", health: "ok", updateAvailable: true });
    expect(by.worker.health).toBe("unhealthy");
    expect(by.backup).toMatchObject({ health: "other", exitCode: 0, autoStart: false });
    expect(by.db).toMatchObject({ health: "stopped", exitCode: 137 });
    expect(containers.map((x) => x.name)).toEqual(["backup", "db", "paused", "web", "worker"]);
  });

  it("reads none from what isn't Docker's list", () => {
    expect(mapUnraidContainers({ docker: null }).containerTotals.total).toBe(0);
  });
});

describe("reading the notifications", () => {
  const n = (importance: string, subject: string, at: string) => ({
    id: `server:${subject}`,
    title: "Unraid event",
    subject,
    description: "WDC_WD80 (sdg)",
    importance,
    timestamp: at,
  });

  it("lists the unread alerts and warnings, alerts first, without Unraid's prefix", () => {
    const read = mapUnraidNotifications({
      notifications: {
        overview: { unread: { info: 1, warning: 2, alert: 1, total: 4 } },
        list: [
          n("WARNING", "Warning [TOWER] - Disk 2 is hot (51 C)", "2026-12-16T10:00:00Z"),
          n("INFO", "Notice [TOWER] - Parity check started", "2026-12-16T09:00:00Z"),
          n("ALERT", "Alert [TOWER] - Disk 4 has read errors", "2026-12-16T08:00:00Z"),
          n("WARNING", "Warning [TOWER] - Disk 2 is high on usage (91%)", "2026-12-15T08:00:00Z"),
        ],
      },
    });
    expect(read.unread).toEqual({ info: 1, warning: 2, alert: 1, total: 4 });
    expect(read.notices.map((x) => [x.level, x.message])).toEqual([
      ["alert", "Disk 4 has read errors"],
      ["warning", "Disk 2 is hot (51 C)"],
      ["warning", "Disk 2 is high on usage (91%)"],
    ]);
    expect(read.complete).toBe(true);
  });

  it("knows when there are more than it lists", () => {
    const read = mapUnraidNotifications({
      notifications: { overview: { unread: { info: 300, warning: 4, alert: 0, total: 304 } }, list: [n("WARNING", "Warning [TOWER] - x", "2026-12-16T10:00:00Z")] },
    });
    expect(read.complete).toBe(false);
  });
});

describe("reading the VMs and the system", () => {
  it("lists the VMs, running ones first", () => {
    expect(
      mapUnraidVms({
        vms: {
          domains: [
            { id: "server:b", name: "Ubuntu", state: "SHUTOFF" },
            { id: "server:a", name: "Windows 11", state: "RUNNING" },
          ],
        },
      }).map((v) => [v.name, v.running])
    ).toEqual([
      ["Windows 11", true],
      ["Ubuntu", false],
    ]);
  });

  it("reads the version, when it booted and its load", () => {
    expect(
      mapUnraidSystem({
        info: { os: { hostname: "Tower", uptime: "2026-11-23T08:00:00Z" }, versions: { core: { unraid: "7.2.2" } }, cpu: { brand: "Intel Core i5", cores: 10, threads: 16 } },
        metrics: { cpu: { percentTotal: 17.4 }, memory: { total: "68719476736", percentTotal: 33.3 } },
      })
    ).toEqual({
      hostname: "Tower",
      version: "7.2.2",
      bootedAt: Date.parse("2026-11-23T08:00:00Z"),
      cpu: "Intel Core i5",
      cores: 10,
      threads: 16,
      cpuLoad: 17.4,
      memory: 68719476736,
      memoryLoad: 33.3,
    });
  });
});

describe("the sample Unraid", () => {
  let server: { base: string; close: () => Promise<void> };
  beforeAll(async () => {
    server = await startFakeServices();
  });
  afterAll(() => server.close());
  const cfg = (apiKey = FAKE_KEY) => ({ url: `${server.base}/unraid`, apiKey, allowInsecureTls: false });

  it("reads all of it through the client", async () => {
    const d = await getUnraidDetail(cfg());
    expect(d.unread).toBeUndefined();
    expect(d.array).toMatchObject({ state: "STARTED", started: true });
    expect(d.array.usedRatio).toBeGreaterThan(0.6);
    expect(d.disks.map((x) => x.name)).toEqual(["parity", "parity2", "disk1", "disk2", "disk3", "disk4", "disk5", "disk6", "cache", "cache2"]);
    expect(d.disks.find((x) => x.name === "disk4")?.errors).toBe(12);
    expect(d.disks.find((x) => x.name === "disk5")).toMatchObject({ spunDown: true, temperature: null });
    expect(d.parity).toMatchObject({ running: true, progress: 63, operation: "check", errors: 0 });
    expect(d.containerTotals).toEqual({ running: 8, paused: 0, stopped: 2, unhealthy: 0, total: 10 });
    expect(d.notifications.notices.map((n) => n.level)).toEqual(["alert", "warning", "warning"]);
    expect(d.vms?.map((v) => v.state)).toEqual(["RUNNING", "RUNNING", "SHUTOFF"]);
    expect(d.system).toMatchObject({ hostname: "Tower", version: "7.2.2" });
    expect(unraidTrouble(d)).toBe("Disk 4 has 12 errors");
  });

  it("reads how busy it is for its card too, for the lines recorded (#1444)", async () => {
    const { load } = await getUnraidSnapshot(cfg());
    expect(load?.memory).toBe(33.3);
    expect(load?.cpu).toBeGreaterThan(0);
  });

  it("names what answered on Test connection", async () => {
    expect(await probeUnraid(cfg())).toEqual({ ok: true, detail: "Unraid 7.2.2 on Tower: array started, 6 data disks, 2 parity, 2 in pools" });
  });

  it("refuses a wrong key in its own words", async () => {
    expect(await probeUnraid(cfg("wrong"))).toEqual({ ok: false, error: INVALID_KEY });
    await expect(getUnraidSnapshot(cfg("wrong"))).rejects.toThrow(INVALID_KEY);
  });

  it("says when there's no API at the address", async () => {
    expect(await probeUnraid({ url: `${server.base}/nothing-here`, apiKey: FAKE_KEY })).toMatchObject({ ok: false });
  });
});

describe("an Unraid that answers otherwise", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    insecure.mockReset();
  });
  const cfg = { url: "http://tower.lan", apiKey: "k" };
  // Each document's answer, by its operation's name.
  const answer = (by: Record<string, { status?: number; body: unknown }>) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        const name = /(?:query|mutation) (\w+)/.exec(query)?.[1] ?? "";
        const a = by[name] ?? { status: 200, body: { errors: [{ message: "VMs are not available" }], data: null } };
        return new Response(typeof a.body === "string" ? a.body : JSON.stringify(a.body), {
          status: a.status ?? 200,
          headers: { "content-type": typeof a.body === "string" ? "text/html" : "application/json" },
        });
      })
    );

  it("reads the data beside an error about one field, as a spun-down disk's temperature", async () => {
    answer({
      UnraidArray: { body: { data: arrayOf(), errors: [{ message: "Int cannot represent non-integer value: NaN", path: ["array", "disks", 0, "temp"] }] } },
    });
    const s = await getUnraidSnapshot(cfg);
    expect(s.array.started).toBe(true);
    // What else didn't answer is unread, not empty.
    expect(s.unread).toEqual(["containers", "notifications", "parity"]);
    expect(s.load).toBeUndefined();
  });

  // #1482: its card was green while its page said one had crashed.
  it("names the VMs that crashed on its card, and says nothing of ones it can't read", async () => {
    const vm = (name: string, state: string) => ({ id: `x:${name}`, name, state });
    answer({ UnraidArray: { body: { data: arrayOf() } }, UnraidVms: { body: { data: { vms: { domains: [vm("Ubuntu", "CRASHED"), vm("Windows 11", "RUNNING")] } } } } });
    expect((await getUnraidSnapshot(cfg)).crashed).toEqual(["Ubuntu"]);
    const page = await getUnraidDetail(cfg);
    expect(page).toMatchObject({ crashed: ["Ubuntu"], vms: [{ name: "Windows 11" }, { name: "Ubuntu" }] });
    answer({ UnraidArray: { body: { data: arrayOf() } } });
    const off = await getUnraidSnapshot(cfg);
    expect(off.crashed).toBeUndefined();
    // None crashed is something else, for the alert to clear by.
    answer({ UnraidArray: { body: { data: arrayOf() } }, UnraidVms: { body: { data: { vms: { domains: [vm("Ubuntu", "RUNNING")] } } } } });
    expect((await getUnraidSnapshot(cfg)).crashed).toEqual([]);
    expect(off.unread).toEqual(["containers", "notifications", "parity"]);
  });

  it("says which part the key can't read", async () => {
    answer({ UnraidArray: { body: { errors: [{ message: "Forbidden resource", extensions: { code: "FORBIDDEN" } }], data: null } } });
    expect(await probeUnraid(cfg)).toEqual({ ok: false, error: "The API key can't read the array: in Unraid, give it the Viewer role" });
  });

  it("leaves out a part the key can't read where it's optional", async () => {
    answer({
      UnraidArray: { body: { data: arrayOf() } },
      UnraidDocker: { body: { errors: [{ message: "Forbidden resource", extensions: { code: "FORBIDDEN" } }], data: { docker: null } } },
    });
    const s = await getUnraidSnapshot(cfg);
    expect(s.unread).toContain("containers");
    expect(s.containers).toEqual([]);
  });

  it("names a refused key, an address with no API, a page that isn't it, and a redirect that lost the request", async () => {
    answer({ UnraidArray: { status: 401, body: { message: "Unauthorized" } } });
    expect(await probeUnraid(cfg)).toEqual({ ok: false, error: INVALID_KEY });
    // A 403 that says why: the key lacks a permission, and isn't wrong.
    answer({ UnraidArray: { status: 403, body: { errors: [{ message: "Forbidden resource", extensions: { code: "FORBIDDEN" } }] } } });
    expect(await probeUnraid(cfg)).toMatchObject({ ok: false, error: expect.stringMatching(/^The API key can't read the array/) });
    answer({ UnraidArray: { status: 404, body: { message: "Cannot POST /graphql" } } });
    expect(await probeUnraid(cfg)).toEqual({ ok: false, error: NO_API });
    answer({ UnraidArray: { body: "<!doctype html><title>Login</title>" } });
    expect(await probeUnraid(cfg)).toEqual({ ok: false, error: NOT_API });
    answer({ UnraidArray: { status: 400, body: { errors: [{ message: "GraphQL operations must contain a non-empty `query` or a `persistedQuery` extension." }] } } });
    expect(await probeUnraid(cfg)).toEqual({ ok: false, error: REDIRECTED });
  });

  it("says an http address Unraid sends on to https is to be given as https", async () => {
    // Followed to https, the request meets Unraid's own certificate.
    const untrusted = () =>
      vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(Object.assign(new TypeError("fetch failed"), { cause: { code: "DEPTH_ZERO_SELF_SIGNED_CERT" } }))));
    untrusted();
    expect(await probeUnraid(cfg)).toEqual({ ok: false, error: REDIRECTED });
    // At an https address, the certificate can be allowed.
    untrusted();
    expect(await probeUnraid({ ...cfg, url: "https://tower.lan" })).toEqual({
      ok: false,
      error: "Certificate not trusted: if Unraid uses a certificate of its own, turn on Allow self-signed certificate",
    });
    // Sent to its myunraid.net address.
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://192-168-1-10.abc.myunraid.net/graphql" } })));
    expect(await probeUnraid(cfg)).toEqual({ ok: false, error: REDIRECTED_ELSEWHERE });
  });

  it("says a redirect its own https request meets", async () => {
    const at = (location: string) => insecure.mockResolvedValue({ status: 302, ok: false, setCookie: [], header: (h: string) => (h === "location" ? location : null), text: "" });
    at("https://192-168-1-10.abc.myunraid.net/graphql");
    expect(await probeUnraid({ url: "https://tower.lan", apiKey: "k", allowInsecureTls: true })).toEqual({ ok: false, error: REDIRECTED_ELSEWHERE });
    // An https address sent to a sign-in page, down to http or to another
    // port isn't told to use its https address: it's told where it went.
    at("/login?next=%2Fgraphql");
    expect(await probeUnraid({ url: "https://tower.lan", apiKey: "k", allowInsecureTls: true })).toEqual({
      ok: false,
      error:
        "This address sends CtrlCenter on to https://tower.lan/login, not to Unraid's API: if that's a sign-in page or a proxy in front of Unraid, let CtrlCenter past it, or use Unraid's own address",
    });
    at("http://tower.lan/graphql");
    expect((await probeUnraid({ url: "https://tower.lan", apiKey: "k", allowInsecureTls: true })).error).toMatch(/^This address sends CtrlCenter on to http:\/\/tower\.lan\/graphql,/);
    at("https://tower.lan:8443/graphql");
    expect((await probeUnraid({ url: "https://tower.lan", apiKey: "k", allowInsecureTls: true })).error).toMatch(/on to https:\/\/tower\.lan:8443\/graphql,/);
  });

  it("tells an http address sent on to https to use that", () => {
    expect(redirectedTo("http://tower.lan", "http://tower.lan/graphql", "https://tower.lan/graphql")).toBe(REDIRECTED);
    expect(redirectedTo("https://tower.lan", "https://tower.lan/graphql", "https://tower.lan/graphql/")).toMatch(/^This address sends CtrlCenter on to/);
  });

  it("takes a disk list that didn't come back as unread, and reads the others", async () => {
    const lists = (over: Record<string, unknown>) => ({ data: { array: { ...arrayOf().array, ...over } } });
    answer({ UnraidArray: { body: lists({ disks: null }) }, UnraidParity: { body: { data: { vars: { sbSyncErrs: 0 } } } } });
    const s = await getUnraidSnapshot(cfg);
    expect(s.unread?.filter((part) => part.startsWith("disks"))).toEqual(["disks:data"]);
    expect(s.disks.some((x) => x.kind === "parity")).toBe(true);
    expect(s.disks.some((x) => x.kind === "data")).toBe(false);
    // All three empty on an array that's set up: no reading, not every disk gone.
    answer({ UnraidArray: { body: lists({ parities: [], disks: [], caches: [] }) }, UnraidParity: { body: { data: { vars: { sbSyncErrs: 0 } } } } });
    expect((await getUnraidSnapshot(cfg)).unread?.filter((part) => part.startsWith("disks"))).toEqual(["disks:parity", "disks:data", "disks:cache"]);
    // A server with nothing assigned lists nothing, and that's a reading.
    expect(mapUnraidArray(lists({ state: "NO_DATA_DISKS", parities: [], disks: [], caches: [] }).data).listsUnread).toEqual([]);
  });

  // #1133's review: a disk Unraid couldn't read comes back as null, or
  // without its name, beside an error. The list is unread, not read short:
  // the disks it holds are shown, and the one missing isn't taken for gone.
  it("takes a list with a disk it couldn't read as unread, keeping the disks it holds", () => {
    const base = arrayOf().array;
    for (const odd of [null, { status: "DISK_OK" }, { name: "  ", status: "DISK_OK" }, "disk2"]) {
      const { disks, listsUnread } = mapUnraidArray({ array: { ...base, caches: [...base.caches, odd] } });
      expect(listsUnread).toEqual(["cache"]);
      expect(disks.map((d) => d.name)).toEqual(["parity", "disk1", "cache", "cache2"]);
    }
    // An empty slot Unraid keeps for a disk never added is no such entry.
    const empty = { name: "parity2", status: "DISK_NP", device: "" };
    expect(mapUnraidArray({ array: { ...base, parities: [...base.parities, empty] } }).listsUnread).toEqual([]);
  });

  it("names on Test connection the parts the key can't read", async () => {
    const forbidden = { status: 200, body: { errors: [{ message: "Forbidden resource", extensions: { code: "FORBIDDEN" } }], data: null } };
    answer({
      UnraidArray: { body: { data: arrayOf() } },
      UnraidSystem: { body: { data: { info: { os: { hostname: "Tower" }, versions: { core: { unraid: "7.2.2" } } } } } },
      UnraidDocker: forbidden,
      UnraidVms: forbidden,
      UnraidParity: { body: { data: { vars: { sbSyncErrs: 0 } } } },
      UnraidNotifications: { body: { data: { notifications: { overview: { unread: {} }, list: [] } } } },
    });
    expect(await probeUnraid(cfg)).toEqual({
      ok: true,
      detail: "Unraid 7.2.2 on Tower: array started, 1 data disk, 1 parity, 2 in pools. The key can't read Docker or the VMs: in Unraid, give it the Viewer role",
    });
    const s = await getUnraidDetail(cfg);
    expect(s.refused).toEqual({
      containers: "The API key can't read Docker's containers: in Unraid, give it the Viewer role",
      vms: "The API key can't read the VMs: in Unraid, give it the Viewer role",
    });
  });

  it("says when this Unraid's API is too old for what's asked", async () => {
    answer({ UnraidArray: { status: 400, body: { errors: [{ message: 'Cannot query field "isSpinning" on type "ArrayDisk".', extensions: { code: "GRAPHQL_VALIDATION_FAILED" } }] } } });
    expect(await probeUnraid(cfg)).toMatchObject({ ok: false, error: expect.stringMatching(/older than CtrlCenter reads/) });
  });

  it("goes its own way over https when told to allow its certificate", async () => {
    insecure.mockResolvedValue({ status: 200, ok: true, setCookie: [], header: () => null, text: JSON.stringify({ data: arrayOf() }) });
    const s = await getUnraidSnapshot({ url: "https://tower.lan", apiKey: "k", allowInsecureTls: true });
    expect(s.array.started).toBe(true);
    const [url, init] = insecure.mock.calls[0];
    expect(url).toBe("https://tower.lan/graphql");
    expect(init).toMatchObject({ method: "POST", headers: { "x-api-key": "k", "Content-Type": "application/json" } });
    expect(JSON.parse(init.body).query).toBe(UNRAID_DOCUMENTS.array);
  });
});

describe("Unraid's container actions", () => {
  describe("on the sample Unraid", () => {
    let server: { base: string; close: () => Promise<void> };
    beforeAll(async () => {
      server = await startFakeServices();
    });
    afterAll(() => server.close());
    const cfg = () => ({ url: `${server.base}/unraid`, apiKey: FAKE_KEY });
    const state = async (name: string) => (await getUnraidSnapshot(cfg())).containers.find((c) => c.name.startsWith(name))!;

    it("starts, stops and restarts a container, by the id Unraid gave it", async () => {
      const mc = await state("minecraft");
      expect(mc.state).toBe("exited");
      expect(mc.id).toMatch(UNRAID_CONTAINER_ID_PATTERN);
      await startUnraidContainer(cfg(), mc.id);
      expect((await state("minecraft")).state).toBe("running");
      await stopUnraidContainer(cfg(), mc.id);
      expect((await state("minecraft")).status).toMatch(/^Exited \(0\)/);
      await restartUnraidContainer(cfg(), mc.id);
      expect((await state("minecraft")).state).toBe("running");
      // Docker's id alone does as well.
      await stopUnraidContainer(cfg(), mc.id.split(":")[1]);
      expect((await state("minecraft")).state).toBe("exited");
    });
  });

  describe("an older or stricter Unraid", () => {
    afterEach(() => vi.unstubAllGlobals());
    const cfg = { url: "http://tower.lan", apiKey: "k" };
    const ID = `${"f".repeat(64)}:${"a".repeat(64)}`;
    // Each mutation's answer, by its operation's name.
    const answer = (by: Record<string, unknown>) => {
      const sent: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, init: RequestInit) => {
          const name = /mutation (\w+)/.exec(JSON.parse(String(init.body)).query)?.[1] ?? "";
          sent.push(name);
          return Response.json(by[name] ?? { data: null, errors: [{ message: "unexpected" }] }, { status: name in by ? 200 : 500 });
        })
      );
      return sent;
    };
    const container = (state: string) => ({ id: ID, state, status: "" });

    it("restarts with a stop and a start where its API has no restart, as before 4.36", async () => {
      const sent = answer({
        UnraidRestartContainer: { errors: [{ message: 'Cannot query field "restart" on type "DockerMutations".', extensions: { code: "GRAPHQL_VALIDATION_FAILED" } }] },
        UnraidStopContainer: { data: { docker: { stop: container("EXITED") } } },
        UnraidStartContainer: { data: { docker: { start: container("RUNNING") } } },
      });
      await restartUnraidContainer(cfg, ID);
      expect(sent).toEqual(["UnraidRestartContainer", "UnraidStopContainer", "UnraidStartContainer"]);
    });

    it("takes any error beside an action's answer for its failure", async () => {
      answer({ UnraidStopContainer: { data: { docker: { stop: null } }, errors: [{ message: "Container abc not found" }] } });
      await expect(stopUnraidContainer(cfg, ID)).rejects.toThrow("Unraid said: Container abc not found");
    });

    it("takes a container already that way as done", async () => {
      answer({ UnraidStartContainer: { errors: [{ message: "(HTTP code 304) container already started - " }], data: null } });
      await expect(startUnraidContainer(cfg, ID)).resolves.toBeUndefined();
    });

    it("passes on what else went wrong", async () => {
      answer({ UnraidStopContainer: { errors: [{ message: "Container abc not found" }], data: null } });
      await expect(stopUnraidContainer(cfg, ID)).rejects.toThrow("Unraid said: Container abc not found");
      answer({ UnraidStopContainer: { errors: [{ message: "Forbidden resource", extensions: { code: "FORBIDDEN" } }], data: null } });
      await expect(stopUnraidContainer(cfg, ID)).rejects.toThrow("The API key can't stop containers: in Unraid, give it Docker's update permission, or the Admin role");
    });
  });
});
