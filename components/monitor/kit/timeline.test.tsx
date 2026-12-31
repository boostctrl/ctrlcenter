import { describe, it, expect, vi, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { formatBytes, formatDuration } from "@/lib/format";
import { MonitorIntegrationContext } from "../actions";

// The viewer's zone (#752): UTC, unnamed, unless a test sets another.
const zone = vi.hoisted(() => ({ value: { timezone: "UTC", zoneTag: "" } }));
vi.mock("@/components/PrefsProvider", () => ({ useViewerZone: () => zone.value }));

const { HistoryCharts, LineChart } = await import("./timeline");

// The line chart of recorded readings (#530).
const at = [0, 60_000, 120_000, 180_000];
const fmt = (v: number) => `${v} MB/s`;

describe("LineChart", () => {
  it("waits for two readings before drawing", () => {
    render(<LineChart label="Speed" at={at} format={fmt} series={[{ label: "Download", color: 1, values: [null, null, null, 4] }]} />);
    expect(screen.getByText(/Collecting readings/)).toBeDefined();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("says what it shows, and answers the arrow keys with each series at that moment", () => {
    render(
      <LineChart
        label="Speed"
        at={at}
        format={fmt}
        series={[
          { label: "Download", color: 1, values: [2, 8, null, 4] },
          { label: "Upload", color: 3, values: [1, 1, null, 2] },
        ]}
      />
    );
    const chart = screen.getByRole("img");
    expect(chart.getAttribute("aria-label")).toBe("Speed: Download now 4 MB/s, peak 8 MB/s; Upload now 2 MB/s, peak 2 MB/s");
    // From the newest reading back one: the gap reads as no reading.
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    expect(screen.getByRole("status").textContent).toMatch(/Download–Upload–$/);
    fireEvent.keyDown(chart, { key: "Home" });
    expect(screen.getByRole("status").textContent).toMatch(/Download2 MB\/sUpload1 MB\/s$/);
    // The legend names each series with its latest reading.
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Download4 MB/s", "Upload2 MB/s"]);
  });
});

// On a phone or a tablet, no reading could be had from it at all (#1444).
describe("LineChart under a finger", () => {
  afterEach(() => vi.useRealTimers());
  // A plot 300 wide: a reading to every hundred.
  const draw = () => {
    render(
      <>
        <LineChart label="Speed" at={at} format={fmt} series={[{ label: "Download", color: 1, values: [2, 8, 5, 4] }]} />
        <p>Elsewhere</p>
      </>
    );
    const chart = screen.getByRole("img");
    chart.getBoundingClientRect = () => ({ left: 0, width: 300 }) as DOMRect;
    return chart;
  };
  const touch = (x: number, y = 50) => ({ pointerType: "touch", isPrimary: true, clientX: x, clientY: y });
  const said = () => screen.queryByRole("status")?.textContent?.match(/Download(.*)/)?.[1] ?? null;

  it("reads where it's tapped, and keeps that until something else is", () => {
    const chart = draw();
    fireEvent.pointerDown(chart, touch(110));
    expect(said()).toBeNull();
    fireEvent.pointerUp(chart, touch(110));
    fireEvent.pointerLeave(chart, touch(110));
    expect(said()).toBe("8 MB/s");
    // The page scrolled by it, or beside it, isn't a tap.
    fireEvent.pointerDown(chart, touch(200));
    fireEvent.pointerMove(chart, touch(202, 90));
    fireEvent.pointerCancel(chart, touch(202, 90));
    fireEvent.pointerDown(screen.getByText("Elsewhere"), touch(0));
    expect(said()).toBe("8 MB/s");
    fireEvent.pointerUp(screen.getByText("Elsewhere"), touch(0));
    expect(said()).toBeNull();
  });

  it("reads along the way it's drawn, and leaves up and down to the page", () => {
    const chart = draw();
    expect(chart.className).toContain("touch-pan-y");
    fireEvent.pointerDown(chart, touch(10));
    fireEvent.pointerMove(chart, touch(14, 80));
    expect(said()).toBeNull();
    fireEvent.pointerMove(chart, touch(95, 60));
    expect(said()).toBe("8 MB/s");
    fireEvent.pointerMove(chart, touch(290, 60));
    expect(said()).toBe("4 MB/s");
  });

  it("reads where it rests", () => {
    vi.useFakeTimers();
    const chart = draw();
    fireEvent.pointerDown(chart, touch(0));
    act(() => void vi.advanceTimersByTime(200));
    expect(said()).toBe("2 MB/s");
    // One that went on to scroll before that wasn't resting.
    cleanup();
    const next = draw();
    fireEvent.pointerDown(next, touch(0));
    fireEvent.pointerCancel(next, touch(0));
    act(() => void vi.advanceTimersByTime(200));
    expect(said()).toBeNull();
  });

  it("changes nothing for a mouse, which reads while it's over it", () => {
    const chart = draw();
    fireEvent.pointerMove(chart, { pointerType: "mouse", clientX: 205, clientY: 5 });
    expect(said()).toBe("5 MB/s");
    fireEvent.pointerLeave(chart, { pointerType: "mouse" });
    expect(said()).toBeNull();
  });
});

// #1442: "Down 45" stood over a line ending at 7.
describe("LineChart's line", () => {
  const end = () => {
    fireEvent.keyDown(screen.getByRole("img"), { key: "End" });
    return screen.getByRole("status").textContent;
  };
  it("ends at the figure beside it, but where the last reading is an older one", () => {
    const { unmount } = render(<LineChart label="Down" at={at} format={String} series={[{ label: "Down", color: 1, values: [1, 7, 7, null], now: 45 }]} />);
    fireEvent.keyDown(screen.getByRole("img"), { key: "ArrowLeft" });
    expect(screen.getByRole("status").textContent).toMatch(/Down45$/);
    expect(end()).toMatch(/Down–$/);
    unmount();
    const later = [...at, 240_000, 300_000];
    render(<LineChart label="Down" at={later} format={String} series={[{ label: "Down", color: 1, values: [1, 7, null, null, null, null], now: 45 }]} />);
    fireEvent.keyDown(screen.getByRole("img"), { key: "Home" });
    fireEvent.keyDown(screen.getByRole("img"), { key: "ArrowRight" });
    expect(screen.getByRole("status").textContent).toMatch(/Down7$/);
  });
});

// #868: Seerr's legend read "Waiting 3" beside a card saying 2, the last
// reading recorded lagging an approval.
describe("LineChart's legend", () => {
  it("says the page's own figure where it has one", () => {
    render(
      <LineChart
        label="Requests"
        at={at}
        format={String}
        series={[
          { label: "Waiting", color: 4, values: [3, 3, 3, 3], now: 2 },
          { label: "Processing", color: 1, values: [2, 2, 2, 2] },
        ]}
      />
    );
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Waiting2", "Processing2"]);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Requests: Waiting now 2, peak 3; Processing now 2, peak 2");
  });
});

// #1444: a disk that had gone to sleep read as 51°C on the day's chart, beside
// "Spun down" in the list, and a phone had no way to read a moment.
describe("LineChart, tried on a NAS", () => {
  const disk = () => render(<LineChart label="Disks" at={at} format={(v) => `${v}°C`} series={[{ label: "Disk 2", color: 1, values: [49, 50, 51, null], now: null }]} />);
  it("has none now of what the page knows has none, however new its last reading", () => {
    disk();
    expect(screen.getByRole("listitem").textContent).toBe("Disk 2none now");
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Disks: Disk 2: none now, peak 51°C");
  });
  it("keeps the moment a finger tapped, until it leaves the chart", () => {
    disk();
    const chart = screen.getByRole("img");
    chart.getBoundingClientRect = () => ({ left: 0, width: 300 }) as DOMRect;
    fireEvent.pointerDown(chart, { pointerType: "touch", isPrimary: true, clientX: 100 });
    fireEvent.pointerUp(chart, { pointerType: "touch", isPrimary: true, clientX: 100 });
    fireEvent.pointerLeave(chart, { pointerType: "touch" });
    expect(screen.getByRole("status").textContent).toMatch(/Disk 250°C$/);
    fireEvent.blur(chart);
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.pointerMove(chart, { pointerType: "mouse", clientX: 100 });
    fireEvent.pointerLeave(chart, { pointerType: "mouse" });
    expect(screen.queryByRole("status")).toBeNull();
  });
});

// #1444's try-out.
describe("LineChart's figures now", () => {
  const warm = { tone: "warn" as const, says: "warm" };
  const draw = (stale: boolean) =>
    render(
      <LineChart
        label="Disks"
        at={at}
        stale={stale}
        format={(v) => `${v}°C`}
        series={[
          { label: "sda", color: 1, values: [44, 46, 47, 47], now: 47, mark: (v) => (v >= 45 ? warm : undefined) },
          { label: "sdb", color: 2, values: [38, 38, 38, 38], now: 38, mark: () => undefined },
          // Asleep since the last reading, which stood as its own.
          { label: "sdc", color: 3, values: [44, 44, 44, 44], now: null, none: "spun down" },
        ]}
      />
    );
  const legend = () => screen.getAllByRole("listitem").map((li) => li.textContent);

  it("mark what's too high, and say why there's none", () => {
    draw(false);
    expect(legend()).toEqual(["sda47°C, warm", "sdb38°C", "sdcspun down"]);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Disks: sda now 47°C, warm, peak 47°C; sdb now 38°C, peak 38°C; sdc: spun down, peak 44°C");
  });

  it("are none while the service doesn't answer", () => {
    draw(true);
    expect(legend()).toEqual(["sda", "sdb", "sdc"]);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Disks: sda: none now, peak 47°C; sdb: none now, peak 38°C; sdc: none now, peak 44°C");
  });
});

// #752: the axis and the readout were in the browser's zone.
// #1138: a figure a service stopped giving read as what it is now, and a
// scale of whole numbers said one that wasn't.
describe("LineChart's figures", () => {
  const chart = (values: (number | null)[], format = (v: number) => String(Math.round(v))) =>
    render(<LineChart label="Alerts" at={values.map((_, i) => Date.UTC(2026, 11, 24, 10, i))} format={format} series={[{ label: "Open", color: 1, values }]} />);

  it("has none now of one no longer recorded, and the last through a gap", () => {
    chart([3, 3, 2, null, null, null]);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Alerts: Open: none now, peak 3");
    cleanup();
    chart([3, 3, 2, null, null]);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Alerts: Open now 2, peak 3");
  });

  it("leaves out a middle its figures would round", () => {
    const scale = (c: HTMLElement) => [...c.querySelectorAll("[aria-hidden].w-14 > span")].map((s) => s.textContent);
    expect(scale(chart([0, 1, 1]).container)).toEqual(["1", "", "0"]);
    expect(scale(chart([0, 2, 2]).container)).toEqual(["2", "1", "0"]);
    expect(scale(chart([0, 1, 1], (v) => v.toFixed(1)).container)).toEqual(["1.0", "0.5", "0"]);
    // "0.5%, 0.3%, 0" (#1442's try-out).
    const percent = (d: number) => (v: number) => `${v.toFixed(d)}%`;
    expect(scale(chart([0, 0.4, 0.4], percent(1)).container)).toEqual(["0.5%", "", "0"]);
    expect(scale(chart([0, 0.4, 0.4], percent(2)).container)).toEqual(["0.50%", "0.25%", "0"]);
    expect(scale(chart([0, 4000, 4000], (v) => (v >= 5000 ? "5k" : v.toLocaleString("en-US"))).container)).toEqual(["5k", "2,500", "0"]);
  });

  // "1000 GiB" took two lines beside the chart.
  it("tops a scale of bytes at the next unit", () => {
    const GiB = 1024 ** 3;
    const { container } = render(<LineChart label="Disk" steps="binary" at={[1, 2]} format={formatBytes} series={[{ label: "Used", color: 1, values: [700 * GiB, 800 * GiB] }]} />);
    expect([...container.querySelectorAll("[aria-hidden].w-14 > span")].map((s) => s.textContent)).toEqual([formatBytes(1024 * GiB), "512 GiB", "0"]);
  });

  // PeaNUT's battery time read "1h 23m, 41m, 0": a scale to 5,000 seconds.
  it("goes by minutes, hours and days for a time", () => {
    const scale = (most: number) => {
      const { container, unmount } = render(<LineChart label="Left" steps="time" at={[1, 2]} format={formatDuration} series={[{ label: "Left", color: 1, values: [0, most] }]} />);
      const said = [...container.querySelectorAll("[aria-hidden].w-14 > span")].map((s) => s.textContent);
      unmount();
      return said;
    };
    expect(scale(2_940)).toEqual(["1h", "30m", "0"]);
    expect(scale(5_000)).toEqual(["2h", "1h", "0"]);
    expect(scale(240)).toEqual(["5m", "", "0"]);
    expect(scale(20 * 3_600)).toEqual(["1d", "12h", "0"]);
    expect(scale(30 * 3_600)).toEqual(["2d", "1d", "0"]);
  });
});

// #1444: from zero, a NAS's disks were one band across the middle.
describe("LineChart's degrees", () => {
  it("go by tens around what's shown, and fill nothing under them", () => {
    const scale = (values: number[], steps?: "degrees") => {
      const { container, unmount } = render(<LineChart label="Disks" at={at} format={(v) => `${v}°C`} steps={steps} series={[{ label: "sda", color: 1, values }]} />);
      const said = [...container.querySelector("[aria-hidden].w-14")!.children].map((el) => el.textContent);
      const filled = container.querySelectorAll('path[opacity="0.12"]').length;
      unmount();
      return [said, filled];
    };
    expect(scale([33, 36, 47, 52], "degrees")).toEqual([["60°C", "45°C", "30°C"], 0]);
    expect(scale([35, 35, 36, 35], "degrees")).toEqual([["50°C", "40°C", "30°C"], 0]);
    expect(scale([8, 9, 9, 9], "degrees")).toEqual([["20°C", "10°C", "0"], 1]);
    expect(scale([33, 36, 47, 52])).toEqual([["100°C", "50°C", "0"], 1]);
  });
});

// #1444: a day that touched 100% said it peaked at 31%, and a disk hot for a
// few minutes and then asleep wasn't on it.
describe("A day's averages", () => {
  const noon = Date.UTC(2026, 11, 31, 12);
  const quarter = 15 * 60_000;
  const times = [0, 1, 2, 3].map((i) => noon + i * quarter);
  const draw = (values: (number | null)[], peak?: { at: number; value: number }, begun = false) =>
    render(<LineChart label="CPU" at={times} averaged begun={begun} format={(v) => `${v}%`} series={[{ label: "CPU", color: 1, values, peak }]} />);

  it("say they are, and the true peak where the line hides it", () => {
    draw([10, 31, 10, 10], { at: noon + 20 * 60_000, value: 100 });
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("CPU, in 15-minute averages: CPU now 10%, peak 100%");
    expect(screen.getByRole("listitem").textContent).toBe("CPU10%peak 100% at 12:20 PM");
    cleanup();
    // One the line all but reaches is heard, and not written under it.
    draw([10, 31, 10, 10], { at: noon + 20 * 60_000, value: 32 });
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("peak 32%");
    expect(screen.getByRole("listitem").textContent).toBe("CPU10%");
  });

  it("say of yesterday's that they were", () => {
    const start = Date.UTC(2026, 11, 30, 23, 30);
    const across = [0, 1, 2, 3].map((i) => start + i * quarter);
    render(<LineChart label="CPU" at={across} averaged format={String} series={[{ label: "CPU", color: 1, values: [5, 5, 5, 5], peak: { at: start, value: 90 } }]} />);
    expect(screen.getByText("Now").parentElement?.firstElementChild?.textContent).toBe("Yesterday 11:30 PM");
    expect(screen.getByRole("listitem").textContent).toBe("CPU5peak 90 yesterday 11:30 PM");
    fireEvent.keyDown(screen.getByRole("img"), { key: "Home" });
    expect(screen.getByRole("status").textContent).toMatch(/^Yesterday 11:30 PM/);
    fireEvent.keyDown(screen.getByRole("img"), { key: "End" });
    expect(screen.getByRole("status").textContent).toMatch(/^12:15 AM/);
  });

  it("have a dot for a reading with none beside it", () => {
    const dots = (container: HTMLElement) => container.querySelector("path[stroke-width='7']")!.getAttribute("d");
    expect(dots(draw([null, 40, null, null], undefined, true).container)).toBe("M200.0,32.0h0");
    cleanup();
    expect(dots(draw([50, null, 40, null, 25, 25]).container)).toBe("M0.0,0.0h0M240.0,32.0h0");
    cleanup();
    draw([null, 40, null, null]);
    expect(screen.getByText(/Collecting readings/)).toBeDefined();
  });
});

describe("LineChart's times", () => {
  it("are in the viewer's zone, named once on the axis and on the readout", () => {
    zone.value = { timezone: "Asia/Tokyo", zoneTag: "Tokyo" };
    try {
      // 12:00, 12:30 and 13:00 UTC: 9:00, 9:30 and 10:00 PM in Tokyo.
      const times = [0, 30, 60].map((m) => Date.parse("2026-07-10T12:00:00Z") + m * 60_000);
      render(<LineChart label="Speed" at={times} format={fmt} series={[{ label: "Download", color: 1, values: [1, 2, 3] }]} />);
      expect(screen.getByText("Now").parentElement?.textContent).toBe("9:00 PM Tokyo9:30 PMNow");
      fireEvent.keyDown(screen.getByRole("img"), { key: "Home" });
      expect(screen.getByRole("status").textContent).toMatch(/^9:00 PM Tokyo/);
    } finally {
      zone.value = { timezone: "UTC", zoneTag: "" };
    }
  });
});

// #1087: Hour and 24 hours were a Tab stop each, with no arrow keys.
describe("HistoryCharts' time range", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is one Tab stop, on the range shown, and the arrows move between them", async () => {
    const user = userEvent.setup();
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        return Response.json({ range: url.endsWith("day") ? "day" : "hour", at: [], series: {} });
      })
    );
    render(
      <MonitorIntegrationContext.Provider value="qb">
        <HistoryCharts charts={[{ title: "Speed", metrics: [{ key: "down", label: "Download", color: 1 }], format: String }]} />
      </MonitorIntegrationContext.Provider>
    );
    const row = screen.getByRole("group", { name: "Time range" });
    const stops = () => within(row).getAllByRole("button").filter((b) => b.tabIndex === 0).map((b) => b.textContent);
    expect(stops()).toEqual(["Hour"]);
    within(row).getByRole("button", { name: "Hour" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(within(row).getByRole("button", { name: "24 hours" }));
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(within(row).getByRole("button", { name: "Hour" }));
    await user.keyboard("{End}{Enter}");
    expect(within(row).getByRole("button", { name: "24 hours" }).getAttribute("aria-pressed")).toBe("true");
    expect(stops()).toEqual(["24 hours"]);
    await waitFor(() => expect(asked.at(-1)).toBe("/api/monitor/qb/history?range=day"));
  });
});
