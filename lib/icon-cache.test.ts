import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import fs from "fs/promises";
import os from "os";
import path from "path";

// icon-cache derives its cache dir from CONFIG_DIR, captured at module load —
// so the env var has to be set before the dynamic import (config.test.ts
// pattern). Cross-request state lives on globalThis; tests reset its fields
// (the module holds a reference, so replacing the global wouldn't take).
let cache: typeof import("./icon-cache");
let iconsDir: string;

const g = globalThis as unknown as {
  __ctrlcenterIconCache?: {
    inflight: Map<string, unknown>;
    negativeUntil: Map<string, number>;
    files: Map<string, unknown>;
    filesInflight: Map<string, unknown>;
    diskBytes: number | null;
    evictInFlight: unknown;
    lastServed: Map<string, number>;
  };
};

// Small on-disk budget so the eviction tests can exceed it with a handful of
// tiny icons; set before the dynamic import so the module reads it at load.
const CACHE_MAX_BYTES = 4096;

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle r="10"/></svg>`;

const okSvg = () =>
  new Response(SVG, { status: 200, headers: { "content-type": "image/svg+xml" } });

beforeAll(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ctrlcenter-icons-"));
  process.env.CONFIG_PATH = path.join(dir, "config.yaml");
  process.env.CTRLCENTER_ICON_CACHE_MAX_BYTES = String(CACHE_MAX_BYTES);
  cache = await import("./icon-cache");
  iconsDir = path.join(dir, "icons");
});

beforeEach(async () => {
  const s = g.__ctrlcenterIconCache;
  if (s) {
    s.inflight.clear();
    s.negativeUntil.clear();
    s.files.clear();
    s.filesInflight.clear();
    s.diskBytes = null;
    s.evictInFlight = null;
    s.lastServed.clear();
  }
  await fs.rm(iconsDir, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

// Sum the bytes of every cached <slug>.svg on disk.
async function cachedBytes(): Promise<number> {
  let names: string[];
  try {
    names = await fs.readdir(iconsDir);
  } catch {
    return 0;
  }
  let total = 0;
  for (const name of names) {
    if (!name.endsWith(".svg")) continue;
    total += (await fs.stat(path.join(iconsDir, name))).size;
  }
  return total;
}

// The CDN with these files, a 404 for anything else. Its list is as given, or
// names no icon that matters here.
const at = (file: string) => (/^https:/.test(file) ? file : `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons@main/${file}`);
const TREE = { svg: ["plex.svg"], png: ["plex.png"] };
function cdn(files: Record<string, string | Uint8Array | (() => Response)>, tree: unknown = TREE) {
  const all: typeof files = { "tree.json": JSON.stringify(tree), ...files };
  const mock = vi.fn(async (url: string) => {
    const file = Object.keys(all).find((f) => at(f) === url);
    const has = file === undefined ? undefined : all[file];
    return typeof has === "function" ? has() : new Response((has as BodyInit | undefined) ?? "Not found", { status: has === undefined ? 404 : 200 });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

// A PNG's bytes: its header says this size, and it ends as one does.
function png(width = 64, height = 64, size = 200): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  view.setUint32(12, 0x49484452);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes.set([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82], size - 8);
  return bytes;
}

describe("isCdnIconSlug", () => {
  it("accepts the set's slug shape and rejects everything else", () => {
    expect(cache.isCdnIconSlug("plex")).toBe(true);
    expect(cache.isCdnIconSlug("home-assistant")).toBe(true);
    expect(cache.isCdnIconSlug("2fauth")).toBe(true);
    expect(cache.isCdnIconSlug("")).toBe(false);
    expect(cache.isCdnIconSlug("../etc/passwd")).toBe(false);
    expect(cache.isCdnIconSlug("Plex")).toBe(false);
    expect(cache.isCdnIconSlug("a b")).toBe(false);
    expect(cache.isCdnIconSlug("-leading")).toBe(false);
    expect(cache.isCdnIconSlug("a".repeat(101))).toBe(false);
  });
});

describe("getCdnIcon", () => {
  it("rejects an invalid slug without touching the network", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await cache.getCdnIcon("../nope")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches once, stores on disk, and serves the cache from then on", async () => {
    const fetchMock = vi.fn(async () => okSvg());
    vi.stubGlobal("fetch", fetchMock);
    const first = await cache.getCdnIcon("plex");
    expect(first && [first.type, new TextDecoder().decode(first.bytes)]).toEqual(["image/svg+xml", SVG]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // On disk under the slug.
    const onDisk = await fs.readFile(path.join(iconsDir, "plex.svg"), "utf8");
    expect(onDisk).toBe(SVG);
    // Second read never refetches.
    const second = await cache.getCdnIcon("plex");
    expect(second && new TextDecoder().decode(second.bytes)).toBe(SVG);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("negative-caches an upstream 404 instead of refetching per request", async () => {
    const fetchMock = cdn({});
    expect(await cache.getCdnIcon("no-such-icon")).toBeNull();
    expect(await cache.getCdnIcon("no-such-icon")).toBeNull();
    // The icon, then the set's list, which has no PNG of the name either.
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([at("svg/no-such-icon.svg"), at("tree.json")]);
  });

  it("refuses to cache a body that isn't an SVG document", async () => {
    const fetchMock = vi.fn(
      async () => new Response("<html>rate limited</html>", { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await cache.getCdnIcon("plex")).toBeNull();
    await expect(fs.access(path.join(iconsDir, "plex.svg"))).rejects.toBeTruthy();
  });

  // #479: the whole body was buffered before the size cap was checked.
  it("stops reading an oversized body once it passes the cap", async () => {
    const chunk = new TextEncoder().encode(`<svg>${" ".repeat(64 * 1024 - 5)}`);
    let pulled = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(chunk);
        if (pulled === 128) controller.close(); // 8 MiB in all
      },
      cancel() {
        cancelled = true;
      },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 200 })));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await cache.getCdnIcon("plex")).toBeNull();
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThan(16); // the 512 KiB cap is 8 chunks
    await expect(fs.access(path.join(iconsDir, "plex.svg"))).rejects.toBeTruthy();
    warn.mockRestore();
  });

  it("degrades to null when the CDN is unreachable (offline)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("network down");
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(await cache.getCdnIcon("plex")).toBeNull();
    // Negative-cached: the next render doesn't retry immediately.
    expect(await cache.getCdnIcon("plex")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("bounds the negative cache so a flood of distinct bogus slugs can't grow it without limit", async () => {
    const fetchMock = vi.fn(async () => new Response("nope", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    await cache.iconNames("dashboard-icons"); // the list, which this CDN doesn't have either
    // As full as it gets, and then three more. Asking for each of the 4096 took
    // seconds on a busy machine, and ran out of time.
    const negativeUntil = g.__ctrlcenterIconCache!.negativeUntil;
    for (let i = negativeUntil.size; i < 4096; i++) negativeUntil.set(`missing-${i}`, Date.now() + 60_000);
    const [oldest] = negativeUntil.keys();
    for (const slug of ["one-more", "two-more", "three-more"]) {
      expect(await cache.getCdnIcon(slug)).toBeNull();
      expect(negativeUntil.size).toBe(4096);
    }
    // The most recent failures are the ones kept (oldest were evicted).
    expect(negativeUntil.has("three-more")).toBe(true);
    expect(negativeUntil.has(oldest)).toBe(false);
  });

  // #1084: jsDelivr sometimes refuses a less-used icon with a 403 ("Package
  // size exceeded the configured limit of 50 MB") and serves it a moment later.
  describe("a refusal", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    // Until the pause before a second try has begun. Not vi.waitFor, which
    // moves the faked clock on as it waits.
    const paused = async () => {
      while (vi.getTimerCount() === 0) await new Promise((r) => setImmediate(r));
    };
    // Ask for an icon, and let the pause before a second try pass.
    const ask = async (slug: string) => {
      const got = cache.getCdnIcon(slug);
      await paused();
      await vi.advanceTimersByTimeAsync(1_000);
      return got;
    };

    it.each([403, 500, 503])("of %i is asked once more after a pause, and stored when it's served", async (status) => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response("Package size exceeded the configured limit of 50 MB.", { status }))
        .mockResolvedValueOnce(okSvg());
      vi.stubGlobal("fetch", fetchMock);
      const got = cache.getCdnIcon("synology-dsm");
      await paused();
      // Not before the pause is over.
      await vi.advanceTimersByTimeAsync(999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      const icon = await got;
      expect(icon && new TextDecoder().decode(icon.bytes)).toBe(SVG);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(await fs.readFile(path.join(iconsDir, "synology-dsm.svg"), "utf8")).toBe(SVG);
    });

    it("is asked only once more, then remembered as a miss", async () => {
      const fetchMock = cdn({ "svg/synology-drive.svg": () => new Response("Package size exceeded", { status: 403 }) });
      const asked = () => fetchMock.mock.calls.filter(([url]) => url.includes("synology-drive")).length;
      expect(await ask("synology-drive")).toBeNull();
      expect(asked()).toBe(2);
      expect(await cache.getCdnIcon("synology-drive")).toBeNull();
      expect(asked()).toBe(2);
    });

    it("of an icon the set doesn't have (404) isn't asked again", async () => {
      const fetchMock = cdn({});
      expect(await cache.getCdnIcon("no-such-icon")).toBeNull();
      expect(fetchMock.mock.calls.filter(([url]) => url.includes("no-such-icon"))).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("never costs an icon already stored", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(okSvg())
        .mockResolvedValue(new Response("Package size exceeded", { status: 403 }));
      vi.stubGlobal("fetch", fetchMock);
      expect(await cache.getCdnIcon("synology-dsm")).not.toBeNull();
      // Even once the server has forgotten all it knew in memory.
      g.__ctrlcenterIconCache!.negativeUntil.clear();
      g.__ctrlcenterIconCache!.lastServed.clear();
      const again = await cache.getCdnIcon("synology-dsm");
      expect(again && new TextDecoder().decode(again.bytes)).toBe(SVG);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(await fs.readFile(path.join(iconsDir, "synology-dsm.svg"), "utf8")).toBe(SVG);
    });
  });

  it("deduplicates concurrent requests for the same slug into one fetch", async () => {
    let resolveBody: (() => void) | null = null;
    const gate = new Promise<void>((r) => (resolveBody = r));
    const fetchMock = vi.fn(async () => {
      await gate;
      return okSvg();
    });
    vi.stubGlobal("fetch", fetchMock);
    const [a, b] = [cache.getCdnIcon("plex"), cache.getCdnIcon("plex")];
    resolveBody!();
    expect(await a).not.toBeNull();
    expect(await b).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// #1370: about 800 of the set's icons exist only as a PNG.
describe("an icon that's only a PNG", () => {
  const LIST = { svg: ["plex.svg"], png: ["plex.png", "ghost.png", "drawn.png", "napcat.png"] };

  it("is served as one, from this server's copy once it has it", async () => {
    const fetchMock = cdn({ "png/ghost.png": png() }, LIST);
    const icon = await cache.getCdnIcon("ghost");
    expect(icon?.type).toBe("image/png");
    expect(new Uint8Array(icon!.bytes)).toEqual(png());
    expect(new Uint8Array(await fs.readFile(path.join(iconsDir, "ghost.png")))).toEqual(png());
    const asked = fetchMock.mock.calls.length;
    expect((await cache.getCdnIcon("ghost"))?.type).toBe("image/png");
    expect(fetchMock).toHaveBeenCalledTimes(asked);
  });

  it("isn't taken for a name that has a drawing, even one the CDN won't give now", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const fetchMock = cdn({ "svg/plex.svg": () => new Response("Package size exceeded", { status: 403 }), "png/plex.png": png() }, LIST);
      const got = cache.getCdnIcon("plex");
      while (vi.getTimerCount() === 0) await new Promise((r) => setImmediate(r));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await got).toBeNull();
      expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain(at("png/plex.png"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("is checked first: one cut short, too large, or not a picture at all isn't kept", async () => {
    const wrong: [string, Uint8Array | string][] = [
      ["cut short", png().subarray(0, 150)],
      ["over the size an icon may be", png(64, 64, 513 * 1024)],
      ["a few bytes that say they're a wall", png(60_000, 60_000)],
      ["no size", png(0, 64)],
      ["a page", "<html>rate limited</html>"],
      ["a JPEG", new Uint8Array([0xff, 0xd8, 0xff, ...Array(100).fill(0)])],
    ];
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const [what, body] of wrong) {
      cdn({ "png/ghost.png": body }, LIST);
      g.__ctrlcenterIconCache!.negativeUntil.clear();
      expect(await cache.getCdnIcon("ghost"), what).toBeNull();
      expect((await fs.readdir(iconsDir)).filter((n) => n.startsWith("ghost")), what).toEqual([]);
    }
    warn.mockRestore();
  });

  it("goes by what's in the file, as some of the set's are drawings under a .png name", async () => {
    cdn({ "png/drawn.png": SVG }, LIST);
    expect((await cache.getCdnIcon("drawn"))?.type).toBe("image/svg+xml");
    expect(await fs.readFile(path.join(iconsDir, "drawn.svg"), "utf8")).toBe(SVG);
  });

  // Gotify's has one a browser can't draw, and others' are megabytes.
  it("is served in place of a drawing that's no use, one stored before included", async () => {
    await fs.mkdir(iconsDir, { recursive: true });
    await fs.writeFile(path.join(iconsDir, "gotify.svg"), SVG);
    const fetchMock = cdn({ "svg/gotify.svg": SVG, "png/gotify.png": png() }, LIST);
    expect((await cache.getCdnIcon("gotify"))?.type).toBe("image/png");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([at("png/gotify.png")]);
  });

  it("counts toward what the icons may take on disk", async () => {
    const names = Array.from({ length: 40 }, (_, i) => `only-png-${i}`);
    cdn(Object.fromEntries(names.map((n) => [`png/${n}.png`, png()])), { svg: ["plex.svg"], png: names.map((n) => `${n}.png`) });
    for (const n of names) expect(await cache.getCdnIcon(n)).not.toBeNull();
    const kept = (await fs.readdir(iconsDir)).filter((n) => n.endsWith(".png"));
    expect(kept.length * 200).toBeLessThanOrEqual(CACHE_MAX_BYTES);
  });

  it("is among the picker's names, once, and one the app doesn't serve isn't", async () => {
    const fetchMock = cdn({}, LIST);
    const names = await cache.iconNames("dashboard-icons");
    expect([[...names!.svg], [...names!.png]]).toEqual([["plex"], ["drawn", "ghost"]]);
    // Kept as names alone, and not asked for again within the day.
    expect(JSON.parse(await fs.readFile(path.join(iconsDir, "names.json"), "utf8"))).toEqual({ svg: ["plex"], png: ["drawn", "ghost"] });
    await cache.iconNames("dashboard-icons");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("has no names to give when the list can't be had, or isn't one", async () => {
    cdn({ "tree.json": () => new Response("no", { status: 404 }) });
    expect(await cache.iconNames("dashboard-icons")).toBeNull();
    cdn({}, { moved: true });
    expect(await cache.iconNames("dashboard-icons")).toBeNull();
  });
});

// #1418: the sets beside dashboard-icons, on the same CDN.
describe("the other sets' icons", () => {
  const SELFHST = "https://cdn.jsdelivr.net/gh/selfhst/icons@main";
  const MATERIAL = "https://cdn.jsdelivr.net/npm/@mdi/svg@7.4.47/svg";
  const line = (Reference: string, has: string) => ({
    Name: Reference,
    Reference,
    SVG: has.includes("s") ? "Yes" : "No",
    PNG: "Yes",
    Light: has.includes("l") ? "Yes" : "No",
    Dark: has.includes("d") ? "Yes" : "No",
  });
  const INDEX = JSON.stringify([line("plex", "sld"), line("apprise", "s"), line("only-png", ""), { Reference: 7 }, null, line("../up", "s")]);
  const DRAWN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 1h9v9z" /></svg>`;
  const asked = (mock: ReturnType<typeof cdn>) => mock.mock.calls.map(([url]) => url);

  it("come from the set the name says, kept under the whole name", async () => {
    const fetchMock = cdn({ [`${SELFHST}/index.json`]: INDEX, [`${SELFHST}/svg/plex.svg`]: SVG, [`${SELFHST}/png/only-png.png`]: png(), [`${MATERIAL}/printer.svg`]: DRAWN });
    expect((await cache.getCdnIcon("sh-plex"))?.type).toBe("image/svg+xml");
    expect((await cache.getCdnIcon("sh-only-png"))?.type).toBe("image/png");
    expect((await cache.getCdnIcon("mdi-printer"))?.type).toBe("image/svg+xml");
    expect((await fs.readdir(iconsDir)).sort()).toEqual(["mdi-printer.svg", "names-selfhst.json", "sh-only-png.png", "sh-plex.svg"]);
    expect(asked(fetchMock)).toEqual([`${SELFHST}/index.json`, `${SELFHST}/svg/plex.svg`, `${SELFHST}/png/only-png.png`, `${MATERIAL}/printer.svg`]);
  });

  it("are asked for only when the set's list has them, so Material's brands never are", async () => {
    const fetchMock = cdn({ [`${SELFHST}/index.json`]: INDEX, [`${MATERIAL}/github.svg`]: DRAWN, [`${MATERIAL}/nope.svg`]: DRAWN });
    for (const slug of ["sh-nope", "mdi-github", "mdi-nope", "mdi-", "sh-"]) expect(await cache.getCdnIcon(slug), slug).toBeNull();
    expect(asked(fetchMock)).toEqual([`${SELFHST}/index.json`]);
  });

  it("are named by their lists, without what isn't a name", async () => {
    cdn({ [`${SELFHST}/index.json`]: INDEX });
    const names = await cache.iconNames("selfhst");
    expect([[...names!.svg], [...names!.png]]).toEqual([["apprise", "plex", "plex-dark", "plex-light"], ["only-png"]]);
    const material = await cache.iconNames("mdi");
    expect(material!.svg.size).toBeGreaterThan(7_000);
    for (const name of ["printer", "router-wireless", "nas", "calendar"]) expect(material!.svg.has(name), name).toBe(true);
    // Its licence isn't for its brands.
    for (const name of ["github", "plex", "docker", "microsoft-windows"]) expect(material!.svg.has(name), name).toBe(false);
  });

  it("are drawn for the card: Material's in its ink, selfh.st's by the file that shows on it", async () => {
    const pale = SVG.replace("r=", 'fill="#fff" r=');
    // Hardly shows on a dark card, and has a pale file for it.
    const { VARIANT_ICONS } = await import("./icon-facts");
    expect(VARIANT_ICONS.dark.has("sh-github")).toBe(true);
    cdn({
      [`${SELFHST}/index.json`]: JSON.stringify([line("github", "sld"), line("plex", "sld")]),
      [`${SELFHST}/svg/github.svg`]: SVG,
      [`${SELFHST}/svg/github-light.svg`]: pale,
      [`${SELFHST}/svg/plex.svg`]: SVG,
      [`${SELFHST}/svg/plex-light.svg`]: pale,
      [`${MATERIAL}/printer.svg`]: DRAWN,
    });
    const text = async (slug: string, card: "dark" | "light" | null) => new TextDecoder().decode((await cache.getIconFor(slug, card))!.bytes);
    expect(await text("sh-github", "dark")).toBe(pale);
    expect(await text("sh-github", "light")).toBe(SVG);
    expect(await text("sh-plex", "dark")).toBe(SVG);
    const fill = (svg: string) => /^<svg fill="(#[0-9a-f]{6})" /.exec(svg)?.[1];
    const [onDark, onLight] = [fill(await text("mdi-printer", "dark")), fill(await text("mdi-printer", "light"))];
    expect(onDark! > "#c").toBe(true);
    expect(onLight! < "#4").toBe(true);
    // In a browser's tab there's no card to go by.
    expect(await text("mdi-printer", null)).toContain("prefers-color-scheme:dark");
    // What's kept is the set's own.
    expect(await fs.readFile(path.join(iconsDir, "mdi-printer.svg"), "utf8")).toBe(DRAWN);
  });

  it("fall back to the first file when the one for the card can't be had", async () => {
    cdn({ [`${SELFHST}/index.json`]: JSON.stringify([line("github", "s")]), [`${SELFHST}/svg/github.svg`]: SVG });
    expect((await cache.getIconFor("sh-github", "dark"))?.type).toBe("image/svg+xml");
  });
});

describe("on-disk cache budget (#183)", () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  // Write a cached icon straight to disk with a controlled mtime (the LRU key),
  // bypassing the fetch path so a test can stage a known recency order.
  async function seedIcon(slug: string, mtimeMs: number): Promise<void> {
    await fs.mkdir(iconsDir, { recursive: true });
    const file = path.join(iconsDir, `${slug}.svg`);
    await fs.writeFile(file, SVG);
    const when = new Date(mtimeMs);
    await fs.utimes(file, when, when);
  }

  it("caps total on-disk bytes, evicting to stay within the budget", async () => {
    const fetchMock = vi.fn(async () => okSvg());
    vi.stubGlobal("fetch", fetchMock);
    // Far more distinct icons than the budget holds (SVG is ~90 bytes each).
    for (let i = 0; i < 80; i++) {
      expect(await cache.getCdnIcon(`icon-${i}`)).not.toBeNull();
    }
    const onDisk = await cachedBytes();
    expect(onDisk).toBeLessThanOrEqual(CACHE_MAX_BYTES);
    // The bound actually bit: not every fetched icon is still on disk.
    const remaining = (await fs.readdir(iconsDir)).filter((n) => n.endsWith(".svg"));
    expect(remaining.length).toBeLessThan(80);
    // The running total tracks the real on-disk size.
    expect(g.__ctrlcenterIconCache!.diskBytes).toBe(onDisk);
  });

  it("evicts least-recently-served icons first (oldest mtime)", async () => {
    // Stage enough aged icons to blow the budget, oldest → newest by mtime.
    const base = Date.now() - 1_000_000;
    for (let i = 0; i < 50; i++) await seedIcon(`old-${i}`, base + i * 10_000);
    // A fresh fetch (newest mtime) triggers the over-budget eviction pass.
    vi.stubGlobal("fetch", vi.fn(async () => okSvg()));
    expect(await cache.getCdnIcon("fresh")).not.toBeNull();

    expect(await cachedBytes()).toBeLessThanOrEqual(CACHE_MAX_BYTES);
    // The oldest-served was evicted; the newest-served and the fresh one stayed.
    await expect(fs.access(path.join(iconsDir, "old-0.svg"))).rejects.toBeTruthy();
    await expect(fs.access(path.join(iconsDir, "old-49.svg"))).resolves.toBeUndefined();
    await expect(fs.access(path.join(iconsDir, "fresh.svg"))).resolves.toBeUndefined();
  });

  it("bumps a served icon's mtime, debounced, so LRU counts it as recent", async () => {
    const old = Date.now() - 30 * 24 * 3_600_000; // a month ago
    await seedIcon("plex", old);
    const file = path.join(iconsDir, "plex.svg");
    vi.stubGlobal("fetch", vi.fn()); // a cache hit must not fetch

    // Serving it refreshes the mtime (fire-and-forget utimes).
    expect(await cache.getCdnIcon("plex")).not.toBeNull();
    for (let i = 0; i < 40 && (await fs.stat(file)).mtimeMs <= old; i++) await sleep(5);
    const bumped = (await fs.stat(file)).mtimeMs;
    expect(bumped).toBeGreaterThan(old);

    // A second serve inside the debounce window doesn't rewrite the mtime again.
    expect(await cache.getCdnIcon("plex")).not.toBeNull();
    await sleep(20);
    expect((await fs.stat(file)).mtimeMs).toBe(bumped);
  });
});

describe("getCdnIconMetadata", () => {
  const META = JSON.stringify({ plex: { colors: { light: "plex-light" } } });

  it("fetches once, then serves from memory", async () => {
    const fetchMock = vi.fn(async () => new Response(META, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await cache.getCdnIconMetadata()).toBe(META);
    expect(await cache.getCdnIconMetadata()).toBe(META);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refuses a body that isn't JSON", async () => {
    const fetchMock = vi.fn(
      async () => new Response("<html>err</html>", { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await cache.getCdnIconMetadata()).toBeNull();
  });

  // #1093: refused like an icon (#1084), it's asked once more after a pause.
  it.each([403, 503])("asks once more after a refusal (%i)", async (status) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response("Package size exceeded", { status }))
        .mockResolvedValueOnce(new Response(META, { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      const got = cache.getCdnIconMetadata();
      while (vi.getTimerCount() === 0) await new Promise((r) => setImmediate(r));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await got).toBe(META);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("doesn't ask again after a 404", async () => {
    const fetchMock = vi.fn(async () => new Response("Not found", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await cache.getCdnIconMetadata()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("serves the stale disk copy when the CDN is unreachable", async () => {
    // Prime a disk copy from a "previous run", aged past the freshness TTL so
    // the module must try the CDN first…
    await fs.mkdir(iconsDir, { recursive: true });
    const file = path.join(iconsDir, "metadata.json");
    await fs.writeFile(file, META, "utf8");
    const old = new Date(Date.now() - 3 * 24 * 3_600_000);
    await fs.utimes(file, old, old);
    // …and the CDN is down.
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(await cache.getCdnIconMetadata()).toBe(META);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("compactIconMetadata (#276)", () => {
  it("keeps only slugs with light/dark variants, and only their names", () => {
    const full = JSON.stringify({
      plex: {
        base: "svg",
        aliases: ["plex media server"],
        categories: ["media"],
        colors: { light: "plex-light", dark: "plex-dark" },
      },
      sonarr: { base: "svg", aliases: [], categories: ["media"] },
      emby: { colors: { light: "emby-light" } },
      odd: { colors: { light: 42 } },
    });
    expect(JSON.parse(cache.compactIconMetadata(full, { dark: [], light: [] }))).toEqual({
      plex: { colors: { light: "plex-light", dark: "plex-dark" } },
      emby: { colors: { light: "emby-light" } },
    });
  });

  it("says which files hardly show on a card, with or without two of them (#1328)", () => {
    const full = JSON.stringify({ emby: { colors: { light: "emby-light" } }, radarr: {} });
    expect(JSON.parse(cache.compactIconMetadata(full, { dark: ["emby", "radarr"], light: ["emby-light"] }))).toEqual({
      emby: { colors: { light: "emby-light" }, faint: "dark" },
      radarr: { faint: "dark" },
      "emby-light": { faint: "light" },
    });
  });

  it("puts right a pair the set has the wrong way round (#1304)", () => {
    const full = JSON.stringify({ portainer: { colors: { light: "portainer", dark: "portainer-dark" } } });
    expect(JSON.parse(cache.compactIconMetadata(full)).portainer.colors).toEqual({ light: "portainer-dark", dark: "portainer" });
  });

  it("degrades to an empty index on malformed input", () => {
    expect(cache.compactIconMetadata("not json")).toBe("{}");
    expect(cache.compactIconMetadata("null")).toBe("{}");
  });
});
