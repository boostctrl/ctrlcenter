import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import userEvent from "@testing-library/user-event";
import { PrefsProvider, type DefaultTheme } from "@/components/PrefsProvider";
import { ConfirmProvider } from "@/components/admin/Confirm";
import { THEME_PACKS } from "@/lib/theme";
import { THEMES_KEY, decodeThemeCode } from "@/lib/prefs";
import { buttonClasses } from "@/lib/buttons";
import ThemeBuilder from "../ThemeBuilder";
import { SCENE_ROWS } from "./sceneFamilies";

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

describe("ThemeBuilder (#639)", () => {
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
      screen.getByText(new RegExp(`^Dark: ${name} · Light: ${name}\\.`));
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
    within(own).getByText("As you saved it");
    expect(within(own).getByRole("button", { name: "Save" })).toHaveProperty("disabled", true);
    expect(JSON.parse(localStorage.getItem(THEMES_KEY)!).map((t: { name: string }) => t.name)).toEqual(["My Mariana"]);
  });

  // #1032: the name was cut at 40 as it was typed, mid-word, and so was
  // "My <theme>" for a theme with a long name.
  it("cuts a long name between words when it's saved, not as it's typed", async () => {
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
    expect(name.value).toBe("My Harbour lights over the old north…");
    await user.clear(name);
    await user.type(name, "Harbour lights for the kitchen wall tablet by the door");
    expect(name.value).toBe("Harbour lights for the kitchen wall tablet by the door");
    await user.click(within(editor).getByRole("button", { name: "Save as my theme" }));
    editor = screen.getByRole("region", { name: "Editing Harbour lights for the kitchen wall…" });
    expect(JSON.parse(localStorage.getItem(THEMES_KEY)!).map((t: { name: string }) => t.name)).toEqual(["Harbour lights for the kitchen wall…"]);
    // Renamed, the same.
    await user.click(within(editor).getByRole("button", { name: "Rename" }));
    const field = within(editor).getByRole("textbox", { name: /^Rename / });
    await user.clear(field);
    await user.type(field, "Harbour lights on the landing by the window seat{Enter}");
    screen.getByRole("region", { name: "Editing Harbour lights on the landing by the…" });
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

// A look no theme holds (#760): Mariana with another scene.
async function makeOwnLook(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
  await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
  const editor = screen.getByRole("region", { name: "Editing Mariana" });
  await user.click(within(editor).getByRole("tab", { name: "Scene" }));
  const row = within(editor).getByRole("group", { name: SCENE_ROWS[0].name });
  await user.click(within(row).getAllByRole("button").find((b) => b.getAttribute("aria-pressed") === "false")!);
  await user.click(within(editor).getByRole("button", { name: "Close the editor" }));
}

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
    mount();
    await makeOwnLook(user);
    screen.getByText(/^Dark: your own look/);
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
    await makeOwnLook(user);
    const mariana = within(site()).getByRole("button", { name: /^Mariana/ });
    await user.click(mariana);
    const ask = await screen.findByRole("alertdialog");
    within(ask).getByText(/can't be recovered once replaced/);
    // It may be its fonts or its type alone that are its own, not its colors.
    expect(ask.textContent).not.toMatch(/colors of your own/);
    await user.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(mariana.getAttribute("aria-pressed")).toBe("false");
    screen.getByText(/^Dark: your own look/);
    await user.click(mariana);
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Use Mariana" }));
    expect(mariana.getAttribute("aria-pressed")).toBe("true");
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
    await screen.findByText(/^Dark: Lagoon · Light: Lagoon\./);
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
    screen.getByText(/^Dark: Mariana · Light: Mariana\./);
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
    screen.getByText(/^Dark: Mariana · Light: Mariana\./);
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
    screen.getByText(/^Dark: Lagoon · Light: Lagoon\./);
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
    screen.getByText(/^Dark: the site's look · Light: the site's look\./);
    await user.click(screen.getByRole("button", { name: "Edit the site's look" }));
    const editor = screen.getByRole("region", { name: "Editing the site's look" });
    within(editor).getByText("As the site has it");
    await user.click(within(editor).getByRole("button", { name: "Navy" }));
    const mine = screen.getByRole("region", { name: "Editing your own look" });
    within(mine).getByText("Not saved as a theme yet");
    screen.getByRole("button", { name: "Edit your own look" });
  });

  it("doesn't ask before replacing it, as it can always be had back", async () => {
    const user = userEvent.setup();
    mount("all", OWN);
    await user.click(within(site()).getByRole("button", { name: /^Mariana/ }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
