import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import MediaSettings from "./MediaSettings";
import { integrationSchema, settingsSchema, type Integration } from "@/lib/schema";
import type { SettingsDraft } from "../useSettingsDraft";

// The Media page's card on Admin → General (#840), as its try-out found it:
// an integration with a name of its own didn't say whether it was a Plex
// or a Jellyfin, and the switches were in the config's order.
afterEach(cleanup);

const integration = (id: string, type: string, name = "") => integrationSchema.parse({ id, type, name, url: "http://media.lan", apiKey: "k" }) as Integration;

describe("what feeds the Media page", () => {
  // #840's second try-out: Sonarr 4K, switched off as an integration, was
  // offered and ticked with nothing to say it fed nothing.
  it("says beside one switched off, or with no address, that it feeds nothing, with the way to it", () => {
    const integrations = [integration("sonarr", "sonarr"), { ...integration("sonarr-4k", "sonarr", "Sonarr 4K"), enabled: false }, { ...integration("radarr", "radarr"), url: "" }];
    const d = { settings: settingsSchema.parse({ media: { enabled: true, integrations: ["sonarr", "sonarr-4k", "radarr"] } }), setSettings: () => {}, integrations } as unknown as SettingsDraft;
    render(<MediaSettings d={d} />);
    const row = (label: string) => screen.getByRole("switch", { name: label }).closest("label")!;
    expect(row("Sonarr").textContent).toBe("SonarrThis week's episodes");
    expect(row("Sonarr 4K").textContent).toContain("It's switched off, so it feeds nothing.");
    expect(row("Radarr").textContent).toContain("It isn't set up (it has no address), so it feeds nothing.");
    const links = screen.getAllByRole("link", { name: "Open it in Integrations" }).map((l) => l.getAttribute("href"));
    expect(links).toEqual(["/admin/integrations?edit=sonarr-4k", "/admin/integrations?edit=radarr"]);
  });
  it("names each one's kind beside a name that doesn't say it, the kinds together", () => {
    const integrations = [
      integration("radarr", "radarr"),
      integration("box", "jellyfin", "Living room"),
      integration("sonarr-4k", "sonarr", "Sonarr 4K"),
      integration("plex", "plex"),
      integration("qb", "qbittorrent"),
      integration("den", "plex", "Den"),
      // The kind's letters in a word of its own aren't the kind.
      integration("complex", "plex", "Complex"),
      integration("hd", "plex", "plex-hd"),
      integration("sonarr", "sonarr"),
    ];
    const d = { settings: settingsSchema.parse({ media: { enabled: true } }), setSettings: () => {}, integrations } as unknown as SettingsDraft;
    render(<MediaSettings d={d} />);
    const switches = screen.getAllByRole("switch").slice(1).map((s) => s.getAttribute("aria-label"));
    expect(switches).toEqual(["Plex", "Den (Plex)", "Complex (Plex)", "plex-hd", "Living room (Jellyfin)", "Sonarr 4K", "Sonarr", "Radarr"]);
  });
});

// #1183: members can have the page taken from them under Permissions, which
// Members or Everyone can't say.
describe("who sees the Media page", () => {
  const d = { settings: settingsSchema.parse({ media: { enabled: true } }), setSettings: () => {}, integrations: [] } as unknown as SettingsDraft;
  it("is chosen here while members have it, and says where to change it when they don't", () => {
    render(<MediaSettings d={d} />);
    expect(screen.getByRole("group", { name: "Who sees the Media page" })).toBeTruthy();
    cleanup();
    render(<MediaSettings d={d} membersHave={false} />);
    expect(screen.queryByRole("group", { name: "Who sees the Media page" })).toBeNull();
    expect(screen.getByText(/any group given it: members don't have it/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Permissions" }).getAttribute("href")).toBe("/admin/people?view=permissions");
  });
});
