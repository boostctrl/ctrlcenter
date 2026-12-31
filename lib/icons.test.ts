import { afterEach, describe, it, expect, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

// The picker's list of every icon, from this server (app/api/icons/names).
describe("the picker's icon list", () => {
  const LISTS = [
    { id: "dashboard-icons", names: ["ghost", "plex"] },
    { id: "mdi", names: ["printer"] },
  ];

  it("is asked for once", async () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () => Response.json({ sets: LISTS }));
    vi.stubGlobal("fetch", fetchMock);
    const { fetchIconLists } = await import("./icons");
    expect(await fetchIconLists()).toEqual(LISTS);
    expect(await fetchIconLists()).toEqual(LISTS);
    expect(fetchMock.mock.calls).toEqual([["/api/icons/names"]]);
  });

  it("says when it couldn't be had, and asks again the next time", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Couldn't get the icon list" }, { status: 502 })));
    const { fetchIconLists } = await import("./icons");
    await expect(fetchIconLists()).rejects.toThrow("Failed to load icon list");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ sets: LISTS })));
    expect(await fetchIconLists()).toEqual(LISTS);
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

  // #1418: the server draws those of the other sets for the card.
  it("tells the server which card another set's icon is on", async () => {
    const { isFaintIcon, resolveIconUrl, resolveThemedIconUrl } = await import("./icons");
    expect(resolveThemedIconUrl("mdi-printer", {}, false)).toBe("/api/icons/cdn/mdi-printer?on=dark");
    expect(resolveThemedIconUrl("sh-plex", {}, true)).toBe("/api/icons/cdn/sh-plex?on=light");
    expect(resolveIconUrl("mdi-printer")).toBe("/api/icons/cdn/mdi-printer");
    expect(isFaintIcon("/api/icons/cdn/sh-odd?on=dark", { "sh-odd": { faint: "dark" } }, false)).toBe(true);
  });

  it("is Material's when it's named with a colon, as Home Assistant does", async () => {
    const { resolveIconUrl, resolveThemedIconUrl } = await import("./icons");
    expect(resolveIconUrl("mdi:printer")).toBe("/api/icons/cdn/mdi-printer");
    expect(resolveThemedIconUrl(" MDI:Printer ", {}, false)).toBe("/api/icons/cdn/mdi-printer?on=dark");
    expect(resolveIconUrl("sh:plex")).toBe("/api/icons/cdn/sh-plex");
  });

  it("isn't known of an uploaded icon or one from an address", async () => {
    const { isFaintIcon } = await import("./icons");
    for (const url of ["/api/icons/radarr", "https://example.com/api/icons/cdn/radarr", "https://example.com/radarr"]) expect(isFaintIcon(url, index, false)).toBe(false);
  });
});
