import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { GROUP_COLORS, newInstance, type WidgetInstance } from "@/lib/schema";
import { DESIGNS } from "@/lib/theme";
import { WIDGET_TYPES, type WidgetType } from "@/lib/layout";
import { lookClass, lookParts } from "./look";

// A card's own look (#831): what each kind of card can wear, the classes its
// place on the board gets, and the rules they stand for.
const of = (type: WidgetType, patch: object = {}) => ({ ...newInstance(type, "x"), ...patch }) as WidgetInstance;

describe("lookParts", () => {
  it("offers a heading's size where a heading is drawn, and a fill and a border where there's a card", () => {
    const table = Object.fromEntries(WIDGET_TYPES.map((type) => [type, lookParts(type, of(type))]));
    expect(Object.values(table).every((has) => has.accent)).toBe(true);
    expect(WIDGET_TYPES.filter((type) => !table[type].fill || !table[type].border)).toEqual(["greeting"]);
    const titled = WIDGET_TYPES.filter((type) => table[type].title);
    expect(titled).toEqual(expect.arrayContaining(["apps", "bookmarks", "favorites", "calendar", "feed", "sky"]));
    for (const type of ["greeting", "clock", "weather", "headerCard", "integration"] as const) expect(table[type].title, type).toBe(false);
  });

  it("follows a heading that's there only with a title", () => {
    for (const type of ["notes", "countdown", "worldClocks", "systemStats"] as const) {
      expect(lookParts(type, of(type, { title: "Mine" })).title, type).toBe(true);
      expect(lookParts(type, of(type, { title: "  " })).title, type).toBe(false);
    }
    expect(lookParts("status", of("status")).title).toBe(false);
    expect(lookParts("status", of("status", { title: "Servers" })).title).toBe(true);
    expect(lookParts("status", of("status", { view: "list" })).title).toBe(true);
  });
});

describe("lookClass", () => {
  it("is nothing for a card as themed", () => {
    expect(lookClass("clock", of("clock"))).toBe("");
    expect(lookClass("clock", of("clock", { look: {} }))).toBe("");
    expect(lookClass("clock")).toBe("");
  });

  it("names each part that's set, and only what the card can wear", () => {
    const look = { fill: "none", border: "none", accent: "sky", title: "large" } as const;
    expect(lookClass("notes", of("notes", { title: "House", look }))).toBe(
      "card-look look-fill-none look-borderless look-accent look-accent-sky look-title-large"
    );
    expect(lookClass("clock", of("clock", { look }))).toBe("card-look look-fill-none look-borderless look-accent look-accent-sky");
    expect(lookClass("greeting", of("greeting", { look }))).toBe("card-look look-accent look-accent-sky");
    expect(lookClass("greeting", of("greeting", { look: { fill: "none" } }))).toBe("");
  });

  it("takes a look that's still being chosen over the saved one", () => {
    const clock = of("clock", { look: { fill: "none" } });
    expect(lookClass("clock", clock, { accent: "rose" })).toBe("card-look look-accent look-accent-rose");
    expect(lookClass("clock", clock, {})).toBe("");
  });
});

// Split at a list's own commas (or spaces), not those inside `:is(…)`.
function commas(list: string, at = ","): string[] {
  let depth = 0;
  const out = [""];
  for (const c of list) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === at && depth === 0) out.push("");
    else out[out.length - 1] += c;
  }
  return out;
}

const css = readFileSync("app/globals.css", "utf8");
// Every rule's selectors, in the order they're written, with where each is.
const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, (c) => " ".repeat(c.length)).matchAll(/([^{};]+)\{/g)].map((m) => ({
  at: m.index,
  selectors: commas(m[1]).map((s) => s.trim().replace(/\s+/g, " ")),
  body: css.slice(m.index + m[0].length, css.indexOf("}", m.index)),
}));
const rule = (selector: string) => rules.find((r) => r.selectors.includes(selector));

// A card's shadow is drawn in one list with the line its status takes (#833),
// and "none" in a list makes all of it invalid.
it("no design or card says a shadow is none", () => {
  const classes = ["components/admin/integrations/IntegrationsManager.tsx", "components/monitor/Complication.tsx"].map((f) => readFileSync(f, "utf8"));
  for (const text of [css, ...classes]) expect(text).not.toMatch(/--surface-(shadow|edge)[a-z-]*:\s*none/);
});

// A green stripe beside a red border said a card that's down is up (the
// try-out of #833).
it("a design's own line in the accent takes the state's color on a marked card", () => {
  const drawn = rules.filter((r) => /--surface-(edge:[^;]*\s0 (color-mix\(in srgb, )?|mark: )var\(--(accent|scene)-(from|to)\)/.test(r.body)).flatMap((r) => r.selectors);
  const designs = new Set(drawn.map((s) => /design-(\w+)/.exec(s)?.[1]));
  expect([...designs].sort()).toEqual(["bold", "console", "corners", "poster", "stripe"]);
  for (const design of designs) {
    const own = rules.find((r) => r.selectors.some((s) => s.startsWith(`.design-${design} .glass-card:is(.state-border, .state-glow`)));
    expect(own?.body, design).toMatch(/--surface-(edge|mark):[^;]*var\(--state\)/);
  }
});

// Frame's border is a double line, and stays one (#834): solid, it was as heavy
// on a card that's up as another design's is on one that's down.
it("Frame keeps its double line on a marked card, and Poster's dots take the color and go with the fill", () => {
  const frame = rules.find((r) => r.selectors.includes(".design-frame .glass-card:is(.state-border, .state-border:hover)"));
  expect(frame?.body).toContain("border-style: double");
  expect(frame!.at).toBeGreaterThan(rule(".glass-card.state-border")!.at);
  const poster = rule(".design-poster .glass-card:is(.state-border, .state-glow)")!;
  expect(poster.body.match(/--surface-bg-image:[^;]*;/)?.[0].match(/var\(--state\)/g)).toHaveLength(3);
  const bare = rule(".card-look.look-fill-none .glass-card:is(.state-border, .state-glow, .state-bar)")!;
  expect(bare.body).toContain("--surface-bg-image: none");
  expect(bare.at).toBeGreaterThan(poster.at);
});

describe("a look's rules", () => {
  // A token drawn from the accent is worked out where it's set: without this
  // a card with its own accent kept the page's in its edges and shadows.
  it("have every design say its tokens again on the card", () => {
    expect(rule(".design-preview")!.selectors).toEqual([":root", ".design-preview", ".card-look"]);
    const design = rules.filter((r) => r.selectors.some((s) => /^(\.theme-light)?\.design-(?!preview)[a-z]+$/.test(s)));
    expect(design.length).toBeGreaterThanOrEqual(DESIGNS.length - 1);
    for (const { selectors } of design) {
      const own = selectors.find((s) => /^(\.theme-light)?\.design-[a-z]+$/.test(s))!;
      expect(selectors, own).toContain(`${own} .card-look`);
    }
  });

  it("come after every design's, for the card to have the last word", () => {
    const last = Math.max(...rules.filter((r) => r.selectors.some((s) => /\.design-[a-z]+ \.card-look$/.test(s))).map((r) => r.at));
    const looks = rules.filter((r) => r.selectors.some((s) => s.includes(".card-look.look-") && !s.includes("look-title")));
    expect(looks.length).toBeGreaterThan(8);
    for (const r of looks) expect(r.at, r.selectors[0]).toBeGreaterThan(last);
  });

  it("have one for each color a group takes", () => {
    for (const color of GROUP_COLORS) expect(rule(`:root .card-look.look-accent-${color}`)?.body, color).toContain(`var(--group-${color})`);
  });

  // With neither fill nor border, an app's card looked the same under the
  // pointer in a design whose cards don't lift.
  it("show a link's card under the pointer when it has neither fill nor border", () => {
    const links = ":is(.widget-tiles .glass-card, a.glass-card, .glass-card:has(.card-wash:hover))";
    const bare = rule(`:root .card-look.look-fill-none.look-borderless ${links}`);
    expect(bare?.body).toMatch(/--surface-shadow-hover: var\(--surface-edge-hover\), 0 0 0 1px color-mix\(/);
    expect(bare!.at).toBeGreaterThan(rule(":root .card-look.look-borderless")!.at);
    // And with its border as themed, in the designs that have none and don't
    // lift.
    const width = (r: (typeof rules)[number], token: string) => new RegExp(`--${token}: ([^;]+);`).exec(r.body)?.[1];
    const flat = rules.filter((r) => r.selectors.some((s) => /^(\.theme-light)?\.design-(?!preview)[a-z]+$/.test(s)) && (width(r, "surface-border-width") === "0px" || width(r, "surface-border-hover") === "transparent"));
    const lifts = (s: string) => width(rule(s.replace(".theme-light", ""))!, "surface-lift") !== "0px";
    const still = flat.map((r) => r.selectors.find((s) => /^(\.theme-light)?\.design-[a-z]+$/.test(s))!).filter((s) => !lifts(s));
    expect(still.sort()).toEqual([".design-carve", ".design-corners", ".design-poster", ".design-press"]);
    expect(bare!.selectors).toContain(`:root:is(${still.join(", ")}) .card-look.look-fill-none ${links}`);
  });

  // With neither, its contents sat 25px in from its heading and 45px under it,
  // and an app's dot at the far edge of a card that wasn't there.
  it("line a card with neither fill nor border up with its heading", () => {
    const bare = ":root .card-look.look-fill-none.look-borderless";
    const box = rule(`${bare} .glass-card:not(.widget-tiles .glass-card, .widget-sized > section > .glass-card)`)!.body;
    expect(box).toMatch(/margin: calc\(-1 \* var\(--card-pad\)\);\s*padding: var\(--card-pad\);/);
    // The parts that hold a card's padding for it, and an app card's.
    for (const [file, part] of [["TimeWeather", "card-part"], ["StatusProvider", "card-part"], ["widgets/WeatherWidget", "card-part"], ["StatusProvider", "app-dot"], ["AppCard", "app-name"]]) {
      expect(rules.some((r) => r.selectors.includes(`${bare} .${part}`)), part).toBe(true);
      expect(readFileSync(`components/${file}.tsx`, "utf8"), file).toMatch(new RegExp(`["\` ]${part} `));
    }
    // At a set height it scrolls in the open, so it fades at its ends.
    const fade = rules.find((r) => r.body.includes("mask-image") && r.selectors.some((s) => s.includes(".widget-tiles[data-overflow]")))!;
    expect(fade.selectors).toContain(".widget-sized.look-fill-none.look-borderless > section > .glass-card[data-overflow]");
    // And before the line its section ends with, 1.5rem under it (#829).
    const inSection = rule("[data-area-grid] .widget-sized.look-fill-none.look-borderless > section > .glass-card")!;
    expect(inSection.selectors).toContain("[data-area-grid] .widget-sized > section > .widget-tiles");
    expect(inSection.body).toMatch(/--bleed-bottom: min\(var\(--cell-bleed, 2rem\), 1\.5rem\)/);
    expect(readFileSync("components/BoardSection.tsx", "utf8")).toMatch(/data-area-end className=\{`mt-6 /);
  });

  // The shadows behind a bare card's words each draw the one before it, so a
  // wash of 3% came out a slab.
  it("take a card's wash under the pointer off when there's no fill to wash", () => {
    const wash = rule(":root .card-look.look-fill-none .card-wash");
    expect(wash!.selectors).toContain(":root .card-look.look-fill-none .card-wash::after");
    expect(wash!.body).toMatch(/background-color: transparent;/);
    // Whole cards and whole rows of one: the calendar's, the weather's and
    // the header card's two.
    for (const file of ["CalendarWidget", "widgets/WeatherWidget", "TimeWeather", "StatusProvider"]) {
      const washed = readFileSync(`components/${file}.tsx`, "utf8").split("\n").filter((l) => /hover:(after:)?bg-fg\/\[0\.03\]/.test(l));
      expect(washed.length, file).toBeGreaterThan(0);
      for (const line of washed) expect(line, file).toContain("card-wash");
    }
  });

  it("back a folded group's heading on a phone as they do any other, and leave a browser's high contrast alone", () => {
    const backed = rules.filter((r) => r.selectors.includes(":root .card-look:is(.look-fill-none, .look-accent) :is(.on-page, [data-phone-fold])"));
    expect(backed.map((r) => /filter: (none|drop-shadow)/.exec(r.body)?.[1])).toEqual(["drop-shadow", "none"]);
    expect(css.slice(0, backed[1].at)).toMatch(/@media \(forced-colors: active\) \{[^}]*$/);
  });

  // A kiosk's night dims them with the rest (3.4:1 and 4.13:1 measured).
  it("lift red words and an accent's heading on a kiosk at night", () => {
    expect(rule("html[data-kiosk][data-night] .text-status-down")?.body).toMatch(/var\(--status-down\) 55%, var\(--fg\)/);
    expect(rule("html[data-kiosk][data-night] .card-look.look-accent :is(.card-title, .card-lead)")?.body).toMatch(/var\(--accent-from\) 75%, var\(--fg\)/);
    expect(rule("html[data-kiosk][data-night] .state-word")?.body).toMatch(/var\(--state-text\) 40%, var\(--foreground\)/);
  });

  // A design that draws a line as a shadow keeps it apart from the shadow
  // proper (--surface-edge), so no border leaves neither and no fill keeps it.
  it("leave no line behind on a card with no border", () => {
    const off = rule(":root .card-look.look-borderless")!.body;
    // Nor Corners' marks, on a card that shows its status either.
    const marked = rule(".card-look.look-borderless .glass-card:is(.state-border, .state-glow, .state-bar)")!;
    expect(marked.at).toBeGreaterThan(rule(".design-corners .glass-card:is(.state-border, .state-glow)")!.at);
    for (const token of ["--surface-border", "--surface-border-hover", "--surface-edge", "--surface-edge-hover", "--surface-mark", "--surface-mark-hover"]) {
      const cleared = new RegExp(`${token}: (transparent|0 0 transparent);`);
      expect(off).toMatch(cleared);
      if (!token.includes("border")) expect(marked.body).toMatch(cleared);
    }
    for (const r of rules.filter((x) => x.selectors.some((s) => /\.design-(?!preview)[a-z]+$/.test(s)))) {
      const shadow = /--surface-shadow:([^;]+);/.exec(r.body)?.[1];
      if (/--surface-edge:/.test(r.body) && shadow) expect(shadow, r.selectors[0]).toContain("var(--surface-edge)");
      // A sharp line is an edge, never part of the shadow: inside the card,
      // or beside it, as Bold's block is.
      for (const [, drawn] of r.body.matchAll(/--surface-shadow(?:-hover)?:([^;]+);/g)) {
        for (const layer of commas(drawn)) {
          // "inset", then x, y and the blur; a var or "none" has no more.
          const blur = commas(layer.trim().replace(/^inset /, ""), " ")[2];
          expect(blur ?? "", `${r.selectors[0]}: ${layer.trim()}`).not.toMatch(/^0(px)?$/);
        }
      }
    }
  });
});
