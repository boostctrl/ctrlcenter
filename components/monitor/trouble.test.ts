import { describe, it, expect } from "vitest";
import type { MonitorEntry } from "@/lib/monitor";
import { amberCounts, detailLevel, integrationTrouble, stopsDownloads, worthALook } from "./trouble";
import { GLANCES, PUBLIC_GLANCES } from "./glances";

// #804: the *arr warnings that mean nothing can be fetched, and the card's
// health line.
describe("an *arr's warnings", () => {
  it("count as trouble when they stop downloads, and not when they're routine", () => {
    expect(stopsDownloads("Indexer Nyaa is unavailable due to failures for more than 6 hours")).toBe(true);
    expect(stopsDownloads("Indexers unavailable due to failures: Nyaa, 1337x")).toBe(true);
    expect(stopsDownloads("Download client qBittorrent is unavailable due to failures")).toBe(true);
    expect(stopsDownloads("Missing root folder: /tv")).toBe(true);
    expect(stopsDownloads("Root folder /tv does not exist")).toBe(true);
    expect(stopsDownloads("No indexers available with RSS sync enabled, Sonarr will not grab new releases automatically")).toBe(true);
    expect(stopsDownloads("New update is available")).toBe(false);
    expect(stopsDownloads("Branch develop is not a valid release branch")).toBe(false);
  });

  it("are counted on the card whether or not something landed", () => {
    const d = {
      upcoming: [],
      recent: [{ title: "Andor S01E05", event: "Imported", at: Date.parse("2026-11-14T10:00:00Z") }],
      health: [{ type: "warning" as const, message: "Indexer Nyaa is unavailable" }],
    } as unknown as Parameters<typeof GLANCES.sonarr>[0];
    const g = GLANCES.sonarr(d, Date.parse("2026-11-14T12:00:00Z"));
    expect(g.lines.at(-1)).toBe("1 warning");
    expect(g.alert).toBe(false);
  });
});

// #1131's try-out: a SABnzbd paused on purpose read "needs fixing" in red.
describe("a lighter integration's amber rule", () => {
  const NOW = Date.parse("2026-11-14T12:00:00Z");
  const sab = (trouble: { rule: number; text: string; warn?: true }[]): MonitorEntry =>
    ({
      id: "sab",
      type: "sabnzbd",
      label: "SABnzbd",
      configured: true,
      enabled: true,
      urlSet: true,
      actionsAllowed: false,
      error: null,
      at: NOW,
      data: { fields: [{ label: "Down", value: "0 B/s", number: 0 }], share: null, trouble },
    }) as unknown as MonitorEntry;

  it("is worth a look, and a red one beside it isn't only that", () => {
    expect(integrationTrouble(sab([{ rule: 0, text: "Downloads are paused", warn: true }]), NOW)).toEqual([
      { kind: "health", tone: "warn", message: "Downloads are paused" },
    ]);
    expect(worthALook(sab([{ rule: 0, text: "Downloads are paused", warn: true }]), NOW)).toBe(true);
    expect(worthALook(sab([{ rule: 0, text: "Downloads are paused", warn: true }, { rule: 1, text: "A disk is failing" }]), NOW)).toBe(false);
    expect(integrationTrouble(sab([]), NOW)).toEqual([]);
  });
});

// #804's try-out: nothing was amber, and a board tile said nothing at all.
describe("an *arr whose only trouble is amber", () => {
  const NOW = Date.parse("2026-11-14T12:00:00Z");
  const sonarr = (health: { type: "error" | "warning" | "notice"; message: string }[]): MonitorEntry =>
    ({
      id: "sonarr",
      type: "sonarr",
      label: "Sonarr",
      configured: true,
      enabled: true,
      urlSet: true,
      actionsAllowed: false,
      error: null,
      at: NOW,
      data: { upcoming: [], recent: [{ title: "Andor S01E05", event: "imported", at: NOW - 3600_000 }], health },
    }) as unknown as MonitorEntry;

  it("is worth a look when a warning stops downloads, and not for a routine one or an error", () => {
    expect(worthALook(sonarr([{ type: "warning", message: "Indexer Nyaa is unavailable due to failures for more than 6 hours" }]), NOW)).toBe(true);
    expect(worthALook(sonarr([{ type: "warning", message: "New update is available" }]), NOW)).toBe(false);
    expect(worthALook(sonarr([]), NOW)).toBe(false);
    // Red is red, whatever else is amber.
    const both = sonarr([
      { type: "error", message: "All download clients are unavailable due to failures" },
      { type: "warning", message: "Missing root folder: /tv" },
    ]);
    expect(worthALook(both, NOW)).toBe(false);
  });

  it("says nothing of its health on a public tile", () => {
    const d = { upcoming: [], recent: [], health: [{ type: "warning", message: "Indexer Nyaa is unavailable" }] } as unknown as Parameters<
      typeof PUBLIC_GLANCES.sonarr
    >[0];
    const g = PUBLIC_GLANCES.sonarr(d, NOW);
    expect(g.lines).toEqual(["Nothing grabbed or imported", "Nothing upcoming"]);
    expect(JSON.stringify(g)).not.toContain("Nyaa");
  });
});

// #651's review: a Proxmox VE node whose backups weren't all read, none
// failed of those read, is worth a look, not "OK".
describe("Proxmox VE's backups not all read", () => {
  const entry = (over: Record<string, unknown>) =>
    ({
      id: "pve",
      type: "proxmox",
      label: "Lab",
      configured: true,
      enabled: true,
      urlSet: true,
      actionsAllowed: false,
      error: null,
      at: 0,
      data: {
        version: "9.1.4",
        release: "9.1",
        cluster: { name: "homelab", quorate: true, standalone: false, local: "pve1" },
        nodes: [{ name: "pve1", online: true, cpu: 0.1, cpus: 4, mem: 1, maxmem: 4, uptime: 60 }],
        guests: { running: 1, total: 1, vms: 1, vmsRunning: 1, containers: 0, containersRunning: 0, templates: 0 },
        haErrors: [],
        storages: [],
        storageCount: 0,
        backups: [],
        backupsFrom: 0,
        backupCount: 0,
        ...over,
      },
    }) as MonitorEntry;

  it("is amber, saying which node", () => {
    const e = entry({ backupsCut: ["pve1"] });
    expect(integrationTrouble(e, 0)).toEqual([{ kind: "health", tone: "warn", message: "Not all of pve1's backups in the last day could be read" }]);
    expect(worthALook(e, 0)).toBe(true);
  });

  // #1482: with its alert on, nothing but the alert said so.
  it("is amber for a day with no backup, while the integration alerts about that", () => {
    const hour = 3_600_000;
    const none = { backupsFrom: 100 * hour, lastBackup: 98 * hour };
    expect(integrationTrouble(entry(none), 0)).toEqual([]);
    // Its alert waits three hours past the day: so does this.
    expect(integrationTrouble(entry({ ...none, noBackupAfter: 180 }), 0)).toEqual([]);
    const late = entry({ ...none, noBackupAfter: 60 });
    expect(integrationTrouble(late, 0)).toEqual([{ kind: "health", tone: "warn", message: "No backup has run in the last day: the last one ended 26 hours ago" }]);
    expect(worthALook(late, 0)).toBe(true);
    expect(integrationTrouble(entry({ ...none, lastBackup: null, noBackupAfter: 180 }), 0)).toEqual([
      { kind: "health", tone: "warn", message: "No backup has run in the last two days" },
    ]);
    // Not while a node's can't be read: one may have run there.
    const unsure = entry({ ...none, noBackupAfter: 60, unread: ["backups:pve1"] });
    expect(integrationTrouble(unsure, 0).map((t) => t.message)).toEqual(["Not all of pve1's backups in the last day could be read"]);
  });

  // #651's review: a node online whose list didn't come back read "OK".
  it("is amber for a node online whose backups didn't come back", () => {
    const e = entry({ unread: ["backups:pve1"] });
    expect(integrationTrouble(e, 0)).toEqual([{ kind: "health", tone: "warn", message: "Not all of pve1's backups in the last day could be read" }]);
    expect(worthALook(e, 0)).toBe(true);
  });

  // #651's try-out: a token that couldn't read the storages left the card
  // green and their alerts unsent.
  it("is amber for a part the token can't read, saying what isn't watched", () => {
    const e = entry({ refused: { storages: "x" }, unread: ["storages"] });
    expect(integrationTrouble(e, 0)).toEqual([
      { kind: "health", tone: "warn", message: expect.stringMatching(/^The token can't read the storages, so storages can't be watched: in Proxmox VE, give the token the PVEAuditor role/) },
    ]);
    expect(worthALook(e, 0)).toBe(true);
  });

  it("is red with a failure seen, said as at least that", () => {
    const failed = { key: "pve1/1/UPID:a", node: "pve1", vmid: null, guest: null, startedAt: 1, at: 1, outcome: "failed", status: "job errors" };
    expect(integrationTrouble(entry({ backupsCut: ["pve1"], backups: [failed] }), 0)).toEqual([
      { kind: "tile", tone: "down", message: "At least 1 backup failed in the last day" },
    ]);
  });
});

// #1138: an integration partly read stayed a green "Live", on its page and
// its card.
describe("a part that wasn't read", () => {
  const entry = (type: string, data: Record<string, unknown>) =>
    ({ id: "x", type, label: "X", configured: true, enabled: true, urlSet: true, actionsAllowed: false, error: null, at: 0, data }) as unknown as MonitorEntry;
  const page = (e: MonitorEntry, more: Record<string, unknown> = {}) =>
    detailLevel({ id: e.id, service: e.type, label: e.label, actionsAllowed: false, openUrl: null, data: { ...e.data, ...more }, error: null } as never, 0);
  const unraid = (over: Record<string, unknown>) =>
    entry("unraid", {
      array: { state: "STARTED", started: true, size: 10, used: 6, free: 4, usedRatio: 0.6 },
      disks: [],
      parity: { status: "COMPLETED", running: false, paused: false, operation: "check", progress: null, errors: 0, startedAt: null, duration: null, speed: null },
      containers: [],
      containerTotals: { running: 0, paused: 0, stopped: 0, unhealthy: 0, total: 0 },
      notifications: { unread: { alert: 0, warning: 0, info: 0, total: 0 }, notices: [], complete: true },
      ...over,
    });
  const truenas = (unread?: string[]) => entry("truenas", { pools: [{ name: "tank", usedRatio: 0.5, free: 5 }], apps: [], alerts: [], unread });
  const sonarr = (unread?: string[]) => entry("sonarr", { upcoming: [], recent: [], health: [], unread });

  it.each([
    ["Unraid's notifications", unraid({ unread: ["notifications"] }), "Couldn't read notifications"],
    ["TrueNAS's alerts", truenas(["alerts"]), "Couldn't read its alerts"],
    ["Sonarr's health", sonarr(["health"]), "Couldn't read its health"],
  ])("is worth a look on the card and the page, which say so: %s", (_, e, line) => {
    const trouble = integrationTrouble(e, 0);
    expect(trouble.map(({ kind, tone }) => ({ kind, tone }))).toEqual([{ kind: "health", tone: "warn" }]);
    expect(worthALook(e, 0)).toBe(true);
    expect(page(e)).toBe("warn");
    expect((GLANCES[e.type] as (d: unknown, now: number) => { lines: string[]; alert?: boolean })(e.data, 0)).toMatchObject({
      lines: expect.arrayContaining([line]),
      alert: false,
    });
  });

  it("isn't when all of it was read, nor for what may not be there: Docker, an older TrueNAS's apps", () => {
    for (const e of [unraid({}), unraid({ unread: ["containers"] }), truenas(), truenas(["apps"]), sonarr()]) {
      expect(integrationTrouble(e, 0)).toEqual([]);
      expect(page(e)).toBeNull();
    }
  });

  it("is counted, not named, on a member's tile", () => {
    expect(amberCounts(unraid({ unread: ["notifications"], refused: { notifications: "x" } }), 0)).toBe("1 problem");
  });

  // #1482: the page was red and its card green, as only the page read the VMs.
  it("is red for a crashed VM on Unraid's card too, which names it", () => {
    const one = unraid({ crashed: ["Ubuntu"] });
    expect(integrationTrouble(one, 0)).toEqual([{ kind: "tile", tone: "down", message: "The VM Ubuntu crashed" }]);
    expect(GLANCES.unraid(one.data as never, 0)).toMatchObject({ alert: true, calm: true, lines: expect.arrayContaining(["Ubuntu crashed"]) });
    const three = unraid({ crashed: ["Ubuntu", "Windows 11", "Home"] });
    expect(integrationTrouble(three, 0).map((t) => t.message)).toEqual(["The VM Ubuntu and 2 more crashed"]);
    expect(GLANCES.unraid(three.data as never, 0).lines[0]).toBe("3 VMs crashed");
  });

  it("goes by the page's own VMs on Unraid's page", () => {
    const vm = (state: string) => ({ vms: [{ id: "v", name: "Ubuntu", state, running: false }] });
    expect(page(unraid({}), vm("CRASHED"))).toBe("down");
    expect(page(unraid({}), vm("SHUTOFF"))).toBeNull();
    expect(page(unraid({}), { vms: null })).toBeNull();
  });
});
