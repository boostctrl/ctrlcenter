import { describe, it, expect } from "vitest";
import {
  sanitizeDashboard,
  sanitizePrefs,
  sanitizeColors,
  sanitizeModeColors,
  sanitizeCustomTheme,
  themeName,
  shownThemeNames,
  galleryThemeName,
  keptThemeName,
  THEME_NAME_KEPT,
  siteThemeFromCustomTheme,
  packFromCustomTheme,
  encodeThemeCode,
  decodeThemeCode,
  sharedThemeHosts,
  type CustomTheme,
} from "./prefs";
import { themeInputSchema, themeEntrySchema } from "./schema";

const valid = {
  background: "#06070d",
  foreground: "#ffffff",
  accentFrom: "#a78bfa",
  accentTo: "#22d3ee",
};

describe("sanitizeColors", () => {
  it("accepts four valid 6-digit hex colors", () => {
    expect(sanitizeColors(valid)).toEqual(valid);
  });

  it("rejects non-objects and missing fields", () => {
    expect(sanitizeColors(null)).toBeNull();
    expect(sanitizeColors({ background: "#fff" })).toBeNull();
  });

  it("rejects non-hex or short-hex values", () => {
    expect(sanitizeColors({ ...valid, background: "red" })).toBeNull();
    expect(sanitizeColors({ ...valid, accentTo: "#fff" })).toBeNull();
    expect(
      sanitizeColors({ ...valid, foreground: "#12345g" })
    ).toBeNull();
  });
});

describe("sanitizeModeColors", () => {
  const light = { ...valid, background: "#eceef3", foreground: "#181b24" };

  it("accepts a {dark, light} pair", () => {
    expect(sanitizeModeColors({ dark: valid, light })).toEqual({
      dark: valid,
      light,
    });
  });

  it("migrates an old single color set to both modes", () => {
    // Back-compat: a value saved before looks were mode-aware was one flat set.
    expect(sanitizeModeColors(valid)).toEqual({ dark: valid, light: valid });
  });

  it("rejects junk and partial pairs", () => {
    expect(sanitizeModeColors(null)).toBeNull();
    expect(sanitizeModeColors({ dark: valid })).toBeNull();
    expect(sanitizeModeColors({ dark: valid, light: { background: "#fff" } })).toBeNull();
  });
});

describe("sanitizePrefs", () => {
  it("returns empty for non-objects", () => {
    expect(sanitizePrefs(null)).toEqual({});
    expect(sanitizePrefs("nope")).toEqual({});
    expect(sanitizePrefs(42)).toEqual({});
  });

  it("keeps valid timezone, units, and dismissedAuto", () => {
    expect(
      sanitizePrefs({
        timezone: "America/Chicago",
        units: "metric",
        dismissedAuto: true,
      })
    ).toEqual({
      timezone: "America/Chicago",
      units: "metric",
      dismissedAuto: true,
    });
  });

  it("drops invalid units and non-true dismissedAuto", () => {
    const out = sanitizePrefs({ units: "kelvin", dismissedAuto: "yes" });
    expect(out.units).toBeUndefined();
    expect(out.dismissedAuto).toBeUndefined();
  });

  it("drops an invalid time zone so the clock can't crash on it", () => {
    expect(sanitizePrefs({ timezone: "America/Chicagoo" }).timezone).toBeUndefined();
    expect(sanitizePrefs({ timezone: "" }).timezone).toBeUndefined();
  });

  it("accepts a well-formed in-range location with a clamped label", () => {
    const out = sanitizePrefs({
      location: {
        latitude: 41.88,
        longitude: -87.63,
        label: "Chicago",
        source: "ip",
      },
    });
    expect(out.location).toMatchObject({
      latitude: 41.88,
      longitude: -87.63,
      label: "Chicago",
      source: "ip",
    });
  });

  it("rejects out-of-range or non-numeric coordinates", () => {
    expect(sanitizePrefs({ location: { latitude: 200, longitude: 0 } }).location).toBeUndefined();
    expect(
      sanitizePrefs({ location: { latitude: "x", longitude: 0 } }).location
    ).toBeUndefined();
  });

  it("defaults an unknown location source to manual", () => {
    const out = sanitizePrefs({
      location: { latitude: 1, longitude: 2, source: "satellite" },
    });
    expect(out.location?.source).toBe("manual");
  });
});

describe("siteThemeFromCustomTheme", () => {
  const saved: CustomTheme = {
    id: "t1",
    name: "Lava",
    dark: {
      background: "#1a0b0b",
      foreground: "#ffe8d6",
      accentFrom: "#ff5722",
      accentTo: "#ffc107",
    },
    light: {
      background: "#fff3ec",
      foreground: "#3b1d12",
      accentFrom: "#c2185b",
      accentTo: "#7b1fa2",
    },
    design: "bold",
    scene: "rays",
    font: "jakarta",
    designLight: "paper",
    sceneLight: "dots",
    fontLight: "jakarta",
  };

  it("produces a valid whole-theme input the settings API accepts", () => {
    const parsed = themeInputSchema.parse(siteThemeFromCustomTheme(saved, "system"));
    expect(parsed.accentFrom).toBe("#ff5722");
    expect(parsed.accentFromLight).toBe("#c2185b");
    expect(parsed.backgroundLight).toBe("#fff3ec");
    expect(parsed.designLight).toBe("paper");
    expect(parsed.mode).toBe("system");
  });

  it("covers every site-theme field except the pack presets", () => {
    // The settings API replaces the theme wholesale, so any themeInputSchema
    // field this mapping omits silently resets for every visitor. If this
    // fails after adding a theme field, extend siteThemeFromCustomTheme (or
    // add the field to the deliberate omissions here).
    const omittedOnPurpose = ["preset", "presetLight"];
    const mapped = Object.keys(siteThemeFromCustomTheme(saved, "dark")).sort();
    const schemaKeys = Object.keys(themeInputSchema.shape)
      .filter((k) => !omittedOnPurpose.includes(k))
      .sort();
    expect(mapped).toEqual(schemaKeys);
  });
});

describe("a saved theme's name (#1032)", () => {
  it("is cut between words with an ellipsis, and no space before it", () => {
    expect(themeName("  Kitchen  ")).toBe("Kitchen");
    expect(themeName("The quiet one for the hallway wall tablet and the den")).toBe("The quiet one for the hallway wall…");
    expect(themeName("The quiet one for the hallway walls     tablet")).toBe("The quiet one for the hallway walls…");
    expect(themeName("x".repeat(40))).toBe("x".repeat(40));
    expect(themeName("x".repeat(50))).toBe(`${"x".repeat(39)}…`);
  });

  // #1032's review: only an ASCII space was a place to cut, and the cut
  // could fall between an emoji's two halves.
  it("is cut at any space, a no-break one too", () => {
    const nbsp = "The quiet one for the hallway wall tablet and the den".replaceAll(" ", "\u00a0");
    expect(themeName(nbsp)).toBe("The quiet one for the hallway wall…".replaceAll(" ", "\u00a0"));
    expect(themeName("The quiet one for the hallway wall\ttablet")).toBe("The quiet one for the hallway wall…");
  });

  it("never cuts a character in two, and fits in 40 as the gallery counts", () => {
    // 38 letters, then an emoji's two halves across the 39th and 40th.
    const name = `${"x".repeat(38)}🌙🌙`;
    const cut = themeName(name);
    expect(cut).toBe(`${"x".repeat(38)}…`);
    expect(cut.length).toBeLessThanOrEqual(40);
    expect(cut.isWellFormed()).toBe(true);
    for (const n of ["🌙 ".repeat(20), "Night 🌙🌙🌙🌙🌙🌙 over the 🌊 harbour lights 🌉🌉", "🌙".repeat(30)]) {
      const kept = themeName(n);
      expect(kept.isWellFormed(), n).toBe(true);
      expect(kept.length, n).toBeLessThanOrEqual(40);
      expect(kept.endsWith("…"), n).toBe(true);
      expect(kept, n).not.toMatch(/\s…$/);
    }
  });
});

describe("a saved theme's whole name (#1094)", () => {
  it("is kept whole up to 120 characters, never splitting a character", () => {
    const long = "Harbour lights for the kitchen wall tablet, the one by the window over the sink";
    expect(keptThemeName(`  ${long}  `)).toBe(long);
    const over = `${"x".repeat(THEME_NAME_KEPT - 1)}🌙🌙`;
    const kept = keptThemeName(over);
    expect(kept).toBe("x".repeat(THEME_NAME_KEPT - 1));
    expect(kept.isWellFormed()).toBe(true);
  });

  it("shows names that cut alike apart by their ends", () => {
    const one = "Kitchen ember variant for the wall tablet number 1";
    const twelve = "Kitchen ember variant for the wall tablet number 12";
    const shown = shownThemeNames([one, twelve, "Calm"]);
    expect(shown[2]).toBe("Calm");
    expect(shown[0]).not.toBe(shown[1]);
    expect(shown[0].endsWith("1")).toBe(true);
    expect(shown[1].endsWith("12")).toBe(true);
    for (const s of shown) expect(s.length).toBeLessThanOrEqual(40);
  });

  it("numbers different names still alike, never as another theme shows", () => {
    const red = "Kitchen ember variant for the wall tablet, red, in the evening number 1";
    const blue = "Kitchen ember variant for the wall tablet, blue, in the evening number 1";
    const [a, b] = shownThemeNames([red, blue]);
    expect(a).toBe("Kitchen ember variant for the… number 1");
    expect(b).toBe(`${a} (2)`);
    // A theme already called that: the number after it is one that's free.
    const short = ["Kitchen ember variant for the countertopmounted red wallplate-mark 1", "Kitchen ember variant for the countertopmounted blue wallplate-mark 1"];
    const s = "Kitchen ember variant for the… 1";
    expect(shownThemeNames([short[0], `${s} (2)`, short[1]])).toEqual([s, `${s} (2)`, `${s} (3)`]);
    // The same whole name keeps the same label.
    expect(shownThemeNames([red, blue, red, blue])).toEqual([a, b, a, b]);
  });

  it("leaves the same name twice alike, for the hint to say", () => {
    expect(shownThemeNames(["Calm", "Calm (2)", "Calm"])).toEqual(["Calm", "Calm (2)", "Calm"]);
    expect(shownThemeNames(["Calm", "calm "])).toEqual(["Calm", "calm"]);
  });

  it("leaves names that cut differently as the card cuts them", () => {
    const a = "The quiet one for the hallway wall tablet and the den";
    expect(shownThemeNames([a, "Calm"])).toEqual([themeName(a), "Calm"]);
  });
});

describe("a saved theme's name among the site's themes (#1094)", () => {
  it("is cut between words with no ellipsis, and numbered after the cut where it's taken", () => {
    const long = "Harbour lights for the kitchen wall tablet by the door";
    expect(galleryThemeName(long, [])).toBe("Harbour lights for the kitchen wall");
    expect(galleryThemeName(long, ["harbour lights for the kitchen wall"])).toBe("Harbour lights for the kitchen wall 2");
    expect(galleryThemeName("Calm", ["Calm", "Calm 2"])).toBe("Calm 3");
    expect(galleryThemeName("  ", [])).toBe("Theme");
    for (const n of [galleryThemeName(long, ["Harbour lights for the kitchen wall"]), galleryThemeName("x".repeat(60), ["x".repeat(40)])]) {
      expect(n.length).toBeLessThanOrEqual(40);
      expect(n).not.toContain("…");
    }
  });
});

describe("a saved theme with no name", () => {
  it("comes in as Untitled theme, from a code or a file", () => {
    for (const name of ["", "   "]) {
      expect(sanitizeCustomTheme({ name, dark: valid, light: valid })?.name).toBe("Untitled theme");
    }
  });
});

describe("sanitizeCustomTheme tune (#326)", () => {
  const base = {
    name: "Tuned",
    dark: valid,
    light: { ...valid, background: "#eceef3", foreground: "#181b24" },
  };

  it("keeps a valid tune per mode and drops an invalid one", () => {
    const t = sanitizeCustomTheme({ ...base, tune: { radius: 50 }, tuneLight: "x" });
    expect(t?.tune).toEqual({ radius: 50, border: 100, blur: 100, shadow: 100, fill: 100, glow: 100 });
    expect(t?.tuneLight).toBeUndefined();
  });

  it("promotes the tune to the site theme", () => {
    const t = sanitizeCustomTheme({ ...base, tune: { glow: 0 }, tuneLight: { blur: 50 } })!;
    const site = siteThemeFromCustomTheme(t, "system");
    expect(site.tune?.glow).toBe(0);
    expect(site.tuneLight?.blur).toBe(50);
    expect(themeInputSchema.parse(site).tuneLight?.blur).toBe(50);
  });
});

describe("sanitizeCustomTheme scene effects (#327)", () => {
  const base = {
    name: "Calm",
    dark: valid,
    light: { ...valid, background: "#eceef3", foreground: "#181b24" },
  };

  it("keeps valid effects per mode and promotes them to the site theme", () => {
    const t = sanitizeCustomTheme({ ...base, sceneFx: { motion: "calm" }, sceneFxLight: { intensity: 30 } })!;
    expect(t.sceneFx).toEqual({ intensity: 100, motion: "calm" });
    expect(t.sceneFxLight).toEqual({ intensity: 30, motion: "normal" });
    const site = themeInputSchema.parse(siteThemeFromCustomTheme(t, "dark"));
    expect(site.sceneMotion).toBe("calm");
    expect(site.sceneIntensityLight).toBe(30);
    expect(sanitizeCustomTheme({ ...base, sceneFx: { motion: "nope" } })?.sceneFx).toBeUndefined();
  });
});

describe("theme codes (#329)", () => {
  const theme = sanitizeCustomTheme({
    name: "Pêche nuit",
    dark: valid,
    light: { ...valid, background: "#eceef3", foreground: "#181b24" },
    design: "cyber",
    scene: "grid",
    font: "inter",
    tune: { glow: 50 },
    sceneFx: { motion: "calm" },
  })!;

  it("round-trips a theme through a code, minting a new id", () => {
    const code = encodeThemeCode(theme);
    expect(code.startsWith("ctc1.")).toBe(true);
    expect(code).not.toMatch(/[+/=]/);
    const back = decodeThemeCode(code)!;
    expect(back.id).not.toBe(theme.id);
    const { id: _a, ...a } = theme;
    const { id: _b, ...b } = back;
    void _a;
    void _b;
    expect(b).toEqual(a);
  });

  it("accepts a link and surrounding whitespace, and rejects anything else", () => {
    const code = encodeThemeCode(theme);
    expect(decodeThemeCode(`  https://home.lan/settings#theme=${code}\n`)?.name).toBe("Pêche nuit");
    expect(decodeThemeCode("ctc1.not base64!!")).toBeNull();
    expect(decodeThemeCode("hello")).toBeNull();
    expect(decodeThemeCode("ctc1." + Buffer.from("{\"name\":1}").toString("base64url"))).toBeNull();
  });
});

describe("sanitizeCustomTheme typography (#330)", () => {
  it("keeps a heading face and a non-default density, and promotes them", () => {
    const t = sanitizeCustomTheme({
      name: "Serif",
      dark: valid,
      light: { ...valid, background: "#eceef3", foreground: "#181b24" },
      headingFont: "playfair",
      headingFontLight: "nope",
      density: "compact",
      densityLight: "comfortable",
    })!;
    expect(t.headingFont).toBe("playfair");
    expect(t.headingFontLight).toBeUndefined();
    expect(t.density).toBe("compact");
    expect(t.densityLight).toBeUndefined();
    const site = themeInputSchema.parse(siteThemeFromCustomTheme(t, "dark"));
    expect(site.headingFont).toBe("playfair");
    expect(site.density).toBe("compact");
  });
});

describe("sanitizeCustomTheme status colors (#331)", () => {
  it("keeps a full set per mode and promotes it", () => {
    const set = { up: "#00ff00", down: "#ff0000", warning: "#ffaa00", info: "#00aaff" };
    const t = sanitizeCustomTheme({
      name: "Signals",
      dark: valid,
      light: { ...valid, background: "#eceef3", foreground: "#181b24" },
      status: set,
      statusLight: { up: "#00ff00" },
    })!;
    expect(t.status).toEqual(set);
    expect(t.statusLight).toBeUndefined();
    expect(themeInputSchema.parse(siteThemeFromCustomTheme(t, "dark")).status?.down).toBe("#ff0000");
  });
});

describe("sanitizeCustomTheme wallpaper (#333)", () => {
  it("keeps a valid wallpaper per mode, drops a bad one, and promotes it", () => {
    const wp = { src: "https://example.com/sea.jpg", blur: 8, dim: 40, fit: "tile" };
    const t = sanitizeCustomTheme({
      name: "Shore",
      dark: valid,
      light: { ...valid, background: "#eceef3", foreground: "#181b24" },
      wallpaper: wp,
      wallpaperLight: { src: "javascript:alert(1)" },
    })!;
    expect(t.wallpaper).toEqual(wp);
    expect(t.wallpaperLight).toBeUndefined();
    const site = themeInputSchema.parse(siteThemeFromCustomTheme(t, "dark"));
    expect(site.wallpaper?.src).toBe("https://example.com/sea.jpg");
    expect(site.wallpaperLight).toBeUndefined();
    // Survives a code round trip.
    expect(decodeThemeCode(encodeThemeCode(t))?.wallpaper).toEqual(wp);
  });
});

describe("packFromCustomTheme (#334)", () => {
  it("maps a saved theme to a gallery pack the schema accepts, with light's own design and scene", () => {
    const t = sanitizeCustomTheme({
      name: "Shore",
      design: "paper",
      scene: "rain",
      designLight: "flat",
      sceneLight: "none",
      font: "inter",
      headingFont: "lora",
      dark: valid,
      light: { ...valid, background: "#eceef3", foreground: "#181b24" },
      tune: { radius: 50, border: 100, blur: 100, shadow: 100, fill: 100, glow: 100 },
      status: { up: "#00ff00", down: "#ff0000", warning: "#ffaa00", info: "#00aaff" },
      wallpaper: { src: "https://example.com/sea.jpg", blur: 8, dim: 40, fit: "tile" },
    })!;
    const pack = packFromCustomTheme(t);
    expect(pack).toMatchObject({
      name: "Shore",
      design: "paper",
      scene: "rain",
      designLight: "flat",
      sceneLight: "none",
      font: "inter",
      headingFont: "lora",
      wallpaper: { src: "https://example.com/sea.jpg" },
    });
    expect(pack.tune?.radius).toBe(50);
    expect(pack.status?.down).toBe("#ff0000");
    expect(themeEntrySchema.safeParse({ key: "custom-1", ...pack }).success).toBe(true);
    // The same design and scene in both modes, and the default font, are left out.
    const plain = packFromCustomTheme(sanitizeCustomTheme({ name: "Plain", dark: valid, light: valid })!);
    expect(plain.designLight).toBeUndefined();
    expect(plain.sceneLight).toBeUndefined();
    expect(plain.font).toBeUndefined();
  });
});

describe("sharedThemeHosts (#413)", () => {
  const theme = (wallpaper?: string, wallpaperLight?: string) =>
    sanitizeCustomTheme({
      name: "Linked",
      dark: valid,
      light: { ...valid, background: "#eceef3", foreground: "#181b24" },
      ...(wallpaper ? { wallpaper: { src: wallpaper, blur: 0, dim: 0, fit: "cover" } } : {}),
      ...(wallpaperLight
        ? { wallpaperLight: { src: wallpaperLight, blur: 0, dim: 0, fit: "cover" } }
        : {}),
    })!;

  it("names the hosts a theme's wallpapers would load from, other than the site's own", () => {
    expect(sharedThemeHosts(theme(), "home.lan")).toEqual([]);
    expect(sharedThemeHosts(theme("/backgrounds/dots.svg"), "home.lan")).toEqual([]);
    expect(sharedThemeHosts(theme("https://home.lan/api/wallpapers/x.jpg"), "home.lan")).toEqual([]);
    expect(sharedThemeHosts(theme("https://HOME.lan/w.jpg"), "home.lan")).toEqual([]);
    expect(sharedThemeHosts(theme("https://cdn.example.com/sea.jpg"), "home.lan")).toEqual([
      "cdn.example.com",
    ]);
    expect(
      sharedThemeHosts(theme("https://cdn.example.com/a.jpg", "https://cdn.example.com/b.jpg"), "home.lan")
    ).toEqual(["cdn.example.com"]);
    expect(
      sharedThemeHosts(theme("https://a.example/a.jpg", "http://b.example:8080/b.jpg"), "home.lan")
    ).toEqual(["a.example", "b.example:8080"]);
  });
});

describe("sanitizeDashboard (#643)", () => {
  it("keeps unique string ids, and drops anything else", () => {
    expect(
      sanitizeDashboard({ hiddenApps: ["plex", "plex", 3, "", "nas"], hiddenGroups: "tools", extra: true })
    ).toEqual({ hiddenApps: ["plex", "nas"], hiddenGroups: [] });
  });

  it("caps a list and an id's length", () => {
    const many = Array.from({ length: 600 }, (_, i) => `app-${i}`);
    const d = sanitizeDashboard({ hiddenApps: [...many, "x".repeat(201)], hiddenGroups: ["media"] });
    expect(d.hiddenApps).toHaveLength(500);
    expect(d.hiddenGroups).toEqual(["media"]);
  });

  it("keeps a start board by its id (#643)", () => {
    expect(sanitizeDashboard({ start: "media" })).toEqual({ hiddenApps: [], hiddenGroups: [], start: "media" });
    expect(sanitizeDashboard({ start: 7 })).toEqual({ hiddenApps: [], hiddenGroups: [] });
    expect(sanitizeDashboard({ start: "" })).toEqual({ hiddenApps: [], hiddenGroups: [] });
  });

  it("reads nothing from a non-object", () => {
    expect(sanitizeDashboard(null)).toEqual({ hiddenApps: [], hiddenGroups: [] });
    expect(sanitizeDashboard(["plex"])).toEqual({ hiddenApps: [], hiddenGroups: [] });
  });
});
