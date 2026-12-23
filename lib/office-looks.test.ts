import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fontById } from "./fonts";
import { themePaint } from "./theme-paint";
import {
  BASE_THEMES,
  DEFAULT_SEMANTIC,
  DEFAULT_THEME_NAME,
  SCENES,
  THEME_PACKS,
  colorSetsEqual,
  type DesignId,
} from "./theme";

const { contrast, hexToRgb, inkLift } = themePaint;
const MODES = ["dark", "light"] as const;

// The three looks made for an office (#826): Ledger, Letterhead, Envelope.
const NAMES = ["Ledger", "Letterhead", "Envelope"];
const office = THEME_PACKS.filter((p) => NAMES.includes(p.name));

const css = fs.readFileSync(path.join(process.cwd(), "app", "globals.css"), "utf8");

// A design's card as the stylesheet draws it: how much of the text's color
// its fill mixes into the page's, at rest, when the fill is opaque (it ends
// in the page's color, not in `transparent`), and whether it blurs.
function card(design: DesignId): { fill: number | null; blur: string | undefined } {
  const block = new RegExp(`^\\.design-${design} \\{([^}]*)\\}`, "m").exec(css)?.[1] ?? "";
  const fill = /--surface-bg: color-mix\(in srgb, var\(--fg\) (\d+)%, var\(--background\)\);/.exec(block);
  return { fill: fill ? Number(fill[1]) / 100 : null, blur: /--surface-blur: ([^;]+);/.exec(block)?.[1] };
}

// `fg` over `bg` at `alpha`, as a card's fill and quiet text are painted.
const over = (bg: string, fg: string, alpha: number) => {
  const [a, b] = [hexToRgb(bg)!, hexToRgb(fg)!];
  return "#" + a.map((v, i) => Math.round(v * (1 - alpha) + b[i] * alpha).toString(16).padStart(2, "0")).join("");
};

describe("the office looks (#826)", () => {
  it("are three, after every other theme, and none is the default", () => {
    expect(THEME_PACKS.slice(-NAMES.length).map((p) => p.name)).toEqual(NAMES);
    expect(THEME_PACKS[0].name).toBe(DEFAULT_THEME_NAME);
    expect(NAMES).not.toContain(DEFAULT_THEME_NAME);
  });

  it("each wears a muted palette, and no two the same one", () => {
    const palettes = office.map((p) => BASE_THEMES.find((b) => MODES.every((m) => colorSetsEqual(b[m], p[m]))));
    expect(palettes.map((b) => b?.group)).toEqual(NAMES.map(() => "muted"));
    expect(new Set(palettes.map((b) => b?.name)).size).toBe(NAMES.length);
  });

  it("each has a solid card, not glass: an opaque fill and no blur, the same in both modes", () => {
    for (const p of office) {
      const { fill, blur } = card(p.design);
      expect(fill, `${p.name}'s ${p.design} card is filled over the page's color`).toBeGreaterThan(0);
      expect(blur, p.name).toBe("0px");
      // No light design of its own, in the look or in the stylesheet.
      expect(p.designLight, p.name).toBeUndefined();
      expect(css, p.name).not.toContain(`.theme-light.design-${p.design}`);
    }
  });

  it("each sits on a still sheet, a different one, with no wallpaper", () => {
    for (const p of office) {
      expect(SCENES.find((s) => s.id === p.scene)?.still, `${p.name}'s ${p.scene}`).toBe(true);
      expect(p.sceneLight ?? p.wallpaper ?? p.wallpaperLight, p.name).toBeUndefined();
    }
    expect(new Set(office.map((p) => p.scene)).size).toBe(NAMES.length);
  });

  it("each is set in a plain face whose figures keep their width, with headings in a sans or a serif", () => {
    for (const p of office) {
      expect(p.font, p.name).toBeDefined();
      const text = fontById(p.font!);
      expect([text.group, text.tabular], `${p.name}'s ${text.name}`).toEqual(["sans", true]);
      if (p.headingFont) expect(["sans", "serif"], p.name).toContain(fontById(p.headingFont).group);
    }
  });

  // What the tile in a picker draws is the design over the scene in the
  // theme's colors (ThemeTile), so a theme that changed its card with a tune
  // would be offered as something it isn't.
  it("carries no tune and no status colors of its own, so its tile shows the card it gives", () => {
    for (const p of office) expect(p.tune ?? p.status ?? p.statusLight, p.name).toBeUndefined();
  });

  // axe can't judge text on a card, whose fill is a layer of gradients, so
  // the smoke's theme matrix passes whatever a card's text measures (#1273).
  // Worked out here instead, on the card each look draws: Paper's heavier
  // fill left the quiet text at 4.5:1 with nothing to spare and took
  // "Under maintenance" and "Down for…" under it, which is why none of the
  // three is on it.
  it("holds 4.5:1 on its card for the quiet text, the accent and a board's status words, in both modes", () => {
    const under: string[] = [];
    for (const p of office) {
      const fill = card(p.design).fill!;
      for (const mode of MODES) {
        const { background, foreground, accentFrom } = p[mode];
        const surface = over(background, foreground, fill);
        // text-ink-40, the faintest text in use, as lib/palettes.test.ts works it out.
        const alpha = 1 - 0.6 * (1 - inkLift(background, foreground, mode === "dark"));
        const words: Record<string, string> = {
          "quiet text": over(surface, foreground, alpha),
          accent: accentFrom,
          // The words a board shows in a status color (StatusWidget, ApiWidget).
          down: DEFAULT_SEMANTIC[mode].down,
          warning: DEFAULT_SEMANTIC[mode].warning,
          info: DEFAULT_SEMANTIC[mode].info,
        };
        for (const [what, color] of Object.entries(words)) {
          const c = contrast(surface, color);
          if (!(c >= 4.5)) under.push(`${p.name} ${mode}, ${what}: ${c.toFixed(2)}`);
        }
      }
    }
    expect(under).toEqual([]);
  });
});
