import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { bookmarkItemSchema, type BookmarkItem, type Group } from "@/lib/schema";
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
vi.mock("../AdminContext", () => ({ useLeaveGuard: () => {} }));

const { default: BookmarksManager } = await import("./BookmarksManager");

// The Bookmarks page on the shared in-place editor (#585).
const GROUPS: Group[] = [
  { id: "g_shop", name: "Shopping" },
  { id: "g_news", name: "News" },
];
const mark = (id: string, name: string, group: string): BookmarkItem =>
  bookmarkItemSchema.parse({ id, name, group, url: `https://${id}.example.com` });
const START = [mark("amz", "Amazon", "g_shop"), mark("ebay", "eBay", "g_shop"), mark("bbc", "BBC", "g_news")];

function Harness() {
  const items = useItems([], START);
  const groupsState = useGroups(GROUPS);
  return <BookmarksManager items={items} groupsState={groupsState} />;
}
const mount = () =>
  render(
    <ToastProvider>
      <ConfirmProvider>
        <Harness />
      </ConfirmProvider>
    </ToastProvider>
  );

let sent: { url: string; method: string; body: Record<string, unknown> }[];
const groupOf = (name: unknown) => GROUPS.find((g) => g.name === name)?.id ?? "g_new";
// Every row's name, top to bottom, with the group headings between them.
const outline = () =>
  [...screen.getByRole("region", { name: "Bookmarks" }).querySelectorAll("h3, [data-row-open]")].map((n) =>
    n.tagName === "H3" ? `# ${n.textContent}` : n.getAttribute("aria-label")!.slice(5)
  );

beforeEach(() => {
  sent = [];
  window.history.replaceState(null, "", "/admin/bookmarks");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (url === "/api/groups") return new Promise<Response>(() => {});
      if (method === "GET") return Response.json({});
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      sent.push({ url, method, body });
      const id = url === "/api/bookmarks" ? "new1" : url.split("/").pop()!;
      return Response.json({ id, name: body.name, url: body.url, icon: "", private: false, group: groupOf(body.groupName) });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("Bookmarks: editing in place (#585)", () => {
  it("lists bookmarks under their groups, each group ending with its own Add", () => {
    mount();
    expect(outline()).toEqual(["# Shopping", "Amazon", "eBay", "# News", "BBC"]);
    screen.getByRole("button", { name: "+ Add to Shopping" });
    screen.getByRole("button", { name: "+ Add to News" });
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
    await user.click(screen.getByRole("button", { name: "Add bookmark" }));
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

  it("moves a bookmark within its group from the row menu", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "More for eBay" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to top" }));
    expect(outline()).toEqual(["# Shopping", "eBay", "Amazon", "# News", "BBC"]);
    expect(sent.at(-1)).toMatchObject({ url: "/api/bookmarks", method: "PATCH", body: { ids: ["ebay", "amz", "bbc"] } });
  });
});
