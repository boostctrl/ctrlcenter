import { describe, it, expect } from "vitest";
import type { MonitorEntry } from "@/lib/monitor";
import { stopsDownloads, worthALook } from "./trouble";
import { GLANCES, PUBLIC_GLANCES } from "./glances";

// #804: the *arr warnings that mean nothing can be fetched, and the card's
// health line.
describe("an *arr's warnings", () => {
  it("count as trouble when they stop downloads, and not when they're routine", () => {
    expect(stopsDownloads("Indexer Nyaa is unavailable due to failures for more than 6 hours")).toBe(true);
    expect(stopsDownloads("Indexers unavailable due to failures: Nyaa, 1337x")).toBe(true);
    expect(stopsDownloads("Download client qBittorrent is unavailable due to failures")).toBe(true);
    expect(stopsDownloads("Missing root folder: /tv")).toBe(true);
    expect(stopsDownloads("Root folder /tv does not exist")).toBe(true);
    expect(stopsDownloads("No indexers available with RSS sync enabled, Sonarr will not grab new releases automatically")).toBe(true);
    expect(stopsDownloads("New update is available")).toBe(false);
    expect(stopsDownloads("Branch develop is not a valid release branch")).toBe(false);
  });

  it("are counted on the card whether or not something landed", () => {
    const d = {
      upcoming: [],
      recent: [{ title: "Andor S01E05", event: "Imported", at: Date.parse("2026-11-14T10:00:00Z") }],
      health: [{ type: "warning" as const, message: "Indexer Nyaa is unavailable" }],
    } as unknown as Parameters<typeof GLANCES.sonarr>[0];
    const g = GLANCES.sonarr(d, Date.parse("2026-11-14T12:00:00Z"));
    expect(g.lines.at(-1)).toBe("1 warning");
    expect(g.alert).toBe(false);
  });
});

// #804's try-out: nothing was amber, and a board tile said nothing at all.
describe("an *arr whose only trouble is amber", () => {
  const NOW = Date.parse("2026-11-14T12:00:00Z");
  const sonarr = (health: { type: "error" | "warning" | "notice"; message: string }[]): MonitorEntry =>
    ({
      id: "sonarr",
      type: "sonarr",
      label: "Sonarr",
      configured: true,
      enabled: true,
      urlSet: true,
      actionsAllowed: false,
      error: null,
      at: NOW,
      data: { upcoming: [], recent: [{ title: "Andor S01E05", event: "imported", at: NOW - 3600_000 }], health },
    }) as unknown as MonitorEntry;

  it("is worth a look when a warning stops downloads, and not for a routine one or an error", () => {
    expect(worthALook(sonarr([{ type: "warning", message: "Indexer Nyaa is unavailable due to failures for more than 6 hours" }]), NOW)).toBe(true);
    expect(worthALook(sonarr([{ type: "warning", message: "New update is available" }]), NOW)).toBe(false);
    expect(worthALook(sonarr([]), NOW)).toBe(false);
    // Red is red, whatever else is amber.
    const both = sonarr([
      { type: "error", message: "All download clients are unavailable due to failures" },
      { type: "warning", message: "Missing root folder: /tv" },
    ]);
    expect(worthALook(both, NOW)).toBe(false);
  });

  it("says nothing of its health on a public tile", () => {
    const d = { upcoming: [], recent: [], health: [{ type: "warning", message: "Indexer Nyaa is unavailable" }] } as unknown as Parameters<
      typeof PUBLIC_GLANCES.sonarr
    >[0];
    const g = PUBLIC_GLANCES.sonarr(d, NOW);
    expect(g.lines).toEqual(["0 grabbed or imported", "Nothing upcoming"]);
    expect(JSON.stringify(g)).not.toContain("Nyaa");
  });
});
