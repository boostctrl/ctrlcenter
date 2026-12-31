import { describe, expect, it } from "vitest";
import { integrationTrouble } from "@/components/monitor/trouble";
import type { MonitorEntry } from "./monitor";
import type { ServiceId } from "./services/ids";
import { troubleWords } from "./status";
import { statusTrouble } from "./status-trouble";
import { NOW, SNAPSHOTS } from "./testing/leak-snapshots";

const entry = (label: string, over: Partial<Record<keyof MonitorEntry, unknown>> = {}, type: ServiceId = "sonarr") =>
  ({ id: label, type, label, configured: true, enabled: true, urlSet: true, actionsAllowed: false, data: { ...(SNAPSHOTS.sonarr as object), health: [] }, error: null, at: NOW, readAt: NOW, ...over }) as unknown as MonitorEntry;
const out = { data: null, error: "Couldn't connect" };
const said = (...entries: MonitorEntry[]) => {
  const t = statusTrouble(entries, NOW);
  return t && troubleWords(t);
};

// #916, decided on #1075: what an admin's status line says of the integrations.
describe("statusTrouble", () => {
  it("names one that's broken, and counts several", () => {
    expect(said(entry("Sonarr"))).toBeNull();
    expect(said(entry("Sonarr"), entry("Radarr", out))).toBe("Radarr needs fixing");
    expect(said(entry("Sonarr", out), entry("Radarr", out))).toBe("2\u00a0integrations need fixing");
  });

  it("leaves one worth a look to its card, one that's off, and one not read yet", () => {
    const amber = entry("TrueNAS", { data: { ...(SNAPSHOTS.truenas as object), pools: [], alerts: [{ level: "warning", message: "An update is available" }] } }, "truenas");
    expect(integrationTrouble(amber, NOW).map((t) => t.tone)).toEqual(["warn"]);
    expect(said(amber)).toBeNull();
    expect(said(entry("Sonarr", { ...out, configured: false, enabled: false }), entry("Radarr", { ...out, error: null, at: null }))).toBeNull();
  });

  it("waits a while over one that answered before", () => {
    const since = (minutes: number) => entry("Sonarr", { error: "Couldn't connect", readAt: NOW - minutes * 60_000 });
    expect(said(since(3))).toBeNull();
    expect(said(since(6))).toBe("Sonarr isn't answering");
    expect(said(since(6), entry("Radarr", out))).toBe("2\u00a0integrations need fixing");
    expect(said(since(6), entry("Lidarr", { error: "Timed out", readAt: NOW - 900_000 }))).toBe("2\u00a0integrations aren't answering");
  });
});
