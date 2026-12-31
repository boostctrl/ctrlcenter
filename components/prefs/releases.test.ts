import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { RELEASES, about, openHome, type Browser } from "@/lib/__fixtures__/open";
import { accountPrefsScript } from "@/lib/account-prefs-keys";
import { readCalendarMemory } from "@/lib/calendar-page";
import { boardForPath } from "@/lib/board-theme";
import { FONT_IDS } from "@/lib/fonts";
import * as prefs from "@/lib/prefs";
import { parseLook, parseRead } from "@/lib/reading";
import { DENSITY_IDS, DESIGN_IDS, SCENE_IDS, packFields, packKey } from "@/lib/theme";
import { themePaint, type PaintDefaults } from "@/lib/theme-paint";
import { siteLookOf } from "./siteLook";

// What browsers and accounts kept of each release (#1460), loaded by today's
// code: none of the `ctrlcenter:*` keys has a version, and each loader falls
// back to a default over what it doesn't know, so a design or a scene retired
// would quietly undo someone's choice. Each browser was a real one on the
// release's own pages (lib/__fixtures__/README.md), and what those pages
// painted and opened is what today's have to.

const IDS = { design: DESIGN_IDS, scene: SCENE_IDS, font: FONT_IDS, density: DENSITY_IDS };
const K = (name: string) => `ctrlcenter:${name}`;

// Each key by the loader that reads it...
const LOADERS: Record<string, (raw: string) => unknown> = {
  [K("prefs")]: prefs.loadPrefs,
  [K("favorites")]: prefs.loadFavorites,
  [K("dashboard")]: prefs.loadDashboard,
  [K("activeTheme")]: () => ({ ...prefs.loadActiveTheme(), names: prefs.loadActiveThemeNames(), from: prefs.loadPutOn() }),
  [K("themes")]: prefs.loadThemes,
  [K("accent")]: prefs.loadAccentOverride,
  [K("design")]: prefs.loadDesign,
  [K("scene")]: prefs.loadScene,
  [K("tune")]: prefs.loadTune,
  [K("scene-fx")]: prefs.loadSceneFx,
  [K("heading")]: prefs.loadHeadingFont,
  [K("status")]: prefs.loadStatusColors,
  // No picture, over an admin's, is kept as an empty address.
  [K("wallpaper")]: () => Object.fromEntries(Object.entries(prefs.loadWallpaper()).map(([mode, w]) => [mode, w === "none" ? { src: "" } : w])),
  [K("typography")]: prefs.loadTypography,
  [K("icons")]: prefs.loadIcons,
  [K("density")]: prefs.loadDensity,
  [K("pack")]: prefs.loadPackChoice,
  [K("font")]: prefs.loadFont,
  [K("text-size")]: prefs.loadTextSize,
  [K("motion")]: () => (prefs.loadReduceMotion() ? "reduce" : null),
  [K("schedule")]: () => (prefs.loadFollowSchedule() ? null : "off"),
  [K("calendar")]: readCalendarMemory,
  [K("reading:read")]: parseRead,
  [K("reading:feeds")]: parseRead,
  [K("reading:look")]: parseLook,
};
// ... and the rest: one word or a mark, read as it is, or a component's own,
// with a test beside it. A new key goes in one list or the other.
const OTHERS = ["theme", "account", "visitor", "prefs-own", "prefs-pending", "announcement", "signin-name", "sections", "theme-own-colors", "wallpaper-tone", "wall-screen", "torrent-sort", "reading:places"].map(K);

// Marks on the page that are no look: that the script has run, and, in 3.7,
// that something is pinned, which a wall screen has counted by its board since.
const MARKS = ["data-theme-boot", "data-pins"];

// Every value of `want` that isn't in `got`, by its path.
function missing(want: unknown, got: unknown, at = ""): string[] {
  if (want && typeof want === "object") return Object.entries(want).flatMap(([k, w]) => missing(w, (got as Record<string, unknown> | null)?.[k], `${at}.${k}`));
  return want === got || (want === null && got === undefined) ? [] : [`${at}: ${JSON.stringify(want)} is ${JSON.stringify(got)}`];
}

class Store {
  constructor(readonly kept: Map<string, string>) {}
  getItem = (k: string) => this.kept.get(k) ?? null;
  setItem = (k: string, v: string) => void this.kept.set(k, String(v));
  removeItem = (k: string) => void this.kept.delete(k);
}
const inBrowser = (storage: Record<string, string>) => {
  const store = new Store(new Map(Object.entries(storage)));
  vi.stubGlobal("window", { localStorage: store });
  return store;
};
const all = (store: Store) => Object.fromEntries([...store.kept].sort(([a], [b]) => (a < b ? -1 : 1)));

describe.each(RELEASES.filter((r) => about(r).browsers))("a browser from %s", (release) => {
  let home: ReturnType<typeof openHome>;
  let config: Awaited<ReturnType<(typeof import("@/lib/config"))["readConfigInternal"]>>;
  let readStoredPrefs: (typeof import("@/lib/account-prefs"))["readStoredPrefs"];
  let startBoardOf: (typeof import("@/lib/account-prefs"))["startBoardOf"];
  const browsers = Object.entries(about(release).browsers!);

  beforeAll(async () => {
    home = openHome(release);
    config = await (await import("@/lib/config")).readConfigInternal();
    ({ readStoredPrefs, startBoardOf } = await import("@/lib/account-prefs"));
  });
  afterAll(() => home.close());
  afterEach(() => vi.unstubAllGlobals());

  it.each(browsers)("paints the same page for the %s", (_who, browser: Browser) => {
    const { defaultTheme, packs } = siteLookOf(config.settings, config.themes);
    const site = { ...defaultTheme, policy: browser.policy, ...(browser.policy === "packs" ? { packs: packs.map((p) => ({ ...packFields(p), key: packKey(p) })) } : {}) } as PaintDefaults;
    for (const scheme of ["dark", "light"] as const) {
      const now = themePaint.computePaint(themePaint.readStored(inBrowser(browser.storage), site, IDS, scheme === "dark"));
      const classes = [`design-${now.design}`, `scene-${now.scene}`, `font-${now.font}`, ...(now.headingFont ? [`heading-${now.headingFont}`] : []), ...(now.dark ? [] : ["theme-light"])];
      const attrs = Object.fromEntries(Object.entries(browser.painted[scheme].attrs).filter(([name]) => !MARKS.includes(name)));
      // All it was painted with; what today's page says besides is new.
      expect(classes, scheme).toEqual(expect.arrayContaining(browser.painted[scheme].classes));
      expect(now.vars, scheme).toMatchObject(browser.painted[scheme].vars);
      expect(now.attrs, scheme).toMatchObject(attrs);
    }
  });

  it.each(browsers)("has every choice the %s made", (_who, browser: Browser) => {
    inBrowser(browser.storage);
    for (const [key, raw] of Object.entries(browser.storage)) {
      if (!(key in LOADERS)) {
        expect(OTHERS).toContain(key);
        continue;
      }
      const want: unknown = /^[[{"]/.test(raw) ? JSON.parse(raw) : raw;
      expect(missing(want, LOADERS[key](raw), key)).toEqual([]);
    }
  });

  const { sam, own } = about(release).browsers!;
  it.runIf(sam)("brings an account's choices to its page, and opens its start board", async () => {
    const stored = (await readStoredPrefs("sam"))!;
    const kept = Object.fromEntries(Object.entries(sam.storage).filter(([key]) => stored.values[key as keyof typeof stored.values] !== undefined));
    expect(stored.values).toEqual(kept);
    const start = await startBoardOf({ account: { id: "sam" } });
    const board = boardForPath("/", config.boards, { account: config.auth.users!.find((u) => u.id === "sam")!, isAdmin: false }, start);
    expect(sam.opens.headings[0]).toBe(board?.name);

    // The page's own script, in the browser as it was and in a new one.
    const load = (storage: Record<string, string>) => {
      const store = inBrowser(storage);
      vi.stubGlobal("document", { documentElement: { setAttribute: () => {} } });
      new Function(accountPrefsScript(JSON.stringify({ id: "sam", values: stored.values, changed: stored.changed })))();
      return all(store);
    };
    // An account is greeted by its own name, and its preferences hold none
    // since 3.7: 3.6 could keep one there.
    const greeted = (kept: Record<string, unknown>) => ({ ...kept, [K("prefs")]: String(kept[K("prefs")]).replace(/"greetingName":"[^"]*",?/, "") });
    expect(load(sam.storage)).toEqual(greeted(sam.storage));
    expect(load({})).toMatchObject(greeted(stored.values));
    // A browser told to keep its own: only the dashboard is the account's.
    if (own) expect(load(own.storage)).toEqual(own.storage);
  });
});

it("has a snapshot of each release the checks are about", () => {
  expect(RELEASES.filter((r) => about(r).browsers)).toEqual(expect.arrayContaining(["3.4", "3.7", "3.9"]));
});
