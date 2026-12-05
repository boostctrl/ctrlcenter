import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import type { DetailResult } from "@/lib/monitor-detail";
import MonitorDetail from "./MonitorDetail";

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
    expect(screen.getByRole("heading", { level: 1, name: "Sonarr 4K" })).toBeDefined();
    expect(screen.getByText("Sonarr · TV series")).toBeDefined();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(crumbs.querySelector('a[href="/admin/integrations"]')?.textContent).toBe("Integrations");
  });

  // #704: the button named the type, "Open Sonarr", on Sonarr 4K's page.
  it("names the integration on its Open button", () => {
    render(<MonitorDetail initial={sonarr()} />);
    expect(screen.getByRole("link", { name: /^Open Sonarr 4K\s*in a new tab$/ }).getAttribute("href")).toBe("http://sonarr.lan:8989");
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
    expect(screen.getByRole("status").textContent).toMatch(/^Couldn’t refresh.*Couldn't connect$/);
    expect(screen.getByRole("region", { name: "Coming up" })).toBeDefined();
    expect(screen.queryByText("Can’t reach Sonarr 4K")).toBeNull();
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
});
