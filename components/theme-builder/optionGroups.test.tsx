import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { PrefsProvider, type DefaultTheme } from "@/components/PrefsProvider";
import { BASE_THEMES, BUNDLED_BACKGROUNDS, DESIGN_ROWS, DESIGNS, PALETTE_ROWS, THEME_PACKS } from "@/lib/theme";
import { FONTS, FONT_ROWS } from "@/lib/fonts";
import { THEMES_KEY } from "@/lib/prefs";
import { useThemeDraft, type ThemeDraft } from "./useThemeDraft";
import { SCENE_ROWS } from "./sceneFamilies";
import ColorsTab from "./ColorsTab";
import DesignTab from "./DesignTab";
import FontTab from "./FontTab";
import SceneTab from "./SceneTab";
import ThemeBuilder from "../ThemeBuilder";
import { OptionCard, OptionGrid } from "./OptionCard";

vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {} }),
}));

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
  return children(useThemeDraft(undefined, THEME_PACKS));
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
  // #834: 26 designs, in a named group for each kind inside the one group.
  it("names the design tiles by the line introducing them, and each kind by its name", () => {
    renderTab((d) => <DesignTab d={d} />);
    const group = screen.getByRole("group", {
      name: "How cards & panels are drawn — the surface style of your dark theme.",
    });
    expect(tiles(group)).toHaveLength(DESIGNS.length);
    expect(within(group).getByRole("button", { name: /^Glass/ })).toBeTruthy();
    for (const row of DESIGN_ROWS) {
      const kind = within(group).getByRole("group", { name: row.name });
      expect(tiles(kind).map((b) => b.textContent)).toEqual(row.designs.map((d) => expect.stringContaining(d.name + d.description)));
    }
  });

  // #823: one picker for the text and the headings, its tiles in a group
  // for each kind of face inside the one that names what they set.
  it("names the font tiles by what they set, and each kind of face by its name", async () => {
    const user = userEvent.setup();
    renderTab((d) => <FontTab d={d} />);
    const text = screen.getByRole("group", { name: "Fonts for the text" });
    expect(tiles(text)).toHaveLength(FONTS.length);
    for (const row of FONT_ROWS) expect(tiles(within(text).getByRole("group", { name: row.name }))).toHaveLength(row.fonts.length);
    await user.click(within(screen.getByRole("group", { name: "Which font to set" })).getByRole("button", { name: /^Headings/ }));
    const headings = screen.getByRole("group", { name: "Fonts for the headings" });
    expect(tiles(headings)).toHaveLength(FONTS.length + 1);
    expect(within(headings).getByRole("button", { name: /^Same as the text/ })).toBeTruthy();
  });

  // #835: 36 palettes, in a named group for each kind inside the one group.
  it("names the palette tiles by their heading, and each kind by its name", () => {
    renderTab((d) => <ColorsTab d={d} />);
    const group = screen.getByRole("group", { name: "Palettes" });
    expect(tiles(group)).toHaveLength(BASE_THEMES.length);
    for (const row of PALETTE_ROWS) {
      const kind = within(group).getByRole("group", { name: row.name });
      expect(tiles(kind).map((b) => b.title)).toEqual(row.palettes.map((p) => p.name));
    }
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

describe("the scene in use", () => {
  const inUse = () => screen.getByRole("group", { name: "The scene in use" });

  // #1287: the button went with the scene, and the keyboard's place with it.
  it("keeps the keyboard's place when it's turned off or put back as it was", async () => {
    const user = userEvent.setup();
    renderTab((d) => <SceneTab d={d} />);
    expect(within(inUse()).queryByRole("button", { name: "Reset to the scene" })).toBeNull();
    fireEvent.change(within(inUse()).getByLabelText("Intensity"), { target: { value: "50" } });
    await user.click(within(inUse()).getByRole("button", { name: "Reset to the scene" }));
    expect((within(inUse()).getByLabelText("Intensity") as HTMLInputElement).value).toBe("100");
    expect(document.activeElement).toBe(inUse());
    await user.click(within(inUse()).getByRole("button", { name: "Turn the scene off" }));
    expect(document.activeElement).toBe(inUse());
    within(inUse()).getByText("Off");
  });

  // #1287: a palette is for both looks, and nothing said a scene isn't.
  it("says it's for one look, and what the other has", async () => {
    const user = userEvent.setup();
    renderTab((d) => (
      <>
        <button type="button" onClick={() => d.setScene("none", "light")}>
          none in light
        </button>
        <SceneTab d={d} />
      </>
    ));
    const pick = () => screen.getByText(/^Every scene takes your palette's colors/).textContent;
    expect(pick()).toMatch(/One picked here is for your dark theme alone: your light one has Aurora too\.$/);
    await user.click(screen.getByRole("button", { name: /^Vellum/ }));
    expect(pick()).toMatch(/your light one has Aurora\.$/);
    await user.click(screen.getByRole("button", { name: "none in light" }));
    expect(pick()).toMatch(/your light one has none\.$/);
  });

  // #1371: Palette has a theme's own colors first, and nothing marked its own
  // scene.
  it("says which scene the theme came with, once it's another", async () => {
    const user = userEvent.setup();
    const mariana = THEME_PACKS.find((p) => p.name === "Mariana")!;
    renderTab((d) => (
      <>
        <button type="button" onClick={() => d.applyPack(mariana, "dark")}>
          put Mariana on
        </button>
        <SceneTab d={d} />
      </>
    ));
    const pick = () => screen.getByText(/^Every scene takes your palette's colors/).textContent;
    await user.click(screen.getByRole("button", { name: "put Mariana on" }));
    expect(pick()).not.toMatch(/came with/);
    await user.click(screen.getByRole("button", { name: /^Vellum/ }));
    expect(pick()).toMatch(/ Mariana came with Abyss\.$/);
    await user.click(screen.getByRole("button", { name: /^Abyss/ }));
    expect(pick()).not.toMatch(/came with/);
  });

  // #1335: nothing said why it was gone.
  it("says when the design hides it", async () => {
    const user = userEvent.setup();
    renderTab((d) => (
      <>
        <DesignTab d={d} />
        <SceneTab d={d} />
      </>
    ));
    expect(screen.queryByText(/design hides it/)).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Flat/ }));
    within(inUse()).getByText("The Flat design hides it. Scene glow past 100%, on the Tune tab, shows it.");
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

  it("keeps the palettes one stop across their groups, on the one worn (#835)", async () => {
    const user = userEvent.setup();
    renderTab((d) => <ColorsTab d={d} />);
    const all = tiles(screen.getByRole("group", { name: "Palettes" }));
    expect(all.filter((b) => b.tabIndex === 0)).toEqual([all[0]]);
    // From the last of the first group to the first of the next.
    const end = PALETTE_ROWS[0].palettes.length - 1;
    all[end].focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(all[end + 1]);
    expect(all[end + 1].getAttribute("aria-pressed")).toBe("false");
    await user.keyboard("{Enter}");
    expect(all.filter((b) => b.getAttribute("aria-pressed") === "true")).toEqual([all[end + 1]]);
    expect(all.filter((b) => b.tabIndex === 0)).toEqual([all[end + 1]]);
  });

  // The try-out of #835: at full strength the scene's glow made fog of black
  // and white.
  it("turns the scene down for a high contrast palette, and back for the next", async () => {
    const user = userEvent.setup();
    localStorage.clear();
    let draft: ThemeDraft | null = null;
    renderTab((d) => {
      draft = d;
      return <ColorsTab d={d} />;
    });
    const press = (name: string) => user.click(screen.getByRole("button", { name }));
    const fx = () => (["dark", "light"] as const).map((m) => draft!.sceneFxFor(m)?.intensity ?? 100);
    await press("Ink");
    expect(fx()).toEqual([30, 30]);
    await press("Beacon");
    expect(fx()).toEqual([30, 30]);
    await press("Navy");
    expect(fx()).toEqual([100, 100]);
    // One already lower stays, and one set since is yours.
    act(() => draft!.setSceneFx({ intensity: 10, motion: "calm" }, "dark"));
    await press("Ink");
    expect(fx()).toEqual([10, 30]);
    act(() => draft!.setSceneFx({ intensity: 60, motion: "normal" }, "light"));
    await press("Sage");
    expect(fx()).toEqual([10, 60]);
    expect(draft!.sceneFxFor("dark")?.motion).toBe("calm");
  });

  // A still sheet is as faint as the text over it needs already, and at 30%
  // it was gone, with nothing to say why (#836).
  it("leaves a still sheet its strength under a high contrast palette", async () => {
    const user = userEvent.setup();
    localStorage.clear();
    let draft: ThemeDraft | null = null;
    renderTab((d) => {
      draft = d;
      return <ColorsTab d={d} />;
    });
    const press = (name: string) => user.click(screen.getByRole("button", { name }));
    const fx = () => (["dark", "light"] as const).map((m) => draft!.sceneFxFor(m)?.intensity ?? 100);
    act(() => draft!.setScene("graph", "dark"));
    await press("Ink");
    expect(fx()).toEqual([100, 30]);
    // Chosen under it, a sheet has its strength back; any other is turned down.
    act(() => draft!.setScene("vellum", "light"));
    expect(fx()).toEqual([100, 100]);
    act(() => draft!.setScene("noise", "light"));
    expect(fx()).toEqual([100, 100]);
    act(() => draft!.setScene("aurora", "dark"));
    expect(fx()).toEqual([30, 100]);
    // One set by hand is left alone.
    act(() => draft!.setSceneFx({ intensity: 60, motion: "normal" }, "dark"));
    act(() => draft!.setScene("wash", "dark"));
    expect(fx()).toEqual([60, 100]);
    await press("Navy");
    expect(fx()).toEqual([60, 100]);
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
