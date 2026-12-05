import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import type { UnifiDetail as UnifiDetailData } from "@/lib/services/unifi";
import UnifiDetail from "./UnifiDetail";

// #467: other UniFi apps' devices (Protect cameras and the like) join the
// list. They carry no client count or uptime, so their rows show neither.
const data: UnifiDetailData = {
  internet: { up: true, isp: null, wanIp: null, latencyMs: null, downRate: null, upRate: null },
  clientList: [],
  networks: [],
  clients: { total: 20, wireless: 13, wired: 7, guests: 0 },
  devices: { online: 2, disconnected: 1, pending: 0 },
  issues: [],
  deviceList: [
    { name: "Porch", kind: "Protect", up: false, clients: null, uptime: null },
    { name: "Office AP", kind: "Access Point", up: true, clients: 12, uptime: 3600 },
    { name: "Driveway", kind: "Protect", up: true, clients: null, uptime: null },
  ],
};

describe("UnifiDetail", () => {
  it("shows clients and uptime for network gear only", () => {
    render(<UnifiDetail data={data} />);
    const row = (name: string) => screen.getByTitle(name).closest("li")!;
    expect(row("Office AP").textContent).toBe("Office APAccess Point · 12 clients · up 1hOnline");
    expect(row("Driveway").textContent).toBe("DrivewayProtectOnline");
    expect(row("Porch").textContent).toBe("PorchProtectOffline");
  });

  // #723: the offline devices it allows aren't an issue on its page either.
  it("lists disconnected devices as an issue only past the number allowed offline", () => {
    const issues = [{ level: "error" as const, message: "1 device disconnected", kind: "disconnected" as const }];
    const { unmount } = render(<UnifiDetail data={{ ...data, issues }} />);
    expect(screen.getByText("1 device disconnected")).toBeDefined();
    unmount();
    render(<UnifiDetail data={{ ...data, issues, devices: { ...data.devices, allowed: 1 } }} />);
    expect(screen.queryByText("1 device disconnected")).toBeNull();
    expect(screen.queryByRole("heading", { name: /^Issues/ })).toBeNull();
  });
});
