import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { PrefsProvider, type DefaultTheme } from "@/components/PrefsProvider";
import { BASE_THEMES, BUNDLED_BACKGROUNDS, DESIGNS, THEME_PACKS } from "@/lib/theme";
import { FONTS } from "@/lib/fonts";
import { THEMES_KEY } from "@/lib/prefs";
import { useThemeDraft, type ThemeDraft } from "./useThemeDraft";
import { SCENE_ROWS } from "./sceneFamilies";
import ColorsTab from "./ColorsTab";
import DesignTab from "./DesignTab";
import FontTab from "./FontTab";
import SceneTab from "./SceneTab";
import ThemeBuilder from "../ThemeBuilder";
import { OptionCard, OptionGrid } from "./OptionCard";

// Every grid of option tiles is a named group (#350), so a screen reader
// hears the heading that names the set before its buttons: the Scene tab's
// family rows and the wallpaper patterns set the pattern, and the design,
// font, palette and theme grids follow it.

const DEFAULT_THEME: DefaultTheme = {
  mode: "dark",
  design: "glass",
  scene: "aurora",
  font: "jakarta",
  accentFrom: "#a5f3fc",
  accentTo: "#4ade80",
};

// One saved theme, so the "Your themes" grid renders.
const SAVED = {
  id: "t1",
  name: "Lagoon",
  design: "flat",
  scene: "dots",
  font: "inter",
  dark: { background: "#000000", foreground: "#ffffff", accentFrom: "#a78bfa", accentTo: "#22d3ee" },
  light: { background: "#ffffff", foreground: "#000000", accentFrom: "#a78bfa", accentTo: "#22d3ee" },
};

function Tab({ children }: { children: (d: ThemeDraft) => ReactNode }) {
  return children(useThemeDraft());
}

function renderTab(tab: (d: ThemeDraft) => ReactNode) {
  return render(
    <PrefsProvider
      defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }}
      weatherEnabled={false}
      defaultTheme={DEFAULT_THEME}
    >
      <Tab>{tab}</Tab>
    </PrefsProvider>
  );
}

// The option tiles in a group: the buttons that carry a pressed state, as
// opposed to a tile's rename or delete buttons.
const tiles = (group: HTMLElement) =>
  within(group)
    .getAllByRole("button")
    .filter((b) => b.hasAttribute("aria-pressed"));

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(THEMES_KEY, JSON.stringify([SAVED]));
  document.documentElement.removeAttribute("style");
  document.documentElement.className = "";
  // jsdom has no matchMedia; "dark" mode never consults it, but the
  // provider's mount listener does.
  window.matchMedia = () =>
    ({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
});

describe("the theme builder's option grids are named groups (#350)", () => {
  it("names the design tiles by the line introducing them", () => {
    renderTab((d) => <DesignTab d={d} />);
    const group = screen.getByRole("group", {
      name: "How cards & panels are drawn — the surface style of your dark theme.",
    });
    expect(tiles(group)).toHaveLength(DESIGNS.length);
    expect(within(group).getByRole("button", { name: /^Glass/ })).toBeTruthy();
  });

  it("names the body font tiles by their intro and the heading font tiles by their heading", () => {
    renderTab((d) => <FontTab d={d} />);
    const body = screen.getByRole("group", { name: "The interface typeface of your dark theme." });
    expect(tiles(body)).toHaveLength(FONTS.length);
    const headings = screen.getByRole("group", { name: "Headings" });
    expect(tiles(headings)).toHaveLength(FONTS.length + 1);
    expect(within(headings).getByRole("button", { name: "Body font" })).toBeTruthy();
  });

  it("names the palette tiles by their heading", () => {
    renderTab((d) => <ColorsTab d={d} />);
    const group = screen.getByRole("group", { name: "Palettes" });
    expect(tiles(group)).toHaveLength(BASE_THEMES.length);
    expect(within(group).getByRole("button", { name: "Mono" })).toBeTruthy();
  });

  // #435: the color wells under Custom and Status colors weren't grouped.
  it("names the surface and status color wells by their headings", () => {
    renderTab((d) => <ColorsTab d={d} />);
    const surface = screen.getByRole("group", { name: "Surface — dark theme only" });
    expect(within(surface).getByLabelText("Background")).toBeTruthy();
    const status = screen.getByRole("group", { name: "Status colors — dark theme only" });
    expect(within(status).getAllByLabelText(/ color$/)).toHaveLength(4);
  });

  it("names the site's themes and yours by their headings (#639)", () => {
    renderTab(() => <ThemeBuilder packs={THEME_PACKS} />);
    const packs = screen.getByRole("group", { name: "The site's themes" });
    expect(tiles(packs)).toHaveLength(THEME_PACKS.length);
    expect(within(packs).getByRole("button", { name: /^Mariana/ })).toBeTruthy();
    const saved = screen.getByRole("group", { name: "Your themes" });
    expect(tiles(saved)).toHaveLength(1);
    expect(within(saved).getByRole("button", { name: /^Lagoon/ })).toBeTruthy();
  });

  it("names each scene family row and the wallpaper patterns", () => {
    renderTab((d) => <SceneTab d={d} />);
    for (const row of SCENE_ROWS) {
      expect(tiles(screen.getByRole("group", { name: row.name }))).toHaveLength(row.scenes.length);
    }
    const patterns = screen.getByRole("group", { name: "Pattern" });
    expect(tiles(patterns)).toHaveLength(BUNDLED_BACKGROUNDS.length + 1);
    expect(within(patterns).getByRole("button", { name: /^None/ })).toBeTruthy();
  });
});

// #795: each tile was a Tab stop of its own, and the arrows did nothing.
describe("an option grid is one Tab stop, with the arrows inside it", () => {
  it("puts the stop on the chosen tile and moves with the arrows", async () => {
    const user = userEvent.setup();
    renderTab((d) => <DesignTab d={d} />);
    const group = screen.getByRole("group", {
      name: "How cards & panels are drawn — the surface style of your dark theme.",
    });
    const all = tiles(group);
    const chosen = all.find((b) => b.getAttribute("aria-pressed") === "true")!;
    expect(all.filter((b) => b.tabIndex === 0)).toEqual([chosen]);
    expect(document.getElementById(group.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Arrow keys move between them."
    );
    chosen.focus();
    const at = all.indexOf(chosen);
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(all[at + 1]);
    expect(all[at + 1].tabIndex).toBe(0);
    expect(chosen.tabIndex).toBe(-1);
    // Moving doesn't choose: Enter does.
    expect(all[at + 1].getAttribute("aria-pressed")).toBe("false");
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(all[all.length - 1]);
    // A grid stops at its end rather than going round.
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(all[all.length - 1]);
    await user.keyboard("{Enter}");
    expect(all[all.length - 1].getAttribute("aria-pressed")).toBe("true");
  });

  it("goes up and down by the rows on screen", async () => {
    const user = userEvent.setup();
    render(
      <>
        <span id="grid-name">Six</span>
        <OptionGrid labelledBy="grid-name">
          {["a", "b", "c", "d", "e", "f"].map((n) => (
            <OptionCard key={n} name={n} onClick={() => {}}>
              <span />
            </OptionCard>
          ))}
        </OptionGrid>
      </>
    );
    // Three across: a b c over d e f, 100px squares. Actions rather than
    // choices, as palettes are: no pressed state.
    const all = within(screen.getByRole("group", { name: "Six" })).getAllByRole("button");
    all.forEach((b, i) => {
      const left = (i % 3) * 110;
      const top = Math.floor(i / 3) * 110;
      b.getBoundingClientRect = () => ({ left, top, width: 100, height: 100, right: left + 100, bottom: top + 100, x: left, y: top, toJSON() {} });
    });
    all[1].focus();
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(all[4]);
    // Nothing below the last row.
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(all[4]);
    await user.keyboard("{ArrowLeft}{ArrowUp}");
    expect(document.activeElement).toBe(all[0]);
  });

  it("leaves a theme's editor open in the gallery to its own grids", async () => {
    const user = userEvent.setup();
    renderTab(() => <ThemeBuilder packs={THEME_PACKS} />);
    const packs = () => screen.getByRole("group", { name: "The site's themes" });
    await user.click(within(packs()).getByRole("button", { name: /^Mariana/ }));
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const editor = screen.getByRole("region", { name: "Editing Mariana" });
    await user.click(within(editor).getByRole("tab", { name: "Scene" }));
    // The gallery keeps one stop among its own tiles, the editor's aside.
    const own = tiles(packs()).filter((b) => !editor.contains(b));
    expect(own).toHaveLength(THEME_PACKS.length);
    expect(own.filter((b) => b.tabIndex === 0)).toEqual([within(packs()).getByRole("button", { name: /^Mariana/ })]);
    // An arrow in one of the editor's grids moves there, and only there.
    const row = within(editor).getByRole("group", { name: SCENE_ROWS[0].name });
    const scenes = tiles(row);
    scenes[0].focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(scenes[1]);
    expect(own.filter((b) => b.tabIndex === 0)).toHaveLength(1);
  });
});
