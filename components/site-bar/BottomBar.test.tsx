import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditModeProvider, useEditMode } from "@/components/EditMode";
import { CustomizeProvider } from "@/components/Customize";
import SiteBarClient, { type SiteBarProps } from "./SiteBarClient";
import BottomBar, { ViewAsSearchButton } from "./BottomBar";

// The phone's bottom bar (#641): the site bar's same places, along the
// bottom edge.
const push = vi.fn();
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push, refresh: () => {}, replace: () => {} }),
}));
const signOut = vi.fn(async () => {});
vi.mock("@/lib/sign-out", () => ({ signOut: () => signOut() }));
vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));

const props: SiteBarProps = {
  index: {
    apps: [{ id: "plex", name: "Plex", subtitle: "Movies", url: "https://plex.example", icon: "", tags: [] }],
    bookmarks: [],
    boards: [
      { id: "home", name: "Home", href: "/" },
      { id: "media", name: "Media", href: "/b/media" },
    ],
    pages: [{ id: "status", name: "Status", href: "/status" }],
    search: { engine: "duckduckgo", customUrl: "", bangs: [] },
  },
  searchField: true,
  backdrop: "fade",
  boards: [
    { id: "home", name: "Home", href: "/", glyph: "board", current: false },
    { id: "media", name: "Media", href: "/b/media", glyph: "board", current: true },
  ],
  pages: [
    { id: "status", name: "Status", href: "/status", glyph: "status", current: false },
    { id: "help", name: "Help", href: "/help", glyph: "help", current: false },
  ],
  you: { name: "Kim Lee", initials: "KL" },
  admin: false,
  onBoard: true,
  here: "/b/media",
  current: "board:media",
};

let opened: string[];
beforeEach(() => {
  opened = [];
  push.mockReset();
  vi.stubGlobal("open", (url: string) => {
    opened.push(url);
    return null;
  });
});
afterEach(() => vi.unstubAllGlobals());

const bar = () => screen.getByRole("navigation", { name: "Main" });
// The tabs, links and buttons, in order.
const tabs = () => [...bar().querySelectorAll("a, button")].map((t) => t.textContent);

describe("the bottom bar (#641)", () => {
  it("holds Home, Menu, Search, Status and My account, marking where you are", () => {
    render(<SiteBarClient {...props} />);
    expect(tabs()).toEqual(["Home", "Menu", "Search", "Status", "KLMy account"]);
    expect(within(bar()).getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/");
    // On a board other than the first, Menu is where you are.
    expect(within(bar()).getByRole("button", { name: "Menu" }).getAttribute("aria-current")).toBe("page");
    expect(within(bar()).getByRole("link", { name: "Home" }).hasAttribute("aria-current")).toBe(false);
    expect(within(bar()).getByRole("link", { name: "My account" }).getAttribute("href")).toBe("/account");
  });

  // #824: the labels stay 11px at a theme's large text. A size larger,
  // "My account" took a second line in a wide font and lifted the bar. The
  // size is written as a length, which the text size's rules don't restate.
  it("keeps its labels' size whatever the text size", () => {
    render(<SiteBarClient {...props} />);
    for (const tab of bar().querySelectorAll("a, button")) {
      expect(tab.className).toContain("text-[length:11px]");
      expect(tab.className).not.toMatch(/(^|\s)text-\[11px\]/);
    }
  });

  it("opens a sheet of the boards and pages from Menu, which a choice or Escape closes", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...props} />);
    const boards = within(bar()).getByRole("button", { name: "Menu" });
    await user.click(boards);
    expect(boards.getAttribute("aria-expanded")).toBe("true");
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    // Not Home and Status again, which the tabs beside it are (#940).
    expect(within(sheet).getAllByRole("link").map((l) => l.textContent)).toEqual(["Media", "Help"]);
    expect(within(sheet).getByRole("link", { name: "Media" }).getAttribute("aria-current")).toBe("page");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
    expect(document.activeElement).toBe(boards);
  });

  // #793: Enter opened the sheet with focus left on Menu, 31 Tabs from the
  // sheet's first link, and Sign in and the portal sat below the boards.
  it("takes the focus into the sheet and keeps it there, with a visitor's settings first", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...props} you={null} />);
    const menu = within(bar()).getByRole("button", { name: "Menu" });
    menu.focus();
    await user.keyboard("{Enter}");
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    const links = within(sheet).getAllByRole("link");
    expect(links[0].textContent).toBe("Settings");
    expect(document.activeElement).toBe(links[0]);
    // Tab from the last item comes round to the first, not out to the page.
    // There's no layout here to say which are on show.
    const shown = vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockReturnValue(document.body);
    links.at(-1)!.focus();
    await user.tab();
    expect(document.activeElement).toBe(links[0]);
    shown.mockRestore();
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(menu);
  });

  // #701: signed out on a phone, Sign in was only behind Settings; then
  // only under Menu, beside a tab that read Settings (#940).
  it("makes the account tab Sign in while signed out, back to this page, with Settings under Menu", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<SiteBarClient {...props} you={null} />);
    expect(within(bar()).getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login?next=%2Fb%2Fmedia");
    await user.click(within(bar()).getByRole("button", { name: "Menu" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    expect(within(sheet).getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/account");
    expect(within(sheet).queryByRole("link", { name: "Sign in" })).toBeNull();
    expect(within(sheet).queryByRole("button", { name: "Sign out" })).toBeNull();
    unmount();
    render(<SiteBarClient {...props} />);
    expect(within(bar()).queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  // #940: a visitor's Settings moved into the sheet, so on that page Menu
  // is where they are.
  it("marks Menu where a visitor is on their Settings", () => {
    render(<SiteBarClient {...props} you={null} current="account" boards={props.boards.map((b) => ({ ...b, current: false }))} />);
    const menu = within(bar()).getByRole("button", { name: "Menu" });
    expect(menu.getAttribute("aria-current")).toBe("page");
    expect(menu.className).toContain("text-fg");
  });

  // #1074: Weather, Calendar and Help live in the sheet, and on them no tab
  // was marked.
  it("marks Menu on a page its sheet alone leads to", () => {
    const off = props.boards.map((b) => ({ ...b, current: false }));
    const weather = { id: "weather", name: "Weather", href: "/weather", glyph: "weather" as const, current: true };
    const { unmount } = render(<SiteBarClient {...props} boards={off} pages={[...props.pages, weather]} current="weather" />);
    const menu = () => within(bar()).getByRole("button", { name: "Menu" });
    expect(menu().getAttribute("aria-current")).toBe("page");
    expect(menu().className).toContain("text-fg");
    unmount();
    // On Status, its own tab is where you are, not Menu.
    const onStatus = render(<SiteBarClient {...props} boards={off} pages={props.pages.map((p) => ({ ...p, current: p.id === "status" }))} current="status" />);
    expect(menu().hasAttribute("aria-current")).toBe(false);
    expect(within(bar()).getByRole("link", { name: "Status" }).getAttribute("aria-current")).toBe("page");
    onStatus.unmount();
    // The notifications, with the bell on, are in the sheet too.
    render(<SiteBarClient {...props} boards={off} unread={2} current="notifications" />);
    expect(menu().getAttribute("aria-current")).toBe("page");
  });

  // #940: a member's sheet had no account entry; signing out was on their
  // account page alone.
  it("offers Sign out in the sheet, under their name", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...props} />);
    await user.click(within(bar()).getByRole("button", { name: "Menu" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    within(sheet).getByText("Kim Lee");
    await user.click(within(sheet).getByRole("button", { name: "Sign out" }));
    expect(signOut).toHaveBeenCalled();
  });

  // #940: with the sheet open, Home and Menu were both lit.
  it("lights Menu alone while its sheet is open, keeping where you are", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...props} current="board:home" boards={props.boards.map((b) => ({ ...b, current: b.id === "home" }))} />);
    const home = within(bar()).getByRole("link", { name: "Home" });
    expect(home.className).toContain("text-fg");
    await user.click(within(bar()).getByRole("button", { name: "Menu" }));
    expect(home.className).not.toContain("text-fg");
    expect(home.getAttribute("aria-current")).toBe("page");
    expect(within(bar()).getByRole("button", { name: "Menu" }).className).toContain("text-fg");
  });

  // #940: a home board of another name is named nowhere else.
  it("keeps a home board with a name of its own in the sheet", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...props} boards={[{ ...props.boards[0], name: "Family" }, props.boards[1]]} />);
    await user.click(within(bar()).getByRole("button", { name: "Menu" }));
    expect(within(screen.getByRole("dialog", { name: "Menu" })).getAllByRole("link").map((l) => l.textContent)).toEqual(["Family", "Media", "Help"]);
  });

  // #1392: it was the last thing there, under every board and page.
  it("has Customize above the boards and pages, lit while it's open", async () => {
    const user = userEvent.setup();
    render(
      <CustomizeProvider>
        <SiteBarClient {...props} />
      </CustomizeProvider>
    );
    const open = async () => {
      await user.click(within(bar()).getByRole("button", { name: "Menu" }));
      return within(screen.getByRole("dialog", { name: "Menu" }));
    };
    const sheet = await open();
    const customize = sheet.getByRole("button", { name: "Customize" });
    expect(customize.compareDocumentPosition(sheet.getByRole("link", { name: "Media" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(customize.className).not.toContain("--accent-from");
    await user.click(customize);
    expect((await open()).getByRole("button", { name: "Customize" }).className).toContain("--accent-from");
  });

  it("leaves the layout editor off a board that can't be edited, as My board (#643)", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...props} admin />);
    await user.click(within(bar()).getByRole("button", { name: "Menu" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    within(sheet).getByRole("button", { name: "Customize" });
    expect(within(sheet).getAllByRole("button").map((b) => b.textContent)).toEqual(["Customize", "Sign out"]);
  });

  it("makes a member's start board Home, and the first board one of the others (#643)", () => {
    render(
      <SiteBarClient
        {...props}
        boards={[
          { id: "home", name: "Home", href: "/b/home", glyph: "board", current: true },
          { id: "media", name: "Media", href: "/", glyph: "board", current: false },
        ]}
      />
    );
    const home = within(bar()).getByRole("link", { name: "Home" });
    expect(home.getAttribute("href")).toBe("/");
    expect(home.getAttribute("aria-current")).toBeNull();
    // On the first board, Menu is where they are.
    expect(within(bar()).getByRole("button", { name: "Menu" }).getAttribute("aria-current")).not.toBeNull();
  });

  // #1389: Customize and Edit this dashboard, one over the other.
  it("offers an admin one Customize, which opens the layout editor too, and the portal in the sheet", async () => {
    const user = userEvent.setup();
    const Editing = () => <p>{useEditMode().editing ? "Editing" : "Not editing"}</p>;
    localStorage.setItem("ctrlcenter:customize-for", "everyone");
    try {
      render(
        <EditModeProvider isAdmin>
          <CustomizeProvider>
            <SiteBarClient {...props} admin />
            <Editing />
          </CustomizeProvider>
        </EditModeProvider>
      );
      await user.click(within(bar()).getByRole("button", { name: "Menu" }));
      const sheet = screen.getByRole("dialog", { name: "Menu" });
      expect(within(sheet).getAllByRole("button").map((b) => b.textContent)).toEqual(["Customize", "Sign out"]);
      expect(within(sheet).getByRole("link", { name: "Admin portal" }).getAttribute("href")).toBe("/admin");
      await user.click(within(sheet).getByRole("button", { name: "Customize" }));
      screen.getByText("Editing");
    } finally {
      localStorage.clear();
    }
  });

  it("puts the Boards sheet away when Search opens over it (#656)", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...props} />);
    await user.click(within(bar()).getByRole("button", { name: "Menu" }));
    screen.getByRole("dialog", { name: "Menu" });
    await user.click(within(bar()).getByRole("button", { name: "Search" }));
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
  });

  it("searches full screen, and Cancel puts it away", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...props} />);
    const searchTab = within(bar()).getByRole("button", { name: "Search" });
    await user.click(searchTab);
    const dialog = screen.getByRole("dialog", { name: "Search" });
    const field = within(dialog).getByRole("combobox", { name: /^Search apps/ });
    expect(document.activeElement).toBe(field);
    await user.type(field, "plex");
    expect(within(dialog).getAllByRole("option")[0].textContent).toContain("Plex");
    await user.keyboard("{Enter}");
    expect(opened).toEqual(["https://plex.example"]);
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
    // The keyboard back on Search, not on nothing (#794).
    expect(document.activeElement).toBe(searchTab);

    await user.click(searchTab);
    await user.click(within(screen.getByRole("dialog", { name: "Search" })).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
    expect(document.activeElement).toBe(searchTab);
  });

  it("gives a visitor Sign in, and leaves out what the site has off", () => {
    render(<SiteBarClient {...props} you={null} searchField={false} pages={[{ id: "help", name: "Help", href: "/help", glyph: "help", current: false }]} />);
    expect(tabs()).toEqual(["Home", "Menu", "Sign in"]);
  });
});

// #940: in the admin, Menu's Admin portal is where you are.
describe("the bottom bar in the admin (#940)", () => {
  it("marks Admin portal as where you are", async () => {
    render(<SiteBarClient {...props} admin current="admin" boards={props.boards.map((b) => ({ ...b, current: false }))} />);
    await userEvent.click(within(bar()).getByRole("button", { name: "Menu" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    expect(within(sheet).getByRole("link", { name: "Admin portal" }).getAttribute("aria-current")).toBe("page");
    // And Menu, which leads to it, marked no tab (#1074).
    expect(within(bar()).getByRole("button", { name: "Menu" }).getAttribute("aria-current")).toBe("page");
  });
});

// #953: View as on a phone had neither the member's bottom bar nor their
// search. Theirs, at View as's addresses, without their account.
describe("the bottom bar under View as (#953)", () => {
  const theirs: SiteBarProps = {
    ...props,
    index: {
      ...props.index,
      boards: [
        { id: "home", name: "Home", href: "/admin/view-as/kim" },
        { id: "media", name: "Media", href: "/admin/view-as/kim/b/media" },
      ],
      pages: [{ id: "status", name: "Status", href: "/admin/view-as/kim/status" }],
    },
    boards: [
      { id: "home", name: "Home", href: "/admin/view-as/kim", glyph: "board", current: true },
      { id: "media", name: "Media", href: "/admin/view-as/kim/b/media", glyph: "board", current: false },
    ],
    pages: [{ id: "status", name: "Status", href: "/admin/view-as/kim/status", glyph: "status", current: false }],
    you: null,
    onBoard: false,
    here: "/admin/view-as/kim",
    current: null,
  };

  it("holds their Home, Menu, Search and Status, and no account of theirs", async () => {
    render(
      <>
        <BottomBar props={theirs} viewAs="Kim" />
      </>
    );
    expect(tabs()).toEqual(["Home", "Menu", "Search", "Status"]);
    expect(within(bar()).getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/admin/view-as/kim");
    expect(within(bar()).getByRole("link", { name: "Status" }).getAttribute("href")).toBe("/admin/view-as/kim/status");
    await userEvent.click(within(bar()).getByRole("button", { name: "Menu" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    expect(within(sheet).queryByText("Sign in")).toBeNull();
    expect(within(sheet).getByRole("link", { name: "Media" }).getAttribute("href")).toBe("/admin/view-as/kim/b/media");
  });

  // #958: on a desktop it took the whole screen, where theirs drops under
  // its field: a panel now, which a press on the page around it puts away.
  it("puts their search away at a press around it", async () => {
    render(<BottomBar props={theirs} viewAs="Kim" />);
    await userEvent.keyboard("{Control>}k{/Control}");
    const search = screen.getByRole("dialog", { name: "Search" });
    await userEvent.pointer({ keys: "[MouseLeft]", target: search.parentElement! });
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
  });

  it("finds their boards at View as's addresses, opened by Ctrl K or the bar's Search", async () => {
    render(
      <>
        <ViewAsSearchButton />
        <BottomBar props={theirs} viewAs="Kim" />
      </>
    );
    await userEvent.keyboard("{Control>}k{/Control}");
    const search = screen.getByRole("dialog", { name: "Search" });
    // Whose search it is, as it covers the bar that says so.
    expect(within(search).getByRole("combobox", { name: "Search Kim's apps, bookmarks, boards and pages" }).getAttribute("placeholder")).toBe("Search as Kim…");
    // Nor their Customize, which would be the admin's own (#1392).
    await userEvent.type(within(search).getByRole("combobox"), "customize");
    expect(within(search).queryByRole("option", { name: /^Customize/ })).toBeNull();
    await userEvent.clear(within(search).getByRole("combobox"));
    await userEvent.type(within(search).getByRole("combobox"), "media");
    await userEvent.keyboard("{Enter}");
    expect(push).toHaveBeenCalledWith("/admin/view-as/kim/b/media");
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();

    // The bar's Search, and focus back on it when it closes. (The bottom
    // bar's Search tab is the other: each is hidden where the other shows.)
    const button = screen.getAllByRole("button", { name: "Search" })[0];
    expect(button.getAttribute("aria-keyshortcuts")).toBe("Control+K /");
    await userEvent.click(button);
    expect(screen.getByRole("dialog", { name: "Search" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(button);
  });
});

