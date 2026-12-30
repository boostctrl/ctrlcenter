import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ProxmoxDetail as ProxmoxDetailData, ProxmoxGuest } from "@/lib/services/proxmox";
import { MonitorIntegrationContext } from "../actions";
import ProxmoxDetail from "./ProxmoxDetail";

// Proxmox VE's page (#651): the cluster, its nodes, storages, backups,
// failed tasks and guests, and what it couldn't read said as that.

const GB = 1024 ** 3;
const guest = (vmid: number, name: string, over: Partial<ProxmoxGuest> = {}): ProxmoxGuest => ({
  id: `qemu/${vmid}`,
  vmid,
  kind: "qemu",
  name,
  node: "pve1",
  status: "running",
  running: true,
  cpu: 0.12,
  cpus: 4,
  mem: 2 * GB,
  maxmem: 8 * GB,
  uptime: 3 * 86_400,
  ha: null,
  ...over,
});

const data = (over: Partial<ProxmoxDetailData> = {}): ProxmoxDetailData => ({
  version: "9.1.4",
  release: "9.1",
  cluster: { name: "homelab", quorate: true, standalone: false, local: "pve1" },
  nodes: [
    { name: "pve1", online: true, cpu: 0.2, cpus: 16, mem: 64 * GB, maxmem: 128 * GB, uptime: 41 * 86_400 },
    { name: "pve2", online: true, cpu: 0.4, cpus: 8, mem: 16 * GB, maxmem: 64 * GB, uptime: 41 * 86_400 },
  ],
  guests: { running: 2, total: 3, vms: 2, vmsRunning: 1, containers: 1, containersRunning: 1, templates: 1 },
  haErrors: [],
  storages: [
    { key: "local-zfs@pve2", name: "local-zfs", node: "pve2", shared: false, type: "zfspool", status: "available", used: 860e9, size: 1e12, usedRatio: 0.86 },
    { key: "nas", name: "nas", node: null, shared: true, type: "nfs", status: "available", used: 7.2e12, size: 10e12, usedRatio: 0.72 },
    { key: "iso@pve1", name: "iso", node: "pve1", shared: false, type: "cifs", status: "unknown", used: null, size: null, usedRatio: null },
  ],
  storageCount: 3,
  backupsFrom: 0,
  backupCount: 3,
  backups: [
    { key: "pve2/UPID:a", node: "pve2", vmid: null, guest: null, startedAt: null, at: null, outcome: "failed", status: "job errors" },
    { key: "pve1/UPID:b", node: "pve1", vmid: 100, guest: "home-assistant", startedAt: null, at: null, outcome: "ok", status: "OK" },
    { key: "pve1/UPID:c", node: "pve1", vmid: null, guest: null, startedAt: null, at: null, outcome: "warnings", status: "WARNINGS: 1" },
  ],
  guestList: [guest(101, "web"), guest(102, "windows-11", { running: false, status: "stopped" }), guest(200, "dns", { kind: "lxc", id: "lxc/200", ha: "started" })],
  failedTasks: [
    { upid: "u2", node: "pve1", type: "qmstart", id: "102", guest: "windows-11", status: "start failed: QEMU exited with code 1", user: "root@pam", at: null },
  ],
  failedTaskCount: 1,
  versions: { pve1: "9.1.4", pve2: "9.0.11" },
  ...over,
});

const mount = (d: ProxmoxDetailData) =>
  render(
    <MonitorIntegrationContext.Provider value="pve">
      <ProxmoxDetail data={d} />
    </MonitorIntegrationContext.Provider>
  );
const section = (name: string) => screen.getByRole("region", { name });

describe("ProxmoxDetail (#651)", () => {
  afterEach(() => vi.unstubAllGlobals());

  // #651's try-out: "Quorate" read with a red "2 backups failed" under it.
  it("names only the cluster's own problems under the Cluster tile", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(
      data({
        nodes: [...data().nodes, { name: "pve3", online: false, cpu: null, cpus: null, mem: null, maxmem: null, uptime: null }],
        storages: [{ key: "nas", name: "nas", node: null, shared: true, type: "nfs", status: "available", used: 96, size: 100, usedRatio: 0.96 }],
      })
    );
    expect(screen.getByText("Quorate").closest("div")!.textContent).toContain("pve3 is offline");
    expect(screen.getByText("Quorate").closest("div")!.textContent).not.toMatch(/backup|nas/i);
  });

  it("says a failed backup under Backups, and lists it and the failed task", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data());
    // Under its own tile, not the cluster's (#651's try-out).
    expect(screen.getByText("1 failed")).toBeTruthy();
    expect(screen.queryByText("Backup on pve2 failed")).toBeNull();
    expect(screen.getByText("Quorate").closest("div")!.textContent).toContain("homelab");
    const backups = within(section("Backups"));
    // Each task on its own, the failed first; warnings aren't a failure.
    expect(backups.getAllByRole("listitem").map((li) => li.querySelector("p")?.textContent)).toEqual([
      "Backup on pve2",
      "Backup of home-assistant (100) on pve1",
      "Backup on pve1",
    ]);
    expect(within(backups.getAllByRole("listitem")[0]).getByText("Failed")).toBeTruthy();
    expect(within(backups.getAllByRole("listitem")[2]).getByText("Warnings")).toBeTruthy();
    expect(backups.getByText(/^Each backup task of the last day, the failed first\. A failure counts for a day/)).toBeTruthy();
    const tasks = within(section("Failed tasks"));
    expect(tasks.getByText("VM start: windows-11 (102)")).toBeTruthy();
    expect(tasks.getByText(/for information: what failed may have been done since/)).toBeTruthy();
  });

  // #1482
  it("is amber for a day with no backup only while there's an alert for that", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const amber = (over: Partial<ProxmoxDetailData>) => {
      const { unmount } = mount(data({ backups: [], backupCount: 0, backupsFrom: 100 * 3_600_000, lastBackup: 90 * 3_600_000, ...over }));
      const value = screen.getByText("None");
      const is = value.closest("div")!.innerHTML.includes("text-status-warning");
      unmount();
      return is;
    };
    expect(amber({})).toBe(false);
    expect(amber({ noBackupAfter: 180 })).toBe(true);
    // Its wait isn't over.
    expect(amber({ noBackupAfter: 1440 })).toBe(false);
  });

  it("lists each node with its version, each storage the fullest first, and the guests", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data());
    const nodes = within(section("Nodes"));
    expect(nodes.getByText("Cluster homelab: quorate.")).toBeTruthy();
    expect(nodes.getByText(/^Proxmox VE 9\.0\.11 · up/)).toBeTruthy();
    const storage = within(section("Storage"));
    expect(storage.getAllByRole("listitem").map((li) => li.querySelector("p")?.textContent)).toEqual(["local-zfs on pve2", "nas", "iso on pve1"]);
    expect(storage.getByText("cifs · No space reported (Proxmox VE says unknown)")).toBeTruthy();
    const guests = within(section("VMs and containers"));
    expect(guests.getByText("2 VMs, 1 container; 1 template not counted. Running first, by name.")).toBeTruthy();
    expect(within(guests.getByText("dns").closest("li")!).getByText("HA")).toBeTruthy();
    expect(within(guests.getByText("windows-11").closest("li")!).getByText("Stopped")).toBeTruthy();
  });

  it("shows a long list's first rows, and the rest on asking", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const many = Array.from({ length: 40 }, (_, i) => guest(100 + i, `vm-${i}`));
    mount(data({ guestList: many, guests: { running: 40, total: 40, vms: 40, vmsRunning: 40, containers: 0, containersRunning: 0, templates: 0 } }));
    const guests = within(section("VMs and containers"));
    expect(guests.getAllByRole("listitem")).toHaveLength(25);
    await userEvent.click(guests.getByRole("button", { name: "Show all 40" }));
    expect(guests.getAllByRole("listitem")).toHaveLength(40);
  });

  // #651's try-out: "Backups 50 / Show all 50" with 60, "Failed tasks 50"
  // with 70, and "The first 200 of 320" whose button said "Show all 200".
  it("says what's listed out of how many, and names the button for what it shows", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const backup = (i: number) => ({ key: `pve1/${i}/UPID:${i}`, node: "pve1", vmid: null, guest: null, startedAt: null, at: null, outcome: "ok" as const, status: "OK" });
    const failedTask = (i: number) => ({ upid: `u${i}`, node: "pve1", type: "qmstart", id: "101", guest: "web", status: "start failed", user: "root@pam", at: null });
    const many = Array.from({ length: 200 }, (_, i) => guest(100 + i, `vm-${i}`));
    mount(
      data({
        backups: Array.from({ length: 50 }, (_, i) => backup(i)),
        backupCount: 60,
        failedTasks: Array.from({ length: 50 }, (_, i) => failedTask(i)),
        failedTaskCount: 70,
        guestList: many,
        guests: { running: 320, total: 320, vms: 320, vmsRunning: 320, containers: 0, containersRunning: 0, templates: 0 },
      })
    );
    const backups = within(section("Backups"));
    expect(backups.getByText("60")).toBeTruthy();
    expect(backups.getByText(/50 of 60 are listed: every one that failed, and the newest of the rest\./)).toBeTruthy();
    expect(backups.getByRole("button", { name: "Show 50 of 60" })).toBeTruthy();
    const tasks = within(section("Failed tasks"));
    expect(tasks.getByText("70")).toBeTruthy();
    expect(tasks.getByText(/The newest 50 of 70 are listed\./)).toBeTruthy();
    expect(tasks.getByRole("button", { name: "Show 50 of 70" })).toBeTruthy();
    const guests = within(section("VMs and containers"));
    expect(guests.getByText(/The first 200 of 320 are listed/)).toBeTruthy();
    await userEvent.click(guests.getByRole("button", { name: "Show 200 of 320" }));
    expect(guests.getAllByRole("listitem")).toHaveLength(200);
  });

  // #651's try-out: an old backup among the failed tasks read just "Backup".
  it("names an older failed backup's guest or node, as the day's are", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const old = (id: string, guestName: string | null) => ({ upid: `u${id}`, node: "pve2", type: "vzdump", id, guest: guestName, status: "job errors", user: "root@pam", at: null });
    mount(data({ failedTasks: [old("", null), old("104", "windows-11")], failedTaskCount: 2 }));
    const tasks = within(section("Failed tasks"));
    expect(tasks.getByText("Backup on pve2")).toBeTruthy();
    expect(tasks.getByText("Backup of windows-11 (104) on pve2")).toBeTruthy();
  });

  // #651's try-out: errors cut short on a desktop, columns that left a
  // screenful of nothing, pills at two widths, and a phone's dot beside the
  // second line.
  it("wraps a failure's words, stacks each column, and keeps a guest's dot and pills with its name", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data());
    const failed = within(section("Backups")).getByText("Backup on pve2").closest("li")!;
    for (const p of failed.querySelectorAll("p")) expect(p.className).not.toMatch(/truncate|line-clamp/);
    const task = within(section("Failed tasks")).getByText("VM start: windows-11 (102)").closest("li")!;
    for (const p of task.querySelectorAll("p")) expect(p.className).not.toMatch(/truncate/);
    // Backups over Nodes, Failed tasks over Storage.
    expect(section("Backups").parentElement).toBe(section("Nodes").parentElement);
    expect(section("Failed tasks").parentElement).toBe(section("Storage").parentElement);
    expect(section("Backups").parentElement).not.toBe(section("Failed tasks").parentElement);
    const dns = within(section("VMs and containers")).getByText("dns").closest("li")!;
    expect(dns.firstElementChild!.className).toContain("items-start");
    // A long name in full, its id with it.
    for (const p of dns.querySelectorAll("p")) expect(p.className).not.toMatch(/truncate|line-clamp/);
    expect(within(dns).getByText("CT\u00a0200", { normalizer: (t) => t })).toBeTruthy();
    expect(within(dns).getByText("Running").parentElement).toBe(within(dns).getByText("HA").parentElement);
  });

  it("says what the token can't read, rather than none", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(
      data({
        cluster: { name: null, quorate: null, standalone: null, local: null },
        guests: { running: 0, total: 0, vms: 0, vmsRunning: 0, containers: 0, containersRunning: 0, templates: 0 },
        guestList: [],
        backups: [],
        failedTasks: [],
        unread: ["cluster", "guests"],
        refused: {
          cluster: "The token can't read the cluster's status: give it PVEAuditor",
          guests: "The token can't read the VMs and containers: give it PVEAuditor",
          nodes: "The token can't read the nodes' tasks: give it PVEAuditor",
        },
      })
    );
    // In amber, saying what isn't watched (#651's try-out).
    expect(screen.getByText("The token can't read its status: quorum isn't watched").className).toContain("text-status-warning");
    expect(within(section("VMs and containers")).getByText("The token can't read the VMs and containers: give it PVEAuditor.")).toBeTruthy();
    expect(within(section("Backups")).getByText("The token can't read the nodes' tasks: give it PVEAuditor.")).toBeTruthy();
    expect(screen.queryByText(/^No VMs or containers/)).toBeNull();
  });

  // #651's try-out: "No backups in the last day." / "None." / "No VMs or
  // containers yet." Each says what there's none of, and where or when.
  it("says each empty list the same way, and what it's of", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(
      data({
        backups: [],
        backupCount: 0,
        failedTasks: [],
        failedTaskCount: 0,
        storages: [],
        storageCount: 0,
        guestList: [],
        guests: { running: 0, total: 0, vms: 0, vmsRunning: 0, containers: 0, containersRunning: 0, templates: 2 },
      })
    );
    expect(within(section("Backups")).getByText("No backups in the last day.")).toBeTruthy();
    expect(within(section("Failed tasks")).getByText("No tasks failed in the last 14 days.")).toBeTruthy();
    expect(within(section("Storage")).getByText("No storages in this cluster.")).toBeTruthy();
    expect(within(section("VMs and containers")).getByText("No VMs or containers in this cluster, only 2 templates.")).toBeTruthy();
    expect(screen.getByText("No backups in the last day", { selector: "span" })).toBeTruthy();
  });

  it("says an offline node's backups weren't read, and a node on its own", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(
      data({
        cluster: { name: null, quorate: null, standalone: true, local: "pve" },
        nodes: [{ name: "pve", online: true, cpu: 0.1, cpus: 4, mem: GB, maxmem: 8 * GB, uptime: 60 }],
        backups: [],
      })
    );
    expect(screen.getByText("Single node")).toBeTruthy();
    expect(within(section("Nodes")).getByText("A single node, not in a cluster.")).toBeTruthy();
    expect(within(section("Backups")).getByText("No backups in the last day.")).toBeTruthy();
  });

  it("says a node had more backups than were read", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data({ backupsCut: ["pve1"] }));
    expect(screen.getByText("1+ failed")).toBeTruthy();
    expect(within(section("Backups")).getByText(/Not all of pve1's could be read: CtrlCenter reads up to 500 of a node's in two days, so at least these failed\./)).toBeTruthy();
  });

  // #651's review: a node online whose list didn't come back read "OK".
  it("says a node online whose backups didn't come back wasn't read, rather than OK", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const d = data();
    mount({ ...d, backups: d.backups.filter((b) => b.outcome !== "failed"), unread: ["backups:pve2"] });
    const stat = screen.getByText("Not all read").closest("div")!;
    expect(stat.textContent).toContain("pve2's couldn't all be read");
    expect(within(section("Backups")).getByText(/The backups on pve2 couldn't be read: not every node answered\./)).toBeTruthy();
  });

  // #651's review: with none failed of those read, it read "OK".
  it("says what isn't known of a node not read whole, none failed of those read", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const d = data();
    mount({ ...d, backups: d.backups.filter((b) => b.outcome !== "failed"), backupsCut: ["pve1"] });
    const stat = screen.getByText("Not all read").closest("div")!;
    expect(stat.textContent).toContain("pve1's couldn't all be read");
    expect(stat.textContent).not.toMatch(/\bOK\b/);
  });
});
