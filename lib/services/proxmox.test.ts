import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// Proxmox VE's API through its own HTTPS path, when the admin allows its
// own certificate: the rest of the module as it is.
const { insecure } = vi.hoisted(() => ({ insecure: vi.fn() }));
vi.mock("./http", async (importOriginal) => {
  const real = await importOriginal<typeof import("./http")>();
  return { ...real, insecureHttpsRequest: (...args: Parameters<typeof real.insecureHttpsRequest>) => insecure(...args) };
});

import { FAKE_KEY, PROXMOX_TOKEN, proxmoxAnswer, startFakeServices } from "../../scripts/fake-services.mjs";
import { SERVICE_META } from "./ids";
import {
  GIVE_AUDITOR,
  INVALID_TOKEN,
  NOT_API,
  NO_API,
  REDIRECTED_ELSEWHERE,
  USE_HTTPS,
  getProxmoxDetail,
  getProxmoxSnapshot,
  PROXMOX_BACKUP_CAP,
  PROXMOX_BACKUP_SHOWN,
  cutIntoDay,
  lastBackupEnded,
  mapProxmoxBackups,
  mapProxmoxCluster,
  mapProxmoxGuests,
  mapProxmoxNodes,
  mapProxmoxStorages,
  mapProxmoxTasks,
  probeProxmox,
  proxmoxToken,
  proxmoxBase,
  redirectedTo,
  busiestGuests,
  sortGuests,
  taskOutcome,
  type ProxmoxSnapshot,
} from "./proxmox";
import {
  PROXMOX_BACKUP_ASK_HOURS,
  PROXMOX_BACKUP_HOURS,
  PROXMOX_BACKUP_LIMIT,
  clusterUse,
  proxmoxBackupsUnsure,
  proxmoxPartsNotRead,
  proxmoxProblemList,
  proxmoxTrouble,
} from "./proxmox-health";

// Proxmox VE as a full integration (#651). It can't run here: the sample
// Proxmox VE answers as its API schema says it would
// (scripts/check-proxmox-schema.mjs holds it to that), and the rest is its
// answers as its schema and documentation give them.

const GB = 1024 ** 3;
const node = (name: string, extra: Record<string, unknown> = {}) => ({ node: name, status: "online", cpu: 0.25, maxcpu: 8, mem: 8 * GB, maxmem: 32 * GB, uptime: 86_400, ...extra });
const guest = (vmid: number, type: "qemu" | "lxc", name: string, extra: Record<string, unknown> = {}) => ({
  id: `${type}/${vmid}`,
  type,
  vmid,
  name,
  node: "pve1",
  status: "running",
  cpu: 0.1,
  maxcpu: 2,
  mem: GB,
  maxmem: 4 * GB,
  uptime: 3600,
  ...extra,
});
const storage = (name: string, node: string, extra: Record<string, unknown> = {}) => ({
  id: `storage/${node}/${name}`,
  type: "storage",
  storage: name,
  node,
  status: "available",
  plugintype: "dir",
  shared: 0,
  disk: 40e9,
  maxdisk: 100e9,
  ...extra,
});
const task = (type: string, id: string, endtime: number, status: string, node = "pve1") => ({
  upid: `UPID:${node}:0:0:${endtime}:${type}:${id}:root@pam:`,
  node,
  type,
  id,
  user: "root@pam",
  starttime: endtime - 60,
  endtime,
  status,
});

// #651's try-out: "Each is sent once and over a day after it failed" read
// as if it were sent a day later.
describe("the backup alert's switch", () => {
  it("says it's sent once, and dropped a day after the failure", () => {
    const hint = SERVICE_META.proxmox.alertConditions?.find((c) => c.id === "backup")?.hint ?? "";
    expect(hint).toMatch(/Each is sent once, and dropped a day after it failed/);
    expect(hint).not.toMatch(/over a day after/);
  });
});

describe("the token", () => {
  it("takes its ID beside its secret, or the whole of it in the secret's field", () => {
    expect(proxmoxToken("root@pam!ctrlcenter", "abc-123")).toEqual({ id: "root@pam!ctrlcenter", secret: "abc-123" });
    expect(proxmoxToken("", "PVEAPIToken=root@pam!ctrlcenter=abc-123")).toEqual({ id: "root@pam!ctrlcenter", secret: "abc-123" });
    expect(proxmoxToken("", "root@pam!ctrlcenter=abc-123")).toEqual({ id: "root@pam!ctrlcenter", secret: "abc-123" });
    // The whole of it pasted as well as the ID: the same token.
    expect(proxmoxToken("root@pam!ctrlcenter", "root@pam!ctrlcenter=abc-123")).toEqual({ id: "root@pam!ctrlcenter", secret: "abc-123" });
    expect(proxmoxToken(" root@pam!ctrlcenter ", " abc-123 ")).toEqual({ id: "root@pam!ctrlcenter", secret: "abc-123" });
  });

  it("says what's missing or malformed before anything is sent", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const probe = (username: string, apiKey: string) => probeProxmox({ url: "https://pve.lan:8006", username, apiKey });
    expect(await probe("", "abc")).toEqual({ ok: false, error: "Set the token ID, such as root@pam!ctrlcenter" });
    expect((await probe("ctrlcenter", "abc")).error).toMatch(/^The token ID isn't one Proxmox VE makes/);
    expect(await probe("root@pam!ctrlcenter", "")).toEqual({ ok: false, error: "Set the token's secret" });
    expect((await probe("root@pam!ctrlcenter", "abc\r\nX-Other: 1")).error).toMatch(/^The secret isn't one Proxmox VE makes/);
    // One read from a variable that isn't set says so (#651's try-out).
    expect(await probeProxmox({ url: "https://pve.lan:8006", username: "", apiKey: "", unset: ["HOMEPAGE_VAR_PVE_USER", "HOMEPAGE_VAR_PVE_SECRET"] })).toEqual({
      ok: false,
      error: "The variables HOMEPAGE_VAR_PVE_USER and HOMEPAGE_VAR_PVE_SECRET aren't set: give CtrlCenter's container them, as the token is read from them",
    });
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("reading the cluster", () => {
  it("takes quorum and its name from a cluster, and none from a node on its own", () => {
    expect(
      mapProxmoxCluster([
        { type: "cluster", id: "cluster", name: "homelab", nodes: 2, quorate: 0 },
        { type: "node", id: "node/pve1", name: "pve1", local: 1, online: 1 },
      ])
    ).toEqual({ name: "homelab", quorate: false, standalone: false, local: "pve1" });
    expect(mapProxmoxCluster([{ type: "node", id: "node/pve", name: "pve", local: 1, online: 1 }])).toEqual({ name: null, quorate: null, standalone: true, local: "pve" });
    // Unread: nothing is known, not "on its own".
    expect(mapProxmoxCluster(null)).toEqual({ name: null, quorate: null, standalone: null, local: null });
  });

  it("takes a node's online from corosync where it's read, else its status, in a person's order", () => {
    const status = [
      { type: "node", name: "pve2", online: 0 },
      { type: "node", name: "pve10", online: 1 },
    ];
    const nodes = mapProxmoxNodes([node("pve10"), node("pve2", { status: "online" }), node("pve3", { status: "unknown" }), node("pve4", { status: "offline" })], status);
    expect(nodes.map((n) => [n.name, n.online])).toEqual([
      ["pve2", false],
      ["pve3", null],
      ["pve4", false],
      ["pve10", true],
    ]);
    expect(nodes[0]).toMatchObject({ cpu: 0.25, cpus: 8, mem: 8 * GB, maxmem: 32 * GB, uptime: 86_400 });
    // A node without its figures (no Sys.Audit) has none, not zeros.
    expect(mapProxmoxNodes([{ node: "pve1", status: "online" }], null)[0]).toMatchObject({ online: true, cpu: null, mem: null });
  });

  it("counts the guests, templates apart, and lists those in HA's error state first", () => {
    const { guests, templates } = mapProxmoxGuests([
      node("pve1"),
      guest(101, "qemu", "web"),
      guest(102, "qemu", "db", { status: "stopped" }),
      guest(200, "lxc", "dns", { hastate: "error", status: "stopped" }),
      guest(9000, "qemu", "debian-template", { template: 1, status: "stopped" }),
      storage("local", "pve1"),
    ]);
    expect(templates).toBe(1);
    expect(guests.map((g) => [g.vmid, g.kind, g.running, g.ha])).toEqual([
      [101, "qemu", true, null],
      [102, "qemu", false, null],
      [200, "lxc", false, "error"],
    ]);
    expect(sortGuests(guests).map((g) => g.name)).toEqual(["dns", "web", "db"]);
  });

  // #1232: for a board's list, which has room for a few.
  it("puts the busiest guests first, those in HA's error state before them, and leaves out the stopped", () => {
    const { guests } = mapProxmoxGuests([
      guest(101, "qemu", "web", { cpu: 0.11 }),
      guest(102, "qemu", "app", { cpu: 0.113 }),
      guest(103, "qemu", "db", { cpu: 0.6 }),
      guest(104, "qemu", "off", { status: "stopped", cpu: 0 }),
      guest(200, "lxc", "dns", { hastate: "error", status: "stopped", cpu: 0 }),
    ]);
    // web and app are as busy as each other, by the percent shown: by name.
    expect(busiestGuests(guests).map((g) => g.name)).toEqual(["dns", "db", "app", "web"]);
    expect(busiestGuests(Array.from({ length: 12 }, (_, i) => guests[i % 3]))).toHaveLength(8);
  });

  it("lists a shared storage once, with the figures of a node that reports them", () => {
    const { storages, count } = mapProxmoxStorages([
      storage("local", "pve1", { disk: 10e9 }),
      storage("local", "pve2", { disk: 95e9 }),
      storage("nas", "pve1", { shared: 1, plugintype: "nfs", status: "unknown", disk: undefined, maxdisk: undefined }),
      storage("nas", "pve2", { shared: 1, plugintype: "nfs", disk: 7e12, maxdisk: 10e12 }),
      storage("iso", "pve1", { status: "unknown", disk: undefined, maxdisk: undefined }),
    ]);
    expect(count).toBe(4);
    expect(storages.map((s) => [s.key, s.node, s.usedRatio])).toEqual([
      ["local@pve2", "pve2", 0.95],
      ["nas", null, 0.7],
      ["local@pve1", "pve1", 0.1],
      ["iso@pve1", "pve1", null],
    ]);
    expect(storages[3]).toMatchObject({ used: null, size: null, status: "unknown" });
  });

  it("reads a task's status as Proxmox VE's own task list does", () => {
    expect(["OK", "WARNINGS: 2", "job errors", "", "WARNINGS: lots"].map(taskOutcome)).toEqual(["ok", "warnings", "failed", null, "failed"]);
  });

  // #651's review: telling jobs apart by when they start hid failures and
  // kept others red for days. Each task is its own: a later one that
  // succeeded doesn't clear an earlier failure.
  it("lists each backup task on its own, the failed first, a later success beside an earlier failure", () => {
    const names = new Map([[104, "windows-11"]]);
    const { backups, cut } = mapProxmoxBackups(
      [
        { node: "pve1", tasks: [task("vzdump", "", 3000, "OK"), task("vzdump", "", 1000, "job errors"), task("vzdump", "104", 2000, "unable to find VM")] },
        { node: "pve2", tasks: [task("vzdump", "", 1800, "WARNINGS: 1", "pve2"), task("qmstart", "104", 1900, "start failed", "pve2")] },
      ],
      names,
      0
    );
    expect(cut).toEqual([]);
    expect(backups.map((b) => [b.node, b.vmid, b.guest, b.outcome, b.status])).toEqual([
      ["pve1", 104, "windows-11", "failed", "unable to find VM"],
      ["pve1", null, null, "failed", "job errors"],
      ["pve1", null, null, "ok", "OK"],
      ["pve2", null, null, "warnings", "WARNINGS: 1"],
    ]);
    // Each keyed by its node, when it ended and its own id.
    expect(backups[1].key).toBe("pve1/1000/UPID:pve1:0:0:1000:vzdump::root@pam:");
    expect(backups[0]).toMatchObject({ startedAt: 1_940_000, at: 2_000_000 });
  });

  // #651's review: the window counts from when a backup ended, as the
  // docs say: one that ran for hours and failed an hour ago is red, though
  // it started more than a day ago; one that ended over a day ago isn't.
  it("keeps the backups that ended in the window, however long ago they started", () => {
    const H = 3600;
    const long = { ...task("vzdump", "", 100 * H, "job errors"), starttime: 70 * H };
    const old = task("vzdump", "", 75 * H, "job errors");
    const { backups } = mapProxmoxBackups([{ node: "pve1", tasks: [long, old] }], new Map(), 76 * H * 1000);
    expect(backups.map((b) => [b.startedAt, b.at])).toEqual([[70 * H * 1000, 100 * H * 1000]]);
  });

  // #651's review: what's counted against the cap is failures, so a cluster
  // with many backups that succeed isn't cut, and a node whose failures
  // weren't all kept is said to be.
  it("keeps every failure up to its cap, the rest beside them, and names a node whose failures it cut", () => {
    const ok = Array.from({ length: 300 }, (_, i) => task("vzdump", String(100 + i), 1000 + i, "OK"));
    const few = mapProxmoxBackups([{ node: "pve1", tasks: [...ok, task("vzdump", "", 900, "job errors")] }], new Map(), 0);
    expect(few.cut).toEqual([]);
    expect(few.backups.filter((b) => b.outcome === "failed")).toHaveLength(1);
    expect(few.backups).toHaveLength(1 + PROXMOX_BACKUP_SHOWN);
    expect(few.total).toBe(301);
    const many = mapProxmoxBackups(
      [
        { node: "pve1", tasks: Array.from({ length: PROXMOX_BACKUP_CAP }, (_, i) => task("vzdump", "", 2000 + i, "job errors")) },
        { node: "pve2", tasks: [task("vzdump", "", 1000, "job errors", "pve2")] },
      ],
      new Map(),
      0
    );
    expect(many.cut).toEqual(["pve2"]);
  });

  // #651's review: a busy node's answer of 500 reached back past the day,
  // holding all of it, yet was said not to be read whole, amber for good.
  it("says a node's answer cut into the day only when its oldest task could leave a gap in it", () => {
    const H = 3_600_000;
    const now = 100 * H;
    const from = now - 24 * H;
    // Eleven hourly jobs: the newest 500 reach back some 45 hours.
    const spread = (hours: number, n = PROXMOX_BACKUP_LIMIT) =>
      Array.from({ length: n }, (_, i) => {
        const start = (now - (i * hours * H) / (n - 1)) / 1000;
        return { ...task("vzdump", "", start + 300, "OK"), starttime: start };
      });
    expect(cutIntoDay(spread(45), from)).toBe(false);
    // All within the day: there may be more of it.
    expect(cutIntoDay(spread(20), from)).toBe(true);
    // The oldest ended before the day, but near enough that one begun
    // earlier could have run on into it.
    expect(cutIntoDay(spread(30), from)).toBe(true);
    // Short of the most asked, the answer is whole.
    expect(cutIntoDay(spread(20, PROXMOX_BACKUP_LIMIT - 1), from)).toBe(false);
    // With no end, its start is taken.
    const unended = spread(45).map((t) => ({ ...t, endtime: undefined }));
    expect(cutIntoDay(unended, from)).toBe(false);
  });

  // #651's review: backups are listed apart, so the day's are left out
  // before the cap, which then counts only what the page shows; older
  // failed ones are kept, for information.
  it("leaves the day's backups out of the failed tasks before it caps them, and keeps older ones", () => {
    const tasks = mapProxmoxTasks(
      [
        {
          node: "pve1",
          tasks: [
            ...Array.from({ length: 80 }, (_, i) => task("vzdump", "", 5000 + i, "job errors")),
            ...Array.from({ length: 55 }, (_, i) => task("qmstart", "101", 1000 + i, "start failed")),
          ],
        },
      ],
      new Map(),
      5000 * 1000
    );
    expect(tasks).toHaveLength(50);
    expect(tasks.every((t) => t.type === "qmstart")).toBe(true);
    const older = mapProxmoxTasks([{ node: "pve1", tasks: [task("vzdump", "", 900, "job errors"), task("vzdump", "", 1100, "job errors")] }], new Map(), 1000 * 1000);
    expect(older.map((t) => t.at)).toEqual([900_000]);
  });

  it("lists the tasks that failed, newest first, and not those that ended with warnings", () => {
    const tasks = mapProxmoxTasks(
      [{ node: "pve1", tasks: [task("qmstart", "104", 1000, "start failed: QEMU exited with code 1"), task("vzdump", "", 2000, "WARNINGS: 1"), task("aptupdate", "", 3000, "command failed")] }],
      new Map([[104, "windows-11"]]),
      0
    );
    expect(tasks.map((t) => [t.type, t.guest, t.status])).toEqual([
      ["aptupdate", null, "command failed"],
      ["qmstart", "windows-11", "start failed: QEMU exited with code 1"],
    ]);
  });
});

const snap = (over: Partial<ProxmoxSnapshot> = {}): ProxmoxSnapshot => ({
  version: "9.1.4",
  release: "9.1",
  cluster: { name: "homelab", quorate: true, standalone: false, local: "pve1" },
  nodes: mapProxmoxNodes([node("pve1"), node("pve2")], null),
  guests: { running: 3, total: 4, vms: 2, vmsRunning: 2, containers: 2, containersRunning: 1, templates: 0 },
  haErrors: [],
  storages: [],
  storageCount: 0,
  backups: [],
  backupsFrom: 0,
  backupCount: 0,
  ...over,
});

describe("what's wrong", () => {
  it("says nothing of a cluster that's well, or of a guest that's stopped", () => {
    expect(proxmoxProblemList(snap())).toEqual([]);
    expect(proxmoxTrouble(snap())).toBeUndefined();
  });

  it("names each problem in a sentence, and in a line that fits a card", () => {
    const s = snap({
      cluster: { name: "homelab", quorate: false, standalone: false, local: "pve1" },
      nodes: mapProxmoxNodes([node("pve1"), node("pve2", { status: "offline" })], null),
      haErrors: [{ vmid: 200, kind: "lxc", name: "dns", node: "pve2" }],
      backups: [{ key: "pve2/UPID:a", node: "pve2", vmid: null, guest: null, startedAt: 1, at: 1, outcome: "failed", status: "job errors" }],
      storages: mapProxmoxStorages([storage("local-zfs", "pve1", { disk: 93e9 })]).storages,
    });
    const problems = proxmoxProblemList(s);
    expect(problems.map((p) => p.says)).toEqual([
      "The cluster has lost quorum",
      "Node pve2 is offline",
      "dns (CT 200) is in HA's error state",
      "A backup on pve2 failed in the last day",
      "Storage local-zfs on pve1 is 93% full",
    ]);
    for (const p of problems) expect(p.line.length).toBeLessThanOrEqual(34);
    expect(proxmoxTrouble(s)).toBe(
      "The cluster has lost quorum, and node pve2 is offline, and dns (CT 200) is in HA's error state, and a backup on pve2 failed in the last day, and storage local-zfs on pve1 is 93% full"
    );
  });

  it("counts several of a kind, and names a guest's own backup", () => {
    const s = snap({
      nodes: mapProxmoxNodes([node("pve1", { status: "offline" }), node("pve2", { status: "offline" }), node("pve3", { status: "offline" })], null),
      backups: [
        { key: "pve1/UPID:a", node: "pve1", vmid: 104, guest: "windows-11", startedAt: 1, at: 1, outcome: "failed", status: "x" },
        { key: "pve2/UPID:b", node: "pve2", vmid: null, guest: null, startedAt: 1, at: 1, outcome: "failed", status: "x" },
      ],
    });
    expect(proxmoxProblemList(s).map((p) => [p.says, p.line])).toEqual([
      ["pve1 and 2 more nodes are offline", "3 nodes are offline"],
      ["2 backups failed in the last day", "2 backups failed"],
    ]);
    expect(proxmoxProblemList(snap({ backups: [s.backups[0]] }))[0].says).toBe("A backup of windows-11 (104) on pve1 failed in the last day");
    // A node not read whole may have more: "at least", one included.
    expect(proxmoxProblemList(snap({ backups: s.backups, backupsCut: ["pve1"] })).at(-1)?.says).toBe("At least 2 backups failed in the last day");
    expect(proxmoxProblemList(snap({ backups: [s.backups[0]], backupsCut: ["pve1"] })).map((p) => [p.says, p.line])).toEqual([
      ["At least 1 backup failed in the last day", "1+ backup failed"],
    ]);
  });

  // #651's review: a node not read whole, with no failure seen, read "OK".
  it("says what isn't known of a node not read whole, and nothing red, when none failed of those read", () => {
    const ok = { key: "pve1/1/UPID:a", node: "pve1", vmid: null, guest: null, startedAt: 1, at: 1, outcome: "ok" as const, status: "OK" };
    expect(proxmoxBackupsUnsure(snap({ backups: [ok], backupsCut: ["pve1"] }))).toBe("Not all of pve1's backups in the last day could be read");
    expect(proxmoxBackupsUnsure(snap({ backups: [], backupsCut: ["pve1", "pve2"] }))).toBe("Not all of pve1's and pve2's backups in the last day could be read");
    expect(proxmoxProblemList(snap({ backups: [ok], backupsCut: ["pve1"] }))).toEqual([]);
    expect(proxmoxBackupsUnsure(snap({ backups: [ok] }))).toBeNull();
  });

  // #651's try-out: a token that could read none of these looked healthy.
  it("says what can't be watched as it wasn't read: what the token may not, and what didn't answer", () => {
    expect(proxmoxPartsNotRead({})).toEqual([]);
    expect(proxmoxPartsNotRead({ refused: { cluster: "x", storages: "x" }, unread: ["cluster", "storages"] })).toEqual([
      {
        says: `The token can't read the cluster's status and the storages, so quorum and storages can't be watched: ${GIVE_AUDITOR}`,
        line: "Token can't read 2 parts",
      },
    ]);
    expect(proxmoxPartsNotRead({ refused: { nodes: "x" }, unread: ["nodes", "guests"] })).toEqual([
      { says: `The token can't read the nodes' tasks, so backups can't be watched: ${GIVE_AUDITOR}`, line: "Token can't read tasks" },
      { says: "Proxmox VE didn't answer for the VMs and containers this time, so guests under HA can't be watched until it does", line: "Couldn't read guests" },
    ]);
  });

  // #651's review: a node online whose list didn't come back (a timeout,
  // an error) read "OK" with nothing amber.
  it("counts a node online whose backups didn't come back as not read, and an offline one apart", () => {
    const ok = { key: "pve1/1/UPID:a", node: "pve1", vmid: null, guest: null, startedAt: 1, at: 1, outcome: "ok" as const, status: "OK" };
    const failed = { ...ok, key: "pve1/1/UPID:b", outcome: "failed" as const, status: "job errors" };
    expect(proxmoxBackupsUnsure(snap({ backups: [ok], unread: ["backups:pve2"] }))).toBe("Not all of pve2's backups in the last day could be read");
    expect(proxmoxProblemList(snap({ backups: [ok], unread: ["backups:pve2"] }))).toEqual([]);
    // Beside one not read whole, both named.
    expect(proxmoxBackupsUnsure(snap({ backups: [ok], unread: ["backups:pve2"], backupsCut: ["pve1"] }))).toBe(
      "Not all of pve1's and pve2's backups in the last day could be read"
    );
    // A failure seen is at least that.
    expect(proxmoxProblemList(snap({ backups: [failed], unread: ["backups:pve2"] })).map((p) => p.says)).toEqual(["At least 1 backup failed in the last day"]);
    // An offline node is red as that, and its backups no more than unread.
    const offline = snap({ nodes: mapProxmoxNodes([node("pve1"), node("pve2", { status: "offline" })], null), backups: [ok], unread: ["backups:pve2"] });
    expect(proxmoxBackupsUnsure(offline)).toBeNull();
    expect(proxmoxProblemList(offline).map((p) => p.says)).toEqual(["Node pve2 is offline"]);
  });

  it("weighs each node's CPU by its CPUs, across the nodes online", () => {
    const nodes = mapProxmoxNodes([node("pve1", { cpu: 0.5, maxcpu: 4 }), node("pve2", { cpu: 0.1, maxcpu: 12 }), node("pve3", { status: "offline", cpu: 1 })], null);
    expect(clusterUse(nodes)).toMatchObject({ cpu: 0.2, cpus: 16, mem: 0.25 });
  });
});

describe("the sample Proxmox VE", () => {
  let server: { base: string; close: () => Promise<void> };
  beforeAll(async () => {
    server = await startFakeServices();
  });
  afterAll(() => server.close());
  const cfg = () => ({ url: `${server.base}/proxmox`, username: PROXMOX_TOKEN, apiKey: FAKE_KEY });

  it("is read whole, a shared storage once, and its failed backup said", async () => {
    const d = await getProxmoxDetail(cfg());
    expect(d.cluster).toEqual({ name: "homelab", quorate: true, standalone: false, local: "pve1" });
    expect(d.nodes.map((n) => [n.name, n.online])).toEqual([
      ["pve1", true],
      ["pve2", true],
      ["pve3", true],
    ]);
    expect(d.guests).toEqual({ running: 17, total: 20, vms: 9, vmsRunning: 7, containers: 11, containersRunning: 10, templates: 2 });
    expect(d.guestList).toHaveLength(20);
    // Two of a node's own on each of three nodes, and two shared.
    expect(d.storageCount).toBe(8);
    expect(d.storages.filter((s) => s.shared).map((s) => s.key)).toEqual(["nas-nfs", "pbs"]);
    expect(proxmoxProblemList(d).map((p) => p.says)).toEqual(["A backup on pve2 failed in the last day"]);
    expect(d.backups.map((b) => [b.node, b.vmid, b.outcome])).toEqual([
      ["pve2", null, "failed"],
      ["pve1", 100, "ok"],
      ["pve1", null, "ok"],
      ["pve3", null, "warnings"],
    ]);
    expect(d.versions).toEqual({ pve1: "9.1.4", pve2: "9.1.4", pve3: "9.0.11" });
    // The night before's failed backup is among them, for information.
    expect(d.failedTasks.map((t) => t.type)).toEqual(["vzdump", "qmstart", "vzmigrate"]);
    // How many in all, beside those listed.
    expect(d.backupCount).toBe(4);
    expect(d.failedTaskCount).toBe(3);
    expect(d.failedTasksCut).toBeUndefined();
    expect(d.unread).toBeUndefined();
  });

  it("counts on Test connection what the card and the page count", async () => {
    const s = await getProxmoxSnapshot(cfg());
    expect(await probeProxmox(cfg())).toEqual({
      ok: true,
      detail: `Proxmox VE 9.1.4 on pve1: cluster homelab, 3 of 3 nodes online, quorate, ${s.guests.running} of ${s.guests.total} guests running`,
    });
  });

  // #651's try-out: Proxmox VE 7.4 connected with nothing said, though
  // CtrlCenter is checked against 8.0 and later.
  it("says a Proxmox VE older than it's checked against is that, and connects", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      new URL(url).pathname.endsWith("/api2/json/version")
        ? Promise.resolve(Response.json({ data: { version: "7.4-17", release: "7.4", repoid: "a1b2c3d4" } }))
        : real(url, init)
    );
    expect(await probeProxmox(cfg())).toMatchObject({
      ok: true,
      detail: expect.stringMatching(/^Proxmox VE 7\.4-17 on pve1: .*\. Proxmox VE 7\.4 is older than 8\.0, the oldest CtrlCenter is checked against: it may work, but isn't checked$/),
    });
    vi.unstubAllGlobals();
    expect((await probeProxmox(cfg())).detail).not.toMatch(/older than/);
  });

  it("turns down a wrong secret in a refused key's words", async () => {
    expect(await probeProxmox({ ...cfg(), apiKey: "wrong" })).toEqual({ ok: false, error: INVALID_TOKEN });
  });
});

describe("a Proxmox VE that answers otherwise", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    insecure.mockReset();
  });
  const cfg = { url: "https://pve.lan:8006", username: PROXMOX_TOKEN, apiKey: FAKE_KEY };
  // Each path's answer: the sample's, unless it's given here.
  const answer = (by: Record<string, { status: number; body: unknown }> = {}) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        const u = new URL(url);
        const path = u.pathname.replace(/^\/api2\/json/, "");
        const given = by[path] ?? proxmoxAnswer(path, u.searchParams, (init.headers as Record<string, string>).Authorization);
        return new Response(typeof given.body === "string" ? given.body : JSON.stringify(given.body), { status: given.status });
      })
    );

  it("leaves out the cluster's status the token can't read, and says what it needs", async () => {
    answer({ "/cluster/status": { status: 403, body: { data: null } } });
    const s = await getProxmoxSnapshot(cfg);
    expect(s.cluster).toEqual({ name: null, quorate: null, standalone: null, local: null });
    expect(s.unread).toContain("cluster");
    expect(s.refused?.cluster).toBe(`The token can't read the cluster's status: ${GIVE_AUDITOR}`);
    expect(s.nodes.every((n) => n.online === true)).toBe(true);
    // It connects, and says apart what won't be watched (#651's try-out).
    expect(await probeProxmox(cfg)).toEqual({
      ok: true,
      detail: "Proxmox VE 9.1.4: 3 of 3 nodes online, 17 of 20 guests running",
      warning: `The token can't read the cluster's status, so quorum can't be watched: ${GIVE_AUDITOR}`,
    });
  });

  it("tells guests it can't see from none, by what the token may read", async () => {
    const only = (kept: string[]) => ({
      "/cluster/resources": { status: 200, body: { data: (proxmoxAnswer("/cluster/resources").body as { data: { type: string }[] }).data.filter((r) => kept.includes(r.type)) } },
    });
    answer({ ...only(["node", "storage"]), "/access/permissions": { status: 200, body: { data: { "/vms": {} } } } });
    const refused = await getProxmoxSnapshot(cfg);
    expect(refused.refused?.guests).toMatch(/^The token can't read the VMs and containers/);
    expect(refused.unread).toContain("guests");
    expect(await probeProxmox(cfg)).toMatchObject({
      detail: "Proxmox VE 9.1.4 on pve1: cluster homelab, 3 of 3 nodes online, quorate",
      warning: expect.stringMatching(/^The token can't read the VMs and containers, so guests under HA can't be watched: in Proxmox VE/),
    });
    // With VM.Audit, none is none.
    answer(only(["node", "storage"]));
    const none = await getProxmoxSnapshot(cfg);
    expect(none.refused).toBeUndefined();
    expect(none.guests.total).toBe(0);
  });

  it("says when the token can't read the nodes' tasks, rather than that nothing was backed up", async () => {
    answer({
      "/nodes/pve1/tasks": { status: 200, body: { data: [] } },
      "/nodes/pve2/tasks": { status: 200, body: { data: [] } },
      "/nodes/pve3/tasks": { status: 200, body: { data: [] } },
      "/access/permissions": { status: 200, body: { data: { "/nodes": { "VM.Audit": 1 } } } },
    });
    const s = await getProxmoxSnapshot(cfg);
    expect(s.refused?.nodes).toMatch(/^The token can't read the nodes' tasks/);
    expect(s.backups).toEqual([]);
  });

  it("asks no offline node for its backups, and keeps a node that didn't answer apart", async () => {
    answer({
      "/cluster/status": {
        status: 200,
        body: {
          data: [
            { type: "cluster", id: "cluster", name: "homelab", quorate: 1 },
            { type: "node", id: "node/pve1", name: "pve1", local: 1, online: 1 },
            { type: "node", id: "node/pve2", name: "pve2", online: 1 },
            { type: "node", id: "node/pve3", name: "pve3", online: 0 },
          ],
        },
      },
      "/nodes/pve2/tasks": { status: 595, body: { data: null } },
    });
    const s = await getProxmoxSnapshot(cfg);
    const asked = (vi.mocked(fetch).mock.calls as [string][]).map(([url]) => new URL(url).pathname).filter((p) => p.endsWith("/tasks"));
    expect(asked).toEqual(["/api2/json/nodes/pve1/tasks", "/api2/json/nodes/pve2/tasks"]);
    expect(s.unread).toEqual(["backups:pve2"]);
    expect(s.backups.map((b) => [b.node, b.vmid])).toEqual([
      ["pve1", 100],
      ["pve1", null],
    ]);
    expect(proxmoxProblemList(s).map((p) => p.says)).toEqual(["Node pve3 is offline"]);
  });

  it("asks each node for the last day's backups, and says which reached the most it asks for", async () => {
    const now = Math.floor(Date.now() / 1000);
    const many = Array.from({ length: PROXMOX_BACKUP_LIMIT }, (_, i) => task("vzdump", String(100 + i), now - i, i === 50 ? "job errors" : "OK"));
    answer({ "/nodes/pve1/tasks": { status: 200, body: { data: many } } });
    const s = await getProxmoxSnapshot(cfg);
    const asked = (vi.mocked(fetch).mock.calls as [string][]).map(([url]) => new URL(url)).filter((u) => u.pathname.endsWith("/tasks"));
    // Asked from two days back, as Proxmox VE lists them by their start;
    // shown from one day back, by their end.
    expect(Math.abs(now - PROXMOX_BACKUP_ASK_HOURS * 3600 - Number(asked[0].searchParams.get("since")))).toBeLessThan(60);
    expect(Math.abs(Date.now() - PROXMOX_BACKUP_HOURS * 3_600_000 - s.backupsFrom)).toBeLessThan(60_000);
    expect(asked[0].searchParams.get("limit")).toBe(String(PROXMOX_BACKUP_LIMIT));
    expect(asked[0].searchParams.get("typefilter")).toBe("vzdump");
    expect(s.backupsCut).toEqual(["pve1"]);
    expect(s.backups.filter((b) => b.node === "pve1" && b.outcome === "failed").map((b) => b.vmid)).toEqual([150]);
  });

  it("says when the last backup ended, past the day too", async () => {
    const now = Math.floor(Date.now() / 1000);
    answer({ "/nodes/pve1/tasks": { status: 200, body: { data: [task("vzdump", "101", now - 30 * 3600, "job errors"), task("vzdump", "102", now - 40 * 3600, "OK")] } }, "/nodes/pve2/tasks": { status: 200, body: { data: [] } }, "/nodes/pve3/tasks": { status: 200, body: { data: [] } } });
    const s = await getProxmoxSnapshot(cfg);
    expect(s.backups).toEqual([]);
    expect(s.lastBackup).toBe((now - 30 * 3600) * 1000);
    expect(lastBackupEnded([{ tasks: [] }])).toBeNull();
  });

  it("reads a busy node whole when its answer reaches back past the day", async () => {
    const now = Math.floor(Date.now() / 1000);
    // 500 backups across the last 45 hours, one failing an hour ago.
    const busy = Array.from({ length: PROXMOX_BACKUP_LIMIT }, (_, i) => {
      const start = now - Math.round((i * 45 * 3600) / (PROXMOX_BACKUP_LIMIT - 1));
      return { ...task("vzdump", String(100 + (i % 11)), start + 120, i === 11 ? "job errors" : "OK"), starttime: start };
    });
    answer({ "/nodes/pve1/tasks": { status: 200, body: { data: busy } } });
    const s = await getProxmoxSnapshot(cfg);
    expect(s.backupsCut).toBeUndefined();
    expect(proxmoxBackupsUnsure(s)).toBeNull();
    expect(s.backups.filter((b) => b.node === "pve1" && b.outcome === "failed")).toHaveLength(1);
  });

  it("names a refused token, an address with no API, a page that isn't it, and a redirect elsewhere", async () => {
    answer({ "/nodes": { status: 401, body: { data: null } } });
    expect(await probeProxmox(cfg)).toEqual({ ok: false, error: INVALID_TOKEN });
    answer({ "/nodes": { status: 404, body: "<html>Not found</html>" } });
    expect(await probeProxmox(cfg)).toEqual({ ok: false, error: NO_API });
    answer({ "/nodes": { status: 200, body: "<!doctype html><title>Sign in</title>" } });
    expect(await probeProxmox(cfg)).toEqual({ ok: false, error: NOT_API });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://auth.example.com/login" } })));
    expect(await probeProxmox(cfg)).toEqual({ ok: false, error: REDIRECTED_ELSEWHERE });
  });

  // #651's review: Proxmox VE's own page puts its view after a # in the
  // address bar, and that address pasted whole read its sign-in page.
  it("reads an address copied from Proxmox VE's address bar", async () => {
    expect(proxmoxBase("https://pve.lan:8006/#v1:0:=node%2Fpve1:4:::::::")).toBe("https://pve.lan:8006");
    expect(proxmoxBase("https://lab.example.com/pve/?x=1#v1")).toBe("https://lab.example.com/pve");
    answer();
    expect((await probeProxmox({ ...cfg, url: "https://pve.lan:8006/#v1:0:18:4:::::::" })).ok).toBe(true);
    expect((vi.mocked(fetch).mock.calls[0] as [string])[0]).toMatch(/^https:\/\/pve\.lan:8006\/api2\/json\//);
  });

  it("says what to change about a certificate, and about an http address", async () => {
    const failing = (code: string) =>
      vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(Object.assign(new TypeError("fetch failed"), { cause: { code } }))));
    failing("DEPTH_ZERO_SELF_SIGNED_CERT");
    expect((await probeProxmox(cfg)).error).toBe(
      "Certificate not trusted: Proxmox VE makes its own certificate, so turn on Allow self-signed certificate, or give Proxmox VE one CtrlCenter trusts"
    );
    // An http address that meets a certificate was sent on to https.
    failing("DEPTH_ZERO_SELF_SIGNED_CERT");
    expect((await probeProxmox({ ...cfg, url: "http://pve.lan:8006" })).error).toBe(USE_HTTPS);
    // Plain http to its https port.
    failing("ECONNRESET");
    expect((await probeProxmox({ ...cfg, url: "http://pve.lan:8006" })).error).toBe(`Connection dropped: ${USE_HTTPS}`);
    // Elsewhere, a dropped connection is only that.
    failing("ECONNRESET");
    expect((await probeProxmox({ ...cfg, url: "http://proxmox.lan" })).error).toBe("Connection dropped");
  });

  it("says a redirect its own https request meets", async () => {
    const at = (location: string) => insecure.mockResolvedValue({ status: 302, ok: false, setCookie: [], header: (h: string) => (h === "location" ? location : null), text: "" });
    at("https://pve.example.com/api2/json/nodes");
    expect(await probeProxmox({ ...cfg, allowInsecureTls: true })).toEqual({ ok: false, error: REDIRECTED_ELSEWHERE });
    at("/login");
    expect((await probeProxmox({ ...cfg, allowInsecureTls: true })).error).toMatch(/^This address sends CtrlCenter on to https:\/\/pve\.lan:8006\/login, not to Proxmox VE's API/);
    expect(redirectedTo("http://pve.lan", "http://pve.lan/api2/json/nodes", "https://pve.lan/api2/json/nodes")).toBe(USE_HTTPS);
  });

  it("goes its own way over https when told to allow its certificate, with the token in its header", async () => {
    insecure.mockImplementation(async (url: string) => {
      const u = new URL(url);
      const { status, body } = proxmoxAnswer(u.pathname.replace(/^\/api2\/json/, ""), u.searchParams);
      return { status, ok: status === 200, setCookie: [], header: () => null, text: JSON.stringify(body) };
    });
    const s = await getProxmoxSnapshot({ ...cfg, allowInsecureTls: true });
    expect(s.guests.total).toBe(20);
    const [url, init] = insecure.mock.calls[0];
    expect(url).toMatch(/^https:\/\/pve\.lan:8006\/api2\/json\//);
    expect(init).toMatchObject({ method: "GET", headers: { Authorization: `PVEAPIToken=${PROXMOX_TOKEN}=${FAKE_KEY}` } });
  });
});
