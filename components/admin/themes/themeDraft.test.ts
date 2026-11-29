import { describe, it, expect } from "vitest";
import { settingsSchema } from "@/lib/schema";
import { resolveThemeGallery } from "@/lib/theme";
import {
  draftOfTheme,
  newThemeDraft,
  siteLookLine,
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
    // Every other theme is there, in the gallery's order.
    expect(names(edited)).toEqual(shipped.map((r) => (r.key === mariana.key ? "Mariana Deep" : r.pack.name)));
  });

  it("adds a new theme at the end, under a name of its own", () => {
    const draft = newThemeDraft(shipped);
    expect(draft.pack.name).toBe("New theme");
    const list = withNewTheme([], "custom-1", draft);
    expect(names(list).at(-1)).toBe("New theme");
    expect(names(list).slice(0, -1)).toEqual(shipped.map((r) => r.pack.name));
    // A second one doesn't share the name.
    expect(newThemeDraft(resolveThemeGallery(list)).pack.name).toBe("New theme 2");
    expect(validateTheme({ ...draft, pack: { ...draft.pack, name: "  " } })).toBe("It needs a name.");
    expect(validateTheme(draft)).toBeNull();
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

  it("moves a theme, and hides or shows one, without touching the others", () => {
    const last = shipped.at(-1)!;
    expect(names(withMove([], last.key, 0))[0]).toBe(last.pack.name);
    expect(withMove([], last.key, 99)).toEqual([]);
    const hidden = withHidden([], mariana.key, true);
    expect(resolveThemeGallery(hidden).filter((r) => r.hidden).map((r) => r.pack.name)).toEqual(["Mariana"]);
    expect(resolveThemeGallery(withHidden(hidden, mariana.key, false)).some((r) => r.hidden)).toBe(false);
  });

  it("gives each section a line on what it holds", () => {
    const s = themeSummaries(draftOfTheme(mariana), "dark", true);
    expect(s.look).toMatch(/ · /);
    expect(s.fonts).toBe("Visitor's choice");
    expect(s.tune).toBe("As the design ships");
    expect(s.gallery).toBe("Site default · Shown to visitors");
    expect(themeSummaries({ ...draftOfTheme(mariana), hidden: true }, "light", false).gallery).toBe("Hidden from visitors");
  });

  it("states how the site uses the gallery in one line", () => {
    const settings = settingsSchema.parse({});
    expect(siteLookLine(settings, "Mariana")).toEqual([
      "Site default: Mariana, follows the device",
      "Day and night: off",
      "Visitors can change: everything",
    ]);
    const scheduled = settingsSchema.parse({ theme: { mode: "dark" }, themeSchedule: { enabled: true, mode: "fixed" }, visitorTheming: "none" });
    expect(siteLookLine(scheduled, null)).toEqual([
      "Site default: a custom look, dark mode",
      "Day and night: 07:00 and 19:00",
      "Visitors can change: nothing",
    ]);
  });
});
