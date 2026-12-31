import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { themeSchema } from "@/lib/schema";
import type { ThemePack } from "@/lib/theme";
import { ConfirmProvider } from "../Confirm";
import { ToastProvider } from "../Toast";
import { FontLibrary } from "./FontLibrary";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The fonts an admin uploaded, on Site look (#825). jsdom draws nothing, so
// what its browser would make of a file is said here.
let readable: boolean;
const A = "upload0a1b2c3d";
type Row = { id: string; name: string; weight: number; weightMax?: number; size: number | null; accounts?: number };
let here: Row[];
let calls: { method: string; url: string; body: unknown }[];
let refuse: string | null;

beforeEach(() => {
  here = [{ id: A, name: "Grand Hotel", weight: 400, size: 24_000 }];
  calls = [];
  refuse = null;
  readable = true;
  refresh.mockClear();
  vi.stubGlobal(
    "FontFace",
    class {
      async load() {
        if (!readable) throw new Error("not a font");
      }
    }
  );
  Object.defineProperty(document, "fonts", { value: new Set(), configurable: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { method?: string; body?: unknown } = {}) => {
      const method = init.method ?? "GET";
      if (method === "GET") return Response.json(here);
      calls.push({ method, url, body: init.body });
      if (refuse) return Response.json({ error: refuse }, { status: 400 });
      if (method === "POST") {
        const font = { id: "uploadffffffff", name: String((init.body as FormData).get("name")), weight: 300, weightMax: 700, size: 29_000 };
        here = [...here, font];
        return Response.json(font, { status: 201 });
      }
      if (method === "PATCH") here = here.map((f) => ({ ...f, name: JSON.parse(init.body as string).name }));
      if (method === "DELETE") here = [];
      return Response.json({ ok: true });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const pack = (over: Partial<ThemePack>) => ({ name: "Tide", ...over }) as ThemePack;
async function show(theme: object = {}, packs: ThemePack[] = []) {
  render(
    <ToastProvider>
      <ConfirmProvider>
        <FontLibrary theme={themeSchema.parse(theme)} themePacks={packs} />
      </ConfirmProvider>
    </ToastProvider>
  );
  if (here.length) await screen.findByRole("list", { name: "Uploaded fonts" });
}
const file = (name: string, size = 100) => new File([new Uint8Array(size)], name, { type: "font/woff2" });
// Past the input's own filter, as a drop or "All files" is.
const choose = (f: File) => userEvent.setup({ applyAccept: false }).upload(screen.getByTestId("font-file"), f);

describe("the uploaded fonts card", () => {
  it("lists each with its weights and what uses it", async () => {
    here.push({ id: "uploadffffffff", name: "Fredoka Mine", weight: 300, weightMax: 700, size: 29_000 }, { id: "upload00000000", name: "Lost", weight: 400, size: null });
    await show({ headingFont: A }, [pack({ font: A }), pack({ name: "Ledger", headingFontLight: "uploadffffffff" })]);
    const rows = screen.getAllByRole("listitem").map((r) => r.textContent);
    // By name, as the pickers have them.
    expect(rows[1]).toMatch(/^Grand Hotel24 KB, one weight \(400\)Used by the site's look and the Tide theme/);
    expect(rows[0]).toMatch(/^Fredoka Mine29 KB, weights 300 to 700Used by the Ledger theme/);
    expect(rows[2]).toMatch(/^LostIts file is missing or damaged, so the standard font shows/);
    expect(screen.getByText(/Upload only a font you're allowed to use on a website, such as one under the SIL Open Font License/)).toBeTruthy();
  });

  it("asks for a name before it sends the file, with one taken from it", async () => {
    const user = userEvent.setup();
    await show();
    await choose(file("Fredoka-VariableFont_wdth,wght.woff2"));
    const form = await screen.findByRole("form", { name: "The font to upload" });
    expect(calls).toEqual([]);
    const name = within(form).getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    // CtrlCenter has a Fredoka of its own.
    expect(name.value).toBe("Fredoka 2");
    await waitFor(() => expect(document.activeElement).toBe(name));
    await user.clear(name);
    await user.click(within(form).getByRole("button", { name: "Add font" }));
    expect(within(form).getByRole("alert").textContent).toBe("Give the font a name.");
    expect(document.activeElement).toBe(name);
    await user.type(name, " Fredoka Mine {Enter}");
    await waitFor(() => expect(screen.queryByRole("form", { name: "The font to upload" })).toBeNull());
    expect(calls.map((c) => [c.method, c.url, (c.body as FormData).get("name")])).toEqual([["POST", "/api/fonts", "Fredoka Mine"]]);
    expect(((calls[0].body as FormData).get("file") as File).size).toBe(100);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    // The page has the font's styles and name only from the server.
    expect(refresh).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Upload a font" })));
  });

  it("refuses another kind of file, or one too large, without sending it", async () => {
    await show();
    await choose(file("Fredoka.ttf"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^CtrlCenter takes a font as a \.woff2 file.*can be converted to one\.$/);
    await choose(file("Fredoka.woff2", 2 * 1024 * 1024 + 1));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/a font can be at most/));
    // Or one this browser can't draw with.
    readable = false;
    await choose(file("notes.woff2"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/^This browser can't read that file as a font/));
    expect(screen.queryByRole("form")).toBeNull();
    expect(calls).toEqual([]);
  });

  it("keeps the form, and says why, when the server refuses one", async () => {
    const user = userEvent.setup();
    await show();
    await choose(file("page.woff2"));
    refuse = "That file isn't a WOFF2 font, whatever its name says.";
    await user.click(await screen.findByRole("button", { name: "Add font" }));
    expect((await screen.findByRole("alert")).textContent).toBe(refuse);
    // The button pressed was off meanwhile; the focus isn't left on the page.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Name" })));
    expect(screen.getByRole("form", { name: "The font to upload" })).toBeTruthy();
    await user.click(screen.getByRole("textbox", { name: "Name" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Upload a font" })));
  });

  it("renames one in place", async () => {
    const user = userEvent.setup();
    await show();
    await user.click(screen.getByRole("button", { name: "Rename Grand Hotel" }));
    const name = screen.getByRole("textbox", { name: "Name" });
    expect(document.activeElement).toBe(name);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(calls).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Rename Grand Hotel" }));
    await user.clear(screen.getByRole("textbox", { name: "Name" }));
    await user.keyboard("Lobby{Enter}");
    const renamed = await screen.findByRole("button", { name: "Rename Lobby" });
    expect(calls).toEqual([{ method: "PATCH", url: `/api/fonts/${A}`, body: '{"name":"Lobby"}' }]);
    await waitFor(() => expect(document.activeElement).toBe(renamed));
    // Refused, it says so in its own row, not above a list of twenty.
    refuse = "There's already a font called Lora. Give this one another name.";
    await user.click(renamed);
    await user.keyboard("{Control>}a{/Control}Lora{Enter}");
    expect((await within(screen.getByRole("listitem")).findByRole("alert")).textContent).toBe(refuse);
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Name" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("counts the accounts that use one, there and before it's deleted", async () => {
    const user = userEvent.setup();
    here = [{ ...here[0], accounts: 1 }, { id: "uploadffffffff", name: "Lobby", weight: 400, size: 24_000, accounts: 3 }, { id: "upload00000000", name: "Spare", weight: 400, size: 24_000, accounts: 0 }];
    await show({ font: "uploadffffffff" });
    const rows = screen.getAllByRole("listitem").map((r) => r.textContent);
    expect(rows[0]).toMatch(/Used by 1 account(?!s)/);
    expect(rows[1]).toMatch(/Used by the site's look and 3 accounts/);
    expect(rows[2]).toMatch(/Not used by the site, its themes or any account/);
    await user.click(screen.getByRole("button", { name: "Delete Grand Hotel" }));
    expect((await screen.findByRole("alertdialog")).textContent).toMatch(/It's used by 1 account\. Wherever it's chosen/);
  });

  it("asks before deleting one, saying what uses it", async () => {
    const user = userEvent.setup();
    await show({ font: A }, [pack({ font: A })]);
    await user.click(screen.getByRole("button", { name: "Delete Grand Hotel" }));
    const dialog = await screen.findByRole("alertdialog").catch(() => screen.getByRole("dialog"));
    expect(dialog.textContent).toMatch(/It's used by the site's look and the Tide theme\. Wherever it's chosen/);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(calls).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Delete Grand Hotel" }));
    refuse = "Couldn't delete it.";
    await user.click(await screen.findByRole("button", { name: "Delete" }));
    expect((await screen.findByRole("alert")).textContent).toBe(refuse);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete Grand Hotel" })));
    calls = [];
    refuse = null;
    await user.click(screen.getByRole("button", { name: "Delete Grand Hotel" }));
    await user.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("list", { name: "Uploaded fonts" })).toBeNull());
    expect(calls).toMatchObject([{ method: "DELETE", url: `/api/fonts/${A}` }]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Upload a font" })));
  });
});
