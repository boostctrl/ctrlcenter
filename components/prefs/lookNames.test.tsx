import { describe, it, expect, beforeEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { PrefsProvider, useLookPrefs, type DefaultTheme } from "@/components/PrefsProvider";
import { ACTIVE_THEME_KEY, THEMES_KEY, loadActiveTheme, sanitizeModeColors } from "@/lib/prefs";
import type { ThemePack } from "@/lib/theme";

// #1051: a look made from a saved theme that only this browser keeps (more
// themes than an account holds, #1023) reached other devices as colors
// alone, "Your own colors". The look now carries the theme's name, beside
// the colors, and forgets it once that mode's look is changed by hand.

const DEFAULT_THEME: DefaultTheme = { mode: "dark", design: "glass", scene: "aurora", font: "jakarta", accentFrom: "#a5f3fc", accentTo: "#4ade80" };
const colors = {
  dark: { background: "#171512", foreground: "#ebe5d8", accentFrom: "#e8b04b", accentTo: "#d9674f" },
  light: { background: "#f4efe4", foreground: "#2a2521", accentFrom: "#b7791f", accentTo: "#b4473a" },
};
const HARBOR = { id: "t1", name: "Harbor", ...colors, design: "glass", scene: "aurora", font: "inter", designLight: "flat", sceneLight: "none", fontLight: "inter" };
const PLAIN: ThemePack = { name: "Plain", design: "flat", scene: "none", ...colors };

const names = () => JSON.parse(screen.getByTestId("names").textContent ?? "null");
function Picker() {
  const look = useLookPrefs();
  return (
    <>
      <output data-testid="names">{JSON.stringify(look.lookNames)}</output>
      <button onClick={() => look.applyNamedTheme("t1")}>harbor</button>
      <button onClick={() => look.setDesign("sketch", "dark")}>sketch</button>
      <button onClick={() => look.applyPack(PLAIN, "light")}>plain</button>
      <button onClick={() => look.setBaseColors("#000000", "#ffffff", true)}>base</button>
      <button onClick={() => look.setAccentOverride({ from: "#ff0000", to: "#00ff00" }, "dark")}>accent</button>
      <button onClick={() => look.renameNamedTheme("t1", "Harbour")}>rename</button>
      <button onClick={() => look.deleteNamedTheme("t1")}>delete</button>
    </>
  );
}
const stored = () => JSON.parse(localStorage.getItem(ACTIVE_THEME_KEY) ?? "null");
const mount = () =>
  render(
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
      <Picker />
    </PrefsProvider>
  );

beforeEach(() => {
  localStorage.clear();
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
  localStorage.setItem(THEMES_KEY, JSON.stringify([HARBOR]));
});

describe("a look carrying its theme's name (#1051)", () => {
  it("keeps the name with the colors, where an older version reads the colors alone", () => {
    mount();
    act(() => screen.getByText("harbor").click());
    expect(stored()).toEqual({ ...colors, names: { dark: "Harbor", light: "Harbor" } });
    expect(names()).toEqual({ dark: "Harbor", light: "Harbor" });
    // What 3.7.0 and the page-load paint read of it: the colors.
    expect(sanitizeModeColors(stored())).toEqual(colors);
    expect(loadActiveTheme()).toEqual(colors);
  });

  it("forgets a mode's name once that mode's look is changed, and keeps the other's", () => {
    mount();
    act(() => screen.getByText("harbor").click());
    act(() => screen.getByText("sketch").click());
    expect(stored().names).toEqual({ light: "Harbor" });
    act(() => screen.getByText("plain").click());
    expect(stored().names).toBeUndefined();
    act(() => screen.getByText("harbor").click());
    act(() => screen.getByText("base").click());
    expect(stored().names).toEqual({ light: "Harbor" });
    expect(names()).toEqual({ light: "Harbor" });
  });

  it("reads the name a look arrived with", () => {
    localStorage.setItem(THEMES_KEY, "[]");
    localStorage.setItem(ACTIVE_THEME_KEY, JSON.stringify({ ...colors, names: { dark: "Harbor" } }));
    mount();
    expect(names()).toEqual({ dark: "Harbor" });
  });
});

describe("the look's name following its theme (#1051)", () => {
  it("forgets a mode's name when its accent is changed by hand", () => {
    mount();
    act(() => screen.getByText("harbor").click());
    act(() => screen.getByText("accent").click());
    expect(names()).toEqual({ light: "Harbor" });
    expect(stored().names).toEqual({ light: "Harbor" });
  });

  it("follows the theme when it's renamed here, and forgets it when it's deleted", () => {
    mount();
    act(() => screen.getByText("harbor").click());
    act(() => screen.getByText("rename").click());
    expect(names()).toEqual({ dark: "Harbour", light: "Harbour" });
    expect(stored().names).toEqual({ dark: "Harbour", light: "Harbour" });
    act(() => screen.getByText("delete").click());
    expect(names()).toEqual({});
    expect(stored()).toEqual(colors);
  });
});
