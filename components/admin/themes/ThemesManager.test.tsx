import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema, type ThemeEntryConfig } from "@/lib/schema";
import { resolveThemeGallery } from "@/lib/theme";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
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

function mount(themes: ThemeEntryConfig[] = [], preset = mariana.key) {
  const config = configSchema.parse({ settings: { theme: { preset } } });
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
const lists = () => (puts["/api/themes"] ?? []) as ThemeEntryConfig[][];
const settingsSaves = () => (puts["/api/settings"] ?? []) as { theme?: Record<string, unknown> }[];
const tiles = () => [...document.querySelectorAll<HTMLElement>("[data-card] [data-row-open]")].map((b) => b.textContent);
const tileOf = (name: string) => screen.getByRole("button", { name: `Edit ${name}` }).closest<HTMLElement>("[data-card]")!;
const editorOf = (name: string) => screen.getByRole("region", { name });

beforeEach(() => {
  puts = {};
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
    await user.click(within(editor).getByRole("button", { name: "light" }));
    within(editor).getByText("Colors of the light look");
    await user.selectOptions(within(editor).getByLabelText("Design"), "flat");
    await waitFor(() => expect(lists()).toHaveLength(1), { timeout: 2000 });
    // Light diverges; dark keeps its design.
    expect(lists()[0].find((e) => e.key === mariana.key)).toMatchObject({ designLight: "flat", design: mariana.pack.design });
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
    await waitFor(() => expect(settingsSaves().at(-1)?.theme).toMatchObject({ design: "flat" }), { timeout: 3000 });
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
    await screen.findByText("Theme added");
    expect(lists()[0].at(-1)).toMatchObject({ name: "Harbour" });
    expect(tiles().at(-1)).toBe("Harbour");
    expect(screen.queryByRole("region", { name: "New theme" })).toBeNull();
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
    expect(lists().at(-1)!.find((e) => e.key === mariana.key)).toEqual({ key: mariana.key, builtin: mariana.builtin });
  });
});
