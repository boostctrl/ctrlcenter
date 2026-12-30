import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { PrefsProvider, useLookPrefs, type DefaultTheme } from "@/components/PrefsProvider";
import { themePaint, type PaintDefaults, type PaintIds } from "@/lib/theme-paint";
import { DENSITY_IDS, DESIGN_IDS, SCENE_IDS, packKey, type ThemePack } from "@/lib/theme";
import { FONT_IDS } from "@/lib/fonts";

// #1289: while a theme with fonts and type settings is the site's default,
// every theme without its own was worn in that theme's, the plain Default
// included. It's worn in the site's own, which the layout sends along
// (`own`) where they aren't the ones the site has.

const colors = {
  dark: { background: "#171512", foreground: "#ebe5d8", accentFrom: "#e8b04b", accentTo: "#d9674f" },
  light: { background: "#f4efe4", foreground: "#2a2521", accentFrom: "#b7791f", accentTo: "#b4473a" },
};
const PLAIN: ThemePack = { name: "Plain", design: "flat", scene: "none", ...colors };
const FONTED: ThemePack = { name: "Fonted", design: "paper", scene: "none", font: "inter", headingFont: "playfair", typography: { headingCase: "normal" }, ...colors };
const COMPACT: ThemePack = { name: "Compact", design: "flat", scene: "none", density: "compact", ...colors };
// The site's default theme brought Lora, Poppins and Large; its own are the shipped ones.
const SITE: DefaultTheme = {
  mode: "dark",
  design: "glass",
  scene: "aurora",
  font: "lora",
  headingFont: "poppins",
  typography: { textSize: "large" },
  accentFrom: "#a5f3fc",
  accentTo: "#4ade80",
  own: { font: "jakarta" },
};
const IDS: PaintIds = { design: DESIGN_IDS, scene: SCENE_IDS, font: FONT_IDS, density: DENSITY_IDS };

function Look() {
  const { applyPack, setSceneFx, setDensity, densityFor, fontFor, headingFontFor, typographyFor } = useLookPrefs();
  return (
    <>
      <button onClick={() => applyPack(PLAIN, "dark")}>plain</button>
      <button onClick={() => applyPack(FONTED, "dark")}>fonted</button>
      <button onClick={() => setSceneFx(null, "dark")}>fx back</button>
      <button onClick={() => applyPack(COMPACT, "dark")}>wear compact</button>
      <button onClick={() => (setDensity("spacious", "dark"), setDensity("spacious", "light"))}>choose spacious</button>
      <output data-testid="density">{densityFor("dark")}</output>
      <output data-testid="look">{JSON.stringify([fontFor("dark"), headingFontFor("dark"), typographyFor("dark")])}</output>
    </>
  );
}
const show = (site: DefaultTheme, policy: "all" | "packs" = "all") =>
  render(
    <PrefsProvider
      defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }}
      weatherEnabled={false}
      defaultTheme={site}
      visitorTheming={policy}
      packs={[PLAIN, FONTED, COMPACT]}
    >
      <Look />
    </PrefsProvider>
  );
const look = () => JSON.parse(screen.getByTestId("look").textContent!);
const stored = (key: string) => JSON.parse(window.localStorage.getItem(`ctrlcenter:${key}`) ?? "null");
const script = (site: DefaultTheme, policy: string) =>
  themePaint.readStored(window.localStorage, { ...site, policy, packs: [PLAIN, FONTED, COMPACT].map((p) => ({ ...p, key: packKey(p) })) } as PaintDefaults, IDS, true);

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute("style");
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
});

describe("a theme without fonts or type settings of its own (#1289)", () => {
  // #824's third try-out: Bloom, picked while the site was plain, was worn
  // in the fonts of the theme the admin made the default a day later.
  it("stays in the site's own when another theme becomes the default after it was picked", () => {
    const plainSite: DefaultTheme = { mode: "dark", design: "glass", scene: "aurora", font: "jakarta", accentFrom: "#a5f3fc", accentTo: "#4ade80" };
    const first = show(plainSite);
    act(() => screen.getByText("plain").click());
    first.unmount();
    // Nothing of the site's was stored as the visitor's: it follows the site.
    expect([stored("font")?.dark ?? null, stored("heading")?.dark ?? null, stored("typography")?.dark ?? null]).toEqual([null, null, null]);
    show(SITE);
    expect(look()).toEqual(["jakarta", null, null]);
    expect(document.documentElement.style.getPropertyValue("--text-size")).toBe("");
    expect(script(SITE, "all")).toMatchObject({ font: "jakarta", headingFont: null, typography: null });
    // The site's own font changed is the one it's worn in.
    expect(script({ ...SITE, own: { font: "outfit", headingFont: "oswald" } }, "all")).toMatchObject({ font: "outfit", headingFont: "oswald", typography: null });
    // The other mode, where nothing was picked, has the default as it is.
    expect(themePaint.readStored(window.localStorage, { ...SITE, mode: "light", policy: "all" } as PaintDefaults, IDS, false)).toMatchObject({ font: "lora", headingFont: "poppins" });
  });

  it("stays in them when a palette that turned the scene down gives it back", () => {
    show(SITE);
    act(() => screen.getByText("plain").click());
    act(() => screen.getByText("fx back").click());
    expect(stored("scene-fx")?.dark ?? null).toBeNull();
    expect(look()).toEqual(["jakarta", null, null]);
    expect(script(SITE, "all")).toMatchObject({ font: "jakarta", headingFont: null, typography: null });
  });

  it("isn't what someone who only changed a color wears: they have the default, its fonts included", () => {
    window.localStorage.setItem("ctrlcenter:activeTheme", JSON.stringify(colors));
    window.localStorage.setItem("ctrlcenter:tune", JSON.stringify({ dark: { radius: 50 }, light: null }));
    show(SITE);
    expect(look()).toEqual(["lora", "poppins", { textSize: "large" }]);
    expect(script(SITE, "all")).toMatchObject({ font: "lora", headingFont: "poppins", typography: { textSize: "large" } });
  });

  it("is put on in the site's own, not in the ones the site's default theme brought", () => {
    show(SITE);
    expect(look()).toEqual(["lora", "poppins", { textSize: "large" }]);
    act(() => screen.getByText("plain").click());
    expect(look()).toEqual(["jakarta", null, null]);
    expect(document.documentElement.style.getPropertyValue("--text-size")).toBe("");
    // Left to the site, so it follows the site's own when those change.
    expect([stored("font"), stored("heading"), stored("typography")].map((v) => v?.dark ?? null)).toEqual([null, null, null]);
    // And the no-flash script paints the same from what was stored.
    expect(script(SITE, "all")).toMatchObject({ font: "jakarta", headingFont: null, typography: null });
    act(() => screen.getByText("fonted").click());
    expect(look()).toEqual(["inter", "playfair", { headingCase: "normal" }]);
  });

  it("stores nothing where the site's fonts and type are its own, so the choice follows the site", () => {
    show({ ...SITE, own: undefined });
    act(() => screen.getByText("plain").click());
    expect(look()).toEqual(["lora", "poppins", { textSize: "large" }]);
    expect([stored("font"), stored("heading"), stored("typography")]).toEqual([null, null, null]);
  });

  it("is worn in the site's own under \"Themes only\", by the page and by the no-flash script alike", () => {
    window.localStorage.setItem("ctrlcenter:pack", JSON.stringify({ dark: packKey(PLAIN), light: packKey(PLAIN) }));
    show(SITE, "packs");
    expect(look()).toEqual(["jakarta", null, null]);
    expect(script(SITE, "packs")).toMatchObject({ font: "jakarta", headingFont: null, typography: null });
  });
});

// #1371: moving visitors from Everything to Themes only took the site's theme
// they had on off, though it's one they could pick.
describe("a site's theme put on while everything could be changed", () => {
  it("stays on under \"Themes only\", as the site has it, by the page and by the no-flash script alike", () => {
    const first = show(SITE);
    act(() => screen.getByText("fonted").click());
    first.unmount();
    expect(stored("pack")).toBeNull();
    const second = show(SITE, "packs");
    expect(look()).toEqual(["inter", "playfair", { headingCase: "normal" }]);
    expect(script(SITE, "packs")).toMatchObject({ design: "paper", font: "inter", headingFont: "playfair" });
    // One picked there is the one from then on.
    act(() => screen.getByText("plain").click());
    second.unmount();
    show(SITE, "packs");
    expect(look()).toEqual(["jakarta", null, null]);
    expect(script(SITE, "packs")).toMatchObject({ design: "flat", font: "jakarta" });
  });
});

// #1297: a theme can set the density, and it leaves with the theme.
describe("a theme's density", () => {
  const density = () => screen.getByTestId("density").textContent;
  const painted = () => document.documentElement.style.getPropertyValue("--density");

  it("is worn with the theme, and the reader's own is back with one that has none", () => {
    show(SITE);
    act(() => screen.getByText("choose spacious").click());
    act(() => screen.getByText("wear compact").click());
    expect([density(), painted()]).toEqual(["compact", "0.85"]);
    expect(stored("density")).toEqual({ dark: "compact", light: "spacious", before: { dark: "spacious" } });
    expect(script(SITE, "all").density).toBe("compact");
    // Pressed twice, it's still theirs that waits.
    act(() => screen.getByText("wear compact").click());
    act(() => screen.getByText("plain").click());
    expect([density(), painted()]).toEqual(["spacious", "1.15"]);
    expect(stored("density")).toEqual({ dark: "spacious", light: "spacious" });
  });

  it("leaves the site's own for someone who never chose one", () => {
    show({ ...SITE, density: "compact", own: { font: "jakarta", density: "spacious" } });
    expect(density()).toBe("compact");
    act(() => screen.getByText("plain").click());
    // Not the density the site's default theme brought.
    expect(density()).toBe("spacious");
    act(() => screen.getByText("wear compact").click());
    expect(density()).toBe("compact");
    act(() => screen.getByText("plain").click());
    expect(density()).toBe("spacious");
    expect(stored("density")).toBeNull();
    expect(script({ ...SITE, density: "compact", own: { font: "jakarta", density: "spacious" } }, "all").density).toBe("spacious");
  });

  // #1371: what it went over was kept in the browser's storage alone.
  it("gives the reader's own back where the browser stores nothing", () => {
    show(SITE);
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    act(() => screen.getByText("choose spacious").click());
    act(() => screen.getByText("plain").click());
    expect([density(), painted()]).toEqual(["spacious", "1.15"]);
    act(() => screen.getByText("wear compact").click());
    expect([density(), painted()]).toEqual(["compact", "0.85"]);
    act(() => screen.getByText("plain").click());
    expect([density(), painted()]).toEqual(["spacious", "1.15"]);
    full.mockRestore();
  });

  it("gives way to one chosen by hand, which stays with the next theme that has none", () => {
    show(SITE);
    act(() => screen.getByText("wear compact").click());
    act(() => screen.getByText("choose spacious").click());
    expect(stored("density")).toEqual({ dark: "spacious", light: "spacious" });
    act(() => screen.getByText("plain").click());
    expect(density()).toBe("spacious");
  });

  it("is worn under \"Themes only\", by the page and by the no-flash script alike", () => {
    window.localStorage.setItem("ctrlcenter:density", JSON.stringify({ dark: "spacious", light: "spacious" }));
    window.localStorage.setItem("ctrlcenter:pack", JSON.stringify({ dark: packKey(COMPACT), light: null }));
    show(SITE, "packs");
    expect(density()).toBe("compact");
    expect(script(SITE, "packs").density).toBe("compact");
    // Their own isn't read under it, so without a theme's it's the site's.
    act(() => screen.getByText("plain").click());
    expect(density()).toBe("comfortable");
    expect(script(SITE, "packs").density).toBe("comfortable");
  });
});
