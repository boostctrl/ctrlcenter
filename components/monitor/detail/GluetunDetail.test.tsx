import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import GluetunDetail from "./GluetunDetail";
import type { GluetunSnapshot } from "@/lib/services/gluetun";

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
});
