import { describe, it, expect } from "vitest";
import { isHidden } from "@/components/theme-builder/tuneNotes";
import fs from "node:fs";
import path from "node:path";
import { wallpaperSchema } from "./schema/theme";
import {
  BUNDLED_BACKGROUNDS,
  resolveThemePacks,
  sanitizeTune,
  isDefaultTune,
  sanitizeSceneFx,
  isDefaultSceneFx,
  colorSetsEqual,
  tunesEqual,
  sceneFxEqual,
  sanitizeSemantic,
  semanticEqual,
  sanitizeWallpaper,
  wallpaperEqual,
  isWallpaperSrc,
  fitAfterLeavingBundled,
  DEFAULT_SCENE_FX,
  DEFAULT_TUNE,
  THEME_PACKS,
  DESIGNS,
  SCENES,
  BASE_THEMES,
  resolveThemeGallery,
  uniquePackName,
  packFields,
  packDesign,
  packScene,
  type ThemeEntry,
  packByRef,
  packKey,
  blankTheme,
} from "./theme";

describe("catalog sizes", () => {
  it("ships 26 designs, 29 scenes plus None, 36 palettes, 19 themes", () => {
    expect(DESIGNS).toHaveLength(26);
    expect(SCENES).toHaveLength(30);
    expect(SCENES[0].id).toBe("none");
    expect(BASE_THEMES).toHaveLength(36);
    expect(THEME_PACKS).toHaveLength(19);
    expect(THEME_PACKS[0].name).toBe("Default");
  });

  // #1381: 3.9's new designs and icon styles could only be found in the
  // theme builder's tabs.
  it("has themes that wear the newer designs and draw icons their own way", () => {
    const worn = Object.fromEntries(THEME_PACKS.filter((p) => p.icons).map((p) => [p.name, [p.design, p.icons]]));
    expect(worn).toEqual({
      Observatory: ["corners", { color: "accent", shape: "none" }],
      Bloom: ["leaf", { shape: "circle" }],
      Halftone: ["poster", { color: "mono" }],
    });
  });

  it("no pack references a retired scene id", () => {
    const ids = SCENES.map((s) => s.id) as string[];
    for (const p of THEME_PACKS) expect(ids).toContain(p.scene);
    for (const retired of ["glow", "vortex", "mesh"]) {
      expect(ids).not.toContain(retired);
    }
  });
});

describe("bundled backgrounds (#348)", () => {
  it("ships five, each a shipped file at a same-origin path every wallpaper check accepts", () => {
    expect(BUNDLED_BACKGROUNDS.map((b) => b.id)).toEqual(["linen", "hatch", "honeycomb", "grain", "vignette"]);
    for (const b of BUNDLED_BACKGROUNDS) {
      expect(b.src).toBe(`/backgrounds/${b.id}.svg`);
      expect(isWallpaperSrc(b.src)).toBe(true);
      const wp = { src: b.src, blur: 0, dim: 0, fit: b.fit };
      expect(sanitizeWallpaper(wp)).toEqual(wp);
      // The path is API (a theme or config may name it), so the file must
      // exist in public/, which the image and the smoke run both ship.
      const file = path.join(process.cwd(), "public", b.src);
      expect(fs.existsSync(file), `${b.src} is missing under public/`).toBe(true);
      // Small enough to inline-fetch without thought: the five together
      // stay under 3 KB.
      expect(fs.statSync(file).size).toBeLessThan(1024);
      // proxy.ts skips paths with a file extension, so the file is served
      // straight from public/ with no session check in the way.
      expect(b.src).toMatch(/\.\w+$/);
    }
  });

  it("a pack's bundled wallpaper names a shipped background", () => {
    for (const p of THEME_PACKS) {
      for (const wp of [p.wallpaper, p.wallpaperLight]) {
        if (wp && wp.src.startsWith("/backgrounds/")) {
          expect(BUNDLED_BACKGROUNDS.some((b) => b.src === wp.src)).toBe(true);
        }
      }
    }
  });

  it("leaving a bundled background drops the fit it imposed, not one the user chose", () => {
    const linen = BUNDLED_BACKGROUNDS[0];
    expect(linen.fit).toBe("tile");
    // The pattern's own fit goes back to the default for the next source.
    expect(fitAfterLeavingBundled({ src: linen.src, blur: 0, dim: 0, fit: "tile" })).toBe("cover");
    // A fit changed since the pick is the user's and survives.
    expect(fitAfterLeavingBundled({ src: linen.src, blur: 0, dim: 0, fit: "contain" })).toBe("contain");
    // Any other wallpaper keeps its fit, as it always did; none means the default.
    expect(fitAfterLeavingBundled({ src: "https://example.com/a.jpg", blur: 0, dim: 0, fit: "tile" })).toBe("tile");
    expect(fitAfterLeavingBundled(null)).toBe("cover");
  });
});

describe("resolveThemePacks", () => {
  const override: ThemeEntry = {
    key: "Mariana",
    name: "Mariana",
    design: "flat",
    scene: "rays",
    dark: { background: "#000000", foreground: "#ffffff", accentFrom: "#ff0000", accentTo: "#00ff00" },
    light: { background: "#ffffff", foreground: "#000000", accentFrom: "#ff0000", accentTo: "#00ff00" },
  };
  // A resolved pack names its built-in and carries its key (#395); the
  // shipped list does neither.
  const shipped = (i: number) => ({ ...THEME_PACKS[i], builtin: THEME_PACKS[i].name, key: THEME_PACKS[i].name });

  it("returns the built-ins unchanged with no overrides", () => {
    expect(resolveThemePacks([])).toBe(THEME_PACKS);
    expect(resolveThemePacks(undefined)).toBe(THEME_PACKS);
  });

  it("replaces a built-in by key, preserving order", () => {
    const resolved = resolveThemePacks([override]);
    expect(resolved).toHaveLength(THEME_PACKS.length);
    const idx = THEME_PACKS.findIndex((p) => p.name === "Mariana");
    expect(resolved[idx]).toEqual({ ...override, key: "Mariana", builtin: "Mariana" });
    expect(resolved[idx].design).toBe("flat");
    // Other packs untouched.
    expect(resolved[0]).toEqual(shipped(0));
  });

  it("drops an entry naming a built-in that doesn't exist, and matches a key-less one by name (#305)", () => {
    const stale: ThemeEntry = { ...override, key: "Nope", name: "Nope", builtin: "Nope" };
    expect(resolveThemePacks([stale])).toEqual(THEME_PACKS.map((_, i) => shipped(i)));
    const keyless: ThemeEntry = { ...override, key: undefined };
    const idx = THEME_PACKS.findIndex((p) => p.name === "Mariana");
    expect(resolveThemePacks([keyless])[idx].design).toBe("flat");
  });

  it("renames the matched built-in via key, keeping its slot/order", () => {
    const renamed: ThemeEntry = { ...override, key: "Mariana", name: "Ocean" };
    const resolved = resolveThemePacks([renamed]);
    const idx = THEME_PACKS.findIndex((p) => p.name === "Mariana");
    expect(resolved).toHaveLength(THEME_PACKS.length);
    expect(resolved[idx].name).toBe("Ocean");
    expect(resolved[idx].design).toBe("flat");
    expect(resolved[0]).toEqual(shipped(0)); // others untouched
  });
});

describe("the theme gallery (#334)", () => {
  const colors = {
    dark: { background: "#000000", foreground: "#ffffff", accentFrom: "#ff0000", accentTo: "#00ff00" },
    light: { background: "#ffffff", foreground: "#000000", accentFrom: "#ff0000", accentTo: "#00ff00" },
  };
  const names = (entries: ThemeEntry[] | undefined) => resolveThemeGallery(entries).map((r) => r.pack.name);

  it("lists the built-ins as shipped with nothing stored", () => {
    const g = resolveThemeGallery([]);
    expect(g.map((r) => r.key)).toEqual(THEME_PACKS.map((p) => p.name));
    expect(g.every((r) => !r.hidden && !r.edited && r.builtin === r.key && r.entry === undefined)).toBe(true);
  });

  it("follows the stored order once an entry names its built-in, then the rest as shipped", () => {
    const g = names([
      { key: "Tide", builtin: "Tide" },
      { key: "Default", builtin: "Default" },
    ]);
    expect(g.slice(0, 2)).toEqual(["Tide", "Default"]);
    expect(g.slice(2)).toEqual(THEME_PACKS.map((p) => p.name).filter((n) => n !== "Tide" && n !== "Default"));
    expect(g).toHaveLength(THEME_PACKS.length);
  });

  it("keeps a pack of the admin's own, in place, and drops one missing its colors", () => {
    const mine: ThemeEntry = { key: "custom-ab12cd34", name: "Mine", design: "paper", ...colors };
    const g = resolveThemeGallery([mine, { key: "Default", builtin: "Default" }]);
    expect(g[0]).toMatchObject({ key: "custom-ab12cd34", hidden: false, edited: true });
    expect(g[0].builtin).toBeUndefined();
    expect(g[0].pack).toEqual({ name: "Mine", design: "paper", scene: "aurora", key: "custom-ab12cd34", ...colors });
    expect(g[1].key).toBe("Default");
    expect(names([{ key: "custom-x", name: "Half", dark: colors.dark }])).toEqual(THEME_PACKS.map((p) => p.name));
  });

  it("hides from visitors but not from the admin, and never a built-in twice", () => {
    const entries: ThemeEntry[] = [
      { key: "Outrun", builtin: "Outrun", hidden: true },
      { key: "Outrun", builtin: "Outrun" },
    ];
    expect(resolveThemePacks(entries).map((p) => p.name)).not.toContain("Outrun");
    expect(resolveThemePacks(entries)).toHaveLength(THEME_PACKS.length - 1);
    const g = resolveThemeGallery(entries);
    expect(g.filter((r) => r.key === "Outrun")).toHaveLength(1);
    expect(g[0]).toMatchObject({ key: "Outrun", hidden: true, edited: false });
  });

  it("shows a bare or renamed built-in as shipped, so later tweaks to it still reach the site", () => {
    const tide = THEME_PACKS.find((p) => p.name === "Tide")!;
    const bare = resolveThemeGallery([{ key: "Tide", builtin: "Tide" }])[0];
    expect(bare.pack).toEqual({ ...tide, builtin: "Tide", key: "Tide" });
    expect(bare.edited).toBe(false);
    const renamed = resolveThemeGallery([{ key: "Tide", builtin: "Tide", name: "Surf" }])[0];
    expect(renamed.pack).toEqual({ ...tide, name: "Surf", builtin: "Tide", key: "Tide" });
    expect(renamed.edited).toBe(false);
  });

  it("takes an edited built-in's own optional parts, falling back only for the required ones", () => {
    const tune = { ...DEFAULT_TUNE, radius: 50 };
    const g = resolveThemeGallery([{ key: "Tide", builtin: "Tide", tune, scene: "rain" }])[0];
    expect(g.edited).toBe(true);
    expect(g.pack.tune).toEqual(tune);
    expect(g.pack.scene).toBe("rain");
    expect(g.pack.design).toBe(THEME_PACKS.find((p) => p.name === "Tide")!.design);
    // An edited copy that clears its wallpaper keeps it cleared.
    const cleared = resolveThemeGallery([{ key: "Tide", builtin: "Tide", ...packFields(THEME_PACKS[0]), wallpaper: undefined }])[0];
    expect(cleared.pack.wallpaper).toBeUndefined();
  });

  it("gives a pack a light design and scene of its own, else the dark ones", () => {
    const pack = { ...THEME_PACKS[0], designLight: "paper" as const };
    expect(packDesign(pack, true)).toBe(THEME_PACKS[0].design);
    expect(packDesign(pack, false)).toBe("paper");
    expect(packScene(pack, false)).toBe(THEME_PACKS[0].scene);
  });

  it("makes a name unique among the packs", () => {
    expect(uniquePackName("Ocean", ["Tide"])).toBe("Ocean");
    expect(uniquePackName("Ocean", ["ocean"])).toBe("Ocean 2");
    expect(uniquePackName("Ocean", ["Ocean", "Ocean 2"])).toBe("Ocean 3");
    expect(uniquePackName("   ", [])).toBe("Theme");
  });

  it("cuts a long name between words, with no ellipsis, and numbers it after the cut (#1094)", () => {
    const long = "Harbour lights for the kitchen wall tablet by the door";
    expect(uniquePackName(long, [])).toBe("Harbour lights for the kitchen wall");
    expect(uniquePackName(long, ["harbour lights for the kitchen wall"])).toBe("Harbour lights for the kitchen wall 2");
    // Without the comma, or the dash, that led to what's gone.
    expect(uniquePackName("Granny's sitting room by the big window, copy", [])).toBe("Granny's sitting room by the big window");
    expect(uniquePackName("Granny's room by the big window \u2014 the one for guests", [])).toBe("Granny's room by the big window \u2014 the");
    expect(uniquePackName("Granny's sitting room by the window \u2014 for guests", [])).toBe("Granny's sitting room by the window");
    expect(uniquePackName("-".repeat(50), [])).toBe("-".repeat(40));
    // Duplicated: room for " 2" is made at a space, not "…big windo 2".
    expect(uniquePackName("Granny's sitting room by the big window,", ["Granny's sitting room by the big window,"])).toBe(
      "Granny's sitting room by the big 2"
    );
    for (const n of [uniquePackName(long, ["Harbour lights for the kitchen wall"]), uniquePackName("x".repeat(60), ["x".repeat(40)])]) {
      expect(n.length).toBeLessThanOrEqual(40);
      expect(n).not.toContain("…");
    }
  });

  it("makes room for the number within 40 characters when a long name is taken (#458)", () => {
    const forty = "A".repeat(40);
    expect(uniquePackName(forty, [forty])).toBe(`${"A".repeat(38)} 2`);
    expect(uniquePackName(forty, [forty, `${"A".repeat(38)} 2`])).toBe(`${"A".repeat(38)} 3`);
    // 39 characters: the old cut left "AAA… " (a trailing space), the taken name again.
    const thirtyNine = "A".repeat(39);
    expect(uniquePackName(thirtyNine, [thirtyNine])).toBe(`${"A".repeat(38)} 2`);
    // Duplicating a long-named pack twice: "<name> copy" is cut to 40 both
    // times, between words, so not "<name> cop" (#1094).
    const name = "B".repeat(36);
    const first = uniquePackName(`${name} copy`, [name]);
    expect(first).toBe(`${name} 2`);
    const second = uniquePackName(`${name} copy`, [name, first]);
    expect(second.length).toBeLessThanOrEqual(40);
    expect([name, first]).not.toContain(second);
    // A two-digit number takes one more character from the root.
    const taken = [forty, ...Array.from({ length: 8 }, (_, i) => `${"A".repeat(38)} ${i + 2}`)];
    expect(uniquePackName(forty, taken)).toBe(`${"A".repeat(37)} 10`);
  });
});

describe("sanitizeTune (#326)", () => {
  it("clamps every knob to its range and rounds to whole percents", () => {
    expect(sanitizeTune({ radius: 150.4, border: 999, blur: -5, shadow: 50, fill: 120, glow: 0 })).toEqual({
      radius: 150,
      border: 300,
      blur: 0,
      shadow: 50,
      fill: 120,
      glow: 0,
    });
  });

  it("fills a partial tune with 100 and rejects junk", () => {
    expect(sanitizeTune({ radius: 50 })).toEqual({ ...DEFAULT_TUNE, radius: 50 });
    expect(sanitizeTune({ radius: "50" })).toBeNull();
    expect(sanitizeTune(null)).toBeNull();
    expect(sanitizeTune("x")).toBeNull();
    expect(sanitizeTune({ nope: 1 })).toBeNull();
  });

  it("knows the untouched tune", () => {
    expect(isDefaultTune(null)).toBe(true);
    expect(isDefaultTune(DEFAULT_TUNE)).toBe(true);
    expect(isDefaultTune({ ...DEFAULT_TUNE, glow: 80 })).toBe(false);
  });
});

describe("sanitizeSceneFx (#327)", () => {
  it("clamps the intensity and validates the motion level", () => {
    expect(sanitizeSceneFx({ intensity: 140, motion: "calm" })).toEqual({ intensity: 100, motion: "calm" });
    expect(sanitizeSceneFx({ intensity: 33.4 })).toEqual({ intensity: 33, motion: "normal" });
    expect(sanitizeSceneFx({ motion: "off" })).toEqual({ intensity: 100, motion: "off" });
    expect(sanitizeSceneFx({ motion: "fast" })).toBeNull();
    expect(sanitizeSceneFx(null)).toBeNull();
  });

  it("knows the as-designed effects", () => {
    expect(isDefaultSceneFx(null)).toBe(true);
    expect(isDefaultSceneFx({ intensity: 100, motion: "normal" })).toBe(true);
    expect(isDefaultSceneFx({ intensity: 100, motion: "calm" })).toBe(false);
  });
});

describe("look equality (#328)", () => {
  it("compares colors case-insensitively", () => {
    const a = { background: "#06070D", foreground: "#f4f4f6", accentFrom: "#A78BFA", accentTo: "#22d3ee" };
    expect(colorSetsEqual(a, { ...a, background: "#06070d", accentFrom: "#a78bfa" })).toBe(true);
    expect(colorSetsEqual(a, { ...a, accentTo: "#22d3ef" })).toBe(false);
  });

  it("treats an absent tune or effects as the default", () => {
    expect(tunesEqual(null, DEFAULT_TUNE)).toBe(true);
    expect(tunesEqual(undefined, { ...DEFAULT_TUNE, glow: 50 })).toBe(false);
    expect(tunesEqual({ ...DEFAULT_TUNE, glow: 50 }, { ...DEFAULT_TUNE, glow: 50 })).toBe(true);
    expect(sceneFxEqual(null, DEFAULT_SCENE_FX)).toBe(true);
    expect(sceneFxEqual({ intensity: 50, motion: "calm" }, { intensity: 50, motion: "off" })).toBe(false);
  });
});

describe("semantic colors (#331)", () => {
  const set = { up: "#00ff00", down: "#ff0000", warning: "#ffaa00", info: "#00aaff" };

  it("needs all four hex colors", () => {
    expect(sanitizeSemantic(set)).toEqual(set);
    expect(sanitizeSemantic({ ...set, info: "blue" })).toBeNull();
    expect(sanitizeSemantic({ up: "#00ff00" })).toBeNull();
    expect(sanitizeSemantic(null)).toBeNull();
  });

  it("compares case-insensitively and treats absent as absent", () => {
    expect(semanticEqual(set, { ...set, up: "#00FF00" })).toBe(true);
    expect(semanticEqual(set, null)).toBe(false);
    expect(semanticEqual(undefined, null)).toBe(true);
  });
});

describe("wallpaper (#333)", () => {
  it("accepts http(s) URLs and same-origin paths, nothing that could break a url()", () => {
    expect(isWallpaperSrc("https://example.com/a.jpg")).toBe(true);
    expect(isWallpaperSrc("/api/icons/wallpaper-sea-1a2b3c4d.jpg")).toBe(true);
    // Nothing appears for one: the page may only load https and its own (#1292).
    expect(isWallpaperSrc("http://example.com/a.jpg")).toBe(false);
    expect(isWallpaperSrc("//evil.example/x.png")).toBe(false);
    expect(isWallpaperSrc("javascript:alert(1)")).toBe(false);
    expect(isWallpaperSrc("https://example.com/a\") b.jpg")).toBe(false);
    expect(isWallpaperSrc("https://example.com/a'b.jpg")).toBe(false);
    expect(isWallpaperSrc("https://example.com/a b.jpg")).toBe(false);
    expect(isWallpaperSrc("")).toBe(false);
    expect(isWallpaperSrc("https://example.com/" + "a".repeat(2048))).toBe(false);
  });

  it("sanitizes blur, dim and fit, with defaults for what's missing", () => {
    expect(sanitizeWallpaper({ src: "https://x.y/a.jpg" })).toEqual({ src: "https://x.y/a.jpg", blur: 0, dim: 0, fit: "cover" });
    expect(sanitizeWallpaper({ src: "https://x.y/a.jpg", blur: 99, dim: -5, fit: "tile" })).toEqual({
      src: "https://x.y/a.jpg",
      blur: 40,
      dim: 0,
      fit: "tile",
    });
    expect(sanitizeWallpaper({ src: "https://x.y/a.jpg", blur: 12.4, dim: 30.6, fit: "stretch" })).toEqual({
      src: "https://x.y/a.jpg",
      blur: 12,
      dim: 31,
      fit: "cover",
    });
    // One of the site's own, by its whole address, did load over http (#1292).
    const own = { src: "http://192.168.1.5:3000/api/icons/sea-1a2b3c4d.jpg", blur: 4, dim: 0, fit: "cover" };
    expect(sanitizeWallpaper(own)).toEqual({ ...own, src: "/api/icons/sea-1a2b3c4d.jpg" });
    expect(wallpaperSchema.parse(own)).toEqual({ ...own, src: "/api/icons/sea-1a2b3c4d.jpg" });
    expect(wallpaperSchema.safeParse({ ...own, src: "http://pictures.example/sea.jpg" }).success).toBe(false);
    expect(sanitizeWallpaper({ src: "" })).toBeNull();
    expect(sanitizeWallpaper({ src: "ftp://x/a.jpg" })).toBeNull();
    expect(sanitizeWallpaper("https://x.y/a.jpg")).toBeNull();
    expect(sanitizeWallpaper(null)).toBeNull();
  });

  it("compares field by field and treats absent as absent", () => {
    const a = { src: "https://x.y/a.jpg", blur: 4, dim: 20, fit: "cover" as const };
    expect(wallpaperEqual(a, { ...a })).toBe(true);
    expect(wallpaperEqual(a, { ...a, dim: 25 })).toBe(false);
    expect(wallpaperEqual(a, null)).toBe(false);
    expect(wallpaperEqual(undefined, null)).toBe(true);
  });
});

describe("packByRef (#395)", () => {
  const colors = {
    dark: { background: "#000000", foreground: "#ffffff", accentFrom: "#ff0000", accentTo: "#00ff00" },
    light: { background: "#ffffff", foreground: "#000000", accentFrom: "#ff0000", accentTo: "#00ff00" },
  };
  // A renamed built-in and a theme of the admin's own, as the gallery
  // resolves them.
  const packs = resolveThemePacks([
    { key: "Tide", builtin: "Tide", name: "Surf" },
    { key: "custom-ab12cd34", name: "Mine", design: "paper", ...colors },
  ]);

  it("keys a resolved pack by its entry, and a shipped one by its name", () => {
    expect(packKey(packs.find((p) => p.name === "Surf")!)).toBe("Tide");
    expect(packKey(packs.find((p) => p.name === "Mine")!)).toBe("custom-ab12cd34");
    expect(packKey(THEME_PACKS[0])).toBe(THEME_PACKS[0].name);
  });

  it("finds a pack by its key, so a rename keeps every reference to it", () => {
    expect(packByRef(packs, "Tide")?.name).toBe("Surf");
    expect(packByRef(packs, "custom-ab12cd34")?.name).toBe("Mine");
  });

  it("falls back to the name, for a reference stored before keys were", () => {
    expect(packByRef(packs, "Mine")?.key).toBe("custom-ab12cd34");
    expect(packByRef(packs, "Surf")?.key).toBe("Tide");
    // The shipped list has no keys: a name is the reference.
    expect(packByRef(THEME_PACKS, "Circuit")?.name).toBe("Circuit");
    expect(packByRef(packs, "Nope")).toBeUndefined();
    expect(packByRef(packs, "")).toBeUndefined();
    expect(packByRef(packs, undefined)).toBeUndefined();
  });
});

// #1390: a theme to start from nothing, in My account and in Admin → Themes.
describe("blankTheme", () => {
  const mono = BASE_THEMES.find((p) => p.name === "Mono")!;

  it("is Mono's grays, Soft cards and no scene, alike in dark and light, under the name it's given", () => {
    const blank = blankTheme("My theme");
    expect(blank).toEqual({ name: "My theme", design: "soft", scene: "none", dark: mono.dark, light: mono.light });
    expect([packDesign(blank, false), packScene(blank, false)]).toEqual(["soft", "none"]);
  });

  // Its try-out: on Flat, a scene that glows was hidden, so the first scene
  // picked showed nothing.
  it("hides no scene a theme can be given", () => {
    expect(SCENES.filter((s) => isHidden(blankTheme("").design!, s.id)).map((s) => s.id)).toEqual([]);
  });

  it("has nothing else of its own, so the fonts, icons, density, type and tune are the site's", () => {
    expect(Object.keys(packFields(blankTheme("x"))).sort()).toEqual(["dark", "design", "light", "name", "scene"]);
  });

  it("is a new one each time, which a change to doesn't reach the palette or the next", () => {
    const blank = blankTheme("x");
    blank.dark.background = "#123456";
    expect(mono.dark.background).not.toBe("#123456");
    expect(blankTheme("y").dark).toEqual(mono.dark);
  });
});
