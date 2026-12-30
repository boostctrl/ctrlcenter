import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import {
  inlineThemeScript,
  makeThemePaint,
  themePaint,
  typeScope,
  type PaintDefaults,
  type PaintIds,
} from "./theme-paint";
import { BASE_THEMES, DEFAULT_SEMANTIC, DENSITY_IDS, DESIGN_IDS, SCENE_IDS, THEME_PACKS } from "./theme";
import { FONT_IDS } from "./fonts";
import { serializeForScript } from "./serialize";

const IDS: PaintIds = { design: DESIGN_IDS, scene: SCENE_IDS, font: FONT_IDS, density: DENSITY_IDS };

const DT: PaintDefaults = {
  mode: "system",
  design: "glass",
  scene: "aurora",
  font: "jakarta",
  accentFrom: "#a78bfa",
  accentTo: "#22d3ee",
};

// A localStorage stand-in.
function storage(entries: Record<string, unknown>) {
  const map = new Map(
    Object.entries(entries).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)])
  );
  return { getItem: (k: string) => map.get(k) ?? null };
}

// Every built-in look, per mode.
const LOOKS = [...BASE_THEMES, ...THEME_PACKS].flatMap((t) => [
  { name: `${t.name} dark`, dark: true, ...t.dark },
  { name: `${t.name} light`, dark: false, ...t.light },
]);

describe("makeThemePaint is self-contained", () => {
  it("evaluates from its own source with no outer references", () => {
    // The inline no-flash script embeds this source (#325): a reference to
    // anything outside the factory body would throw here, long before it
    // could fail silently inside the browser's try/catch.
    const isolated = new Function(`return (${makeThemePaint.toString()})();`)() as ReturnType<
      typeof makeThemePaint
    >;
    for (const look of LOOKS) {
      const input = {
        dark: look.dark,
        background: look.background,
        foreground: look.foreground,
        accentFrom: look.accentFrom,
        accentTo: look.accentTo,
        design: "cyber",
        scene: "grid",
        font: "inter",
      };
      expect(isolated.computePaint(input)).toEqual(themePaint.computePaint(input));
    const stored = storage({ "ctrlcenter:scene-fx": { dark: { motion: "calm" } }, "ctrlcenter:tune": { dark: { glow: 50 } } });
    expect(isolated.readStored(stored, DT, IDS, true)).toEqual(themePaint.readStored(stored, DT, IDS, true));
    }
  });

  it("applies from its own source too — the one path the browser runs (#349)", () => {
    // apply() is what the inline script calls last; a constant it reads from
    // outside the factory only fails there, so it runs here on a stub <html>.
    const isolated = new Function(`return (${makeThemePaint.toString()})();`)() as ReturnType<
      typeof makeThemePaint
    >;
    const classes = new Set<string>(["design-cyber", "scene-grid", "font-inter", "heading-lora"]);
    const vars = new Map<string, string>();
    const attrs = new Map<string, string>();
    const el = {
      classList: {
        toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)),
        add: (c: string) => classes.add(c),
        remove: (c: string) => classes.delete(c),
        forEach: (f: (c: string) => void) => [...classes].forEach(f),
      },
      style: { setProperty: (k: string, v: string) => vars.set(k, v), removeProperty: (k: string) => vars.delete(k) },
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
    } as unknown as HTMLElement;
    const input = isolated.readStored(storage({}), DT, IDS, true);
    isolated.apply(el, isolated.computePaint(input), IDS);
    // The defaults carry no class: every design/scene/font class came off.
    expect([...classes].sort()).toEqual([]);
    expect(vars.get("--accent-from")).toBe("#a78bfa");
    isolated.apply(el, isolated.computePaint({ ...input, dark: false, design: "cyber", scene: "grid", font: "inter", headingFont: "lora" }), IDS);
    expect([...classes].sort()).toEqual(["design-cyber", "font-inter", "heading-lora", "scene-grid", "theme-light"]);
    // Fonts the admin uploaded (#825), which no list here names: on, changed
    // for another, and off again, with nothing left behind.
    const wear = (font: string, headingFont: string | null) => isolated.apply(el, isolated.computePaint({ ...input, font, headingFont }), IDS);
    wear("upload0a1b2c3d", "uploadffffffff");
    expect([...classes].sort()).toEqual(["font-upload0a1b2c3d", "heading-uploadffffffff"]);
    wear("uploadffffffff", null);
    expect([...classes].sort()).toEqual(["font-uploadffffffff"]);
    wear("jakarta", "lora");
    expect([...classes].sort()).toEqual(["heading-lora"]);
    // And nothing that only starts like one.
    wear("upload0a1b2c3d x", "uploadthis");
    expect([...classes].sort()).toEqual([]);
  });

  it("takes an uploaded font from a browser's own choices and the site's (#825)", () => {
    const stored = storage({
      "ctrlcenter:font": JSON.stringify({ dark: "upload0a1b2c3d" }),
      "ctrlcenter:heading": JSON.stringify({ dark: "upload0a1b2c3d}" }),
      "ctrlcenter:typography": JSON.stringify({ dark: { numberFont: "upload0a1b2c3d" } }),
    });
    const input = themePaint.readStored(stored, { ...DT, headingFont: "uploadffffffff" }, IDS, true);
    expect(input).toMatchObject({ font: "upload0a1b2c3d", headingFont: "uploadffffffff", typography: { numberFont: "upload0a1b2c3d" } });
    expect(themePaint.computePaint(input).vars["--font-numbers"]).toBe("var(--font-upload0a1b2c3d-drawn)");
  });

  it("builds an inline script that is one statement, escaped for HTML", () => {
    const script = inlineThemeScript(
      serializeForScript({ ...DT, preset: "</script><b>x" }),
      IDS
    );
    expect(script.startsWith("(function(){try{")).toBe(true);
    expect(script.endsWith("}catch(e){}})();")).toBe(true);
    expect(script).not.toContain("</script>");
    expect(script).toContain("data-theme-boot");
  });
});

describe("accentInk (#321)", () => {
  it("picks whichever of black or white contrasts more with the painted stop", () => {
    expect(themePaint.accentInk("#34d399")).toBe("#000000"); // Forest's bright green
    expect(themePaint.accentInk("#a1a1aa")).toBe("#000000"); // Mono's zinc
    expect(themePaint.accentInk("#7c3aed")).toBe("#ffffff"); // a deep violet
    expect(themePaint.accentInk("#a78bfa")).toBe("#000000"); // the default accent
  });

  it("gives every built-in look at least 4.5:1 ink on its accent button", () => {
    const under = LOOKS.filter(
      (l) => themePaint.contrast(themePaint.accentInk(l.accentFrom), l.accentFrom) < 4.5
    ).map((l) => l.name);
    expect(under).toEqual([]);
  });
});

const blend = (bg: string, fg: string, alpha: number) => {
  const a = themePaint.hexToRgb(bg)!;
  const b = themePaint.hexToRgb(fg)!;
  return (
    "#" +
    [0, 1, 2]
      .map((i) => Math.round(a[i] * (1 - alpha) + b[i] * alpha).toString(16).padStart(2, "0"))
      .join("")
  );
};

describe("built-in inks", () => {
  it("clear 4.5:1 at full opacity on a 10% card fill, every look, both modes", () => {
    // The lift can't help full-opacity text; the palette itself has to. The
    // smoke run's theme matrix found Moss light at 4.1:1 this way.
    const under = LOOKS.filter(
      (l) => themePaint.contrast(blend(l.background, l.foreground, 0.1), l.foreground) < 4.5
    ).map((l) => l.name);
    expect(under).toEqual([]);
  });
});

describe("inkLift (#322)", () => {
  // The CSS: text-ink-40 = ink at (100 - 60 * (1 - lift))% opacity, here over
  // the 10% card fill the lift is measured against. Mirror it to check the
  // guarantee the lift is meant to give.
  const ink40 = (bg: string, fg: string, lift: number) => {
    const surface = blend(bg, fg, 0.1);
    const alpha = 1 - 0.6 * (1 - lift);
    return themePaint.contrast(surface, blend(surface, fg, alpha));
  };

  it("never drops below the per-mode floor the stylesheet ships", () => {
    expect(themePaint.inkLift("#06070d", "#f4f4f6", true)).toBeGreaterThanOrEqual(0.15);
    expect(themePaint.inkLift("#eceef3", "#181b24", false)).toBeGreaterThanOrEqual(0.4);
  });

  it("lifts every built-in look's /40 ink to 4.5:1", () => {
    const under = LOOKS.filter((l) => {
      const lift = themePaint.inkLift(l.background, l.foreground, l.dark);
      return ink40(l.background, l.foreground, lift) < 4.5;
    }).map((l) => l.name);
    expect(under).toEqual([]);
  });

  it("raises a pale sand page with grey-green ink (Moss light as #322 found it), which the floor left under 3:1", () => {
    const lift = themePaint.inkLift("#f3ead3", "#4a575e", false);
    expect(lift).toBeGreaterThan(0.4);
    expect(ink40("#f3ead3", "#4a575e", 0.4)).toBeLessThan(4.5);
    expect(ink40("#f3ead3", "#4a575e", lift)).toBeGreaterThanOrEqual(4.5);
  });

  it("goes all the way up for a pair that can't reach 4.5:1 at all", () => {
    expect(themePaint.inkLift("#888888", "#999999", true)).toBe(1);
  });
});

describe("computePaint", () => {
  it("removes the surface vars and the lift when no look applies", () => {
    const paint = themePaint.computePaint({
      dark: true,
      background: null,
      foreground: null,
      accentFrom: "#a78bfa",
      accentTo: "#22d3ee",
    });
    expect(paint.vars["--background"]).toBeNull();
    expect(paint.vars["--fg"]).toBeNull();
    expect(paint.vars["--ink-lift"]).toBeNull();
    expect(paint.vars["--accent-from"]).toBe("#a78bfa");
    expect(paint.vars["--accent-fg"]).toBe("#000000");
    // Dark: the scene colors are the raw accent.
    expect(paint.vars["--scene-from"]).toBe("#a78bfa");
    expect(paint.design).toBeUndefined();
  });

  it("deepens the scene colors on light and sets the lift for a look", () => {
    const paint = themePaint.computePaint({
      dark: false,
      background: "#eceef3",
      foreground: "#181b24",
      accentFrom: "#a78bfa",
      accentTo: "#22d3ee",
    });
    expect(paint.vars["--scene-from"]).toBe(`rgb(${themePaint.deepenForLight("#a78bfa")})`);
    expect(paint.vars["--fg"]).toBe("#181b24");
    expect(Number(paint.vars["--ink-lift"])).toBeGreaterThanOrEqual(0.4);
  });
});

// What quiet text is lifted by where a scene shows through a card (#1273).
describe("computePaint over a scene's light (#1273)", () => {
  const css = readFileSync("app/globals.css", "utf8");
  const LIT = ["--ink-lift-lit", "--lit-most", "--ink-worth"];
  const stock = (mode: "dark" | "light") => ({
    dark: mode === "dark",
    background: null,
    foreground: null,
    accentFrom: "#a78bfa",
    accentTo: "#22d3ee",
  });

  it("clears 4.5:1 over as much of the accent as it says, in every look", () => {
    for (const look of [...BASE_THEMES, ...THEME_PACKS]) {
      for (const mode of ["dark", "light"] as const) {
        const { background, foreground, accentFrom, accentTo } = look[mode];
        const { vars } = themePaint.computePaint({ dark: mode === "dark", background, foreground, accentFrom, accentTo });
        const [lift, most] = LIT.map((k) => Number(vars[k]));
        expect(lift, look.name).toBeGreaterThanOrEqual(Number(vars["--ink-lift"]));
        expect(most, `${look.name} ${mode}: next to no scene could show through`).toBeGreaterThanOrEqual(0.12);
        for (const accent of [accentFrom, accentTo]) {
          const light = mode === "dark" ? accent : `#${themePaint.deepenForLight(accent).split(",").map((v) => Number(v).toString(16).padStart(2, "0")).join("")}`;
          const lit = themePaint.blend(background, light, most);
          expect(themePaint.contrast(lit, themePaint.blend(lit, foreground, 1 - 0.6 * (1 - lift))), `${look.name} ${mode}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it("is worked out for an accent alone, and is the stylesheet's own for the stock ones", () => {
    const pale = themePaint.computePaint({ ...stock("dark"), accentFrom: "#ffffff" });
    expect(Number(pale.vars["--lit-most"])).toBeLessThan(0.45);
    for (const mode of ["dark", "light"] as const) {
      const { vars } = themePaint.computePaint(stock(mode));
      const rule = css.slice(css.indexOf(mode === "dark" ? ":root,\n.theme-dark {\n  /* A small lift" : ".theme-light {\n  --ink-lift:"));
      for (const k of LIT) expect(rule.slice(0, rule.indexOf("\n}")), `${mode} ${k}`).toContain(`${k}: ${vars[k]};`);
    }
  });
});

// A status color as words: "up" on a card in a light theme was 3.7:1 (#1305).
// lib/designs.test.ts reads them on every design's card.
describe("computePaint status words (#1305)", () => {
  it("are the color itself where that reads at 4.5:1 on a card, and the least that does where not", () => {
    for (const look of [...BASE_THEMES, ...THEME_PACKS]) {
      for (const mode of ["dark", "light"] as const) {
        const { vars } = themePaint.computePaint({ dark: mode === "dark", ...look[mode], status: null });
        const card = themePaint.blend(look[mode].background, look[mode].foreground, 0.13);
        for (const [kind, color] of Object.entries(DEFAULT_SEMANTIC[mode])) {
          const words = String(vars[`--status-${kind}-text`]);
          expect(themePaint.contrast(card, words), `${look.name} ${mode} ${kind}`).toBeGreaterThanOrEqual(4.5);
          if (themePaint.contrast(card, color) >= 4.5) expect(words.toLowerCase(), `${look.name} ${mode} ${kind}`).toBe(color.toLowerCase());
          else expect(themePaint.contrast(card, words), `${look.name} ${mode} ${kind}`).toBeLessThan(4.7);
        }
      }
    }
  });

  it("follow a theme's own status colors, and leave the stylesheet's alone without a look", () => {
    const input = { dark: true, background: null, foreground: null, accentFrom: "#a78bfa", accentTo: "#22d3ee" };
    expect(themePaint.computePaint(input).vars["--status-up-text"]).toBeNull();
    const own = themePaint.computePaint({ ...input, status: { ...DEFAULT_SEMANTIC.dark, up: "#00ff88" } }).vars;
    expect([own["--status-up"], own["--status-up-text"]]).toEqual(["#00ff88", "#00ff88"]);
  });

  it("are what the stylesheet has for the default colors", () => {
    const css = readFileSync("app/globals.css", "utf8");
    const light = css.slice(css.indexOf("\n.theme-light {\n  --status-up"));
    const { vars } = themePaint.computePaint({ dark: false, background: "#eceef3", foreground: "#181b24", accentFrom: "#a78bfa", accentTo: "#22d3ee" });
    for (const kind of ["up", "down", "info"]) expect(light.slice(0, light.indexOf("\n}")), kind).toContain(`--status-${kind}-text: ${vars[`--status-${kind}-text`]};`);
    expect(vars["--status-warning-text"]).toBe(DEFAULT_SEMANTIC.light.warning);
  });
});

describe("computePaint tune (#326)", () => {
  const base = { dark: true, background: null, foreground: null, accentFrom: "#a78bfa", accentTo: "#22d3ee" };

  it("paints each knob as a multiplier, skipping the untouched ones", () => {
    const paint = themePaint.computePaint({
      ...base,
      tune: { radius: 50, border: 200, blur: 100, shadow: 0, fill: 150, glow: 100 },
    });
    expect(paint.vars["--tune-radius"]).toBe("0.5");
    expect(paint.vars["--tune-border"]).toBe("2");
    expect(paint.vars["--tune-blur"]).toBeNull();
    expect(paint.vars["--tune-shadow"]).toBe("0");
    expect(paint.vars["--tune-fill"]).toBe("1.5");
    expect(paint.vars["--tune-glow"]).toBeNull();
  });

  it("removes every multiplier without a tune", () => {
    const paint = themePaint.computePaint({ ...base, tune: null });
    for (const k of ["radius", "border", "blur", "shadow", "fill", "glow"]) {
      expect(paint.vars["--tune-" + k]).toBeNull();
    }
  });
});

describe("computePaint scene effects (#327)", () => {
  const base = { dark: true, background: null, foreground: null, accentFrom: "#a78bfa", accentTo: "#22d3ee" };

  it("paints the intensity and the motion attribute", () => {
    const paint = themePaint.computePaint({ ...base, sceneFx: { intensity: 40, motion: "calm" } });
    expect(paint.vars["--scene-opacity"]).toBe("0.4");
    expect(paint.attrs["data-motion"]).toBe("calm");
  });

  it("leaves both alone when the scene is as designed", () => {
    const paint = themePaint.computePaint({ ...base, sceneFx: null });
    expect(paint.vars["--scene-opacity"]).toBeNull();
    expect(paint.attrs["data-motion"]).toBeNull();
  });

  // #824: the reader's own text size, theirs as the switch is.
  it("draws the text at the reader's own size, whatever the theme's, their Standard included", () => {
    const size = (textSize: string | null | undefined, theme?: string) =>
      themePaint.computePaint({ ...base, textSize, typography: theme ? { textSize: theme } : null }).vars["--text-size"];
    expect([size("large"), size("small"), size("standard")]).toEqual(["1.15", "0.9", null]);
    expect([size("large", "small"), size("small", "large"), size("standard", "large")]).toEqual(["1.15", "0.9", null]);
    // As themed, and a value it doesn't know: the theme's.
    expect([size(null, "large"), size(undefined, "small"), size("huge", "large"), size("constructor", "small")]).toEqual(["1.15", "0.9", "1.15", "0.9"]);
  });

  it("reads the reader's own text size under every policy, as the switch", () => {
    const stored = storage({ "ctrlcenter:typography": { dark: { textSize: "small" }, light: null } });
    const read = (policy: string, size: string | null) => {
      const s = { getItem: (k: string) => (k === "ctrlcenter:text-size" ? size : stored.getItem(k)) };
      return themePaint.readStored(s, { ...DT, policy, typography: { textSize: "small" } }, IDS, true).textSize;
    };
    for (const policy of ["all", "packs", "none"]) {
      expect([read(policy, "large"), read(policy, "standard"), read(policy, null), read(policy, "huge")]).toEqual(["large", "standard", null, null]);
    }
  });

  it("stills everything for the Reduce motion switch, whatever the effects say", () => {
    const paint = themePaint.computePaint({ ...base, sceneFx: { intensity: 100, motion: "normal" }, reduceMotion: true });
    expect(paint.attrs["data-motion"]).toBe("off");
  });
});

describe("typography (#330)", () => {
  const base = { dark: true, background: null, foreground: null, accentFrom: "#a78bfa", accentTo: "#22d3ee" };

  it("paints the density factor and carries the heading font", () => {
    const paint = themePaint.computePaint({ ...base, density: "compact", headingFont: "lora" });
    expect(paint.vars["--density"]).toBe("0.85");
    expect(paint.headingFont).toBe("lora");
    expect(themePaint.computePaint({ ...base, density: "comfortable", headingFont: null }).vars["--density"]).toBeNull();
  });

  it("reads the stored heading and density, with \"body\" overriding the default face", () => {
    const dt: PaintDefaults = { ...DT, headingFont: "playfair", density: "spacious" };
    expect(themePaint.readStored(storage({}), dt, IDS, true)).toMatchObject({ headingFont: "playfair", density: "spacious" });
    const s = storage({ "ctrlcenter:heading": { dark: "body", light: "inter" }, "ctrlcenter:density": { dark: "compact", light: "nope" } });
    expect(themePaint.readStored(s, dt, IDS, true)).toMatchObject({ headingFont: null, density: "compact" });
    expect(themePaint.readStored(s, { ...dt, mode: "light" }, IDS, true)).toMatchObject({ headingFont: "inter", density: "spacious" });
  });
});

describe("type settings (#824)", () => {
  const base = { dark: true, background: null, foreground: null, accentFrom: "#a78bfa", accentTo: "#22d3ee" };
  const TOKENS = ["--text-size", "--heading-weight", "--heading-spacing", "--label-transform", "--label-caps", "--font-numbers"];
  const ATTRS = ["data-heading-spacing", "data-numbers", "data-label-case", "data-text-size"];

  it("paints nothing with none set, so a page without them is as it was", () => {
    for (const typography of [undefined, null, {}, { textSize: "standard", headingWeight: "standard", headingSpacing: "standard", headingCase: "uppercase" }]) {
      const paint = themePaint.computePaint({ ...base, typography });
      for (const t of TOKENS) expect(paint.vars[t]).toBeNull();
      for (const a of ATTRS) expect(paint.attrs[a]).toBeNull();
    }
  });

  it("paints each as the token the stylesheet reads", () => {
    const paint = themePaint.computePaint({
      ...base,
      typography: { textSize: "large", headingWeight: "bold", headingSpacing: "wide", headingCase: "smallcaps", numberFont: "jetbrains" },
    });
    expect(paint.vars).toMatchObject({
      "--text-size": "1.15",
      "--heading-weight": "700",
      "--heading-spacing": "0.05em",
      "--label-transform": "none",
      "--label-caps": "small-caps",
      "--font-numbers": "var(--font-jetbrains)",
    });
    expect(paint.attrs).toMatchObject({ "data-heading-spacing": "wide", "data-numbers": "jetbrains" });
    const small = themePaint.computePaint({ ...base, typography: { textSize: "small", headingSpacing: "tight", headingCase: "normal" } });
    // What's laid out otherwise at a size knows it, the reader's own included.
    expect([paint, small].map((p) => p.attrs["data-text-size"])).toEqual(["large", "small"]);
    expect(themePaint.computePaint({ ...base, typography: { textSize: "small" }, textSize: "large" }).attrs["data-text-size"]).toBe("large");
    expect(themePaint.computePaint({ ...base, typography: { textSize: "large" }, textSize: "standard" }).attrs["data-text-size"]).toBeNull();
    expect([paint, small].map((p) => p.attrs["data-label-case"])).toEqual([null, "normal"]);
    expect(small.vars).toMatchObject({ "--text-size": "0.9", "--heading-spacing": "-0.025em", "--label-transform": "none", "--label-caps": null });
  });

  it("leaves out what it doesn't know, a name on Object's prototype included", () => {
    const paint = themePaint.computePaint({
      ...base,
      typography: { textSize: "constructor", headingWeight: "toString", headingSpacing: "__proto__", headingCase: "title", numberFont: "x); color: red" },
    });
    for (const t of TOKENS) expect(paint.vars[t]).toBeNull();
    for (const a of ATTRS) expect(paint.attrs[a]).toBeNull();
  });

  it("reads the stored mode's, else the site's, light following dark until it has its own", () => {
    const dt: PaintDefaults = { ...DT, typography: { textSize: "large", numberFont: "jetbrains" } };
    expect(themePaint.readStored(storage({}), dt, IDS, true).typography).toEqual({ textSize: "large", numberFont: "jetbrains" });
    expect(themePaint.readStored(storage({}), { ...dt, mode: "light" }, IDS, true).typography).toEqual({ textSize: "large", numberFont: "jetbrains" });
    // Light's own stands in whole: its text is standard here.
    const own: PaintDefaults = { ...dt, mode: "light", typographyLight: { headingCase: "normal" } };
    expect(themePaint.readStored(storage({}), own, IDS, true).typography).toEqual({ headingCase: "normal" });
    // And `{}` is light set standard under a default that isn't.
    expect(themePaint.readStored(storage({}), { ...dt, mode: "light", typographyLight: {} }, IDS, true).typography).toEqual({});
    const s = storage({ "ctrlcenter:typography": { dark: { textSize: "small" }, light: null } });
    expect(themePaint.readStored(s, dt, IDS, true).typography).toEqual({ textSize: "small" });
    expect(themePaint.readStored(s, { ...dt, mode: "light" }, IDS, true).typography).toEqual({ textSize: "large", numberFont: "jetbrains" });
  });

  it("reads a stored \"none\" as standard over the site's, and drops a font it doesn't know", () => {
    const dt: PaintDefaults = { ...DT, typography: { textSize: "large" } };
    const s = storage({ "ctrlcenter:typography": { dark: "none", light: { numberFont: "comic", headingWeight: "bold" } } });
    expect(themePaint.readStored(s, dt, IDS, true).typography).toBeNull();
    expect(themePaint.readStored(s, { ...dt, mode: "light" }, IDS, true).typography).toEqual({ headingWeight: "bold" });
  });

  it("is the chosen theme's under \"themes only\", with its light look's own, else the site's (#1265)", () => {
    const colors = { background: "#000011", foreground: "#ffffff", accentFrom: "#123456", accentTo: "#654321" };
    const packs = [
      { name: "Plain", design: "flat", scene: "none", dark: colors, light: colors },
      {
        name: "Set",
        design: "flat",
        scene: "none",
        dark: colors,
        light: colors,
        font: "inter",
        fontLight: "lora",
        headingFont: "playfair",
        headingFontLight: "outfit",
        typography: { textSize: "large" },
        typographyLight: { numberFont: "jetbrains" },
      },
      { name: "Dark only", design: "flat", scene: "none", dark: colors, light: colors, font: "inter", headingFont: "playfair", typography: { textSize: "small" } },
    ];
    const dt: PaintDefaults = { ...DT, policy: "packs", packs, typography: { headingCase: "normal" }, fontLight: "outfit" };
    const read = (name: string, mode: "dark" | "light") =>
      themePaint.readStored(
        // What a visitor stored before the policy isn't read.
        storage({ "ctrlcenter:pack": { dark: name, light: name }, "ctrlcenter:theme": mode, "ctrlcenter:typography": { dark: { textSize: "small" }, light: { textSize: "small" } } }),
        dt,
        IDS,
        true
      );
    expect(read("Plain", "dark")).toMatchObject({ font: "jakarta", headingFont: null, typography: { headingCase: "normal" } });
    expect(read("Plain", "light")).toMatchObject({ font: "outfit", typography: { headingCase: "normal" } });
    expect(read("Set", "dark")).toMatchObject({ font: "inter", headingFont: "playfair", typography: { textSize: "large" } });
    expect(read("Set", "light")).toMatchObject({ font: "lora", headingFont: "outfit", typography: { numberFont: "jetbrains" } });
    expect(read("Dark only", "light")).toMatchObject({ font: "inter", headingFont: "playfair", typography: { textSize: "small" } });
    // #1289: where the site's fonts and type are its default theme's, a
    // theme without its own is worn in the site's own, which ride along.
    const worn: PaintDefaults = { ...dt, font: "lora", headingFont: "poppins", own: { font: "jakarta", fontLight: "outfit" } };
    const readOwn = (name: string, mode: string) =>
      themePaint.readStored(storage({ "ctrlcenter:pack": { dark: name, light: name }, "ctrlcenter:theme": mode }), worn, IDS, true);
    expect(readOwn("Plain", "dark")).toMatchObject({ font: "jakarta", headingFont: null, typography: null });
    expect(readOwn("Plain", "light")).toMatchObject({ font: "outfit", headingFont: null, typography: null });
    expect(readOwn("Set", "dark")).toMatchObject({ font: "inter", headingFont: "playfair", typography: { textSize: "large" } });
    // No theme chosen: the site's default as it is, its theme's fonts with it.
    expect(themePaint.readStored(storage({ "ctrlcenter:theme": "dark" }), worn, IDS, true)).toMatchObject({ font: "lora", headingFont: "poppins" });
  });

  it("scopes a theme's to an element, each one it leaves out set to what it stands for", () => {
    expect(typeScope(null)).toEqual({
      style: {
        "--text-size": "1",
        "--heading-weight": "initial",
        "--heading-spacing": "0em",
        "--label-transform": "initial",
        "--label-caps": "initial",
        "--label-size": "1",
        "--font-numbers": "var(--font-sans)",
      },
      attrs: {},
    });
    const scope = typeScope({ textSize: "large", headingSpacing: "wide", numberFont: "inter" });
    expect(scope.style).toMatchObject({ "--text-size": "1.15", "--heading-spacing": "0.05em", "--font-numbers": "var(--font-inter)", "--heading-weight": "initial" });
    expect(scope.attrs).toEqual({ "data-heading-spacing": "wide", "data-numbers": "inter", "data-text-size": "large" });
  });
});

describe("semantic colors (#331)", () => {
  const base = { dark: true, background: null, foreground: null, accentFrom: "#a78bfa", accentTo: "#22d3ee" };
  const set = { up: "#00ff00", down: "#ff0000", warning: "#ffaa00", info: "#00aaff" };

  it("paints --status-* from the theme, or removes them", () => {
    const paint = themePaint.computePaint({ ...base, status: set });
    expect(paint.vars["--status-up"]).toBe("#00ff00");
    expect(paint.vars["--status-info"]).toBe("#00aaff");
    const none = themePaint.computePaint({ ...base, status: null });
    expect(none.vars["--status-up"]).toBeNull();
  });

  // #936: a light page's marks are a brighter amber than its words, and a
  // theme with the standard colors written out hasn't an amber of its own.
  it("leaves the marks' amber alone where a theme names the standard one", () => {
    const mark = (dark: boolean, status: typeof set) => themePaint.computePaint({ ...base, dark, status }).vars["--status-warning-mark"];
    expect(mark(false, set)).toBe("#ffaa00");
    expect(mark(false, DEFAULT_SEMANTIC.light)).toBeNull();
    expect(mark(true, DEFAULT_SEMANTIC.dark)).toBeNull();
    // Dark's amber on a light page is a choice.
    expect(mark(false, DEFAULT_SEMANTIC.dark)).toBe(DEFAULT_SEMANTIC.dark.warning);
  });

  it("reads the stored set, else the default's, and rejects a partial one", () => {
    expect(themePaint.readStored(storage({ "ctrlcenter:status": { dark: set, light: null } }), DT, IDS, true).status).toEqual(set);
    expect(themePaint.readStored(storage({ "ctrlcenter:status": { dark: { up: "#00ff00" } } }), DT, IDS, true).status).toBeNull();
    expect(themePaint.readStored(storage({}), { ...DT, status: set }, IDS, false).status).toEqual(set);
  });
});

describe("wallpaper (#333)", () => {
  const base = { dark: true, background: null, foreground: null, accentFrom: "#a78bfa", accentTo: "#22d3ee" };
  const wp = { src: "https://example.com/sea.jpg", blur: 8, dim: 40, fit: "contain" };

  it("paints the image, blur, dim and fit vars, or removes them", () => {
    const paint = themePaint.computePaint({ ...base, wallpaper: wp });
    expect(paint.vars["--wallpaper-image"]).toBe('url("https://example.com/sea.jpg")');
    expect(paint.vars["--wallpaper-blur"]).toBe("8px");
    expect(paint.vars["--wallpaper-dim"]).toBe("0.4");
    expect(paint.vars["--wallpaper-size"]).toBe("contain");
    expect(paint.vars["--wallpaper-repeat"]).toBe("no-repeat");
    const tiled = themePaint.computePaint({ ...base, wallpaper: { ...wp, fit: "tile" } });
    expect(tiled.vars["--wallpaper-size"]).toBe("auto");
    expect(tiled.vars["--wallpaper-repeat"]).toBe("repeat");
    const none = themePaint.computePaint({ ...base, wallpaper: null });
    expect(none.vars["--wallpaper-image"]).toBeNull();
    // What the words set on the page go by (#1323).
    expect([paint.attrs["data-wallpaper"], none.attrs["data-wallpaper"]]).toEqual(["on", null]);
    expect(none.vars["--wallpaper-blur"]).toBeNull();
  });

  it("paints a bundled background's same-origin path, tiled (#348)", () => {
    const linen = { src: "/backgrounds/linen.svg", blur: 0, dim: 0, fit: "tile" };
    const paint = themePaint.computePaint({ ...base, wallpaper: linen });
    expect(paint.vars["--wallpaper-image"]).toBe('url("/backgrounds/linen.svg")');
    expect(paint.vars["--wallpaper-size"]).toBe("auto");
    expect(paint.vars["--wallpaper-repeat"]).toBe("repeat");
    // And through the no-flash path, as a pack's wallpaper stored by a visitor.
    const stored = storage({ "ctrlcenter:wallpaper": { dark: linen, light: null } });
    expect(themePaint.readStored(stored, DT, IDS, true).wallpaper).toEqual(linen);
  });

  it("refuses a source that could escape the url(), and clamps blur and dim", () => {
    const bad = themePaint.computePaint({ ...base, wallpaper: { ...wp, src: 'https://x.y/a")b.jpg' } });
    expect(bad.vars["--wallpaper-image"]).toBeNull();
    // The page may only load https and its own (#1292).
    const http = { ...wp, src: "http://example.com/sea.jpg" };
    expect(themePaint.computePaint({ ...base, wallpaper: http }).vars["--wallpaper-image"]).toBeNull();
    expect(themePaint.readStored(storage({ "ctrlcenter:wallpaper": { dark: http, light: null } }), DT, IDS, true).wallpaper).toBeNull();
    // This site's own, kept by its whole address: that one did load.
    const own = { ...wp, src: "http://192.168.1.5:3000/api/icons/sea.jpg" };
    expect(themePaint.readStored(storage({ "ctrlcenter:wallpaper": { dark: own, light: null } }), DT, IDS, true).wallpaper?.src).toBe("/api/icons/sea.jpg");
    const js = themePaint.computePaint({ ...base, wallpaper: { ...wp, src: "javascript:alert(1)" } });
    expect(js.vars["--wallpaper-image"]).toBeNull();
    const big = themePaint.computePaint({ ...base, wallpaper: { ...wp, blur: 500, dim: 150 } });
    expect(big.vars["--wallpaper-blur"]).toBe("40px");
    expect(big.vars["--wallpaper-dim"]).toBe("1");
  });

  it("reads the stored per-mode wallpaper, a cleared one over the default, else the default's", () => {
    expect(themePaint.readStored(storage({ "ctrlcenter:wallpaper": { dark: wp, light: null } }), DT, IDS, true).wallpaper).toEqual(wp);
    expect(themePaint.readStored(storage({ "ctrlcenter:wallpaper": { dark: wp, light: null } }), DT, IDS, false).wallpaper).toBeNull();
    const dt = { ...DT, wallpaper: wp };
    expect(themePaint.readStored(storage({}), dt, IDS, false).wallpaper).toEqual(wp);
    expect(themePaint.readStored(storage({ "ctrlcenter:wallpaper": { dark: { src: "" } } }), dt, IDS, true).wallpaper).toBeNull();
    expect(themePaint.readStored(storage({ "ctrlcenter:wallpaper": { dark: { src: "//evil/x.png" } } }), DT, IDS, true).wallpaper).toBeNull();
  });
});

// What a wallpaper puts behind a card's words (#1367), against the stylesheet's
// own sums: how far quiet text is lifted, and how much of the picture is kept
// from behind the card.
describe("how much of a wallpaper shows behind a card (#1367)", () => {
  const base = { background: null, foreground: null, accentFrom: "#a78bfa", accentTo: "#22d3ee" };
  const photo = { src: "/uploads/hills.jpg", blur: 0, dim: 0, fit: "cover" };
  const all = (hex: string) => [hex, hex, hex, hex];
  const wall = (dark: boolean, tone: string[] | null, over: object = {}, input: object = {}) => {
    const { vars } = themePaint.computePaint({ ...base, dark, wallpaper: { ...photo, ...over }, wallpaperTone: tone, ...input });
    const [lit, sharp, most] = ["--wall-lit", "--wall-lit-sharp", "--lit-most"].map((k) => Number(vars[k]));
    return { lit, sharp, veil: Math.max(0, 1 - most / lit) };
  };

  it("leaves a dark picture as it is in dark mode, and a pale one in light", () => {
    expect(wall(true, all("#05070fff"))).toEqual({ lit: 0, sharp: 0, veil: 0 });
    expect(wall(false, all("#f4f6faff"))).toEqual({ lit: 0, sharp: 0, veil: 0 });
  });

  it("only lifts the quiet text over one that's a little bright", () => {
    const { lit, veil } = wall(true, all("#24304fff"));
    expect(lit).toBeGreaterThan(0);
    expect(veil).toBe(0);
  });

  it("keeps some of a bright one from behind the card, and more the brighter it is", () => {
    const [green, white] = [wall(true, all("#5fae5fff")).veil, wall(true, all("#ffffffff")).veil];
    expect(green).toBeGreaterThan(0.2);
    expect(white).toBeGreaterThan(green);
    expect(white).toBeLessThan(0.7);
    expect(wall(false, all("#000000ff")).veil).toBeGreaterThan(0.3);
  });

  it("asks for less where the theme dims it", () => {
    const veils = [0, 30, 60, 90].map((dim) => wall(true, all("#ffffffff"), { dim }).veil);
    expect([...veils].sort((a, b) => b - a)).toEqual(veils);
    expect(veils[3]).toBe(0);
  });

  it("goes by the brightest part under pale words and the darkest under dark ones", () => {
    const tone = ["#ffffffff", "#000000ff", "#ffffffff", "#000000ff"];
    expect(wall(true, tone)).toEqual(wall(true, all("#ffffffff")));
    expect(wall(false, tone)).toEqual(wall(false, all("#000000ff")));
  });

  it("goes by the picture as it is where the frost is turned down", () => {
    const tone = ["#24304fff", "#24304fff", "#ffffffff", "#ffffffff"];
    const asIs = wall(true, tone);
    expect(asIs.sharp).toBeGreaterThan(asIs.lit);
    expect(wall(true, tone, {}, { tune: { blur: 10 } }).lit).toBe(asIs.sharp);
  });

  it("takes one it hasn't looked at for the hardest, and the app's own patterns for faint", () => {
    expect(wall(true, null)).toEqual(wall(true, all("#ffffffff")));
    expect(wall(true, null, { src: "https://example.com/sea.jpg" })).toEqual(wall(true, all("#ffffffff")));
    expect(wall(true, null, { src: "/backgrounds/linen.svg" }).veil).toBe(0);
    // Not one of ours: anything else in storage is as good as none.
    for (const bad of [["red", "red", "red", "red"], ["#ffffffff"], [1, 2, 3, 4]]) {
      expect(wall(true, bad as string[])).toEqual(wall(true, null));
    }
  });

  it("reads what this browser found out about the picture, and clears it with the wallpaper", () => {
    const tone = all("#24304fff");
    const kept = { "ctrlcenter:wallpaper": { dark: photo, light: null }, "ctrlcenter:wallpaper-tone": { [photo.src]: tone } };
    expect(themePaint.readStored(storage(kept), DT, IDS, true).wallpaperTone).toEqual(tone);
    expect(themePaint.readStored(storage({ ...kept, "ctrlcenter:wallpaper-tone": { [photo.src]: "x" } }), DT, IDS, true).wallpaperTone).toBeNull();
    // Its tiles, drawn at their own size, are looked at apart.
    const tiled = { ...kept, "ctrlcenter:wallpaper": { dark: { ...photo, fit: "tile" }, light: null } };
    expect(themePaint.readStored(storage(tiled), DT, IDS, true).wallpaperTone).toBeNull();
    const none = themePaint.computePaint({ ...base, dark: true, wallpaper: null });
    expect([none.vars["--wall-lit"], none.vars["--wall-lit-sharp"]]).toEqual([null, null]);
  });
});

describe("how much of a wallpaper shows, where it's hard to say (#1367)", () => {
  it("counts what was found out about the site's own, whatever a visitor may choose", () => {
    const site = { src: "/uploads/hills.jpg", blur: 0, dim: 0, fit: "cover" as const };
    const tone = ["#05070fff", "#05070fff", "#05070fff", "#05070fff"];
    for (const policy of ["all", "packs", "none"] as const) {
      const dt = { ...DT, policy, packs: [], wallpaper: site };
      expect(themePaint.readStored(storage({ "ctrlcenter:wallpaper-tone": { [site.src]: tone } }), dt, IDS, true).wallpaperTone, policy).toEqual(tone);
    }
  });

  it("keeps a bright one from behind text that's close to its page's color too", () => {
    const white = ["#ffffffff", "#ffffffff", "#ffffffff", "#ffffffff"];
    const veil = (background: string, foreground: string) => {
      const { vars } = themePaint.computePaint({
        background, foreground, accentFrom: "#a78bfa", accentTo: "#22d3ee", dark: true,
        wallpaper: { src: "/uploads/hills.jpg", blur: 0, dim: 0, fit: "cover" }, wallpaperTone: white,
      });
      return 1 - Number(vars["--lit-most"]) / Number(vars["--wall-lit"]);
    };
    expect(veil("#3a3a3a", "#b0b0b0")).toBeGreaterThan(0.8);
    expect(veil("#383838", "#b8b8b8")).toBeGreaterThan(0.8);
  });
});

describe("visitor theming policy (#335)", () => {
  const customized = {
    "ctrlcenter:theme": "light",
    "ctrlcenter:activeTheme": {
      dark: { background: "#111111", foreground: "#eeeeee", accentFrom: "#ff0000", accentTo: "#00ff00" },
      light: { background: "#fafafa", foreground: "#101010", accentFrom: "#ff0000", accentTo: "#00ff00" },
    },
    "ctrlcenter:design": { dark: "paper", light: "paper" },
    "ctrlcenter:motion": "reduce",
    "ctrlcenter:pack": { dark: "Shore", light: "Mariana" },
  };
  const pack = {
    name: "Shore",
    design: "flat",
    scene: "rain",
    sceneLight: "none",
    dark: { background: "#000011", foreground: "#ffffff", accentFrom: "#123456", accentTo: "#654321" },
    light: { background: "#ffffff", foreground: "#000000", accentFrom: "#123456", accentTo: "#654321" },
    tune: { radius: 50 },
    headingFont: "lora",
    status: { up: "#00ff00", down: "#ff0000", warning: "#ffaa00", info: "#00aaff" },
  };

  it("reads everything with no policy, as before", () => {
    const input = themePaint.readStored(storage(customized), DT, IDS, true);
    expect(input.dark).toBe(false);
    expect(input.background).toBe("#fafafa");
    expect(input.design).toBe("paper");
  });

  it("reads nothing but the Reduce motion switch under \"none\"", () => {
    const input = themePaint.readStored(storage(customized), { ...DT, policy: "none" }, IDS, true);
    expect(input.dark).toBe(true); // the site's mode, not the stored one
    expect(input.background).toBeNull();
    expect(input.design).toBe("glass");
    expect(input.reduceMotion).toBe(true);
  });

  it("reads the mode and the chosen pack under \"packs\", resolving it against the site's themes", () => {
    const dt = { ...DT, policy: "packs", packs: [pack], headingFont: "inter", wallpaper: { src: "https://x.y/w.jpg", blur: 0, dim: 0, fit: "cover" } };
    const dark = themePaint.readStored(storage({ ...customized, "ctrlcenter:theme": "dark" }), dt, IDS, true);
    expect(dark.background).toBe("#000011");
    expect(dark.accentFrom).toBe("#123456");
    expect(dark.design).toBe("flat");
    expect(dark.scene).toBe("rain");
    expect(dark.tune).toEqual({ radius: 50 });
    expect(dark.headingFont).toBe("lora");
    expect(dark.status?.down).toBe("#ff0000");
    // A pack without a wallpaper means none, even over the site's.
    expect(dark.wallpaper).toBeNull();
    expect(dark.reduceMotion).toBe(true);
    // Light: the stored mode is honored, but its pack ("Mariana") isn't in
    // the site's themes, so the site default applies — not the stored look.
    const light = themePaint.readStored(storage(customized), dt, IDS, true);
    expect(light.dark).toBe(false);
    expect(light.background).toBeNull();
    expect(light.design).toBe("glass");
    expect(light.headingFont).toBe("inter");
    // The light pack's own scene.
    const lightPack = themePaint.readStored(storage({ ...customized, "ctrlcenter:pack": { light: "Shore" } }), dt, IDS, true);
    expect(lightPack.scene).toBe("none");
    expect(lightPack.background).toBe("#ffffff");
  });

  it("lands a chosen pack as applying it does: what it doesn't carry is cleared, not the site's (#395)", () => {
    const site = {
      ...DT,
      policy: "packs",
      packs: [{ ...pack, tune: undefined, status: undefined }],
      tune: { radius: 50 },
      sceneMotion: "calm",
      sceneIntensity: 40,
      status: { up: "#00ff00", down: "#ff0000", warning: "#ffaa00", info: "#00aaff" },
      density: "compact",
      font: "inter",
    };
    const input = themePaint.readStored(storage({ "ctrlcenter:pack": { dark: "Shore" } }), site, IDS, true);
    expect(input.design).toBe("flat");
    expect(input.tune).toBeNull();
    expect(input.status).toBeNull();
    expect(input.sceneFx).toBeNull();
    // The fonts and the density are the site's: a pack never carries them.
    expect(input.font).toBe("inter");
    expect(input.density).toBe("compact");
  });

  it("resolves a chosen pack by its key, then by name for a choice saved before keys (#395)", () => {
    const keyed = { ...pack, key: "custom-ab12cd34", name: "Lagoon" };
    const dt = { ...DT, policy: "packs", packs: [keyed] };
    expect(themePaint.readStored(storage({ "ctrlcenter:pack": { dark: "custom-ab12cd34" } }), dt, IDS, true).design).toBe("flat");
    expect(themePaint.readStored(storage({ "ctrlcenter:pack": { dark: "Lagoon" } }), dt, IDS, true).design).toBe("flat");
    expect(themePaint.readStored(storage({ "ctrlcenter:pack": { dark: "Shore" } }), dt, IDS, true).design).toBe("glass");
    // A built-in's key is its shipped name; a renamed one is still found.
    const renamed = { ...pack, key: "Shore", name: "Beach" };
    expect(themePaint.readStored(storage({ "ctrlcenter:pack": { dark: "Shore" } }), { ...dt, packs: [renamed] }, IDS, true).design).toBe("flat");
  });

  // The one last put on comes first, though it was while everything could be
  // changed (#1371), and the one picked before that where it's gone.
  it("resolves the theme last put on under \"packs\", then the one picked there", () => {
    const dt = { ...DT, policy: "packs", packs: [{ ...pack, key: "a", design: "flat" }, { ...pack, key: "b", design: "paper" }] };
    const read = (from: unknown, picked?: string) =>
      themePaint.readStored(storage({ "ctrlcenter:activeTheme": { dark: {}, light: {}, from }, ...(picked ? { "ctrlcenter:pack": { dark: picked } } : {}) }), dt, IDS, true).design;
    expect(read({ dark: "pack:a" })).toBe("flat");
    expect(read({ dark: "before:b" })).toBe("paper");
    expect(read({ dark: "pack:b" }, "a")).toBe("paper");
    expect(read({ dark: "pack:gone" }, "a")).toBe("flat");
    // A theme of their own isn't the site's, nor is the other look's.
    for (const from of [{ dark: "saved:a" }, { dark: "site" }, { light: "pack:a" }, { dark: 1 }, "pack:a", undefined]) expect(read(from), JSON.stringify(from)).toBe("glass");
    expect(read({ dark: "saved:x" }, "b")).toBe("paper");
  });
});

describe("a stored \"none\" over the site default (#395)", () => {
  const site = {
    ...DT,
    tune: { radius: 50 },
    sceneMotion: "calm",
    status: { up: "#00ff00", down: "#ff0000", warning: "#ffaa00", info: "#00aaff" },
  };

  it("paints the design as drawn, the scene as designed and the standard colors", () => {
    const stored = storage({
      "ctrlcenter:tune": { dark: "none" },
      "ctrlcenter:scene-fx": { dark: "none" },
      "ctrlcenter:status": { dark: "none" },
    });
    const input = themePaint.readStored(stored, site, IDS, true);
    expect(input.tune).toBeNull();
    expect(input.sceneFx).toBeNull();
    expect(input.status).toBeNull();
    const paint = themePaint.computePaint(input);
    expect(paint.vars["--tune-radius"]).toBeNull();
    expect(paint.attrs["data-motion"]).toBeNull();
    expect(paint.vars["--status-up"]).toBeNull();
  });

  it("is per mode: nothing stored for the other mode still takes the default", () => {
    const stored = storage({
      "ctrlcenter:tune": { dark: "none" },
      "ctrlcenter:scene-fx": { dark: "none" },
      "ctrlcenter:status": { dark: "none" },
    });
    const light = themePaint.readStored(stored, site, IDS, false);
    expect(light.tune).toEqual({ radius: 50 });
    expect(light.sceneFx?.motion).toBe("calm");
    expect(light.status?.up).toBe("#00ff00");
    // And nothing stored at all takes the default too.
    expect(themePaint.readStored(storage({}), site, IDS, true).tune).toEqual({ radius: 50 });
  });
});

describe("day/night schedule switch (#336)", () => {
  const night = { ...DT, design: "paper", unscheduled: DT };
  it("paints the phase's theme, or the usual one when the visitor turned the schedule off", () => {
    expect(themePaint.readStored(storage({}), night, IDS, true).design).toBe("paper");
    expect(themePaint.readStored(storage({ "ctrlcenter:schedule": "off" }), night, IDS, true).design).toBe("glass");
    // The visitor's own choice still wins either way.
    expect(themePaint.readStored(storage({ "ctrlcenter:design": { dark: "flat" } }), night, IDS, true).design).toBe("flat");
    // Not under "none": the site decides.
    expect(themePaint.readStored(storage({ "ctrlcenter:schedule": "off" }), { ...night, policy: "none" }, IDS, true).design).toBe("paper");
  });
});

describe("readStored (the no-flash path)", () => {
  it("reads the stored scene effects and the Reduce motion key", () => {
    const s = storage({
      "ctrlcenter:scene-fx": { dark: { intensity: 60, motion: "off" }, light: null },
      "ctrlcenter:motion": "reduce",
    });
    const input = themePaint.readStored(s, DT, IDS, true);
    expect(input.sceneFx).toEqual({ intensity: 60, motion: "off" });
    expect(input.reduceMotion).toBe(true);
    // Light: nothing stored, the default carries a motion only.
    const dt: PaintDefaults = { ...DT, sceneMotion: "calm", sceneIntensityLight: 50 };
    expect(themePaint.readStored(s, { ...dt, mode: "light" }, IDS, true).sceneFx).toEqual({
      intensity: 50,
      motion: "calm",
    });
    expect(themePaint.readStored(storage({}), DT, IDS, true).sceneFx).toBeNull();
    expect(themePaint.readStored(storage({}), DT, IDS, true).reduceMotion).toBe(false);
  });

  it("reads the stored per-mode tune, else the default's, clamped", () => {
    const s = storage({ "ctrlcenter:tune": { dark: { radius: 50, glow: 400 }, light: null } });
    expect(themePaint.readStored(s, DT, IDS, true).tune).toEqual({ radius: 50, glow: 300 });
    const dt: PaintDefaults = { ...DT, tune: { radius: 120 } as never, tuneLight: { blur: 0 } as never };
    expect(themePaint.readStored(s, { ...dt, mode: "light" }, IDS, true).tune).toEqual({ blur: 0 });
    expect(themePaint.readStored(storage({}), dt, IDS, true).tune).toEqual({ radius: 120 });
    expect(themePaint.readStored(storage({}), DT, IDS, true).tune).toBeNull();
  });

  it("falls back to the site default with nothing stored", () => {
    const input = themePaint.readStored(storage({}), DT, IDS, true);
    expect(input).toEqual({
      dark: true,
      background: null,
      foreground: null,
      accentFrom: "#a78bfa",
      accentTo: "#22d3ee",
      tune: null,
      sceneFx: null,
      reduceMotion: false,
      textSize: null,
      design: "glass",
      scene: "aurora",
      font: "jakarta",
      headingFont: null,
      icons: null,
      density: "comfortable",
      typography: null,
      status: null,
      wallpaper: null,
      wallpaperTone: null,
    });
  });

  it("follows the stored mode, and the OS for system", () => {
    expect(themePaint.readStored(storage({ "ctrlcenter:theme": "light" }), DT, IDS, true).dark).toBe(false);
    expect(themePaint.readStored(storage({ "ctrlcenter:theme": "dark" }), DT, IDS, false).dark).toBe(true);
    expect(themePaint.readStored(storage({}), { ...DT, mode: "light" }, IDS, true).dark).toBe(false);
    expect(themePaint.readStored(storage({}), DT, IDS, false).dark).toBe(false);
  });

  it("uses the active look's variant for the mode, with its own accent", () => {
    const look = { dark: THEME_PACKS[1].dark, light: THEME_PACKS[1].light };
    const input = themePaint.readStored(
      storage({ "ctrlcenter:activeTheme": look, "ctrlcenter:theme": "light" }),
      DT,
      IDS,
      true
    );
    expect(input.background).toBe(look.light.background);
    expect(input.accentFrom).toBe(look.light.accentFrom);
  });

  it("reads a flat pre-mode look as both modes", () => {
    const flat = THEME_PACKS[2].dark;
    const input = themePaint.readStored(
      storage({ "ctrlcenter:activeTheme": flat, "ctrlcenter:theme": "light" }),
      DT,
      IDS,
      true
    );
    expect(input.background).toBe(flat.background);
  });

  it("seeds the admin custom default colors when the visitor has none", () => {
    const dt: PaintDefaults = {
      ...DT,
      background: "#000000",
      foreground: "#ffffff",
      backgroundLight: "#ffffff",
      foregroundLight: "#000000",
      accentFromLight: "#111111",
      accentToLight: "#222222",
    };
    expect(themePaint.readStored(storage({}), dt, IDS, true)).toMatchObject({
      background: "#000000",
      accentFrom: "#a78bfa",
    });
    expect(themePaint.readStored(storage({}), dt, IDS, false)).toMatchObject({
      background: "#ffffff",
      accentFrom: "#111111",
    });
  });

  it("layers a per-mode accent override, and a flat one for both modes", () => {
    const perMode = { dark: { from: "#111111", to: "#222222" }, light: null };
    expect(
      themePaint.readStored(storage({ "ctrlcenter:accent": perMode }), DT, IDS, true).accentFrom
    ).toBe("#111111");
    expect(
      themePaint.readStored(storage({ "ctrlcenter:accent": perMode, "ctrlcenter:theme": "light" }), DT, IDS, true)
        .accentFrom
    ).toBe("#a78bfa");
    const flat = { from: "#333333", to: "#444444" };
    expect(
      themePaint.readStored(storage({ "ctrlcenter:accent": flat, "ctrlcenter:theme": "light" }), DT, IDS, true)
        .accentTo
    ).toBe("#444444");
  });

  it("picks the stored per-mode design/scene/font, validated, else the mode's default", () => {
    const dt: PaintDefaults = { ...DT, design: "bold", designLight: "paper", scene: "grid" };
    const s = storage({
      "ctrlcenter:design": { dark: "cyber", light: "nope" },
      "ctrlcenter:font": { dark: null, light: "inter" },
    });
    expect(themePaint.readStored(s, dt, IDS, true)).toMatchObject({
      design: "cyber",
      scene: "grid",
      font: "jakarta",
    });
    expect(themePaint.readStored(s, { ...dt, mode: "light" }, IDS, true)).toMatchObject({
      design: "paper", // "nope" is not a design this build knows
      scene: "grid", // no sceneLight: the dark default
      font: "inter",
    });
  });

  it("ignores unparsable storage", () => {
    const s = storage({ "ctrlcenter:activeTheme": "{not json", "ctrlcenter:design": "[1" });
    expect(themePaint.readStored(s, DT, IDS, true).background).toBeNull();
    expect(themePaint.readStored(s, DT, IDS, true).design).toBe("glass");
  });
});
