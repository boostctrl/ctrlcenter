import { describe, it, expect } from "vitest";
import { hardlyShows, lightness, SIZE } from "../scripts/icon-facts.mjs";
import data from "./icon-facts.json";
import { FAINT_ICONS, PNG_INSTEAD, REFUSED_ICONS, VARIANT_ICONS, pairOf, rightPair } from "./icon-facts";
import { isCdnIconSlug } from "./icon-cache";

type RGB = [number, number, number];
const BLACK: RGB = [0, 0, 0];
const WHITE: RGB = [255, 255, 255];

// A drawing: the color at each point, from the middle, or nothing there.
function drawing(at: (x: number, y: number) => RGB | null): Uint8Array {
  const px = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const c = at(x - SIZE / 2 + 0.5, y - SIZE / 2 + 0.5);
      if (c) px.set([...c, 255], (y * SIZE + x) * 4);
    }
  return px;
}
const ring = (c: RGB, inner: RGB | null = null) => drawing((x, y) => (Math.hypot(x, y) > 30 ? null : Math.hypot(x, y) > 22 ? c : Math.hypot(x, y) < 8 ? inner : null));
const disc = (c: RGB, inner: RGB) => drawing((x, y) => (Math.hypot(x, y) > 30 ? null : Math.hypot(x, y) < 14 ? inner : c));
const cross = (c: RGB) => drawing((x, y) => (Math.min(Math.abs(x), Math.abs(y)) < 5 && Math.max(Math.abs(x), Math.abs(y)) < 28 ? c : null));

describe("whether an icon hardly shows (#1328)", () => {
  it("goes by how much of it shows on the card", () => {
    expect([hardlyShows(cross(BLACK), "dark"), hardlyShows(cross(BLACK), "light")]).toEqual([true, false]);
    expect([hardlyShows(cross(WHITE), "dark"), hardlyShows(cross(WHITE), "light")]).toEqual([false, true]);
    // Radarr's: most of it's dark, with a yellow middle.
    expect(hardlyShows(ring([36, 41, 46], [255, 194, 48]), "dark")).toBe(true);
    // Paperless's green, and a blue that's as dark but reads on light.
    expect(hardlyShows(cross([23, 84, 31]), "dark")).toBe(true);
    expect(hardlyShows(cross([24, 188, 242]), "light")).toBe(false);
  });

  it("leaves alone one that reads though most of it is lost", () => {
    // White on a black disc, whose edge nobody misses.
    expect(hardlyShows(disc(BLACK, WHITE), "dark")).toBe(false);
    expect(hardlyShows(disc(WHITE, BLACK), "light")).toBe(false);
    // The same with nothing on it is lost.
    expect(hardlyShows(disc(BLACK, BLACK), "dark")).toBe(true);
    // Black in a white line.
    const outlined = drawing((x, y) => {
      const d = Math.min(Math.abs(x), Math.abs(y));
      return d >= 9 || Math.max(Math.abs(x), Math.abs(y)) > 30 ? null : d >= 7 || Math.max(Math.abs(x), Math.abs(y)) > 28 ? WHITE : BLACK;
    });
    expect(hardlyShows(outlined, "dark")).toBe(false);
  });

  it("has nothing to say of an empty one", () => {
    expect(hardlyShows(drawing(() => null), "dark")).toBe(false);
  });

  it("tells the pale drawing of two", () => {
    expect(lightness(cross(WHITE))).toBeGreaterThan(lightness(disc(BLACK, WHITE)));
    expect(lightness(cross(BLACK))).toBe(0);
  });
});

describe("what was measured (icon-facts.json)", () => {
  it("is names the app can ask for, each on one card at most", () => {
    const all = [...FAINT_ICONS.dark, ...FAINT_ICONS.light];
    expect(new Set(all).size).toBe(all.length);
    expect([...all, ...PNG_INSTEAD, ...REFUSED_ICONS].filter((n) => !isCdnIconSlug(n))).toEqual([]);
    expect(FAINT_ICONS.dark).toEqual(expect.arrayContaining(["radarr", "paperless-ngx", "portainer", "github"]));
    // One that's only a PNG (#1370).
    expect(FAINT_ICONS.dark).toContain("drone");
    expect(FAINT_ICONS.light).toEqual(expect.arrayContaining(["portainer-dark", "github-light"]));
    // One that reads in both isn't in it.
    for (const n of ["plex", "jellyfin", "home-assistant", "grafana"]) expect(all).not.toContain(n);
  });

  // #1418: selfh.st's, which has a pale and a dark file of most.
  it("says which of selfh.st's have another file for a card, and those have no edge there", () => {
    expect([...VARIANT_ICONS.dark, ...VARIANT_ICONS.light].filter((n) => !isCdnIconSlug(n) || !n.startsWith("sh-"))).toEqual([]);
    expect(FAINT_ICONS.dark.filter((n) => VARIANT_ICONS.dark.has(n))).toEqual([]);
    expect(FAINT_ICONS.light.filter((n) => VARIANT_ICONS.light.has(n))).toEqual([]);
    expect([VARIANT_ICONS.dark.has("sh-github"), VARIANT_ICONS.dark.has("sh-plex")]).toEqual([true, false]);
  });

  it("stays small: names, not a table of colors", () => {
    expect(JSON.stringify(data).length).toBeLessThan(36_000);
  });
});

describe("a pair the index has the wrong way round (#1304)", () => {
  it("is put right: Portainer's dark one is the black one", () => {
    expect(rightPair("portainer", { light: "portainer", dark: "portainer-dark" })).toEqual({ light: "portainer-dark", dark: "portainer" });
    // Only one of the two is named: the other is the icon itself.
    expect(rightPair("apple", { light: "apple", dark: "apple-light" })).toEqual({ light: "apple-light", dark: "apple" });
  });

  it("is left alone once the set has put it right, or changed it", () => {
    const right = { light: "portainer-dark", dark: "portainer" };
    expect(rightPair("portainer", right)).toBe(right);
    const renamed = { light: "portainer-light", dark: "portainer-dark" };
    expect(rightPair("portainer", renamed)).toBe(renamed);
    const github = { light: "github-light", dark: "github" };
    expect(rightPair("github", github)).toBe(github);
  });

  it("is told by its names, with the icon's own taken out", () => {
    expect(pairOf("portainer", { light: "portainer", dark: "portainer-dark" })).toBe("* *-dark");
    expect(pairOf("docker", { light: "docker-light" })).toBe("*-light -");
    expect(pairOf("odd", { light: "other", dark: "odd" })).toBe("other *");
  });
});
