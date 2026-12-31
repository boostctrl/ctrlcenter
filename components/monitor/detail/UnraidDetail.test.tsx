import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfirmProvider } from "@/components/admin/Confirm";
import type { UnraidContainer, UnraidDetail as UnraidDetailData, UnraidDisk } from "@/lib/services/unraid";
import { diskMetric } from "@/lib/disk-metric";
import { MonitorIntegrationContext } from "../actions";
import UnraidDetail from "./UnraidDetail";

// Unraid's page (#1133): the array, the parity check, each disk with its
// trouble, the containers, the VMs and the unread notifications.

const TB = 1e12;
const disk = (name: string, label: string, kind: UnraidDisk["kind"], over: Partial<UnraidDisk> = {}): UnraidDisk => ({
  id: name,
  name,
  label,
  kind,
  device: "sdb",
  status: "DISK_OK",
  problem: null,
  errors: 0,
  temperature: 36,
  spunDown: false,
  ssd: false,
  size: 8 * TB,
  fsSize: kind === "parity" ? null : 8 * TB,
  fsUsed: kind === "parity" ? null : 6 * TB,
  fsFree: kind === "parity" ? null : 2 * TB,
  fsType: kind === "parity" ? "" : "xfs",
  ...over,
});
const box = (name: string, over: Partial<UnraidContainer> = {}): UnraidContainer => ({
  id: `server:${name}`,
  name,
  image: `example/${name}:latest`,
  state: "running",
  status: "Up 3 days",
  autoStart: true,
  updateAvailable: false,
  health: "ok",
  ...over,
});

const data = (over: Partial<UnraidDetailData> = {}): UnraidDetailData => ({
  array: { state: "STARTED", started: true, size: 16 * TB, used: 12 * TB, free: 4 * TB, usedRatio: 0.75 },
  disks: [
    disk("parity", "Parity", "parity"),
    disk("disk1", "Disk 1", "data", { temperature: 51 }),
    disk("disk2", "Disk 2", "data", { errors: 12 }),
    disk("disk3", "Disk 3", "data", { temperature: null, spunDown: true }),
    disk("cache", "Cache", "cache", { ssd: true, temperature: 44 }),
  ],
  parity: { status: "RUNNING", running: true, paused: false, operation: "check", progress: 63, errors: 0, startedAt: null, duration: null, speed: 187 },
  containers: [box("nextcloud", { updateAvailable: true }), box("minecraft", { state: "exited", status: "Exited (137) 2 days ago", health: "stopped", exitCode: 137 })],
  containerTotals: { running: 1, paused: 0, stopped: 1, unhealthy: 0, total: 2 },
  notifications: {
    unread: { alert: 1, warning: 1, info: 2, total: 4 },
    notices: [
      { id: "a", level: "alert", title: "Unraid Disk 2 error", message: "Disk 2 has read errors", description: "WDC_WD80 (sdc)", at: null },
      { id: "b", level: "warning", title: "Unraid Disk 1 temperature", message: "Disk 1 is hot (51 C)", description: "", at: null },
    ],
    complete: true,
  },
  vms: [
    { id: "v1", name: "Windows 11", state: "RUNNING", running: true },
    { id: "v2", name: "Ubuntu", state: "SHUTOFF", running: false },
  ],
  system: { hostname: "Tower", version: "7.2.2", bootedAt: null, cpu: "", cores: 10, threads: 16, cpuLoad: 12, memory: null, memoryLoad: 33.3 },
  ...over,
});

const mount = (d: UnraidDetailData, actionsAllowed = false) =>
  render(
    <MonitorIntegrationContext.Provider value="unraid">
      <ConfirmProvider>
        <UnraidDetail data={d} actionsAllowed={actionsAllowed} />
      </ConfirmProvider>
    </MonitorIntegrationContext.Provider>
  );
const rowOf = (name: string) => screen.getByText(name).closest("li")!;

const section = (name: string) => screen.getByRole("region", { name });

describe("UnraidDetail (#1133)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows the array, the parity check under way, and the unread notifications", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data());
    expect(within(section("Array")).getByText("63% done · about 4h left · 187 MB/s")).toBeTruthy();
    const notices = within(section("Alerts and warnings"));
    expect(notices.getByText("Disk 2 has read errors")).toBeTruthy();
    expect(notices.getByText("WDC_WD80 (sdc)")).toBeTruthy();
    expect(notices.getByText("Disk 1 is hot (51 C)")).toBeTruthy();
  });

  it("says when the alerts it counts are further back than it reads", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data({ notifications: { unread: { alert: 2, warning: 0, info: 1500, total: 1502 }, notices: [], complete: false } }));
    const notices = within(section("Alerts and warnings"));
    expect(notices.getByText("None among the latest unread. The rest are in Unraid: archive them there once they're dealt with.")).toBeTruthy();
  });

  it("lists each disk with its trouble, its heat, or that it's spun down, by kind", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data());
    const disks = within(section("Disks"));
    expect(disks.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Parity", "Data", "Pools"]);
    expect(within(disks.getByText("Disk 2").closest("li")!).getByText("12 errors")).toBeTruthy();
    expect(within(disks.getByText("Disk 1").closest("li")!).getByText("51°C")).toBeTruthy();
    expect(within(disks.getByText("Disk 3").closest("li")!).getByText("Spun down")).toBeTruthy();
    expect(disks.getByText("1 parity, 3 data disks, 1 in pools; 1 disk with a problem.")).toBeTruthy();
  });

  // #1138: a crashed VM was only a red chip at the page's foot.
  it("raises a crashed VM at the top, and lists it first", () => {
    const vms = [
      { id: "v1", name: "Windows 11", state: "RUNNING", running: true },
      { id: "v2", name: "Ubuntu", state: "CRASHED", running: false },
    ];
    mount(data({ vms }));
    const raised = screen.getByRole("region", { name: /^Crashed VMs/ });
    expect(within(raised).getByText("Ubuntu crashed")).toBeTruthy();
    expect(raised.compareDocumentPosition(screen.getByRole("region", { name: /^Alerts and warnings/ })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const listed = within(screen.getByRole("region", { name: /^VMs/ })).getAllByRole("listitem");
    expect(listed.map((li) => li.textContent)).toEqual(["UbuntuCrashed", "Windows 11Running"]);
  });

  it("raises none when none crashed, or the VMs weren't read", () => {
    mount(data());
    mount(data({ vms: null }));
    expect(screen.queryByRole("region", { name: /^Crashed VMs/ })).toBeNull();
  });

  it("says about how long a running parity check has left", () => {
    mount(data());
    // 37% of 8 TB, at 187 MB/s.
    expect(screen.getAllByText(/about 4h left/)).toHaveLength(2);
  });

  it("lists the containers and the VMs", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data());
    const containers = within(section("Containers"));
    expect(containers.getByText("Exited (137) 2 days ago")).toBeTruthy();
    expect(within(containers.getByText("nextcloud").closest("li")!).getByText("Update")).toBeTruthy();
    const vms = within(section("VMs"));
    expect(vms.getByText("Shut off")).toBeTruthy();
    expect(vms.queryByText(/an earlier reading/)).toBeNull();
  });

  it("says when the VMs are from before the rest, or weren't read at all", () => {
    mount(data({ vmsEarlier: true }));
    expect(within(section("VMs")).getByText("From an earlier reading than the rest: only this page keeps them.")).toBeTruthy();
    cleanup();
    mount(data({ vmsEarlier: true, vms: null }));
    expect(within(section("VMs")).getByText(/^Not read before Unraid stopped answering/)).toBeTruthy();
  });

  it("says what it couldn't read, and a stopped array", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(
      data({
        array: { state: "TOO_MANY_MISSING_DISKS", started: false, size: null, used: null, free: null, usedRatio: null },
        containers: [],
        containerTotals: { running: 0, paused: 0, stopped: 0, unhealthy: 0, total: 0 },
        unread: ["containers"],
        vms: null,
      })
    );
    expect(screen.getByText("Too many disks are missing")).toBeTruthy();
    expect(screen.getByText("The array is stopped, so there's no space to count.")).toBeTruthy();
    // Docker and the VMs run only with the array.
    expect(screen.getByText("Docker starts with the array")).toBeTruthy();
    expect(within(section("Containers")).getByText(/Docker starts with the array: start the array/)).toBeTruthy();
    expect(within(section("VMs")).getByText(/VMs start with the array/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Allow actions from the dashboard" })).toBeNull();
  });

  it("says what Docker and the VM Manager didn't answer with the array started", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data({ containers: [], containerTotals: { running: 0, paused: 0, stopped: 0, unhealthy: 0, total: 0 }, unread: ["containers"], vms: null }));
    expect(within(section("Containers")).getByText(/Docker may be off/)).toBeTruthy();
    expect(within(section("VMs")).getByText(/the VM Manager may be off/)).toBeTruthy();
  });

  it("names the first problem on the Array tile, and counts what's paused, none, and the notices", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(
      data({
        containerTotals: { running: 1, paused: 1, stopped: 1, unhealthy: 0, total: 3 },
        notifications: { unread: { alert: 0, warning: 0, info: 1, total: 1 }, notices: [], complete: true },
      })
    );
    // Disk 2 has 12 errors: said in red, under a "Started" that isn't.
    expect(screen.getByText("Disk 2 has 12 errors").className).toContain("text-status-down");
    expect(screen.getAllByText("Started")[0].className).not.toMatch(/status-down/);
    expect(screen.getByText(/1 paused · 1 stopped/)).toBeTruthy();
    expect(screen.getByText("None unread · 1 info notice in Unraid")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Alerts and warnings" })).toBeNull();
  });

  it("says when there are no containers, and no parity disk, without the actions hint", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(
      data({
        disks: [disk("disk1", "Disk 1", "data")],
        parity: { status: "NEVER_RUN", running: false, paused: false, operation: "check", progress: null, errors: 0, startedAt: null, duration: null, speed: null },
        containers: [],
        containerTotals: { running: 0, paused: 0, stopped: 0, unhealthy: 0, total: 0 },
      })
    );
    expect(screen.getByText("No containers")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Allow actions from the dashboard" })).toBeNull();
    expect(screen.getByText("No parity disk protects the array")).toBeTruthy();
    expect(screen.getByText("No parity disk: nothing to check")).toBeTruthy();
  });

  it("lists ten alerts and warnings, when each was raised, and counts the rest", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const at = Date.now() - 35 * 60_000;
    const many = Array.from({ length: 14 }, (_, i) => ({ id: `n${i}`, level: "warning" as const, title: "", message: `Warning ${i}`, description: "", at }));
    mount(data({ notifications: { unread: { alert: 0, warning: 14, info: 0, total: 14 }, notices: many, complete: true } }));
    const list = within(section("Alerts and warnings"));
    expect(list.getAllByText(/^Warning \d+$/)).toHaveLength(10);
    expect(list.getAllByText("35m ago")).toHaveLength(10);
    expect(list.getByText("4 more in Unraid.")).toBeTruthy();
  });

  it("keeps a disk's name and its device apart for a screen reader", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data());
    const name = within(section("Disks")).getByText("Disk 1").closest("p")!;
    expect(name.textContent).toBe("Disk 1 sdb");
  });

  it("is read-only until actions are on, and says where they're turned on", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data());
    expect(screen.queryByRole("button", { name: /^(Start|Stop|Restart) / })).toBeNull();
    expect(screen.getByRole("link", { name: "Allow actions from the dashboard" }).getAttribute("href")).toBe("/admin/integrations?edit=unraid&section=dashboard");
  });

  it("stops a container once asked, and starts a stopped one without asking", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (url: string) => (url === "/api/monitor/action" ? Response.json({ ok: true }) : Response.json({})));
    vi.stubGlobal("fetch", fetchMock);
    mount(data(), true);
    await user.click(within(rowOf("nextcloud")).getByRole("button", { name: "Stop nextcloud" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Stop" }));
    await user.click(within(rowOf("minecraft")).getByRole("button", { name: "Start minecraft" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    const sent = fetchMock.mock.calls.filter(([url]) => url === "/api/monitor/action").map((c) => JSON.parse(String((c as unknown as [string, RequestInit])[1].body)));
    expect(sent).toEqual([
      { integration: "unraid", service: "unraid", action: "stop", container: "server:nextcloud" },
      { integration: "unraid", service: "unraid", action: "start", container: "server:minecraft" },
    ]);
  });

  it("says under the container why Unraid refused", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/monitor/action"
          ? Response.json({ error: "The API key can't restart containers: in Unraid, give it Docker's update permission, or the Admin role" }, { status: 502 })
          : Response.json({})
      )
    );
    mount(data(), true);
    await user.click(within(rowOf("nextcloud")).getByRole("button", { name: "Restart nextcloud" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Restart" }));
    expect((await within(rowOf("nextcloud")).findByRole("alert")).textContent).toMatch(/give it Docker's update permission/);
  });

  it("says a cancelled check stopped, where, and what it had found", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(
      data({
        parity: { status: "CANCELLED", running: false, paused: false, operation: "check", progress: 52, errors: 12, startedAt: null, duration: 30_000, speed: null },
      })
    );
    const array = within(section("Array"));
    expect(array.getByText("Cancelled at 52% · ran 8h 20m · had found 12 errors")).toBeTruthy();
    // On one line on a phone.
    expect(section("Array").textContent).toContain("8h\u00a020m");
    expect(array.getByText("12 errors")).toBeTruthy();
  });

  it("says what Unraid refused the key, where the part would be", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const why = "The API key can't read Docker's containers: in Unraid, give it the Viewer role";
    mount(
      data({
        containers: [],
        containerTotals: { running: 0, paused: 0, stopped: 0, unhealthy: 0, total: 0 },
        unread: ["containers"],
        refused: { containers: why, vms: "The API key can't read the VMs: in Unraid, give it the Viewer role" },
        vms: null,
      })
    );
    expect(screen.getByText("The key can't read Docker")).toBeTruthy();
    expect(within(section("Containers")).getByText(`${why}.`)).toBeTruthy();
    expect(within(section("VMs")).getByText(/can't read the VMs/)).toBeTruthy();
  });

  it("says when the disk lists didn't come back", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data({ disks: [], unread: ["disks:parity", "disks:data", "disks:cache"] }));
    expect(within(section("Disks")).getByText("Unraid didn't list its disks this time.")).toBeTruthy();
  });

  // #1133's review: one list that didn't come back is that list alone.
  it("says which disk list didn't come back, and shows the others", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data({ disks: data().disks.filter((x) => x.kind !== "parity"), unread: ["disks:parity"] }));
    const disks = section("Disks");
    expect(within(disks).getByText("Parity")).toBeTruthy();
    expect(within(disks).getByText("Unraid didn't list these this time.")).toBeTruthy();
    expect(within(disks).getByText("Disk 1")).toBeTruthy();
    // Unread isn't none: no "no parity disk" anywhere.
    expect(screen.queryByText(/no parity/i)).toBeNull();
  });

  describe("its charts", () => {
    const over = (series: Record<string, (number | null)[]>, d = data()) => {
      vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({ range: url.split("=")[1], at: [0, 900_000, 1_800_000], series })));
      mount(d);
    };
    const swatch = (region: string, label: string) => {
      const row = within(section(region)).getAllByText(label).at(-1)!.closest("li")!;
      return row.querySelector<HTMLElement>("[style*=background]")!.style.background;
    };

    // Disk 2 was blue in one and orange in the other.
    it("give a disk the colour it has in Capacity", async () => {
      const line = (id: string, t: number) => ({ [diskMetric(id)]: [t, t, t] });
      over({ ...line("parity", 40), ...line("disk1", 50), ...line("disk2", 44), ...line("cache", 43) });
      await screen.findByRole("img", { name: /^Disk temperatures/ });
      for (const name of ["Disk 1", "Disk 2"]) expect(swatch("Over time", name), name).toBe(swatch("Capacity", name));
      expect(new Set(["Parity", "Disk 1", "Disk 2", "Cache"].map((name) => swatch("Over time", name))).size).toBe(4);
    });

    // #1530: a quiet one's memory held at one figure, and wasn't mentioned.
    it("name the memory that held beside the CPU that hardly moved, and disks that are all asleep", async () => {
      over({ cpu: [0.5, 0.51, 0.5], mem: [0.31, 0.31, 0.31], containers: [1, 1, 1] }, data({ disks: data().disks.map((d) => ({ ...d, temperature: null, spunDown: true })) }));
      const still = (await screen.findByRole("heading", { name: "Hardly moved in the last 24 hours" })).nextElementSibling!;
      expect([...still.children].map((el) => el.textContent)).toEqual(["CPUbetween 50% and 51%", "Memoryat 31%"]);
      expect(screen.getByText("All the disks are spun down, and gave no temperature in the last 24 hours.")).toBeTruthy();
    });

    // It said "Nothing moved" of a NAS that had said nothing.
    it("say so where Unraid gives nothing to draw", async () => {
      const { system, disks } = data();
      const silent = data({ system: { ...system!, cpuLoad: null, memoryLoad: null }, disks: disks.map((d) => ({ ...d, temperature: null })) });
      over({ used: [0.75, 0.75, 0.75], containers: [1, 1, 1] }, silent);
      expect(await screen.findByText("Unraid gave no CPU, memory or disk temperatures in the last 24 hours.")).toBeTruthy();
      expect(screen.queryByText(/Nothing moved|Collecting/)).toBeNull();
      cleanup();
      over({}, silent);
      expect(await screen.findByText(/^Unraid gave no CPU/)).toBeTruthy();
      cleanup();
      // Updated moments ago: the array's day is there, and one reading of the rest.
      over({ used: [0.75, 0.75, 0.75], cpu: [null, null, 0.1] });
      expect(await screen.findByText(/^Collecting readings/)).toBeTruthy();
    });
  });

  it("shows the disks a list read short holds, and says it's short", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data({ unread: ["disks:data"] }));
    const disks = section("Disks");
    expect(within(disks).getByText("Disk 2")).toBeTruthy();
    expect(within(disks).getByText("Unraid didn't list all of these this time.")).toBeTruthy();
    // Its count isn't known, so it isn't given.
    expect(screen.queryByText(/3 data disks/)).toBeNull();
  });

  // #1133's review: every list short left the description a lone ".".
  it("says only the disks with a problem when every list is short", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data({ unread: ["disks:parity", "disks:data", "disks:cache"] }));
    const disks = within(section("Disks"));
    expect(disks.getByText("1 disk with a problem.")).toBeTruthy();
    expect(disks.queryByText(/^\.$/)).toBeNull();
  });

  it("says what Capacity counts when a data disk reports no space", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(data({ disks: [...data().disks, disk("disk4", "Disk 4", "data", { status: "DISK_NP_DSBL", device: "", fsSize: null, fsUsed: null, fsFree: null })] }));
    expect(screen.getByText(/across the 3 of 4 data disks reporting their space\./)).toBeTruthy();
  });

  it("keeps each size with its unit, and says which size is which", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const { container } = mount(data());
    // No size anywhere breaks from its unit on a phone.
    expect(container.textContent!.match(/.{20}\d (B|[KMGTP]B)\b.{10}/g)).toBeNull();
    expect(container.textContent).toContain("4\u00a0TB");
    // The drive's size, then its file system's use; a pool's usable space.
    expect(within(section("Disks")).getAllByText("8 TB HDD · xfs: 75% used, 2 TB free").length).toBeGreaterThan(0);
    expect(within(section("Array")).getByText(/free of .* usable/)).toBeTruthy();
  });
});
