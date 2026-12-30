import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { PrefsProvider, type DefaultTheme } from "@/components/PrefsProvider";
import { THEME_PACKS, type ThemePack } from "@/lib/theme";
import { PackPreview } from "./PackPreview";

const theme = { mode: "dark", design: "glass", scene: "aurora", font: "jakarta", accentFrom: "#a78bfa", accentTo: "#22d3ee" } as const;
const shown = (fonts: Partial<ThemePack>, site: Partial<DefaultTheme> = {}, props: { mode?: "dark" | "light" } = {}) => {
  const { unmount } = render(
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={{ ...theme, ...site }}>
      <PackPreview pack={{ ...THEME_PACKS[0], font: undefined, headingFont: undefined, ...fonts }} mode={props.mode ?? "dark"} />
    </PrefsProvider>
  );
  const { style } = screen.getByTestId("pack-preview");
  expect(style.fontFamily).toBe("var(--font-sans), system-ui, sans-serif");
  const out = ["--font-sans", "--font-heading"].map((v) => style.getPropertyValue(v).replace(/^var\(--font-(\w+)\)$/, "$1"));
  unmount();
  return out;
};

// #823: a theme's preview showed its heading font and never its text's.
describe("a theme's preview", () => {
  it("sets its text and its headings in the theme's fonts", () => {
    expect(shown({ font: "righteous", headingFont: "lora" })).toEqual(["righteous", "lora"]);
    // Headings without one of their own are in the text's.
    expect(shown({ font: "inter" })).toEqual(["inter", "inter"]);
  });

  // #1268: in one row, for where the card has scrolled away.
  it("is set the same in its strip", () => {
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={theme}>
        <PackPreview pack={{ ...THEME_PACKS[0], font: "righteous", headingFont: "lora", typography: { textSize: "large" } }} mode="dark" strip />
      </PrefsProvider>
    );
    expect(screen.queryByTestId("pack-preview")).toBeNull();
    const { style } = screen.getByTestId("pack-strip");
    // Which look it is, as the whole one says: by itself it could be either.
    within(screen.getByTestId("pack-strip")).getByText("Dark");
    expect(["--font-sans", "--font-heading", "--text-size"].map((v) => style.getPropertyValue(v))).toEqual(["var(--font-righteous)", "var(--font-lora)", "1.15"]);
  });

  it("takes what the theme leaves out from the site, as a visitor's page does", () => {
    const site = { font: "lora", headingFont: "playfair", headingFontLight: "oswald" } as const;
    expect(shown({}, site)).toEqual(["lora", "playfair"]);
    expect(shown({ font: "inter" }, site)).toEqual(["inter", "playfair"]);
    expect(shown({ font: "inter" }, site, { mode: "light" })).toEqual(["inter", "oswald"]);
    expect(shown({ headingFont: "bebas" }, site)).toEqual(["lora", "bebas"]);
  });

  // #1289: the site's fonts are its default theme's here, and its own the
  // shipped one: a theme without fonts is worn, and shown, in that.
  it("takes what the theme leaves out from the site's own, not from its default theme", () => {
    const site = { font: "lora", headingFont: "playfair", own: { font: "jakarta", fontLight: "outfit" } } as const;
    expect(shown({}, site)).toEqual(["jakarta", "jakarta"]);
    expect(shown({}, site, { mode: "light" })).toEqual(["outfit", "outfit"]);
    expect(shown({ headingFont: "bebas" }, site)).toEqual(["jakarta", "bebas"]);
  });

  // #1265: a theme has light mode's fonts of its own.
  it("is in the light look's fonts where the theme has them, else its dark ones", () => {
    const fonts = { font: "inter", fontLight: "lora", headingFont: "playfair", headingFontLight: "oswald" } as const;
    expect(shown(fonts)).toEqual(["inter", "playfair"]);
    expect(shown(fonts, {}, { mode: "light" })).toEqual(["lora", "oswald"]);
    expect(shown({ font: "inter", headingFont: "playfair" }, { fontLight: "rubik" }, { mode: "light" })).toEqual(["inter", "playfair"]);
  });

  // #824: and is set the way the theme sets its type, whatever the page is.
  it("is set in the theme's type settings, the site's where it has none, and never the page's", () => {
    const type = (pack: Partial<ThemePack>, site: Partial<DefaultTheme> = {}, props: { mode?: "dark" | "light" } = {}) => {
      const { unmount } = render(
        <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={{ ...theme, ...site }}>
          <PackPreview pack={{ ...THEME_PACKS[0], ...pack }} mode={props.mode ?? "dark"} />
        </PrefsProvider>
      );
      const el = screen.getByTestId("pack-preview");
      const out = {
        scoped: el.classList.contains("type-scope"),
        size: el.style.getPropertyValue("--text-size"),
        weight: el.style.getPropertyValue("--heading-weight"),
        numbers: el.getAttribute("data-numbers"),
        spacing: el.getAttribute("data-heading-spacing"),
      };
      unmount();
      return out;
    };
    // None: each token is said, so the page's own doesn't reach inside.
    expect(type({})).toEqual({ scoped: true, size: "1", weight: "initial", numbers: null, spacing: null });
    expect(type({ typography: { textSize: "large", headingWeight: "bold", headingSpacing: "wide", numberFont: "jetbrains" } })).toEqual({
      scoped: true,
      size: "1.15",
      weight: "700",
      numbers: "jetbrains",
      spacing: "wide",
    });
    // Light's own, else dark's.
    const both = { typography: { textSize: "large" }, typographyLight: { textSize: "small" } } as const;
    expect(type(both, {}, { mode: "light" }).size).toBe("0.9");
    expect(type({ typography: { textSize: "large" } }, {}, { mode: "light" }).size).toBe("1.15");
    // The site's under a theme without any.
    expect(type({}, { typography: { textSize: "small" } }).size).toBe("0.9");
    // And not the admin's own.
    localStorage.setItem("ctrlcenter:typography", JSON.stringify({ dark: { textSize: "large" }, light: null }));
    expect(type({}).size).toBe("1");
    localStorage.clear();
  });

  it("isn't in the fonts of the admin looking at it", () => {
    localStorage.setItem("ctrlcenter:font", JSON.stringify({ dark: "fredoka", light: null }));
    localStorage.setItem("ctrlcenter:heading", JSON.stringify({ dark: "bebas", light: null }));
    expect(shown({}, { font: "lora" })).toEqual(["lora", "lora"]);
    localStorage.clear();
  });

  // #1480: one that loads was never seen there.
  it("has the theme's wallpaper behind its scene, and light mode dark's until it has its own", () => {
    const linen = { src: "/backgrounds/linen.svg", blur: 4, dim: 20, fit: "tile" } as const;
    const sky = { src: "https://img.example/sky.jpg", blur: 0, dim: 0, fit: "cover" } as const;
    const layer = (wall: Partial<ThemePack>, mode: "dark" | "light") => {
      const { unmount } = render(
        <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={theme}>
          <PackPreview pack={{ ...THEME_PACKS[0], wallpaper: undefined, wallpaperLight: undefined, ...wall }} mode={mode} />
          <PackPreview pack={{ ...THEME_PACKS[0], wallpaper: undefined, wallpaperLight: undefined, ...wall }} mode={mode} strip />
        </PrefsProvider>
      );
      const [whole, strip] = ["pack-preview", "pack-strip"].map((id) => {
        const el = screen.getByTestId(id);
        return el.querySelector(".wallpaper-layer.in-picture") ? ["--wallpaper-image", "--wallpaper-blur", "--wallpaper-dim"].map((v) => el.style.getPropertyValue(v)).join(" ") : null;
      });
      unmount();
      expect(strip).toBe(whole);
      return whole;
    };
    expect(layer({}, "dark")).toBeNull();
    expect(layer({ wallpaper: linen }, "dark")).toBe('url("/backgrounds/linen.svg") 4px 0.2');
    expect(layer({ wallpaper: linen }, "light")).toBe('url("/backgrounds/linen.svg") 4px 0.2');
    expect(layer({ wallpaper: linen, wallpaperLight: sky }, "light")).toBe('url("https://img.example/sky.jpg") 0px 0');
    expect(layer({ wallpaperLight: sky }, "dark")).toBeNull();
  });
});
