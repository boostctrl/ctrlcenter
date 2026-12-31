import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import type { DetailResult } from "@/lib/monitor-detail";
import MonitorDetail from "./MonitorDetail";
import AlertsNote, { alertsSentence } from "./detail/AlertsNote";

// An integration's page shell (#508): its header, the full-page state when
// it can't be reached, and a failed refresh keeping what was shown.
vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));
// The logo decodes its image after mount, which jsdom can't.
vi.mock("@/components/Icon", () => ({ default: () => null }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => "/admin/integrations/sonarr-4k",
}));

const sonarr = (over: Partial<DetailResult> = {}) =>
  ({
    id: "sonarr-4k",
    service: "sonarr",
    label: "Sonarr 4K",
    actionsAllowed: false,
    openUrl: "http://sonarr.lan:8989",
    data: {
      upcoming: [],
      recent: [],
      health: [],
      queue: [],
      queueTotal: 0,
      missing: [],
      missingTotal: 0,
      disks: [],
  library: null,
      links: { home: "http://sonarr.lan:8989", queue: "", missing: "" },
    },
    error: null,
    ...over,
  }) as DetailResult;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("MonitorDetail", () => {
  it("heads the page with the name, what the service is, and the way back", () => {
    render(<MonitorDetail initial={sonarr()} />);
    // Its name whole: a phone cut "Nginx Proxy Manager" short.
    const title = screen.getByRole("heading", { level: 1, name: "Sonarr 4K" });
    expect(title.outerHTML).not.toMatch(/\btruncate\b|line-clamp/);
    expect(screen.getByText("Sonarr · TV series")).toBeDefined();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(crumbs.querySelector('a[href="/admin/integrations"]')?.textContent).toBe("Integrations");
  });

  // #936: a green "Live" sat beside a Health card warning that nothing could
  // be fetched.
  it("says in its status what's worth a look, or needs fixing, as the deck does", () => {
    const health = (type: "warning" | "error", message: string) =>
      sonarr({ data: { ...(sonarr().data as object), health: [{ type, message }] } } as Partial<DetailResult>);
    const pill = () => screen.getByText(/^(Live|Worth a look|Needs fixing)$/);
    const { unmount } = render(<MonitorDetail initial={health("warning", "Indexer Nyaa is unavailable due to failures for more than 6 hours")} />);
    expect(pill().textContent).toBe("Worth a look");
    expect(pill().parentElement!.querySelector(".bg-status-warning-mark")).not.toBeNull();
    unmount();
    const red = render(<MonitorDetail initial={health("error", "All download clients are unavailable due to failures")} />);
    expect(pill().textContent).toBe("Needs fixing");
    expect(pill().parentElement!.querySelector(".bg-status-down")).not.toBeNull();
    red.unmount();
    // A routine warning, an update, stays off the alarms (#491).
    render(<MonitorDetail initial={health("warning", "New update is available")} />);
    expect(pill().textContent).toBe("Live");
  });

  // #704: the button named the type, "Open Sonarr", on Sonarr 4K's page.
  it("names the integration on its Open button", () => {
    render(<MonitorDetail initial={sonarr()} />);
    expect(screen.getByRole("link", { name: /^Open Sonarr 4K\s*in a new tab$/ }).getAttribute("href")).toBe("http://sonarr.lan:8989");
  });

  // #1530: with its address changed its last data was gone, and the page had
  // nothing of the day that's recorded.
  it("has a NAS's recorded day all the same while there's nothing else of it to show", async () => {
    const nas = (id: string) => sonarr({ id, service: "truenas", label: "NAS", data: null, error: "Couldn't connect" } as Partial<DetailResult>);
    const day = (series: Record<string, number[]>) => vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({ range: url.endsWith("hour") ? "hour" : "day", at: [0, 900_000, 1_800_000], series })));
    day({ load: [1, 3, 2], "disk-0a": [40, 41, 42] });
    const { unmount } = render(<MonitorDetail initial={nas("nas")} />);
    expect(screen.getByRole("heading", { level: 2, name: "Can’t reach NAS" })).toBeDefined();
    // None of it is how it is now.
    expect((await screen.findByRole("img")).getAttribute("aria-label")).toBe("Load average, in 15-minute averages: Load average: none now, peak 3.00");
    expect(screen.getByText("They’re back once TrueNAS answers and says which disk is which.")).toBeDefined();
    unmount();
    // One that was never reached has none, and nothing on its way.
    day({});
    render(<MonitorDetail initial={nas("new")} />);
    await act(async () => new Promise((done) => setTimeout(done, 20)));
    expect(screen.queryByRole("region", { name: "Over time" })).toBeNull();
    expect(screen.queryByText(/Loading|Collecting/)).toBeNull();
  });

  // #704: a refused key read "Can't reach", though the service answered.
  it("says the service refused the sign-in, when it did", () => {
    render(<MonitorDetail initial={sonarr({ data: null, error: "Invalid API key" })} />);
    expect(screen.getByRole("heading", { level: 2, name: "Sonarr 4K refused the sign-in" })).toBeDefined();
    expect(screen.queryByText(/Check that Sonarr 4K is running/)).toBeNull();
  });

  it("fills the page with the offline state when the service can't be reached", () => {
    render(<MonitorDetail initial={sonarr({ data: null, error: "Couldn't connect" })} />);
    expect(screen.getByRole("heading", { level: 2, name: "Can’t reach Sonarr 4K" })).toBeDefined();
    expect(screen.getByText("Couldn't connect")).toBeDefined();
    expect(screen.getByRole("link", { name: "Check the settings" }).getAttribute("href")).toBe(
      "/admin/integrations?edit=sonarr-4k"
    );
  });

  it("keeps showing the last data, marked stale, when a refresh fails", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(sonarr({ data: null, error: "Couldn't connect" })))
    );
    render(<MonitorDetail initial={sonarr()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(screen.getByRole("status").textContent).toBe("Couldn’t refresh. Couldn't connect.");
    // Its age isn't in what's read out, as it changes every few seconds.
    expect(screen.getByRole("status").parentElement!.textContent).toMatch(/Showing what came back .+\. Check the settings$/);
    expect(screen.getByRole("region", { name: "Coming up" })).toBeDefined();
    expect(screen.queryByText("Can’t reach Sonarr 4K")).toBeNull();
  });

  // #1138: reloaded during an outage, it said only "Can't reach …".
  it("opens on the last data during an outage, with its age and the way to its settings", async () => {
    render(<MonitorDetail initial={sonarr({ error: "Couldn't connect", readAt: Date.now() - 12 * 60_000 })} />);
    expect(await screen.findByText(/Showing what came back 12m ago/)).toBeDefined();
    expect(screen.getByText("Stale")).toBeDefined();
    expect(screen.getByText("· updated 12m ago")).toBeDefined();
    expect(screen.getByRole("region", { name: "Coming up" })).toBeDefined();
    expect(screen.getByRole("link", { name: "Check the settings" }).getAttribute("href")).toBe("/admin/integrations?edit=sonarr-4k");
  });

  // #1444: beside an axis that ends at "Now", its last figures read as now's.
  it("has no figure now under a chart during an outage", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ range: "hour", at: [0, 60_000, 120_000], series: { running: [4, 5, 5], stopped: [0, 0, 0], unhealthy: [0, 0, 0] } })));
    const docker = (error: string | null) =>
      ({ id: "box", service: "docker", label: "Box", actionsAllowed: false, openUrl: null, data: { version: "29.1", containers: [], totals: { running: 5, stopped: 0, unhealthy: 0, total: 5 } }, error }) as unknown as DetailResult;
    const said = async () => (await screen.findByRole("img", { name: /^Containers/ })).getAttribute("aria-label");
    const up = render(<MonitorDetail initial={docker(null)} />);
    expect(await said()).toMatch(/Running now 5, peak 5;/);
    up.unmount();
    render(<MonitorDetail initial={docker("Couldn't connect")} />);
    expect(await said()).toMatch(/Running: none now, peak 5;/);
  });

  // #205: Gluetun's page leads with what is wrong when its guard is broken.
  it("leads a Gluetun's page with the guard when torrents move outside the VPN", () => {
    const gluetun = (data: object) =>
      ({ id: "vpn", service: "gluetun", label: "VPN", actionsAllowed: false, openUrl: null, data, error: null }) as DetailResult;
    const client = { id: "qb", label: "Downloads", transferring: true, active: 2, address: { v4: "198.51.100.7", v6: null } };
    const view = render(
      <MonitorDetail initial={gluetun({ tunnel: "running", publicIp: "203.0.113.42", location: "Amsterdam, Netherlands", forwardedPort: 51413, guarding: client })} />
    );
    screen.getByText("Tunnel up. Downloads is moving data from an address that isn't the VPN's.");
    screen.getByText("Exposed");
    screen.getByText("Mismatch");
    expect(screen.getByRole("link", { name: "Downloads" }).getAttribute("href")).toBe("/admin/integrations/qb");
    view.unmount();

    // Coming out at the VPN's address, the page is calm and says so.
    render(
      <MonitorDetail
        initial={gluetun({
          tunnel: "running",
          publicIp: "203.0.113.42",
          location: "Amsterdam, Netherlands",
          forwardedPort: 51413,
          guarding: { ...client, address: { v4: "203.0.113.42", v6: null } },
        })}
      />
    );
    expect(screen.queryByText("Exposed")).toBeNull();
    screen.getByText("Holding");
    screen.getByText("Match");
    screen.getByText("51413");
  });

  // #1443: these six could send alerts and their pages didn't say so, and the
  // one an alert led to said "Live" in green.
  it("says which alerts it can send, and leads to them, with what one that's on says at its top", () => {
    const seerr = (over: object) =>
      ({
        id: "requests",
        service: "seerr",
        label: "Seerr",
        actionsAllowed: false,
        openUrl: null,
        data: { pending: 23, processing: 0, available: 0, declined: 0, totalRequests: 23, requests: [], waiting: [] },
        error: null,
        ...over,
      }) as unknown as DetailResult;
    const pill = () => screen.getAllByText(/^(Live|Worth a look|Needs fixing)$/).map((e) => e.textContent);
    const off = render(<MonitorDetail initial={seerr({ alertsOn: [], standing: [] })} />);
    screen.getByText(/^No alert is sent when requests pile up\./);
    expect(screen.getByRole("link", { name: "Turn its alerts on" }).getAttribute("href")).toBe("/admin/integrations?edit=requests&section=alerts");
    expect(pill()).toEqual(["Live"]);
    off.unmount();
    render(<MonitorDetail initial={seerr({ alertsOn: ["waiting"], standing: [{ text: "23 requests are waiting for approval", warn: true }] })} />);
    screen.getByText(/^You’re sent an alert when requests pile up\./);
    screen.getByRole("link", { name: "Change its alerts" });
    const says = screen.getByText("23 requests are waiting for approval");
    expect(says.compareDocumentPosition(document.querySelector("dl") ?? says) & Node.DOCUMENT_POSITION_PRECEDING).toBe(0);
    // In the header, and on what it says.
    expect(pill()).toEqual(["Worth a look", "Worth a look"]);
  });

  it("counts what its alerts say past the first few, which the page lists", () => {
    render(<AlertsNote id="jf" type="jellyfin" on={["task"]} standing={["A", "B", "C", "D", "E"].map((text, i) => ({ text, ...(i > 0 ? { warn: true as const } : {}) }))} />);
    expect(screen.getAllByRole("listitem").map((li) => li.querySelector("p")!.textContent)).toEqual(["A", "B", "C", "And 2 more, below"]);
    expect(screen.getAllByText(/^(Worth a look|Needs fixing)$/).map((e) => e.textContent)).toEqual(["Needs fixing", "Worth a look", "Worth a look", "Worth a look"]);
    expect(alertsSentence("unifi", ["internet"])).toBe("You’re sent an alert when the internet goes down, not when a device goes offline.");
    expect(alertsSentence("unifi", [])).toBe("No alert is sent when the internet goes down or a device goes offline.");
  });
});
