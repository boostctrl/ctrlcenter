import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { DESIGNS, THEME_PACKS, packBefore, type DesignId } from "@/lib/theme";
import { ThemeTile } from "./ThemeTile";

// A picture of a design wears it as a class, on a page in any other. What
// its design leaves to the defaults came from the page's (#1299): Glass
// leaves everything, so under a design with a band across its cards Default
// and Mariana had the band.
const css = readFileSync("app/globals.css", "utf8");
const set = (selector: string) => {
  const at = css.indexOf(`\n${selector} {\n`);
  expect(at, selector).toBeGreaterThan(-1);
  return { at, tokens: new Set([...css.slice(at, css.indexOf("\n}", at)).matchAll(/^ {2}(--[a-z-]+):/gm)].map((m) => m[1])) };
};

describe("a picture of a design", () => {
  it("starts from the defaults for everything any design sets, and its design comes after them", () => {
    const base = set(":root,\n.design-preview,\n.card-look");
    for (const { id } of DESIGNS) {
      if (id === "glass") continue;
      const own = set(`.design-${id},\n.design-${id} .card-look`);
      expect(own.at, id).toBeGreaterThan(base.at);
      expect([...own.tokens].filter((t) => !base.tokens.has(t)), id).toEqual([]);
    }
  });

  it("is marked as one on a theme's tile", () => {
    const pack = THEME_PACKS[0];
    const { container } = render(<ThemeTile design={pack.design} scene={pack.scene} colors={pack.dark} mode="dark" />);
    expect(container.querySelector(".glass-card")!.parentElement!.classList).toContain("design-preview");
  });

  // Halftone's dark tile was a light gray slab on a light page (#834): the
  // page's light mode reached into it.
  it("is dark on a light page when it's of a dark look", () => {
    const pack = THEME_PACKS[0];
    for (const mode of ["dark", "light"] as const) {
      const tile = render(<ThemeTile design="paper" scene={pack.scene} colors={pack[mode]} mode={mode} />).container.firstElementChild!;
      expect([...tile.classList].filter((c) => c.startsWith("theme-"))).toEqual([`theme-${mode}`]);
    }
    expect(readFileSync("components/theme-builder/PackPreview.tsx", "utf8")).toContain("`theme-${mode}`");
    const within = [...css.matchAll(/^\.theme-light \.design-([a-z]+)(.*),$/gm)];
    expect(within.length).toBeGreaterThan(12);
    for (const [line, , not] of within) expect(not, line).toBe(":not(:where(.theme-dark, .theme-dark *))");
    // With a dark page's own shadows and status colors.
    for (const token of ["shadow-tint", "status-up", "ink-lift"]) expect(css).toMatch(new RegExp(`\\n:root,\\n\\.theme-dark \\{[^}]*--${token}: `));
  });

  // On a page in Corners, Paper's lost its lines and Aero's its gloss to
  // marks that weren't theirs.
  it("keeps its own texture on a page in Corners", () => {
    expect(css).toContain(".design-corners .glass-card:not(:where(.design-preview:not(.design-corners) *)),");
    expect(css).not.toMatch(/\.design-corners \.glass-card \{/);
  });
});

// Without a border, each card was 2px shorter than before, and with that a
// board's cards changed places (the second try-out of #1381).
describe("a theme an update gave another card", () => {
  it("takes as much room for it as before", () => {
    const border = (d: DesignId) => new RegExp(`\\n\\.design-${d},\\n\\.design-${d} \\.card-look \\{[^}]*--surface-border-width: ([^;]+);`).exec(css)?.[1];
    const renewed = THEME_PACKS.filter((p) => packBefore(p));
    expect(renewed.map((p) => p.name).sort()).toEqual(["Bloom", "Halftone", "Observatory"]);
    for (const p of renewed) expect([p.name, border(p.design)]).toEqual([p.name, border(packBefore(p)!.design)]);
  });
});

// #1371: with a mouse, a whole page of settings changed its edge, and in some
// designs rose, as the pointer went into it.
it("leaves a panel still under the pointer: what's in it is pressed, not the panel", () => {
  const still = ':not(:where(.settings-card, [class*="[--surface-lift:0px]"]))';
  const hovers = css.match(/^ +(?:\.design-corners )?\.glass-card:hover.*/gm)!.map((s) => s.trim());
  expect(hovers.length).toBe(5);
  for (const s of hovers) expect(s, s).toContain(`.glass-card:hover${still}`);
  expect(readFileSync("components/admin/ui.tsx", "utf8")).toContain('className="settings-card glass-card p-5"');
});

// Poster's dots made a seam across the theme editor, and Corners' marks two
// ticks, under a strip that has more of the card below it.
it("draws a card's foot on a band only where the band is at its foot", () => {
  expect(css).toMatch(/\n {2}\.glass-card-solid:is\(\.within, \[data-held\]\)::after \{\n {4}content: none;/);
  expect(readFileSync("components/theme-builder/ThemeEditor.tsx", "utf8")).toContain('data-changed-bar\n          className="glass-card-solid within ');
  expect(readFileSync("components/account/SaveLine.tsx", "utf8")).toContain('el.toggleAttribute("data-held", entry.intersectionRatio < 0.95)');
});

// Poster's was a pixel from a wall screen's page dots, which sit in the middle
// of the gap under the cards.
it("says how far a solid edge reaches under a card, and keeps a wall screen's page dots clear of it", () => {
  for (const { id } of DESIGNS) {
    if (id === "glass") continue;
    const block = new RegExp(`\\n\\.design-${id},\\n\\.design-${id} \\.card-look \\{([^}]*)\\n\\}`).exec(css)![1];
    // A shadow with neither blur nor inset, down from the card's foot.
    const edge = /--surface-edge: ([^;]+);/.exec(block)?.[1] ?? "";
    // Poster's border counts for half past its own weight (#1371).
    const weight = String.raw`(?:var\(--tune-\w+\)|min\(var\(--tune-border\), \(1 \+ var\(--tune-border\)\) / 2\))`;
    const reach = [...edge.matchAll(new RegExp(String.raw`calc\(-?\d+px \* ${weight}\) (calc\(\d+px \* ${weight}\)) 0 `, "g"))].map((m) => m[1]);
    expect([id, /--surface-foot: ([^;]+);/.exec(block)?.[1]], id).toEqual([id, edge.includes("inset") ? undefined : reach.at(-1)]);
  }
  expect(readFileSync("components/ambient/turns.tsx", "utf8").match(/min\(var\(--surface-foot\),0\.5rem\)/g)).toHaveLength(2);
});
