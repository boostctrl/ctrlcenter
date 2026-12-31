import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import GluetunDetail from "./GluetunDetail";
import type { GluetunSnapshot, GuardedClient } from "@/lib/services/gluetun";

const tunnel: GluetunSnapshot = { tunnel: "running", publicIp: "203.0.113.42", location: "Amsterdam, Netherlands", forwardedPort: null };

describe("Gluetun's page", () => {
  it("tells one that can't be read from none set to run behind it", () => {
    const { rerender } = render(<GluetunDetail data={tunnel} />);
    expect(screen.getByText("No qBittorrent is set to run behind it")).toBeTruthy();
    rerender(<GluetunDetail data={{ ...tunnel, guardingUnread: "qBittorrent 2" }} />);
    expect(screen.queryByText("No qBittorrent is set to run behind it")).toBeNull();
    expect(screen.getByText("Unknown")).toBeTruthy();
    expect(screen.getByText("qBittorrent 2 can't be read just now")).toBeTruthy();
    expect(screen.getByText(/^qBittorrent 2 is set to run behind this tunnel, and can't be read just now/)).toBeTruthy();
  });

  // #802
  const behind = (listensOn: GuardedClient["listensOn"], over: Partial<GluetunSnapshot> = {}): GluetunSnapshot => ({
    ...tunnel,
    forwardedPort: 51413,
    guarding: { id: "qb", label: "qBittorrent", transferring: true, active: 2, address: { v4: "203.0.113.42", v6: null }, listensOn },
    ...over,
  });
  const row = () => screen.getByText("The port it listens on").closest("li")!.textContent;

  it("flags a qBittorrent that listens on another port than the one forwarded, and leaves its guard be", () => {
    const { rerender } = render(<GluetunDetail data={behind(6881)} />);
    screen.getByText("The VPN forwards 51413, and qBittorrent listens on 6881, so others can't connect to it, and downloads can be slower.");
    screen.getByText(`In qBittorrent's options, under Connection, set "Port used for incoming connections" to 51413. The VPN may forward another port the next time it connects, and this says so then.`);
    screen.getByRole("heading", { name: "Forwarded port" });
    screen.getByText("qBittorrent listens on 6881");
    screen.getByText("Holding");
    expect(row()).toBe("The port it listens onNot the one the VPN forwards, 51413: others can't connect to it.6881");
    rerender(<GluetunDetail data={behind("random")} />);
    screen.getByText(/qBittorrent listens on another port each time it starts, so/);
    screen.getByText(/to 51413, and turn off "Use different port on each startup" if it's there\./);
    screen.getByText("qBittorrent listens on another");
    // Exposed as well, both are said, the guard's first.
    rerender(<GluetunDetail data={behind(6881, { publicIp: "198.51.100.7" })} />);
    screen.getByRole("heading", { name: "Guard" });
    expect(screen.queryByRole("heading", { name: "Forwarded port" })).toBeNull();
    screen.getByText("Exposed");
    screen.getByText(/^In qBittorrent's options/);
  });

  it("says so when they're the same, and nothing is wrong where one isn't known", () => {
    const { rerender } = render(<GluetunDetail data={behind(51413)} />);
    screen.getByText("qBittorrent listens on it");
    expect(row()).toBe("The port it listens onThe one the VPN forwards: others can connect to it.51413");
    const fine = () => expect(screen.queryByText(/^In qBittorrent's options/)).toBeNull();
    fine();
    rerender(<GluetunDetail data={behind(null)} />);
    expect(row()).toBe("The port it listens onNot read just now: its settings didn't come back.—");
    fine();
    rerender(<GluetunDetail data={behind(6881, { forwardedPort: null })} />);
    expect(row()).toBe("The port it listens onThe VPN forwards no port, so others can't connect to it, and downloads can be slower.6881");
    fine();
    rerender(<GluetunDetail data={behind(6881, { tunnel: "stopped" })} />);
    expect(row()).toBe("The port it listens onNot compared while the tunnel is down.6881");
    fine();
    // Nor is it open then, though Gluetun still has it.
    screen.getByText("Not open while the tunnel is down");
  });

  // It said that none was forwarded, which sent people to their VPN provider.
  it("tells a port it couldn't read from none forwarded, and what the key lacks", () => {
    const { rerender } = render(<GluetunDetail data={behind(6881, { forwardedPort: null, portUnread: "refused" })} />);
    screen.getByText("Not read: the key's role needs GET /v1/portforward");
    expect(row()).toBe("The port it listens onNot compared: the VPN's port couldn't be read.6881");
    rerender(<GluetunDetail data={behind(6881, { forwardedPort: null, portUnread: "failed" })} />);
    screen.getByText("Gluetun didn't say just now");
    expect(screen.queryByText("No port is forwarded")).toBeNull();
    rerender(<GluetunDetail data={behind(6881, { forwardedPort: null })} />);
    screen.getByText("No port is forwarded");
  });

  it("names every port, where the VPN forwards several", () => {
    const { rerender } = render(<GluetunDetail data={behind(51414, { forwardedPorts: [51413, 51414] })} />);
    expect(screen.getByText("Forwarded ports").parentElement!.textContent).toBe("Forwarded ports51413, 51414qBittorrent listens on 51414");
    expect(row()).toBe("The port it listens onOne the VPN forwards: others can connect to it.51414");
    rerender(<GluetunDetail data={behind(6881, { forwardedPorts: [51413, 51414] })} />);
    screen.getByText(/^The VPN forwards 51413 and 51414, and qBittorrent listens on 6881,/);
    screen.getByText(/to 51413 or 51414\. The VPN may/);
  });
});
