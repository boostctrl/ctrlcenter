import { describe, it, expect } from "vitest";
import {
  sanitizeDashboard,
  sanitizePrefs,
  sanitizeColors,
  sanitizeModeColors,
  sanitizeCustomTheme,
  themeName,
  siteThemeFromCustomTheme,
  packFromCustomTheme,
  encodeThemeCode,
  decodeThemeCode,
  isThemeCode,
  sharedThemeHosts,
  underOf,
  type CustomTheme,
} from "./prefs";
import { themeInputSchema, themeEntrySchema } from "./schema";
import { DEFAULT_SEMANTIC, DEFAULT_TUNE, statusAlike } from "./theme";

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

  // #1252: a long name stopped mid-word, with room to spare after it.
  it("shows where it cut a long label", () => {
    const label = "Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch, Isle of Anglesey, Wales, GB";
    const kept = sanitizePrefs({ location: { latitude: 53.2, longitude: -4.2, label } }).location!.label!;
    expect(kept).toHaveLength(80);
    expect(kept).toMatch(/^Llanfairpwll.*…$/);
    // Read again, it isn't cut again.
    expect(sanitizePrefs({ location: { latitude: 53.2, longitude: -4.2, label: kept } }).location!.label).toBe(kept);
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
    // `ownType` isn't the look's: it's the site's own fonts and type
    // settings, kept beside the look's where they differ (below).
    const omittedOnPurpose = ["preset", "presetLight", "ownType"];
    const mapped = Object.keys(siteThemeFromCustomTheme(saved, "dark")).sort();
    const schemaKeys = Object.keys(themeInputSchema.shape)
      .filter((k) => !omittedOnPurpose.includes(k))
      .sort();
    expect(mapped).toEqual(schemaKeys);
  });

  // #1302: the site's light mode takes dark's where it has none of its own, and
  // a saved theme's doesn't, so it changed as the theme became the site's.
  it("keeps light mode as the theme has it, where only dark was adjusted", () => {
    const status = DEFAULT_SEMANTIC.dark;
    const dark = { tune: { ...DEFAULT_TUNE, radius: 0 }, sceneFx: { intensity: 40, motion: "calm" as const }, density: "compact" as const, status };
    const parsed = themeInputSchema.parse(siteThemeFromCustomTheme({ ...saved, ...dark }, "system"));
    expect(parsed).toMatchObject({ tune: { radius: 0 }, tuneLight: DEFAULT_TUNE, sceneIntensityLight: 100, sceneMotionLight: "normal", densityLight: "comfortable", statusLight: DEFAULT_SEMANTIC.light });
    // Nothing's written where dark has nothing either.
    const plain = siteThemeFromCustomTheme(saved, "system");
    for (const k of ["tuneLight", "sceneIntensityLight", "sceneMotionLight", "densityLight", "statusLight"] as const) expect(plain[k], k).toBeUndefined();
  });

  // The same for a copy among the site's themes.
  it("writes out light's standard status colors in a site theme, where only dark has its own", () => {
    expect(packFromCustomTheme({ ...saved, status: DEFAULT_SEMANTIC.dark }).statusLight).toEqual(DEFAULT_SEMANTIC.light);
    expect(packFromCustomTheme(saved).statusLight).toBeUndefined();
    // And it's still the same look.
    expect(statusAlike(null, DEFAULT_SEMANTIC.light, "light")).toBe(true);
    expect(statusAlike(null, DEFAULT_SEMANTIC.dark, "light")).toBe(false);
    expect(statusAlike(undefined, null, "dark")).toBe(true);
  });

  // #1289: the look names no theme, so nothing but a record could say its
  // fonts weren't the site's own once another default theme was chosen.
  it("keeps the site's own fonts and type settings beside the look's, where they differ", () => {
    const own = { font: "inter" as const, headingFont: "lora" as const, typography: { textSize: "small" as const } };
    const set = themeInputSchema.parse(siteThemeFromCustomTheme({ ...saved, font: "orbitron", fontLight: "orbitron" }, "system", own));
    expect(set).toMatchObject({ font: "orbitron", ownType: own });
    // A look in the site's own type has nothing to keep, and neither has one set without knowing them.
    expect("ownType" in siteThemeFromCustomTheme(saved, "system", { font: "jakarta" })).toBe(false);
    expect("ownType" in siteThemeFromCustomTheme({ ...saved, font: "orbitron" }, "system")).toBe(false);
  });
});

describe("a saved theme's name (#1032)", () => {
  const LONG = `${"The quiet one for the hallway wall tablet, which nobody looks at after dark. ".repeat(3)}End`;

  // #1094: 40 characters of it were kept, and the rest was gone.
  it("is kept whole, up to 120 characters", () => {
    expect(themeName("  Kitchen  ")).toBe("Kitchen");
    for (const name of ["The quiet one for the hallway wall tablet and the den", "x".repeat(120), "台所の壁にかけてあるタブレット用の、夜になっても目にやさしい静かで落ち着いた色のテーマ"]) expect(themeName(name)).toBe(name);
  });

  it("is cut between words with an ellipsis past that, and no space before it", () => {
    const cut = themeName(LONG);
    expect(cut).toBe("The quiet one for the hallway wall tablet, which nobody looks at after dark. The quiet one for the hallway wall tablet…");
    expect(cut.length).toBeLessThanOrEqual(120);
    // A name that's one long word is cut where it must be.
    expect(themeName("x".repeat(130))).toBe(`${"x".repeat(119)}…`);
    // Cut again, as it's read back, it's the same.
    expect(themeName(cut)).toBe(cut);
  });

  it("never cuts a character in two", () => {
    const cut = themeName(`${"x".repeat(118)}🌙🌙`);
    expect(cut).toBe(`${"x".repeat(118)}…`);
    expect(cut.isWellFormed()).toBe(true);
  });

  it("has its spaces as they're drawn, and nothing in it that isn't", () => {
    const nbsp = "\u00a0";
    expect(themeName(`Hallway \t  wall${nbsp}tablet\nby  the door`)).toBe("Hallway wall tablet by the door");
    // A right-to-left override, which turned the words after it round.
    expect(themeName("Dusk\u202e nwad\u202c\u0007")).toBe("Dusk nwad");
    // A Hangul filler and an empty braille cell are drawn as blanks too.
    for (const blank of ["\u3164", "\u2800\u2800", "", "   ", "\u200b\u2060", "\u202e", "\u200d"]) expect(themeName(blank)).toBe("");
    // The joiners an emoji and Persian are written with stay.
    for (const name of ["Family 👩‍👩‍👧", "می‌خواهم"]) expect(themeName(name)).toBe(name);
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

  it("reads one a mail wrapped, and tells a damaged code from what isn't one (#1197)", () => {
    const code = encodeThemeCode(theme);
    const wrapped = code.replace(/(.{64})/g, "$1\r\n ");
    expect(wrapped).toContain("\n");
    expect(decodeThemeCode(`https://home.lan/account#theme=${wrapped}`)?.name).toBe("Pêche nuit");
    for (const cut of [code.slice(0, -20), `https://home.lan/account#theme=${code.slice(0, 40)}`]) {
      expect(decodeThemeCode(cut)).toBeNull();
      expect(isThemeCode(cut)).toBe(true);
    }
    for (const other of ["hello", "https://home.lan/account#theme=hello", ""]) expect(isThemeCode(other)).toBe(false);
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

describe("a saved theme's type settings (#824)", () => {
  const light = { ...valid, background: "#eceef3", foreground: "#181b24" };

  it("keeps each mode's, without what's standard or unknown", () => {
    const t = sanitizeCustomTheme({
      name: "Set",
      dark: valid,
      light,
      typography: { textSize: "large", headingWeight: "standard", numberFont: "jetbrains", headingCase: "title" },
      typographyLight: { textSize: "standard" },
    })!;
    expect(t.typography).toEqual({ textSize: "large", numberFont: "jetbrains" });
    expect(t.typographyLight).toBeUndefined();
  });

  it("reads a theme from before them as it always was: none, in either mode", () => {
    const t = sanitizeCustomTheme({ name: "Old", dark: valid, light, font: "inter", headingFont: "lora" })!;
    expect("typography" in t).toBe(false);
    expect("typographyLight" in t).toBe(false);
    const site = siteThemeFromCustomTheme(t, "dark");
    expect(site.typography).toBeUndefined();
    expect(site.typographyLight).toBeUndefined();
    const pack = packFromCustomTheme(t);
    expect("typography" in pack).toBe(false);
    expect("typographyLight" in pack).toBe(false);
  });

  it("round-trips through a theme code", () => {
    const t = sanitizeCustomTheme({ name: "Set", dark: valid, light, typography: { headingCase: "smallcaps" }, typographyLight: { textSize: "small" } })!;
    const back = decodeThemeCode(encodeThemeCode(t))!;
    expect(back.typography).toEqual({ headingCase: "smallcaps" });
    expect(back.typographyLight).toEqual({ textSize: "small" });
  });

  it("promotes them to the site theme, light's own only where it differs", () => {
    const same = sanitizeCustomTheme({ name: "Same", dark: valid, light, typography: { textSize: "large" }, typographyLight: { textSize: "large" } })!;
    const site = themeInputSchema.parse(siteThemeFromCustomTheme(same, "dark"));
    expect(site.typography).toEqual({ textSize: "large" });
    expect(site.typographyLight).toBeUndefined();
    const own = sanitizeCustomTheme({ name: "Own", dark: valid, light, typography: { textSize: "large" }, typographyLight: { headingWeight: "bold" } })!;
    expect(themeInputSchema.parse(siteThemeFromCustomTheme(own, "dark")).typographyLight).toEqual({ headingWeight: "bold" });
    // A light mode with no heading font under a dark one with one keeps
    // its text's font for them (#1265).
    const heading = sanitizeCustomTheme({ name: "Heading", dark: valid, light, font: "inter", fontLight: "lora", headingFont: "playfair" })!;
    expect(themeInputSchema.parse(siteThemeFromCustomTheme(heading, "dark"))).toMatchObject({ headingFont: "playfair", headingFontLight: "lora" });
    expect(siteThemeFromCustomTheme(same, "dark").headingFontLight).toBeUndefined();
    // Light standard under a dark that isn't: said, or light would follow dark.
    const plain = sanitizeCustomTheme({ name: "Plain light", dark: valid, light, typography: { textSize: "large" } })!;
    expect(themeInputSchema.parse(siteThemeFromCustomTheme(plain, "dark")).typographyLight).toEqual({});
  });

  it("goes to the site's themes with them, and with light mode's fonts (#1265)", () => {
    const t = sanitizeCustomTheme({
      name: "Shore",
      dark: valid,
      light,
      font: "inter",
      fontLight: "lora",
      headingFont: "playfair",
      headingFontLight: "outfit",
      typography: { numberFont: "jetbrains" },
    })!;
    const pack = packFromCustomTheme(t);
    expect(pack).toMatchObject({ font: "inter", fontLight: "lora", headingFont: "playfair", headingFontLight: "outfit", typography: { numberFont: "jetbrains" }, typographyLight: {} });
    expect(themeEntrySchema.safeParse({ key: "custom-1", ...pack }).success).toBe(true);
    // One density, where both modes have the same (#1297).
    const airy = (density?: string, densityLight?: string) => packFromCustomTheme(sanitizeCustomTheme({ name: "Airy", dark: valid, light, density, densityLight })!).density;
    expect([airy("compact", "compact"), airy("compact"), airy("compact", "spacious"), airy()]).toEqual(["compact", undefined, undefined, undefined]);
    // One set of icons (#832), dark's where the modes wear two.
    const drawn = (icons?: unknown, iconsLight?: unknown) => sanitizeCustomTheme({ name: "Icons", dark: valid, light, icons, iconsLight })!;
    expect(drawn({ color: "mono", size: "standard", shape: "star" })).toMatchObject({ icons: { color: "mono" } });
    expect("icons" in drawn({ color: "original" })).toBe(false);
    expect("iconsLight" in drawn({ color: "mono" }, { color: "mono" })).toBe(false);
    expect(drawn({ color: "mono" }, {}).iconsLight).toEqual({});
    expect(packFromCustomTheme(drawn({ color: "mono" }, {})).icons).toEqual({ color: "mono" });
    expect(packFromCustomTheme(drawn(undefined, { color: "mono" })).icons).toEqual({});
    expect("icons" in packFromCustomTheme(drawn())).toBe(false);
    expect(siteThemeFromCustomTheme(drawn({ shape: "none" }), "dark").icons).toEqual({ shape: "none" });
    // The same fonts in both modes need no light ones of their own.
    const one = packFromCustomTheme(sanitizeCustomTheme({ name: "One", dark: valid, light, font: "inter", fontLight: "inter", headingFont: "lora", headingFontLight: "lora" })!);
    expect(one.fontLight).toBeUndefined();
    expect(one.headingFontLight).toBeUndefined();
    // A light mode in the default font under a dark one that isn't keeps it.
    const def = packFromCustomTheme(sanitizeCustomTheme({ name: "Default light", dark: valid, light, font: "inter", fontLight: "jakarta" })!);
    expect(def).toMatchObject({ font: "inter", fontLight: "jakarta" });
    // And a light heading in the text's font, under a dark heading font, says so.
    const body = packFromCustomTheme(sanitizeCustomTheme({ name: "Body light", dark: valid, light, font: "inter", fontLight: "inter", headingFont: "lora" })!);
    expect(body).toMatchObject({ headingFont: "lora", headingFontLight: "inter" });
  });

  // The review of #824: a dark look that's standard, beside a light one
  // that isn't, went to the site's themes with no dark settings at all, so
  // on a site set to Large it came out Large.
  it("says a dark look is standard when its light look isn't, as a site theme", () => {
    const t = sanitizeCustomTheme({ name: "Light only", dark: valid, light, typographyLight: { headingCase: "smallcaps" } })!;
    const pack = packFromCustomTheme(t);
    expect(pack.typography).toEqual({});
    expect(pack.typographyLight).toEqual({ headingCase: "smallcaps" });
    expect(themeEntrySchema.parse({ key: "custom-1", ...pack })).toMatchObject({ typography: {}, typographyLight: { headingCase: "smallcaps" } });
    // Standard in both modes, it carries none, and the site's stand.
    const none = packFromCustomTheme(sanitizeCustomTheme({ name: "None", dark: valid, light })!);
    expect("typography" in none).toBe(false);
    expect("typographyLight" in none).toBe(false);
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
      sharedThemeHosts(theme("https://a.example/a.jpg", "https://b.example:8080/b.jpg"), "home.lan")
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

// #937: what a palette went over is kept beside the colors, and synced with
// them, so it's read as strictly.
describe("what's under a palette, as it's stored", () => {
  const colors = { background: "#000000", foreground: "#ffffff", accentFrom: "#aa3300", accentTo: "#33aa00" };
  const parts = { colors, accent: null, sceneFx: null, status: null };

  it("is read back as it was, and left out where it isn't whole", () => {
    const dark = { was: { ...parts, name: "Moss", sceneFx: "none" as const }, theme: "saved:b", full: "none" as const, put: parts };
    expect(underOf({ under: { dark } })).toEqual({ dark });
    expect(underOf({ under: { dark: { ...dark, theme: 4, full: "x", was: { ...parts, colors: { ...colors, background: "url(x)" }, name: 3 } } } })).toEqual({
      dark: { was: { ...parts, colors: null }, theme: null, full: null, put: parts },
    });
    for (const under of [undefined, null, "x", [], { dark: null }, { dark: { ...dark, put: { ...parts, colors: null } } }, { dark: { ...dark, was: undefined } }]) expect(underOf({ under })).toEqual({});
    expect(underOf(null)).toEqual({});
  });
});
