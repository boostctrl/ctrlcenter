import { describe, expect, it } from "vitest";
import { integrationTrouble } from "@/components/monitor/trouble";
import type { MonitorEntry } from "./monitor";
import type { ServiceId } from "./services/ids";
import { troubleWords } from "./status";
import { statusTrouble } from "./status-trouble";
import { NOW, SNAPSHOTS } from "./testing/leak-snapshots";

const entry = (label: string, over: Partial<Record<keyof MonitorEntry, unknown>> = {}, type: ServiceId = "sonarr") =>
  ({ id: label, type, label, configured: true, enabled: true, urlSet: true, actionsAllowed: false, data: { ...(SNAPSHOTS.sonarr as object), health: [] }, error: null, at: NOW, readAt: NOW, ...over }) as unknown as MonitorEntry;
const refused = { data: null, error: "Invalid API key" };
const off = { data: null, error: "Couldn't connect" };
const said = (...entries: MonitorEntry[]) => {
  const t = statusTrouble(entries, NOW);
  return t && troubleWords(t);
};

// #916, decided on #1075: what an admin's status line says of the integrations.
describe("statusTrouble", () => {
  it("names one that's broken, and counts several", () => {
    expect(said(entry("Sonarr"))).toBeNull();
    expect(said(entry("Sonarr"), entry("Radarr", refused))).toBe("Radarr needs fixing");
    expect(said(entry("Sonarr", refused), entry("Radarr", refused))).toBe("2\u00a0integrations need fixing");
  });

  // Its page says there's no answer, so there's nothing in it to fix.
  it("says one that's off isn't answering, and of some of each that they need a look", () => {
    expect(said(entry("Radarr", off))).toBe("Radarr isn't answering");
    expect(said(entry("Radarr", { ...off, error: "Timed out" }), entry("Sonarr", off))).toBe("2\u00a0integrations aren't answering");
    expect(said(entry("Radarr", refused), entry("Sonarr", off))).toBe("2\u00a0integrations need a look");
    // It's up, and what's wrong is for someone to mend, before a restart or after.
    for (const error of ["Certificate expired", "Certificate not trusted: add it", "Name not found", "Invalid API key", "HTTP 500"]) {
      expect(said(entry("Radarr", { ...off, error })), error).toBe("Radarr needs fixing");
      expect(said(entry("Radarr", { error, readAt: NOW - 360_000 })), error).toBe("Radarr needs fixing");
    }
    for (const error of ["Connection refused", "Timed out after 6s", "Host unreachable", "Connection lost: gone"]) expect(said(entry("Radarr", { ...off, error })), error).toBe("Radarr isn't answering");
  });

  it("leaves one worth a look to its card, one that's off, and one not read yet", () => {
    const amber = entry("TrueNAS", { data: { ...(SNAPSHOTS.truenas as object), pools: [], alerts: [{ level: "warning", message: "An update is available" }] } }, "truenas");
    expect(integrationTrouble(amber, NOW).map((t) => t.tone)).toEqual(["warn"]);
    expect(said(amber)).toBeNull();
    expect(said(entry("Sonarr", { ...off, configured: false, enabled: false }), entry("Radarr", { ...off, error: null, at: null }))).toBeNull();
  });

  it("waits a while over one that answered before", () => {
    const since = (minutes: number) => entry("Sonarr", { error: "Couldn't connect", readAt: NOW - minutes * 60_000 });
    expect(said(since(3))).toBeNull();
    expect(said(since(6))).toBe("Sonarr isn't answering");
    expect(said(since(6), entry("Radarr", refused))).toBe("2\u00a0integrations need a look");
    expect(said(since(6), entry("Lidarr", { error: "Timed out", readAt: NOW - 900_000 }))).toBe("2\u00a0integrations aren't answering");
  });
});
