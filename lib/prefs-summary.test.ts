import { describe, it, expect } from "vitest";
import { STYLESHEET_BACKGROUND, summarizePrefs } from "./prefs-summary";
import { BASE_THEMES, THEME_PACKS, type ThemePack } from "./theme";

// Each side of the question, summed up (#637).
const sum = (values: Record<string, string>, deviceDark = true, packs: ThemePack[] = []) =>
  summarizePrefs(values, { packs, deviceDark });

describe("summarizePrefs", () => {
  it("says the site's look and settings when nothing is chosen", () => {
    expect(sum({})).toEqual({ look: "The site's theme", setup: "The site's settings", favorites: [], swatch: null });
    const site = { dark: { accent: "#a78bfa" }, light: { background: "#fff", accent: "#7c3aed" } };
    expect(summarizePrefs({ "ctrlcenter:theme": "light" }, { packs: [], deviceDark: true, site }).swatch).toEqual(site.light);
    // A mode the site sets no background for shows the stylesheet's.
    expect(summarizePrefs({ "ctrlcenter:theme": "dark" }, { packs: [], deviceDark: false, site }).swatch).toEqual({
      background: STYLESHEET_BACKGROUND.dark,
      accent: "#a78bfa",
    });
  });

  it("names a preset, a saved theme, or your own colors, in the mode it shows", () => {
    const mono = BASE_THEMES[0];
    expect(sum({ "ctrlcenter:theme": "light", "ctrlcenter:activeTheme": JSON.stringify({ dark: mono.dark, light: mono.light }) })).toMatchObject({
      look: `${mono.name}, light`,
      swatch: { background: mono.light.background, accent: mono.light.accentFrom },
    });
    const own = { dark: { ...mono.dark, background: "#101820" }, light: mono.light };
    expect(sum({ "ctrlcenter:theme": "system", "ctrlcenter:activeTheme": JSON.stringify(own) }).look).toBe("Your own colors, following the device");
    const saved = [{ id: "t1", name: "Harbor", ...own, design: "glass", scene: "aurora", font: "inter", designLight: "glass", sceneLight: "aurora", fontLight: "inter" }];
    expect(sum({ "ctrlcenter:activeTheme": JSON.stringify(own), "ctrlcenter:themes": JSON.stringify(saved) }).look).toBe("Harbor");
  });

  // #705: a built-in theme worn in one mode read "Your own colors": both
  // modes' colours were matched at once, and against no built-in theme.
  it("names a built-in theme worn in the mode it shows, as the Look tab does", () => {
    const bloom = THEME_PACKS.find((p) => p.name === "Bloom")!;
    const stock = THEME_PACKS[0];
    const worn = {
      "ctrlcenter:theme": "dark",
      "ctrlcenter:activeTheme": JSON.stringify({ dark: bloom.dark, light: stock.light }),
      "ctrlcenter:design": JSON.stringify({ dark: bloom.design, light: null }),
      "ctrlcenter:scene": JSON.stringify({ dark: bloom.scene, light: null }),
    };
    expect(sum(worn, true, THEME_PACKS).look).toBe("Bloom, dark");
    expect(sum({ ...worn, "ctrlcenter:theme": "light" }, true, THEME_PACKS).look).toBe(`${stock.name}, light`);
    // Its colours under another scene are no longer Bloom.
    const changed = { ...worn, "ctrlcenter:scene": JSON.stringify({ dark: "aurora", light: null }) };
    expect(sum(changed, true, THEME_PACKS).look).toBe("Your own colors, dark");
  });

  // #1051: a look made from a theme kept only in another browser (#1023)
  // arrived as "Your own colors".
  it("names a look by the theme it was put on from, where that theme is kept in another browser", () => {
    const mono = BASE_THEMES[0];
    const harbor = { dark: { ...mono.dark, background: "#101820" }, light: { ...mono.light, background: "#f0f4f8" } };
    const carried = { "ctrlcenter:theme": "dark", "ctrlcenter:activeTheme": JSON.stringify({ ...harbor, names: { dark: "Harbor", light: "Harbor" } }) };
    expect(sum(carried).look).toBe("Harbor, dark");
    // A mode whose look was changed since forgot it.
    const halfway = { ...carried, "ctrlcenter:activeTheme": JSON.stringify({ ...harbor, names: { light: "Harbor" } }) };
    expect(sum(halfway).look).toBe("Your own colors, dark");
    expect(sum({ ...halfway, "ctrlcenter:theme": "light" }).look).toBe("Harbor, light");
    // A theme of that name kept here is named by matching it, as before.
    const other = [{ id: "t1", dark: mono.dark, light: mono.light, name: "Harbor", design: "glass", scene: "aurora", font: "inter", designLight: "glass", sceneLight: "aurora", fontLight: "inter" }];
    expect(sum({ ...carried, "ctrlcenter:themes": JSON.stringify(other) }).look).toBe("Your own colors, dark");
  });

  it("names a saved theme by the mode it shows", () => {
    const mono = BASE_THEMES[0];
    const harbor = { dark: { ...mono.dark, background: "#101820" }, light: { ...mono.light, background: "#f0f4f8" } };
    const saved = [{ id: "t1", name: "Harbor", ...harbor, design: "glass", scene: "aurora", font: "inter", designLight: "glass", sceneLight: "aurora", fontLight: "inter" }];
    const values = { "ctrlcenter:theme": "dark", "ctrlcenter:activeTheme": JSON.stringify({ dark: harbor.dark, light: mono.light }), "ctrlcenter:themes": JSON.stringify(saved) };
    expect(sum(values).look).toBe("Harbor, dark");
    expect(sum({ ...values, "ctrlcenter:theme": "light" }).look).toBe(`${mono.name}, light`);
  });

  it("names a site theme chosen under the themes-only policy", () => {
    const pack = { ...BASE_THEMES[1], name: "Night shift", key: "k1" } as unknown as ThemePack;
    expect(sum({ "ctrlcenter:pack": JSON.stringify({ dark: "k1", light: null }) }, true, [pack]).look).toBe("Night shift");
  });

  it("lists the density, units and place, and the favorites", () => {
    const s = sum({
      "ctrlcenter:density": JSON.stringify({ dark: "compact", light: null }),
      "ctrlcenter:prefs": JSON.stringify({ units: "imperial", location: { latitude: 41.9, longitude: -87.6, label: "Chicago", source: "manual" } }),
      "ctrlcenter:favorites": JSON.stringify(["plex", 3, "nas"]),
    });
    expect(s.setup).toBe("Compact · °F · Chicago");
    expect(s.favorites).toEqual(["plex", "nas"]);
  });

  it("reads hand-edited junk as nothing chosen", () => {
    expect(sum({ "ctrlcenter:activeTheme": "{", "ctrlcenter:favorites": '"plex"', "ctrlcenter:prefs": "[]" })).toEqual(sum({}));
  });
});

describe("STYLESHEET_BACKGROUND", () => {
  it("matches the stylesheet's own backgrounds", async () => {
    const fs = await import("node:fs/promises");
    const css = await fs.readFile(new URL("../app/globals.css", import.meta.url), "utf8");
    const background = (selector: string) => css.match(new RegExp(`${selector} \\{[^}]*?--background: (#[0-9a-f]{6});`))?.[1];
    expect(background(":root")).toBe(STYLESHEET_BACKGROUND.dark);
    expect(background("\\.theme-light")).toBe(STYLESHEET_BACKGROUND.light);
  });
});
