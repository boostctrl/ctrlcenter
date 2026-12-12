import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditModeProvider } from "@/components/EditMode";
import SiteBarClient, { type SiteBarProps } from "./SiteBarClient";

// The phone's bottom bar (#641): the site bar's same places, along the
// bottom edge.
const push = vi.fn();
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push, refresh: () => {}, replace: () => {} }),
}));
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

  it("opens a sheet of the boards and pages from Menu, which a choice or Escape closes", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...props} />);
    const boards = within(bar()).getByRole("button", { name: "Menu" });
    await user.click(boards);
    expect(boards.getAttribute("aria-expanded")).toBe("true");
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    expect(within(sheet).getAllByRole("link").map((l) => l.textContent)).toEqual(["Home", "Media", "Status", "Help"]);
    expect(within(sheet).getByRole("link", { name: "Media" }).getAttribute("aria-current")).toBe("page");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
    expect(document.activeElement).toBe(boards);
  });

  // #793: Enter opened the sheet with focus left on Menu, 31 Tabs from the
  // sheet's first link, and Sign in and the portal sat below the boards.
  it("takes the focus into the sheet and keeps it there, with Sign in first", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...props} you={null} />);
    const menu = within(bar()).getByRole("button", { name: "Menu" });
    menu.focus();
    await user.keyboard("{Enter}");
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    const links = within(sheet).getAllByRole("link");
    expect(links[0].textContent).toBe("Sign in");
    expect(document.activeElement).toBe(links[0]);
    // Tab from the last item comes round to the first, not out to the page.
    const items = within(sheet).getAllByRole("link");
    items.at(-1)!.focus();
    await user.tab();
    expect(sheet.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(menu);
  });

  // #701: signed out on a phone, Sign in was only behind Settings.
  it("offers Sign in in the sheet while signed out, back to this page, as the larger screens' menu does", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<SiteBarClient {...props} you={null} />);
    await user.click(within(bar()).getByRole("button", { name: "Menu" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    expect(within(sheet).getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login?next=%2Fb%2Fmedia");
    unmount();
    render(<SiteBarClient {...props} />);
    await user.click(within(bar()).getByRole("button", { name: "Menu" }));
    expect(within(screen.getByRole("dialog", { name: "Menu" })).queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("leaves the layout editor off a board that can't be edited, as My board (#643)", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...props} admin />);
    await user.click(within(bar()).getByRole("button", { name: "Menu" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    within(sheet).getByRole("button", { name: "Customize" });
    expect(within(sheet).queryByRole("button", { name: "Edit this dashboard" })).toBeNull();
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

  it("offers an admin the layout editor and the portal in the sheet", async () => {
    const user = userEvent.setup();
    render(
      <EditModeProvider isAdmin>
        <SiteBarClient {...props} admin />
      </EditModeProvider>
    );
    await user.click(within(bar()).getByRole("button", { name: "Menu" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    within(sheet).getByRole("button", { name: "Customize" });
    within(sheet).getByRole("button", { name: "Edit this dashboard" });
    expect(within(sheet).getByRole("link", { name: "Admin portal" }).getAttribute("href")).toBe("/admin");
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

    await user.click(searchTab);
    await user.click(within(screen.getByRole("dialog", { name: "Search" })).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
    expect(document.activeElement).toBe(searchTab);
  });

  it("gives a visitor Settings, and leaves out what the site has off", () => {
    render(<SiteBarClient {...props} you={null} searchField={false} pages={[{ id: "help", name: "Help", href: "/help", glyph: "help", current: false }]} />);
    expect(tabs()).toEqual(["Home", "Menu", "Settings"]);
  });
});
