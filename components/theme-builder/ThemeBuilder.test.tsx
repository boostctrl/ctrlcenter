import { describe, it, expect, beforeEach, vi } from "vitest";
import { ACCOUNT_MARK_KEY } from "@/lib/account-prefs-keys";
import { act, cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { renderToString } from "react-dom/server";
import userEvent from "@testing-library/user-event";
import { PrefsProvider, useLookPrefs, type DefaultTheme } from "@/components/PrefsProvider";
import { ConfirmProvider } from "@/components/admin/Confirm";
import { UploadedFontsProvider } from "@/components/UploadedFonts";
import { BASE_THEMES, THEME_PACKS, blankTheme, type ThemePack } from "@/lib/theme";
import { THEMES_KEY, decodeThemeCode, encodeThemeCode, packFromCustomTheme, themeCodeNotes, themesExport, type CustomTheme } from "@/lib/prefs";
import type { SiteThemeTile } from "@/lib/site-theme";
import { buttonClasses } from "@/lib/buttons";
import * as downloads from "@/lib/download";
import { settingsSchema } from "@/lib/schema";
import { themeWithPack } from "@/lib/theme-schedule";
import ThemeBuilder from "../ThemeBuilder";
import { SCENE_ROWS } from "./sceneFamilies";

const refresh = vi.fn();
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh }),
}));

// Your themes in the admin's Themes pattern (#639): tiles; pressing one puts
// it on, and Edit opens its editor under its row (#717).
const DEFAULT_THEME: DefaultTheme = { mode: "dark", design: "glass", scene: "aurora", font: "jakarta", accentFrom: "#a5f3fc", accentTo: "#4ade80" };
const SAVED = {
  id: "t1",
  name: "Lagoon",
  design: "flat",
  scene: "dots",
  font: "inter",
  dark: { background: "#000000", foreground: "#ffffff", accentFrom: "#a78bfa", accentTo: "#22d3ee" },
  light: { background: "#ffffff", foreground: "#000000", accentFrom: "#a78bfa", accentTo: "#22d3ee" },
};

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.documentElement.removeAttribute("style");
  document.documentElement.className = "";
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
});

const mount = (policy: "all" | "packs" = "all", defaultTheme = DEFAULT_THEME, packs = THEME_PACKS) =>
  render(
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={defaultTheme}>
      <ConfirmProvider>
        <ThemeBuilder packs={packs} policy={policy} />
      </ConfirmProvider>
    </PrefsProvider>
  );
const site = () => screen.getByRole("group", { name: "The site's themes" });

// What a tile is called: its name, not its picture's letters.
const named = (tile: Element) => [...tile.children].filter((c) => !c.hasAttribute("aria-hidden")).map((c) => c.textContent).join("");

describe("ThemeBuilder (#639)", () => {
  // Pressed on a phone in the daytime, it was gone in the evening: which look
  // it goes on is said a screen above the tiles.
  it("says on its tile that a theme is on one look alone, and puts it on the other", async () => {
    const user = userEvent.setup();
    const { unmount } = mount("all", { ...DEFAULT_THEME, mode: "system" });
    const tile = () => within(site()).getByRole("button", { name: /^Bloom/ });
    await user.click(tile());
    within(tile()).getByText("In dark mode only");
    await user.click(screen.getByRole("button", { name: "Use Bloom in light mode too" }));
    screen.getByText(/^Dark and light: Bloom\./);
    expect(within(tile()).queryByText(/mode only/)).toBeNull();
    expect(tile().getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(tile()));
    expect(screen.queryByRole("button", { name: /mode too$/ })).toBeNull();
    // Nor where the page never goes to the other one.
    unmount();
    window.localStorage.clear();
    mount();
    await user.click(tile());
    expect(within(tile()).queryByText(/mode only/)).toBeNull();
  });

  // Chosen by Theme for's other look, a theme was "saved" and nothing else
  // changed: the page goes back to the look it's in.
  it.each(["system", "dark"] as const)("says a theme put on the look that's away isn't what the pages are in (mode: %s)", async (mode) => {
    const user = userEvent.setup();
    mount("all", { ...DEFAULT_THEME, mode });
    const tile = () => within(site()).getByRole("button", { name: /^Bloom/ });
    expect(screen.queryByText(/your pages are still/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "light" }));
    await user.click(tile());
    screen.getByText(/You're in dark mode, so your pages are still dark: this shows you light\./);
    within(tile()).getByText("For light mode. You're in dark.");
    // On both, or back at the one they're in, there's nothing to say.
    await user.click(screen.getByRole("button", { name: "Use Bloom in dark mode too" }));
    expect(within(tile()).queryByText(/You're in dark/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "dark" }));
    expect(screen.queryByText(/your pages are still/)).toBeNull();
  });

  // #980: picked in the welcome with its switch on Light, a theme was gone
  // once Dark came on.
  it.each(["all", "packs"] as const)("puts a theme on both looks where it's told to, with no switch (visitors may change: %s)", async (policy) => {
    const user = userEvent.setup();
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME} visitorTheming={policy}>
        <ConfirmProvider>
          <div data-testid="welcome">
            <ThemeBuilder packs={THEME_PACKS} policy="packs" bothLooks />
          </div>
          <ThemeBuilder packs={THEME_PACKS} policy={policy} />
        </ConfirmProvider>
      </PrefsProvider>
    );
    const welcome = within(screen.getByTestId("welcome"));
    expect(welcome.queryByRole("group", { name: /^Theme for/ })).toBeNull();
    for (const name of ["Mariana", "Bloom"]) {
      await user.click(welcome.getByRole("button", { name: new RegExp(`^${name}`) }));
      expect(screen.queryByRole("dialog")).toBeNull();
      screen.getByText(new RegExp(`^Dark and light: ${name}\\.`));
    }
  });

  // #717: pressing a theme also opened its editor, which on a phone made the
  // page some 3,900px tall for someone who only wanted to switch.
  it("puts a theme on with a press, and opens its editor under its row with Edit; Edit again closes it", async () => {
    const user = userEvent.setup();
    mount();
    const mariana = within(site()).getByRole("button", { name: /^Mariana/ });
    expect(mariana.hasAttribute("aria-expanded")).toBe(false);
    await user.click(mariana);
    expect(mariana.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("region", { name: /^Editing/ })).toBeNull();
    const edit = screen.getByRole("button", { name: "Edit Mariana" });
    expect(edit.getAttribute("aria-expanded")).toBe("false");
    await user.click(edit);
    expect(edit.getAttribute("aria-expanded")).toBe("true");
    const editor = screen.getByRole("region", { name: "Editing Mariana" });
    expect(edit.getAttribute("aria-controls")).toBe(editor.id);
    // In the list, after the tile it edits.
    expect(mariana.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    within(editor).getByText("As the site has it");
    // Every part of the theme is a tab, and Dark and Light sit in its header.
    expect(within(editor).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Colors", "Design", "Tune", "Scene", "Font", "Icons"]);
    // Named on screen, beside a mode's own Light and Dark (#730).
    within(editor).getByRole("group", { name: /^Editing: which look/ });
    within(editor).getByText("Editing");
    screen.getByText(/^Dark: Mariana · Light: /);
    await user.click(edit);
    expect(screen.queryByRole("region", { name: "Editing Mariana" })).toBeNull();
  });

  it("keeps a site theme as it is: a change is saved as a theme of your own, whose editor follows", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const editor = screen.getByRole("region", { name: "Editing Mariana" });
    within(editor).getByText(/A site theme is kept as it is/);
    const name = within(editor).getByRole("textbox", { name: "Name for your theme" });
    expect((name as HTMLInputElement).value).toBe("My Mariana");
    await user.click(within(editor).getByRole("button", { name: "Save as my theme" }));
    const mine = screen.getByRole("group", { name: "Your themes" });
    expect(within(mine).getByRole("button", { name: /^My Mariana/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Edit My Mariana" }).getAttribute("aria-expanded")).toBe("true");
    const own = screen.getByRole("region", { name: "Editing My Mariana" });
    within(own).getByText("Saved as one of your themes");
    // Nothing to save, or to undo.
    expect(within(own).queryByRole("button", { name: /^(Save|Undo the changes)$/ })).toBeNull();
    expect(JSON.parse(localStorage.getItem(THEMES_KEY)!).map((t: { name: string }) => t.name)).toEqual(["My Mariana"]);
  });

  // #1094: the name was cut at 40, in the list and in what's kept, so two
  // that began alike couldn't be told apart.
  it("keeps a long name whole, on its tile and in its editor, and says what's too long", async () => {
    const user = userEvent.setup();
    const [base] = THEME_PACKS;
    const long = {
      ...base,
      key: "harbor",
      name: "Harbour lights over the old north pier",
      dark: { ...base.dark, background: "#101820" },
      light: { ...base.light, background: "#f4efe6" },
    };
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <ConfirmProvider>
          <ThemeBuilder packs={[...THEME_PACKS, long]} policy="all" />
        </ConfirmProvider>
      </PrefsProvider>
    );
    await user.click(within(site()).getByRole("button", { name: /^Harbour lights/ }));
    await user.click(screen.getByRole("button", { name: `Edit ${long.name}` }));
    let editor = screen.getByRole("region", { name: `Editing ${long.name}` });
    const name = within(editor).getByRole("textbox", { name: "Name for your theme" }) as HTMLInputElement;
    expect(name.value).toBe("My Harbour lights over the old north pier");
    await user.clear(name);
    await user.paste("Harbour lights for the kitchen wall tablet by the door");
    expect(name.value).toBe("Harbour lights for the kitchen wall tablet by the door");
    await user.click(within(editor).getByRole("button", { name: "Save as my theme" }));
    const kitchen = "Harbour lights for the kitchen wall tablet by the door";
    editor = screen.getByRole("region", { name: `Editing ${kitchen}` });
    expect(JSON.parse(localStorage.getItem(THEMES_KEY)!).map((t: { name: string }) => t.name)).toEqual([kitchen]);
    const tile = within(screen.getByRole("group", { name: "Your themes" })).getByText(kitchen);
    expect(tile.className).not.toMatch(/truncate|line-clamp/);
    // Renamed, the same; and one past what's kept is cut between words, and
    // said to be.
    const rename = async (to: string) => {
      await user.click(within(editor).getByRole("button", { name: "Rename" }));
      const field = within(editor).getByRole("textbox", { name: /^Rename / });
      await user.clear(field);
      await user.paste(to);
      await user.keyboard("{Enter}");
    };
    await rename("Harbour lights on the landing by the window seat");
    screen.getByRole("region", { name: "Editing Harbour lights on the landing by the window seat" });
    within(editor).getByText("As you saved it");
    await rename("harbour lights ".repeat(9));
    screen.getByRole("region", { name: `Editing ${"harbour lights ".repeat(8).trim()}…` });
    within(editor).getByText("A name is kept up to 120 characters, so the end of this one is cut.");
  });

  it("renames and deletes one of yours from its editor", async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEMES_KEY, JSON.stringify([SAVED]));
    mount();
    await user.click(within(screen.getByRole("group", { name: "Your themes" })).getByRole("button", { name: /^Lagoon/ }));
    await user.click(screen.getByRole("button", { name: "Edit Lagoon" }));
    let editor = screen.getByRole("region", { name: "Editing Lagoon" });
    await user.click(within(editor).getByRole("button", { name: "Rename" }));
    const field = within(editor).getByRole("textbox", { name: "Rename Lagoon" });
    await user.clear(field);
    await user.type(field, "Harbor{Enter}");
    editor = screen.getByRole("region", { name: "Editing Harbor" });
    await user.click(within(editor).getByRole("button", { name: "Delete" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    expect(screen.queryByRole("region", { name: /^Editing/ })).toBeNull();
    expect(JSON.parse(localStorage.getItem(THEMES_KEY)!)).toEqual([]);
    screen.getByText(/None yet/);
  });

  it("offers only the site's themes, with no editor, under the themes-only policy", async () => {
    const user = userEvent.setup();
    mount("packs");
    screen.getByRole("group", { name: /^Theme for: which look/ });
    screen.getByText("Theme for");
    const mariana = within(site()).getByRole("button", { name: /^Mariana/ });
    expect(mariana.hasAttribute("aria-expanded")).toBe(false);
    await user.click(mariana);
    expect(mariana.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("region", { name: /^Editing/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Edit / })).toBeNull();
    expect(screen.queryByRole("group", { name: "Your themes" })).toBeNull();
  });
});

// A look of your own that came from no theme here (#760), as one made before
// that was kept is: every part of it chosen, and nothing said of from where.
function ownLookFromNowhere() {
  const both = (v: unknown) => JSON.stringify({ dark: v, light: v });
  localStorage.setItem("ctrlcenter:activeTheme", JSON.stringify({ dark: { ...SAVED.dark, background: "#101820" }, light: { ...SAVED.light, background: "#f0f4f8" } }));
  localStorage.setItem("ctrlcenter:design", both("flat"));
  localStorage.setItem("ctrlcenter:scene", both("dots"));
  for (const [part, none] of [["tune", "none"], ["status", "none"], ["wallpaper", { src: "" }]] as const) localStorage.setItem(`ctrlcenter:${part}`, both(none));
}

// Mariana with another scene, which isn't saved as a theme.
async function changeMariana(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
  await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
  const editor = screen.getByRole("region", { name: "Editing Mariana" });
  await user.click(within(editor).getByRole("tab", { name: "Scene" }));
  const row = within(editor).getByRole("group", { name: SCENE_ROWS[0].name });
  await user.click(within(row).getAllByRole("button").find((b) => b.getAttribute("aria-pressed") === "false")!);
  await user.click(within(editor).getByRole("button", { name: "Close the editor" }));
}

// #1197: every theme with the look was marked as in use, the line named the
// first of them, and Edit opened that one: a site copy of a theme of yours,
// where yours could no longer be renamed, copied or deleted.
describe("ThemeBuilder: themes of the same look (#1197)", () => {
  const marianaPack = THEME_PACKS.find((p) => p.name === "Mariana")!;
  const twin = { ...marianaPack, name: "Trench", key: "custom-trench" };
  const mariana = { id: "m", name: "Deep water", design: marianaPack.design, scene: marianaPack.scene, font: marianaPack.font ?? "jakarta", tune: marianaPack.tune, dark: marianaPack.dark, light: marianaPack.light };
  const tile = (group: string, name: string) => within(screen.getByRole("group", { name: group })).getByRole("button", { name });
  const marked = () => [...document.querySelectorAll('[data-theme-tile] [aria-pressed="true"]')].map(named);
  const edit = () => screen.getByRole("button", { name: /^Edit / }).textContent;

  it("marks the one that was pressed, names it and edits it, after a reload too", async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEMES_KEY, JSON.stringify([mariana, { ...mariana, id: "n", name: "Deeper water" }]));
    const packs = [...THEME_PACKS, twin];
    let page = mount("all", DEFAULT_THEME, packs);
    for (const [group, name] of [
      ["Your themes", "Deeper water"],
      ["The site's themes", "Trench"],
      ["Your themes", "Deep water"],
      ["The site's themes", "Mariana"],
    ]) {
      await user.click(tile(group, name));
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect([marked(), edit()]).toEqual([[name], `Edit ${name}`]);
      screen.getByText(new RegExp(`^Dark${group === "Your themes" ? " and light" : ""}: ${name}\\b`));
      page.unmount();
      page = mount("all", DEFAULT_THEME, packs);
      await waitFor(() => expect([marked(), edit()]).toEqual([[name], `Edit ${name}`]));
    }
  });

  it("opens yours to rename and delete, where the site has a copy", async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEMES_KEY, JSON.stringify([mariana]));
    mount();
    await user.click(tile("Your themes", "Deep water"));
    await user.click(screen.getByRole("button", { name: "Edit Deep water" }));
    const editor = screen.getByRole("region", { name: "Editing Deep water" });
    for (const name of ["Rename", "Copy as code", "Delete"]) within(editor).getByRole("button", { name });
  });

  it("goes by the name a look from before this was put on under, and else the site's", async () => {
    localStorage.setItem(THEMES_KEY, JSON.stringify([mariana]));
    localStorage.setItem("ctrlcenter:design", JSON.stringify({ dark: marianaPack.design, light: marianaPack.design }));
    localStorage.setItem("ctrlcenter:scene", JSON.stringify({ dark: marianaPack.scene, light: marianaPack.scene }));
    localStorage.setItem("ctrlcenter:tune", JSON.stringify({ dark: marianaPack.tune ?? "none", light: marianaPack.tune ?? "none" }));
    const look = { dark: marianaPack.dark, light: marianaPack.light };
    localStorage.setItem("ctrlcenter:activeTheme", JSON.stringify({ ...look, names: { dark: "Deep water" } }));
    const page = mount();
    await waitFor(() => expect(marked()).toEqual(["Deep water"]));
    page.unmount();
    localStorage.setItem("ctrlcenter:activeTheme", JSON.stringify(look));
    mount();
    await waitFor(() => expect(marked()).toEqual(["Mariana"]));
  });

  // Deleted, it marked whatever else looked the same, which nobody had put on.
  it("marks yours once a site theme is saved as it is, and none once yours is deleted", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(tile("The site's themes", "Mariana"));
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    await user.click(screen.getByRole("button", { name: "Save as my theme" }));
    expect(marked()).toEqual(["My Mariana"]);
    screen.getByText(/^Dark and light: My Mariana\./);
    await user.click(within(screen.getByRole("region", { name: "Editing My Mariana" })).getByRole("button", { name: "Delete" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    screen.getByText("Deleted “My Mariana”.");
    expect(marked()).toEqual([]);
    screen.getByText(/^Dark and light: your own look\./);
    screen.getByRole("button", { name: "Edit your own look" });
    // Nothing's lost by another: Mariana has the same look.
    await user.click(tile("The site's themes", "Bloom"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(marked()).toEqual(["Bloom"]);
  });

  // #1094: "Grandma's quilt…" was added as something else, said once it had
  // been.
  it("says what one will be called among the site's before it's added", async () => {
    const user = userEvent.setup();
    const long = "Deep water off the old north pier, for the hallway tablet";
    const again = "Bloom by the window, where the evening light comes in";
    const site = [...THEME_PACKS, { ...marianaPack, key: "custom-9", name: "Bloom by the window, where the evening" }];
    localStorage.setItem(THEMES_KEY, JSON.stringify([{ ...mariana, name: long }, { ...mariana, id: "n", name: "bloom" }, { ...mariana, id: "o", name: again }]));
    const put: { name?: string }[][] = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      if (init?.body) put.push(JSON.parse(String(init.body)));
      return Response.json(init?.body ? [] : site.slice(-1).map((p) => ({ ...p, builtin: undefined })));
    });
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <ConfirmProvider>
          <ThemeBuilder packs={site} promote={{ siteMode: "dark" }} />
        </ConfirmProvider>
      </PrefsProvider>
    );
    for (const [name, words, added] of [
      [long, "It'll be called “Deep water off the old north pier, for” there, as a site theme's name has 40 characters at most.", "Deep water off the old north pier, for"],
      [again, "It'll be called “Bloom by the window, where the evening 2” there, as a site theme's name has 40 characters at most, and one there has that name already.", "Bloom by the window, where the evening 2"],
      ["bloom", "It'll be called “bloom 2” there, as one there has its name already.", "bloom 2"],
    ]) {
      await user.click(tile("Your themes", name));
      if (!screen.queryByRole("region", { name: /^Editing/ })) await user.click(screen.getByRole("button", { name: `Edit ${name}` }));
      const button = screen.getByRole("button", { name: "Add to site themes" });
      await user.click(button);
      const ask = await screen.findByRole("alertdialog", { name: `Add “${name}” to the site's themes?` });
      expect(ask.textContent).toContain(words);
      await user.click(within(ask).getByRole("button", { name: "Add to site themes" }));
      await screen.findByText(`“${added}” is now one of the site's themes.`);
      expect(put.at(-1)!.at(-1)!.name).toBe(added);
      expect(document.activeElement).toBe(button);
    }
    // Changed since it was saved, it's added as it was, which it says; and a
    // server that can't be reached isn't "Failed to fetch".
    await user.click(screen.getByRole("tab", { name: "Design" }));
    await user.click(screen.getByRole("button", { name: /^Clay/ }));
    let fail!: () => void;
    vi.stubGlobal("fetch", () => new Promise((_, reject) => (fail = () => reject(new TypeError("Failed to fetch")))));
    await user.click(screen.getByRole("button", { name: "Add to site themes" }));
    const ask = await screen.findByRole("alertdialog");
    expect(ask.textContent).toContain("It's added as you last saved it, without the changes since.");
    await user.click(within(ask).getByRole("button", { name: "Add to site themes" }));
    await screen.findByText("Adding “bloom” to the site's themes…");
    fail();
    await screen.findByText("Couldn't reach the server, so “bloom” isn't added. Try again.");
    vi.unstubAllGlobals();
  });

  // The review of #1094: asked once the site had answered, the question took
  // the place of one opened meanwhile, "Delete Lagoon?".
  it("asks at the press, and says so when the name turns out to be taken", async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEMES_KEY, JSON.stringify([{ ...mariana, name: "Deep water" }]));
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) =>
      // Hidden from visitors, so it isn't on the page.
      init?.body ? new Response("[]") : Response.json([{ key: "custom-1", hidden: true, name: "Deep water", design: "glass", scene: "none", dark: SAVED.dark, light: SAVED.light }])
    );
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <ConfirmProvider>
          <ThemeBuilder packs={THEME_PACKS} promote={{ siteMode: "dark" }} />
        </ConfirmProvider>
      </PrefsProvider>
    );
    await user.click(tile("Your themes", "Deep water"));
    await user.click(screen.getByRole("button", { name: "Edit Deep water" }));
    fireEvent.click(screen.getByRole("button", { name: "Add to site themes" }));
    const ask = screen.getByRole("alertdialog", { name: "Add “Deep water” to the site's themes?" });
    expect(ask.textContent).not.toContain("It'll be called");
    await user.click(within(ask).getByRole("button", { name: "Add to site themes" }));
    await screen.findByText("“Deep water 2” is now one of the site's themes. One there had the name “Deep water” already.");
    vi.unstubAllGlobals();
  });

  // The review of #1197: a look with only its design chosen kept nothing of
  // which theme it was saved as, so a reload marked the site's copy again.
  it("still marks yours after a reload when it was saved with no colors chosen", async () => {
    const user = userEvent.setup();
    const tree = (packs: ThemePack[]) => (
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <ConfirmProvider>
          <ThemeBuilder packs={packs} />
        </ConfirmProvider>
      </PrefsProvider>
    );
    const { unmount } = render(tree(THEME_PACKS));
    await user.click(document.querySelector("[data-edit]")!);
    await user.click(screen.getByRole("tab", { name: "Design" }));
    await user.click(screen.getByRole("button", { name: /^Clay/ }));
    const name = screen.getByRole("textbox", { name: "Name for your theme" });
    await user.clear(name);
    await user.type(name, "Mine{Enter}");
    screen.getByRole("region", { name: "Editing Mine" });
    unmount();
    const mine = JSON.parse(localStorage.getItem(THEMES_KEY)!)[0] as CustomTheme;
    render(tree([...THEME_PACKS, { ...packFromCustomTheme(mine), key: "custom-mine", name: "Mine" }]));
    const on = [...document.querySelectorAll<HTMLElement>("[data-theme-tile]")].filter((t) => t.querySelector('[aria-pressed="true"]'));
    expect(on.map((t) => t.dataset.themeTile)).toEqual([`saved:${mine.id}`]);
  });

  it("shows a theme among the site's once it's added there", async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEMES_KEY, JSON.stringify([mariana]));
    const calls: [string, string][] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push([init?.method ?? "GET", url]);
      return new Response("[]", { status: 200 });
    });
    refresh.mockClear();
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <ConfirmProvider>
          <ThemeBuilder packs={THEME_PACKS} promote={{ siteMode: "dark" }} />
        </ConfirmProvider>
      </PrefsProvider>
    );
    await user.click(tile("Your themes", "Deep water"));
    await user.click(screen.getByRole("button", { name: "Edit Deep water" }));
    await user.click(screen.getByRole("button", { name: "Add to site themes" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Add to site themes" }));
    await screen.findByText("“Deep water” is now one of the site's themes.");
    expect(calls).toEqual([["GET", "/api/themes"], ["PUT", "/api/themes"]]);
    expect(refresh).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});

describe("ThemeBuilder: a theme with a density of its own (#1297)", () => {
  const ledger = THEME_PACKS.find((p) => p.name === "Ledger")!;
  const roomy = { ...ledger, name: "Roomy", key: "custom-roomy", density: "spacious" as const };
  const tile = (name: string) => within(site()).getByRole("button", { name: new RegExp(`^${name}`) });
  const pressed = (name: string) => tile(name).getAttribute("aria-pressed");

  it("offers Undo once the density is changed, and goes back to the theme's", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(tile("Ledger"));
    await user.click(screen.getByRole("button", { name: "Edit Ledger" }));
    const editor = screen.getByRole("region", { name: "Editing Ledger" });
    within(editor).getByText("As the site has it");
    await user.click(within(editor).getByRole("tab", { name: "Font" }));
    const density = within(editor).getByRole("group", { name: /density/i });
    await user.click(within(density).getByRole("button", { name: "Spacious" }));
    within(editor).getByText("Changed");
    // Still the theme that's on: there's no look to lose, so none is asked about.
    expect(pressed("Ledger")).toBe("true");
    await user.click(within(editor).getByRole("button", { name: "Undo the changes" }));
    within(editor).getByText("As the site has it");
    expect(document.documentElement.style.getPropertyValue("--density")).toBe("0.85");
  });

  it("keeps the tile where it was pressed as the page above it changes height", async () => {
    const user = userEvent.setup();
    const scrolled = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    // Compact draws what's above the tile 200px shorter.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const top = document.documentElement.style.getPropertyValue("--density") === "0.85" ? 500 : 700;
      return new DOMRect(0, this.dataset.themeTile ? top : 0, 100, 60);
    });
    mount();
    await user.click(tile("Ledger"));
    await waitFor(() => expect(scrolled).toHaveBeenCalledWith({ top: -200, behavior: "instant" }));
    vi.restoreAllMocks();
  });

  it("tells two themes apart that differ by it alone", async () => {
    const user = userEvent.setup();
    mount("all", DEFAULT_THEME, [...THEME_PACKS, roomy]);
    await user.click(tile("Roomy"));
    expect([pressed("Ledger"), pressed("Roomy")]).toEqual(["false", "true"]);
    screen.getByRole("button", { name: "Edit Roomy" });
    await user.click(tile("Ledger"));
    expect([pressed("Ledger"), pressed("Roomy")]).toEqual(["true", "false"]);
  });
});

describe("ThemeBuilder: your own look (#760)", () => {
  // #824: the editor's preview is drawn with the page's own settings, and
  // the page is at the reader's own text size where they have one.
  it("shows the theme's text size in the editor's preview where the reader has their own", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("ctrlcenter:text-size", "large");
    window.localStorage.setItem("ctrlcenter:typography", JSON.stringify({ dark: { textSize: "small" }, light: null }));
    mount();
    await user.click(screen.getByRole("button", { name: /^Edit / }));
    const card = screen.getByLabelText("Preview of the dark theme");
    expect(document.documentElement.style.getPropertyValue("--text-size")).toBe("1.15");
    expect([card.classList.contains("type-scope"), card.style.getPropertyValue("--text-size")]).toEqual([true, "0.9"]);
    // Saved as a theme, the theme has its own size, not the reader's.
    const editor = screen.getByRole("region", { name: /^Editing/ });
    await user.click(within(editor).getByRole("button", { name: "Save as my theme" }));
    expect(JSON.parse(window.localStorage.getItem("ctrlcenter:themes")!)[0].typography).toEqual({ textSize: "small" });
  });

  it("offers Edit for a look no theme holds, and saves it as a theme", async () => {
    const user = userEvent.setup();
    ownLookFromNowhere();
    mount();
    await screen.findByText(/^Dark and light: your own look/);
    await user.click(screen.getByRole("button", { name: "Edit your own look" }));
    const editor = screen.getByRole("region", { name: "Editing your own look" });
    within(editor).getByText("Not saved as a theme yet");
    expect((within(editor).getByRole("textbox", { name: "Name for your theme" }) as HTMLInputElement).value).toBe("My look");
    await user.click(within(editor).getByRole("button", { name: "Save as my theme" }));
    const mine = screen.getByRole("group", { name: "Your themes" });
    expect(within(mine).getByRole("button", { name: /^My look/ }).getAttribute("aria-pressed")).toBe("true");
    screen.getByRole("region", { name: "Editing My look" });
  });

  it("asks before a press replaces it, and keeps it when you don't", async () => {
    const user = userEvent.setup();
    mount();
    await changeMariana(user);
    const mariana = within(site()).getByRole("button", { name: /^Mariana/ });
    await user.click(mariana);
    const ask = await screen.findByRole("alertdialog");
    within(ask).getByText(/^Your dark look is Mariana with changes that aren't saved as a theme, and can't be recovered once replaced\./);
    // It may be its fonts or its type alone that are its own, not its colors.
    expect(ask.textContent).not.toMatch(/colors of your own/);
    await user.click(within(ask).getByRole("button", { name: "Cancel" }));
    // Still the one that's on, and it says it's changed.
    expect([mariana.getAttribute("aria-pressed"), mariana.textContent]).toEqual(["true", expect.stringMatching(/Changed$/)]);
    screen.getByText(/^Dark: Mariana with changes/);
    await user.click(mariana);
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Use it" }));
    expect([mariana.getAttribute("aria-pressed"), mariana.textContent]).toEqual(["true", expect.not.stringMatching(/Changed/)]);
  });

  // #824's second try-out: the question listed what goes back to the
  // site's and left out the text size, the headings and the number font.
  it("says all that goes back to the site's before Use the site's theme", async () => {
    const user = userEvent.setup();
    mount();
    window.localStorage.setItem("ctrlcenter:typography", JSON.stringify({ dark: { textSize: "large", numberFont: "jetbrains" }, light: null }));
    await user.click(screen.getByRole("button", { name: "Use the site's theme" }));
    const ask = await screen.findByRole("alertdialog");
    expect(ask.textContent).toContain("colors, design, scene, fonts and icons");
    expect(ask.textContent).toContain("the look's density, text size, headings and number font");
    // Nothing was made here to lose, so it isn't said (#1353).
    expect(ask.textContent).not.toContain("recovered");
    await user.click(within(ask).getByRole("button", { name: "Use the site's theme" }));
    expect(window.localStorage.getItem("ctrlcenter:typography")).toBeNull();
  });

  // #1051: a look from a theme only another browser keeps arrived as
  // "your own look".
  it("names a look by a theme another browser keeps, and says where it is before replacing it", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "ctrlcenter:activeTheme",
      JSON.stringify({ dark: SAVED.dark, light: SAVED.light, names: { dark: "Lagoon", light: "Lagoon" } })
    );
    localStorage.setItem("ctrlcenter:design", JSON.stringify({ dark: "flat", light: "flat" }));
    mount();
    await screen.findByText(/^Dark and light: Lagoon\./);
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    const ask = await screen.findByRole("alertdialog");
    within(ask).getByText(/Lagoon, a theme saved in another browser, not this one/);
  });

  it("doesn't ask when the look is a theme's", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

// #765: Edit scrolled its editor into view and left focus on the button,
// by then above the screen.
describe("ThemeBuilder: Edit moves focus into the editor (#765)", () => {
  it("focuses the editor's tab", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const editor = screen.getByRole("region", { name: "Editing Mariana" });
    await waitFor(() => expect(document.activeElement).toBe(within(editor).getByRole("tab", { name: "Colors" })));
  });
});

describe("ThemeBuilder: what the review found (#660)", () => {
  const look = () => screen.getAllByRole("group", { name: /^(Theme for|Editing): which look/ })[0];
  const yours = () => screen.getByRole("group", { name: "Your themes" });

  it("puts one site theme on both looks under the themes-only policy", async () => {
    const user = userEvent.setup();
    mount("packs");
    const mariana = within(site()).getByRole("button", { name: /^Mariana/ });
    await user.click(mariana);
    await user.click(within(look()).getByRole("button", { name: /light/i }));
    await user.click(mariana);
    screen.getByText(/^Dark and light: Mariana\./);
    expect(within(look()).getByRole("button", { name: /light/i }).getAttribute("aria-pressed")).toBe("true");
  });

  it("puts a site theme on the other look, keeping its editor open; a press never closes it", async () => {
    const user = userEvent.setup();
    mount();
    const mariana = within(site()).getByRole("button", { name: /^Mariana/ });
    await user.click(mariana);
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    await user.click(within(look()).getByRole("button", { name: /light/i }));
    await user.click(mariana);
    screen.getByRole("region", { name: "Editing Mariana" });
    screen.getByText(/^Dark and light: Mariana\./);
    await user.click(mariana);
    screen.getByRole("region", { name: "Editing Mariana" });
    // Picking another while it's open moves the editor to it.
    await user.click(within(site()).getByRole("button", { name: /^Outrun/ }));
    screen.getByRole("region", { name: "Editing Outrun" });
  });

  it("names a theme of yours for the look still wearing it", async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEMES_KEY, JSON.stringify([SAVED]));
    mount();
    await user.click(within(yours()).getByRole("button", { name: /^Lagoon/ }));
    screen.getByText(/^Dark and light: Lagoon\./);
    await user.click(within(look()).getByRole("button", { name: /light/i }));
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    screen.getByText(/^Dark: Lagoon · Light: Mariana\./);
  });

  it("ties a theme of yours to its editor, and copies it as saved, not as changed", async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEMES_KEY, JSON.stringify([SAVED]));
    mount();
    const lagoon = within(yours()).getByRole("button", { name: /^Lagoon/ });
    await user.click(lagoon);
    await user.click(screen.getByRole("button", { name: "Edit Lagoon" }));
    const editor = screen.getByRole("region", { name: "Editing Lagoon" });
    expect(screen.getByRole("button", { name: "Edit Lagoon" }).getAttribute("aria-controls")).toBe(editor.id);
    expect(within(editor).getByRole("button", { name: "Close the editor" }).className).toContain(buttonClasses("ghost", "icon"));
    await user.click(within(editor).getByRole("tab", { name: "Design" }));
    await user.click(within(editor).getByRole("button", { name: /^Glass/ }));
    expect(within(editor).getByRole("button", { name: "Save" })).toHaveProperty("disabled", false);
    await user.click(within(editor).getByRole("button", { name: "Copy as code" }));
    const copied = decodeThemeCode(await navigator.clipboard.readText());
    expect(copied).toMatchObject({ name: "Lagoon", design: "flat" });
  });

  // #1371: there was only the code, and Help had the link made by hand.
  it("copies a theme as a link that offers it, or puts the link in the box where the clipboard's out of reach", async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEMES_KEY, JSON.stringify([SAVED]));
    mount();
    await user.click(within(yours()).getByRole("button", { name: /^Lagoon/ }));
    await user.click(screen.getByRole("button", { name: "Edit Lagoon" }));
    const press = () => user.click(within(screen.getByRole("region", { name: "Editing Lagoon" })).getByRole("button", { name: "Copy as link" }));
    await press();
    const link = new URL(await navigator.clipboard.readText());
    expect([link.origin, link.pathname]).toEqual([window.location.origin, "/account"]);
    expect(decodeThemeCode(link.hash.replace("#theme=", ""))).toMatchObject({ name: "Lagoon", design: "flat" });
    screen.getByText("Copied a link to “Lagoon”. Whoever opens it here is asked whether to put it on.");
    const write = vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    await press();
    screen.getByText("Couldn't reach the clipboard — the link is in the box, ready to copy.");
    screen.getByDisplayValue(link.href);
    write.mockRestore();
  });

  // #1371: nothing here said the site's look changes by itself.
  it.each([
    [false, "day", /^Dark and light: [^.]+\. The site's changes by day and night: this is its daytime one\. Press a theme/],
    [false, "night", /this is its night one\. Press a theme/],
    [true, "day", /^This site changes its theme by day and night, until you choose one\. Press a theme to use it, in light and dark alike\./],
  ] as const)("says that the site changes its theme by day and night (in the welcome: %s, %s)", async (bothLooks, phase, words) => {
    const user = userEvent.setup();
    const theme = settingsSchema.parse({}).theme;
    const site = themeWithPack(theme, THEME_PACKS[1]);
    render(
      <PrefsProvider
        defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }}
        weatherEnabled={false}
        defaultTheme={site}
        schedule={{
          config: { enabled: true, mode: "fixed", day: "Frostbite", night: "Halftone", dayStart: phase === "day" ? "00:00" : "23:59", nightStart: phase === "day" ? "23:59" : "00:00" },
          base: theme,
          day: site,
          night: site,
          phase,
          location: { latitude: 0, longitude: 0 },
          timeZone: "UTC",
        }}
      >
        <ConfirmProvider>
          <ThemeBuilder packs={THEME_PACKS} policy="all" bothLooks={bothLooks} />
        </ConfirmProvider>
      </PrefsProvider>
    );
    const line = () => screen.getByRole("heading", { name: "Theme" }).nextElementSibling!.textContent!;
    await waitFor(() => expect(line()).toMatch(words));
    if (bothLooks) return;
    // With a theme of their own for both, it isn't theirs to know.
    await user.click(within(screen.getByRole("group", { name: "The site's themes" })).getByRole("button", { name: /^Bloom/ }));
    await user.click(within(screen.getByRole("group", { name: /^Theme for/ })).getByRole("button", { name: "light" }));
    await user.click(within(screen.getByRole("group", { name: "The site's themes" })).getByRole("button", { name: /^Bloom/ }));
    expect(line()).toMatch(/^Dark and light: Bloom\. Press/);
  });
});

// #745: before the look has hydrated, React doesn't know the mode on screen
// (only the inline theme script does), so the page as first served claims
// neither: no Theme for chip pressed, no theme ticked, and both previews
// drawn for CSS to show the page's (.theme-light).
describe("ThemeBuilder before the look has loaded (#745)", () => {
  const served = () => {
    const html = renderToString(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <ConfirmProvider>
          <ThemeBuilder packs={THEME_PACKS} policy="all" />
        </ConfirmProvider>
      </PrefsProvider>
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    return doc.body;
  };

  it("presses neither look and ticks no theme", () => {
    const body = served();
    const chips = [...body.querySelectorAll('[role="group"][aria-label^="Theme for"] button')];
    expect(chips.map((c) => [c.textContent, c.getAttribute("aria-pressed")])).toEqual([
      ["dark", "false"],
      ["light", "false"],
    ]);
    expect(body.querySelector('[aria-pressed="true"]')).toBeNull();
  });

  it("draws each site theme's preview in both modes, for the page's scheme to pick", () => {
    const body = served();
    const card = body.querySelector('[role="group"][aria-labelledby] li');
    expect(card?.querySelector('span[class*="[.theme-light_&]:hidden"]')).toBeTruthy();
    expect(card?.querySelector('span[class*="[.theme-light_&]:contents"]')).toBeTruthy();
  });

  it("draws one preview, in the mode on screen, once it has", () => {
    mount();
    const card = within(site()).getAllByRole("listitem")[0];
    expect(card.querySelector('span[class*="[.theme-light_&]"]')).toBeNull();
    expect(within(screen.getByRole("group", { name: /^Theme for/ })).getByRole("button", { name: "dark" }).getAttribute("aria-pressed")).toBe("true");
  });
});

// #1285: where the admin made the site's look, no tile holds it, and everyone
// who hadn't chosen another had no way into the builder.
describe("ThemeBuilder: a site look none of its themes hold", () => {
  const OWN: DefaultTheme = { ...DEFAULT_THEME, accentFrom: "#112233", accentTo: "#445566" };

  it("offers Edit on the site's look, which becomes your own once changed", async () => {
    const user = userEvent.setup();
    mount("all", OWN);
    screen.getByText(/^Dark and light: the site's look\./);
    await user.click(screen.getByRole("button", { name: "Edit the site's look" }));
    const editor = screen.getByRole("region", { name: "Editing the site's look" });
    within(editor).getByText("As the site has it");
    await user.click(within(editor).getByRole("button", { name: "Navy" }));
    const mine = screen.getByRole("region", { name: "Editing your own look" });
    within(mine).getByText("In Navy colors, not saved as a theme yet");
    screen.getByRole("button", { name: "Edit your own look" });
  });

  it("doesn't ask before replacing it, as it can always be had back", async () => {
    const user = userEvent.setup();
    mount("all", OWN);
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

// #1197: what was said, where there was nothing or the wrong thing, and where
// the keyboard was left.
describe("ThemeBuilder: what's said, and where focus goes (#1197)", () => {
  const yours = () => within(screen.getByRole("group", { name: "Your themes" }));
  const said = () => screen.getAllByRole("status").at(-1)!.textContent;
  const lagoon = () => localStorage.setItem(THEMES_KEY, JSON.stringify([SAVED]));
  const editLagoon = async (user: ReturnType<typeof userEvent.setup>) => {
    lagoon();
    mount();
    await user.click(yours().getByRole("button", { name: "Lagoon" }));
    await user.click(screen.getByRole("button", { name: "Edit Lagoon" }));
    const editor = screen.getByRole("region", { name: "Editing Lagoon" });
    await waitFor(() => expect(document.activeElement).toBe(within(editor).getByRole("tab", { name: "Colors" })));
    return editor;
  };
  const upload = async (user: ReturnType<typeof userEvent.setup>, text: string) => {
    await user.upload(screen.getByLabelText("Import themes file"), new File([text], "themes.json", { type: "application/json" }));
  };

  it("says what an import left out and why, and what's wrong with a file it can't use", async () => {
    const user = userEvent.setup();
    lagoon();
    mount();
    const other = { ...SAVED, name: "Harbor" };
    for (const [file, words] of [
      [JSON.stringify([other]), "Imported 1 theme."],
      [JSON.stringify([SAVED, other, { ...SAVED, name: "Reef" }, { ...SAVED, name: "Cove" }, { name: "no colors" }]), "Imported 2 themes. Left out 2 already in your themes and 1 that can't be read (“no colors”)."],
      [JSON.stringify([SAVED]), "Nothing new to import. Left out 1 already in your themes."],
      [JSON.stringify([SAVED]).slice(0, 60), "That file can't be read: it's damaged, cut short, or not a themes export. Nothing was imported."],
      ["42", "That file doesn't contain any saved themes."],
      [JSON.stringify([{ ...SAVED, name: "Lagoon by night ".repeat(9) }]), "Imported 1 theme. A name had more than 120 characters, so the end is cut."],
      ["[1, 2]", "Nothing was imported: none of the 2 themes in that file can be read."],
      ['[{ "name": "no colors" }]', "Nothing was imported: the one theme in that file can't be read (“no colors”)."],
      [JSON.stringify(["A", "B", "C", "D"].map((name) => ({ name })).concat([{}] as never)), "Nothing was imported: none of the 5 themes in that file can be read (“A”, “B”, “C” and 2 more)."],
      // #1353: put on with others in their place, and nothing said.
      [JSON.stringify([{ ...SAVED, name: "Bay", design: "origami", fontLight: "nosuchfont" }]), "Imported 1 theme. “Bay” has a design (“origami”) and a font (“nosuchfont”) this version doesn't have, so it looks different here."],
      // Of those taken in, not of the ones left out.
      [JSON.stringify([{ ...SAVED, name: "" }]), "Imported 1 theme. One came without a name, so it's called “Untitled theme”."],
      [JSON.stringify([{ ...SAVED, name: "" }, { ...SAVED, name: "Bay", design: "origami", fontLight: "nosuchfont" }, { ...SAVED, name: "Lagoon by night ".repeat(9) }, { ...SAVED, name: "Quay" }]), "Imported 1 theme. Left out 3 already in your themes."],
      [JSON.stringify([{ ...SAVED, name: "Sound", density: "tiny" }, { ...SAVED, name: " ", font: "lora", icons: { shape: "star" } }]), "Imported 2 themes. One came without a name, so it's called “Untitled theme 2”. “Sound” and “Untitled theme 2” have parts this version doesn't have, so they look different here."],
    ]) {
      await upload(user, file);
      await waitFor(() => expect(said()).toBe(words));
    }
  });

  // #1371: each was "Untitled theme", and only their pictures told them apart.
  it("numbers the ones that come without a name, and knows them when they come again", async () => {
    const user = userEvent.setup();
    mount();
    const nameless = [{ ...SAVED, name: "" }, { ...SAVED, name: " ", scene: "none" }, { ...SAVED, name: undefined, design: "clay" }];
    const names = () => JSON.parse(localStorage.getItem(THEMES_KEY)!).map((t: CustomTheme) => t.name);
    await upload(user, JSON.stringify(nameless));
    await waitFor(() => expect(said()).toBe("Imported 3 themes. 3 came without a name, so they're called “Untitled theme”, “Untitled theme 2” and “Untitled theme 3”."));
    expect(names()).toEqual(["Untitled theme", "Untitled theme 2", "Untitled theme 3"]);
    await upload(user, JSON.stringify([...nameless].reverse()));
    await waitFor(() => expect(said()).toBe("Nothing new to import. Left out 3 already in your themes."));
    // By a code too: the one it is, or the next number.
    for (const [scene, name] of [["none", "Untitled theme 2"], ["aurora", "Untitled theme 4"]]) {
      await user.click(screen.getByRole("button", { name: "Paste a code" }));
      await user.click(screen.getByRole("textbox", { name: "Theme code" }));
      await user.paste(encodeThemeCode({ ...SAVED, name: "", scene } as CustomTheme));
      await user.click(screen.getByRole("button", { name: "Apply" }));
      expect(said()).toMatch(new RegExp(`^Applied “${name}”`));
    }
    expect(names()).toHaveLength(4);
  });

  // #1094: what 3.8.0 kept of a long name, and its whole name in the file it
  // came from.
  it("gives a theme whose name was cut its whole name back, rather than adding it again", async () => {
    const user = userEvent.setup();
    const whole = "Harbour lights for the kitchen wall tablet by the door";
    const den = { ...SAVED, design: "clay", name: "Harbour lights for the den" };
    localStorage.setItem(THEMES_KEY, JSON.stringify([{ ...SAVED, name: "Harbour lights for the kitchen wall…" }, { ...den, id: "t2" }, { ...SAVED, id: "t3", scene: "none", name: whole.slice(0, 40) }]));
    mount();
    await user.click(yours().getByRole("button", { name: "Harbour lights for the kitchen wall…" }));
    // The same look by two whole names: one is the cut one's, the other new.
    await upload(user, JSON.stringify([{ ...SAVED, name: whole }, { ...SAVED, name: `${whole} 2` }, { ...den, name: `${den.name} too, where it is dark` }]));
    await waitFor(() => expect(said()).toBe(`Imported 2 themes. Gave 1 you already have its whole name. “${whole.slice(0, 40).trim()}” is kept too: its name was cut short, and its look is different.`));
    const names = () => JSON.parse(localStorage.getItem(THEMES_KEY)!).map((t: CustomTheme) => `${t.id.length > 2 ? "new" : t.id} ${t.name}`);
    expect(names()).toEqual([`t1 ${whole}`, `t2 ${den.name}`, `t3 ${whole.slice(0, 40)}`, `new ${whole} 2`, `new ${den.name} too, where it is dark`]);
    // Worn, it's still the one marked, by its new name.
    expect(yours().getByRole("button", { name: whole }).getAttribute("aria-pressed")).toBe("true");
    // A code does the same, and goes on.
    await user.click(screen.getByRole("button", { name: "Paste a code" }));
    await user.click(screen.getByRole("textbox", { name: "Theme code" }));
    await user.paste(encodeThemeCode({ ...SAVED, scene: "none", name: whole } as CustomTheme));
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(said()).toBe(`Applied “${whole}”.`);
    expect(names()[2]).toBe(`t3 ${whole}`);
    // One nobody here could have made, with more than is kept.
    await user.click(screen.getByRole("button", { name: "Paste a code" }));
    await user.click(screen.getByRole("textbox", { name: "Theme code" }));
    await user.paste(encodeThemeCode({ ...SAVED, name: "x".repeat(130) } as CustomTheme));
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(said()).toMatch(/ and saved it to your themes\. Its name had more than 120 characters, so the end of it is cut\.$/);
  });

  it("opens the code box ready to paste into, says what's wrong with a code, and goes to the theme it brought", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Paste a code" }));
    const box = screen.getByRole("textbox", { name: "Theme code" });
    expect(document.activeElement).toBe(box);
    const code = encodeThemeCode(SAVED as CustomTheme);
    for (const [text, words] of [
      ["hello", "That isn't a theme code. One starts with “ctc1.”"],
      [code.slice(0, -30), "That code is damaged or cut short. Copy all of it again, then paste it here."],
    ]) {
      await user.clear(box);
      await user.paste(text);
      await user.keyboard("{Enter}");
      expect(said()).toBe(words);
      expect(document.activeElement).toBe(box);
    }
    await user.clear(box);
    await user.paste(code);
    await user.keyboard("{Enter}");
    expect(said()).toBe("Applied “Lagoon” and saved it to your themes.");
    await waitFor(() => expect(document.activeElement).toBe(yours().getByRole("button", { name: "Lagoon" })));
  });

  it("says a link's theme would replace a look of your own, and starts on Cancel", async () => {
    localStorage.setItem("ctrlcenter:tune", JSON.stringify({ dark: null, light: { radius: 0 } }));
    window.location.hash = `#theme=${encodeThemeCode(SAVED as CustomTheme)}`;
    mount();
    const ask = await screen.findByRole("alertdialog", { name: "Apply the theme “Lagoon” from this link?" });
    within(ask).getByText(/replacing your current look\. Your light look is your own, not saved as a theme, and can't be recovered once replaced\.$/);
    expect(document.activeElement?.textContent).toBe("Cancel");
  });

  it("says a damaged link is damaged, and changes nothing", async () => {
    window.location.hash = `#theme=${encodeThemeCode(SAVED as CustomTheme).slice(0, -30)}`;
    mount();
    await waitFor(() => expect(said()).toMatch(/^That link's theme code is damaged or cut short/));
    expect(localStorage.getItem(THEMES_KEY)).toBeNull();
  });

  it("says a blank name wasn't taken, and goes to the name, where that's said", async () => {
    const user = userEvent.setup();
    const editor = await editLagoon(user);
    const rename = () => within(editor).getByRole("button", { name: "Rename" });
    for (const [keys, words] of [
      ["   {Enter}", "A name can't be blank, so it's still “Lagoon”."],
      ["Reef{Escape}", "As you saved it"],
      ["Reef{Enter}", "As you saved it"],
    ]) {
      await user.click(rename());
      const field = within(editor).getByRole("textbox", { name: "Rename Lagoon" });
      await user.clear(field);
      await user.type(field, keys);
      // Escape in the field is the field's: the editor stays.
      within(editor).getByText(words);
      await waitFor(() => expect(document.activeElement).toBe(within(editor).getByRole("heading", { name: /^Editing / })));
    }
    screen.getByRole("region", { name: "Editing Reef" });
  });

  // The review of #1197: said only over a theme as it was saved, it turned up
  // once the changes were undone.
  it("says a blank name wasn't taken over a changed look too, and not again after", async () => {
    const user = userEvent.setup();
    const editor = await editLagoon(user);
    await user.click(within(editor).getByRole("tab", { name: "Design" }));
    await user.click(within(editor).getByRole("button", { name: /^Clay/ }));
    within(editor).getByText("Changed, not saved yet");
    await user.click(within(editor).getByRole("button", { name: "Rename" }));
    const field = within(editor).getByRole("textbox", { name: "Rename Lagoon" });
    await user.clear(field);
    await user.type(field, " {Enter}");
    within(editor).getByText(/^A name can't be blank/);
    await user.click(within(editor).getByRole("button", { name: "Undo the changes" }));
    within(editor).getByText("As you saved it");
    await user.click(within(editor).getByRole("button", { name: /^Clay/ }));
    within(editor).getByText("Changed, not saved yet");
  });

  it("goes to the last of your themes once one is deleted, with the word on it below", async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEMES_KEY, JSON.stringify(["Reef", "Cove", "Bay"].map((name, i) => ({ ...SAVED, id: `t${i}`, name, scene: "none", dark: { ...SAVED.dark, accentFrom: `#12345${i}` } }))));
    mount();
    await user.click(yours().getByRole("button", { name: "Reef" }));
    await user.click(screen.getByRole("button", { name: "Edit Reef" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    expect(said()).toBe("Deleted “Reef”.");
    await waitFor(() => expect(document.activeElement).toBe(yours().getByRole("button", { name: "Bay" })));
  });

  // What 3.8.0 kept of two long names is one name.
  it("says how names that were cut alike are had back", async () => {
    const user = userEvent.setup();
    const cut = "Kitchen wall tablet, warm evening…";
    localStorage.setItem(THEMES_KEY, JSON.stringify([{ ...SAVED, name: cut }, { ...SAVED, id: "t2", name: cut, scene: "none" }]));
    mount();
    screen.getByText("Some of your themes share a name: import the file they came from again for their whole names, or rename one so you can tell them apart.");
    await user.click(yours().getAllByRole("button", { name: cut })[0]);
    // Once, as it's in both, and with no full stop after the name's own "…".
    screen.getByText(/^Dark and light: Kitchen wall tablet, warm evening… Press a theme/);
  });

  // The try-out of #1197: it went to a tab above the screen.
  it("goes back to the part it came from when Save or Undo is pressed from the keyboard", async () => {
    const user = userEvent.setup();
    const editor = await editLagoon(user);
    await user.click(within(editor).getByRole("tab", { name: "Design" }));
    for (const [design, press] of [["Clay", "Undo the changes"], ["Clay", "Save"]]) {
      const part = within(editor).getByRole("button", { name: new RegExp(`^${design}`) });
      part.focus();
      await user.keyboard("{Enter}");
      within(editor).getByRole("button", { name: press }).focus();
      await user.keyboard("{Enter}");
      expect(within(editor).queryByRole("button", { name: press })).toBeNull();
      expect(document.activeElement).toBe(part);
    }
  });

  it("leaves Escape to a search with something in it, and to a name being composed", async () => {
    const user = userEvent.setup();
    const editor = await editLagoon(user);
    await user.click(within(editor).getByRole("button", { name: "Rename" }));
    fireEvent.keyDown(within(editor).getByRole("textbox", { name: "Rename Lagoon" }), { key: "Escape", isComposing: true });
    within(editor).getByRole("textbox", { name: "Rename Lagoon" });
    await user.keyboard("{Escape}");
    await user.click(within(editor).getByRole("tab", { name: "Font" }));
    const search = within(editor).getByRole("searchbox");
    await user.type(search, "mono");
    // Its own to clear it with, in a browser.
    expect(fireEvent.keyDown(search, { key: "Escape" })).toBe(true);
    expect(editor.isConnected).toBe(true);
    await user.clear(search);
    await user.keyboard("{Escape}");
    expect(editor.isConnected).toBe(false);
  });

  it("leaves focus where a press put it when a rename ends by it", async () => {
    const user = userEvent.setup();
    const editor = await editLagoon(user);
    await user.click(within(editor).getByRole("button", { name: "Rename" }));
    await user.type(within(editor).getByRole("textbox", { name: "Rename Lagoon" }), " two");
    const design = within(editor).getByRole("tab", { name: "Design" });
    await user.click(design);
    screen.getByRole("region", { name: "Editing Lagoon two" });
    await new Promise((done) => requestAnimationFrame(done));
    expect(document.activeElement).toBe(design);
  });

  it("closes the editor with Escape or its button, back to the theme's tile", async () => {
    const user = userEvent.setup();
    const editor = await editLagoon(user);
    await user.keyboard("{Escape}");
    expect(editor.isConnected).toBe(false);
    const tile = yours().getByRole("button", { name: "Lagoon" });
    await waitFor(() => expect(document.activeElement).toBe(tile));
    await user.click(screen.getByRole("button", { name: "Edit Lagoon" }));
    await user.click(screen.getByRole("button", { name: "Close the editor" }));
    await waitFor(() => expect(document.activeElement).toBe(tile));
    // Deleted, its tile is gone too.
    await user.click(screen.getByRole("button", { name: "Edit Lagoon" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Paste a code" })));
  });

  it("goes into the new theme's editor after Save as my theme, and says a name is needed", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const name = screen.getByRole("textbox", { name: "Name for your theme" });
    await user.clear(name);
    screen.getByText("Give it a name to save it.");
    await user.type(name, "Reef{Enter}");
    const editor = screen.getByRole("region", { name: "Editing Reef" });
    await waitFor(() => expect(document.activeElement).toBe(within(editor).getByRole("tab", { name: "Colors" })));
  });

  // One of yours goes on both looks: the light one was lost unsaid.
  it("asks before one of yours, or a pasted code's, replaces a look of your own on the other mode", async () => {
    const user = userEvent.setup();
    lagoon();
    localStorage.setItem("ctrlcenter:tune", JSON.stringify({ dark: null, light: { radius: 0 } }));
    mount();
    await user.click(yours().getByRole("button", { name: "Lagoon" }));
    const ask = await screen.findByRole("alertdialog", { name: "Use Lagoon?" });
    within(ask).getByText("Your light look is your own, not saved as a theme, and can't be recovered once replaced. To keep it, close this, switch to Light, then press Edit and save it as a theme.");
    await user.click(within(ask).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Paste a code" }));
    await user.paste(encodeThemeCode({ ...SAVED, name: "Reef" } as CustomTheme));
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await user.click(within(await screen.findByRole("alertdialog", { name: "Use Reef?" })).getByRole("button", { name: "Cancel" }));
    expect(yours().queryByRole("button", { name: "Reef" })).toBeNull();
    expect(JSON.parse(localStorage.getItem("ctrlcenter:tune")!).light).toEqual({ radius: 0 });
    // Each look is called what it is, where they aren't the same.
    cleanup();
    const colors = (background: string) => ({ background, foreground: "#ffffff", accentFrom: "#123456", accentTo: "#654321" });
    localStorage.setItem("ctrlcenter:activeTheme", JSON.stringify({ dark: colors("#111111"), light: colors("#222222"), names: { dark: "Harbor", light: "Meadow" } }));
    mount();
    await user.click(yours().getByRole("button", { name: "Lagoon" }));
    within(await screen.findByRole("alertdialog")).getByText(
      "Your dark look is Harbor, a theme saved in another browser, not this one, and your light look is Meadow, a theme saved in another browser, not this one, so here they can't be recovered once replaced. To keep them, close this, then press Edit and save them as a theme."
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    cleanup();
    localStorage.removeItem("ctrlcenter:activeTheme");
    mount();
    // A site theme goes on dark alone, and leaves the light one be.
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

// #937: a palette left the look nameless, its theme no longer in use, and a
// theme pressed after it warned of colors that couldn't be had back.
describe("ThemeBuilder: a theme in a palette's colors (#937)", () => {
  const palette = (name: string) => BASE_THEMES.find((p) => p.name === name)!;
  const pick = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(within(screen.getByRole("group", { name: "Palettes" })).getByRole("button", { name }));
  const stored = (key: string) => JSON.parse(localStorage.getItem(`ctrlcenter:${key}`) ?? "null");
  const lagoon = () => localStorage.setItem(THEMES_KEY, JSON.stringify([SAVED]));

  it("goes by the theme's name and the palette's, and a saved one is put back from its editor, however much later", async () => {
    const user = userEvent.setup();
    lagoon();
    const first = mount();
    await user.click(within(screen.getByRole("group", { name: "Your themes" })).getByRole("button", { name: /^Lagoon/ }));
    await user.click(screen.getByRole("button", { name: "Edit Lagoon" }));
    await pick(user, "Fjord");
    screen.getByText(/^Dark and light: Lagoon in Fjord colors\./);
    screen.getByText("In Fjord colors, on your pages now. Not saved in the theme.");
    // Left there, and come back to.
    first.unmount();
    mount();
    await user.click(await screen.findByRole("button", { name: "Edit Lagoon" }));
    const editor = screen.getByRole("region", { name: "Editing Lagoon" });
    within(editor).getByText("In Fjord colors, not saved yet");
    await user.click(within(editor).getByRole("button", { name: "Undo the changes" }));
    screen.getByText(/^Dark and light: Lagoon\./);
    within(editor).getByText("As you saved it");
    // Focus was on Undo, which is gone.
    expect(document.activeElement).toBe(within(editor).getByRole("tab", { name: "Colors" }));
  });

  it("puts back a look no theme holds, colors and scene strength, however many are tried", async () => {
    const user = userEvent.setup();
    ownLookFromNowhere();
    mount();
    await user.click(await screen.findByRole("button", { name: "Edit your own look" }));
    const editor = screen.getByRole("region", { name: "Editing your own look" });
    // Made by hand, and in no palette.
    fireEvent.change(within(editor).getByLabelText("Background"), { target: { value: "#123456" } });
    expect(within(editor).queryByRole("button", { name: "Undo the changes" })).toBeNull();
    const mine = [stored("activeTheme"), stored("scene-fx")];
    await pick(user, "Ink");
    within(editor).getByText("In Ink colors, on your pages now. Not saved as a theme.");
    await pick(user, "Claret");
    await user.click(within(editor).getByRole("button", { name: "Undo the changes" }));
    const back = stored("activeTheme");
    for (const mode of ["dark", "light"]) expect(back[mode]).toMatchObject(mine[0]?.[mode] ?? {});
    expect(back.dark.background).toBe("#123456");
    expect(stored("scene-fx")?.dark?.intensity ?? 100).toBe(mine[1]?.dark?.intensity ?? 100);
    expect(within(editor).queryByRole("button", { name: "Undo the changes" })).toBeNull();
    expect(document.activeElement).toBe(within(editor).getByRole("tab", { name: "Colors" }));
  });

  it("saves the palette in the theme, from the same strip", async () => {
    const user = userEvent.setup();
    lagoon();
    mount();
    await user.click(within(screen.getByRole("group", { name: "Your themes" })).getByRole("button", { name: /^Lagoon/ }));
    await user.click(screen.getByRole("button", { name: "Edit Lagoon" }));
    await pick(user, "Fjord");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(stored("themes")).toMatchObject([{ name: "Lagoon", dark: palette("Fjord").dark, light: palette("Fjord").light }]);
    screen.getByText(/^Dark and light: Lagoon\./);
    expect(screen.queryByRole("button", { name: "Undo the changes" })).toBeNull();
  });

  it("doesn't ask before another theme replaces it, as two presses have it back", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(within(site()).getByRole("button", { name: /^Bloom/ }));
    await user.click(screen.getByRole("button", { name: "Edit Bloom" }));
    await pick(user, "Ink");
    screen.getByText(/^Dark: Bloom in Ink colors/);
    const mariana = within(site()).getByRole("button", { name: /^Mariana/ });
    await user.click(mariana);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(mariana.getAttribute("aria-pressed")).toBe("true");
  });

  it("comes off both looks, the site's own under it too, and leaves nothing chosen", async () => {
    const user = userEvent.setup();
    const own = { ...DEFAULT_THEME, accentFrom: "#112233", accentTo: "#445566", sceneIntensity: 60 };
    mount("all", own);
    await user.click(screen.getByRole("button", { name: "Edit the site's look" }));
    // High contrast turns the scene down; the next palette and Undo give it
    // the site's own strength back.
    await pick(user, "Ink");
    expect(stored("scene-fx").dark.intensity).toBeLessThan(60);
    await pick(user, "Navy");
    screen.getByText(/^Dark and light: the site's look in Navy colors\./);
    expect(stored("scene-fx")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Undo the changes" }));
    screen.getByText(/^Dark and light: the site's look\./);
    screen.getByRole("region", { name: "Editing the site's look" });
  });

  it("goes on in one color where the accent is Solid, and brings its second back with Gradient", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const style = within(screen.getByRole("group", { name: "Accent style" }));
    await user.click(style.getByRole("button", { name: /solid/i }));
    await pick(user, "Neon Night");
    const { dark, light } = palette("Neon Night");
    expect(style.getByRole("button", { name: /solid/i }).getAttribute("aria-pressed")).toBe("true");
    expect(stored("activeTheme").dark).toEqual({ ...dark, accentTo: dark.accentFrom });
    expect(stored("activeTheme").light).toEqual(light);
    expect(within(screen.getByRole("group", { name: "Palettes" })).getByRole("button", { name: "Neon Night" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(style.getByRole("button", { name: /gradient/i }));
    screen.getByLabelText("Accent end color");
    expect((screen.getByLabelText("Accent end color") as HTMLInputElement).value).toBe(dark.accentTo);
  });

  it("goes on in both its colors once Gradient was asked for", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const style = within(screen.getByRole("group", { name: "Accent style" }));
    await user.click(style.getByRole("button", { name: /solid/i }));
    await user.click(style.getByRole("button", { name: /gradient/i }));
    await pick(user, "Neon Night");
    expect(stored("activeTheme").dark).toEqual(palette("Neon Night").dark);
    expect(style.getByRole("button", { name: /gradient/i }).getAttribute("aria-pressed")).toBe("true");
  });

  it("asks still where more than the palette was changed", async () => {
    const user = userEvent.setup();
    localStorage.setItem("ctrlcenter:tune", JSON.stringify({ dark: { radius: 0 }, light: null }));
    mount();
    await user.click(screen.getByRole("button", { name: /^Edit/ }));
    await pick(user, "Navy");
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    await screen.findByRole("alertdialog");
  });

  // What a palette goes over is kept as it was, not worked out from the
  // look: that named, and put back, a theme that was never on.
  describe("puts back exactly what it went over", () => {
    const undo = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("button", { name: "Undo the changes" }));
    const mariana = THEME_PACKS.find((p) => p.name === "Mariana")!;
    // Mariana but for its colors.
    const twin = (id: string, name: string, accentFrom: string) => ({
      id,
      name,
      design: mariana.design,
      scene: mariana.scene,
      font: mariana.font ?? "jakarta",
      tune: mariana.tune,
      dark: { ...mariana.dark, accentFrom },
      light: { ...mariana.light, accentFrom },
    });
    const everything = () => Object.fromEntries(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)]));

    it("for whoever follows the site's look, who goes on following it", async () => {
      const user = userEvent.setup();
      mount("all", { ...DEFAULT_THEME, accentFrom: "#112233", accentTo: "#445566" });
      const before = everything();
      await user.click(screen.getByRole("button", { name: "Edit the site's look" }));
      await pick(user, "Ink");
      await undo(user);
      const chosen = Object.fromEntries(Object.entries(everything()).filter(([k, v]) => !(k in before) && v !== "null" && !/^\{"dark":null,"light":null\}$/.test(v ?? "")));
      expect(chosen).toEqual({});
    });

    it("where two themes differ by their colors alone, the one that was on, on both looks", async () => {
      const user = userEvent.setup();
      localStorage.setItem(THEMES_KEY, JSON.stringify([twin("a", "Rust", "#aa3300"), twin("b", "Moss", "#33aa00")]));
      mount();
      await user.click(within(screen.getByRole("group", { name: "Your themes" })).getByRole("button", { name: /^Moss/ }));
      await user.click(screen.getByRole("button", { name: "Edit Moss" }));
      const before = stored("activeTheme");
      await pick(user, "Fjord");
      await pick(user, "Claret");
      screen.getByText(/^Dark and light: Moss in Claret colors\./);
      await undo(user);
      screen.getByText(/^Dark and light: Moss\./);
      // Its name with it, for a browser that doesn't keep the theme.
      expect(stored("activeTheme")).toEqual(before);
      expect(before.names).toEqual({ dark: "Moss", light: "Moss" });
    });

    // The try-out of #937: a theme saved from a site's in a palette is like
    // that one but for its colors, which is most of them, and a reload left
    // it nameless, with no Undo.
    it("after a reload too, unless the look is from before that was kept and could be either of two", async () => {
      const user = userEvent.setup();
      localStorage.setItem(THEMES_KEY, JSON.stringify([twin("a", "Rust", "#aa3300"), twin("b", "Moss", "#33aa00")]));
      const first = mount();
      await user.click(within(screen.getByRole("group", { name: "Your themes" })).getByRole("button", { name: /^Moss/ }));
      await user.click(screen.getByRole("button", { name: "Edit Moss" }));
      const before = stored("activeTheme");
      await pick(user, "Fjord");
      first.unmount();
      const kept = localStorage.getItem("ctrlcenter:activeTheme")!;
      const { under, from, ...colors } = JSON.parse(kept);
      expect([Object.keys(under), from]).toEqual([["dark", "light"], { dark: "saved:b", light: "saved:b" }]);
      localStorage.setItem("ctrlcenter:activeTheme", JSON.stringify(colors));
      const second = mount();
      await screen.findByText(/^Dark and light: your own look\./);
      second.unmount();
      localStorage.setItem("ctrlcenter:activeTheme", kept);
      mount();
      await screen.findByText(/^Dark and light: Moss in Fjord colors\./);
      await user.click(screen.getByRole("button", { name: "Edit Moss" }));
      await undo(user);
      screen.getByText(/^Dark and light: Moss\./);
      expect(stored("activeTheme")).toEqual(before);
    });

    it("a Solid accent made of the theme's, whose name it goes by, and says Solid after a reload", async () => {
      const user = userEvent.setup();
      const first = mount();
      await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
      await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
      await user.click(within(screen.getByRole("group", { name: "Accent style" })).getByRole("button", { name: /solid/i }));
      const before = stored("activeTheme");
      await pick(user, "Fjord");
      screen.getByText(/^Dark: Mariana in Fjord colors · /);
      first.unmount();
      mount();
      await screen.findByText(/^Dark: Mariana in Fjord colors · /);
      await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
      const style = within(screen.getByRole("group", { name: "Accent style" }));
      expect(style.getByRole("button", { name: /solid/i }).getAttribute("aria-pressed")).toBe("true");
      await undo(user);
      expect(stored("activeTheme").dark).toEqual(before.dark);
      // Gradient, with its second color still to pick, stays Gradient.
      await user.click(style.getByRole("button", { name: /gradient/i }));
      expect(style.getByRole("button", { name: /gradient/i }).getAttribute("aria-pressed")).toBe("true");
    });

    it("a theme with changes that aren't saved, which can't be had back otherwise", async () => {
      const user = userEvent.setup();
      mount();
      await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
      await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
      fireEvent.change(screen.getByLabelText("Background"), { target: { value: "#123456" } });
      await user.click(screen.getByRole("button", { name: "Close the editor" }));
      await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
      await pick(user, "Fjord");
      screen.getByText(/^Dark: Mariana with changes · /);
      await user.click(screen.getByRole("button", { name: "Close the editor" }));
      // Another theme would lose it, and with it the way back.
      await user.click(within(site()).getByRole("button", { name: /^Bloom/ }));
      await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
      await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
      await undo(user);
      expect(stored("activeTheme").dark.background).toBe("#123456");
    });

    it("with the design changed too, on both looks", async () => {
      const user = userEvent.setup();
      mount();
      for (const mode of ["light", "dark"]) {
        await user.click(within(screen.getByRole("group", { name: /^Theme for/ })).getByRole("button", { name: mode }));
        await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
      }
      const before = stored("activeTheme");
      await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
      await user.click(screen.getByRole("tab", { name: "Design" }));
      await user.click(within(screen.getByRole("tabpanel")).getByRole("button", { name: /^Sketch/ }));
      await user.click(screen.getByRole("tab", { name: "Colors" }));
      await pick(user, "Fjord");
      screen.getByText(/^Changed in dark and light, in Fjord colors, on your pages now\. Not saved as a theme\./);
      await undo(user);
      screen.getByText(/^Dark and light: Mariana\./);
      expect(stored("activeTheme")).toEqual(before);
    });

    it("the status colors of a palette built from the accent, on both looks", async () => {
      const user = userEvent.setup();
      lagoon();
      mount();
      await user.click(within(screen.getByRole("group", { name: "Your themes" })).getByRole("button", { name: /^Lagoon/ }));
      const before = [stored("activeTheme"), stored("status")];
      await user.click(screen.getByRole("button", { name: "Edit Lagoon" }));
      await user.click(screen.getByRole("button", { name: /^Build a palette/ }));
      expect(stored("status")).not.toEqual(before[1]);
      await undo(user);
      expect([stored("activeTheme"), stored("status")]).toEqual(before);
      screen.getByText(/^Dark and light: Lagoon\./);
    });

    it("not once a theme, or the site's, is put on over it", async () => {
      const user = userEvent.setup();
      mount();
      await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
      await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
      await pick(user, "Fjord");
      await user.click(screen.getByRole("button", { name: "Use the site's theme" }));
      await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Use the site's theme" }));
      await user.click(screen.getByRole("button", { name: /^Edit/ }));
      expect(screen.queryByRole("button", { name: "Undo the changes" })).toBeNull();
      await pick(user, "Navy");
      await undo(user);
      expect(stored("activeTheme")).toBeNull();
    });
  });

  it("tags the site's own theme, not always Default, and says where the site has its earlier look", () => {
    const tagged = (siteTheme: SiteThemeTile) => {
      const page = render(
        <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
          <ConfirmProvider>
            <ThemeBuilder packs={THEME_PACKS} siteTheme={siteTheme} />
          </ConfirmProvider>
        </PrefsProvider>
      );
      const tags = screen.getAllByText(/^Site default/).map((t) => [t.closest("li")!.dataset.themeTile, t.textContent]);
      page.unmount();
      return tags;
    };
    expect(tagged({ key: "Mariana", before: false })).toEqual([["pack:Mariana", "Site default"]]);
    // Its tile shows the new cards, which the site doesn't have (#1371).
    expect(tagged({ key: "Bloom", before: true })).toEqual([["pack:Bloom", "Site default (earlier look)"]]);
  });
});

// #1353, #1347, #1270: a look changed and left was "your own", with neither
// Undo nor Save into the theme it came from.
describe("ThemeBuilder: the theme a look was made from", () => {
  const stored = (key: string) => JSON.parse(localStorage.getItem(`ctrlcenter:${key}`) ?? "null");
  const yours = () => within(screen.getByRole("group", { name: "Your themes" }));
  const lagoon = (more: object[] = []) => localStorage.setItem(THEMES_KEY, JSON.stringify([SAVED, ...more]));
  const button = (name: string | RegExp) => screen.getByRole("button", { name });
  const ask = () => within(screen.getByRole("alertdialog"));
  const background = (value: string) => fireEvent.change(screen.getByLabelText("Background"), { target: { value } });
  const look = (mode: string) => within(screen.getAllByRole("group", { name: /^(Theme for|Editing): which look/ })[0]).getByRole("button", { name: mode });
  const chosen = () => Object.entries(localStorage).filter(([k, v]) => k !== THEMES_KEY && v !== "null" && !/^\{"dark":null,"light":null\}$/.test(v)).map(([k]) => k);

  it("saves into it, or goes back to it, however much later, and asks before what was there already is gone", async () => {
    const user = userEvent.setup();
    lagoon();
    const first = mount();
    await user.click(yours().getByRole("button", { name: /^Lagoon/ }));
    await user.click(button("Edit Lagoon"));
    background("#123456");
    // Made just now: Undo is a press.
    await user.click(button("Undo the changes"));
    expect(stored("activeTheme").dark.background).toBe(SAVED.dark.background);
    background("#123456");
    await user.click(button("Close the editor"));
    first.unmount();
    mount();
    await screen.findByText(/^Dark: Lagoon with changes · Light: Lagoon\./);
    const tile = yours().getByRole("button", { name: /^Lagoon/ });
    // Ticked, and pressed, as the one that's on (#1371).
    expect([tile.getAttribute("aria-pressed"), tile.textContent, tile.querySelector("svg")]).toEqual(["true", expect.stringMatching(/Changed$/), expect.anything()]);
    await user.click(button("Edit Lagoon"));
    screen.getByText("Changed, not saved yet");
    button("Save");
    await user.click(button("Undo the changes"));
    ask().getByText("Go back to “Lagoon”?");
    ask().getByText(/^Your dark look has changes that aren't saved as a theme, so they can't be recovered\./);
    await user.click(ask().getByRole("button", { name: "Cancel" }));
    expect(stored("activeTheme").dark.background).toBe("#123456");
    await user.click(button("Undo the changes"));
    await user.click(ask().getByRole("button", { name: "Undo the changes" }));
    screen.getByText(/^Dark and light: Lagoon\./);
    // Focus was on the question, and before it on Undo: both are gone.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Colors" })));
    // Put back, the next change is made just now again.
    background("#654321");
    await user.click(button("Undo the changes"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    screen.getByText(/^Dark and light: Lagoon\./);
  });

  it("goes back to a site theme once a palette's color was changed by hand, after a reload too", async () => {
    const user = userEvent.setup();
    const first = mount();
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    const before = stored("activeTheme");
    await user.click(button("Edit Mariana"));
    await user.click(within(screen.getByRole("group", { name: "Palettes" })).getByRole("button", { name: "Fjord" }));
    expect(within(site()).getByRole("button", { name: /^Mariana/ }).textContent).toMatch(/In Fjord colors$/);
    background("#123456");
    first.unmount();
    mount();
    await screen.findByText(/^Dark: Mariana with changes · /);
    await user.click(button("Edit Mariana"));
    await user.click(button("Undo the changes"));
    ask().getByText("Go back to Mariana?");
    await user.click(ask().getByRole("button", { name: "Undo the changes" }));
    screen.getByText(/^Dark: Mariana · /);
    expect(stored("activeTheme").dark).toEqual(before.dark);
  });

  it("follows the site's look again once changes made straight over it are undone", async () => {
    const user = userEvent.setup();
    const first = mount("all", { ...DEFAULT_THEME, accentFrom: "#112233", accentTo: "#445566" });
    await user.click(button("Edit the site's look"));
    background("#123456");
    await user.click(screen.getByRole("tab", { name: "Font" }));
    await user.click(screen.getAllByRole("button", { name: /^Lora/ })[0]);
    first.unmount();
    mount("all", { ...DEFAULT_THEME, accentFrom: "#112233", accentTo: "#445566" });
    await user.click(await screen.findByRole("button", { name: "Edit your own look" }));
    await user.click(button("Undo the changes"));
    ask().getByText("Go back to the site's look?");
    await user.click(ask().getByRole("button", { name: "Undo the changes" }));
    screen.getByText(/^Dark and light: the site's look\./);
    expect(chosen()).toEqual([]);
  });

  it("takes the color-blind safe colors, and the icons, off both looks as they went on", async () => {
    const user = userEvent.setup();
    mount();
    for (const mode of ["light", "dark"]) {
      await user.click(look(mode));
      await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    }
    const before = [stored("status"), stored("icons")];
    await user.click(button("Edit Mariana"));
    await user.click(button("Color-blind safe"));
    screen.getByText("Changed in dark and light");
    screen.getByText(/^Dark and light: Mariana with changes\./);
    // On another tab and back, off is still what was there before.
    await user.click(screen.getByRole("tab", { name: "Icons" }));
    await user.click(within(screen.getByRole("tabpanel")).getAllByRole("button").find((b) => b.getAttribute("aria-pressed") === "false")!);
    expect(stored("icons")).not.toEqual(before[1]);
    await user.click(button("Undo the changes"));
    screen.getByText(/^Dark and light: Mariana\./);
    expect([stored("status"), stored("icons")]).toEqual(before);
  });

  it("says when one of yours is changed in the other look, and leaves another theme's there alone", async () => {
    const user = userEvent.setup();
    lagoon();
    mount();
    await user.click(yours().getByRole("button", { name: /^Lagoon/ }));
    await user.click(button("Edit Lagoon"));
    background("#123456");
    await user.click(look("light"));
    screen.getByText("Changed in dark, not saved yet");
    background("#fafafa");
    screen.getByText("Changed in dark and light, not saved yet");
    await user.click(button("Undo the changes"));
    screen.getByText(/^Dark and light: Lagoon\./);
    // Mariana with changes on light, and Lagoon's editor open on dark.
    await user.click(button("Close the editor"));
    await user.click(look("light"));
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    await user.click(button("Edit Mariana"));
    background("#fafafa");
    await user.click(look("dark"));
    // Not this one's: it said "Changed", and Undo put Mariana on dark.
    screen.getByText("Dark has Lagoon on, so a change here is to that.");
    expect(screen.queryByRole("button", { name: "Undo the changes" })).toBeNull();
    await user.click(button("Close the editor"));
    await user.click(look("dark"));
    await user.click(button("Edit Lagoon"));
    screen.getByText("As you saved it. Light has Mariana with changes on.");
    expect(screen.queryByRole("button", { name: "Undo the changes" })).toBeNull();
  });

  it("doesn't ask about the look of a theme just deleted, until it's changed", async () => {
    const user = userEvent.setup();
    lagoon();
    mount();
    const drop = async () => {
      await user.click(yours().getByRole("button", { name: /^Lagoon/ }));
      await user.click(button("Edit Lagoon"));
      await user.click(button("Delete"));
      await user.click(ask().getByRole("button", { name: "Delete" }));
    };
    await drop();
    await user.click(within(site()).getByRole("button", { name: /^Bloom/ }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    cleanup();
    localStorage.clear();
    lagoon();
    mount();
    await drop();
    await user.click(button("Edit your own look"));
    background("#123456");
    await user.click(within(site()).getByRole("button", { name: /^Bloom/ }));
    screen.getByRole("alertdialog");
  });

  // #1270: what a theme took from the site was the site's still, until its
  // tile was pressed.
  it("wears a theme just saved whole, whatever the site changes", async () => {
    const user = userEvent.setup();
    const first = mount();
    await user.click(button(/^Edit /));
    background("#123456");
    await user.click(button("Save as my theme"));
    const name = stored("themes")[0].name;
    first.unmount();
    mount("all", { ...DEFAULT_THEME, font: "lora", headingFont: "playfair", scene: "dots", density: "compact" });
    await waitFor(() => expect(yours().getByRole("button", { name }).getAttribute("aria-pressed")).toBe("true"));
    expect(document.documentElement.className).not.toMatch(/font-lora|playfair/);
  });

  it("doesn't ask before pressing one of yours that the site has changed under", async () => {
    const user = userEvent.setup();
    lagoon([{ ...SAVED, id: "t2", name: "Harbor", scene: "none" }]);
    // As 3.8.0 left it: named, with its fonts and more the site's still.
    localStorage.setItem("ctrlcenter:activeTheme", JSON.stringify({ dark: SAVED.dark, light: SAVED.light, names: { dark: "Lagoon", light: "Lagoon" } }));
    localStorage.setItem("ctrlcenter:design", JSON.stringify({ dark: "flat", light: "flat" }));
    mount();
    await screen.findByText(/^Dark and light: Lagoon with changes\./);
    await user.click(yours().getByRole("button", { name: /^Lagoon/ }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    screen.getByText(/^Dark and light: Lagoon\./);
    // Changed by hand, it's asked about.
    await user.click(button("Edit Lagoon"));
    background("#123456");
    await user.click(yours().getByRole("button", { name: /^Harbor/ }));
    ask().getByText(/^Your dark look is Lagoon with changes that aren't saved as a theme/);
  });
});

// #1353, #1270: a code put on with something missing, and no word of it.
describe("ThemeBuilder: what a code brings and doesn't", () => {
  const code = (more: object) => encodeThemeCode({ ...SAVED, name: "Reef", ...more } as unknown as CustomTheme);
  const paste = async (user: ReturnType<typeof userEvent.setup>, text: string) => {
    if (!screen.queryByRole("textbox", { name: "Theme code" })) await user.click(screen.getByRole("button", { name: "Paste a code" }));
    await user.click(screen.getByRole("textbox", { name: "Theme code" }));
    await user.paste(text);
    await user.click(screen.getByRole("button", { name: "Apply" }));
  };
  const said = () => screen.getAllByRole("status").at(-1)!.textContent;

  it("says what this version doesn't have, and that it came without a name", async () => {
    const user = userEvent.setup();
    mount();
    await paste(user, code({ design: "origami", icons: { shape: "star" }, sparkles: true }));
    expect(said()).toBe("Applied “Reef” and saved it to your themes. It has a design (“origami”), an icon shape (“star”) and a newer setting (“sparkles”) this version doesn't have, so it looks different here.");
    await paste(user, code({ name: "" }));
    expect(said()).toBe("Applied “Untitled theme” and saved it to your themes. It came without a name.");
    await paste(user, code({ name: "Cove" }));
    expect(said()).toBe("Applied “Cove” and saved it to your themes.");
  });

  // #1340: it said that a font wasn't here, and not which.
  it("names the uploaded font a theme uses, when it came with its name and isn't here", async () => {
    const user = userEvent.setup();
    const fonts = [{ id: "upload0a1b2c3d", name: "Brand Sans" }] as const;
    const made = { ...SAVED, name: "Reef", font: "upload0a1b2c3d", headingFontLight: "upload0a1b2c3d" } as unknown as CustomTheme;
    const { unmount } = render(
      <UploadedFontsProvider fonts={fonts}>
        <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
          <ConfirmProvider>
            <ThemeBuilder packs={THEME_PACKS} policy="all" />
          </ConfirmProvider>
        </PrefsProvider>
      </UploadedFontsProvider>
    );
    await paste(user, encodeThemeCode(made, fonts));
    expect(said()).toBe("Applied “Reef” and saved it to your themes.");
    // It leaves with its name again, as a code and in a file.
    await user.click(screen.getByRole("button", { name: "Edit Reef" }));
    await user.click(within(screen.getByRole("region", { name: "Editing Reef" })).getByRole("button", { name: "Copy as code" }));
    expect(themeCodeNotes(await navigator.clipboard.readText()).fonts).toEqual(fonts);
    const download = vi.spyOn(downloads, "downloadJson").mockImplementation(() => {});
    await user.click(screen.getByRole("button", { name: "Export them all" }));
    expect(download).toHaveBeenCalledWith("ctrlcenter-themes.json", [expect.objectContaining({ name: "Reef", fontNames: { upload0a1b2c3d: "Brand Sans" } })]);
    download.mockRestore();
    unmount();
    localStorage.clear();
    mount();
    await paste(user, encodeThemeCode(made, fonts));
    const gone = "a font uploaded where it was made (“Brand Sans”), which isn't here, so the standard one shows.";
    expect(said()).toBe(`Applied “Reef” and saved it to your themes. It uses ${gone}`);
    // From an older version, which has no names in it.
    await paste(user, encodeThemeCode({ ...made, name: "Cove" }));
    expect(said()).toBe("Applied “Cove” and saved it to your themes. It uses a font uploaded where it was made, which isn't here, so the standard one shows.");
    // And in a file.
    await user.upload(screen.getByLabelText("Import themes file"), new File([JSON.stringify(themesExport([{ ...made, name: "Bay" }, SAVED as CustomTheme], fonts))], "themes.json", { type: "application/json" }));
    await waitFor(() => expect(said()).toBe(`Imported 2 themes. “Bay” uses ${gone}`));
  });

  it("says it before a link's theme is taken", async () => {
    window.history.replaceState(null, "", `/account#theme=${code({ scene: "volcano", status: "loud" })}`);
    mount();
    const ask = await screen.findByRole("alertdialog", { name: "Apply the theme “Reef” from this link?" });
    within(ask).getByText(/It has a scene \(“volcano”\) and a set of status colors \(“loud”\) this version doesn't have, so it looks different here\./);
  });

  // #1480: it gave a name and no picture, though it replaces your look, with
  // "Apply and save" already under the keyboard.
  it("shows a link's theme in both looks, without a picture from elsewhere, and starts on Cancel", async () => {
    window.location.hash = `#theme=${code({ design: "flat", designLight: "paper", wallpaper: { src: "https://pictures.example/sea.jpg" }, wallpaperLight: { src: "/api/icons/wallpaper-sky.jpg" } })}`;
    mount();
    const ask = await screen.findByRole("alertdialog", { name: "Apply the theme “Reef” from this link?" });
    const looks = within(ask).getAllByTestId("pack-strip");
    expect(looks.map((l) => /theme-\w+/.exec(l.className)![0]).sort()).toEqual(["theme-dark", "theme-light"]);
    const look = (mode: string) => looks.find((l) => l.classList.contains(`theme-${mode}`))!;
    expect([look("dark").classList.contains("design-flat"), look("light").classList.contains("design-paper")]).toEqual([true, true]);
    // The site it's from isn't told until it's put on (#413).
    expect(look("dark").querySelector(".wallpaper-layer")).toBeNull();
    expect(ask.innerHTML).not.toContain("https://pictures.example");
    within(ask).getByText(/hosted at pictures\.example, .* The picture here goes without it\.$/);
    expect(look("light").style.getPropertyValue("--wallpaper-image")).toContain("/api/icons/wallpaper-sky.jpg");
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Cancel"));
  });

  // #1371: only loading the page read it.
  it("asks about a link that's pasted while the page is open, each time", async () => {
    const user = userEvent.setup();
    mount();
    for (let i = 0; i < 2; i++) {
      window.location.hash = `#theme=${code({})}`;
      const ask = await screen.findByRole("alertdialog", { name: "Apply the theme “Reef” from this link?" });
      expect(window.location.hash).toBe("");
      await user.click(within(ask).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(said()).toBe("Left your look as it was."));
    }
    window.location.hash = `#theme=${code({})}`;
    await user.click(await screen.findByRole("button", { name: "Apply and save" }));
    await waitFor(() => expect(said()).toMatch(/^Applied “Reef”/));
  });

  it("names the host of a pasted code's wallpaper before it's put on", async () => {
    const user = userEvent.setup();
    mount();
    await paste(user, code({ wallpaper: { src: "https://pictures.example/sea.jpg" } }));
    const ask = within(await screen.findByRole("alertdialog", { name: "Use Reef?" }));
    ask.getByText("It uses a wallpaper hosted at pictures.example, which will see this browser load it on every page.");
    await user.click(ask.getByRole("button", { name: "Cancel" }));
    await paste(user, code({ wallpaper: { src: "https://pictures.example/sea.jpg" }, wallpaperLight: { src: "https://other.example/sky.jpg" } }));
    screen.getByText("It uses wallpapers hosted at pictures.example and other.example, which will see this browser load them on every page.");
    await user.click(ask.getByRole("button", { name: "Cancel" }));
    expect(localStorage.getItem(THEMES_KEY)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await user.click(screen.getByRole("button", { name: "Use it" }));
    expect(said()).toMatch(/^Applied “Reef”/);
  });

  // #1371: a link and a code did, and a file with the same theme didn't.
  it("names the hosts of a file's wallpapers, and whose they are", async () => {
    const user = userEvent.setup();
    mount();
    const at = (...hosts: string[]) => ({ wallpaper: { src: `https://${hosts[0]}/a.jpg` }, ...(hosts[1] ? { wallpaperLight: { src: `https://${hosts[1]}/b.jpg` } } : {}) });
    const bring = (...themes: object[]) => user.upload(screen.getByLabelText("Import themes file"), new File([JSON.stringify(themes)], "themes.json", { type: "application/json" }));
    await bring({ ...SAVED, name: "Reef", ...at("pictures.example") }, SAVED, { ...SAVED, name: "Quay", wallpaper: { src: "/patterns/linen.svg" } });
    await waitFor(() => expect(said()).toBe("Imported 3 themes. “Reef” uses a wallpaper hosted at pictures.example, which will see this browser load it on every page while it's on."));
    // Not of one that was here already.
    await bring({ ...SAVED, name: "Reef", ...at("pictures.example") }, { ...SAVED, name: "Bay", ...at("a.example", "b.example") }, { ...SAVED, name: "Cove", ...at("c.example", "d.example") });
    await waitFor(() => expect(said()).toBe("Imported 2 themes. Left out 1 already in your themes. “Bay” and “Cove” use wallpapers hosted at a.example, b.example, c.example and 1 more, which will see this browser load them on every page while one's on."));
  });

  it("says why a link's theme isn't put on where only the site's may be picked", async () => {
    window.history.replaceState(null, "", `/account#theme=${code({})}`);
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME} visitorTheming="packs">
        <ConfirmProvider>
          <ThemeBuilder packs={THEME_PACKS} policy="packs" />
        </ConfirmProvider>
      </PrefsProvider>
    );
    await screen.findByText("You can pick only from the site's own themes here, so the theme in that link wasn't put on.");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(window.location.hash).toBe("");
    expect(localStorage.getItem(THEMES_KEY)).toBeNull();
  });

  // #1371: back on the site's look, with no word of why.
  it("says a visitor's own look is kept where only the site's may be picked, until they pick one", async () => {
    const user = userEvent.setup();
    const show = () =>
      render(
        <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME} visitorTheming="packs" packs={THEME_PACKS}>
          <ConfirmProvider>
            <ThemeBuilder packs={THEME_PACKS} policy="packs" />
          </ConfirmProvider>
        </PrefsProvider>
      );
    const first = show();
    screen.getByText(/Making one of your own is off on this site\.$/);
    first.unmount();
    // Put on while everything was theirs to change.
    const all = mount();
    await paste(user, code({}));
    all.unmount();
    const themed = show();
    screen.getByText(/ is off on this site\. “Reef”, which you had on, stays among your themes for when that's on again\.$/);
    await user.click(screen.getByRole("button", { name: /^Ledger/ }));
    screen.getByText(/Making one of your own is off on this site\.$/);
    themed.unmount();
    // One that never had a name.
    localStorage.clear();
    localStorage.setItem("ctrlcenter:activeTheme", JSON.stringify({ dark: THEME_PACKS[1].dark, light: THEME_PACKS[1].light }));
    show();
    screen.getByText(/The look you made is kept, and comes back if that's on again\.$/);
  });

  // "Themes only" says a density of theirs waits (#1308): the question named
  // the worn theme's as theirs, and the button took the one that waited.
  it.each([null, "spacious"])("leaves a density of %s waiting where only the site's may be picked", async (own) => {
    const user = userEvent.setup();
    const kept = { dark: own, light: own };
    if (own) localStorage.setItem("ctrlcenter:density", JSON.stringify(kept));
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME} visitorTheming="packs" packs={THEME_PACKS}>
        <ConfirmProvider>
          <ThemeBuilder packs={THEME_PACKS} policy="packs" />
        </ConfirmProvider>
      </PrefsProvider>
    );
    await user.click(screen.getByRole("button", { name: /^Ledger/ }));
    await user.click(screen.getByRole("button", { name: "Use the site's theme" }));
    const ask = screen.getByRole("alertdialog");
    expect(ask.textContent).not.toContain("Your own density");
    await user.click(within(ask).getByRole("button", { name: "Use the site's theme" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(JSON.parse(localStorage.getItem("ctrlcenter:density") ?? "null") ?? { dark: null, light: null }).toEqual(kept);
  });

  // 3.8.0 cut the name, and the theme was changed after that.
  it("says why a theme whose name was cut is kept beside the one of its whole name", async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEMES_KEY, JSON.stringify([{ ...SAVED, name: "Harbour lights for the kitchen wall…", scene: "none" }]));
    mount();
    await paste(user, code({ name: "Harbour lights for the kitchen wall tablet by the door" }));
    expect(said()).toMatch(/ “Harbour lights for the kitchen wall…” is kept too: its name was cut short, and its look is different\.$/);
    expect(JSON.parse(localStorage.getItem(THEMES_KEY)!)).toHaveLength(2);
  });

  it("isn't still said once the theme has another name", async () => {
    const user = userEvent.setup();
    mount();
    await paste(user, code({}));
    await user.click(screen.getByRole("button", { name: "Edit Reef" }));
    await user.click(screen.getByRole("button", { name: "Rename" }));
    const field = screen.getByRole("textbox", { name: "Rename Reef" });
    await user.clear(field);
    // Said as it's typed, not once it's entered.
    screen.getByText("A name can't be blank.");
    await user.type(field, "Cove{Enter}");
    expect(said()).toBe("");
  });
});

// #1371: a look of the reader's own waits while only the site's may be picked,
// and "Use the site's theme" or one of the site's took its place unasked.
describe("ThemeBuilder: a look that waits under Themes only (#1371)", () => {
  const show = (visitorTheming: "all" | "packs") =>
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME} visitorTheming={visitorTheming} packs={THEME_PACKS}>
        <ConfirmProvider>
          <ThemeBuilder packs={THEME_PACKS} policy={visitorTheming} />
        </ConfirmProvider>
      </PrefsProvider>
    );
  const button = (name: string | RegExp) => screen.getByRole("button", { name });
  const look = (mode: string) => within(screen.getAllByRole("group", { name: /^(Theme for|Editing): which look/ })[0]).getByRole("button", { name: mode });
  const asked = () => screen.queryByRole("alertdialog")?.textContent ?? null;
  const answer = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name }));
  const kept = () => JSON.stringify(Object.entries(localStorage).filter(([key]) => key !== "ctrlcenter:theme").sort());
  // All that's stored for light, of every part.
  const light = () =>
    Object.entries(localStorage)
      .filter(([, value]) => value.startsWith("{"))
      .map(([key, value]) => [key, JSON.parse(value).light, JSON.parse(value).from?.light])
      .filter(([, chosen]) => chosen)
      .sort();
  // Bloom with another background, on dark and light, made while that's theirs to do.
  const make = async (user: ReturnType<typeof userEvent.setup>) => {
    const all = show("all");
    for (const mode of ["light", "dark"]) {
      await user.click(look(mode));
      await user.click(button(/^Bloom/));
      await user.click(button("Edit Bloom"));
      fireEvent.change(screen.getByLabelText("Background"), { target: { value: mode === "dark" ? "#123456" : "#fedcba" } });
      await user.click(button("Close the editor"));
    }
    all.unmount();
  };

  it("asks before the site's theme takes its place, in both looks", async () => {
    const user = userEvent.setup();
    await make(user);
    const was = kept();
    show("packs");
    screen.getByText(/ is off on this site\. Your Bloom with changes is kept, and comes back if that's on again\.$/);
    await user.click(button("Use the site's theme"));
    expect(asked()).toContain("Your look, Bloom with changes, will be gone for good, even if making your own is on again.");
    await answer(user, "Cancel");
    expect(kept()).toBe(was);
    await user.click(button("Use the site's theme"));
    await answer(user, "Use the site's theme");
    await waitFor(() => expect(localStorage.getItem("ctrlcenter:activeTheme")).toBeNull());
    screen.getByText(/ is off on this site\.$/);
    await user.click(button("Use the site's theme"));
    expect(asked()).not.toContain("for good");
  });

  it("asks before one of the site's themes takes its place, and leaves the other look's waiting", async () => {
    const user = userEvent.setup();
    await make(user);
    const was = kept();
    const lights = light();
    const packs = show("packs");
    await user.click(button(/^Ledger/));
    expect(asked()).toContain("Your dark look, Bloom with changes, will be gone for good, even if making your own is on again. Your light look is still kept.");
    await answer(user, "Cancel");
    expect(kept()).toBe(was);
    await user.click(button(/^Ledger/));
    await answer(user, "Use it");
    await waitFor(() => screen.getByText(/ is off on this site\.$/));
    expect(light().filter(([key]) => key !== "ctrlcenter:pack")).toEqual(lights);
    // Nothing of theirs is left to lose in dark.
    await user.click(button(/^Mariana/));
    expect(asked()).toBeNull();
    // Light's still waits, and is asked about by itself.
    await user.click(look("light"));
    screen.getByText(/Your Bloom with changes is kept, and comes back if that's on again\.$/);
    await user.click(button("Use the site's theme"));
    expect(asked()).toContain("Your light look, Bloom with changes, will be gone for good, even if making your own is on again.");
    expect(asked()).not.toContain("dark look");
    await answer(user, "Cancel");
    packs.unmount();
    // And is there once it's theirs to have.
    show("all");
    screen.getByText(/^Dark: Mariana · Light: Bloom with changes/);
    await user.click(look("light"));
    expect(JSON.parse(localStorage.getItem("ctrlcenter:activeTheme")!).light.background).toBe("#fedcba");
  });

  it("doesn't ask about one that's saved as a theme, but does about one saved in another browser", async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEMES_KEY, JSON.stringify([SAVED]));
    const all = show("all");
    await user.click(within(screen.getByRole("group", { name: "Your themes" })).getByRole("button", { name: "Lagoon" }));
    all.unmount();
    const here = show("packs");
    screen.getByText(/“Lagoon”, which you had on, stays among your themes for when that's on again\.$/);
    await user.click(button("Use the site's theme"));
    expect(asked()).not.toContain("Lagoon");
    await answer(user, "Cancel");
    here.unmount();
    localStorage.removeItem(THEMES_KEY);
    show("packs");
    await user.click(button("Use the site's theme"));
    expect(asked()).toContain("Your look, “Lagoon”, will be gone from here: it's saved in another browser, not in this one.");
    await answer(user, "Cancel");
    await user.click(button(/^Ledger/));
    expect(asked()).toContain("Your dark look, “Lagoon”, will be gone from here: it's saved in another browser, not in this one. Your light look is still kept.");
  });

  // Look said "Your Mariana in Claret colors is kept", and a press on Tide took
  // it unasked: what's said and what's asked went by a rule each.
  describe("asks about just what it says is kept", () => {
    type Look = ReturnType<typeof useLookPrefs>;
    type User = ReturnType<typeof userEvent.setup>;
    type Make = (change: (how: (look: Look) => void) => void, user: User) => Promise<void> | void;
    const all = async (user: User, make: Make) => {
      let now!: Look;
      const Now = () => {
        const look = useLookPrefs();
        useEffect(() => {
          now = look;
        });
        return null;
      };
      const page = render(
        <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME} packs={THEME_PACKS}>
          <ConfirmProvider>
            <ThemeBuilder packs={THEME_PACKS} policy="all" />
            <Now />
          </ConfirmProvider>
        </PrefsProvider>
      );
      await make((how) => act(() => how(now)), user);
      page.unmount();
    };
    const mariana = THEME_PACKS.find((p) => p.name === "Mariana")!;
    const claret = async (user: User, name: string) => {
      await user.click(button(`Edit ${name}`));
      await user.click(button("Claret"));
      await user.click(button("Close the editor"));
    };
    const mine = { ...SAVED, name: "Reef" } as unknown as CustomTheme;
    const link = async (user: User) => {
      act(() => {
        window.location.hash = `#theme=${encodeThemeCode(mine)}`;
      });
      await screen.findByRole("alertdialog");
      await answer(user, "Apply and save");
    };
    // What's made while everything is theirs to change, and what each look goes
    // by then: null where nothing of it is said to be kept.
    const cases: [string, Make, { dark: string | null; light: string | null }][] = [
      ["a site theme as it is", (change) => change((l) => l.applyPack(mariana, "dark")), { dark: null, light: null }],
      [
        "a site theme in a palette's colors, which the site's look in light got too",
        async (_, user) => {
          await user.click(button(/^Mariana/));
          await claret(user, "Mariana");
        },
        { dark: "Mariana in Claret colors", light: "the site's look in Claret colors" },
      ],
      [
        "a font for light alone, over a site theme",
        (change) =>
          change((l) => {
            l.applyPack(mariana, "light");
            l.setFont("lora", "light");
          }),
        { dark: null, light: "Mariana with changes" },
      ],
      [
        "a wallpaper for dark alone, over a site theme",
        (change) =>
          change((l) => {
            l.applyPack(mariana, "dark");
            l.setWallpaper({ src: "/patterns/linen.svg", blur: 0, dim: 0, fit: "cover" }, "dark");
          }),
        { dark: "Mariana with changes", light: null },
      ],
      ["a font over the site's own look", (change) => change((l) => l.setFont("lora", "dark")), { dark: "", light: null }],
      [
        "a new theme that wasn't saved",
        (change) =>
          change((l) => {
            l.applyPack(blankTheme(""), "dark", true);
            l.setBaseColors("#123456", "#ffffff", true);
          }),
        { dark: "", light: null },
      ],
      ["what a link brought", (_, user) => link(user), { dark: null, light: null }],
      [
        "what a link brought, in a palette's colors",
        async (_, user) => {
          await link(user);
          await claret(user, "Reef");
        },
        { dark: "Reef in Claret colors", light: "Reef in Claret colors" },
      ],
      [
        "what a link brought, once it's deleted from your themes",
        async (change, user) => {
          await link(user);
          change((l) => l.deleteNamedTheme(l.customThemes[0].id));
        },
        { dark: "", light: "" },
      ],
    ];
    const said = () => screen.getByText(/Making one of your own is off on this site\./).textContent!.split("off on this site.")[1].trim();
    const keptAs = (name: string | null) =>
      name === null ? null : `${name === "" ? "The look you made" : name.startsWith("the site's") ? name.replace(/^t/, "T") : `Your ${name}`} is kept, and comes back if that's on again.`;
    const goes = (mode: string, name: string) => `${name ? `Your ${mode} look, ${name},` : `The ${mode} look you made`} will be gone for good, even if making your own is on again.`;

    it.each(cases)("%s", async (_, make, is) => {
      const user = userEvent.setup();
      await all(user, make);
      const stored = Object.entries(localStorage);
      for (const [mode, other] of [["dark", "light"], ["light", "dark"]] as const) {
        localStorage.clear();
        for (const [key, value] of stored) localStorage.setItem(key, value);
        const page = show("packs");
        await user.click(look(other));
        const others = said();
        await user.click(look(mode));
        if (is[mode] !== null) expect(said()).toBe(keptAs(is[mode]));
        else expect(said()).not.toContain("is kept");
        const asks = said().includes("is kept");
        await user.click(button(/^Ledger/));
        expect(asked() !== null).toBe(asks);
        if (asks) {
          expect(asked()).toContain(`${goes(mode, is[mode]!)} Your ${other} look ${is[other] === null ? "stays as it is" : "is still kept"}.`);
          await answer(user, "Use it");
        }
        await waitFor(() => expect(said()).toBe(""));
        // The other look's, by itself.
        await user.click(look(other));
        expect(said()).toBe(others);
        await user.click(button("Use the site's theme"));
        if (is[other] === null) expect(asked()).not.toContain("gone for good");
        else expect(asked()).toContain(goes(other, is[other]!));
        await answer(user, "Cancel");
        page.unmount();
      }
    });

    it("says both looks go where both do, each by its name", async () => {
      const user = userEvent.setup();
      await all(user, cases[1][1]);
      show("packs");
      await user.click(button("Use the site's theme"));
      // Not under a list of what can't be changed here anyway.
      within(screen.getByRole("alertdialog")).getByText(
        "Dark and light both go back to the site's theme. Your dark look, Mariana in Claret colors, and your light look, the site's look in Claret colors, will be gone for good, even if making your own is on again."
      );
    });
  });

  // Colors are stored for both looks at once, the other's being the site's.
  it("doesn't take the site's own look for one of theirs, once a theme was picked for the other", async () => {
    const user = userEvent.setup();
    for (const policy of ["all", "packs"] as const) {
      localStorage.clear();
      const first = show(policy);
      await user.click(button(/^Ledger/));
      first.unmount();
      const then = show("packs");
      await user.click(look("light"));
      screen.getByText(/ is off on this site\.$/);
      await user.click(button(/^Bloom/));
      expect(asked()).toBeNull();
      then.unmount();
    }
  });
});

describe("ThemeBuilder: with the keyboard, and many themes (#1353)", () => {
  const editing = () => screen.queryByRole("region", { name: /^Editing/ });
  const mariana = async (user: ReturnType<typeof userEvent.setup>) => {
    mount();
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
  };

  it("closes the editor with Escape after a press on plain text, and a name being typed first", async () => {
    const user = userEvent.setup();
    await mariana(user);
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("{Escape}");
    expect(editing()).toBeNull();
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    const name = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Name for your theme" });
    await user.type(name, " by night");
    await user.keyboard("{Escape}");
    expect([name.value, editing()]).toEqual(["My Mariana", expect.anything()]);
    await user.keyboard("{Escape}");
    expect(editing()).toBeNull();
    // Not out of a question that's open.
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    await user.click(screen.getByRole("button", { name: "Use the site's theme" }));
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("{Escape}");
    expect([screen.queryByRole("alertdialog"), editing()]).toEqual([null, expect.anything()]);
  });

  it("closes Paste a code with Escape, back to its button", async () => {
    const user = userEvent.setup();
    mount();
    const button = screen.getByRole("button", { name: "Paste a code" });
    await user.click(button);
    await user.type(screen.getByRole("textbox", { name: "Theme code" }), "ctc1.x{Escape}");
    expect([screen.queryByRole("textbox", { name: "Theme code" }), document.activeElement]).toEqual([null, button]);
  });

  it("goes on with the part that was open once the look is saved, and says it was", async () => {
    const user = userEvent.setup();
    await mariana(user);
    await user.click(screen.getByRole("tab", { name: "Font" }));
    await user.click(screen.getAllByRole("button", { name: /^Lora/ })[0]);
    await user.click(screen.getByRole("button", { name: "Save as my theme" }));
    const editor = within(screen.getByRole("region", { name: "Editing My Mariana" }));
    editor.getByText("Saved as one of your themes");
    expect(editor.getByRole("tab", { selected: true }).textContent).toBe("Font");
    await waitFor(() => expect(document.activeElement).toBe(editor.getByRole("tab", { name: "Font" })));
    // Until there's more to say.
    await user.click(editor.getAllByRole("button", { name: /^Rubik/ })[0]);
    editor.getByText("Changed, not saved yet");
    await user.click(editor.getByRole("button", { name: "Save" }));
    editor.getByText("As you saved it");
  });

  it("finds one of many of yours by its name, keeping the one being edited", async () => {
    const user = userEvent.setup();
    const many = (n: number) => localStorage.setItem(THEMES_KEY, JSON.stringify(Array.from({ length: n }, (_, i) => ({ ...SAVED, id: `t${i}`, name: `Number ${i}`, dark: { ...SAVED.dark, accentFrom: `#1234${10 + i}` } }))));
    many(12);
    const few = mount();
    expect(screen.queryByRole("searchbox", { name: "Search your themes" })).toBeNull();
    few.unmount();
    many(20);
    mount();
    const tiles = () => within(screen.getByRole("group", { name: "Your themes" })).getAllByRole("button").filter((b) => b.closest("[data-theme-tile]")).map(named);
    const search = await screen.findByRole("searchbox", { name: "Search your themes" });
    await user.type(search, "number 19");
    expect(tiles()).toEqual(["Number 19"]);
    // Whatever the accents, and the order of the words.
    await user.clear(search);
    await user.type(search, "19  Númber");
    expect(tiles()).toEqual(["Number 19"]);
    screen.getByText("1 theme found.");
    await user.click(screen.getByRole("button", { name: "Number 19" }));
    await user.click(screen.getByRole("button", { name: "Edit Number 19" }));
    // That one stays there, and is counted beside them (#1371).
    await user.clear(search);
    await user.type(search, "number 1");
    screen.getByText("11 themes found.");
    await user.clear(search);
    await user.type(search, "number 2");
    expect(tiles()).toEqual(["Number 2", "Number 12", "Number 19"]);
    screen.getByText("2 themes found. The one you're editing is shown too.");
    await user.clear(search);
    await user.type(search, "zzz");
    screen.getByText("None of your themes has “zzz” in its name. The one you're editing is shown too.");
    expect(screen.getByRole("region", { name: "Editing Number 19" })).toBeTruthy();
    // One that's saved is in sight, whatever's searched for.
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    await user.click(screen.getByRole("button", { name: "Save as my theme" }));
    expect([(search as HTMLInputElement).value, tiles().length]).toEqual(["", 21]);
  });
});

// #1390: there was no way to build a theme from scratch, only to change one
// that was there.
describe("ThemeBuilder: New theme (#1390)", () => {
  const mono = BASE_THEMES.find((p) => p.name === "Mono")!;
  const newTheme = () => screen.getByRole("button", { name: "New theme" });
  const editor = () => screen.getByRole("region", { name: /^Editing My theme/ });
  const ask = async () => within(await screen.findByRole("alertdialog"));
  const stored = (part: string) => JSON.parse(localStorage.getItem(`ctrlcenter:${part}`) ?? "null");
  // Nothing chosen for either look: the site's.
  const unchosen = (part: string) => Object.values(stored(part) ?? {}).every((v) => v === null);
  const mariana = () => within(site()).getByRole("button", { name: /^Mariana/ });
  const close = (user: ReturnType<typeof userEvent.setup>) => user.click(within(editor()).getByRole("button", { name: "Close the editor" }));

  // Its try-out: first under Your themes, it was below the whole of the
  // site's gallery, a long way from anything that said it was there.
  it("is at the top, beside Edit, said in the line there, and the empty line names it", () => {
    mount();
    const top = screen.getByRole("button", { name: /^Edit / }).parentElement!;
    expect([...top.querySelectorAll(":scope > button")].map((b) => b.textContent)).toEqual(["Edit the site's look", "New theme"]);
    expect(newTheme().compareDocumentPosition(site()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    screen.getByText(/Press a theme to use it for your dark look, Edit to change it, or New theme to start one from blank\.$/);
    expect(newTheme().className).toBe(buttonClasses("primary", "sm"));
    expect(newTheme().getAttribute("aria-expanded")).toBe("false");
    screen.getByText("None yet. Start one with New theme, change one above and save it as yours, paste a code, or import a file.");
  });

  it("isn't there under the themes-only policy, where nobody edits", () => {
    mount("packs");
    expect(screen.queryByRole("button", { name: "New theme" })).toBeNull();
    // And says so (#1393).
    screen.getByText(/Making one of your own is off on this site\.$/);
  });

  it("opens the editor on a blank theme, on its Colors, and the look on screen is it, in dark and light", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(mariana());
    await user.click(newTheme());
    const open = editor();
    expect(newTheme().getAttribute("aria-expanded")).toBe("true");
    expect(newTheme().getAttribute("aria-controls")).toBe(open.id);
    // Above the themes, as no tile holds it yet, and gone into.
    expect(newTheme().compareDocumentPosition(open) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(open.compareDocumentPosition(site()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(within(open).getByRole("tab", { name: "Colors" })));
    expect((within(open).getByRole("textbox", { name: "Name for your theme" }) as HTMLInputElement).value).toBe("My theme");
    within(open).getByText("Not saved as a theme yet");
    // While it's being started, the line under Your themes says it goes there
    // (#1393: the heading stood over nothing).
    screen.getByText("None yet. The new one goes here once you save it.");
    // One button says it has the editor open: Edit isn't there beside it.
    expect(screen.queryByRole("button", { name: /^Edit / })).toBeNull();
    // Mono's grays, Soft cards and no scene, with the site's fonts, icons and
    // type, and no tune, in both looks: a look of your own no theme holds,
    // kept as a new one over a reload too.
    expect(stored("activeTheme")).toEqual({ dark: mono.dark, light: mono.light, from: { dark: "new", light: "new" } });
    expect([stored("design"), stored("scene"), stored("tune")]).toEqual([
      { dark: "soft", light: "soft" },
      { dark: "none", light: "none" },
      { dark: "none", light: "none" },
    ]);
    expect(["font", "heading", "typography", "icons", "density"].filter((part) => !unchosen(part))).toEqual([]);
    expect(within(open).getByRole("button", { name: "Mono" }).getAttribute("aria-pressed")).toBe("true");
    expect(mariana().getAttribute("aria-pressed")).toBe("false");
    screen.getByText(/^Dark and light: My theme, not saved yet\./);
  });

  // #1393: it went by three names on one page.
  it("goes by the name it's being given everywhere, over a reload too", async () => {
    const user = userEvent.setup();
    const { unmount } = mount();
    await user.click(newTheme());
    const name = () => screen.getByRole("textbox", { name: "Name for your theme" }) as HTMLTextAreaElement;
    await user.clear(name());
    screen.getByRole("heading", { name: "Editing My theme" });
    await user.type(name(), "Harbour");
    screen.getByRole("heading", { name: "Editing Harbour" });
    screen.getByText(/^Dark and light: Harbour, not saved yet\./);
    unmount();
    mount();
    await screen.findByRole("region", { name: "Editing Harbour" });
    expect(name().value).toBe("Harbour");
    // Escape in the field has the offered one back, and the editor stays.
    name().focus();
    await user.keyboard("{Escape}");
    expect(name().value).toBe("My theme");
    screen.getByRole("region", { name: "Editing My theme" });
  });

  // Its try-out: after a look at the dashboard, its editor was shut, and
  // nothing put back the look it replaced.
  it("is open again when Look is come back to, and puts back the look it replaced", async () => {
    const user = userEvent.setup();
    const { unmount } = mount();
    await user.click(mariana());
    const was = stored("activeTheme");
    await user.click(newTheme());
    fireEvent.change(within(editor()).getByLabelText("Background"), { target: { value: "#203040" } });
    unmount();
    mount();
    await screen.findByRole("region", { name: /^Editing My theme/ });
    expect(newTheme().getAttribute("aria-expanded")).toBe("true");
    expect(stored("activeTheme").dark.background).toBe("#203040");
    await close(user);
    (await ask()).getByText(/Your dark look goes back to Mariana, and your light look to the site's look\.$/);
    await user.click((await ask()).getByRole("button", { name: "Discard it" }));
    expect(stored("activeTheme")).toEqual(was);
    expect(mariana().getAttribute("aria-pressed")).toBe("true");
  });

  // Its second try-out: a reload, or the tab closed, left it on every device
  // with nothing said, and Close let a palette picked go with nothing asked.
  it("has the browser ask before a reload leaves it on, until it's closed", async () => {
    const user = userEvent.setup();
    mount();
    const leave = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(leave()).toBe(false);
    await user.click(newTheme());
    expect(leave()).toBe(true);
    await close(user);
    expect(leave()).toBe(false);
  });

  it("asks before Close lets a palette picked for it go", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(mariana());
    await user.click(newTheme());
    await user.click(within(editor()).getByRole("button", { name: "Navy" }));
    await close(user);
    (await ask()).getByText("Save “My theme”?");
    await user.click((await ask()).getByRole("button", { name: "Discard it" }));
    expect(mariana().getAttribute("aria-pressed")).toBe("true");
  });

  // Its review: kept in the browser, it was opened for another account
  // signed in there, whose Close put the first one's look on theirs; and
  // the welcome, or Look in another tab, let it go while it was open.
  it("is opened again for the account it's of alone, and no other page lets it go", async () => {
    const user = userEvent.setup();
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    const first = mount();
    await user.click(newTheme());
    first.unmount();
    localStorage.setItem(ACCOUNT_MARK_KEY, "alex");
    const other = mount();
    await waitFor(() => expect(newTheme()).toBeTruthy());
    expect(screen.queryByRole("region", { name: /^Editing/ })).toBeNull();
    other.unmount();
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    const welcome = mount("packs");
    await waitFor(() => expect(site()).toBeTruthy());
    welcome.unmount();
    mount();
    await screen.findByRole("region", { name: /^Editing My theme/ });
  });

  // Its third try-out: only a palette counted as a change in a new theme,
  // and Undo took the palette off, leaving the cards picked since, and said
  // it was blank again.
  it("counts any change from the blank one, and Undo puts the blank one back whole", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(newTheme());
    await user.click(within(editor()).getByRole("tab", { name: "Design" }));
    await user.click(within(editor()).getByRole("button", { name: /^Paper/ }));
    within(editor()).getByText("Changed, not saved as a theme yet");
    await user.click(within(editor()).getByRole("tab", { name: "Colors" }));
    await user.click(within(editor()).getByRole("button", { name: "Navy" }));
    within(editor()).getByText(/^Changed in dark and light, in Navy colors, not saved as a theme yet/);
    await user.click(within(editor()).getByRole("button", { name: "Undo the changes" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(stored("design")).toEqual({ dark: "soft", light: "soft" });
    expect(stored("activeTheme")).toEqual({ dark: mono.dark, light: mono.light, from: { dark: "new", light: "new" } });
    within(editor()).getByText("Not saved as a theme yet");
    expect(within(editor()).queryByRole("button", { name: "Undo the changes" })).toBeNull();
  });

  // Its review: changes in the look not on screen said nothing. Nor is a
  // palette over other changes, the other look's or a density, the only
  // one: Undo takes them all off.
  const look = (user: ReturnType<typeof userEvent.setup>, m: "dark" | "light") =>
    user.click(within(within(editor()).getByRole("group", { name: /^Editing: which look/ })).getByRole("button", { name: m }));
  it.each([
    ["the other look's cards", false, /^Changed in light, not saved as a theme yet/],
    ["the other look's cards, under a palette", true, /^Changed in dark and light, in Navy colors, not saved as a theme yet/],
  ])("says what's changed in %s, and Undo has both looks blank", async (_, navy, says) => {
    const user = userEvent.setup();
    mount();
    await user.click(newTheme());
    await look(user, "light");
    await user.click(within(editor()).getByRole("tab", { name: "Design" }));
    await user.click(within(editor()).getByRole("button", { name: /^Paper/ }));
    if (navy) {
      await user.click(within(editor()).getByRole("tab", { name: "Colors" }));
      await user.click(within(editor()).getByRole("button", { name: "Navy" }));
    }
    await look(user, "dark");
    within(editor()).getByText(says);
    await user.click(within(editor()).getByRole("button", { name: "Undo the changes" }));
    expect(stored("design")).toEqual({ dark: "soft", light: "soft" });
    expect(stored("activeTheme")).toEqual({ dark: mono.dark, light: mono.light, from: { dark: "new", light: "new" } });
    within(editor()).getByText("Not saved as a theme yet");
  });

  it("counts a density under a palette, and Undo takes both off", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(newTheme());
    await user.click(within(editor()).getByRole("tab", { name: "Font" }));
    await user.click(within(within(editor()).getByRole("group", { name: /density/i })).getByRole("button", { name: "Spacious" }));
    await user.click(within(editor()).getByRole("tab", { name: "Colors" }));
    await user.click(within(editor()).getByRole("button", { name: "Navy" }));
    within(editor()).getByText(/^Changed in dark and light, in Navy colors, not saved as a theme yet/);
    await user.click(within(editor()).getByRole("button", { name: "Undo the changes" }));
    within(editor()).getByText("Not saved as a theme yet");
    expect(within(editor()).queryByRole("button", { name: "Undo the changes" })).toBeNull();
  });

  it("isn't opened again once it's closed, saved or put away", async () => {
    const user = userEvent.setup();
    const { unmount } = mount();
    await user.click(newTheme());
    await close(user);
    unmount();
    const again = mount();
    await waitFor(() => expect(screen.getByText(/^Dark and light: the site's look\./)));
    expect(screen.queryByRole("region", { name: /^Editing/ })).toBeNull();
    await user.click(newTheme());
    await user.click(within(editor()).getByRole("button", { name: "Save as my theme" }));
    again.unmount();
    mount();
    await waitFor(() => expect(screen.getByRole("button", { name: /^Edit My theme/ })));
    expect(screen.queryByRole("region", { name: /^Editing/ })).toBeNull();
  });

  it("is called My theme 2 where one of yours is called My theme", async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEMES_KEY, JSON.stringify([{ ...SAVED, name: "My theme" }]));
    mount();
    await user.click(newTheme());
    const open = screen.getByRole("region", { name: "Editing My theme 2" });
    expect((within(open).getByRole("textbox", { name: "Name for your theme" }) as HTMLInputElement).value).toBe("My theme 2");
  });

  // #1393: its editor went to its tile, 1,000px down the page.
  it("keeps it with Save as my theme, and its editor stays where it is", async () => {
    const user = userEvent.setup();
    const held = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    mount();
    await user.click(newTheme());
    await user.click(within(editor()).getByRole("tab", { name: "Design" }));
    await user.click(within(editor()).getByRole("button", { name: /^Paper/ }));
    await user.click(within(editor()).getByRole("button", { name: "Save as my theme" }));
    const tile = within(screen.getByRole("group", { name: "Your themes" })).getByRole("button", { name: /^My theme/ });
    expect(tile.getAttribute("aria-pressed")).toBe("true");
    // Its editor goes on in it, above the themes as it was, and says so.
    const open = screen.getByRole("region", { name: "Editing My theme" });
    within(open).getByText("Saved as one of your themes");
    expect(open.compareDocumentPosition(site()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Where the button was, the page held there (#1480): on a phone its title
    // is far above.
    await waitFor(() => expect(document.activeElement).toBe(within(open).getByText("Saved as one of your themes")));
    expect(held).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Edit My theme" }).getAttribute("aria-expanded")).toBe("true");
    expect(newTheme().getAttribute("aria-expanded")).toBe("false");
    const [saved] = JSON.parse(localStorage.getItem(THEMES_KEY)!) as CustomTheme[];
    expect(saved).toMatchObject({ name: "My theme", design: "paper", designLight: "soft", scene: "none", sceneLight: "none", dark: mono.dark, light: mono.light });
    // The site's font, and no more of its own.
    expect([saved.font, saved.fontLight]).toEqual([DEFAULT_THEME.font, DEFAULT_THEME.font]);
    expect(Object.keys(saved).filter((k) => /^(tune|heading|density|typography|icons|status|wallpaper)/.test(k))).toEqual([]);
    // Nothing's lost once it's saved.
    await user.click(mariana());
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("closed as it started, puts back the look you had without asking, and focus goes to New theme", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(mariana());
    await user.click(newTheme());
    await close(user);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("region", { name: /^Editing/ })).toBeNull();
    expect(mariana().getAttribute("aria-pressed")).toBe("true");
    // A site theme went on the look the switch was on, dark, alone.
    screen.getByText(/^Dark: Mariana · Light: the site's look\./);
    await waitFor(() => expect(document.activeElement).toBe(newTheme()));
    // And pressed again, as Escape does.
    await user.click(newTheme());
    await user.click(newTheme());
    expect(screen.queryByRole("region", { name: /^Editing/ })).toBeNull();
    expect(mariana().getAttribute("aria-pressed")).toBe("true");
  });

  it("closed with changes unsaved, asks first, and puts back the look you had once they're let go", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(mariana());
    await user.click(newTheme());
    fireEvent.change(within(editor()).getByLabelText("Background"), { target: { value: "#203040" } });
    await user.keyboard("{Escape}");
    (await ask()).getByText("Save “My theme”?");
    (await ask()).getByText("It isn't one of your themes yet. Save it, and it stays on. Discard it, and it can't be recovered. Your dark look goes back to Mariana, and your light look to the site's look.");
    await user.click((await ask()).getByRole("button", { name: "Cancel" }));
    // Still there, as it was.
    expect(stored("activeTheme").dark.background).toBe("#203040");
    await close(user);
    await user.click((await ask()).getByRole("button", { name: "Discard it" }));
    expect(screen.queryByRole("region", { name: /^Editing/ })).toBeNull();
    expect(mariana().getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(newTheme()));
  });

  // #1480: the name went without a question.
  it("asks before a name typed for it is lost, though nothing else was changed", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(newTheme());
    const name = within(editor()).getByRole("textbox", { name: "Name for your theme" });
    await user.clear(name);
    await user.type(name, "Harbour");
    await user.click(screen.getByRole("button", { name: "Close the editor" }));
    (await ask()).getByText("Save “Harbour”?");
    await user.click((await ask()).getByRole("button", { name: "Save it" }));
    await screen.findByText("Saved “Harbour” as one of your themes.");
    expect(stored("themes").map((t: { name: string }) => t.name)).toEqual(["Harbour"]);
  });

  it("goes back to the site's look where nothing was chosen, and from New theme too", async () => {
    const user = userEvent.setup();
    mount();
    screen.getByText(/^Dark and light: the site's look\./);
    await user.click(newTheme());
    fireEvent.change(within(editor()).getByLabelText("Background"), { target: { value: "#203040" } });
    await user.click(newTheme());
    (await ask()).getByText(/Your look goes back to the site's look\.$/);
    await user.click((await ask()).getByRole("button", { name: "Discard it" }));
    expect(screen.queryByRole("region", { name: /^Editing/ })).toBeNull();
    screen.getByText(/^Dark and light: the site's look\./);
    expect(stored("activeTheme")).toBeNull();
  });

  // #1393: it said the look couldn't be recovered, and closing the new one
  // had it back.
  it("says first what becomes of a look that isn't saved, and leaves it when you don't", async () => {
    const user = userEvent.setup();
    mount();
    await changeMariana(user);
    await user.click(newTheme());
    (await ask()).getByText("Start a new theme?");
    (await ask()).getByText(
      "Your dark look is Mariana with changes that aren't saved as a theme. Close the new theme without saving it and you have it back. Once it's saved, or another theme is on, it's gone. To keep it, close this, then press Edit and save it as a theme."
    );
    await user.click((await ask()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("region", { name: /^Editing/ })).toBeNull();
    screen.getByText(/^Dark: Mariana with changes/);
    // From its editor too, with the changes in sight.
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    await user.click(newTheme());
    await user.click((await ask()).getByRole("button", { name: "Start it" }));
    editor();
    expect(screen.queryByRole("region", { name: "Editing Mariana" })).toBeNull();
    // Let go, it's what was there, the changes too: the look is put back
    // whole. Only saving the new one, or another theme, would lose them.
    await close(user);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    screen.getByText(/^Dark: Mariana with changes/);
    expect(mariana().textContent).toMatch(/Changed/);
  });

  // Its try-out: with one of yours made from it in other colors, the blank
  // one went by that one's name "in Mono colors", and a palette's Undo
  // brought that one's colors.
  it("is itself, not one of yours made from it in other colors", async () => {
    const user = userEvent.setup();
    const slate = { ...SAVED, name: "Slate", design: "soft", scene: "none", font: DEFAULT_THEME.font, sceneLight: "none", designLight: "soft", fontLight: DEFAULT_THEME.font, dark: { ...mono.dark, background: "#1d2a3a" }, light: { ...mono.light, background: "#e6eaf0" } };
    localStorage.setItem(THEMES_KEY, JSON.stringify([slate]));
    mount();
    await user.click(newTheme());
    within(editor()).getByText("Not saved as a theme yet");
    screen.getByText(/^Dark and light: My theme, not saved yet\./);
    expect(within(screen.getByRole("group", { name: "Your themes" })).getByRole("button", { name: /^Slate/ }).textContent).not.toMatch(/Mono/);
    await user.click(within(editor()).getByRole("button", { name: "Navy" }));
    await user.click(within(editor()).getByRole("button", { name: "Undo the changes" }));
    expect(stored("activeTheme").dark).toEqual(mono.dark);
  });

  // Its review (1): a palette with the blank's colors, pressed over colors
  // changed by hand, made it look as it started, and the changes under it
  // went with nothing asked.
  it("asks before it lets go of colors changed by hand under the palette it started in", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(newTheme());
    fireEvent.change(within(editor()).getByLabelText("Background"), { target: { value: "#203040" } });
    await user.click(within(editor()).getByRole("button", { name: "Mono" }));
    expect(stored("activeTheme").dark).toEqual(mono.dark);
    await user.click(mariana());
    (await ask()).getByText("Save “My theme”?");
    await user.click((await ask()).getByRole("button", { name: "Cancel" }));
    await close(user);
    (await ask()).getByText("Save “My theme”?");
  });

  // Its review (2): with one of yours that has another scene and colors,
  // the new one given that scene went by its name "in Mono colors", and was
  // let go with nothing asked.
  it("is itself, not one of yours in its palette's colors, once it has that one's scene", async () => {
    const user = userEvent.setup();
    const taupe = BASE_THEMES.find((p) => p.name === "Taupe")!;
    const paper = { ...SAVED, name: "Paper", design: "soft", designLight: "soft", scene: "noise", sceneLight: "noise", font: DEFAULT_THEME.font, fontLight: DEFAULT_THEME.font, dark: taupe.dark, light: taupe.light };
    localStorage.setItem(THEMES_KEY, JSON.stringify([paper]));
    mount();
    await user.click(newTheme());
    await user.click(within(editor()).getByRole("tab", { name: "Scene" }));
    await user.click(within(editor()).getByRole("button", { name: /^Noise/ }));
    expect(stored("scene").dark).toBe("noise");
    expect(document.body.textContent).not.toMatch(/Paper in Mono colors|In Mono colors/);
    expect(within(screen.getByRole("group", { name: "Your themes" })).getByRole("button", { name: /^Paper/ }).textContent).not.toMatch(/Mono/);
    screen.getByText(/^Dark and light: My theme, not saved yet\./);
    await user.keyboard("{Escape}");
    (await ask()).getByText("Save “My theme”?");
  });

  // Its review (3): the theme each look was put back alone, and Ledger came
  // back without the Navy over it.
  it("puts back the look it replaced whole, a palette and what's under it too", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(within(site()).getByRole("button", { name: /^Ledger/ }));
    await user.click(screen.getByRole("button", { name: "Edit Ledger" }));
    await user.click(within(screen.getByRole("group", { name: "Palettes" })).getByRole("button", { name: "Navy" }));
    const line = screen.getByText(/^Dark: Ledger in Navy colors · Light: .* in Navy colors\./).textContent;
    const was = stored("activeTheme");
    await user.click(newTheme());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.change(within(editor()).getByLabelText("Background"), { target: { value: "#203040" } });
    await close(user);
    (await ask()).getByText(/Your dark look goes back to Ledger in Navy colors, and your light look to .* in Navy colors\.$/);
    await user.click((await ask()).getByRole("button", { name: "Discard it" }));
    expect(screen.getByText(/^Dark: Ledger in Navy colors/).textContent).toBe(line);
    expect(stored("activeTheme")).toEqual(was);
    // And Undo has Ledger back from under it.
    await user.click(screen.getByRole("button", { name: "Edit Ledger" }));
    await user.click(screen.getByRole("button", { name: "Undo the changes" }));
    screen.getByText(/^Dark: Ledger · /);
  });

  // Its review (4): the admin's New theme, added unchanged, has the blank
  // one's parts, and the new one went by its name: its tile was the one on,
  // and Undo offered to go back to it.
  it("is its own beside a site theme with the same parts, over a reload too", async () => {
    const user = userEvent.setup();
    const packs = [...THEME_PACKS, blankTheme("Harbour")];
    const harbour = () => within(site()).getByRole("button", { name: /^Harbour/ });
    const first = mount("all", DEFAULT_THEME, packs);
    await user.click(newTheme());
    expect(harbour().getAttribute("aria-pressed")).toBe("false");
    expect(harbour().textContent).not.toMatch(/Changed|colors/);
    screen.getByText(/^Dark and light: My theme, not saved yet\./);
    expect(within(editor()).queryByRole("button", { name: "Undo the changes" })).toBeNull();
    first.unmount();
    mount("all", DEFAULT_THEME, packs);
    await screen.findByText(/^Dark and light: My theme, not saved yet\./);
    expect(harbour().getAttribute("aria-pressed")).toBe("false");
  });

  // Its review (5): one of yours deleted since, on another device say, was
  // put on by its id, which did nothing, and both looks stayed the blank one.
  describe("where the theme it replaced has been deleted since", () => {
    function DeletedElsewhere() {
      const { deleteNamedTheme } = useLookPrefs();
      return (
        <button type="button" onClick={() => deleteNamedTheme(SAVED.id)}>
          Deleted elsewhere
        </button>
      );
    }
    const start = async (user: ReturnType<typeof userEvent.setup>) => {
      localStorage.setItem(THEMES_KEY, JSON.stringify([SAVED]));
      render(
        <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
          <ConfirmProvider>
            <DeletedElsewhere />
            <ThemeBuilder packs={THEME_PACKS} />
          </ConfirmProvider>
        </PrefsProvider>
      );
      await user.click(within(screen.getByRole("group", { name: "Your themes" })).getByRole("button", { name: /^Lagoon/ }));
      await user.click(newTheme());
    };

    it("goes back to the site's look, and says why", async () => {
      const user = userEvent.setup();
      await start(user);
      await user.click(screen.getByRole("button", { name: "Deleted elsewhere" }));
      await close(user);
      expect(screen.queryByRole("alertdialog")).toBeNull();
      screen.getByText(/^Dark and light: the site's look\./);
      screen.getByText("“Lagoon” has been deleted since you started the new theme, so your looks are the site's.");
      expect(stored("activeTheme")).toBeNull();
    });

    it("says so where it asks first", async () => {
      const user = userEvent.setup();
      await start(user);
      fireEvent.change(within(editor()).getByLabelText("Background"), { target: { value: "#203040" } });
      await user.click(screen.getByRole("button", { name: "Deleted elsewhere" }));
      await close(user);
      (await ask()).getByText("It isn't one of your themes yet. Save it, and it stays on. Discard it, and it can't be recovered. Your look goes back to the site's look, as Lagoon has been deleted since.");
      await user.click((await ask()).getByRole("button", { name: "Discard it" }));
      screen.getByText(/^Dark and light: the site's look\./);
    });
  });

  it("doesn't ask before another theme replaces it as it started, as New theme has it back, but does once it's changed", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(newTheme());
    await user.click(mariana());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    // The editor goes on to the one pressed, as it does from any other.
    screen.getByRole("region", { name: "Editing Mariana" });
    await user.click(newTheme());
    fireEvent.change(within(editor()).getByLabelText("Background"), { target: { value: "#203040" } });
    await user.click(mariana());
    (await ask()).getByText("Save “My theme”?");
  });

  // #1393: a theme pressed over it left the other look the blank one's, and
  // let a palette picked for it go with nothing asked.
  describe("with another theme pressed", () => {
    const ledger = () => within(site()).getByRole("button", { name: /^Ledger/ });
    const start = async (user: ReturnType<typeof userEvent.setup>) => {
      mount();
      await user.click(ledger());
      await user.click(newTheme());
    };

    it("puts the look that one isn't for back to what it was", async () => {
      const user = userEvent.setup();
      mount();
      await user.click(newTheme());
      await user.click(mariana());
      screen.getByText(/^Dark: Mariana · Light: the site's look\./);
    });

    it("asks once a palette is picked, says where each look goes, and does it", async () => {
      const user = userEvent.setup();
      await start(user);
      await user.click(within(editor()).getByRole("button", { name: "Navy" }));
      await user.click(mariana());
      (await ask()).getByText("It isn't one of your themes yet. Mariana goes on in dark. Save it, and your light look keeps it. Discard it, and it can't be recovered. Your light look goes back to the site's look.");
      await user.click((await ask()).getByRole("button", { name: "Discard it" }));
      screen.getByText(/^Dark: Mariana · Light: the site's look\./);
      screen.getByRole("region", { name: "Editing Mariana" });
    });

    it("saves it there and then, under the name it's been given, and puts the other on", async () => {
      const user = userEvent.setup();
      await start(user);
      const name = within(editor()).getByRole("textbox", { name: "Name for your theme" });
      await user.click(within(editor()).getByRole("button", { name: "Navy" }));
      await user.clear(name);
      await user.type(name, "Harbour");
      await user.click(mariana());
      await user.click((await ask()).getByRole("button", { name: "Save it" }));
      expect((JSON.parse(localStorage.getItem(THEMES_KEY)!) as CustomTheme[]).map((t) => t.name)).toEqual(["Harbour"]);
      await waitFor(() => screen.getByText(/^Dark: Mariana · Light: Harbour\./));
      expect(within(screen.getByRole("group", { name: "Your themes" })).getByRole("button", { name: /^Harbour/ })).toBeTruthy();
    });

    it.each(["Save it", "Discard it"])("goes on in the look being edited (%s)", async (answer) => {
      const user = userEvent.setup();
      const look = (mode: string) => within(screen.getAllByRole("group", { name: /^(Theme for|Editing): which look/ })[0]).getByRole("button", { name: mode });
      mount();
      await user.click(newTheme());
      await user.click(look("light"));
      await user.click(within(editor()).getByRole("button", { name: "Navy" }));
      await user.click(mariana());
      await user.click((await ask()).getByRole("button", { name: answer }));
      await waitFor(() => screen.getByRole("region", { name: "Editing Mariana" }));
      expect(look("light").getAttribute("aria-pressed")).toBe("true");
    });

    it("says that an unsaved look from before it goes too", async () => {
      const user = userEvent.setup();
      mount();
      await changeMariana(user);
      await user.click(newTheme());
      await user.click((await ask()).getByRole("button", { name: "Start it" }));
      await user.click(ledger());
      (await ask()).getByText("Use Ledger?");
      (await ask()).getByText("The dark look you had before the new theme isn't saved as one, so it goes too. Ledger goes on in dark. Your light look goes back to the site's look.");
      expect((await ask()).queryByRole("button", { name: "Save it" })).toBeNull();
      await user.click((await ask()).getByRole("button", { name: "Use it" }));
      screen.getByText(/^Dark: Ledger · Light: the site's look\./);
    });
  });

  it("closed, can be saved instead of let go", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(newTheme());
    await user.click(within(editor()).getByRole("button", { name: "Navy" }));
    await close(user);
    await user.click((await ask()).getByRole("button", { name: "Save it" }));
    await screen.findByText("Saved “My theme” as one of your themes.");
    expect(screen.queryByRole("region", { name: /^Editing/ })).toBeNull();
    screen.getByText(/^Dark and light: My theme\./);
    await waitFor(() => expect(document.activeElement).toBe(newTheme()));
  });

  // #1480: it became Lagoon 2 without a word of why.
  it("says why one saved so has a number after its name", async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEMES_KEY, JSON.stringify([{ ...SAVED, name: "Lagoon" }]));
    mount();
    await user.click(newTheme());
    await user.click(within(editor()).getByRole("button", { name: "Navy" }));
    const field = within(editor()).getByRole("textbox", { name: "Name for your theme" });
    await user.clear(field);
    await user.type(field, "Lagoon");
    await user.click(screen.getByRole("button", { name: "Close the editor" }));
    await user.click((await ask()).getByRole("button", { name: "Save it" }));
    await screen.findByText("You have a theme called “Lagoon” already, so this one is saved as “Lagoon 2”.");
  });
});
