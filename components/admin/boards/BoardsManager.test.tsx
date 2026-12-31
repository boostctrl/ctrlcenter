import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema, newInstance, type WidgetInstance } from "@/lib/schema";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false, sceneFor: () => "aurora", wallpaperFor: () => null }),
}));
// The logo decodes its image after mount, which jsdom can't: a mark that
// says which icon it is instead.
vi.mock("@/components/Icon", () => ({ default: ({ icon }: { icon: string }) => <i data-icon={icon} /> }));
const push = vi.fn();
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push, refresh: () => {}, replace: () => {} }),
  usePathname: () => "/admin/boards",
}));

const { default: AdminShell } = await import("../AdminShell");
const { default: BoardsPage } = await import("../pages/BoardsPage");
const { default: WidgetPanel } = await import("@/components/WidgetPanel");
const { ConfirmProvider } = await import("../Confirm");
const { controlClasses } = await import("../ui");

// Boards & widgets (#588): a board at a time, each widget a row that opens
// the shared in-place editor and is stored one at a time.
const config = configSchema.parse({
  boards: [
    {
      id: "home",
      name: "Home",
      layout: {
        sections: [
          { widget: "greeting", span: 16 },
          { widget: "favorites", span: 24 },
          { widget: "apps", span: 24 },
          { widget: "notes", span: 8 },
        ],
      },
    },
    { id: "media", name: "Media", layout: { sections: [{ widget: "apps", span: 12 }] } },
  ],
});

function mount(edit?: string, board?: string, boards = config.boards, at = edit, permissions?: { everyone: []; members: []; groups: Record<string, never> }, widgets = config.widgets) {
  if (at) window.history.replaceState(null, "", `/admin/boards?edit=${at}`);
  else if (board && at === undefined) window.history.replaceState(null, "", `/admin/boards?board=${board}`);
  return render(
    <AdminShell
      initial={{
        apps: [],
        bookmarks: [],
        settings: config.settings,
        widgets,
        boards,
        groups: [],
        integrations: [],
        themes: [],
        twoFactorEnabled: false,
        permissions,
      }}
      account={{ id: "admin", name: "Admin" }}
    >
      <BoardsPage edit={edit} board={board} />
    </AdminShell>
  );
}

type Sent = { url: string; method: string; body: Record<string, unknown> };
let sent: Sent[];
let respond: (url: string, method: string) => Response | Promise<Response>;
let read: (url: string) => object;
const to = (url: string, method = "PUT") => sent.filter((s) => s.url === url && s.method === method);
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-row]")].map((r) => r.getAttribute("data-row"));
const blocks = () => [...document.querySelectorAll<HTMLElement>("[data-block]")].map((b) => b.getAttribute("data-block"));
const editorOf = (name: string) => screen.getByRole("region", { name });
// The rows of one board in the last save of the boards.
const savedRows = (board: string) => {
  const patch = to("/api/boards").at(-1)?.body as { upsert?: { id: string; layout?: { sections: { widget: string; span?: number; hidden?: boolean }[] } }[] };
  return patch?.upsert?.find((b) => b.id === board)?.layout?.sections;
};

beforeEach(() => {
  sent = [];
  respond = () => Response.json({ ok: true });
  read = () => ({});
  window.history.replaceState(null, "", "/admin/boards");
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
      const method = init?.method ?? "GET";
      // The group list's refresh hasn't come back yet.
      if (url === "/api/groups") return new Promise<Response>(() => {});
      // Nobody to share a private board with.
      if (url === "/api/accounts") return Response.json({ accounts: [], groups: [] });
      if (method === "GET") return Response.json(read(url));
      sent.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : {} });
      return respond(url, method);
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("Boards & widgets: one board at a time (#588)", () => {
  it("draws a section on rows of its own, as the board does (#829)", () => {
    const [home, ...rest] = config.boards;
    const sections = home.layout.sections.map((row) => (row.widget === "favorites" ? { ...row, span: 8, area: "s" } : { ...row, span: 8 }));
    mount(undefined, undefined, [{ ...home, layout: { sections, areas: [{ id: "s", title: "Yours" }] } }, ...rest]);
    expect(blocks().map((id) => document.querySelector<HTMLElement>(`[data-block="${id}"]`)!.style.gridColumn)).toEqual(["span 8 / span 8", "1 / span 8", "1 / span 8", "span 8 / span 8"]);
    // Under its title, once.
    const titles = [...document.querySelectorAll("[data-block-area]")];
    expect(titles.map((t) => t.textContent)).toEqual(["Yours"]);
    expect(titles[0].nextElementSibling?.getAttribute("data-block")).toBe("favorites");
  });

  // greeting [favorites apps] notes, or with others of them in the section.
  const inSection = (its = ["favorites", "apps"], collapsed?: true) => {
    const [home, ...rest] = config.boards;
    const sections = home.layout.sections.map((row) => (its.includes(row.widget) ? { ...row, area: "s" } : row));
    return [{ ...home, layout: { sections, areas: [{ id: "s", title: "Yours", ...(collapsed ? { collapsed } : {}) }] } }, ...rest];
  };
  const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-row="${id}"]`)!;
  const heading = () => document.querySelector<HTMLElement>('[data-section="s"]')!;
  // The rows on show in their order, those in the section after its title.
  const list = () =>
    [...document.querySelectorAll<HTMLElement>("[data-section], [data-row]")].map((e) => e.dataset.section ?? e.dataset.row!).filter((id) => id === "s" || blocks().includes(id)).join(" ");
  const inYours = () => blocks().filter((id) => / · in Yours/.test(rowOf(id!).textContent!));
  // A row held over the upper or the lower half of something: where the line
  // is. Let go of there, too, unless it's only a look.
  const hold = (id: string, over: () => HTMLElement, half: "top" | "bottom", drop = true) => {
    const at = (event: Event) => Object.defineProperty(event, "clientY", { value: half === "top" ? 10 : 30 });
    const row = rowOf(id);
    fireEvent.mouseDown(row.querySelector('[title="Drag to reorder"]')!);
    fireEvent.dragStart(row);
    fireEvent(over(), at(createEvent.dragOver(over())));
    const line = [...document.querySelectorAll<HTMLElement>("[data-section], [data-row], [data-drop-end]")].flatMap((e) => {
      const name = e.dataset.section ? "the title" : (e.dataset.row ?? "the end");
      return e.className.includes("border-b-violet") ? [`under ${name}`] : e.className.includes("border-t-violet") ? [`over ${name}`] : [];
    });
    if (drop) fireEvent(over(), at(createEvent.drop(over())));
    fireEvent.dragEnd(row);
    return line;
  };

  // #1321: the line was drawn wherever the pointer was, and the row landed
  // past the section, or went back to where it was. Then (#1313) a row held
  // over a section had its line in it, and landed over it.
  it("draws a dragged row's line where it will land, in a section or out of it, and puts it there", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 0, height: 40 } as DOMRect);
    const from = (id: string, over: () => HTMLElement, half: "top" | "bottom") => {
      const { unmount } = mount(undefined, undefined, inSection());
      const line = hold(id, over, half);
      const now = [...line, list(), inYours().join(" ")];
      unmount();
      return now;
    };
    expect(from("greeting", () => rowOf("favorites"), "top")).toEqual(["over favorites", "s greeting favorites apps notes", "greeting favorites apps"]);
    expect(from("greeting", () => rowOf("apps"), "bottom")).toEqual(["under apps", "s favorites apps greeting notes", "favorites apps greeting"]);
    expect(from("notes", () => rowOf("apps"), "top")).toEqual(["over apps", "greeting s favorites notes apps", "favorites notes apps"]);
    // Out of it.
    expect(from("favorites", () => rowOf("greeting"), "bottom")).toEqual(["under greeting", "greeting favorites s apps notes", "apps"]);
    expect(from("apps", () => rowOf("notes"), "top")).toEqual(["over notes", "greeting s favorites apps notes", "favorites"]);
    // Over its title: before it, or first in it.
    expect(from("notes", heading, "top")).toEqual(["over the title", "greeting notes s favorites apps", "favorites apps"]);
    expect(from("notes", heading, "bottom")).toEqual(["over favorites", "greeting s notes favorites apps", "notes favorites apps"]);
    // Where it is, there's no line, and nothing happens.
    for (const [over, half] of [[() => rowOf("favorites"), "bottom"], [() => rowOf("apps"), "top"]] as const) expect(from("apps", over, half)).toEqual(["greeting s favorites apps notes", "favorites apps"]);
    expect(from("greeting", heading, "top")).toEqual(["greeting s favorites apps notes", "favorites apps"]);
  });

  // On a phone every row was in as far, with the grip's room and no grip, so
  // one after a section looked part of it.
  it("lets a long name wrap on a narrow screen at large text", () => {
    mount();
    expect(rowOf("notes").querySelector("[data-row-open]")!.className).not.toContain("truncate");
  });

  it("has a section's rows in under its title at every width, and no others", () => {
    mount(undefined, undefined, inSection());
    const classes = (id: string) => rowOf(id).className.split(/\s+/);
    expect(blocks().filter((id) => classes(id!).includes("ml-6"))).toEqual(["favorites", "apps"]);
    for (const id of rows()) expect(rowOf(id!).firstElementChild!.className.split(/\s+/)).toContain("max-sm:hidden");
  });

  // A section's rows are in from the edge, where the grips of the others are:
  // held straight down over one from there, the pointer was on nothing.
  it("takes a row let go of beside one of a section's, and has no line where none would land", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 0, height: 40 } as DOMRect);
    mount(undefined, undefined, inSection());
    expect(hold("greeting", () => rowOf("apps").parentElement!, "bottom", false)).toEqual(["under apps"]);
    const onNone = () => screen.getByRole("heading", { name: "On no board" });
    const row = rowOf("greeting");
    fireEvent.mouseDown(row.querySelector('[title="Drag to reorder"]')!);
    fireEvent.dragStart(row);
    fireEvent.dragOver(rowOf("notes"));
    expect(rowOf("notes").className).toContain("violet");
    fireEvent.dragOver(onNone());
    expect(rowOf("notes").className).not.toContain("violet");
    fireEvent.drop(onNone());
    fireEvent.dragEnd(row);
    expect(list()).toBe("greeting s favorites apps notes");
    hold("greeting", () => rowOf("apps").parentElement!, "bottom");
    expect(list()).toBe("s favorites apps greeting notes");
  });

  it("has somewhere to let go of a row after a section that's last", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 0, height: 40 } as DOMRect);
    mount(undefined, undefined, inSection(["apps", "notes"]));
    const end = () => document.querySelector<HTMLElement>("[data-drop-end]")!;
    expect(end()).toBeNull();
    expect(hold("apps", end, "top")).toEqual(["over the end"]);
    expect([list(), inYours(), end()]).toEqual(["greeting favorites s notes apps", ["notes"], null]);
  });

  it("says a section went with its last widget, and has it back", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 0, height: 40 } as DOMRect);
    const user = userEvent.setup();
    mount(undefined, undefined, inSection(["apps"]));
    expect(hold("apps", () => rowOf("greeting"), "top")).toEqual(["over greeting"]);
    expect(list()).toBe("apps greeting favorites notes");
    screen.getByText("“Yours” had no other widget, and is gone");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect([list(), inYours()]).toEqual(["greeting favorites s apps notes", ["apps"]]);
  });

  it("moves a row by its menu through the same places, and keeps the keyboard on it", async () => {
    const user = userEvent.setup();
    mount(undefined, undefined, inSection());
    const press = async (name: string) => {
      screen.getByRole("button", { name: "More for Greeting" }).focus();
      await user.keyboard("{Enter}");
      const item = screen.getByRole("menuitem", { name });
      item.focus();
      await user.keyboard("{Enter}");
      return [list(), inYours().includes("greeting"), document.activeElement?.getAttribute("aria-label")];
    };
    expect(await press("Move down")).toEqual(["s greeting favorites apps notes", true, "More for Greeting"]);
    expect(await press("Move down")).toEqual(["s favorites greeting apps notes", true, "More for Greeting"]);
    expect(await press("Move to section end")).toEqual(["s favorites apps greeting notes", true, "More for Greeting"]);
    expect(await press("Move down")).toEqual(["s favorites apps greeting notes", false, "More for Greeting"]);
    expect(await press("Move up")).toEqual(["s favorites apps greeting notes", true, "More for Greeting"]);
  });

  it("moves a section's only card out by its menu, and the section goes with it", async () => {
    const user = userEvent.setup();
    mount(undefined, undefined, inSection(["apps"]));
    const press = async (name: string) => {
      await user.click(screen.getByRole("button", { name: "More for Applications" }));
      const item = screen.getByRole<HTMLButtonElement>("menuitem", { name });
      if (item.disabled) await user.keyboard("{Escape}");
      else await user.click(item);
      return item.disabled;
    };
    for (const way of ["Move up", "Move down"]) {
      expect([await press("Move to section top"), await press("Move to section end")]).toEqual([true, true]);
      expect(await press(way)).toBe(false);
      expect(list()).toBe("greeting favorites apps notes");
      screen.getByText("“Yours” had no other widget, and is gone");
      await user.click(screen.getByRole("button", { name: "Undo" }));
      expect(list()).toBe("greeting favorites s apps notes");
    }
  });

  it("says a section went with its only card switched off, and has both back", async () => {
    const user = userEvent.setup();
    mount(undefined, undefined, inSection(["apps"], true));
    const shown = () => screen.getByRole<HTMLInputElement>("switch", { name: "Show Applications on the Home board" });
    await user.click(shown());
    expect(list()).toBe("greeting favorites notes");
    screen.getByText("“Yours” had no other widget, and is gone");
    // Another since stays where it was put.
    await user.click(screen.getByRole("button", { name: "More for Notes" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to top" }));
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect([list(), shown().checked]).toEqual(["notes greeting favorites s apps", true]);
    screen.getByText("Starts closed");
    // With another in it, there's nothing to say.
    cleanup();
    mount(undefined, undefined, inSection());
    await user.click(shown());
    expect(list()).toBe("greeting s favorites notes");
    expect(screen.queryByText(/is gone/)).toBeNull();
  });

  it("asks before removing a section's only widget with the section named, and says it went", async () => {
    const user = userEvent.setup();
    respond = (_url, method) => (method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({ ok: true }));
    mount(undefined, undefined, inSection(["apps"]));
    await user.click(screen.getByRole("button", { name: "More for Applications" }));
    await user.click(screen.getByRole("menuitem", { name: "Remove widget" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Remove Applications?" });
    expect(dialog.textContent).toContain("So does the section “Yours”, which has no other widget.");
    await user.click(within(dialog).getByRole("button", { name: "Remove widget" }));
    await screen.findByText("Removed Applications. “Yours” had no other widget, and is gone");
    expect(list()).toBe("greeting favorites notes");
  });

  // Both put the row's switch or menu in the page anew, or took it away, and
  // the keyboard was nowhere.
  it("keeps the keyboard on a widget's switch wherever its row goes, and in its editor", async () => {
    const user = userEvent.setup();
    mount();
    const on = () => document.activeElement?.getAttribute("aria-label");
    screen.getByRole("switch", { name: "Show Favorites on the Home board" }).focus();
    for (const now of [["greeting", "apps", "notes"], ["greeting", "favorites", "apps", "notes"]]) {
      await user.keyboard(" ");
      expect([blocks().toSorted(), on()]).toEqual([now.toSorted(), "Show Favorites on the Home board"]);
    }
    await user.click(rowOf("favorites").querySelector("[data-row-open]")!);
    await user.click(screen.getByRole("tab", { name: /^Placement/ }));
    screen.getByRole("switch", { name: "Shown on the Home board" }).focus();
    await user.keyboard(" ");
    expect([blocks(), on()]).toEqual([["greeting", "apps", "notes"], "Shown on the Home board"]);
  });

  it("leaves the keyboard on the row after a widget that's removed, or the one before", async () => {
    const user = userEvent.setup();
    respond = (_url, method) => (method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({ ok: true }));
    mount();
    const remove = async (name: string, id: string) => {
      screen.getByRole("button", { name: `More for ${name}` }).focus();
      await user.keyboard("{Enter}");
      screen.getByRole("menuitem", { name: "Remove widget" }).focus();
      await user.keyboard("{Enter}");
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove widget" }).focus();
      await user.keyboard("{Enter}");
      await waitFor(() => expect(rows()).not.toContain(id));
      return document.activeElement;
    };
    expect(await remove("Favorites", "favorites")).toBe(rowOf("apps").querySelector("[data-row-open]"));
    const [before, last] = rows().slice(-2);
    const name = rowOf(last!).querySelector("[data-row-open]")!.textContent!;
    expect(await remove(name, last!)).toBe(rowOf(before!).querySelector("[data-row-open]"));
    // All those on no board, and the press that did it.
    screen.getByRole("button", { name: /^Remove all/ }).focus();
    await user.keyboard("{Enter}");
    within(await screen.findByRole("alertdialog")).getByRole("button", { name: /^Remove \d+ widgets/ }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(rows()).toEqual(["greeting", "apps", "notes"]));
    await waitFor(() => expect(document.activeElement).toBe(rowOf("notes").querySelector("[data-row-open]")));
  });

  // Undo was some 85 Tabs away, and gone in eight seconds.
  it("undoes with Ctrl+Z what a message offers to, but not from a field", async () => {
    const user = userEvent.setup();
    mount(undefined, undefined, inSection());
    const ungroup = async () => {
      await user.click(screen.getByRole("button", { name: "More for the section Yours" }));
      await user.click(screen.getByRole("menuitem", { name: "Ungroup" }));
    };
    await user.keyboard("{Control>}z{/Control}");
    await ungroup();
    expect(list()).toBe("greeting favorites apps notes");
    await user.keyboard("{Control>}z{/Control}");
    expect(list()).toBe("greeting s favorites apps notes");
    expect(document.activeElement).toBe(rowOf("favorites").querySelector("[data-row-open]"));
    expect(screen.queryByText(/^Ungrouped/)).toBeNull();
    screen.getByText("“Yours” is back");
    await ungroup();
    await user.click(screen.getByRole("button", { name: "Board settings" }));
    await user.click(screen.getByRole("textbox", { name: "Name" }));
    await user.keyboard("{Control>}z{/Control}");
    expect(list()).toBe("greeting favorites apps notes");
  });

  it("scrolls to a section an Undo brings back out of sight", async () => {
    const user = userEvent.setup();
    const scrolled: Element[] = [];
    HTMLElement.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    mount(undefined, undefined, inSection());
    await user.click(screen.getByRole("button", { name: "More for the section Yours" }));
    await user.click(screen.getByRole("menuitem", { name: "Ungroup" }));
    scrolled.length = 0;
    await user.click(screen.getByRole("button", { name: "Undo" }));
    const menu = screen.getByRole("button", { name: "More for the section Yours" });
    expect([document.activeElement, ...new Set(scrolled)]).toEqual([menu, menu]);
  });

  // #1325: "Move to top" went to the top of the section, and nothing said
  // which start closed.
  it("says a move is within a section, and that a section starts closed", async () => {
    const user = userEvent.setup();
    const [home, ...rest] = config.boards;
    const sections = home.layout.sections.map((row) => (["favorites", "apps"].includes(row.widget) ? { ...row, area: "s" } : row));
    mount(undefined, undefined, [{ ...home, layout: { sections, areas: [{ id: "s", title: "Yours", collapsed: true }] } }, ...rest]);
    expect(document.querySelector("[data-block-area]")!.textContent).toBe("Yours · starts closed");
    expect(screen.getAllByText("Starts closed")).toHaveLength(1);
    expect(screen.getAllByText(/ · in Yours\b/)).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "More for Applications" }));
    expect(screen.queryByRole("menuitem", { name: "Move to top" })).toBeNull();
    await user.click(screen.getByRole("menuitem", { name: "Move to section top" }));
    expect(blocks()).toEqual(["greeting", "apps", "favorites", "notes"]);
    await user.click(screen.getByRole("button", { name: "More for Applications" }));
    expect(screen.getByRole("menuitem", { name: "Move to section end" })).toBeTruthy();
  });

  // #1313: the page said which section a widget is in, and couldn't change it.
  it("puts a widget in a section, new or not, and out again, and sends the sections with it", async () => {
    const user = userEvent.setup();
    // Only as far as that takes: in the middle of the screen, the open settings
    // leapt with it.
    const scrolled: unknown[] = [];
    HTMLElement.prototype.scrollIntoView = function (this: Element, how) {
      scrolled.push(this, (how as ScrollIntoViewOptions).block);
    };
    mount();
    const layout = () => (to("/api/boards").at(-1)?.body as { upsert?: { layout?: { sections: { widget: string; area?: string }[]; areas?: unknown } }[] })?.upsert?.[0]?.layout;
    const placement = async (name: string) => {
      // The last, after the picture's.
      await user.click(screen.getAllByRole("button", { name: `Edit ${name}` }).at(-1)!);
      await user.click(screen.getByRole("tab", { name: /^Placement/ }));
      return screen.getByRole<HTMLSelectElement>("combobox", { name: "Section" });
    };
    const close = () => user.click(screen.getAllByRole("button", { name: "Close" })[0]);
    let choice = await placement("Applications");
    // One not named yet is called New section too, so making one isn't.
    expect([...choice.options].map((o) => o.textContent)).toEqual(["None", "Make a new section"]);
    await user.selectOptions(choice, "Make a new section");
    screen.getByRole("tab", { name: /^Placement\s*.*, in New section/ });
    expect([...choice.options].map((o) => o.textContent)).toEqual(["None", "New section", "Make a new section"]);
    // Its title is ready to type over, and in sight.
    expect(document.activeElement).toBe(screen.getAllByRole("textbox", { name: "Section title" }).at(-1));
    expect(scrolled).toEqual([document.activeElement, "nearest"]);
    await user.keyboard("Media");
    await waitFor(() => expect(layout()?.areas).toEqual([{ id: expect.stringMatching(/^s-/), title: "Media" }]), { timeout: 4000 });
    const { id } = (layout()!.areas as { id: string }[])[0];
    expect(layout()!.sections.find((r) => r.widget === "apps")?.area).toBe(id);
    await close();
    // Another joins it, after what it has.
    choice = await placement("Favorites");
    await user.selectOptions(choice, "Media");
    expect(blocks()).toEqual(["greeting", "apps", "favorites", "notes"]);
    // Out again, both of them, and it's gone.
    await user.selectOptions(choice, "None");
    await close();
    await user.selectOptions(await placement("Applications"), "None");
    await waitFor(() => expect(layout()?.areas).toBeNull(), { timeout: 4000 });
    expect(screen.queryByRole("textbox", { name: "Section title" })).toBeNull();
  }, 20_000);

  // It waited for the field to be left: Save now stayed gray, and a page left
  // before that lost it.
  it("keeps a section's title as it's typed, and has it back on Escape or once it's emptied", async () => {
    const user = userEvent.setup();
    mount(undefined, undefined, inSection());
    const title = screen.getByRole<HTMLInputElement>("textbox", { name: "Section title" });
    const sentTitle = () => (to("/api/boards").at(-1)?.body as { upsert: { layout: { areas: { title: string }[] } }[] } | undefined)?.upsert[0].layout.areas[0].title;
    // A space at its end is typed on after, and not kept.
    await user.type(title, " own ");
    expect([title.value, document.activeElement]).toEqual(["Yours own ", title]);
    screen.getAllByText(/ · in Yours own$/);
    await waitFor(() => expect(sentTitle()).toBe("Yours own"), { timeout: 4000 });
    await user.keyboard("{Escape}");
    expect(title.value).toBe("Yours");
    await waitFor(() => expect(sentTitle()).toBe("Yours"), { timeout: 4000 });
    // Letter by letter to nothing, it isn't left as its first letter.
    await user.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}");
    expect(title.value).toBe("");
    screen.getAllByText(/ · in Y$/);
    await user.tab();
    expect(title.value).toBe("Yours");
    screen.getAllByText(/ · in Yours$/);
    // Enter keeps it: Escape then has nothing to take back.
    await user.type(title, "!{Enter}{Escape}");
    expect(title.value).toBe("Yours!");
  }, 20_000);

  it("draws a section's title as a field", () => {
    mount(undefined, undefined, inSection());
    const classes = screen.getByRole("textbox", { name: "Section title" }).className.split(/\s+/);
    for (const c of controlClasses.split(/\s+/).filter((c) => /^(border|bg|hover:border)/.test(c))) expect(classes).toContain(c);
  });

  it("names a section over its widgets, moves it whole, and has it start closed or taken apart", async () => {
    const user = userEvent.setup();
    const [home, ...rest] = config.boards;
    const sections = home.layout.sections.map((row) => (["favorites", "apps"].includes(row.widget) ? { ...row, area: "s" } : row));
    mount(undefined, undefined, [{ ...home, layout: { sections, areas: [{ id: "s", title: "Yours" }] } }, ...rest]);
    const title = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Section title" });
    const press = async (name: string) => {
      await user.click(screen.getByRole("button", { name: /^More for the section / }));
      await user.click(screen.getByRole("menuitem", { name }));
    };
    // One emptied is what it was.
    await user.clear(title());
    await user.tab();
    expect(title().value).toBe("Yours");
    await user.clear(title());
    await user.type(title(), "Mine{Enter}");
    expect(screen.getAllByText(/in Mine/).length).toBeGreaterThan(1);
    await press("Move down");
    expect(blocks()).toEqual(["greeting", "notes", "favorites", "apps"]);
    await user.click(screen.getByRole("button", { name: "More for the section Mine" }));
    expect(screen.getByRole("menuitem", { name: "Move down" })).toHaveProperty("disabled", true);
    await user.keyboard("{Escape}");
    await press("Start closed");
    screen.getByText("Starts closed");
    await waitFor(() => expect((to("/api/boards").at(-1)?.body as { upsert: { layout: { areas: unknown } }[] }).upsert[0].layout.areas).toEqual([{ id: "s", title: "Mine", collapsed: true }]), { timeout: 4000 });
    await press("Ungroup");
    expect(screen.queryByRole("textbox", { name: "Section title" })).toBeNull();
    expect(blocks()).toEqual(["greeting", "notes", "favorites", "apps"]);
    // Its menu went with it, and the keyboard is on what was under it.
    expect(document.activeElement).toBe(document.querySelector('[data-row="favorites"] [data-row-open]'));
    screen.getByText("Ungrouped “Mine”");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect([title().value, blocks()]).toEqual(["Mine", ["greeting", "notes", "favorites", "apps"]]);
    screen.getByText("Starts closed");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "More for the section Mine" }));
  }, 20_000);

  it("lists the board's widgets in page order, then the ones it doesn't show", () => {
    mount();
    expect(screen.getAllByRole("tab").map((t) => [t.textContent, t.getAttribute("aria-selected")])).toEqual([
      ["Home", "true"],
      ["Media", "false"],
    ]);
    // A finger's size on a phone (#1074).
    expect(screen.getAllByRole("tab").every((t) => t.className.includes("min-h-11"))).toBe(true);
    expect(rows().slice(0, 4)).toEqual(["greeting", "favorites", "apps", "notes"]);
    // The picture of the layout holds what is shown, each at its width.
    expect(blocks()).toEqual(["greeting", "favorites", "apps", "notes"]);
    expect(document.querySelector<HTMLElement>('[data-block="greeting"]')!.style.gridColumn).toBe("span 16 / span 16");
    // Everything else the site has waits below, off this board.
    const list = screen.getByRole("region", { name: "Widgets" });
    expect(within(list).getAllByRole("heading").map((h) => h.textContent)).toEqual(["On no board"]);
    expect(rows()).toContain("clock");
    expect((screen.getByRole("switch", { name: "Show Clock on the Home board" }) as HTMLInputElement).checked).toBe(false);
    // The page that opens the board in the layout editor.
    expect(screen.getByRole("link", { name: "Arrange on the board" }).getAttribute("href")).toBe("/?edit=1");
    // A public board opens on a wall tablet too (#548).
    expect(screen.getByRole("link", { name: "Open as a kiosk" }).getAttribute("href")).toBe("/?kiosk");
  });

  it("shows another board's own arrangement", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("tab", { name: "Media" }));
    expect(blocks()).toEqual(["apps"]);
    expect(rows()[0]).toBe("apps");
    expect(screen.getByRole("link", { name: "Arrange on the board" }).getAttribute("href")).toBe("/b/media?edit=1");
    // A widget on another board says so.
    expect(document.querySelector('[data-row="apps"]')!.textContent).toContain("Nothing to show yet · half width · also on Home");
    expect(document.querySelector('[data-row="favorites"]')!.textContent).toContain("On Home");
    const order = [...document.querySelectorAll("[data-row], h2")].map((e) => e.getAttribute("data-row") ?? e.textContent);
    expect(order.indexOf("Not on this board")).toBeLessThan(order.indexOf("favorites"));
    expect(order.indexOf("favorites")).toBeLessThan(order.indexOf("On no board"));
    expect(order.indexOf("On no board")).toBeLessThan(order.indexOf("clock"));
  });

  // #1294: a board deleted without its cards left each to be removed on its own.
  it("removes every widget on no board at once, and none put on one meanwhile", async () => {
    const user = userEvent.setup();
    mount();
    const spare = rows().slice(4);
    expect(spare.length).toBeGreaterThan(2);
    respond = (url, method) => (method === "DELETE" && url.includes(`/${spare[0]}?`) ? Response.json({ error: "It's on another board too" }, { status: 409 }) : new Response(null, { status: 204 }));
    await user.click(screen.getByRole("button", { name: `Remove all ${spare.length}` }));
    const dialog = await screen.findByRole("alertdialog", { name: `Remove the ${spare.length} widgets on no board?` });
    expect(dialog.textContent).toMatch(/Clock.*Their settings and content go with them\./);
    await user.click(within(dialog).getByRole("button", { name: `Remove ${spare.length} widgets` }));
    await waitFor(() => expect(rows()).toEqual(["greeting", "favorites", "apps", "notes", spare[0]]));
    expect(sent.filter((s) => s.method === "DELETE").map((s) => s.url.replace(/&undo=[\d-]+$/, ""))).toEqual(spare.map((id) => `/api/widgets/${id}?onlyOn=`));
    expect(screen.getByText(new RegExp(`Removed ${spare.length - 1}, and 1 stayed: It's on another board too`))).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Remove all/ })).toBeNull();
  });

  // #1527: it had no Undo, and removing one on boards has more to put back.
  it("puts back all it removed, each where it was, by Undo or Ctrl+Z", async () => {
    const user = userEvent.setup();
    const boards = inSection(["favorites"]);
    boards[0].layout.sections.push({ widget: "clock", span: 12, hidden: true });
    mount(undefined, undefined, boards);
    respond = (url, method) => (method === "DELETE" ? new Response(null, { status: 204 }) : url === "/api/widgets/restore" ? Response.json({ widgets: config.widgets, boards }) : Response.json({ ok: true }));
    const before = rows();
    await user.click(screen.getByRole("button", { name: /^Remove all/ }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: /^Remove \d+ widgets/ }));
    await screen.findByText(/^Removed \d+ widgets/);
    expect(rows()).toEqual(["greeting", "favorites", "apps", "notes"]);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByText(/^The \d+ widgets are back/);
    expect(rows()).toEqual(before);
    // The one its removals were named by.
    const names = new Set(sent.filter((s) => s.method === "DELETE").map((s) => new URL(s.url, "http://x").searchParams.get("undo")));
    expect(to("/api/widgets/restore", "POST").map((s) => s.body)).toEqual([{ undo: [...names][0] }]);
    expect(names.size).toBe(1);

    // One on a board, and the only one in its section.
    await user.click(screen.getByRole("button", { name: "More for Favorites" }));
    await user.click(screen.getByRole("menuitem", { name: "Remove widget" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove widget" }));
    await screen.findByText(/^Removed Favorites/);
    expect(list()).toBe("greeting apps notes");
    await user.keyboard("{Control>}z{/Control}");
    await screen.findByText(/^Favorites is back/);
    expect(list()).toBe("greeting s favorites apps notes");
    // The server has them: nothing sends the boards again.
    expect(to("/api/boards")).toHaveLength(0);
  });

  it("says why when they can't be put back", async () => {
    const user = userEvent.setup();
    mount();
    respond = (_url, method) => (method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({ error: "They were removed too long ago" }, { status: 404 }));
    await user.click(screen.getByRole("button", { name: /^Remove all/ }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: /^Remove \d+ widgets/ }));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await screen.findByText(/^The \d+ widgets couldn't be put back: They were removed too long ago/);
    expect(rows()).toEqual(["greeting", "favorites", "apps", "notes"]);
  });

  // #1477: only the menu said it.
  it("says on its tab that a board is empty, or only admins see it", () => {
    const [home] = config.boards;
    const clock = { sections: [{ widget: "clock", span: 8, hidden: false }] };
    mount(undefined, undefined, [{ ...home, layout: clock }, { ...home, id: "lab", name: "Lab", layout: { sections: [] } }, { ...home, id: "ops", name: "Ops", visibility: "private", layout: clock }], undefined, { everyone: [], members: [], groups: {} });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Home", "Lab, Empty", "Ops, Only admins"]);
  });

  it("starts on the board the address names, or the first that shows a linked widget", () => {
    const { unmount } = mount(undefined, "media");
    expect(screen.getByRole("tab", { name: "Media" }).getAttribute("aria-selected")).toBe("true");
    unmount();
    mount("notes");
    expect(screen.getByRole("tab", { name: "Home" }).getAttribute("aria-selected")).toBe("true");
    expect(editorOf("Edit Notes")).toBeTruthy();
  });
});

describe("Boards & widgets: a widget's editor (#588)", () => {
  it("opens a row into the editor in the list, from the row or from the picture", async () => {
    const user = userEvent.setup();
    mount();
    // Its row's button; its block in the picture is named the same, and
    // opens the same editor.
    expect(screen.getAllByRole("button", { name: "Edit Notes" })).toHaveLength(2);
    await user.click(document.querySelector<HTMLElement>('[data-row="notes"] [data-row-open]')!);
    const editor = editorOf("Edit Notes");
    expect(screen.getByRole("region", { name: "Widgets" }).contains(editor)).toBe(true);
    expect(rows()).not.toContain("notes");
    expect(within(editor).getAllByRole("tab").map((t) => t.textContent)).toEqual(["SettingsWhat it shows", "LookAs themed", "PlacementA third width"]);
    expect(window.location.search).toBe("?edit=notes");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Edit Notes" })).toBeNull();
    // The picture opens the same editor.
    await user.click(document.querySelector<HTMLElement>('[data-block="apps"]')!);
    expect(editorOf("Edit Applications")).toBeTruthy();
  });

  it("says in the picture who a card is for, where its board is open to more", () => {
    const layout = { sections: [{ widget: "notes", span: 8 }, { widget: "clock", span: 8 }, { widget: "todo", span: 8 }] };
    const kept = configSchema.parse({
      widgets: [{ id: "notes", type: "notes", visibility: "admin" }, { id: "clock", type: "clock", visibility: "members" }, { id: "todo", type: "todo" }],
      boards: [
        { id: "home", name: "Home", layout },
        { id: "family", name: "Family", visibility: "private", audience: { members: true }, layout },
        { id: "mine", name: "Mine", visibility: "private", layout },
      ],
    });
    const said = (board: string) => {
      const { unmount } = mount(undefined, board, kept.boards, undefined, undefined, kept.widgets);
      const words = [...document.querySelectorAll("[data-block]")].map((b) => b.textContent);
      unmount();
      return words;
    };
    expect(said("home")).toEqual(["Edit Notes · for admins", "Edit Clock · for members", "Edit To-do list"]);
    expect(said("family")).toEqual(["Edit Notes · for admins", "Edit Clock", "Edit To-do list"]);
    expect(said("mine")).toEqual(["Edit Notes", "Edit Clock", "Edit To-do list"]);
  });

  it("stores the one widget, whole, as the panel beside a board does", async () => {
    const user = userEvent.setup();
    mount("notes");
    const editor = editorOf("Edit Notes");
    const title = within(editor).getByRole("textbox", { name: "Card title" });
    await user.clear(title);
    await user.type(title, "House rules");
    await waitFor(() => expect(to("/api/widgets/notes").at(-1)?.body).toEqual({ ...newInstance("notes", "notes"), title: "House rules" }), {
      timeout: 2000,
    });
    // Never the list: that was the save that raced the panel.
    expect(to("/api/widgets")).toHaveLength(0);
    // Its name follows, in the editor and in the picture.
    expect(editorOf("Edit House rules")).toBeTruthy();
    expect(document.querySelector('[data-block="notes"]')!.textContent).toBe("Edit House rules");
  });

  it("sends what the panel beside a board sends for the same edit", async () => {
    const user = userEvent.setup();
    const stock = config.widgets.find((w) => w.id === "notes")!;
    const edit = async (within_: HTMLElement) => {
      const title = await within(within_).findByRole("textbox", { name: "Card title" });
      await user.clear(title);
      await user.type(title, "House rules");
      await user.type(within(within_).getByRole("textbox", { name: "Note (markdown)" }), "- Bay 3 is ours.");
      await waitFor(() => expect(to("/api/widgets/notes").at(-1)?.body).toMatchObject({ content: "- Bay 3 is ours." }), { timeout: 3000 });
      return to("/api/widgets/notes").at(-1)!.body;
    };
    // The panel loads the widget itself.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        if (method === "GET") return Response.json({ widget: stock, groups: [], tags: [], integrations: [], boards: ["Home"] });
        sent.push({ url, method, body: JSON.parse(String(init?.body ?? "{}")) });
        return Response.json({ ok: true });
      })
    );
    const panel = render(
      <ConfirmProvider>
        <WidgetPanel id="notes" label="Notes" onClose={() => {}} onSaved={() => {}} onRemoved={() => {}} />
      </ConfirmProvider>
    );
    const fromPanel = await edit(panel.container);
    panel.unmount();
    sent = [];
    const page = mount("notes");
    const fromPage = await edit(editorOf("Edit Notes"));
    expect(fromPage).toEqual(fromPanel);
    expect(fromPage).toEqual({ ...stock, title: "House rules", content: "- Bay 3 is ours." });
    page.unmount();
  });

  // #1173: an integration tile's editor showed "I", for Integration.
  const editTile = (tile: object, span: number) => {
    const withTile = configSchema.parse({
      integrations: [{ id: "sonarr", type: "sonarr", url: "http://sonarr.lan" }],
      widgets: [{ id: "tile", type: "integration", integration: "sonarr", ...tile }],
      boards: [{ id: "home", name: "Home", layout: { sections: [{ widget: "tile", span }] } }],
    });
    window.history.replaceState(null, "", "/admin/boards?edit=tile");
    render(
      <AdminShell
        initial={{
          apps: [],
          bookmarks: [],
          settings: withTile.settings,
          widgets: withTile.widgets,
          boards: withTile.boards,
          groups: [],
          integrations: withTile.integrations,
          themes: [],
          twoFactorEnabled: false,
        }}
        account={{ id: "admin", name: "Admin" }}
      >
        <BoardsPage edit="tile" />
      </AdminShell>
    );
    return editorOf("Edit Sonarr");
  };
  it("heads an integration tile's editor with its service's icon", () => {
    const editor = editTile({}, 8);
    expect(editor.querySelector("[data-icon]")?.getAttribute("data-icon")).toBe("sonarr");
    // Its line under the name wraps on a phone, where it stopped mid-list.
    expect(within(editor).getByText("Integration · for admins · a third width").className).toContain("max-sm:line-clamp-3");
  });

  // #1232: a tile is a quarter of the board wide as it's added, so one set to
  // be a list went on being its tile.
  it("offers a card too narrow for its list the width it needs", async () => {
    const user = userEvent.setup();
    const editor = editTile({ view: "list" }, 6);
    expect(within(editor).getByText("Integration · too narrow for its list · for admins · a quarter width")).toBeTruthy();
    expect(editor.textContent).toContain("On Home it's too narrow for a list, so it shows its tile there, and the list on a phone.");
    await user.click(within(editor).getByRole("button", { name: "Make it a third wide" }));
    expect(within(editor).getByText("Integration · list · for admins · a third width")).toBeTruthy();
    expect(editor.textContent).not.toContain("too narrow");
  });

  it("says where a widget with nothing of its own is set up", () => {
    mount("status");
    const editor = editorOf("Edit Status");
    expect(within(editor).getByRole("link", { name: "Monitors" }).getAttribute("href")).toBe("/admin/checks");
  });
});

describe("Boards & widgets: what a board shows (#588)", () => {
  it("takes a widget off the board and puts it back with its switch", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("switch", { name: "Show Notes on the Home board" }));
    expect(blocks()).toEqual(["greeting", "favorites", "apps"]);
    await waitFor(() => expect(savedRows("home")).toBeTruthy(), { timeout: 2000 });
    expect(savedRows("home")!.find((r) => r.widget === "notes")?.hidden).toBe(true);
    // One the board never placed joins the end.
    await user.click(screen.getByRole("switch", { name: "Show Clock on the Home board" }));
    expect(blocks()).toEqual(["greeting", "favorites", "apps", "clock"]);
    // Only the boards are saved for it: the widget itself didn't change.
    expect(sent.filter((s) => s.url.startsWith("/api/widgets"))).toHaveLength(0);
  });

  it("sets a widget's width from its Placement, and the picture follows", async () => {
    const user = userEvent.setup();
    mount("apps");
    const editor = editorOf("Edit Applications");
    await user.click(within(editor).getByRole("tab", { name: /^Placement/ }));
    await user.click(within(editor).getByRole("button", { name: "Half" }));
    expect(within(editor).getByRole("button", { name: "Half" }).getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector<HTMLElement>('[data-block="apps"]')!.style.gridColumn).toBe("span 12 / span 12");
    await waitFor(() => expect(savedRows("home")?.find((r) => r.widget === "apps")?.span).toBe(12), { timeout: 2000 });
    // With what it was changed from, for a change made on the board itself
    // since to stay (#1314).
    const [home] = (to("/api/boards").at(-1)!.body as { upsert: { layout: { was: unknown } }[] }).upsert;
    expect(home.layout.was).toEqual([config.boards[0].layout]);
    // The other board's own width for it stays.
    expect(savedRows("media")).toBeUndefined();
  });

  // #1374: both changes were stored, and the page went on showing its own.
  it("shows what was changed elsewhere once it saves", async () => {
    const user = userEvent.setup();
    const [home, media] = config.boards;
    respond = (url) => {
      if (url !== "/api/boards") return Response.json({ ok: true });
      const mine = savedRows("home")!;
      return Response.json([
        // Notes made wider there with a card made before them, and the other
        // board named; one made there.
        { ...home, layout: { sections: mine.flatMap((r) => (r.widget === "notes" ? [{ widget: "made-1", span: 8, hidden: false }, { ...r, span: 24 }] : [r])) } },
        { ...media, name: "Films" },
        { id: "lab", name: "Lab", visibility: "private", layout: { sections: [] } },
      ]);
    };
    read = (url) => (url === "/api/widgets/made-1" ? { widget: { ...newInstance("notes", "made-1"), title: "Made there" } } : {});
    mount();
    const width = (id: string) => document.querySelector<HTMLElement>(`[data-block="${id}"]`)!.style.gridColumn;
    expect(width("notes")).toBe("span 8 / span 8");
    await user.click(screen.getByRole("switch", { name: "Show Favorites on the Home board" }));
    await waitFor(() => expect(width("notes")).toBe("span 24 / span 24"), { timeout: 2000 });
    expect(blocks()).not.toContain("favorites");
    await waitFor(() => expect(blocks()).toEqual(["greeting", "apps", "made-1", "notes"]));
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(expect.arrayContaining(["Films", "Lab"]));
    // And it's no change of this page's to send.
    await new Promise((r) => setTimeout(r, 900));
    expect(to("/api/boards")).toHaveLength(1);
  });

  // #831: its look is the widget's own, on every board; its heading is this
  // board's to hide.
  it("sets a widget's look, and hides its heading on this board", async () => {
    const user = userEvent.setup();
    mount("apps");
    const editor = editorOf("Edit Applications");
    await user.click(within(editor).getByRole("tab", { name: /^Look/ }));
    await user.click(within(within(editor).getByRole("group", { name: "Accent" })).getByRole("button", { name: "Rose" }));
    expect(within(editor).getByRole("tab", { name: /^Look/ }).textContent).toContain("Rose");
    // And a card like it wears it (#1324), for the eye alone.
    const picture = within(editor).getByTestId("look-preview");
    expect(picture.getAttribute("aria-hidden")).toBe("true");
    expect(picture.hasAttribute("inert")).toBe(true);
    expect(picture.querySelector(".card-look.look-accent-rose .glass-card")).not.toBeNull();
    expect(picture.querySelector(".card-title")!.textContent).toBe("Applications");
    await waitFor(() => expect(to("/api/widgets/apps").at(-1)?.body).toMatchObject({ id: "apps", look: { accent: "rose" } }), { timeout: 2000 });
    expect(to("/api/boards")).toHaveLength(0);
    await user.click(within(within(editor).getByRole("group", { name: "Heading" })).getByRole("button", { name: "Hidden" }));
    await waitFor(() => expect(savedRows("home")?.find((r) => r.widget === "apps")).toMatchObject({ hideLabel: true }), { timeout: 2000 });
    expect(savedRows("media")).toBeUndefined();
    expect(picture.querySelector(".card-title")).toBeNull();
  });

  it("offers no hiding of a heading on a board the widget isn't on", async () => {
    const user = userEvent.setup();
    mount("calendar");
    const editor = screen.getByRole("region", { name: /^Edit / });
    await user.click(within(editor).getByRole("tab", { name: /^Look/ }));
    const heading = within(editor).getByRole("group", { name: "Heading" });
    expect(within(heading).getAllByRole("button").map((b) => b.textContent)).toEqual(["As themed", "Small", "Large"]);
  });

  it("moves a row from its menu, to the top and to the end", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "More for Notes" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to top" }));
    expect(blocks()).toEqual(["notes", "greeting", "favorites", "apps"]);
    await user.click(screen.getByRole("button", { name: "More for Notes" }));
    expect((screen.getByRole("menuitem", { name: "Move up" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("menuitem", { name: "Move to end" }));
    expect(blocks()).toEqual(["greeting", "favorites", "apps", "notes"]);
  });

  it("adds a widget at the end of the board and opens it", async () => {
    const user = userEvent.setup();
    const fresh = { ...newInstance("countdown", "countdown-ab12cd34") } as WidgetInstance;
    respond = (url, method) => (url === "/api/widgets" && method === "POST" ? Response.json(fresh, { status: 201 }) : Response.json({ ok: true }));
    mount();
    await user.click(screen.getByRole("button", { name: "Add widget" }));
    // Every kind, with what it shows.
    expect(screen.getByRole("menuitem", { name: /^Notes/ }).textContent).toContain("written in markdown");
    await user.click(screen.getByRole("menuitem", { name: /^Countdown/ }));
    await waitFor(() => expect(blocks().at(-1)).toBe("countdown-ab12cd34"));
    expect(to("/api/widgets", "POST")[0].body).toEqual({ type: "countdown" });
    expect(screen.getByRole("region", { name: /^Edit Countdown/ })).toBeTruthy();
    await waitFor(() => expect(savedRows("home")?.at(-1)).toEqual({ widget: "countdown-ab12cd34", span: 8, hidden: false }), { timeout: 2000 });
  });

  it("removes a widget from every board, after saying which", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "More for Applications" }));
    await user.click(screen.getByRole("menuitem", { name: "Remove widget" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("these boards: Home, Media");
    await user.click(within(dialog).getByRole("button", { name: "Remove widget" }));
    await waitFor(() => expect(sent.filter((s) => s.method === "DELETE" && s.url.startsWith("/api/widgets/apps?undo="))).toHaveLength(1));
    await waitFor(() => expect(rows()).not.toContain("apps"));
    expect(blocks()).toEqual(["greeting", "favorites", "notes"]);
    // The server took its rows; nothing sends them again.
    expect(to("/api/boards")).toHaveLength(0);
  });

  // #1159: "It isn't on any board right now… To take it off this board
  // only, switch off Shown."
  it("doesn't offer to switch off Shown for one on no board", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("switch", { name: "Show Notes on the Home board" }));
    await user.click(screen.getByRole("button", { name: "More for Notes" }));
    await user.click(screen.getByRole("menuitem", { name: "Remove widget" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("It isn't on any board right now. Its settings and content go with it.");
    expect(dialog.textContent).not.toContain("Shown");
  });
});

describe("Boards & widgets: the boards (#588)", () => {
  it("leaves an open editor before showing another board, saving what was typed", async () => {
    const user = userEvent.setup();
    mount("notes");
    const title = within(editorOf("Edit Notes")).getByRole("textbox", { name: "Card title" });
    await user.clear(title);
    await user.type(title, "Rules");
    await user.click(screen.getByRole("tab", { name: "Media" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Media" }).getAttribute("aria-selected")).toBe("true"));
    expect(to("/api/widgets/notes").at(-1)?.body).toMatchObject({ title: "Rules" });
    expect(screen.queryByRole("region", { name: /^Edit/ })).toBeNull();
  });

  it("stays on the board when a save fails and the admin keeps editing", async () => {
    const user = userEvent.setup();
    respond = (url) => (url === "/api/widgets/notes" ? Response.json({ error: "Nope" }, { status: 400 }) : Response.json({ ok: true }));
    mount("notes");
    const title = within(editorOf("Edit Notes")).getByRole("textbox", { name: "Card title" });
    await user.clear(title);
    await user.type(title, "Rules");
    await user.click(screen.getByRole("tab", { name: "Media" }));
    await user.click(await screen.findByRole("button", { name: "Keep editing" }));
    expect(screen.getByRole("tab", { name: "Home" }).getAttribute("aria-selected")).toBe("true");
    expect(editorOf("Edit Rules")).toBeTruthy();
  });

  it("says when a new board's name reaches its limit (#940)", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "New board" }));
    const field = screen.getByRole("textbox", { name: "New board's name" });
    // The status is there before it says anything, so its words are said
    // as they come, and it describes the field rather than naming it.
    const note = document.getElementById(field.getAttribute("aria-describedby")!)!;
    expect(note.getAttribute("role")).toBe("status");
    await user.type(field, "x".repeat(59));
    expect(note.textContent).toBe("");
    await user.type(field, "yz");
    expect((field as HTMLInputElement).value).toHaveLength(60);
    expect(note.textContent).toBe("It takes up to 60 characters.");
    expect(screen.getByRole("textbox", { name: "New board's name" })).toBe(field);
  });

  it("moves between the boards' tabs with the arrow keys, one Tab stop for them all (#1174)", async () => {
    const user = userEvent.setup();
    mount();
    const tab = (name: string) => screen.getByRole("tab", { name });
    expect(screen.getAllByRole("tab").map((t) => t.tabIndex)).toEqual([0, -1]);
    tab("Home").focus();
    await user.keyboard("{ArrowRight}");
    expect(tab("Media").getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab("Media"));
    await user.keyboard("{ArrowRight}");
    expect(tab("Home").getAttribute("aria-selected")).toBe("true");
  });

  it("makes a board from a template on the server, and opens it in the layout editor (#827)", async () => {
    const user = userEvent.setup();
    respond = (url, method) =>
      url === "/api/boards" && method === "POST"
        ? Response.json({ board: { id: "family", name: "Family", visibility: "public", layout: { sections: [{ widget: "clock-1", span: 8, hidden: false }] } }, widgets: [newInstance("clock", "clock-1")] }, { status: 201 })
        : Response.json({ ok: true });
    mount();
    await user.click(screen.getByRole("button", { name: "New board" }));
    // This board's own picture, which read as part of the template (#1527).
    const picture = () => screen.queryByRole("region", { name: "Layout preview" }) !== null;
    expect(picture()).toBe(true);
    await user.selectOptions(screen.getByRole("combobox", { name: "Start from" }), "Family");
    expect(picture()).toBe(false);
    // Named for it, until a name is typed.
    expect((screen.getByRole("textbox", { name: "New board's name" }) as HTMLInputElement).value).toBe("Family");
    // What it makes here, before it's made (#1294).
    const cards = within(screen.getByRole("list", { name: "The cards it makes" })).getAllByRole("listitem");
    expect(cards.map((c) => c.textContent)).toEqual(["Weather", "Calendar", "Clock", "Family notes", "Favorites", "Applications"]);
    expect(cards.slice(0, 2).map((c) => c.style.gridColumn)).toEqual(["span 8", "span 16"]);
    expect(screen.queryByRole("combobox", { name: "Who sees its tiles" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add board" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/b/family?edit=1"));
    expect(to("/api/boards", "POST").map((s) => s.body)).toEqual([{ name: "Family", template: "family" }]);
    expect(screen.getByRole("tab", { name: "Family" })).toBeTruthy();
    // What the server stored isn't sent back to it.
    await new Promise((r) => setTimeout(r, 800));
    expect(to("/api/boards")).toEqual([]);
  });

  // "Weather" and "Weather 2", and a board of its own that began at 2 (#1294).
  it("tells two of a type apart by what they show, and numbers the one on another board", async () => {
    const user = userEvent.setup();
    const { boards, widgets } = configSchema.parse({
      boards: [
        { id: "home", name: "Home", layout: { sections: [{ widget: "sky", span: 8 }, { widget: "memo", span: 8 }] } },
        { id: "family", name: "Family", layout: { sections: [{ widget: "week", span: 8 }, { widget: "note", span: 8 }] } },
      ],
      widgets: [newInstance("weather", "sky"), newInstance("notes", "memo"), { ...newInstance("weather", "week"), show: "days", days: 5 }, newInstance("notes", "note")],
    });
    mount(undefined, undefined, boards, undefined, undefined, widgets);
    const named = () => Object.fromEntries([...document.querySelectorAll("[data-row]")].map((r) => [r.getAttribute("data-row"), r.querySelector("[data-row-open]")?.textContent]));
    expect(named()).toMatchObject({ sky: "Weather, now", memo: "Notes", week: "Weather, 5 days", note: "Notes 2" });
    await user.click(screen.getByRole("tab", { name: "Family" }));
    expect(named()).toMatchObject({ week: "Weather, 5 days", note: "Notes", sky: "Weather, now", memo: "Notes 2" });
  });

  // Opened for one on Home, then moved to another on Media: Back is there.
  it("comes Back to the board of the widget last open", async () => {
    const boards = configSchema.parse({
      boards: [
        { id: "home", name: "Home", layout: { sections: [{ widget: "notes", span: 8 }] } },
        { id: "media", name: "Media", layout: { sections: [{ widget: "apps", span: 12 }] } },
      ],
    }).boards;
    mount("notes", undefined, boards, "apps");
    await waitFor(() => expect(screen.getByRole("tab", { name: "Media" }).getAttribute("aria-selected")).toBe("true"));
    expect(editorOf("Edit Applications")).toBeTruthy();
  });

  // A reload went to the first one, whichever was open.
  it("has the board that's open in the address, and no more in the browser's history", async () => {
    const user = userEvent.setup();
    mount();
    const entries = window.history.length;
    const at = () => window.location.pathname + window.location.search;
    expect(at()).toBe("/admin/boards");
    await user.click(screen.getByRole("tab", { name: "Media" }));
    expect(at()).toBe("/admin/boards?board=media");
    await user.click(screen.getByRole("tab", { name: "Home" }));
    expect(at()).toBe("/admin/boards");
    await user.click(screen.getByRole("tab", { name: "Media" }));
    expect(window.history.length).toBe(entries);
    // A widget opened there goes beside it: Home has this one too.
    await user.click(document.querySelector<HTMLElement>('[data-row="apps"] [data-row-open]')!);
    expect(at()).toBe("/admin/boards?board=media&edit=apps");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(at()).toBe("/admin/boards?board=media"));
    // Another board from an open one, which goes Back over the entry it made.
    await user.click(document.querySelector<HTMLElement>('[data-row="apps"] [data-row-open]')!);
    await user.click(screen.getByRole("tab", { name: "Home" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Home" }).getAttribute("aria-selected")).toBe("true"));
    await waitFor(() => expect(at()).toBe("/admin/boards"));
  });

  it("comes Back to the board the address names, not the one first asked for", () => {
    window.history.replaceState(null, "", "/admin/boards?board=media");
    mount(undefined, "home", undefined, "");
    expect(screen.getByRole("tab", { name: "Media" }).getAttribute("aria-selected")).toBe("true");
    expect(window.location.search).toBe("?board=media");
  });

  it("makes a new board, which starts empty, and names it in its settings", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "New board" }));
    await user.type(screen.getByRole("textbox", { name: "New board's name" }), "Infra");
    await user.click(screen.getByRole("button", { name: "Add board" }));
    expect(screen.getByRole("tab", { name: "Infra" }).getAttribute("aria-selected")).toBe("true");
    // Its tab has the focus, which fell to the page with the form (#940).
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Infra" }));
    expect(blocks()).toEqual([]);
    expect(screen.getByText("Nothing is shown on this board yet").parentElement!.textContent).toContain("Until something is, only admins see it.");
    await user.click(screen.getByRole("button", { name: "Board settings" }));
    const settings = screen.getByRole("region", { name: "Infra board settings" });
    expect((within(settings).getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Infra");
    await user.selectOptions(within(settings).getByRole("combobox", { name: "Who can open it" }), "private");
    await waitFor(
      () => {
        const patch = to("/api/boards").at(-1)?.body as { upsert?: { id: string; visibility: string }[] };
        expect(patch?.upsert?.find((b) => b.id === "infra")?.visibility).toBe("private");
      },
      { timeout: 2000 }
    );
    // Every signed-in account (#720): private, for members, with no one to tick.
    const who = within(settings).getByRole("combobox", { name: "Who can open it" });
    expect([...(who as HTMLSelectElement).options].map((o) => o.text)).toEqual(["Private", "Members", "Everyone"]);
    await user.selectOptions(who, "members");
    expect(within(settings).queryByRole("group", { name: "Also visible to" })).toBeNull();
    await waitFor(
      () => {
        const patch = to("/api/boards").at(-1)?.body as { upsert?: { id: string; visibility: string; audience?: unknown }[] };
        expect(patch?.upsert?.find((b) => b.id === "infra")).toMatchObject({ visibility: "private", audience: { members: true } });
      },
      { timeout: 2000 }
    );
  });
});

describe("Boards & widgets: how a board opens as a kiosk (#649)", () => {
  it("offers as laid out or ambient for a public board, and saves the choice", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Board settings" }));
    const settings = screen.getByRole("region", { name: "Home board settings" });
    const kiosk = within(settings).getByRole("combobox", { name: "On a kiosk" }) as HTMLSelectElement;
    expect([...kiosk.options].map((o) => o.text)).toEqual(["As laid out", "Ambient"]);
    expect(kiosk.value).toBe("layout");
    await user.selectOptions(kiosk, "ambient");
    expect(within(settings).getByText(/a large clock, the week as seven days, and the rest of this board in panels/)).toBeTruthy();
    await waitFor(
      () => {
        const patch = to("/api/boards").at(-1)?.body as { upsert?: { id: string; kiosk?: string }[] };
        expect(patch?.upsert?.find((b) => b.id === "home")?.kiosk).toBe("ambient");
      },
      { timeout: 2000 }
    );
    // Back to as laid out: sent as such, so the stored choice is cleared.
    await user.selectOptions(kiosk, "layout");
    await waitFor(
      () => {
        const patch = to("/api/boards").at(-1)?.body as { upsert?: { id: string; kiosk?: string }[] };
        expect(patch?.upsert?.find((b) => b.id === "home")?.kiosk).toBe("layout");
      },
      { timeout: 2000 }
    );
  });

  // #847: a widget the view dropped without a word looked like a bug.
  it("says what ambient shows of the board, what it leaves out and why, with a link to see it", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Board settings" }));
    const settings = screen.getByRole("region", { name: "Home board settings" });
    // Nothing of it while the board opens as laid out.
    expect(within(settings).queryByRole("list", { name: "Ambient shows" })).toBeNull();
    await user.selectOptions(within(settings).getByRole("combobox", { name: "On a kiosk" }), "ambient");
    const items = (name: string) =>
      within(within(settings).getByRole("list", { name }))
        .getAllByRole("listitem")
        .map((li) => li.textContent);
    // The clock first, which no card on this board says is drawn (#905).
    expect(items("Ambient shows")).toEqual([
      "The clock and the date. Always, large, whatever the board shows.",
      "Favorites. The apps pinned on the tablet, large, to open from the wall.",
    ]);
    expect(items("It leaves out")).toEqual([
      "Greeting. The clock and the date take its place.",
      "Applications. Apps are for pressing, so the favorites pinned on the tablet stand in for them.",
      "Notes. The note is empty.",
    ]);
    const see = within(settings).getByRole("link", { name: "See the ambient view" });
    expect(see.getAttribute("href")).toBe("/?kiosk");
    // It follows the board: a widget taken off it leaves the list.
    await user.click(screen.getByRole("switch", { name: "Show Favorites on the Home board" }));
    expect(within(settings).queryByRole("list", { name: "Ambient shows" })).toBeNull();
    expect(within(settings).getByText(/The clock and the date alone/)).toBeTruthy();
    // With nothing left but a note that's blank, the screen says so (#1343).
    await user.click(screen.getByRole("switch", { name: "Show Greeting on the Home board" }));
    await user.click(screen.getByRole("switch", { name: "Show Applications on the Home board" }));
    expect(within(settings).getByText("The clock and the date, and a line under them that says there's nothing to show.")).toBeTruthy();
  });

  it("isn't offered for a board a kiosk can't open", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Board settings" }));
    const settings = screen.getByRole("region", { name: "Home board settings" });
    await user.selectOptions(within(settings).getByRole("combobox", { name: "Who can open it" }), "private");
    expect(within(settings).queryByRole("combobox", { name: "On a kiosk" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Open as a kiosk" })).toBeNull();
  });
});
