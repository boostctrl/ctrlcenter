import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { TemplateLooks } from "@/lib/board-templates";
import type { Audience } from "@/lib/schema/audience";

const push = vi.fn();
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push, refresh: () => {}, replace: () => {} }),
}));
const { default: BoardsMenu } = await import("./BoardsMenu");
const { ConfirmProvider } = await import("./admin/Confirm");

let sent: { method?: string; url: string; body: unknown }[];
let answer: () => Response;
beforeEach(() => {
  sent = [];
  push.mockClear();
  answer = () => Response.json({ board: { id: "lab" }, widgets: [] }, { status: 201 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ method: init?.method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
      return answer();
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const looks = Object.fromEntries(["empty", "media", "lab", "family", "office"].map((id) => [id, { cards: [] }])) as unknown as TemplateLooks;
async function start(template = "Lab", templates?: TemplateLooks) {
  const user = userEvent.setup();
  render(
    <ConfirmProvider>
      <BoardsMenu boards={[{ id: "home", name: "Home", visibility: "public" }]} currentId="home" save="idle" templates={templates} />
    </ConfirmProvider>
  );
  await user.click(screen.getByRole("button", { name: "Board: Home" }));
  await user.selectOptions(screen.getByRole("combobox", { name: "Start from" }), template);
  return user;
}

// A new board from the editor's Board menu, empty or from a template (#827).
describe("BoardsMenu: a new board", () => {
  it("says what the template puts on it, names it, and opens its editor", async () => {
    const user = await start();
    expect(screen.getByRole("combobox", { name: "Start from" }).getAttribute("aria-describedby")).toBe("editor-new-board-blurb");
    expect(document.getElementById("editor-new-board-blurb")!.textContent).toContain("Private");
    expect((screen.getByRole("textbox", { name: "New board's name" }) as HTMLInputElement).value).toBe("Lab");
    await user.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/b/lab?edit=1"));
    expect(sent).toEqual([{ method: "POST", url: "/api/boards", body: { name: "Lab", template: "lab" } }]);
  });

  // #1294: each tile took a change of its own.
  it("asks who sees Media's tiles, where it makes some, and sends it", async () => {
    const user = await start("Media", { ...looks, media: { cards: [{ name: "Plex", span: 24 }], tiles: 1 } });
    expect(within(screen.getByRole("list", { name: "The cards it makes" })).getByRole("listitem").textContent).toBe("Plex");
    const who = screen.getByRole("combobox", { name: "Who sees its tiles" }) as HTMLSelectElement;
    expect([...who.options].map((o) => o.textContent)).toEqual(["Admins only", "Members", "Everyone"]);
    expect(who.value).toBe("admin");
    await user.selectOptions(who, "Members");
    // Only of the board that asks it.
    await user.selectOptions(screen.getByRole("combobox", { name: "Start from" }), "Lab");
    expect(screen.queryByRole("combobox", { name: "Who sees its tiles" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(sent).toEqual([{ method: "POST", url: "/api/boards", body: { name: "Lab", template: "lab" } }]));
    cleanup();
    sent = [];
    const again = await start("Media", { ...looks, media: { cards: [], tiles: 1 } });
    await again.selectOptions(screen.getByRole("combobox", { name: "Who sees its tiles" }), "Members");
    await again.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(sent).toEqual([{ method: "POST", url: "/api/boards", body: { name: "Media", template: "media", tiles: "members" } }]));
  });

  it("says whose calendar a new one shows", async () => {
    await start("Office", { ...looks, office: { cards: [], calendarOn: "Home" } });
    expect(document.getElementById("editor-new-board-blurb")!.textContent).toContain("Its calendar has the events of the one on Home, which everyone can see already.");
  });

  it("says why a new one's calendar has no events, and which cards wait to be filled in", async () => {
    await start("Family", { ...looks, family: { cards: [{ name: "Calendar", span: 16 }, { name: "Family notes", span: 24, waits: true }, { name: "Favorites", span: 24 }], noCalendar: { why: "notForAll", on: "Home" } } });
    const blurb = document.getElementById("editor-new-board-blurb")!;
    expect(blurb.textContent).toContain("The calendar on Home isn't shown to everyone, as this board is");
    expect(blurb.parentElement!.textContent).toContain("Dashed, and not on the page until there's something on it: Family notes.");
    expect(within(blurb.parentElement!).getAllByRole("listitem").map((li) => li.className.includes("border-dashed"))).toEqual([false, true, false]);
    expect(blurb.parentElement!.textContent).toContain("Favorites is there for whoever has pinned an app.");
  });

  it("says why when the server refuses it, and stays open", async () => {
    answer = () => Response.json({ error: "This template adds 5 widgets, and there's room for 2." }, { status: 400 });
    const user = await start();
    await user.click(screen.getByRole("button", { name: "Create" }));
    expect((await screen.findByRole("alert")).textContent).toContain("room for 2");
    expect(push).not.toHaveBeenCalled();
  });

  it("deletes the board's own cards with it only when that's ticked", async () => {
    const boards = [
      { id: "home", name: "Home", visibility: "public" as const },
      { id: "lab", name: "Lab", visibility: "private" as const },
    ];
    const user = userEvent.setup();
    render(
      <ConfirmProvider>
        <BoardsMenu boards={boards} currentId="lab" save="idle" own={["a", "b"]} />
      </ConfirmProvider>
    );
    await user.click(screen.getByRole("button", { name: "Board: Lab" }));
    await user.click(screen.getByRole("button", { name: "Delete this board" }));
    const tick = screen.getByRole("checkbox", { name: "Also delete its 2 cards that are on no other board" }) as HTMLInputElement;
    expect(tick.checked).toBe(false);
    // What's asked follows the tick: it went on saying the widgets stay
    // (#1294).
    const dialog = screen.getByRole("alertdialog", { name: "Delete the board “Lab”?" });
    expect(dialog.textContent).toContain("its widgets stay");
    await user.click(tick);
    expect(dialog.textContent).toContain("so do its cards that are on no other board");
    expect(dialog.textContent).not.toContain("stay");
    await user.click(tick);
    expect(dialog.textContent).toContain("its widgets stay");
    await user.click(tick);
    await user.click(screen.getByRole("button", { name: "Delete board" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/b/home?edit=1"));
    // One request, so nothing's half done.
    expect(sent).toEqual([{ method: "DELETE", url: "/api/boards/lab?cards=own", body: null }]);
  });
});

// #1389's try-out: a private board shared with members read Private, and
// with no word of it anywhere else in the editor.
describe("BoardsMenu: who can open the board", () => {
  it.each<[Audience | undefined, string]>([
    [undefined, "Private"],
    [{ members: true }, "Members"],
    [{ users: ["sam"], groups: ["family"] }, "Admins and 2 more"],
  ])("names a private one shared with %o: %s", async (audience, name) => {
    const user = userEvent.setup();
    render(
      <ConfirmProvider>
        <BoardsMenu boards={[{ id: "lab", name: "Lab", visibility: "private", audience }]} currentId="lab" save="idle" />
      </ConfirmProvider>
    );
    await user.click(screen.getByRole("button", { name: "Board: Lab" }));
    const select = screen.getByRole("combobox", { name: "Who can open this board" }) as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual([name, "Everyone"]);
    expect(select.selectedOptions[0].textContent).toBe(name);
    // #1250: nothing said why there was none.
    expect(screen.queryByRole("link", { name: "View as a visitor" })).toBeNull();
    expect(screen.getByText("A visitor can't open it, so there's no View as a visitor here.")).toBeTruthy();
  });

  // #1250: the list called one for members Private, and said visitors get
  // another board where none is open to them.
  it("names it so in the list too, and says where visitors land instead of the home board", async () => {
    const user = userEvent.setup();
    const boards = (lab: "public" | "private") => [
      { id: "home", name: "Home", visibility: "private" as const },
      { id: "den", name: "Den", visibility: "private" as const, audience: { members: true } },
      { id: "lab", name: "Lab", visibility: lab },
    ];
    const ui = (lab: "public" | "private") => (
      <ConfirmProvider>
        <BoardsMenu boards={boards(lab)} currentId="home" save="idle" />
      </ConfirmProvider>
    );
    const { rerender } = render(ui("private"));
    await user.click(screen.getByRole("button", { name: "Board: Home" }));
    const list = () => within(screen.getByRole("navigation", { name: "Edit another board" })).getAllByRole("link").map((a) => a.textContent);
    expect(list()).toEqual(["HomeHome", "DenMembers", "LabPrivate"]);
    screen.getByText("No board is open to everyone, so visitors who aren't signed in get the sign-in page.");
    rerender(ui("public"));
    expect(list()).toEqual(["HomeHome", "DenMembers", "Lab"]);
    screen.getByText("Visitors who aren't signed in get the first board open to everyone instead.");
  });
});
