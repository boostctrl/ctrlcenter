import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { settingsSchema, themeInputSchema, type Settings } from "@/lib/schema";
import { siteThemeFromCustomTheme } from "@/lib/prefs";
import { DEFAULT_TUNE, THEME_PACKS, packBefore, type ThemePack } from "@/lib/theme";
import { followGallery, withDefaultTheme, withLightTheme } from "@/lib/site-theme";
import { useSettingsDraft } from "./useSettingsDraft";
import GeneralSection from "./GeneralSection";
import { ConfirmProvider } from "../Confirm";

// The General section's wallpaper fields read the look; a stand-in will do.
vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));

// The uploaded fonts' card (#825) refreshes the page it's on.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

// The site default theme's fonts (#471). A pack applied as the default keeps
// the admin's body and heading fonts unless it carries its own, and light
// mode's own fonts are cleared whenever light goes back to following dark.

const plain: ThemePack = { ...THEME_PACKS[0], name: "Plain", font: undefined, headingFont: undefined };
const typeset: ThemePack = { ...THEME_PACKS[0], name: "Typeset", font: "lora", headingFont: "poppins" };

function setup(theme: Partial<Settings["theme"]> = {}) {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
  const base = settingsSchema.parse({});
  const settings = { ...base, theme: { ...base.theme, ...theme } };
  return renderHook(() => useSettingsDraft(settings, [], [], [], [plain, typeset]));
}

// An edit to a theme of the gallery, as the page takes it in once stored.
const follow = (result: { current: ReturnType<typeof useSettingsDraft> }, prev: ThemePack, next: ThemePack, gallery: ThemePack[] = [plain, typeset]) => {
  const rest = gallery.filter((p) => p.name !== prev.name);
  result.current.setSettings((s) => ({ ...s, theme: followGallery(s.theme, [prev, ...rest], [next, ...rest]) }));
};

afterEach(() => vi.unstubAllGlobals());

describe("site default theme fonts (#471)", () => {
  it("keeps the admin's heading font when the pack carries none", () => {
    const { result } = setup({ font: "inter", headingFont: "jetbrains" });
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(result.current.settings.theme.font).toBe("inter");
    expect(result.current.settings.theme.headingFont).toBe("jetbrains");
  });

  it("takes the pack's fonts when it carries them", () => {
    const { result } = setup({ font: "inter", headingFont: "jetbrains" });
    act(() => result.current.applyDefaultTheme("Typeset"));
    expect(result.current.settings.theme.font).toBe("lora");
    expect(result.current.settings.theme.headingFont).toBe("poppins");
  });

  // #823: a look at a theme with fonts, and back, left the site in them.
  it("gives the site its own fonts back after a theme that brought some", () => {
    const { result } = setup({ preset: "Plain", font: "inter", headingFont: "jetbrains" });
    const fonts = () => [result.current.settings.theme.font, result.current.settings.theme.headingFont];
    act(() => result.current.applyDefaultTheme("Typeset"));
    act(() => result.current.applyDefaultTheme("Typeset"));
    expect(fonts()).toEqual(["lora", "poppins"]);
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(fonts()).toEqual(["inter", "jetbrains"]);
    // One changed while that theme was on is the site's own.
    act(() => result.current.applyDefaultTheme("Typeset"));
    act(() => result.current.updateTheme({ font: "rubik" }));
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(fonts()).toEqual(["rubik", "jetbrains"]);
  });

  // #1289: light mode's font is the site's own unless a theme gave it, as
  // its other fonts are. Under a theme with fonts of its own it follows
  // that theme's, and a separate light theme's goes with it (#471).
  it("keeps the site's own light font under a new default with no fonts, and clears a theme's", () => {
    const { result } = setup({ fontLight: "nunito" });
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(result.current.settings.theme.fontLight).toBe("nunito");
    act(() => result.current.applyDefaultTheme("Typeset"));
    expect(result.current.settings.theme.fontLight).toBeUndefined();
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(result.current.settings.theme.fontLight).toBe("nunito");
    act(() => result.current.applyLightDefault("Typeset"));
    expect(result.current.settings.theme.fontLight).toBe("lora");
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(result.current.settings.theme).toMatchObject({ font: "jakarta", fontLight: "nunito" });
  });

  // #1289: the visit's memory was all that said which fonts were a
  // theme's, so after a reload they stayed for good.
  it("gives back the shipped fonts and type after a reload, when the theme that brought them stops being the default", () => {
    const worn: ThemePack = { ...typeset, name: "Worn", fontLight: "inter", headingFontLight: "oswald", typography: { textSize: "large" }, typographyLight: { headingCase: "normal" } };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const base = settingsSchema.parse({});
    // As saved with Worn the default: its fonts and type are the site's.
    const saved = {
      ...base,
      theme: { ...base.theme, preset: "Worn", font: "lora" as const, fontLight: "inter" as const, headingFont: "poppins" as const, headingFontLight: "oswald" as const, typography: worn.typography, typographyLight: worn.typographyLight },
    };
    const { result } = renderHook(() => useSettingsDraft(saved, [], [], [], [plain, typeset, worn]));
    act(() => result.current.applyDefaultTheme("Plain"));
    const t = result.current.settings.theme;
    expect([t.font, t.fontLight, t.headingFont, t.headingFontLight, t.typography, t.typographyLight]).toEqual(["jakarta", undefined, undefined, undefined, undefined, undefined]);
  });

  it("keeps what the site set itself after a reload, beside what its theme brought", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const base = settingsSchema.parse({});
    // Typeset the default (lora, poppins), the text font since changed on Site look.
    const saved = { ...base, theme: { ...base.theme, preset: "Typeset", font: "rubik" as const, headingFont: "poppins" as const, typography: { headingWeight: "bold" as const } } };
    const { result } = renderHook(() => useSettingsDraft(saved, [], [], [], [plain, typeset]));
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(result.current.settings.theme).toMatchObject({ font: "rubik", typography: { headingWeight: "bold" } });
    expect(result.current.settings.theme.headingFont).toBeUndefined();
  });

  it("puts the shipped font back when the default theme stops carrying one", () => {
    const { result } = setup({ preset: "Typeset", font: "lora", headingFont: "poppins" });
    act(() => follow(result, typeset, { ...typeset, font: undefined, headingFont: undefined }));
    expect(result.current.settings.theme.font).toBe("jakarta");
    expect(result.current.settings.theme.headingFont).toBeUndefined();
  });

  it("clears light mode's font when light goes back to following dark", () => {
    const { result } = setup({ preset: "Plain" });
    act(() => result.current.applyLightDefault("Typeset"));
    expect(result.current.settings.theme.fontLight).toBe("lora");
    act(() => result.current.applyLightDefault(""));
    expect(result.current.settings.theme.fontLight).toBeUndefined();
    expect(result.current.settings.theme.headingFontLight).toBeUndefined();
  });
});

// #1265: a site theme has light mode's fonts now, and #824 its type settings
// per mode. As the site's default it brings both; what it leaves out stays
// the site's own, as its fonts do.
describe("site default theme: light fonts and type settings (#1265, #824)", () => {
  const twoFaced: ThemePack = {
    ...THEME_PACKS[0],
    name: "Two-faced",
    font: "lora",
    fontLight: "inter",
    headingFont: "poppins",
    headingFontLight: "oswald",
    typography: { textSize: "large", numberFont: "jetbrains" },
    typographyLight: { headingCase: "smallcaps" },
  };
  const setup2 = (theme: Partial<Settings["theme"]> = {}) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const base = settingsSchema.parse({});
    const darkOnly: ThemePack = { ...plain, name: "Dark only", typography: { textSize: "large" } };
    return renderHook(() => useSettingsDraft({ ...base, theme: { ...base.theme, ...theme } }, [], [], [], [plain, typeset, twoFaced, darkOnly]));
  };

  it("takes the theme's light fonts and its type settings for each mode", () => {
    const { result } = setup2({ fontLight: "nunito", typography: { headingWeight: "bold" } });
    act(() => result.current.applyDefaultTheme("Two-faced"));
    expect(result.current.settings.theme).toMatchObject({
      font: "lora",
      fontLight: "inter",
      headingFont: "poppins",
      headingFontLight: "oswald",
      typography: { textSize: "large", numberFont: "jetbrains" },
      typographyLight: { headingCase: "smallcaps" },
    });
  });

  it("keeps the site's type settings under a theme without any, and gives them back after one that brought some", () => {
    const { result } = setup2({ preset: "Plain", typography: { headingWeight: "bold" } });
    act(() => result.current.applyDefaultTheme("Typeset"));
    expect(result.current.settings.theme.typography).toEqual({ headingWeight: "bold" });
    act(() => result.current.applyDefaultTheme("Two-faced"));
    expect(result.current.settings.theme.typography).toEqual({ textSize: "large", numberFont: "jetbrains" });
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(result.current.settings.theme.typography).toEqual({ headingWeight: "bold" });
    // Light mode's went with the theme that had them.
    expect(result.current.settings.theme.typographyLight).toBeUndefined();
    expect(result.current.settings.theme.fontLight).toBeUndefined();
  });

  it("gives a separate light theme its light look's fonts and type, and the dark theme's own back after", () => {
    const { result } = setup2();
    act(() => result.current.applyDefaultTheme("Two-faced"));
    act(() => result.current.applyLightDefault("Typeset"));
    expect(result.current.settings.theme).toMatchObject({ fontLight: "lora", headingFontLight: "poppins" });
    // It has no type settings: light mode is in the site's own, standard
    // here, not the default theme's large text and number font (#1289).
    expect(result.current.settings.theme.typographyLight).toEqual({});
    act(() => result.current.applyLightDefault(""));
    expect(result.current.settings.theme).toMatchObject({ fontLight: "inter", headingFontLight: "oswald", typographyLight: { headingCase: "smallcaps" } });
    // As a light theme, it's its light look that's worn.
    act(() => result.current.applyDefaultTheme("Plain"));
    act(() => result.current.applyLightDefault("Two-faced"));
    expect(result.current.settings.theme).toMatchObject({ fontLight: "inter", headingFontLight: "oswald", typographyLight: { headingCase: "smallcaps" } });
  });

  it("has the site's default follow an edit to its theme's light fonts and type settings", () => {
    const { result } = setup2();
    act(() => result.current.applyDefaultTheme("Two-faced"));
    act(() =>
      follow(result, twoFaced, { ...twoFaced, fontLight: "rubik", typography: { textSize: "small" }, typographyLight: undefined })
    );
    expect(result.current.settings.theme).toMatchObject({ fontLight: "rubik", typography: { textSize: "small" } });
    expect(result.current.settings.theme.typographyLight).toBeUndefined();
  });

  // The review of #824: Standard in the theme editor, or Reset to original,
  // cleared the theme and left the site in its old type settings.
  it("puts the site back to standard when its default theme's type settings are set standard", () => {
    const { result } = setup2({ preset: "Plain" });
    const large = { ...plain, typography: { textSize: "large" as const, headingWeight: "bold" as const } };
    act(() => follow(result, plain, large));
    expect(result.current.settings.theme.typography).toEqual({ textSize: "large", headingWeight: "bold" });
    // One setting back to standard, then all of them.
    act(() => follow(result, large, { ...plain, typography: { headingWeight: "bold" } }));
    expect(result.current.settings.theme.typography).toEqual({ headingWeight: "bold" });
    act(() => follow(result, { ...plain, typography: { headingWeight: "bold" } }, plain));
    expect(result.current.settings.theme.typography).toBeUndefined();
    // Light mode's too.
    act(() => follow(result, plain, { ...plain, typographyLight: { headingCase: "normal" } }));
    expect(result.current.settings.theme.typographyLight).toEqual({ headingCase: "normal" });
    act(() => follow(result, { ...plain, typographyLight: { headingCase: "normal" } }, plain));
    expect(result.current.settings.theme.typographyLight).toBeUndefined();
  });

  it("gives the site its own type settings back when the theme that brought some drops them, and leaves ones set since", () => {
    const { result } = setup2({ preset: "Plain", typography: { headingWeight: "bold" } });
    act(() => result.current.applyDefaultTheme("Two-faced"));
    expect(result.current.settings.theme.typography).toEqual({ textSize: "large", numberFont: "jetbrains" });
    act(() => follow(result, twoFaced, { ...twoFaced, typography: undefined }));
    expect(result.current.settings.theme.typography).toEqual({ headingWeight: "bold" });
    // Set on Site look since: the site's own, whatever the theme does.
    act(() => result.current.applyDefaultTheme("Two-faced"));
    act(() => result.current.updateTheme({ typography: { textSize: "small" } }));
    act(() => follow(result, twoFaced, { ...twoFaced, typography: undefined }));
    expect(result.current.settings.theme.typography).toEqual({ textSize: "small" });
  });

  // The review of #824: with light mode another theme's, an edit to the
  // default theme's light look wrote over it wherever neither theme had
  // anything (undefined equals undefined).
  it("leaves light mode alone when it's another theme's and the default theme's light look is edited", () => {
    const { result } = setup2();
    act(() => result.current.applyDefaultTheme("Typeset"));
    act(() => result.current.applyLightDefault("Plain"));
    const light = () => {
      const t = result.current.settings.theme;
      return {
        designLight: t.designLight,
        sceneLight: t.sceneLight,
        backgroundLight: t.backgroundLight,
        foregroundLight: t.foregroundLight,
        fontLight: t.fontLight,
        headingFontLight: t.headingFontLight,
        typographyLight: t.typographyLight,
        statusLight: t.statusLight,
        wallpaperLight: t.wallpaperLight,
      };
    };
    const before = light();
    expect(result.current.settings.theme.presetLight).toBe("Plain");
    expect(before).toMatchObject({ typographyLight: undefined, statusLight: undefined, wallpaperLight: undefined });
    act(() =>
      follow(result, typeset, {
        ...typeset,
        typography: { textSize: "large" },
        typographyLight: { textSize: "small" },
        fontLight: "rubik",
        headingFontLight: "oswald",
        statusLight: { up: "#11aa77", down: "#cc3344", warning: "#ddaa00", info: "#2299dd" },
        wallpaperLight: { src: "/backgrounds/linen.svg", blur: 0, dim: 0, fit: "tile" },
      })
    );
    // Its type settings were left out while they were dark's too: named
    // now, so light mode stays standard under a dark one gone large.
    expect(light()).toEqual({ ...before, typographyLight: {} });
    // Dark mode's still follow.
    expect(result.current.settings.theme.typography).toEqual({ textSize: "large" });
    // Light following dark again, the theme's light look is followed.
    act(() => result.current.applyLightDefault(""));
    act(() => follow(result, typeset, { ...typeset, typographyLight: { textSize: "small" } }));
    expect(result.current.settings.theme.typographyLight).toEqual({ textSize: "small" });
  });

  // The review of #824: a default theme with no type settings dropped the
  // site's own for light mode, which the theme schedule keeps.
  it("keeps the site's own light type settings under a theme without any, and gives them back after one that brought some", () => {
    const { result } = setup2({ preset: "Plain", typography: { headingWeight: "bold" }, typographyLight: { textSize: "small" } });
    const type = () => [result.current.settings.theme.typography, result.current.settings.theme.typographyLight];
    act(() => result.current.applyDefaultTheme("Typeset"));
    expect(type()).toEqual([{ headingWeight: "bold" }, { textSize: "small" }]);
    act(() => result.current.applyDefaultTheme("Two-faced"));
    expect(type()).toEqual([{ textSize: "large", numberFont: "jetbrains" }, { headingCase: "smallcaps" }]);
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(type()).toEqual([{ headingWeight: "bold" }, { textSize: "small" }]);
    // A theme with dark's alone: light follows them, and the site's own come back after.
    act(() => result.current.applyDefaultTheme("Dark only"));
    expect(type()).toEqual([{ textSize: "large" }, undefined]);
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(type()).toEqual([{ headingWeight: "bold" }, { textSize: "small" }]);
    // A separate light theme's are its own, not the site's: they go with it.
    act(() => result.current.applyLightDefault("Two-faced"));
    expect(type()).toEqual([{ headingWeight: "bold" }, { headingCase: "smallcaps" }]);
    act(() => result.current.applyDefaultTheme("Typeset"));
    expect(type()).toEqual([{ headingWeight: "bold" }, { textSize: "small" }]);
  });
});

// A theme can bring a density (#1297), which leaves with it as its fonts do.
// Choosing a default theme used to put the site back to comfortable.
describe("site default theme: density (#1297)", () => {
  const compact: ThemePack = { ...THEME_PACKS[0], name: "Compact", density: "compact" };
  const draft = (theme: Partial<Settings["theme"]>) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const base = settingsSchema.parse({});
    return renderHook(() => useSettingsDraft({ ...base, theme: { ...base.theme, ...theme } }, [], [], [], [plain, typeset, compact]));
  };
  // Saved and read again: what's sent is checked, what's stored is parsed.
  const reload = (theme: Settings["theme"]) => draft(settingsSchema.parse({ theme: themeInputSchema.parse(JSON.parse(JSON.stringify(theme))) }).theme);
  const air = (t: Settings["theme"]) => [t.density, t.densityLight];

  it("keeps the site's under a theme with none, takes the theme's, and gives the site's back after a reload", () => {
    const first = draft({ preset: "Plain", density: "spacious" });
    act(() => first.result.current.applyDefaultTheme("Typeset"));
    expect(air(first.result.current.settings.theme)).toEqual(["spacious", undefined]);
    act(() => first.result.current.applyDefaultTheme("Compact"));
    expect(air(first.result.current.settings.theme)).toEqual(["compact", undefined]);
    expect(first.result.current.settings.theme.ownType).toMatchObject({ density: "spacious" });
    const { result } = reload(first.result.current.settings.theme);
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(air(result.current.settings.theme)).toEqual(["spacious", undefined]);
    expect("ownType" in result.current.settings.theme).toBe(false);
  });

  it("leaves nothing of a theme's behind on a site that set none", () => {
    const first = draft({ preset: "Plain" });
    act(() => first.result.current.applyDefaultTheme("Compact"));
    const { result } = reload(first.result.current.settings.theme);
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(air(result.current.settings.theme)).toEqual([undefined, undefined]);
  });

  it("gives light mode its own theme's, and the site's own where that has none", () => {
    const { result } = draft({ preset: "Plain" });
    act(() => result.current.applyLightDefault("Compact"));
    expect(air(result.current.settings.theme)).toEqual([undefined, "compact"]);
    act(() => result.current.applyLightDefault(""));
    expect(air(result.current.settings.theme)).toEqual([undefined, undefined]);
    // Under a compact dark theme, light says it's the site's.
    act(() => result.current.applyDefaultTheme("Compact"));
    act(() => result.current.applyLightDefault("Plain"));
    expect(air(result.current.settings.theme)).toEqual(["compact", "comfortable"]);
    act(() => result.current.applyLightDefault(""));
    expect(air(result.current.settings.theme)).toEqual(["compact", undefined]);
  });

  it("counts one set on Site look as the site's own, in both modes", () => {
    const { result } = draft({ preset: "Plain" });
    act(() => result.current.applyDefaultTheme("Compact"));
    act(() => result.current.applyLightDefault("Plain"));
    act(() => result.current.updateTheme({ density: "spacious", densityLight: undefined }));
    expect(air(result.current.settings.theme)).toEqual(["spacious", undefined]);
    act(() => result.current.applyDefaultTheme("Typeset"));
    expect(air(result.current.settings.theme)).toEqual(["spacious", undefined]);
  });

  it("follows an edit to the default theme, and goes back to the site's when the theme drops it", () => {
    const { result } = draft({ preset: "Plain", density: "spacious" });
    act(() => follow(result, plain, { ...plain, density: "compact" }));
    expect(air(result.current.settings.theme)).toEqual(["compact", undefined]);
    act(() => follow(result, { ...plain, density: "compact" }, plain));
    expect(air(result.current.settings.theme)).toEqual(["spacious", undefined]);
  });

  it("keeps the site's own where the default theme is given the very same one", () => {
    const { result } = draft({ preset: "Plain", density: "compact" });
    act(() => follow(result, plain, { ...plain, density: "compact" }));
    expect(result.current.settings.theme.ownType).toMatchObject({ density: "compact" });
    const again = reload(result.current.settings.theme);
    act(() => again.result.current.applyDefaultTheme("Typeset"));
    expect(air(again.result.current.settings.theme)).toEqual(["compact", undefined]);
  });
});

// #1289's second try-out: the site's own fonts and type settings were
// worked out by comparing what it wore with what its default theme carried,
// and three ordinary things left nothing to compare, or made the theme's
// the site's. They're recorded now (`ownType`), and each case holds across
// a reload: the theme as the admin sends it, read back as the config is.
describe("the site's own fonts and type settings, recorded (#1289)", () => {
  const terminal: ThemePack = { ...THEME_PACKS[0], name: "Terminal", font: "jetbrains", headingFont: "oswald", typography: { textSize: "large", numberFont: "spacemono", headingWeight: "light" } };
  const packs = [plain, typeset, terminal];
  const draft = (theme: Partial<Settings["theme"]>, gallery: ThemePack[] = packs) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const base = settingsSchema.parse({});
    return renderHook(() => useSettingsDraft({ ...base, theme: { ...base.theme, ...theme } }, [], [], [], gallery));
  };
  // Saved and read again: what's sent is checked, what's stored is parsed.
  const reload = (theme: Settings["theme"], gallery: ThemePack[] = packs) =>
    draft(settingsSchema.parse({ theme: themeInputSchema.parse(JSON.parse(JSON.stringify(theme))) }).theme, gallery);
  const type = (t: Settings["theme"]) => [t.font, t.fontLight, t.headingFont, t.headingFontLight, t.typography, t.typographyLight];

  it("gives the admin's own fonts back after a reload, not the shipped ones", () => {
    const first = draft({ preset: "Plain", font: "inter", headingFont: "lora", typography: { headingCase: "normal" } });
    act(() => first.result.current.applyDefaultTheme("Terminal"));
    expect(first.result.current.settings.theme.ownType).toEqual({ font: "inter", headingFont: "lora", typography: { headingCase: "normal" }, density: "comfortable" });
    const { result } = reload(first.result.current.settings.theme);
    expect(result.current.settings.theme).toMatchObject({ font: "jetbrains", headingFont: "oswald" });
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(type(result.current.settings.theme)).toEqual(["inter", undefined, "lora", undefined, { headingCase: "normal" }, undefined]);
    // In its own type again, the site has nothing to record.
    expect("ownType" in result.current.settings.theme).toBe(false);
  });

  it("has a look set as the site theme leave with the next default theme, its fonts and type settings too", () => {
    const look = {
      id: "t1",
      name: "Lava",
      dark: { background: "#1a0b0b", foreground: "#ffe8d6", accentFrom: "#ff5722", accentTo: "#ffc107" },
      light: { background: "#fff3ec", foreground: "#3b1d12", accentFrom: "#c2185b", accentTo: "#7b1fa2" },
      design: "bold" as const,
      scene: "rays" as const,
      font: "orbitron" as const,
      designLight: "paper" as const,
      sceneLight: "dots" as const,
      fontLight: "orbitron" as const,
      headingFont: "bebas" as const,
      typography: { textSize: "large" as const },
    };
    // The site's own before it: Inter, set on Site look.
    const own = { font: "inter" as const };
    const set = siteThemeFromCustomTheme(look, "system", own);
    expect(set).toMatchObject({ font: "orbitron", headingFont: "bebas", typography: { textSize: "large" }, ownType: { font: "inter" } });
    const { result } = reload(set as Settings["theme"]);
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(type(result.current.settings.theme)).toEqual(["inter", undefined, undefined, undefined, undefined, undefined]);
    // A look in the site's own fonts records nothing.
    expect("ownType" in siteThemeFromCustomTheme({ ...look, font: "inter", fontLight: "inter", headingFont: undefined, typography: undefined }, "system", own)).toBe(false);
  });

  it("has a deleted default theme's fonts and type settings leave with the next one", async () => {
    const first = draft({ preset: "Terminal", font: "jetbrains", headingFont: "oswald", typography: terminal.typography });
    await act(() => first.result.current.forgetTheme(terminal));
    // Stored at once, before the theme goes, not left to the next autosave.
    const sent = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "PUT");
    expect(sent).toHaveLength(1);
    expect(JSON.parse(String(sent[0][1]!.body)).theme.ownType).toEqual({ font: "jakarta", density: "comfortable" });
    // The site keeps the look, and notes what's its own of it.
    expect(first.result.current.settings.theme).toMatchObject({ font: "jetbrains", headingFont: "oswald", ownType: { font: "jakarta" } });
    const gone = [plain, typeset];
    const { result } = reload(first.result.current.settings.theme, gone);
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(type(result.current.settings.theme)).toEqual(["jakarta", undefined, undefined, undefined, undefined, undefined]);
    // A theme the site doesn't name changes nothing.
    const other = draft({ preset: "Terminal", font: "jetbrains" });
    const before = other.result.current.settings;
    await act(() => other.result.current.forgetTheme(typeset));
    expect(other.result.current.settings).toBe(before);
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(0);
  });

  it("keeps the one type setting changed on Site look, and lets the theme's others leave with it", () => {
    const first = draft({ preset: "Terminal", font: "jetbrains", headingFont: "oswald", typography: terminal.typography });
    // Text size to Standard, as Site look sends it: the whole object, less that part.
    act(() => first.result.current.updateTheme({ typography: { numberFont: "spacemono", headingWeight: "light" } }));
    expect(first.result.current.settings.theme.typography).toEqual({ numberFont: "spacemono", headingWeight: "light" });
    expect(first.result.current.settings.theme.ownType).toEqual({ font: "jakarta", density: "comfortable" });
    const { result } = reload(first.result.current.settings.theme);
    act(() => result.current.applyDefaultTheme("Plain"));
    // Standard text, as the admin set, and none of the theme's number font or headings.
    expect(type(result.current.settings.theme)).toEqual(["jakarta", undefined, undefined, undefined, undefined, undefined]);

    // To Small: that's the site's own, and stays under the next theme.
    const second = draft({ preset: "Terminal", font: "jetbrains", headingFont: "oswald", typography: terminal.typography });
    act(() => second.result.current.updateTheme({ typography: { ...terminal.typography, textSize: "small" } }));
    const again = reload(second.result.current.settings.theme);
    act(() => again.result.current.applyDefaultTheme("Plain"));
    expect(type(again.result.current.settings.theme)).toEqual(["jakarta", undefined, undefined, undefined, { textSize: "small" }, undefined]);
    // And a theme with type settings of its own is worn in its own, whole.
    act(() => again.result.current.applyDefaultTheme("Terminal"));
    expect(again.result.current.settings.theme.typography).toEqual(terminal.typography);
  });

  it("has a default theme's first font take effect, and go again", () => {
    const { result } = draft({ preset: "Plain", font: "inter" });
    act(() => follow(result, plain, { ...plain, font: "lora", headingFont: "bebas" }));
    expect(result.current.settings.theme).toMatchObject({ font: "lora", headingFont: "bebas", ownType: { font: "inter" } });
    act(() => follow(result, { ...plain, font: "lora", headingFont: "bebas" }, plain));
    expect(type(result.current.settings.theme)).toEqual(["inter", undefined, undefined, undefined, undefined, undefined]);
    expect("ownType" in result.current.settings.theme).toBe(false);
    // One the admin set on Site look since is theirs: the theme's new font doesn't take its place.
    act(() => follow(result, plain, { ...plain, font: "lora" }));
    act(() => result.current.updateTheme({ font: "rubik" }));
    act(() => follow(result, { ...plain, font: "lora" }, { ...plain, font: "nunito" }));
    expect(result.current.settings.theme.font).toBe("rubik");
  });

  it("reads a config from before the record as it did: the theme's fonts are the theme's", () => {
    // 3.8.0, with Terminal the default and the heading font changed on Site look.
    const { result } = draft({ preset: "Terminal", font: "jetbrains", headingFont: "poppins", typography: terminal.typography });
    expect("ownType" in result.current.settings.theme).toBe(false);
    act(() => result.current.applyDefaultTheme("Plain"));
    expect(type(result.current.settings.theme)).toEqual(["jakarta", undefined, "poppins", undefined, undefined, undefined]);
  });

  it("records a font of the site's own that is the very one its theme carries", () => {
    const { result } = draft({ preset: "Plain", font: "lora", headingFont: "poppins" });
    act(() => result.current.applyDefaultTheme("Typeset"));
    // Worn and own are the same, and a config without the record would take them for Typeset's.
    expect(result.current.settings.theme.ownType).toEqual({ font: "lora", headingFont: "poppins", density: "comfortable" });
    const again = reload(result.current.settings.theme);
    act(() => again.result.current.applyDefaultTheme("Plain"));
    expect(again.result.current.settings.theme).toMatchObject({ font: "lora", headingFont: "poppins" });
  });

  it("gives light mode back what the default theme gives it over the site's own, when its own look is cleared", () => {
    const { result } = draft({ preset: "Plain", font: "inter", fontLight: "nunito", typographyLight: { textSize: "small" } });
    act(() => result.current.applyLightDefault("Terminal"));
    expect(result.current.settings.theme).toMatchObject({ fontLight: "jetbrains", headingFontLight: "oswald", typographyLight: terminal.typography });
    const again = reload(result.current.settings.theme);
    act(() => again.result.current.applyLightDefault(""));
    expect(type(again.result.current.settings.theme)).toEqual(["inter", "nunito", undefined, undefined, undefined, { textSize: "small" }]);
    // A light theme without fonts is worn in the site's own, not the default theme's.
    const under = draft({ preset: "Plain", font: "inter" });
    act(() => under.result.current.applyDefaultTheme("Terminal"));
    act(() => under.result.current.applyLightDefault("Plain"));
    expect(under.result.current.settings.theme).toMatchObject({ font: "jetbrains", fontLight: "inter", headingFontLight: "inter", typographyLight: {} });
  });
});

// The Fonts card on Site look (#824): how the type is set sits with the
// fonts it's set in, and the sample shows it.
describe("Site look's Fonts card (#824)", () => {
  function Look({ theme, site }: { theme: Partial<Settings["theme"]>; site?: { timeFormat: "24h"; weather: { units: "metric" | "imperial" } } }) {
    const base = settingsSchema.parse(site ?? {});
    const d = useSettingsDraft({ ...base, theme: { ...base.theme, ...theme } }, [], [], [], [plain]);
    return (
      <>
        <GeneralSection d={d} themePacks={[plain]} only="look" />
        <output data-testid="theme">{JSON.stringify({ typography: d.settings.theme.typography, typographyLight: d.settings.theme.typographyLight })}</output>
      </>
    );
  }
  const theme = () => JSON.parse(screen.getByTestId("theme").textContent!);
  const press = (group: string, name: string) => act(() => within(screen.getByRole("group", { name: group })).getByRole("button", { name }).click());
  const sample = () => [...document.querySelectorAll<HTMLElement>("[data-font-sample] > div")];

  it("sets the text size and the headings, the sample set the same way", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    render(<Look theme={{}} />);
    expect(theme()).toEqual({});
    expect(sample()).toHaveLength(1);
    expect(sample()[0].style.getPropertyValue("--text-size")).toBe("1");
    press("Text size", "Large");
    press("Heading weight", "Bold");
    press("Case of section labels", "Small caps");
    expect(theme()).toEqual({ typography: { textSize: "large", headingWeight: "bold", headingCase: "smallcaps" } });
    const one = sample()[0];
    expect(one.className).toContain("type-scope");
    expect(one.style.getPropertyValue("--text-size")).toBe("1.15");
    expect(one.style.getPropertyValue("--heading-weight")).toBe("700");
    expect(one.style.getPropertyValue("--label-caps")).toBe("small-caps");
    // Standard again leaves nothing stored.
    press("Text size", "Standard");
    press("Heading weight", "Standard");
    press("Case of section labels", "Capitals");
    expect(theme()).toEqual({});
  });

  // #1268: a site in Fahrenheit was shown "24°".
  it("tells the sample's temperature and time as the site does", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const { unmount } = render(<Look theme={{}} />);
    expect(sample()[0].textContent).toMatch(/Clear, 75° until 7:45\sPM\./);
    unmount();
    render(<Look theme={{}} site={{ timeFormat: "24h", weather: { units: "metric" } }} />);
    expect(sample()[0].textContent).toContain("Clear, 24° until 19:45.");
  });

  it("gives light mode its own only when asked, starting from the default's", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    render(<Look theme={{ typography: { textSize: "large", numberFont: "jetbrains" } }} />);
    expect(screen.queryByRole("group", { name: "Light mode text size" })).toBeNull();
    press("Light mode's number font, text size and headings", "Its own");
    expect(theme().typographyLight).toEqual({ textSize: "large", numberFont: "jetbrains" });
    press("Light mode text size", "Standard");
    expect(theme()).toEqual({ typography: { textSize: "large", numberFont: "jetbrains" }, typographyLight: { numberFont: "jetbrains" } });
    // Two samples now, each mode's own.
    expect(sample().map((el) => [el.style.getPropertyValue("--text-size"), el.getAttribute("data-numbers")])).toEqual([
      ["1.15", "jetbrains"],
      ["1", "jetbrains"],
    ]);
    press("Light mode's number font, text size and headings", "Same as default");
    expect(theme()).toEqual({ typography: { textSize: "large", numberFont: "jetbrains" } });
    expect(sample()).toHaveLength(1);
  });
});

// #446: the default theme and the light mode look were recorded and matched
// by the pack's name, so renaming a saved pack left both pickers on nothing.
describe("site default theme by pack key (#446)", () => {
  const mine: ThemePack = { ...THEME_PACKS[0], key: "custom-ab12cd34", name: "Mine" };
  const night: ThemePack = { ...THEME_PACKS[1], key: "custom-cd56ef78", name: "Night" };
  const draft = (theme: Partial<Settings["theme"]>, packs: ThemePack[]) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const base = settingsSchema.parse({});
    const settings = { ...base, theme: { ...base.theme, ...theme } };
    return renderHook(() => useSettingsDraft(settings, [], [], [], packs));
  };

  it("records the packs by key", () => {
    const { result } = draft({}, [mine, night]);
    act(() => result.current.applyDefaultTheme("custom-ab12cd34"));
    act(() => result.current.applyLightDefault("custom-cd56ef78"));
    expect(result.current.settings.theme.preset).toBe("custom-ab12cd34");
    expect(result.current.settings.theme.presetLight).toBe("custom-cd56ef78");
  });

  function Picker({ theme, packs }: { theme: Partial<Settings["theme"]>; packs: ThemePack[] }) {
    const base = settingsSchema.parse({});
    const d = useSettingsDraft({ ...base, theme: { ...base.theme, ...theme } }, [], [], [], packs);
    return <GeneralSection d={d} themePacks={packs} only="look" />;
  }
  const selected = (label: string) =>
    (screen.getByRole("combobox", { name: new RegExp(`^${label}`) }) as HTMLSelectElement).selectedOptions[0]
      ?.textContent;

  it("doesn't ask of the look a new install starts in", async () => {
    render(
      <ConfirmProvider>
        <Picker theme={{}} packs={[plain, typeset]} />
      </ConfirmProvider>
    );
    const select = screen.getByRole("combobox", { name: /^Default theme/ }) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: [...select.options].find((o) => o.textContent === "Typeset")!.value } });
    await waitFor(() => expect(selected("Default theme")).toBe("Typeset"));
  });

  // #1371: whatever the scene, both strips were a glow in the accent.
  it("draws the look's own scene in the strips under it, and no glow where there's none", () => {
    const strips = (theme: Partial<Settings["theme"]>) => {
      const page = render(
        <ConfirmProvider>
          <Picker theme={theme} packs={THEME_PACKS} />
        </ConfirmProvider>
      );
      const drawn = [...document.querySelectorAll<HTMLElement>("[data-look-strips] > div")].map((d) => d.getAttribute("style") ?? "");
      page.unmount();
      return drawn;
    };
    const colors = { background: "#101820", backgroundLight: "#f4f1ea", accentFrom: "#a78bfa", accentTo: "#22d3ee" } as const;
    const [dark, light] = strips({ ...colors, scene: "grid", sceneLight: "none" });
    expect(dark).toContain("repeating-linear-gradient");
    expect(dark).not.toContain("radial-gradient");
    expect(light).not.toContain("gradient");
    // Without a scene of its own, light has dark's, in its own page's color.
    expect(strips({ ...colors, scene: "grid" })[1]).toContain("repeating-linear-gradient");
    // A flat design hides a scene that glows, and shows it with its glow up.
    expect(strips({ ...colors, scene: "aurora", design: "paper" }).join()).not.toContain("gradient");
    expect(strips({ ...colors, scene: "aurora", design: "paper", tune: { ...DEFAULT_TUNE, glow: 140 } })[0]).toContain("radial-gradient");
  });

  // #937: Themes tagged Default as the site's, and this said Custom.
  it("names the theme a new install wears", () => {
    const [def] = THEME_PACKS;
    render(
      <ConfirmProvider>
        <Picker theme={{}} packs={THEME_PACKS} />
      </ConfirmProvider>
    );
    expect(selected("Default theme")).toBe(def.name);
  });

  // #1299: a look of the admin's own went as soon as a theme was picked.
  it("asks before a theme replaces the site's own look, and not between themes", async () => {
    render(
      <ConfirmProvider>
        <Picker theme={{ preset: undefined, background: "#102030", accentFrom: "#ff8800" }} packs={[plain, typeset]} />
      </ConfirmProvider>
    );
    const pick = (name: string) => {
      const select = screen.getByRole("combobox", { name: /^Default theme/ }) as HTMLSelectElement;
      fireEvent.change(select, { target: { value: [...select.options].find((o) => o.textContent === name)!.value } });
    };
    expect(selected("Default theme")).toBe("Custom");
    pick("Typeset");
    fireEvent.click(within(await screen.findByRole("alertdialog", { name: "Use Typeset?" })).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(selected("Default theme")).toBe("Custom");
    pick("Typeset");
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Use Typeset" }));
    await waitFor(() => expect(selected("Default theme")).toBe("Typeset"));
    pick("Plain");
    await waitFor(() => expect(selected("Default theme")).toBe("Plain"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  // The try-out of #1381: a site that had Halftone since before its new cards
  // was told nothing, and choosing it again did nothing.
  it("says the site has a theme as it was before an update, with a press for its new look, and one to go back", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const old = THEME_PACKS.map((p) => packBefore(p) ?? p);
    const was = (name: string) => old.find((p) => p.name === name)!;
    const theme = withLightTheme(withDefaultTheme(settingsSchema.parse({}).theme, was("Halftone"), old), was("Bloom"), old);
    render(<Picker theme={theme} packs={[...THEME_PACKS]} />);
    screen.getByText("Halftone has new cards and icons since 3.9. The site still has the ones from before, until you change it here. A board or a schedule set to Halftone has the new ones already.");
    screen.getByText("Bloom has new cards since 3.9. Light mode still has the ones from before, until you change it here.");
    const press = screen.getByRole("button", { name: "Use its new look" });
    press.focus();
    fireEvent.click(press);
    await screen.findByText("Halftone has new cards and icons since 3.9, and the site has them.");
    // Focus stays, on the press that takes it back, and light mode keeps its own theme.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Use its look from before 3.9" }));
    expect([selected("Default theme"), selected("Light mode look")]).toEqual(["Halftone", "Bloom"]);
    fireEvent.click(screen.getByRole("button", { name: "Use its new look in light mode" }));
    await screen.findByText("Bloom has new cards since 3.9, and light mode has them.");
    expect(selected("Light mode look")).toBe("Bloom");
    // Chosen again after another, a theme has its new look, and it's said.
    fireEvent.click(screen.getByRole("button", { name: "Use its look from before 3.9" }));
    await screen.findByText(/^Halftone .* The site still has the ones from before/);
    fireEvent.change(screen.getByRole("combobox", { name: /^Default theme/ }), { target: { value: "Mariana" } });
    expect(screen.queryByText(/^Halftone has new cards/)).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: /^Default theme/ }), { target: { value: "Halftone" } });
    screen.getByText("Halftone has new cards and icons since 3.9, and the site has them.");
  });

  it("keeps the pickers on a pack after it's renamed", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const renamed = [{ ...mine, name: "Mine, renamed" }, { ...night, name: "Night, renamed" }];
    render(<Picker theme={{ preset: "custom-ab12cd34", presetLight: "custom-cd56ef78" }} packs={renamed} />);
    expect(selected("Default theme")).toBe("Mine, renamed");
    expect(selected("Light mode look")).toBe("Night, renamed");
  });

  it("still selects a pack a config from before keys names", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    render(<Picker theme={{ preset: "Mine", presetLight: "Night" }} packs={[mine, night]} />);
    expect(selected("Default theme")).toBe("Mine");
    expect(selected("Light mode look")).toBe("Night");
  });

  // The density jumped as a theme was chosen, and nothing said why (#1297).
  it("says which theme brought the density, and what the site's own is", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    render(<Picker theme={{ density: "spacious" }} packs={[mine, { ...night, density: "compact" }]} />);
    expect(screen.queryByText(/brings this one/)).toBeNull();
    const pick = screen.getByRole("combobox", { name: /^Default theme/ });
    fireEvent.change(pick, { target: { value: "custom-cd56ef78" } });
    expect(screen.getByText(/Night brings this one\. The site's own, spacious, is back with a theme that sets none\./)).toBeTruthy();
    fireEvent.change(pick, { target: { value: "custom-ab12cd34" } });
    expect(screen.queryByText(/brings this one/)).toBeNull();
  });
});

// #725: picking a theme for the site kept only its dark accent, so light
// mode wore it, unlike the same theme put on by the schedule.
describe("a site theme's light accent (#725)", () => {
  const observatory = THEME_PACKS.find((p) => p.name === "Observatory")!;
  const tide = THEME_PACKS.find((p) => p.name === "Tide")!;
  const draft = (theme: Partial<Settings["theme"]> = {}) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const base = settingsSchema.parse({});
    return renderHook(() => useSettingsDraft({ ...base, theme: { ...base.theme, ...theme } }, [], [], [], THEME_PACKS));
  };

  it("keeps the theme's own light accent", () => {
    const { result } = draft();
    act(() => result.current.applyDefaultTheme(observatory.name));
    const t = result.current.settings.theme;
    expect([t.accentFrom, t.accentTo]).toEqual([observatory.dark.accentFrom, observatory.dark.accentTo]);
    expect([t.accentFromLight, t.accentToLight]).toEqual([observatory.light.accentFrom, observatory.light.accentTo]);
  });

  it("gives a separate light theme its own accent, and the dark theme's back when light follows dark again", () => {
    const { result } = draft({ preset: observatory.name });
    act(() => result.current.applyLightDefault(tide.name));
    expect(result.current.settings.theme.accentFromLight).toBe(tide.light.accentFrom);
    act(() => result.current.applyLightDefault(""));
    expect(result.current.settings.theme.accentFromLight).toBe(observatory.light.accentFrom);
  });
});

// #1371: "Themes only" took a line more to say what it does than the others,
// so the cards under it moved 16px as it was chosen.
describe("what visitors can change", () => {
  it("keeps the room of the longest of what's said of a choice, and says the one chosen", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const Look = () => {
      const d = useSettingsDraft({ ...settingsSchema.parse({}), visitorTheming: "packs" }, [], [], [], [plain]);
      return <GeneralSection d={d} themePacks={[plain]} only="look" />;
    };
    render(
      <ConfirmProvider>
        <Look />
      </ConfirmProvider>
    );
    const said = [/^The whole theme builder/, /^Pick from the site's themes/, /^The site theme is final/].map((words) => screen.getByText(words));
    expect(new Set(said.map((el) => el.parentElement)).size).toBe(1);
    expect(said.map((el) => el.classList.contains("invisible"))).toEqual([true, false, true]);
  });
});
