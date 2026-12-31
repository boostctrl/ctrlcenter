import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema, type ThemeEntryConfig } from "@/lib/schema";
import { BASE_THEMES, blankTheme, resolveThemeGallery } from "@/lib/theme";
import { applyGalleryPatch } from "@/lib/theme-patch";
import { followGallery, galleryPacks } from "@/lib/site-theme";
import type { IconStyle } from "@/lib/icon-style";

// How the site draws icons (#832), which a theme's own start as.
let siteIcons: IconStyle | null = null;
// Whether it's day or night here, where the site keeps to them.
let phase: "day" | "night" | null = null;
// The look the page has, once what this browser holds is read.
let page: { hydrated: boolean; resolvedMode: "dark" | "light" } = { hydrated: true, resolvedMode: "dark" };

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ ...page, surfaceIsLight: false, defaultFontFor: () => "jakarta", defaultHeadingFontFor: () => null, defaultTypographyFor: () => null, ownFontFor: () => "jakarta", ownHeadingFontFor: () => null, ownTypographyFor: () => null, ownDensityFor: () => "comfortable", ownIconsFor: () => siteIcons, themeSchedule: phase && { phase, follow: true, setFollow: () => {} } }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => "/admin/themes",
}));

const { default: AdminShell } = await import("../AdminShell");
const { default: ThemesPage } = await import("../pages/ThemesPage");

// The Themes gallery (#587): compact tiles, each opening the shared in-place
// editor under its own row.
const shipped = resolveThemeGallery([]);
const mariana = shipped.find((r) => r.pack.name === "Mariana")!;

function mount(themes: ThemeEntryConfig[] = [], preset = mariana.key, theme: Record<string, unknown> = {}, settings: Record<string, unknown> = {}) {
  const config = configSchema.parse({ settings: { theme: { preset, ...theme }, ...settings } });
  start = themes;
  return render(
    <AdminShell
      initial={{
        apps: [],
        bookmarks: [],
        settings: config.settings,
        widgets: config.widgets,
        boards: config.boards,
        groups: [],
        integrations: [],
        themes,
        twoFactorEnabled: false,
      }}
      account={{ id: "admin", name: "Admin" }}
    >
      <ThemesPage />
    </AdminShell>
  );
}

// What was PUT, oldest first, by address.
let puts: Record<string, unknown[]>;
const patches = () => (puts["/api/themes"] ?? []) as Parameters<typeof applyGalleryPatch>[1][];
// The gallery as the server has it after each.
let start: ThemeEntryConfig[] = [];
const lists = () => {
  let list = start;
  return patches().map((patch) => (list = applyGalleryPatch(list, patch)));
};
// The site's look once the server has stored them: it keeps the site's copy of
// its theme in step, in the same write (lib/config/themes.ts, #937).
const siteLook = (theme: Record<string, unknown> = {}) =>
  lists().reduce(
    (look, list, i, all) => followGallery(look, galleryPacks(all[i - 1] ?? []), galleryPacks(list)),
    configSchema.parse({ settings: { theme: { preset: mariana.key, ...theme } } }).settings.theme
  );
const settingsSaves = () => (puts["/api/settings"] ?? []) as { theme?: Record<string, unknown> }[];
const tiles = () => [...document.querySelectorAll<HTMLElement>("[data-card] [data-row-open]")].map((b) => b.textContent);
const tileOf = (name: string) => screen.getByRole("button", { name: `Edit ${name}` }).closest<HTMLElement>("[data-card]")!;
const editorOf = (name: string) => screen.getByRole("region", { name });

beforeEach(() => {
  puts = {};
  window.localStorage.clear();
  siteIcons = null;
  phase = null;
  page = { hydrated: true, resolvedMode: "dark" };
  window.history.replaceState(null, "", "/admin/themes");
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") (puts[url] ??= []).push(JSON.parse(String(init.body)));
      return Response.json({ ok: true });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("Themes: the gallery (#587)", () => {
  it("shows every theme as a compact tile, with what the site does with it", () => {
    mount();
    expect(tiles()).toEqual(shipped.map((r) => r.pack.name));
    // No editor is open until a tile is pressed.
    expect(screen.queryByRole("region", { name: /^Edit / })).toBeNull();
    within(tileOf("Mariana")).getByText("Site default");
    screen.getByText(/^Site default: Mariana, follows the device · Day and night: off · Visitors can change: everything\./);
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Site look" }).getAttribute("href")).toBe("/admin/look");
  });

  it("opens a tile's editor straight after it, and the tile closes it again", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const editor = editorOf("Edit Mariana");
    const cards = [...document.querySelectorAll("[data-card]")];
    const at = cards.findIndex((c) => c.getAttribute("data-card") === mariana.key);
    expect(cards[at].compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(editor.compareDocumentPosition(cards[at + 1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(editor.parentElement!.className).toContain("col-span-full");
    expect(within(editor).getAllByRole("tab").map((t) => t.textContent!.replace(/[A-Z].*$/, (m) => m.split(/(?=[A-Z])/)[0]))).toEqual([
      "Look",
      "Fonts",
      "Fine-tune",
      "Icons",
      "Gallery",
    ]);
    const tile = screen.getByRole("button", { name: "Close Mariana" });
    expect(tile.getAttribute("aria-expanded")).toBe("true");
    await user.click(tile);
    expect(screen.queryByRole("region", { name: "Edit Mariana" })).toBeNull();
  });

  it("saves an edit by itself, the tile following it as it is made", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const editor = editorOf("Edit Mariana");
    await user.type(within(editor).getByLabelText("Name"), " Deep");
    // The tile reads the new name before anything is stored.
    screen.getByRole("button", { name: "Close Mariana Deep" });
    expect(lists()).toHaveLength(0);
    await waitFor(() => expect(lists()).toHaveLength(1), { timeout: 2000 });
    // The whole gallery goes out, this theme now a pack of its own.
    expect(lists()[0]).toHaveLength(shipped.length);
    expect(lists()[0].find((e) => e.key === mariana.key)).toMatchObject({ name: "Mariana Deep", builtin: mariana.builtin });
    await within(editor).findByText("Saved");
    // Edited, a built-in can be reset.
    within(editor).getByRole("button", { name: "Reset to original" });
  });

  it("edits the look the header switch names", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const editor = editorOf("Edit Mariana");
    within(editor).getByText("Colors of the dark look");
    // From beside the colors too: on a phone the switch in the header has
    // scrolled away by then (#1371).
    await user.click(within(editor).getByRole("button", { name: "Switch to the light look" }));
    within(editor).getByText("Colors of the light look");
    expect(within(editor).getByRole("button", { name: "light" }).getAttribute("aria-pressed")).toBe("true");
    within(editor).getByRole("button", { name: "Switch to the dark look" });
    await user.selectOptions(within(editor).getByLabelText("Design"), "flat");
    await waitFor(() => expect(lists()).toHaveLength(1), { timeout: 2000 });
    // Light diverges; dark keeps its design.
    expect(lists()[0].find((e) => e.key === mariana.key)).toMatchObject({ designLight: "flat", design: mariana.pack.design });
  });

  // The try-out of #937: a choice saves at once, and a reload, or a look at
  // another page, left nothing to go back to.
  it("has a theme's own colors to go back to after a reload, and a built-in's original ones at least", async () => {
    const user = userEvent.setup();
    const palette = (name: string) => BASE_THEMES.find((p) => p.name === name)!;
    const open = async (theme: string) => {
      await user.click(screen.getByRole("button", { name: `Edit ${theme}` }));
      const editor = within(editorOf(`Edit ${theme}`));
      await user.click(editor.getByRole("button", { name: /^Palette / }));
      return { editor, tile: (name: string) => within(editor.getByRole("group", { name: "Palette" })).queryByRole("button", { name }) };
    };
    const saved = (name: string) => lists().at(-1)?.find((t) => t.name === name);
    const den: ThemeEntryConfig = { ...mariana.pack, builtin: undefined, key: "t-den", name: "Den", dark: { ...mariana.pack.dark, accentFrom: "#ff0055" } };
    const first = mount([den]);
    await user.click((await open("Den")).tile("Navy")!);
    await waitFor(() => expect(saved("Den")?.dark).toEqual(palette("Navy").dark), { timeout: 2000 });
    first.unmount();

    // As the server has it now, and Outrun as another browser recolored it.
    const outrun = shipped.find((r) => r.pack.name === "Outrun")!.pack;
    mount([{ ...den, dark: palette("Navy").dark, light: palette("Navy").light }, { builtin: "Outrun", key: "Outrun", dark: palette("Fjord").dark, light: palette("Fjord").light }]);
    const again = await open("Den");
    expect(again.tile("Original colors")).toBeNull();
    await user.click(again.tile("Its own colors")!);
    await waitFor(() => expect(saved("Den")).toMatchObject({ dark: den.dark, light: den.light }), { timeout: 2000 });
    // Escape closes the tiles, and the editor only once they're closed.
    await user.keyboard("{Escape}");
    expect(again.editor.queryByRole("group", { name: "Palette" })).toBeNull();
    expect(document.activeElement).toBe(again.editor.getByRole("button", { name: /^Palette / }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Edit Den" })).toBeNull();

    const other = await open("Outrun");
    expect(other.tile("Its own colors")).toBeNull();
    await user.click(other.tile("Original colors")!);
    await waitFor(() => expect(resolveThemeGallery(lists().at(-1)!).find((r) => r.pack.name === "Outrun")!.pack).toMatchObject({ dark: outrun.dark, light: outrun.light }), { timeout: 2000 });
  }, 20_000);

  // The review of #937: what was kept outlived a reset and a theme never
  // added, and wasn't there at all where the browser refused to store it.
  it("keeps a theme's own colors where the browser won't, and forgets them with a reset or a theme left unadded", async () => {
    const user = userEvent.setup();
    const palettes = async (region: string) => {
      const editor = within(editorOf(region));
      await user.click(editor.getByRole("button", { name: /^Palette / }));
      return (name: string) => within(editor.getByRole("group", { name: "Palette" })).queryByRole("button", { name });
    };
    // Pewter, a palette, is what Ledger ships in.
    mount([{ builtin: "Ledger", key: "Ledger", dark: { ...shipped.find((r) => r.pack.name === "Ledger")!.pack.dark, accentFrom: "#ff0055" } }]);
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await user.click(screen.getByRole("button", { name: "Edit Ledger" }));
    await user.click((await palettes("Edit Ledger"))("Navy")!);
    const toggle = within(editorOf("Edit Ledger")).getByRole("button", { name: /^Palette / });
    await user.click(toggle);
    const tile = await palettes("Edit Ledger");
    expect(tile("Its own colors")).not.toBeNull();
    full.mockRestore();
    await user.click(within(editorOf("Edit Ledger")).getByRole("button", { name: "Reset to original" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Reset" }));
    await waitFor(() => expect(tile("Pewter")?.getAttribute("aria-pressed")).toBe("true"));
    expect(tile("Its own colors")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Close Ledger" }));

    for (const started of [1, 2]) {
      await user.click(screen.getByRole("button", { name: "New theme" }));
      expect(localStorage.getItem("ctrlcenter:theme-own-colors")).toBeNull();
      if (started === 2) break;
      // It starts in Mono's, a palette's (#1390): changed by hand, they're its own.
      fireEvent.change(within(editorOf("New theme")).getByLabelText("Background"), { target: { value: "#123456" } });
      await user.click((await palettes("New theme"))("Navy")!);
      expect(localStorage.getItem("ctrlcenter:theme-own-colors")).toContain('"new"');
      await user.click(within(editorOf("New theme")).getByRole("button", { name: "Cancel" }));
      const discard = screen.queryByRole("button", { name: /^Discard/ });
      if (discard) await user.click(discard);
    }
  }, 20_000);

  // #1371: it opened on Dark, on a light page too.
  it("opens on the look the page has, then on the one last chosen", async () => {
    const user = userEvent.setup();
    page = { hydrated: true, resolvedMode: "light" };
    const { unmount } = mount();
    const looks = (region: string) => {
      const editor = within(editorOf(region));
      const on = (name: string) => editor.getByRole("button", { name }).getAttribute("aria-pressed");
      return { dark: on("dark"), light: on("light"), press: (name: string) => user.click(editor.getByRole("button", { name })) };
    };
    await user.click(screen.getByRole("button", { name: "Edit Outrun" }));
    expect(looks("Edit Outrun")).toMatchObject({ dark: "false", light: "true" });
    await looks("Edit Outrun").press("dark");
    await user.click(screen.getByRole("button", { name: "Close Outrun" }));
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    expect(looks("Edit Mariana")).toMatchObject({ dark: "true", light: "false" });
    unmount();
    page = { hydrated: true, resolvedMode: "dark" };
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Outrun" }));
    expect(looks("Edit Outrun")).toMatchObject({ dark: "true", light: "false" });
  });

  // #1371: open, the palettes were two screens of a phone, where the scenes
  // are no taller than a list.
  it("keeps the open palettes within a list's height, as the scenes are", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Outrun" }));
    const editor = within(editorOf("Edit Outrun"));
    const panel = async (name: RegExp) => {
      const field = editor.getByRole("button", { name });
      await user.click(field);
      return document.getElementById(field.getAttribute("aria-controls")!)!;
    };
    const palettes = await panel(/^Palette /);
    expect(palettes.className).toContain("overflow-y-auto");
    const limit = (el: Element) => [...el.classList].filter((c) => c.startsWith("max-h-"));
    expect(limit(palettes)).toHaveLength(1);
    const palettesLimit = limit(palettes);
    await user.click(editor.getByRole("tab", { name: /^Look/ }));
    expect(limit(await panel(/^Scene /))).toEqual(palettesLimit);
  });

  // #937: a palette was only in the theme builder of My account.
  it("takes a palette's colors for both looks, and says when they're changed", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Outrun" }));
    let editor = within(editorOf("Edit Outrun"));
    const outrun = shipped.find((r) => r.pack.name === "Outrun")!.pack;
    const saved = () => lists().at(-1)?.find((t) => t.name === "Outrun");
    const field = () => editor.getByRole("button", { name: /^Palette / });
    const tile = (name: string) => within(editor.getByRole("group", { name: "Palette" })).getByRole("button", { name });
    expect(field().textContent).toContain("Original colors");
    expect(field().getAttribute("aria-expanded")).toBe("false");
    await user.click(field());
    expect(tile("Original colors").getAttribute("aria-pressed")).toBe("true");
    // The scene is the theme's own here: a palette doesn't turn it down.
    expect(editor.queryByText(/scene turned down/)).toBeNull();
    await user.click(tile("Ink"));
    const ink = BASE_THEMES.find((p) => p.name === "Ink")!;
    await waitFor(() => expect(saved()).toMatchObject({ dark: ink.dark, light: ink.light, scene: outrun.scene }), { timeout: 2000 });
    expect(field().textContent).toContain("Ink");
    expect(tile("Ink").getAttribute("aria-pressed")).toBe("true");
    editor.getByText(/Black and white read best over a Paper & texture scene, or none\./);
    // Those are a kind of scene in the Scene field.
    await user.click(editor.getByRole("button", { name: /^Scene / }));
    editor.getByRole("group", { name: "Paper & texture" });
    await user.click(editor.getByRole("button", { name: /^Scene / }));
    await user.click(tile("Navy"));
    expect(editor.queryByText(/Black and white read best/)).toBeNull();
    // The ones it came with are still there to go back to, however many are
    // tried, and once the editor's been closed.
    await waitFor(() => expect(saved()).toMatchObject({ scene: outrun.scene, dark: BASE_THEMES.find((p) => p.name === "Navy")!.dark }), { timeout: 2000 });
    await user.click(editor.getAllByRole("button", { name: "Close" })[0]);
    await user.click(screen.getByRole("button", { name: "Edit Outrun" }));
    editor = within(editorOf("Edit Outrun"));
    expect(field().textContent).toContain("Navy");
    await user.click(field());
    await user.click(tile("Original colors"));
    // As shipped again, and stored as that.
    await waitFor(() => expect(lists().at(-1)!.find((t) => t.key === "Outrun")).toEqual({ key: "Outrun", builtin: "Outrun" }), { timeout: 2000 });
    expect(field().textContent).toContain("Original colors");
    // Changed by hand, a palette's are its own.
    await user.click(tile("Navy"));
    fireEvent.change(editor.getByLabelText("Background"), { target: { value: "#123456" } });
    expect(field().textContent).toContain("Its own colors");
    await user.click(tile("Ink"));
    await user.click(tile("Its own colors"));
    expect(editor.getByLabelText<HTMLInputElement>("Background").value).toBe("#123456");
    // Beside the original ones, which don't take their place.
    await user.click(tile("Original colors"));
    expect(tile("Its own colors").getAttribute("aria-pressed")).toBe("false");
    await user.click(tile("Ink"));
    expect(tile("Original colors").getAttribute("aria-pressed")).toBe("false");
    await user.click(tile("Its own colors"));
    expect(editor.getByLabelText<HTMLInputElement>("Background").value).toBe("#123456");
    // A copy has them too.
    await user.click(tile("Ink"));
    await user.click(editor.getByRole("button", { name: "Duplicate" }));
    await screen.findByText("Added “Outrun copy”");
    const copy = lists().at(-1)!.find((t) => t.name === "Outrun copy")!.key!;
    expect(JSON.parse(localStorage.getItem("ctrlcenter:theme-own-colors")!)[copy].dark.background).toBe("#123456");
  }, 15_000);

  // #1347: a palette over an accent of one color brought its gradient back,
  // and there was no way to ask for one color but to set both alike.
  it("has an accent in one color or two, and keeps to one through a palette", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Outrun" }));
    const editor = within(editorOf("Edit Outrun"));
    const outrun = shipped.find((r) => r.pack.name === "Outrun")!.pack;
    const navy = BASE_THEMES.find((p) => p.name === "Navy")!;
    const saved = () => resolveThemeGallery(lists().at(-1) ?? []).find((r) => r.key === "Outrun")!.pack;
    const style = (name: string) => within(editor.getByRole("group", { name: "Accent style" })).getByRole("button", { name });
    const pick = (name: string) => user.click(within(editor.getByRole("group", { name: "Palette" })).getByRole("button", { name }));
    expect(style("Gradient").getAttribute("aria-pressed")).toBe("true");
    editor.getByLabelText("Accent end");
    await user.click(style("Solid"));
    expect(editor.queryByLabelText("Accent end")).toBeNull();
    fireEvent.change(editor.getByLabelText("Accent"), { target: { value: "#ff0055" } });
    await waitFor(() => expect(saved().dark).toEqual({ ...outrun.dark, accentFrom: "#ff0055", accentTo: "#ff0055" }), { timeout: 2000 });
    expect(saved().light).toEqual(outrun.light);
    await user.click(editor.getByRole("button", { name: /^Palette / }));
    await pick("Navy");
    expect(editor.getByRole("button", { name: /^Palette / }).textContent).toContain("Navy");
    await waitFor(() => expect(saved()).toMatchObject({ dark: { ...navy.dark, accentTo: navy.dark.accentFrom }, light: navy.light }), { timeout: 2000 });
    expect(style("Solid").getAttribute("aria-pressed")).toBe("true");
    // Two again: the palette's own.
    await user.click(style("Gradient"));
    await waitFor(() => expect(saved()).toMatchObject({ dark: navy.dark, light: navy.light }), { timeout: 2000 });
    // The second is kept while the one color is changed (#1371): it came back
    // as the same color twice.
    await user.click(style("Solid"));
    fireEvent.change(editor.getByLabelText("Accent"), { target: { value: "#ff0055" } });
    fireEvent.change(editor.getByLabelText("Accent"), { target: { value: "#ff0077" } });
    await user.click(style("Gradient"));
    expect(editor.getByLabelText<HTMLInputElement>("Accent end").value).toBe(navy.dark.accentTo);
    expect(editor.queryByText(/Both ends are the same color/)).toBeNull();
  }, 15_000);

  it("says why a gradient looks solid, where it has no second color to go back to", async () => {
    const user = userEvent.setup();
    mount([{ ...mariana.pack, builtin: undefined, key: "t-den", name: "Den", dark: { ...mariana.pack.dark, accentFrom: "#ff0055", accentTo: "#ff0055" } }]);
    await user.click(screen.getByRole("button", { name: "Edit Den" }));
    const editor = within(editorOf("Edit Den"));
    expect(editor.queryByText(/Both ends are the same color/)).toBeNull();
    await user.click(within(editor.getByRole("group", { name: "Accent style" })).getByRole("button", { name: "Gradient" }));
    editor.getByText("Both ends are the same color, so it looks solid. Change one of them.");
    fireEvent.change(editor.getByLabelText("Accent end"), { target: { value: "#00ff55" } });
    expect(editor.queryByText(/Both ends are the same color/)).toBeNull();
  });

  // #1347: a color changed over a palette was the only one of its own a
  // theme had to go back to, and a copy had none at all.
  it("keeps the colors a theme had before any palette, and a copy the ones it came from", async () => {
    const user = userEvent.setup();
    mount([{ ...mariana.pack, builtin: undefined, key: "t-den", name: "Den", dark: { ...mariana.pack.dark, accentFrom: "#ff0055" } }]);
    const open = async (name: string) => {
      await user.click(screen.getByRole("button", { name: `Edit ${name}` }));
      const editor = within(editorOf(`Edit ${name}`));
      await user.click(editor.getByRole("button", { name: /^Palette / }));
      return { editor, tile: (t: string) => within(editor.getByRole("group", { name: "Palette" })).queryByRole("button", { name: t }) };
    };
    const den = await open("Den");
    expect(den.tile("Its earlier colors")).toBeNull();
    await user.click(den.tile("Navy")!);
    fireEvent.change(den.editor.getByLabelText("Background"), { target: { value: "#123456" } });
    await user.click(den.tile("Ink")!);
    expect(den.tile("Its own colors")).not.toBeNull();
    await user.click(den.tile("Its earlier colors")!);
    expect(den.editor.getByLabelText<HTMLInputElement>("Accent start").value).toBe("#ff0055");
    await user.click(screen.getByRole("button", { name: "Close Den" }));

    // Outrun in Navy: its copy has no original to go back to, so it brings
    // Outrun's colors with it.
    const outrun = shipped.find((r) => r.pack.name === "Outrun")!.pack;
    const first = await open("Outrun");
    await user.click(first.tile("Navy")!);
    await user.click(first.editor.getByRole("button", { name: "Duplicate" }));
    await screen.findByRole("region", { name: "Edit Outrun copy" });
    const copy = within(editorOf("Edit Outrun copy"));
    await user.click(copy.getByRole("button", { name: /^Palette / }));
    const tiles = within(copy.getByRole("group", { name: "Palette" }));
    expect(tiles.queryByRole("button", { name: "Original colors" })).toBeNull();
    await user.click(tiles.getByRole("button", { name: "Its own colors" }));
    expect(copy.getByLabelText<HTMLInputElement>("Background").value).toBe(outrun.dark.background.toLowerCase());
  }, 20_000);
});

// #1265: the Fonts section set the dark look's fonts whichever look the
// switch named, and a theme had none for light. #824: how the type is set is
// with them, per look as well.
describe("Themes: fonts and type settings per look (#1265, #824)", () => {
  const pick = async (user: ReturnType<typeof userEvent.setup>, editor: HTMLElement, field: RegExp, font: string) => {
    await user.click(within(editor).getByRole("button", { name: field }));
    const fonts = within(editor).getByRole("group", { name: /^Fonts: / });
    await user.click(within(fonts).getByRole("button", { name: font }));
    await user.click(within(editor).getByRole("button", { name: field, expanded: true }));
  };

  it("sets the fonts of the look the header switch names, light following dark until it has its own", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const editor = editorOf("Edit Mariana");
    await user.click(within(editor).getByRole("tab", { name: /^Fonts/ }));
    // A font it leaves out is the site's, not the visitor's: that's what it's worn in.
    within(editor).getByRole("button", { name: "Font The site's own" });
    within(editor).getByRole("button", { name: "Heading font The site's own" });
    expect(within(editor).getByRole("tab", { name: /^Fonts/ }).textContent).toContain("The site's own");
    expect(editor.textContent).not.toContain("Visitor's choice");
    await pick(user, editor, /^Font /, "Inter");
    await user.click(within(editor).getByRole("button", { name: "light" }));
    // Light says whose font it has until it's given one.
    within(editor).getByRole("button", { name: "Font Same as dark (Inter)" });
    within(editor).getByRole("button", { name: "Heading font Same as dark" });
    await pick(user, editor, /^Font /, "Lora");
    await pick(user, editor, /^Heading font /, "Oswald");
    await waitFor(() => expect(lists().at(-1)?.find((e) => e.key === mariana.key)).toMatchObject({ font: "inter", fontLight: "lora", headingFontLight: "oswald" }), {
      timeout: 3000,
    });
    expect(lists().at(-1)!.find((e) => e.key === mariana.key)!.headingFont).toBeUndefined();
    // Dark's font again in light is light following dark.
    await pick(user, editor, /^Font /, "Inter");
    await waitFor(() => expect(lists().at(-1)?.find((e) => e.key === mariana.key)?.fontLight).toBeUndefined(), { timeout: 3000 });
    // The site's default look, which came from this theme, follows light
    // mode's too.
    await waitFor(
      () => {
        expect(siteLook()).toMatchObject({ headingFontLight: "oswald" });
        expect(siteLook().fontLight).toBeUndefined();
      },
      { timeout: 3000 }
    );
  }, 30_000);

  it("sets the text size, the headings and a number font with them, for the look shown", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const editor = editorOf("Edit Mariana");
    await user.click(within(editor).getByRole("tab", { name: /^Fonts/ }));
    const press = (group: string, name: string) => user.click(within(within(editor).getByRole("group", { name: group })).getByRole("button", { name }));
    const entry = () => lists().at(-1)?.find((e) => e.key === mariana.key);
    const preview = () => document.querySelector<HTMLElement>("[data-testid='pack-preview']")!;
    // The dark look leaves them to the site until it's given its own, and
    // says so: the controls aren't there to read Standard beside a preview
    // in the site's own (the second try-out).
    const whose = () => within(editor).getByRole("group", { name: "The dark look's number font, text size and headings" });
    expect(within(whose()).getByRole("button", { name: "The site's own" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(editor).queryByRole("group", { name: "Text size" })).toBeNull();
    expect(within(editor).queryByRole("button", { name: /^Number font / })).toBeNull();
    // Its own starts standard, and is kept as that: a theme can ask for
    // standard type on a site set large.
    await user.click(within(whose()).getByRole("button", { name: "Its own" }));
    expect(within(within(editor).getByRole("group", { name: "Text size" })).getByRole("button", { name: "Standard" }).getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(entry()?.typography).toEqual({}), { timeout: 3000 });
    expect(within(editor).getByRole("tab", { name: /^Fonts/ }).textContent).toContain("Standard text and headings");
    expect(preview().style.getPropertyValue("--text-size")).toBe("1");
    // A setting made and unmade leaves it its own, still standard.
    await press("Heading weight", "Light");
    await press("Heading weight", "Standard");
    await waitFor(() => expect(entry()?.typography).toEqual({}), { timeout: 3000 });
    expect(within(whose()).getByRole("button", { name: "Its own" }).getAttribute("aria-pressed")).toBe("true");
    // Back to the site's own, the fields go and nothing is kept.
    await user.click(within(whose()).getByRole("button", { name: "The site's own" }));
    expect(within(editor).queryByRole("group", { name: "Text size" })).toBeNull();
    await waitFor(() => expect(entry() && "typography" in entry()!).toBe(false), { timeout: 3000 });
    await user.click(within(whose()).getByRole("button", { name: "Its own" }));
    await press("Text size", "Large");
    await press("Heading weight", "Bold");
    await pick(user, editor, /^Number font /, "JetBrains Mono");
    await waitFor(
      () => expect(lists().at(-1)?.find((e) => e.key === mariana.key)?.typography).toEqual({ textSize: "large", headingWeight: "bold", numberFont: "jetbrains" }),
      { timeout: 3000 }
    );
    expect(lists().at(-1)!.find((e) => e.key === mariana.key)!.typographyLight).toBeUndefined();
    // The preview is set the way the theme is.
    expect(preview().style.getPropertyValue("--text-size")).toBe("1.15");
    expect(preview().getAttribute("data-numbers")).toBe("jetbrains");
    // The tab's summary names them all, on as many lines as that takes:
    // three or more were cut short.
    const summary = within(editor).getByRole("tab", { name: /^Fonts/ }).querySelector("span > span:last-child")!;
    expect(summary.textContent).toMatch(/JetBrains Mono/);
    expect(summary.className).not.toMatch(/\btruncate\b/);
    expect(within(editor).getByRole("tab", { name: /^Fine-tune/ }).querySelector("span > span:last-child")!.className).toMatch(/\btruncate\b/);
    // The light look has dark's until it's given its own, and says so
    // (the try-out: it parted from dark's at the first change, unsaid).
    await user.click(within(editor).getByRole("button", { name: "light" }));
    const which = () => within(editor).getByRole("group", { name: "The light look's number font, text size and headings" });
    expect(within(which()).getByRole("button", { name: "Same as dark" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(editor).queryByRole("group", { name: "Text size" })).toBeNull();
    expect(within(editor).queryByRole("group", { name: "Heading weight" })).toBeNull();
    // Its own starts from dark's, and what's set there is light's alone.
    await user.click(within(which()).getByRole("button", { name: "Its own" }));
    expect(within(within(editor).getByRole("group", { name: "Text size" })).getByRole("button", { name: "Large" }).getAttribute("aria-pressed")).toBe("true");
    await press("Text size", "Standard");
    await waitFor(
      () => expect(lists().at(-1)?.find((e) => e.key === mariana.key)).toMatchObject({ typography: { textSize: "large" }, typographyLight: { headingWeight: "bold", numberFont: "jetbrains" } }),
      { timeout: 3000 }
    );
    // Set as dark's are again, it's still its own: nothing folds it back unasked.
    await press("Text size", "Large");
    expect(within(which()).getByRole("button", { name: "Its own" }).getAttribute("aria-pressed")).toBe("true");
    within(editor).getByRole("group", { name: "Text size" });
    // Same as dark puts it back, and the light look's fields go.
    await user.click(within(which()).getByRole("button", { name: "Same as dark" }));
    expect(within(editor).queryByRole("group", { name: "Text size" })).toBeNull();
    await waitFor(() => expect(lists().at(-1)?.find((e) => e.key === mariana.key)?.typographyLight).toBeUndefined(), { timeout: 3000 });
    await waitFor(() => expect(siteLook().typography).toEqual({ textSize: "large", headingWeight: "bold", numberFont: "jetbrains" }), { timeout: 3000 });
  }, 30_000);
});

// #1371: Palette has Original colors first, and nothing marked the scene a
// theme came with.
describe("Themes: what the light look and a changed scene go back to", () => {
  it("says which scene a built-in came with, once it's another, and whose wallpaper light has", async () => {
    const user = userEvent.setup();
    mount([{ key: "Mariana", builtin: "Mariana", wallpaper: { src: "/wall.jpg", blur: 0, dim: 0, fit: "cover" } }] as ThemeEntryConfig[]);
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const editor = within(editorOf("Edit Mariana"));
    expect(editor.queryByText(/came with/)).toBeNull();
    await user.click(editor.getByRole("button", { name: /^Scene / }));
    await user.click(editor.getByRole("button", { name: /^Vellum/ }));
    editor.getByText("Mariana came with the Abyss scene.");
    await user.click(editor.getByRole("button", { name: /^Abyss/ }));
    expect(editor.queryByText(/came with/)).toBeNull();
    const words = "Without one of its own, the light look has dark's.";
    await user.click(editor.getByRole("tab", { name: /^Fine-tune/ }));
    expect(editor.queryByText(words)).toBeNull();
    await user.click(editor.getByRole("button", { name: "light" }));
    editor.getByText(words);
  });
});

describe("Themes: a theme's density (#1297)", () => {
  it("is the site's own until it's set, and can be left to the site again", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Outrun" }));
    const editor = editorOf("Edit Outrun");
    await user.click(within(editor).getByRole("tab", { name: /^Fine-tune/ }));
    const choice = within(editor).getByRole<HTMLSelectElement>("combobox", { name: /^Density/ });
    expect(choice.selectedOptions[0].textContent).toBe("The site's own");
    await user.selectOptions(choice, "Compact");
    within(editor).getByRole("tab", { name: /^Fine-tune\s*Compact/ });
    // The preview is drawn at it.
    expect(within(editor).getByTestId("pack-preview").style.getPropertyValue("--spacing")).toBe("0.2125rem");
    await waitFor(() => expect(lists().at(-1)?.find((e) => e.key === "Outrun")?.density).toBe("compact"), { timeout: 4000 });
    await user.selectOptions(choice, "The site's own");
    await waitFor(() => expect(lists().at(-1)?.find((e) => e.key === "Outrun")?.density).toBeUndefined(), { timeout: 4000 });
  });
});

describe("Themes: how a theme draws icons (#832)", () => {
  it("is the site's own until it's given its own, which can be as the app draws them", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Outrun" }));
    const editor = within(editorOf("Edit Outrun"));
    const saved = () => lists().at(-1)?.find((e) => e.key === "Outrun")?.icons;
    await user.click(editor.getByRole("tab", { name: /^Icons\s*The site's own/ }));
    expect(editor.queryByRole("group", { name: "Icon color" })).toBeNull();
    const whose = within(editor.getByRole("group", { name: "This theme's icons" }));
    await user.click(whose.getByRole("button", { name: "Its own" }));
    editor.getByRole("tab", { name: /^Icons\s*Standard icons/ });
    await waitFor(() => expect(saved()).toEqual({}), { timeout: 4000 });
    // The samples show both looks.
    editor.getByRole("img", { name: "Four icons as the dark look draws them" });
    editor.getByRole("img", { name: "Four icons as the light look draws them" });
    await user.click(within(editor.getByRole("group", { name: "Icon color" })).getByRole("button", { name: "Mono" }));
    await user.click(within(editor.getByRole("group", { name: "Shape behind icons" })).getByRole("button", { name: "Circle" }));
    await waitFor(() => expect(saved()).toEqual({ color: "mono", shape: "circle" }), { timeout: 4000 });
    await user.click(whose.getByRole("button", { name: "The site's own" }));
    await waitFor(() => expect(saved()).toBeUndefined(), { timeout: 4000 });
    // Its own come back as they were.
    await user.click(whose.getByRole("button", { name: "Its own" }));
    await waitFor(() => expect(saved()).toEqual({ color: "mono", shape: "circle" }), { timeout: 4000 });
  });

  it("starts its own as the site's are, so choosing it changes nothing by itself", async () => {
    siteIcons = { color: "accent", size: "small" };
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Outrun" }));
    const editor = within(editorOf("Edit Outrun"));
    await user.click(editor.getByRole("tab", { name: /^Icons/ }));
    await user.click(within(editor.getByRole("group", { name: "This theme's icons" })).getByRole("button", { name: "Its own" }));
    editor.getByRole("tab", { name: /^Icons\s*Accent icons · Small icons/ });
    await waitFor(() => expect(lists().at(-1)?.find((e) => e.key === "Outrun")?.icons).toEqual({ color: "accent", size: "small" }), { timeout: 4000 });
  });
});

// #1268, and #824's try-out: on a phone the default theme's tag stood where
// its name should, and at large text its menu hung out of the card.
describe("Themes: a tile's row", () => {
  // #937: with a theme of its own, light mode's was tagged nowhere.
  it("tags light mode's own theme beside the site's default, and says it in the line above and in its editor", async () => {
    const user = userEvent.setup();
    const hearth = shipped.find((r) => r.pack.name === "Hearth")!;
    mount([], mariana.key, { presetLight: hearth.key });
    expect(tileOf("Hearth").querySelector("[data-tags]")?.textContent).toBe("Light mode look");
    expect(tileOf("Mariana").querySelector("[data-tags]")?.textContent).toBe("Site default");
    expect(document.querySelectorAll("[data-tags]")).toHaveLength(2);
    screen.getByText(/^Site default: Mariana \(Hearth in light mode\), follows the device/);
    await user.click(screen.getByRole("button", { name: "Edit Hearth" }));
    within(editorOf("Edit Hearth")).getByRole("tab", { name: /^Gallery\s*Light mode look · Shown to visitors/ });
  });

  // #1381's try-out: the default's tile shows its new cards, and nothing said
  // the site has the ones before.
  it("says in the line above that the site has a theme as it was before an update", () => {
    const [bloom, halftone] = ["Bloom", "Halftone"].map((n) => shipped.find((r) => r.pack.name === n)!);
    const first = mount([], bloom.key, { design: "aero" });
    screen.getByText(/^Site default: Bloom as it was before 3\.9, follows the device/);
    // And in the tile's own tag (#1371), over a picture of the new cards.
    expect(tileOf("Bloom").querySelector("[data-tags]")?.textContent).toBe("Site default (earlier look)");
    first.unmount();
    mount([], bloom.key, { design: "leaf", presetLight: halftone.key, designLight: "paper" });
    screen.getByText(/^Site default: Bloom \(Halftone as it was before 3\.9 in light mode\), follows the device/);
    expect(["Bloom", "Halftone"].map((n) => tileOf(n).querySelector("[data-tags]")?.textContent)).toEqual(["Site default", "Light mode (earlier look)"]);
  });

  // #1347: which themes day and night are was only on Site look.
  it("tags the themes day and night are, and which is on now, and names them in the line above", () => {
    phase = "night";
    const outrun = shipped.find((r) => r.pack.name === "Outrun")!;
    const tagsOf = (name: string) => [...tileOf(name).querySelectorAll("[data-tags] > span")].map((t) => t.textContent);
    const first = mount([], mariana.key, {}, { themeSchedule: { enabled: true, mode: "fixed", night: outrun.key } });
    expect(tagsOf("Mariana")).toEqual(["Site default", "Day"]);
    expect(tagsOf("Outrun")).toEqual(["Night, on now"]);
    screen.getByText(/Day and night: Mariana from 7:00 AM, Outrun from 7:00 PM/);
    first.unmount();
    // One theme for both is on now whichever it is, the default too (#1371).
    const second = mount([], mariana.key, {}, { themeSchedule: { enabled: true, mode: "fixed" } });
    expect(tagsOf("Mariana")).toEqual(["Site default", "Day and night, on now"]);
    second.unmount();
    mount([], mariana.key, {}, { themeSchedule: { enabled: true, mode: "fixed", day: outrun.key, night: outrun.key } });
    expect(tagsOf("Outrun")).toEqual(["Day and night, on now"]);
  });

  it("keeps the name whole where the cards are narrow, with the menu beside or under it and the tags below", () => {
    mount();
    const name = screen.getByRole("button", { name: "Edit Mariana" });
    // As wide as it asks for, so the menu goes under it rather than break a word.
    expect(name.className).toMatch(/@max-\[27rem\]:flex-auto/);
    const row = name.parentElement!.parentElement!;
    expect(row.className).toMatch(/\bflex-wrap\b/);
    // The menu keeps to the right of its line.
    expect(screen.getByRole("button", { name: "More for Mariana" }).closest("span.relative")!.className).toMatch(/@max-\[27rem\]:ml-auto/);
    // The tags stand beside it where there's room, and else under it.
    const tags = document.querySelector<HTMLElement>("[data-tags]")!;
    expect(tags.textContent).toBe("Site default");
    expect(tags.previousElementSibling).toBe(name);
    expect(tags.parentElement!.className).toMatch(/\bflex-wrap\b/);
    expect(tags.className).toMatch(/@max-\[27rem\]:order-last/);
    expect(tags.className).toMatch(/@max-\[27rem\]:basis-full/);
    // Whole, however long.
    expect(name.className).not.toMatch(/truncate|line-clamp/);
    // And the list is the container those are keyed to.
    expect(row.closest("section")!.className).toMatch(/@container/);
  });
});

describe("Themes: the site default (#587)", () => {
  it("locks the switch on the current default, and moves it by switching another on", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    await user.click(within(editorOf("Edit Mariana")).getByRole("tab", { name: /^Gallery/ }));
    const locked = screen.getByRole<HTMLInputElement>("switch", { name: "Site default" });
    expect(locked.checked).toBe(true);
    expect(locked.disabled).toBe(true);
    screen.getByText(/To change it, make another theme the default\./);

    await user.click(screen.getByRole("button", { name: "Edit Outrun" }));
    const outrun = shipped.find((r) => r.pack.name === "Outrun")!;
    await user.click(within(editorOf("Edit Outrun")).getByRole("tab", { name: /^Gallery/ }));
    const other = screen.getByRole<HTMLInputElement>("switch", { name: "Site default" });
    expect(other.checked).toBe(false);
    await user.click(other);
    expect(screen.getByRole<HTMLInputElement>("switch", { name: "Site default" }).disabled).toBe(true);
    within(tileOf("Mariana")).queryByText("Site default");
    expect(within(tileOf("Mariana")).queryByText("Site default")).toBeNull();
    await waitFor(() => expect(settingsSaves().at(-1)?.theme).toMatchObject({ preset: outrun.key, design: outrun.pack.design }), {
      timeout: 2000,
    });
  });

  it("has the site's default look follow an edit to the theme it came from", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    await user.selectOptions(within(editorOf("Edit Mariana")).getByLabelText("Design"), "flat");
    await waitFor(() => expect(siteLook()).toMatchObject({ design: "flat" }), { timeout: 3000 });
    // Stored with the theme, so there's nothing for this page to send after it.
    await new Promise((r) => setTimeout(r, 800));
    expect(settingsSaves()).toHaveLength(0);
  });

  it("leaves the site alone when another theme is edited", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Outrun" }));
    await user.selectOptions(within(editorOf("Edit Outrun")).getByLabelText("Design"), "flat");
    await waitFor(() => expect(lists()).toHaveLength(1), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 800));
    expect(settingsSaves()).toHaveLength(0);
  });
});

// #1289's second try-out: with the default theme deleted, nothing was left
// to say its font wasn't the site's own, and the next default was worn in it.
describe("Themes: deleting the site's default theme (#1289)", () => {
  // A theme of the admin's own: only those can be deleted.
  const harbour: ThemeEntryConfig = { ...mariana.pack, builtin: undefined, key: "t-harbour", name: "Harbour", font: "lora", typography: { textSize: "large" } };

  it("says what the site keeps of it, and records which fonts and type settings are the site's own", async () => {
    const user = userEvent.setup();
    mount([harbour], "t-harbour", { font: "lora", typography: { textSize: "large" } });
    await user.click(screen.getByRole("button", { name: "More for Harbour" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("It's the site's default theme. The site keeps the look it took from it, its fonts, text settings, density and icons too, until you choose another");
    expect(dialog.textContent).not.toContain("keeps its colors");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await screen.findByText("Deleted “Harbour”");
    // The site still wears the theme's, with its own (the shipped ones) noted beside them.
    expect(settingsSaves().at(-1)?.theme).toMatchObject({ font: "lora", typography: { textSize: "large" }, ownType: { font: "jakarta" } });
    // Noted before the theme went: after it, nothing could say which were which.
    const sent = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "PUT").map(([url]) => url);
    expect(sent).toEqual(["/api/settings", "/api/themes"]);
  });

  it("says only that visitors keep their copy for a theme the site doesn't name, and leaves the site alone", async () => {
    const user = userEvent.setup();
    mount([harbour]);
    await user.click(screen.getByRole("button", { name: "More for Harbour" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("Visitors who applied it keep their copy.");
    expect(dialog.textContent).not.toContain("the site's default theme");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await screen.findByText("Deleted “Harbour”");
    expect(settingsSaves()).toHaveLength(0);
  });

  // #1371: only the default's and light mode's own said what became of the site.
  it("says a theme is the one worn by day or night, and whether that's now", async () => {
    const user = userEvent.setup();
    const ask = async (day: string, night: string, enabled = true, preset?: string) => {
      const page = mount([harbour], preset, {}, { themeSchedule: { enabled, mode: "fixed", day, night } });
      await user.click(screen.getByRole("button", { name: "More for Harbour" }));
      await user.click(screen.getByRole("menuitem", { name: "Delete" }));
      const said = screen.getByRole("alertdialog").textContent!;
      page.unmount();
      return said;
    };
    phase = "night";
    expect(await ask("", "t-harbour")).toContain("It's the site's theme by night, on now. The site goes back to its default look then. Visitors who applied it keep their copy.");
    expect(await ask("t-harbour", "")).toContain("It's the site's theme by day. The site goes back");
    expect(await ask("t-harbour", "t-harbour")).toContain("It's the site's theme by day and by night, on now.");
    expect(await ask("", "t-harbour", false)).not.toContain("by night");
    // The default's look stays, so nothing changes by night either.
    expect(await ask("", "t-harbour", true, "t-harbour")).not.toContain("goes back");
  });
});

describe("Themes: adding and the rest (#587)", () => {
  it("opens a new theme's editor at the end, and adds it there", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "New theme" }));
    const editor = editorOf("New theme");
    const last = [...document.querySelectorAll("[data-card]")].at(-1)!;
    expect(last.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const name = within(editor).getByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Harbour");
    expect(lists()).toHaveLength(0);
    await user.click(within(editor).getByRole("button", { name: "Add theme" }));
    await screen.findByText("Added “Harbour”");
    // Blank (#1390): Mono's grays, Soft cards and no scene, and nothing more.
    expect(lists()[0].at(-1)).toEqual({ key: expect.stringMatching(/^custom-/), ...blankTheme("Harbour") });
    expect(tiles().at(-1)).toBe("Harbour");
    expect(screen.queryByRole("region", { name: "New theme" })).toBeNull();
  });

  // #1480: it became "Mariana 2" without a word.
  it("says what a new theme is added as where its name is taken", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "New theme" }));
    const name = within(editorOf("New theme")).getByLabelText("Name");
    await user.type(name, "Marian");
    expect(within(editorOf("New theme")).queryByText(/Another theme has this name/)).toBeNull();
    await user.type(name, "a");
    within(editorOf("New theme")).getByText("Another theme has this name, so this one is added as “Mariana 2”.");
    // And headed so, where it still said "Mariana".
    within(editorOf("New theme")).getByRole("heading", { name: "Mariana 2" });
    await user.click(within(editorOf("New theme")).getByRole("button", { name: "Add theme" }));
    await screen.findByText("Added “Mariana 2”");
    expect(tiles().at(-1)).toBe("Mariana 2");
  });

  // #1268: the editor stayed on the original, and what was changed next was
  // changed there.
  it("goes on to the copy when it's duplicated from its editor", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    await user.click(within(editorOf("Edit Mariana")).getByRole("button", { name: "Duplicate" }));
    const editor = await screen.findByRole("region", { name: "Edit Mariana copy" });
    expect(screen.queryByRole("region", { name: "Edit Mariana" })).toBeNull();
    const name = within(editor).getByLabelText<HTMLInputElement>("Name");
    expect(name.value).toBe("Mariana copy");
    await user.type(name, " mine");
    await waitFor(() => expect(lists().at(-1)!.map((t) => t.name)).toContain("Mariana copy mine"), { timeout: 2000 });
    expect(lists().at(-1)!.find((t) => t.key === mariana.key)).toEqual({ key: mariana.key, builtin: mariana.builtin });
  });

  // #1353
  it("doesn't take another theme's name in a rename, and says so where it's typed and where it saves", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const editor = within(editorOf("Edit Mariana"));
    const name = editor.getByLabelText<HTMLInputElement>("Name");
    await user.clear(name);
    await user.type(name, "outrun");
    editor.getByText("Not saved: Another theme is called “outrun”.");
    editor.getByText("Another theme has this name, so it isn't saved.");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    await new Promise((r) => setTimeout(r, 800));
    expect(patches()).toHaveLength(0);
    await user.type(name, " two");
    expect(name.getAttribute("aria-invalid")).toBeNull();
    await waitFor(() => expect(lists().at(-1)?.find((t) => t.key === mariana.key)?.name).toBe("outrun two"), { timeout: 2000 });
  });

  it("duplicates from a tile's menu, and hides a theme from there too", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "More for Mariana" }));
    await user.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    await screen.findByText("Added “Mariana copy”");
    const order = tiles();
    expect(order[order.indexOf("Mariana") + 1]).toBe("Mariana copy");

    await user.click(screen.getByRole("button", { name: "More for Outrun" }));
    await user.click(screen.getByRole("menuitem", { name: "Hide from visitors" }));
    await within(tileOf("Outrun")).findByText("Hidden");
    expect(lists().at(-1)!.find((e) => e.builtin === "Outrun")).toMatchObject({ hidden: true });
  });

  // A copy that couldn't be saved stood in the gallery, and went with the next
  // save: three tries made three.
  it("takes back a copy that couldn't be saved, or a new theme, and says so", async () => {
    const user = userEvent.setup();
    mount();
    const working = fetch;
    const duplicate = async () => {
      await user.click(screen.getByRole("button", { name: "More for Mariana" }));
      await user.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    };
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await duplicate();
    await screen.findByText("Couldn't add “Mariana copy”. Try again in a moment.");
    expect(tiles()).toEqual(shipped.map((r) => r.pack.name));
    // Nothing's left unsaved, so the page's heading doesn't say there is.
    expect(within(screen.getByRole("main")).queryByText(/couldn't save|not saved/i)).toBeNull();

    // A new one is still the draft, to add once it can be.
    await user.click(screen.getByRole("button", { name: "New theme" }));
    // Not before it has a name (#1393).
    await user.click(within(editorOf("New theme")).getByRole("button", { name: "Add theme" }));
    within(editorOf("New theme")).getByText(/It needs a name\./);
    await user.type(within(editorOf("New theme")).getByRole("textbox", { name: "Name" }), "Harbour");
    await user.click(within(editorOf("New theme")).getByRole("button", { name: "Add theme" }));
    await waitFor(() => expect(tiles()).toEqual(shipped.map((r) => r.pack.name)));
    editorOf("New theme");

    vi.stubGlobal("fetch", working);
    await user.click(within(editorOf("New theme")).getByRole("button", { name: "Add theme" }));
    await screen.findByText("Added “Harbour”");
    expect(lists().at(-1)!.filter((e) => e.name)).toHaveLength(1);
  });

  // #1371: the server had stored the first, and only its answer was lost.
  it("makes one theme of a copy, or a new one, tried again after its answer was lost", async () => {
    const user = userEvent.setup();
    mount();
    const duplicate = async () => {
      await user.click(screen.getByRole("button", { name: "More for Mariana" }));
      await user.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    };
    const answer = vi.mocked(fetch).getMockImplementation()!;
    const lostAnswer = async (...sent: Parameters<typeof fetch>) => {
      await answer(...sent);
      throw new TypeError("Failed to fetch");
    };
    const named = (name: string) => lists().at(-1)!.filter((e) => e.name?.startsWith(name)).map((e) => e.name);
    vi.mocked(fetch).mockImplementationOnce(lostAnswer);
    await duplicate();
    await screen.findByText("Couldn't add “Mariana copy”. Try again in a moment.");
    expect(named("Mariana copy")).toEqual(["Mariana copy"]);
    await duplicate();
    await screen.findByText("Added “Mariana copy”");
    expect(named("Mariana copy")).toEqual(["Mariana copy"]);
    // One wanted beside it is its own.
    await duplicate();
    await screen.findByText("Added “Mariana copy 2”");
    expect(named("Mariana copy")).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "New theme" }));
    const add = () => user.click(within(editorOf("New theme")).getByRole("button", { name: "Add theme" }));
    await user.type(within(editorOf("New theme")).getByRole("textbox", { name: "Name" }), "Harbour");
    vi.mocked(fetch).mockImplementationOnce(lostAnswer);
    await add();
    await waitFor(() => expect(named("Harbour")).toEqual(["Harbour"]));
    await waitFor(() => expect(tiles()).not.toContain("Harbour"));
    await add();
    await screen.findByText("Added “Harbour”");
    expect(named("Harbour")).toEqual(["Harbour"]);
  });

  // #1346: the whole gallery went with every edit, as this page had it.
  it("sends only the themes an edit changed, and what a failed save held with the next", async () => {
    const harbour = { ...mariana.pack, builtin: undefined, key: "t-harbour", name: "Harbour" };
    const user = userEvent.setup();
    mount([harbour]);
    const hide = async (name: string) => {
      await user.click(screen.getByRole("button", { name: `More for ${name}` }));
      await user.click(screen.getByRole("menuitem", { name: "Hide from visitors" }));
    };
    const answer = vi.mocked(fetch).getMockImplementation()!;
    await hide("Outrun");
    await waitFor(() => expect(patches()).toEqual([{ upsert: [{ key: "Outrun", builtin: "Outrun", hidden: true }] }]));
    vi.mocked(fetch).mockImplementationOnce(async () => new Response(null, { status: 500 }));
    await hide("Mariana");
    // Once, and what to do (#1371): "Couldn't save: Failed to save themes".
    await screen.findByText("Couldn't save it. Try again in a moment.");
    expect(screen.queryByText(/Failed to save/)).toBeNull();
    vi.mocked(fetch).mockImplementation(answer);
    await hide("Harbour");
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1].upsert!.map((e) => [e.key, e.hidden])).toEqual(expect.arrayContaining([[mariana.key, true], [harbour.key, true]]));
    expect(patches()[1].upsert).toHaveLength(2);
    expect(patches()[1].order).toBeUndefined();
  });

  it("resets an edited built-in after asking, and the open editor shows it as shipped", async () => {
    const user = userEvent.setup();
    mount([{ key: mariana.key, builtin: mariana.builtin, ...mariana.pack, name: "Mariana Deep" }]);
    await user.click(screen.getByRole("button", { name: "Edit Mariana Deep" }));
    await user.click(within(editorOf("Edit Mariana Deep")).getByRole("button", { name: "Reset to original" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Reset" }));
    await screen.findByText("Reset “Mariana Deep”");
    const editor = editorOf("Edit Mariana");
    expect(within(editor).getByLabelText<HTMLInputElement>("Name").value).toBe("Mariana");
    expect(within(editor).queryByRole("button", { name: "Reset to original" })).toBeNull();
    // The button's gone, and the keyboard is still in the editor.
    await waitFor(() => expect(document.activeElement).toBe(editor));
    expect(lists().at(-1)!.find((e) => e.key === mariana.key)).toEqual({ key: mariana.key, builtin: mariana.builtin });
  });

  it("keeps the keyboard in the editor where the next frame comes before the button is gone", async () => {
    const user = userEvent.setup();
    mount([{ key: mariana.key, builtin: mariana.builtin, ...mariana.pack, name: "Mariana Deep" }]);
    await user.click(screen.getByRole("button", { name: "Edit Mariana Deep" }));
    await user.click(within(editorOf("Edit Mariana Deep")).getByRole("button", { name: "Reset to original" }));
    const frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((run) => {
      run(0);
      return 0;
    });
    try {
      await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Reset" }));
      await screen.findByText("Reset “Mariana Deep”");
      await waitFor(() => expect(within(editorOf("Edit Mariana")).queryByRole("button", { name: "Reset to original" })).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(editorOf("Edit Mariana")));
    } finally {
      frame.mockRestore();
    }
  });

  // #1371: it stayed out of sight, with nothing said.
  it("says a hidden one stays hidden once it's reset", async () => {
    const user = userEvent.setup();
    for (const hidden of [true, false]) {
      const page = mount([{ key: mariana.key, builtin: mariana.builtin, ...mariana.pack, name: "Mariana Deep", ...(hidden ? { hidden } : {}) }]);
      await user.click(screen.getByRole("button", { name: "More for Mariana Deep" }));
      await user.click(screen.getByRole("menuitem", { name: "Reset to original" }));
      const said = screen.getByRole("alertdialog").textContent!;
      if (hidden) expect(said).toContain("It stays hidden from visitors.");
      else expect(said).not.toContain("hidden");
      page.unmount();
    }
  });

  // The next save's answer, held till it's given.
  const holdNext = () => {
    let give!: (r: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>((resolve) => (give = resolve)));
    return (r: Response) => give(r);
  };

  // The copy's editor went with it, and what had been typed there.
  it("keeps a copy that couldn't be saved while it's open, with what was typed in it", async () => {
    const user = userEvent.setup();
    mount();
    const answer = holdNext();
    await user.click(screen.getByRole("button", { name: "More for Mariana" }));
    await user.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    await user.click(screen.getByRole("button", { name: "Edit Mariana copy" }));
    await user.type(within(editorOf("Edit Mariana copy")).getByLabelText("Name"), " Deep");
    answer(new Response(null, { status: 500 }));
    await screen.findByText(/^Couldn't save “Mariana copy” yet\./);
    expect(within(editorOf("Edit Mariana copy")).getByLabelText<HTMLInputElement>("Name").value).toBe("Mariana copy Deep");
    // And the next save takes it out, once.
    await waitFor(() => expect(lists().at(-1)?.filter((e) => e.name?.startsWith("Mariana copy")).map((e) => e.name)).toEqual(["Mariana copy Deep"]), { timeout: 2500 });
  });

  // It filled the open theme's editor with the other one's name and look.
  it("leaves another theme's editor alone when a reset ends after it was opened", async () => {
    const user = userEvent.setup();
    mount([{ key: mariana.key, builtin: mariana.builtin, ...mariana.pack, name: "Mariana Deep" }]);
    await user.click(screen.getByRole("button", { name: "Edit Mariana Deep" }));
    const answer = holdNext();
    await user.click(within(editorOf("Edit Mariana Deep")).getByRole("button", { name: "Reset to original" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Reset" }));
    await user.click(screen.getByRole("button", { name: "Edit Outrun" }));
    answer(Response.json({ ok: true }));
    await screen.findByText("Reset “Mariana Deep”");
    expect(within(editorOf("Edit Outrun")).getByLabelText<HTMLInputElement>("Name").value).toBe("Outrun");
  });
});
