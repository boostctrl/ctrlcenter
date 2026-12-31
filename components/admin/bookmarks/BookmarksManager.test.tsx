import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { bookmarkItemSchema, boardSchema, widgetInstanceSchema, type BookmarkItem, type Board, type Group, type WidgetInstance } from "@/lib/schema";
import { ToastProvider } from "../Toast";
import { ConfirmProvider } from "../Confirm";
import { useItems } from "../useAdminData";
import { useGroups } from "../useGroups";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
}));
const followed: string[] = [];
vi.mock("../AdminContext", () => ({ useLeaveGuard: () => {}, useFollow: () => (href: string) => void followed.push(href) }));

const { default: BookmarksManager } = await import("./BookmarksManager");

// The Bookmarks page on the shared in-place editor (#585).
const GROUPS: Group[] = [
  { id: "g_shop", name: "Shopping" },
  { id: "g_news", name: "News" },
];
const mark = (id: string, name: string, group: string): BookmarkItem =>
  bookmarkItemSchema.parse({ id, name, group, url: `https://${id}.example.com` });
const START = [mark("amz", "Amazon", "g_shop"), mark("ebay", "eBay", "g_shop"), mark("bbc", "BBC", "g_news")];

type Props = { start?: BookmarkItem[]; filter?: string; boards?: Board[]; widgets?: WidgetInstance[] };
function Harness({ start = START, filter, boards, widgets }: Props) {
  const items = useItems([], start);
  const groupsState = useGroups(GROUPS);
  return <BookmarksManager items={items} groupsState={groupsState} initialFilter={filter} boards={boards} widgets={widgets} />;
}
const mount = (props: Props = {}) =>
  render(
    <ToastProvider>
      <ConfirmProvider>
        <Harness {...props} />
      </ConfirmProvider>
    </ToastProvider>
  );

let sent: { url: string; method: string; body: Record<string, unknown> }[];
// What the server answers a change with, where it isn't the bookmark as saved.
let refusal: Response | null;
const groupOf = (name: unknown) => GROUPS.find((g) => g.name === name)?.id ?? "g_new";
// Every row's name, top to bottom, with the group headings between them.
const outline = () =>
  [...screen.getByRole("region", { name: "Bookmarks" }).querySelectorAll("h3, [data-row-open]")].map((n) =>
    n.tagName === "H3" ? `# ${n.textContent}` : n.getAttribute("aria-label")!.slice(5)
  );

beforeEach(() => {
  sent = [];
  refusal = null;
  // jsdom has no decode(): each icon loads.
  Object.defineProperty(HTMLImageElement.prototype, "decode", { value: () => Promise.resolve(), configurable: true });
  window.history.replaceState(null, "", "/admin/bookmarks");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (url === "/api/groups") return new Promise<Response>(() => {});
      if (method === "GET") return Response.json({});
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      // The icon a new name is offered (#1400) is asked for once typing
      // rests, which a busy machine reaches before the test's next step.
      if (url === "/api/setup/icons") return Response.json({ icons: body.names.map((name: string) => (name === "GitHub" ? "github" : "")) });
      sent.push({ url, method, body });
      if (refusal) {
        const answer = refusal;
        refusal = null;
        return answer;
      }
      const id = url === "/api/bookmarks" ? "new1" : url.split("/").pop()!;
      const { was, groupName, ...changed } = body;
      return Response.json({ icon: "", private: false, ...was, ...changed, id, ...(groupName !== undefined && { group: groupOf(groupName) }) });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

// #1101: the security checklist's "6 bookmarks" opens the list on them.
describe("Bookmarks: the address's filter", () => {
  // #1536: a group found by its name, which a filter here was keeping out.
  it("lands on the group the address asks for, whatever the filter", async () => {
    window.history.replaceState(null, "", "/admin/bookmarks?at=g_news");
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
    try {
      mount({ filter: "ebay" });
      await waitFor(() => expect(document.activeElement?.id).toBe("bookmark-group-g_news"));
      expect(document.activeElement!.textContent).toContain("BBC");
      expect(window.location.search).toBe("");
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("lists only those the address asks for, by who sees them", () => {
    mount({ start: START.map((b) => (b.id === "ebay" ? { ...b, private: true } : b)), filter: "everyone" });
    expect(outline().filter((l) => !l.startsWith("#"))).toEqual(["Amazon", "BBC"]);
    expect(screen.getByRole<HTMLInputElement>("searchbox", { name: "Filter bookmarks" }).value).toBe("everyone");
  });
});

describe("Bookmarks: editing in place (#585)", () => {
  it("lists bookmarks under their groups, each group ending with its own Add", () => {
    mount();
    expect(outline()).toEqual(["# Shopping", "Amazon", "eBay", "# News", "BBC"]);
    screen.getByRole("button", { name: "+ Add to Shopping" });
    screen.getByRole("button", { name: "+ Add to News" });
  });

  // As a new app has (#1370).
  it("gives a new one the icon of its name, unless a letter was chosen", async () => {
    const user = userEvent.setup();
    mount();
    for (const letter of [false, true]) {
      await user.click(screen.getByRole("button", { name: "+ Add to News" }));
      const editor = screen.getByRole("region", { name: "New bookmark" });
      await user.type(within(editor).getByRole("textbox", { name: "Name" }), "GitHub");
      await user.type(within(editor).getByRole("textbox", { name: "URL" }), "https://example.com");
      if (letter) await user.click(await within(editor).findByRole("button", { name: "Use a letter instead" }));
      await user.click(within(editor).getByRole("button", { name: "Add bookmark" }));
      await waitFor(() => expect(sent.at(-1)?.body.icon).toBe(letter ? "" : "github"));
      await waitFor(() => expect(screen.queryByRole("region", { name: "New bookmark" })).toBeNull());
    }
  });

  it("names its columns over the list, as Apps does (#611)", () => {
    mount();
    const list = screen.getByRole("region", { name: "Bookmarks" });
    const header = list.firstElementChild as HTMLElement;
    expect(header.getAttribute("aria-hidden")).toBe("true");
    expect(header.textContent).toBe("BookmarkWho sees it");
  });

  it("opens a group's new bookmark at the end of that group, with the group filled in, and adds it there", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "+ Add to Shopping" }));
    const editor = screen.getByRole("region", { name: "New bookmark" });
    // After Shopping's rows and before News.
    const news = screen.getByRole("heading", { name: "News" });
    expect(editor.compareDocumentPosition(news) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit eBay" }).compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(editor).getByLabelText<HTMLSelectElement>("Group").value).toBe("Shopping");
    within(editor).getByText("It joins the end of Shopping.");

    await user.type(within(editor).getByLabelText("Name"), "Etsy");
    await user.type(within(editor).getByLabelText(/^URL/), "etsy.com");
    await user.click(within(editor).getByRole("button", { name: "Add bookmark" }));
    await screen.findByText("Bookmark added");
    expect(sent[0]).toMatchObject({ url: "/api/bookmarks", method: "POST", body: { name: "Etsy", groupName: "Shopping", url: "http://etsy.com" } });
    expect(outline()).toEqual(["# Shopping", "Amazon", "eBay", "Etsy", "# News", "BBC"]);
  });

  it("opens the page's own Add at the end of the list, and won't add without a group", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "New bookmark" }));
    const editor = screen.getByRole("region", { name: "New bookmark" });
    expect(screen.getByRole("region", { name: "Bookmarks" }).lastElementChild).toBe(editor);
    await user.type(within(editor).getByLabelText("Name"), "Hacker News");
    await user.type(within(editor).getByLabelText(/^URL/), "https://news.ycombinator.com");
    await user.click(within(editor).getByRole("button", { name: "Add bookmark" }));
    within(editor).getByText("It needs a group.");
    expect(sent).toHaveLength(0);
    await user.selectOptions(within(editor).getByLabelText("Group"), "News");
    await user.click(within(editor).getByRole("button", { name: "Add bookmark" }));
    await screen.findByText("Bookmark added");
    expect(outline()).toEqual(["# Shopping", "Amazon", "eBay", "# News", "BBC", "Hacker News"]);
  });

  it("saves an edit by itself, and a bookmark moved to another group shows there once its editor closes", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit eBay" }));
    const editor = screen.getByRole("region", { name: "Edit eBay" });
    await user.selectOptions(within(editor).getByLabelText("Group"), "News");
    await waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000 });
    expect(sent[0]).toMatchObject({ url: "/api/bookmarks/ebay", method: "PUT", body: { groupName: "News" } });
    // Still where it opened, under Shopping, while it is being edited.
    expect(outline()).toEqual(["# Shopping", "Amazon", "# News", "BBC"]);
    expect(screen.getByRole("heading", { name: "News" }).compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("region", { name: "Edit eBay" })).toBeNull());
    // Among News in the list's own order, which a change of group leaves alone.
    expect(outline()).toEqual(["# Shopping", "Amazon", "# News", "eBay", "BBC"]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit eBay" }));
  });

  // #1529
  it("asks which address to keep when it was changed elsewhere too", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit eBay" }));
    const editor = screen.getByRole("region", { name: "Edit eBay" });
    refusal = Response.json({ error: "Changed elsewhere", changed: ["url"], now: { ...START[1], name: "Auctions", url: "https://ebay.example.net" } }, { status: 409 });
    const address = within(editor).getByLabelText<HTMLInputElement>(/^URL/);
    await user.clear(address);
    await user.type(address, "https://ebay.example.org");
    await user.tab();
    const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
    expect(alert.textContent).toContain("URLNewer:https://ebay.example.netYours:https://ebay.example.org");
    await user.click(within(editor).getByRole("button", { name: "Keep mine" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].body).toEqual({ url: "https://ebay.example.org", was: expect.objectContaining({ name: "Auctions", url: "https://ebay.example.net" }) });
    await waitFor(() => expect(within(editor).getByLabelText<HTMLInputElement>("Name").value).toBe("Auctions"));
  });

  it("offers to add one that was deleted elsewhere again, or takes it off the list", async () => {
    const user = userEvent.setup();
    mount();
    for (const button of ["Add it again", "Leave it deleted"]) {
      await user.click(screen.getByRole("button", { name: "Edit eBay" }));
      const editor = screen.getByRole("region", { name: "Edit eBay" });
      refusal = Response.json({ error: "Bookmark not found" }, { status: 404 });
      await user.selectOptions(within(editor).getByLabelText("Group"), button === "Add it again" ? "News" : "Shopping");
      const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
      expect(alert.textContent).toBe("eBay was deleted elsewhere meanwhile, so your change isn't saved.");
      await user.click(within(editor).getByRole("button", { name: button }));
      if (button !== "Add it again") continue;
      await within(editor).findByText("Saved");
      expect(sent.at(-1)).toMatchObject({ method: "PUT", url: "/api/bookmarks/ebay", body: { name: "eBay", groupName: "News", was: { id: "ebay" }, restoreAt: 1 } });
      await user.keyboard("{Escape}");
      await waitFor(() => expect(outline()).toEqual(["# Shopping", "Amazon", "# News", "eBay", "BBC"]));
    }
    expect(outline()).toEqual(["# Shopping", "Amazon", "# News", "BBC"]);
  });

  it("moves a bookmark within its group from the row menu", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "More for eBay" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to top" }));
    expect(outline()).toEqual(["# Shopping", "eBay", "Amazon", "# News", "BBC"]);
    expect(sent.at(-1)).toMatchObject({ url: "/api/bookmarks", method: "PATCH", body: { ids: ["ebay", "amz", "bbc"] } });
  });
});

describe("Bookmarks: Select mode (#594)", () => {
  // The bulk routes, answering as the server would for START.
  function stubBulk() {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        if (url === "/api/groups") return new Promise<Response>(() => {});
        if (method === "GET") return Response.json({});
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        sent.push({ url, method, body });
        const ids = (body.ids ?? []) as string[];
        if (url === "/api/bookmarks/bulk" && method === "PATCH") {
          const group = body.groupName === undefined ? undefined : groupOf(body.groupName);
          return Response.json({
            bookmarks: START.map((b) =>
              ids.includes(b.id)
                ? { ...b, ...(group ? { group } : {}), ...(body.private !== undefined ? { private: body.private } : {}) }
                : b
            ),
            groups: GROUPS,
          });
        }
        if (url === "/api/bookmarks/bulk" && method === "DELETE") {
          return Response.json({ removed: START.flatMap((item, index) => (ids.includes(item.id) ? [{ item, index }] : [])) });
        }
        if (url === "/api/bookmarks/restore") return Response.json(START);
        return Response.json({});
      })
    );
  }
  const names = () =>
    [...screen.getByRole("region", { name: "Bookmarks" }).querySelectorAll("h3, [data-row-open]")].map((n) =>
      n.tagName === "H3" ? `# ${n.textContent}` : n.textContent
    );

  it("ticks bookmarks instead of opening them, and moves them to a group", async () => {
    stubBulk();
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Select" }));
    // No adding or reordering while ticking.
    expect(screen.queryByRole("button", { name: "+ Add to Shopping" })).toBeNull();
    const ebay = screen.getByRole("button", { name: "Select eBay" });
    await user.click(ebay);
    expect(ebay.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("region", { name: /^Edit / })).toBeNull();
    const bar = screen.getByRole("region", { name: "Change the selected bookmarks" });
    within(bar).getByText("1 bookmark selected");
    // A bookmark always has a group, so Move waits for one.
    expect(within(bar).getByRole("button", { name: "Move" })).toHaveProperty("disabled", true);
    await user.type(within(bar).getByLabelText("Group to move the selected bookmarks to"), "News");
    await user.click(within(bar).getByRole("button", { name: "Move" }));
    expect(sent.at(-1)).toMatchObject({ url: "/api/bookmarks/bulk", method: "PATCH", body: { ids: ["ebay"], groupName: "News" } });
    await screen.findByText("Moved 1 bookmark to News");
    expect(names()).toEqual(["# Shopping", "Amazon", "# News", "eBay", "BBC"]);
    expect(within(bar).queryByRole("textbox", { name: "Tag to add to the selected bookmarks" })).toBeNull();
  });

  it("changes who sees them, and deletes them with one confirm and one Undo", async () => {
    stubBulk();
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Select" }));
    const bar = screen.getByRole("region", { name: "Change the selected bookmarks" });
    await user.click(screen.getByRole("button", { name: "Select Amazon" }));
    await user.click(screen.getByRole("button", { name: "Select BBC" }));
    // Cancel gives the focus back to the button that opened it (#934).
    await user.click(within(bar).getByRole("button", { name: "Who sees them" }));
    await user.click(within(bar).getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(within(bar).getByRole("button", { name: "Who sees them" }));
    await user.click(within(bar).getByRole("button", { name: "Who sees them" }));
    within(bar).getByRole("group", { name: "Who sees them" });
    await user.click(within(bar).getByRole("radio", { name: /^Admins only/ }));
    await user.click(within(bar).getByRole("button", { name: "Apply to 2 bookmarks" }));
    expect(sent.at(-1)).toMatchObject({ body: { ids: ["amz", "bbc"], private: true, audience: null } });
    await screen.findByText("Changed who sees 2 bookmarks");
    // Apply's panel closes, and the selection with it: the bar keeps the
    // focus, where it fell to the page (#934).
    await waitFor(() => expect(document.activeElement).toBe(bar));

    await user.click(screen.getByRole("button", { name: "Select Amazon" }));
    await user.click(within(bar).getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    within(dialog).getByText("Delete “Amazon”?");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(sent.at(-1)).toMatchObject({ url: "/api/bookmarks/bulk", method: "DELETE", body: { ids: ["amz"] } });
    await screen.findByText("Deleted “Amazon”");
    expect(names()).toEqual(["# Shopping", "eBay", "# News", "BBC"]);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(sent.at(-1)).toMatchObject({ url: "/api/bookmarks/restore", body: { items: [{ item: { id: "amz" }, index: 0 }] } });
    await screen.findByText("Restored “Amazon”");
    expect(names()).toEqual(["# Shopping", "Amazon", "eBay", "# News", "BBC"]);
  });

  // #1197: the field is up until the save answers, so its pencil wasn't there
  // yet when focus went looking for it.
  it("goes back to a group's pencil once it's renamed or merged, or left as it was", async () => {
    const user = userEvent.setup();
    let groups = GROUPS;
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") return new Promise<Response>(() => {});
      await new Promise((done) => setTimeout(done, 40));
      const next = (JSON.parse(String(init!.body)).groups ?? JSON.parse(String(init!.body))) as Group[];
      const merged = next.filter((g, i) => next.findIndex((x) => x.name === g.name) !== i);
      groups = next.filter((g) => g.id !== "g_shop" || merged.length === 0);
      return Response.json({ groups, apps: [], bookmarks: START.map((b) => (groups.some((g) => g.id === b.group) ? b : { ...b, group: "g_news" })) });
    });
    mount();
    const focused = (name: string) => waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name })));
    await user.click(screen.getByRole("button", { name: "Rename group Shopping" }));
    await user.keyboard("{Escape}");
    await focused("Rename group Shopping");
    await user.click(screen.getByRole("button", { name: "Rename group Shopping" }));
    await user.keyboard(" list{Enter}");
    await focused("Rename group Shopping list");
    await user.click(screen.getByRole("button", { name: "Rename group Shopping list" }));
    await user.clear(screen.getByRole("textbox", { name: "Rename group Shopping list" }));
    await user.keyboard("News{Enter}");
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Merge" }));
    await focused("Rename group News");
  });
});

// As an app's (#1521).
describe("Bookmarks: one no card shows", () => {
  const shopping = widgetInstanceSchema.parse({ id: "shop", type: "bookmarks", filter: { group: "g_shop" } });
  const home = boardSchema.parse({ id: "home", layout: { sections: [{ widget: "shop" }] } });

  it("says so as it's added, by its group in the editor and on its row", async () => {
    const user = userEvent.setup();
    mount({ boards: [home], widgets: [shopping] });
    expect(screen.getAllByText("No card shows it").map((c) => c.closest<HTMLElement>("[data-row]")?.dataset.row)).toEqual(["bbc"]);
    await user.click(screen.getByRole("button", { name: "New bookmark" }));
    const editor = screen.getByRole("region", { name: "New bookmark" });
    // Nothing to say of a group that's still to be chosen.
    expect(within(editor).queryByText(/^On no board/)).toBeNull();
    await user.type(within(editor).getByRole("textbox", { name: "Name" }), "Reuters");
    await user.type(within(editor).getByRole("textbox", { name: "URL" }), "https://example.com");
    await user.selectOptions(within(editor).getByLabelText("Group"), "News");
    within(editor).getByText("On no board: no card shows the group News.");
    await user.click(within(editor).getByRole("button", { name: "Add bookmark" }));
    const toast = (await screen.findByText("Bookmark added, on no board: no card shows the group News")).closest<HTMLElement>("div")!;
    await user.click(within(toast).getByRole("button", { name: "Boards & widgets" }));
    expect(followed).toEqual(["/admin/boards"]);
  });
});
