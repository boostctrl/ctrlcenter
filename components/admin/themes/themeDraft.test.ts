import { describe, it, expect } from "vitest";
import { configSchema, settingsSchema, themesInputSchema } from "@/lib/schema";
import { blankTheme, resolveThemeGallery } from "@/lib/theme";
import {
  draftOfTheme,
  nameTaken,
  newThemeDraft,
  siteLookLine,
  storedTheme,
  themeSummaries,
  validateTheme,
  withCopy,
  withHidden,
  withMove,
  withNewTheme,
  withReset,
  withTheme,
} from "./themeDraft";

// What the Themes gallery stores for each thing done to it (#587).
const shipped = resolveThemeGallery([]);
const mariana = shipped.find((r) => r.pack.name === "Mariana")!;
const names = (list: Parameters<typeof resolveThemeGallery>[0]) => resolveThemeGallery(list).map((r) => r.pack.name);

describe("the theme gallery", () => {
  it("leaves a built-in a bare reference until its look is changed", () => {
    // Hidden, and nothing else: it still follows what ships.
    const hidden = withTheme([], mariana.key, { ...draftOfTheme(mariana), hidden: true });
    expect(hidden.find((e) => e.key === mariana.key)).toEqual({ key: mariana.key, builtin: mariana.builtin, hidden: true });
    expect(resolveThemeGallery(hidden).find((r) => r.key === mariana.key)).toMatchObject({ edited: false, hidden: true });

    // Edited: the entry is the whole pack from then on.
    const draft = draftOfTheme(mariana);
    const edited = withTheme([], mariana.key, { ...draft, pack: { ...draft.pack, name: " Mariana Deep " } });
    const after = resolveThemeGallery(edited).find((r) => r.key === mariana.key)!;
    expect(after).toMatchObject({ edited: true, builtin: mariana.builtin });
    expect(after.pack.name).toBe("Mariana Deep");
    expect(after.pack.dark).toEqual(mariana.pack.dark);
    // And changed back by hand, or by its original colors, it's as shipped.
    expect(withTheme(edited, mariana.key, draft).find((e) => e.key === mariana.key)).toEqual({ key: mariana.key, builtin: mariana.builtin });
    // Every other theme is there, in the gallery's order.
    expect(names(edited)).toEqual(shipped.map((r) => (r.key === mariana.key ? "Mariana Deep" : r.pack.name)));
  });

  // #824: type settings of a theme's own that are all standard are `{}`,
  // and that's an edit, kept: the theme asks for standard on a site that isn't.
  it("keeps a theme's own type settings where they're all standard", () => {
    const draft = draftOfTheme(mariana);
    const standard = { ...draft, pack: { ...draft.pack, typography: {} } };
    expect(JSON.stringify(storedTheme(standard))).not.toBe(JSON.stringify(storedTheme(draft)));
    const saved = withTheme([], mariana.key, standard);
    expect(saved.find((e) => e.key === mariana.key)).toMatchObject({ builtin: mariana.builtin, typography: {} });
    // Through the save's check, the config file and back.
    const stored = configSchema.parse(JSON.parse(JSON.stringify({ themes: themesInputSchema.parse(saved) }))).themes;
    const back = resolveThemeGallery(stored).find((r) => r.key === mariana.key)!;
    expect(back).toMatchObject({ edited: true });
    expect(back.pack.typography).toEqual({});
    expect(back.pack.typographyLight).toBeUndefined();
    // A copy keeps it, and so does the light look's alone.
    expect(withCopy(stored, mariana.key, back.pack).list.find((e) => e.name === "Mariana copy")?.typography).toEqual({});
    const light = withTheme([], mariana.key, { ...draft, pack: { ...draft.pack, typographyLight: {} } });
    expect(resolveThemeGallery(configSchema.parse({ themes: themesInputSchema.parse(light) }).themes).find((r) => r.key === mariana.key)!.pack).toMatchObject({ typographyLight: {} });
  });

  it("adds a new theme at the end, once it has a name", () => {
    // Blank (#1390), as My account's New theme is: not a copy of Default.
    // And not called anything (#1393): Add put an "Untitled theme" before
    // every visitor.
    const blank = newThemeDraft();
    expect(blank).toEqual({ pack: blankTheme(""), hidden: false });
    expect(validateTheme(blank)).toBe("It needs a name.");
    expect(validateTheme({ ...blank, pack: { ...blank.pack, name: "  " } })).toBe("It needs a name.");
    const draft = { ...blank, pack: { ...blank.pack, name: "Harbour" } };
    expect(validateTheme(draft)).toBeNull();
    const list = withNewTheme([], "custom-1", draft);
    expect(names(list).at(-1)).toBe("Harbour");
    expect(names(list).slice(0, -1)).toEqual(shipped.map((r) => r.pack.name));
    // A second one doesn't share the name.
    expect(names(withNewTheme(list, "custom-2", draft)).at(-1)).toBe("Harbour 2");
  });

  // #1353: two themes could go by one name, and couldn't be told apart.
  it("won't have a theme renamed to another's name", () => {
    const named = (name: string) => ({ ...draftOfTheme(mariana), pack: { ...mariana.pack, name } });
    const others = shipped.filter((r) => r.key !== mariana.key).map((r) => r.pack.name);
    expect(validateTheme(named("Outrun"), others, "Mariana")).toBe("Another theme is called “Outrun”.");
    // However it's written: a name that's added is numbered by the same rule.
    expect(validateTheme(named(" outrun "), others, "Mariana")).toBe("Another theme is called “outrun”.");
    expect(validateTheme(named("Outrun 2"), others, "Mariana")).toBeNull();
    expect(validateTheme(named("mariana"), others, "Mariana")).toBeNull();
    // Two of one name from before this can each still be edited.
    expect(nameTaken("Outrun", others, "Outrun")).toBe(false);
    expect(validateTheme(named("Hearth"), others, "Outrun")).toBe("Another theme is called “Hearth”.");
  });

  it("numbers a copy of a copy as the next one", () => {
    const first = withCopy([], mariana.key, mariana.pack);
    const again = (from: typeof first) => {
      const r = resolveThemeGallery(from.list).find((x) => x.key === from.key)!;
      return withCopy(from.list, r.key, r.pack);
    };
    const second = again(first);
    expect(second.name).toBe("Mariana copy 2");
    expect(again(second).name).toBe("Mariana copy 3");
  });

  it("puts a copy straight after the theme it copies", () => {
    const { list, name } = withCopy([], mariana.key, mariana.pack);
    expect(name).toBe("Mariana copy");
    const order = names(list);
    expect(order[order.indexOf("Mariana") + 1]).toBe("Mariana copy");
    // The copy is the admin's own.
    expect(resolveThemeGallery(list).find((r) => r.pack.name === "Mariana copy")!.builtin).toBeUndefined();
  });

  it("resets a built-in to what it shipped as, keeping its place and whether it is hidden", () => {
    const draft = draftOfTheme(mariana);
    const edited = withTheme(withMove([], mariana.key, 0), mariana.key, {
      hidden: true,
      pack: { ...draft.pack, dark: { ...draft.pack.dark, background: "#123456" } },
    });
    const reset = resolveThemeGallery(withReset(edited, mariana.key));
    expect(reset[0]).toMatchObject({ key: mariana.key, edited: false, hidden: true });
    expect(reset[0].pack.dark).toEqual(mariana.pack.dark);
  });

  // Reset gave a second theme the name (#1353).
  it("resets a built-in under the name it has, when another theme has taken its own", () => {
    const draft = draftOfTheme(mariana);
    const renamed = withTheme([], mariana.key, { ...draft, pack: { ...draft.pack, name: "Sea" } });
    const { list, key } = { key: "mine", list: withNewTheme(renamed, "mine", { ...draft, pack: { ...draft.pack, name: "Mariana" } }) };
    expect(resolveThemeGallery(list).find((r) => r.key === key)!.pack.name).toBe("Mariana");
    const reset = resolveThemeGallery(withReset(list, mariana.key)).find((r) => r.key === mariana.key)!;
    expect(reset).toMatchObject({ edited: false, pack: { name: "Sea", dark: mariana.pack.dark } });
    const hidden = withTheme(withReset(list, mariana.key), mariana.key, { ...draftOfTheme(reset), hidden: true });
    expect(resolveThemeGallery(hidden).find((r) => r.key === mariana.key)).toMatchObject({ hidden: true, pack: { name: "Sea" } });
    // Free again, it's the built-in's.
    expect(names(withReset(renamed, mariana.key))).toContain("Mariana");
  });

  it("moves a theme, and hides or shows one, without touching the others", () => {
    const last = shipped.at(-1)!;
    expect(names(withMove([], last.key, 0))[0]).toBe(last.pack.name);
    expect(withMove([], last.key, 99)).toEqual([]);
    const hidden = withHidden([], mariana.key, true);
    expect(resolveThemeGallery(hidden).filter((r) => r.hidden).map((r) => r.pack.name)).toEqual(["Mariana"]);
    expect(resolveThemeGallery(withHidden(hidden, mariana.key, false)).some((r) => r.hidden)).toBe(false);
  });

  it("gives each section a line on what it holds", () => {
    const s = themeSummaries(draftOfTheme(mariana), "dark", "Site default");
    expect(s.look).toMatch(/ · /);
    // A theme with no fonts or type settings of its own is worn in the site's.
    expect(s.fonts).toBe("The site's own");
    const typed = (pack: Partial<typeof mariana.pack>, mode: "dark" | "light" = "dark") => themeSummaries({ pack: { ...mariana.pack, ...pack }, hidden: false }, mode, null).fonts;
    expect(typed({ font: "lora", typography: { textSize: "large" } })).toBe("Lora · Large text");
    // Its own type settings, all standard, aren't the site's: the line says which.
    expect(typed({ typography: {} })).toBe("Standard text and headings");
    expect(typed({ font: "lora", typography: {} })).toBe("Lora · Standard text and headings");
    // The light look's, where it has its own, else dark's.
    expect(typed({ typography: { textSize: "large" }, typographyLight: {} }, "light")).toBe("Standard text and headings");
    expect(typed({ typography: { textSize: "large" } }, "light")).toBe("Large text");
    expect(s.tune).toBe("Not adjusted");
    expect(themeSummaries({ pack: { ...mariana.pack, density: "compact" }, hidden: false }, "dark", null).tune).toBe("Compact");
    // Its icons, the same way (#832).
    expect(s.icons).toBe("The site's own");
    const icons = (icons: typeof mariana.pack.icons) => themeSummaries({ pack: { ...mariana.pack, icons }, hidden: false }, "dark", null).icons;
    expect(icons({})).toBe("Standard icons");
    expect(icons({ color: "accent", shape: "circle" })).toBe("Accent icons · In a circle");
    expect(s.gallery).toBe("Site default · Shown to visitors");
    expect(themeSummaries({ ...draftOfTheme(mariana), hidden: true }, "light", null).gallery).toBe("Hidden from visitors");
    expect(themeSummaries(draftOfTheme(mariana), "light", "Light mode look").gallery).toBe("Light mode look · Shown to visitors");
  });

  it("states how the site uses the gallery in one line", () => {
    const settings = settingsSchema.parse({});
    expect(siteLookLine(settings, { name: "Mariana" })).toEqual([
      "Site default: Mariana, follows the device",
      "Day and night: off",
      "Visitors can change: everything",
    ]);
    // Light mode's own, which is the site's as much (#937).
    expect(siteLookLine(settings, { name: "Mariana", light: "Hearth" })[0]).toBe("Site default: Mariana (Hearth in light mode), follows the device");
    const scheduled = settingsSchema.parse({ theme: { mode: "dark" }, themeSchedule: { enabled: true, mode: "fixed" }, visitorTheming: "none" });
    expect(siteLookLine(scheduled, {})).toEqual([
      "Site default: a custom look, dark mode",
      "Day and night: 7:00 AM and 7:00 PM",
      "Visitors can change: nothing",
    ]);
    expect(siteLookLine(scheduled, {}, "24h")[1]).toBe("Day and night: 07:00 and 19:00");
    // And which themes those are (#1347): the default's where it has none.
    expect(siteLookLine(scheduled, { name: "Mariana", day: "Observatory", night: "Outrun" }, "24h")[1]).toBe("Day and night: Observatory from 07:00, Outrun from 19:00");
    expect(siteLookLine(scheduled, { name: "Mariana", night: "Outrun" }, "24h")[1]).toBe("Day and night: Mariana from 07:00, Outrun from 19:00");
    expect(siteLookLine(scheduled, { name: "Mariana", day: "Outrun", night: "Outrun" }, "24h")[1]).toContain("both Outrun");
  });
});
