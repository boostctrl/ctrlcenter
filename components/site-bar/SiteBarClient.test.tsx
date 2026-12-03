import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditModeProvider } from "@/components/EditMode";
import SiteBarClient, { type SiteBarProps } from "./SiteBarClient";
import { CustomizeProvider, useCustomize } from "@/components/Customize";

// The site bar (#640): search in the middle, one menu on the right.
const push = vi.fn();
// An app's icon reads the look's surface.
vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push, refresh: () => {}, replace: () => {} }),
}));

const base: SiteBarProps = {
  index: {
    apps: [
      { id: "plex", name: "Plex", subtitle: "Movies", url: "https://plex.example", icon: "", tags: [] },
      { id: "pihole", name: "Pi-hole", subtitle: "DNS", url: "https://pihole.example", icon: "", tags: [] },
    ],
    bookmarks: [],
    boards: [{ id: "media", name: "Media", href: "/b/media" }],
    pages: [{ id: "status", name: "Status", href: "/status" }],
    search: { engine: "duckduckgo", customUrl: "", bangs: [] },
  },
  searchField: true,
  backdrop: "fade",
  boards: [
    { id: "home", name: "Home", href: "/", glyph: "board", current: true },
    { id: "media", name: "Media", href: "/b/media", glyph: "board", current: false },
  ],
  pages: [{ id: "status", name: "Status", href: "/status", glyph: "status", current: false }],
  you: { name: "Kim Lee", initials: "KL" },
  admin: false,
  onBoard: true,
  here: "/",
  current: "board:home",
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

const field = () => screen.getByRole("combobox", { name: "Search apps, bookmarks, boards and pages" });

describe("the site bar's search", () => {
  it("lists what matches under the field, and Enter opens the first", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...base} />);
    expect(field().getAttribute("aria-expanded")).toBe("false");
    await user.type(field(), "p");
    const list = screen.getByRole("listbox", { name: "Results" });
    expect(field().getAttribute("aria-expanded")).toBe("true");
    // Each option's label, past its icon.
    expect(within(list).getAllByRole("option").map((o) => o.querySelector(".truncate")!.textContent)).toEqual([
      "Plex",
      "Pi-hole",
      "Search DuckDuckGo for “p”",
    ]);
    expect(field().getAttribute("aria-activedescendant")).toBe(within(list).getAllByRole("option")[0].id);
    await user.keyboard("{Enter}");
    expect(opened).toEqual(["https://plex.example"]);
    expect((field() as HTMLInputElement).value).toBe("");
  });

  it("moves through the results with the arrows, and goes to a page in this tab", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...base} />);
    await user.type(field(), "stat");
    await user.keyboard("{ArrowDown}{ArrowUp}");
    const options = screen.getAllByRole("option");
    expect(options[0].getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{Enter}");
    expect(push).toHaveBeenCalledWith("/status");
    expect(opened).toEqual([]);
  });

  it("opens from anywhere with Ctrl K or /, and Escape clears it", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...base} />);
    await user.keyboard("{Control>}k{/Control}");
    expect(document.activeElement).toBe(field());
    await user.type(field(), "plex");
    await user.keyboard("{Escape}");
    expect((field() as HTMLInputElement).value).toBe("");
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("/");
    expect(document.activeElement).toBe(field());
  });

  it("leaves the field out when the site hides it, keeping the menu", () => {
    render(<SiteBarClient {...base} searchField={false} />);
    expect(screen.queryByRole("search")).toBeNull();
    screen.getByRole("button", { name: "Menu, Kim Lee" });
  });
});

describe("the site bar's menu", () => {
  it("holds the boards and pages, and what is yours, and closes on Escape", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...base} />);
    const button = screen.getByRole("button", { name: "Menu, Kim Lee" });
    await user.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("navigation", { name: "Site menu" });
    expect(within(menu).getAllByRole("link").map((l) => l.textContent)).toEqual(["Home", "Media", "Status", "You"]);
    expect(within(menu).getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBe("page");
    within(menu).getByText("Kim Lee");
    within(menu).getByRole("button", { name: "Sign out" });
    // Their own Customize (#643), not the layout editor: a member can't
    // edit the board.
    within(menu).getByRole("button", { name: "Customize" });
    expect(within(menu).queryByRole("button", { name: "Edit this dashboard" })).toBeNull();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("navigation", { name: "Site menu" })).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("offers a visitor Settings and Sign in, back to this page", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...base} you={null} here="/status" />);
    await user.click(screen.getByRole("button", { name: "Menu" }));
    const menu = screen.getByRole("navigation", { name: "Site menu" });
    expect(within(menu).getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/you");
    expect(within(menu).getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login?next=%2Fstatus");
  });

  it("marks My board as only theirs (#643)", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...base} boards={[...base.boards, { id: "@mine", name: "My board", href: "/mine", glyph: "board", current: false, note: "Only you" }]} />);
    await user.click(screen.getByRole("button", { name: /^Menu/ }));
    expect(screen.getByRole("link", { name: /^My board, ?Only you$/ }).getAttribute("href")).toBe("/mine");
  });

  it("turns Customize on from the menu, for anyone on a board (#643)", async () => {
    const user = userEvent.setup();
    const Shown = () => <p>{useCustomize().on ? "Customizing" : "Not customizing"}</p>;
    render(
      <CustomizeProvider>
        <SiteBarClient {...base} you={null} />
        <Shown />
      </CustomizeProvider>
    );
    await user.click(screen.getByRole("button", { name: /^Menu/ }));
    // A visitor's too: pinning needs no account.
    await user.click(screen.getByRole("button", { name: "Customize" }));
    screen.getByText("Customizing");
    expect(screen.queryByRole("button", { name: "Edit this dashboard" })).toBeNull();
  });

  it("lets an admin edit the board for everyone, which shows the bar as locked", async () => {
    const user = userEvent.setup();
    render(
      <EditModeProvider isAdmin>
        <SiteBarClient {...base} admin />
      </EditModeProvider>
    );
    await user.click(screen.getByRole("button", { name: "Menu, Kim Lee" }));
    within(screen.getByRole("navigation", { name: "Site menu" })).getByRole("link", { name: "Admin portal" });
    await user.click(screen.getByRole("button", { name: "Edit this dashboard" }));
    screen.getByText("Site bar · always shown");
    expect(screen.getByRole("link", { name: "Search settings" }).getAttribute("href")).toBe("/admin/general#settings-card-search");
  });
});
