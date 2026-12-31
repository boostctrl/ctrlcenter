import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MonitorIntegrationContext } from "../actions";
import type { TruenasDetail as TruenasDetailData } from "@/lib/services/truenas";
import TruenasDetail from "./TruenasDetail";

// TrueNAS's page (#515) with a list that didn't come back (#1138): it said
// "None active" of alerts it hadn't read.

const data: TruenasDetailData = { pools: [], apps: [], alerts: [], system: null, disks: [], poolDetail: [] };
const stat = (label: string) => screen.getAllByText(label).find((el) => el.tagName === "SPAN")!.parentElement!.textContent;

describe("TruenasDetail", () => {
  it("says what it couldn't read, where it said there was none", () => {
    render(<TruenasDetail data={{ ...data, unread: ["apps", "alerts"] }} />);
    expect(stat("Alerts")).toBe("Alerts—Couldn't be read");
    expect(stat("Apps running")).toBe("Apps running—Couldn't be read");
    expect(screen.getByText("TrueNAS didn't list its apps.")).toBeTruthy();
  });

  it("says there are none when there are none", () => {
    render(<TruenasDetail data={data} />);
    expect(stat("Alerts")).toBe("Alerts0None active");
    expect(screen.getByText("No apps installed.")).toBeTruthy();
  });

  // #1444. Most of its figures were read and then dropped.
  describe("its charts", () => {
    afterEach(() => vi.unstubAllGlobals());
    const charts = async (series: Record<string, number[]>, over: Partial<TruenasDetailData> = {}) => {
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ range: "day", at: [0, 900_000, 1_800_000], series })));
      render(
        <MonitorIntegrationContext.Provider value="nas">
          <TruenasDetail data={{ ...data, ...over }} />
        </MonitorIntegrationContext.Provider>
      );
      return (await screen.findAllByRole("img")).map((el) => el.getAttribute("aria-label"));
    };
    const disks = ["sdb", "sda"].map((name, i) => ({ name, metric: `disk-${name}`, model: "", size: null, kind: "HDD" as const, pool: null, temperature: [46, 39][i] }));

    it("are of its load, its memory and its disks, and say in words what hardly moved", async () => {
      const said = await charts({ used: [0.9, 0.906, 0.91], apps: [5, 5, 5], load: [1, 3, 2], services: [0.2, 0.22, 0.25], cache: [0.6, 0.55, 0.5], "disk-sda": [36, 37, 38], "disk-sdb": [39, 41, 40] }, { disks });
      expect(said).toEqual([
        "Load average, in 15-minute averages: Load average now 2.00, peak 3.00",
        "Memory in use, in 15-minute averages: Services now 25%, peak 25%; ZFS cache now 50%, peak 60%",
        "Disk temperatures, in 15-minute averages: sdb now 46°C, warm, peak 46°C; sda now 39°C, peak 39°C",
      ]);
      expect(screen.getByRole("heading", { name: "Hardly moved in the last 24 hours" }).nextElementSibling?.textContent).toBe("Fullest poolbetween 90% and 91%");
    });

    // #1444's try-out: hot for some minutes, then asleep, it wasn't on the day.
    it("have a disk that gave a temperature for only a moment of the day", async () => {
      const said = await charts({ load: [1, 3, 2], "disk-sda": [null, 56, null] as number[] }, { disks: disks.slice(1).map((d) => ({ ...d, temperature: null })) });
      expect(said[1]).toBe("Disk temperatures, in 15-minute averages: sda: none now, peak 56°C");
    });

    it("say so in words where no disk gives its temperature", async () => {
      expect(await charts({ load: [1, 3, 2] }, { disks: disks.map((d) => ({ ...d, temperature: null })) })).toEqual(["Load average, in 15-minute averages: Load average now 2.00, peak 3.00"]);
      expect(screen.getByRole("heading", { name: "Disk temperatures" }).nextElementSibling?.textContent).toBe("No disk gave a temperature in the last 24 hours.");
    });

    // #1530: "sdg" alone said little of which it is.
    it("say which pool a disk is in, or its model where it's in none", async () => {
      const said = await charts({ "disk-sda": [36, 37, 38], "disk-sdb": [39, 41, 40] }, { disks: [{ ...disks[0], pool: "tank", model: "WDC WD80" }, { ...disks[1], model: "Samsung SSD 870" }] });
      expect(said).toEqual(["Disk temperatures, in 15-minute averages: sdb (tank) now 46°C, warm, peak 46°C; sda (Samsung SSD 870) now 39°C, peak 39°C"]);
    });
  });
});
