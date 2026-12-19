import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditModeProvider } from "@/components/EditMode";
import SiteBarClient, { type SiteBarProps } from "./SiteBarClient";
import { SiteNavigateContext } from "./navigate";
import { CustomizeProvider, useCustomize } from "@/components/Customize";

// The site bar (#640): search in the middle, one menu on the right.
const push = vi.fn();
// Where the account's changes stand (#1043).
const sync = vi.hoisted(() => ({ state: "saved" as string }));
// An app's icon reads the look's surface.
vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
  useAccountSyncStatus: () => ({ state: sync.state, tooLarge: null, waiting: { keys: [], kept: [] } }),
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

// An admin's says it finds settings too (#875).
const field = () => screen.getByRole("combobox", { name: /^Search apps, bookmarks, boards and pages/ });

// The site bar's Menu, not the bottom bar's of the same name (#793), which
// CSS hides on a wide screen and jsdom doesn't.
const siteMenu = () =>
  screen.getAllByRole("button", { name: /^Menu/ }).find((b) => !b.closest('nav[aria-label="Main"]'))!;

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
    // This tab is left where it was, the keyboard in the field (#794): it
    // was on nothing when the tab was come back to.
    expect(document.activeElement).toBe(field());
    expect(field().getAttribute("aria-expanded")).toBe("false");
  });

  it("brings the result the arrows reach into sight, in a list that scrolls itself", async () => {
    const seen: string[] = [];
    const was = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this.id);
    };
    try {
      const user = userEvent.setup();
      render(<SiteBarClient {...base} />);
      await user.type(field(), "p");
      const list = screen.getByRole("listbox", { name: "Results" });
      // The field's popup scrolls, not a box around it (axe's
      // scrollable-region-focusable).
      expect(list.className).toContain("overflow-y-auto");
      expect(list.parentElement!.className).not.toContain("overflow-y-auto");
      await user.keyboard("{ArrowDown}{ArrowDown}");
      const options = within(list).getAllByRole("option");
      expect(seen.at(-1)).toBe(options[2].id);
    } finally {
      Element.prototype.scrollIntoView = was;
    }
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

  it("leaves / and Ctrl K to the browser where the field isn't shown (#656)", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
    try {
      render(<SiteBarClient {...base} />);
      const before = document.activeElement;
      await user.keyboard("/");
      expect(document.activeElement).toBe(before);
      const e = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true });
      window.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("leaves the field out when the site hides it, keeping the menu", () => {
    render(<SiteBarClient {...base} searchField={false} />);
    expect(screen.queryByRole("search")).toBeNull();
    screen.getByRole("button", { name: "Menu, Kim Lee" });
  });

  // Where the admin puts the field (#672): first in the bar on the left,
  // next to the menu on the right, with its results dropping from the same
  // side. jsdom lays nothing out, so this reads the classes that place them.
  it.each([
    ["left", true, "left-6", false],
    ["center", false, "-translate-x-1/2", true],
    ["right", false, "right-6", false],
  ] as const)("puts the field %s, and its results under it", async (align, first, resultsAt, menuShares) => {
    const user = userEvent.setup();
    render(<SiteBarClient {...base} searchAlign={align} />);
    const search = screen.getByRole("search");
    expect(search.classList.contains("order-first")).toBe(first);
    const menuGroup = screen.getByRole("button", { name: "Menu, Kim Lee" }).closest("[data-pill]")!.parentElement!;
    expect(menuGroup.classList.contains("flex-1")).toBe(menuShares);
    expect(menuGroup.classList.contains("flex-none")).toBe(!menuShares);
    await user.type(field(), "p");
    // The panel the list sits in is what is placed.
    expect(screen.getByRole("listbox", { name: "Results" }).closest(`[class*="${resultsAt}"]`)).not.toBeNull();
  });
});

describe("an admin's search (#669)", () => {
  const adminIndex = { ...base.index, admin: { first: true } };

  it("goes to a setting through the admin's frame, which may hold the way out", async () => {
    const user = userEvent.setup();
    const calls: [string, string | undefined][] = [];
    let allow = false;
    render(
      <SiteNavigateContext.Provider
        value={(href, card) => {
          calls.push([href, card]);
          return allow;
        }}
      >
        <SiteBarClient {...base} admin index={adminIndex} current="admin" />
      </SiteNavigateContext.Provider>
    );
    await user.type(field(), "time zone");
    await user.keyboard("{Enter}");
    expect(calls).toEqual([["/admin/general", "settings-card-site"]]);
    // Held: the frame goes itself once it may.
    expect(push).not.toHaveBeenCalled();
    allow = true;
    await user.type(field(), "backup");
    await user.keyboard("{Enter}");
    expect(calls[1]).toEqual(["/admin/backup", undefined]);
    expect(push).toHaveBeenCalledWith("/admin/backup");
  });

  it("names the setting's card in the address from outside the admin", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...base} admin index={{ ...base.index, admin: { first: false } }} />);
    await user.type(field(), "time zone");
    await user.keyboard("{Enter}");
    expect(push).toHaveBeenCalledWith("/admin/general#settings-card-site");
  });

  // #875: the field's name left the settings out, and every admin result
  // wore the admin's shield, Sonarr too.
  it("says it finds settings, and shows an integration by its logo and a channel by a bell", async () => {
    const user = userEvent.setup();
    const own = [
      { id: "integration:sonarr", label: "Sonarr", where: "Integration", href: "/admin/integrations?edit=sonarr", words: "sonarr", kind: "setting" as const, icon: "sonarr" },
      { id: "channel:c1", label: "Phone", where: "Alert channel", href: "/admin/alerts?edit=c1", words: "telegram", kind: "setting" as const, channel: true as const },
    ];
    // jsdom has no image decoding, which the logo asks for.
    Object.defineProperty(HTMLImageElement.prototype, "decode", { value: () => Promise.resolve(), configurable: true });
    render(<SiteBarClient {...base} admin index={{ ...base.index, admin: { first: true, own } }} current="admin" />);
    expect(field().getAttribute("aria-label")).toBe("Search apps, bookmarks, boards and pages, and settings");
    await user.type(field(), "sonarr");
    const sonarr = await screen.findByRole("option", { name: /^Sonarr/ });
    const shield = "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z";
    expect([...sonarr.querySelectorAll("svg path")].map((p) => p.getAttribute("d"))).not.toContain(shield);
    await user.clear(field());
    await user.type(field(), "phone");
    const phone = await screen.findByRole("option", { name: /^Phone/ });
    expect(phone.querySelector("svg path")?.getAttribute("d")).toMatch(/^M6 8a6 6 0 0 1 12 0/);
  });

  // #875: "sonarr" listed Inbound webhooks with no reason, and "api key" 6
  // of 28 integrations with no "more".
  it("says why a page was found, and how many more matched", async () => {
    const user = userEvent.setup();
    const own = Array.from({ length: 10 }, (_, i) => ({
      id: `integration:b${i}`, label: `Box ${i}`, where: "Integration", href: `/admin/integrations?edit=b${i}`, words: "api key", kind: "setting" as const,
    }));
    render(<SiteBarClient {...base} admin index={{ ...base.index, admin: { first: true, own } }} current="admin" />);
    await user.type(field(), "sonarr");
    const webhooks = await screen.findByRole("option", { name: /^Inbound webhooks/ });
    expect(webhooks.textContent).toContain("Events pushed in by Sonarr");
    await user.clear(field());
    await user.type(field(), "api key");
    const admin = await screen.findByRole("group", { name: /^Admin, \d+ more not listed$/ });
    expect(within(admin).getAllByRole("option")).toHaveLength(6);
    expect(admin.textContent).toMatch(/\d+ more\. Type more to narrow it down\./);
  });

  it("marks the Admin portal in the menu while in the admin", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...base} admin index={adminIndex} current="admin" />);
    await user.click(screen.getByRole("button", { name: "Menu, Kim Lee" }));
    expect(screen.getByRole("link", { name: "Admin portal" }).getAttribute("aria-current")).toBe("page");
  });
});

describe("the palette's actions (#546)", () => {
  const request = { integration: "portainer", service: "portainer", action: "restart", endpoint: 1, container: "c".repeat(12) };
  const ACTIONS = [
    { id: "r", label: "Restart plex", meta: "Portainer · Up 2 hours", on: "Portainer", words: "restart plex portainer up 2 hours container", destructive: true, endpoint: "/api/monitor/action", request },
    { id: "s", label: "Start backup", meta: "Portainer · Exited", words: "start backup portainer exited container", destructive: false, endpoint: "/api/monitor/action", request: { ...request, action: "start" } },
  ];
  let posted: unknown[];
  beforeEach(() => {
    posted = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/monitor/palette") return Response.json({ actions: ACTIONS });
        if (url.startsWith("/api/monitor/palette/request?q=")) {
          const q = decodeURIComponent(url.split("q=")[1]);
          return Response.json({
            actions: [
              {
                id: "seerr:request:movie:438631",
                label: "Request “Dune” (2021)",
                meta: "Seerr · movie",
                words: `request ${q} dune`,
                destructive: false,
                endpoint: "/api/monitor/action",
                request: { integration: "seerr", service: "seerr", action: "request", mediaType: "movie", mediaId: 438631 },
              },
            ],
          });
        }
        if (url === "/api/monitor/action") {
          posted.push(JSON.parse(String(init!.body)));
          return Response.json({ ok: true });
        }
        return Response.json({});
      })
    );
  });
  const admin = { ...base, admin: true, index: { ...base.index, actions: true } };

  it("runs a destructive one on a second Enter, and Escape takes the first back", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...admin} />);
    await user.type(field(), "restart plex");
    await screen.findByRole("option", { name: /Restart plex/ });
    await user.keyboard("{Enter}");
    // On which, as the line it replaces said (#1138).
    screen.getByRole("option", { name: /Restart plex on Portainer\?.*Press again to confirm/ });
    expect(posted).toEqual([]);
    await user.keyboard("{Escape}");
    screen.getByRole("option", { name: /^Restart plexPortainer/ });
    expect((field() as HTMLInputElement).value).toBe("restart plex");
    await user.keyboard("{Enter}{Enter}");
    expect(posted).toEqual([request]);
    await screen.findByText("Done: Restart plex.");
  });

  it("runs an action once, however many times Enter is pressed while it runs (#656)", async () => {
    const user = userEvent.setup();
    let finish!: () => void;
    const real = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (url === "/api/monitor/action") {
        posted.push(JSON.parse(String(init!.body)));
        await new Promise<void>((r) => (finish = r));
        return Response.json({ ok: true });
      }
      return real(url, init);
    });
    render(<SiteBarClient {...admin} />);
    await user.type(field(), "start backup");
    await screen.findByRole("option", { name: /Start backup/ });
    await user.keyboard("{Enter}{Enter}{Enter}");
    expect(posted).toHaveLength(1);
    finish();
    await screen.findByText("Done: Start backup.");
  });

  it("runs an action the search only offered once it's chosen, not on Enter as it stands (#656)", async () => {
    const user = userEvent.setup();
    // No web search: the offered action is all there is, and stands first.
    render(<SiteBarClient {...admin} index={{ ...admin.index, search: { engine: "custom", customUrl: "", bangs: [] } }} />);
    // "backup" names no verb: the action is offered.
    await user.type(field(), "backup");
    await screen.findByRole("option", { name: /Start backup/ });
    await user.keyboard("{Enter}");
    expect(posted).toEqual([]);
    // Chosen, it runs.
    await user.keyboard("{ArrowDown}{ArrowUp}{Enter}");
    expect(posted).toEqual([{ ...request, action: "start" }]);
  });

  it("runs one that undoes itself on the first Enter", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...admin} />);
    await user.type(field(), "start backup");
    await screen.findByRole("option", { name: /Start backup/ });
    await user.keyboard("{Enter}");
    expect(posted).toEqual([{ ...request, action: "start" }]);
  });

  it("asks Seerr as a request is typed, and requests the title picked", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...admin} />);
    await user.type(field(), "request dune");
    await screen.findByRole("option", { name: /Request “Dune” \(2021\)/ });
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u) === "/api/monitor/palette/request?q=dune")).toBe(true);
    await user.keyboard("{Enter}");
    expect(posted).toEqual([{ integration: "seerr", service: "seerr", action: "request", mediaType: "movie", mediaId: 438631 }]);
    await screen.findByText("Done: Request “Dune” (2021).");
  });

  it("asks a visitor's search for none", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...base} />);
    await user.type(field(), "restart plex");
    expect(vi.mocked(fetch).mock.calls.some(([u]) => u === "/api/monitor/palette")).toBe(false);
  });
});

describe("the pill's home link (#679)", () => {
  it("goes home in one click, marked when you're there", () => {
    const { unmount } = render(<SiteBarClient {...base} />);
    const pill = screen.getByRole("button", { name: "Menu, Kim Lee" }).closest("[data-pill]") as HTMLElement;
    const home = within(pill).getByRole("link", { name: "Home" });
    expect(home.getAttribute("href")).toBe("/");
    expect(home.getAttribute("aria-current")).toBe("page");
    unmount();
    const elsewhere = base.boards.map((b) => ({ ...b, current: b.id === "media" }));
    render(<SiteBarClient {...base} boards={elsewhere} />);
    expect(within(screen.getByRole("button", { name: "Menu, Kim Lee" }).closest("[data-pill]") as HTMLElement).getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBeNull();
  });

  it("leads to a member's start board, or to the first board when none is at /", () => {
    const boards = [
      { id: "media", name: "Media", href: "/b/media", glyph: "board" as const, current: false },
      { id: "lab", name: "Lab", href: "/b/lab", glyph: "board" as const, current: false },
    ];
    render(<SiteBarClient {...base} boards={boards} />);
    const pill = screen.getByRole("button", { name: "Menu, Kim Lee" }).closest("[data-pill]") as HTMLElement;
    expect(within(pill).getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/b/media");
  });

  it("isn't there when no board is open to the viewer", () => {
    render(<SiteBarClient {...base} boards={[]} />);
    const pill = screen.getByRole("button", { name: "Menu, Kim Lee" }).closest("[data-pill]") as HTMLElement;
    expect(within(pill).queryByRole("link")).toBeNull();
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
    expect(within(menu).getAllByRole("link").map((l) => l.textContent)).toEqual(["Home", "Media", "Status", "My account"]);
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

  // #773: Tab past Sign out lands on the page, under the panel.
  it("closes when focus moves out of it", async () => {
    const user = userEvent.setup();
    render(
      <>
        <SiteBarClient {...base} />
        <a href="/weather">Weather</a>
      </>
    );
    await user.click(screen.getByRole("button", { name: "Menu, Kim Lee" }));
    const menu = screen.getByRole("navigation", { name: "Site menu" });
    // Moving within the menu keeps it open.
    act(() => within(menu).getByRole("link", { name: "Media" }).focus());
    expect(screen.queryByRole("navigation", { name: "Site menu" })).not.toBeNull();
    act(() => within(menu).getByRole("button", { name: "Sign out" }).focus());
    act(() => screen.getByRole("link", { name: "Weather" }).focus());
    expect(screen.queryByRole("navigation", { name: "Site menu" })).toBeNull();
  });

  // #635: the bell, while an admin has members' notifications on.
  it("rings a little bell on the menu with what's new, and lists Notifications", async () => {
    const user = userEvent.setup();
    const { container } = render(<SiteBarClient {...base} unread={3} />);
    const button = screen.getByRole("button", { name: "Menu, Kim Lee, 3 new notifications" });
    expect(container.querySelectorAll("[data-bell]")).toHaveLength(2);
    await user.click(button);
    const menu = screen.getByRole("navigation", { name: "Site menu" });
    expect(within(menu).getByRole("link", { name: /^Notifications/ }).getAttribute("href")).toBe("/notifications");
    within(menu).getByText("3 new");
  });

  it("has no bell while they're off, nor one with nothing new", async () => {
    const user = userEvent.setup();
    const { container, rerender } = render(<SiteBarClient {...base} unread={null} />);
    expect(container.querySelector("[data-bell]")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Menu, Kim Lee" }));
    expect(within(screen.getByRole("navigation", { name: "Site menu" })).queryByRole("link", { name: /^Notifications/ })).toBeNull();
    rerender(<SiteBarClient {...base} unread={0} />);
    expect(container.querySelector("[data-bell]")).toBeNull();
  });

  it("offers a visitor Settings and Sign in, back to this page", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...base} you={null} here="/status" />);
    await user.click(siteMenu());
    const menu = screen.getByRole("navigation", { name: "Site menu" });
    expect(within(menu).getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/account");
    expect(within(menu).getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login?next=%2Fstatus");
  });

  it("marks My board as only theirs (#643)", async () => {
    const user = userEvent.setup();
    render(<SiteBarClient {...base} boards={[...base.boards, { id: "@mine", name: "My board", href: "/mine", glyph: "board", current: false, note: "Only you" }]} />);
    await user.click(siteMenu());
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
    await user.click(siteMenu());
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

// #1043: pinning a favorite offline said nothing outside My account.
describe("a change that hasn't reached the account", () => {
  afterEach(() => {
    sync.state = "saved";
  });

  it("marks the avatar, quietly, in the site bar and the bottom bar, and says so to a screen reader", () => {
    const { container, unmount } = render(<SiteBarClient {...base} />);
    expect(container.querySelectorAll("[data-unsaved]")).toHaveLength(0);
    unmount();
    sync.state = "unsent";
    const again = render(<SiteBarClient {...base} />);
    expect(again.container.querySelectorAll("[data-unsaved]")).toHaveLength(2);
    expect(siteMenu().textContent).toContain("a change not saved to your account yet");
    expect(screen.getByRole("link", { name: /^My account/ }).textContent).toContain("a change not saved to your account yet");
    // In one piece of text with the label: a part of its own in the tab's
    // column was read "My account , a change not saved…".
    expect(within(screen.getByRole("link", { name: /^My account/ })).getByText("My account, a change not saved to your account yet").className).toContain("sr-only");
  });

  it("isn't marked while a change is only on its way, nor for a visitor", () => {
    sync.state = "saving";
    const { container, unmount } = render(<SiteBarClient {...base} />);
    expect(container.querySelectorAll("[data-unsaved]")).toHaveLength(0);
    unmount();
    sync.state = "unsent";
    const visitor = render(<SiteBarClient {...base} you={null} />);
    expect(visitor.container.querySelectorAll("[data-unsaved]")).toHaveLength(0);
  });
});
