import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import SystemStatsWidget from "./SystemStatsWidget";
import type { SystemStats } from "@/lib/system-stats";

const viewer = vi.hoisted(() => ({ units: undefined as "metric" | "imperial" | undefined }));
vi.mock("../PrefsProvider", async (original) => ({ ...(await original<typeof import("../PrefsProvider")>()), useViewerUnits: () => viewer.units }));
beforeEach(() => void (viewer.units = undefined));

// The card's rows, and the line under them, which says whose figures they
// are (#153, #1234).
const GB = 1024 ** 3;
const base: SystemStats = { source: "container", cpu: { percent: 12.3, cores: 4 }, memory: { usedBytes: GB, totalBytes: 4 * GB }, disks: [] };
const more = { load: { one: 0.5, five: 1, fifteen: 2, host: true }, temperature: { celsius: 51.6 }, uptime: { seconds: 90_000, host: true } };
const draw = (stats: SystemStats) => render(<SystemStatsWidget title="Server" stats={stats} />);
const line = () => screen.getByText(/^Measuring|container's/).textContent;

describe("the System stats card", () => {
  it("has a row for each, in their order, and a bar for the shares alone", () => {
    const { container } = draw({ ...base, ...more, network: { inPerSecond: 2048, outPerSecond: 512, host: false } });
    expect(screen.getAllByRole("listitem").map((r) => r.textContent?.replace(/\u00a0/g, " "))).toEqual([
      "CPU12%",
      "Load0.50 · 1.00 · 2.00Averaged over 1, 5 and 15 minutes",
      "CPU temperature52 °C",
      "Memory1.0 GiB of 4.0 GiB",
      "Network2.0 KiB/s in, 512 B/s out",
      "Uptime1d 1h",
    ]);
    expect(container.querySelectorAll('[style*="width"]')).toHaveLength(2);
    expect(line()).toBe("CPU, memory and network are this container's; load, temperature and uptime are the host machine's");
  });

  it("says the temperature in the viewer's own units, as the weather and the sensors do", () => {
    viewer.units = "imperial";
    draw({ ...base, cpu: null, memory: null, temperature: more.temperature });
    expect(screen.getByRole("listitem").textContent?.replace(/\u00a0/g, " ")).toBe("CPU temperature125 °F");
  });

  it("says whose figures they are where they're all one's", () => {
    const { unmount } = draw(base);
    expect(line()).toBe("Measuring this container's resources");
    unmount();
    const second = draw({ ...base, source: "host", ...more });
    expect(line()).toBe("Measuring the host machine");
    second.unmount();
    // A container's card with nothing of its own on it.
    const third = draw({ ...base, cpu: null, memory: null, uptime: more.uptime });
    expect(line()).toBe("Measuring the host machine");
    third.unmount();
    draw({ ...base, cpu: null, uptime: more.uptime });
    expect(line()).toBe("Memory is this container's; uptime is the host machine's");
  });

  // Two readings a moment apart had it at 0 B/s for half a minute.
  it("says the network is being measured until there's something to go by", () => {
    draw({ ...base, cpu: null, memory: null, network: { measuring: true, host: true } });
    expect(screen.getByRole("listitem").textContent).toBe("NetworkBeing measured");
    expect(line()).toBe("Measuring the host machine");
  });
});
