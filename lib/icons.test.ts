import { afterEach, describe, it, expect, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

// The picker's list of every icon, from this server (app/api/icons/names).
describe("the picker's icon list", () => {
  it("is asked for once", async () => {
    const fetchMock = vi.fn(async (_url: string) => Response.json({ names: ["ghost", "plex"] }));
    vi.stubGlobal("fetch", fetchMock);
    const { fetchIconSlugs } = await import("./icons");
    expect(await fetchIconSlugs()).toEqual(["ghost", "plex"]);
    expect(await fetchIconSlugs()).toEqual(["ghost", "plex"]);
    expect(fetchMock.mock.calls).toEqual([["/api/icons/names"]]);
  });

  it("says when it couldn't be had, and asks again the next time", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Couldn't get the icon list" }, { status: 502 })));
    const { fetchIconSlugs } = await import("./icons");
    await expect(fetchIconSlugs()).rejects.toThrow("Failed to load icon list");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ names: ["plex"] })));
    expect(await fetchIconSlugs()).toEqual(["plex"]);
  });
});

// The index as a page gets it (lib/icon-cache.ts compactIconMetadata).
describe("which of an icon's files is drawn, and whether it shows (#1304, #1328)", () => {
  const index = {
    portainer: { colors: { light: "portainer-dark", dark: "portainer" }, faint: "dark" as const },
    "portainer-dark": { faint: "light" as const },
    radarr: { faint: "dark" as const },
  };

  it("is the pale one on a dark page and the dark one on a light page", async () => {
    const { resolveThemedIconUrl } = await import("./icons");
    expect(resolveThemedIconUrl("portainer", index, false)).toBe("/api/icons/cdn/portainer-dark");
    expect(resolveThemedIconUrl("portainer", index, true)).toBe("/api/icons/cdn/portainer");
    expect(resolveThemedIconUrl("Radarr", index, false)).toBe("/api/icons/cdn/radarr");
  });

  it("goes by the file drawn, not the icon's name", async () => {
    const { isFaintIcon } = await import("./icons");
    const on = (file: string, light: boolean) => isFaintIcon(`/api/icons/cdn/${file}`, index, light);
    expect([on("radarr", false), on("radarr", true)]).toEqual([true, false]);
    expect([on("portainer-dark", false), on("portainer", true)]).toEqual([false, false]);
    expect([on("portainer", false), on("portainer-dark", true)]).toEqual([true, true]);
    expect(on("plex", false)).toBe(false);
  });

  it("isn't known of an uploaded icon or one from an address", async () => {
    const { isFaintIcon } = await import("./icons");
    for (const url of ["/api/icons/radarr", "https://example.com/api/icons/cdn/radarr", "https://example.com/radarr"]) expect(isFaintIcon(url, index, false)).toBe(false);
  });
});
