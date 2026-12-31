import { describe, expect, it } from "vitest";
import type { MonitorEntry } from "@/lib/monitor";
import { containersTrouble, containersWrong, sinceRestart } from "./container-words";
import { GLANCES, PUBLIC_GLANCES } from "./glances";
import { integrationTrouble } from "./trouble";

// #1528: a container that keeps restarting is said wherever one failing its
// health check is, in the same tone.
describe("what's said of a host's containers", () => {
  it("counts those unhealthy and those that keep restarting", () => {
    const said = [{ unhealthy: 0 }, { unhealthy: 2 }, { unhealthy: 0, restarting: 1 }, { unhealthy: 0, restarting: 3 }, { unhealthy: 1, restarting: 1 }, { unhealthy: 2, restarting: 2 }].map((t) => [containersWrong(t), containersTrouble(t)]);
    expect(said).toEqual([
      ["", undefined],
      ["2 unhealthy", "2 containers are unhealthy"],
      ["1 keeps restarting", "A container keeps restarting"],
      ["3 keep restarting", "3 containers keep restarting"],
      ["1 unhealthy · 1 keeps restarting", "A container is unhealthy, and one keeps restarting"],
      ["2 unhealthy · 2 keep restarting", "2 containers are unhealthy, and 2 keep restarting"],
    ]);
  });

  it("turns the card, the tile and the Overview red", () => {
    const totals = { running: 9, stopped: 0, unhealthy: 0, total: 10, restarting: 1 };
    const wrong = { alert: true, calm: true, lines: ["10 total", "1 keeps restarting"] };
    for (const g of [GLANCES, PUBLIC_GLANCES]) {
      expect(g.docker({ totals } as Parameters<typeof g.docker>[0], 0)).toMatchObject({ ...wrong, wrong: "1 keeps restarting" });
      expect(g.portainer({ totals, endpoints: [] } as unknown as Parameters<typeof g.portainer>[0], 0)).toMatchObject(wrong);
    }
    for (const type of ["docker", "portainer"]) {
      const entry = { id: type, type, label: type, configured: true, enabled: true, urlSet: true, actionsAllowed: false, data: { totals, containers: [], endpoints: [] }, error: null, at: 1 } as unknown as MonitorEntry;
      expect(integrationTrouble(entry, 0)).toEqual([{ kind: "tile", tone: "down", message: "A container keeps restarting" }]);
    }
  });

  it("says when it last stopped, and with what", () => {
    expect(["Restarting (1) 12 seconds ago", "Restarting (0) About a minute ago", "Up 14 seconds"].map(sinceRestart)).toEqual(["Exit code 1, 12 seconds ago", "Exit code 0, About a minute ago", "Up 14 seconds"]);
  });
});
