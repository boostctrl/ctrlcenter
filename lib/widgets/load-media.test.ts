import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";
import { FAKE_KEY, startFakeServices } from "../../scripts/fake-services.mjs";
import { useScratchConfig } from "@/lib/testing/routes";
import { integrationSchema, newInstance, type Settings } from "@/lib/schema";
import type { LayoutWidget } from "@/lib/layout";
import type { MediaCard } from "@/lib/media";
import { asWho } from "../testing/access";

// The Media page's rows as cards (#1202): what the board and a kiosk's
// ambient view hand each viewer, against the sample services.
let server: { base: string; close: () => Promise<void> };
let config: typeof import("@/lib/config");
let loadHomeData: typeof import("./load").loadHomeData;
let loadAmbient: typeof import("./ambient-load").loadAmbient;

const instances = [newInstance("mediaAdded", "added"), newInstance("mediaEpisodes", "episodes"), newInstance("mediaFilms", "films")];
const widgets: LayoutWidget[] = instances.map((w) => ({ id: w.id, type: w.type, span: 12, hidden: false }));

beforeAll(async () => {
  server = await startFakeServices();
  await useScratchConfig();
  config = await import("@/lib/config");
  // The board reads the forecast too, which would ask the real service.
  await config.updateSettings({ weather: { enabled: false } });
  await config.replaceWidgets(instances);
  await config.replaceIntegrations(
    (["plex", "sonarr", "radarr"] as const).map((type) => integrationSchema.parse({ id: type, type, url: `${server.base}/${type}`, apiKey: FAKE_KEY }))
  );
  ({ loadHomeData } = await import("./load"));
  ({ loadAmbient } = await import("./ambient-load"));
});
afterAll(() => server.close());

let settings: Settings;
const set = async (media: Partial<Settings["media"]>) => {
  await config.updateSettings({ media: { enabled: true, who: "everyone", integrations: ["plex", "sonarr", "radarr"], ...media } });
  settings = (await config.readConfigInternal()).settings;
};
beforeEach(() => set({}));
afterEach(() => vi.unstubAllGlobals());
// Every source's answers so far, so the next read asks afresh.
const forget = async () => {
  (await import("@/lib/media")).forgetMedia();
  (await import("@/lib/services/plex")).forgetPlexReadings();
};

const board = async (who: "admin" | "member" | "visitor") =>
  (await loadHomeData({ settings, instances, apps: [], bookmarks: [], groups: [], widgets, isAdmin: who === "admin", access: asWho(who, (await config.readConfigInternal()).settings.media.who), now: new Date() })).nodes;
type Props = { type: string; cards?: MediaCard[]; reason?: string };
const props = (node: unknown) => (isValidElement(node) ? (node as ReactElement<Props>).props : undefined);
const ambient = (deadlineMs = 10_000) => loadAmbient({ settings, widgets, instances, apps: [], statusEnabled: false, access: asWho("visitor", settings.media.who), now: new Date(), deadlineMs });

describe("the Media page's cards on a board", () => {
  it("each has its own row, with posters through CtrlCenter and nothing that names a server", async () => {
    // The first reading may be slower than the board waits: then it streams.
    await ambient();
    const nodes = await board("visitor");
    for (const id of ["added", "episodes", "films"]) {
      const cards = props(nodes[id])?.cards ?? [];
      expect(cards.length, id).toBeGreaterThan(0);
      expect(cards.length, id).toBeLessThanOrEqual(12);
      for (const c of cards) expect(c.poster ?? "/api/media/poster/").toMatch(/^\/api\/media\/poster\//);
      expect(JSON.stringify(cards)).not.toContain(server.base);
      expect(JSON.stringify(cards)).not.toContain(FAKE_KEY);
    }
    expect(props(nodes.films)!.cards!.every((c) => c.kind === "movie")).toBe(true);
    expect(props(nodes.episodes)!.cards!.every((c) => c.kind === "episode")).toBe(true);
  });

  it("goes to nobody the page isn't for, whatever rows it's handed", async () => {
    await set({ who: "members" });
    expect(await board("visitor")).toEqual({});
    expect(Object.keys(await board("member")).sort()).toEqual(["added", "episodes", "films"]);
    expect((await ambient()).panels).toEqual([]);
  });

  it("tells only an admin why, off or with nothing to feed it", async () => {
    await set({ enabled: false });
    expect(await board("member")).toEqual({});
    expect(props((await board("admin")).films)?.reason).toBe("off");
    await set({ integrations: ["plex"] });
    expect(Object.keys(await board("member"))).toEqual(["added"]);
    expect(props((await board("admin")).films)?.reason).toBe("unfed");
  });
});

describe("the Media page's cards on a kiosk's ambient view", () => {
  it("are panels of titles, without their posters", async () => {
    const { panels, troubles } = await ambient();
    expect(troubles).toEqual([]);
    expect(panels.map((p) => (p.kind === "media" ? [p.id, p.title, p.items.length > 0] : p.kind))).toEqual([
      ["added", "Added lately", true],
      ["episodes", "This week’s episodes", true],
      ["films", "Films coming", true],
    ]);
    expect(JSON.stringify(panels)).not.toContain("poster");
  });

  it("keep their place while they're read, and say when they can't be", async () => {
    await forget();
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    const slow = await ambient(20);
    expect(slow.late).toBe(true);
    expect(slow.panels.every((p) => p.kind === "media" && p.pending === true)).toBe(true);
    await forget();
    vi.stubGlobal("fetch", () => Promise.reject(new Error("down")));
    const down = await ambient();
    expect(down.troubles).toEqual(["Can't read what was added lately", "Can't read this week's episodes", "Can't read the films coming"]);
    expect(down.panels.every((p) => p.kind === "media" && p.unread === true)).toBe(true);
  });

  it("wait each for its own source: one that hangs holds up no other", async () => {
    await forget();
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string | URL, init?: RequestInit) => (String(url).includes("/radarr") ? new Promise(() => {}) : real(url, init)));
    const { panels, late, troubles } = await ambient(2_000);
    expect(late).toBe(true);
    expect(troubles).toEqual([]);
    expect(panels.map((p) => (p.kind === "media" ? [p.id, p.items.length > 0, p.pending ?? false] : p.kind))).toEqual([
      ["added", true, false],
      ["episodes", true, false],
      ["films", false, true],
    ]);
    // Nor does it hold the board's others: they're drawn, and its own streams.
    const nodes = await board("visitor");
    expect(props(nodes.episodes)?.cards?.length).toBeGreaterThan(0);
    expect(props(nodes.films)?.cards).toBeUndefined();
  });

  it("say a source is down when all they kept from it is past", async () => {
    await forget();
    await ambient();
    const media = await import("@/lib/media");
    const { integrations } = await config.readConfigInternal();
    const feeds = media.mediaFeeds(settings.media, integrations);
    const kept = { ok: false, cut: 0, readAt: 0, error: "down", posters: new Map() };
    const old = { id: "1", same: "1", name: "Andor", year: null, detail: "", at: 0, image: null };
    const page = media.mediaRows(feeds, { sonarr: { ...kept, items: [old] } });
    expect(page.episodes).toMatchObject({ cards: [], unread: false });
    const spy = vi.spyOn(media, "readMediaCard").mockResolvedValue(page.episodes);
    const { panels, troubles } = await ambient();
    spy.mockRestore();
    expect(troubles).toContain("Can't read this week's episodes");
    expect(panels.find((p) => p.id === "episodes")).toMatchObject({ kind: "media", items: [], unread: true });
  });
});
