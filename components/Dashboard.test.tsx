import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { NoPrefsOfTheirs, PrefsProvider, type DefaultTheme } from "./PrefsProvider";
import { ViewAsAccount } from "./SiteHref";
import { EditModeProvider, useEditMode } from "./EditMode";
import { CustomizeProvider, useCustomize } from "./Customize";
import { CustomizeToggle } from "./widgets/PhoneFavorites";
import type { HomeData } from "@/lib/widgets/data";

const router = vi.hoisted(() => ({ push: () => {}, refresh: () => {}, replace: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));
vi.mock("./admin/settingsApi", () => ({ saveBoardLayout: vi.fn(async () => {}), createWidget: vi.fn(), duplicateWidget: vi.fn(), deleteWidget: vi.fn(async () => {}) }));

const { default: Dashboard } = await import("./Dashboard");

const DEFAULT_THEME: DefaultTheme = {
  mode: "dark",
  design: "glass",
  scene: "aurora",
  font: "jakarta",
  accentFrom: "#a5f3fc",
  accentTo: "#4ade80",
};

const DATA = {
  apps: [],
  bookmarks: [],
  search: {},
  groups: [],
  initialDate: "",
  initialGreeting: "",
  initialWeather: null,
  initialForecast: null,
  initialNow: "2026-12-14T12:00:00Z",
  weatherEnabled: false,
  statusEnabled: false,
  statusApps: {},
  instances: { "notes-1": { type: "notes", title: "House rules", content: "Be kind." } },
  labels: { "notes-1": "House rules" },
  names: { "notes-1": "House rules" },
  nodes: {},
  systemStats: {},
  integrationTiles: {},
  apiViews: {},
} as unknown as HomeData;

// The site's menu, as the site bar has it: a choice closes it, and goes
// with it. Favorites' Customize toggle, which stays.
function Menu() {
  const [open, setOpen] = useState(false);
  const { setEditing } = useEditMode();
  const customize = useCustomize();
  return (
    <>
      <button type="button" data-site-menu aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Menu
      </button>
      {open && (
        <nav aria-label="Site menu" onClick={(e) => (e.target as HTMLElement).closest("button") && setOpen(false)}>
          <button type="button" onClick={() => setEditing(true)}>
            Edit this dashboard
          </button>
          <button type="button" aria-pressed={customize.on} onClick={() => customize.set(!customize.on)}>
            Customize
          </button>
        </nav>
      )}
      <section aria-label="Favorites">
        <CustomizeToggle />
      </section>
    </>
  );
}

// Choose from the menu, as a keyboard does.
async function choose(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole("button", { name: "Menu" }));
  await user.click(within(screen.getByRole("navigation", { name: "Site menu" })).getByRole("button", { name }));
}

const escape = () =>
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });

function mount() {
  return render(
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
      <EditModeProvider isAdmin>
        <CustomizeProvider>
          <Menu />
          <main>
            <Dashboard boardId="home" isHome widgets={[{ id: "notes-1", type: "notes", span: 24, hidden: false }]} data={DATA} />
          </main>
        </CustomizeProvider>
      </EditModeProvider>
    </PrefsProvider>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.matchMedia = ((query: string) =>
    ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

describe("Dashboard's layout editor", () => {
  it("says it has closed (#796)", async () => {
    const user = userEvent.setup();
    mount();
    await choose(user, "Edit this dashboard");
    expect(screen.getByRole("toolbar", { name: "Layout editor" })).toBeTruthy();
    escape();
    expect(screen.queryByRole("toolbar", { name: "Layout editor" })).toBeNull();
    expect(document.querySelector("[aria-live='polite']")?.textContent).toBe("Left the layout editor.");
  });

  // #1087: it stayed at the end of the board until the page reloaded.
  it("takes back its closing words a few seconds after saying them", async () => {
    const user = userEvent.setup();
    mount();
    await choose(user, "Edit this dashboard");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      escape();
      const live = () => document.querySelector("[aria-live='polite']")?.textContent;
      expect(live()).toBe("Left the layout editor.");
      act(() => vi.advanceTimersByTime(4_000));
      expect(live()).toBe("Left the layout editor.");
      act(() => vi.advanceTimersByTime(1_000));
      expect(live()).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  // #794: the menu item that opened it went with the menu, and Done went
  // with the editor: the focus fell to the page each time.
  it("takes the keyboard to the first card as it opens, and back to Menu as it closes", async () => {
    const user = userEvent.setup();
    mount();
    await choose(user, "Edit this dashboard");
    expect(document.activeElement).toBe(screen.getByRole("group", { name: "House rules" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Menu" }));
    await choose(user, "Edit this dashboard");
    escape();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Menu" }));
  });
});

describe("Customize (#794)", () => {
  it("takes the keyboard to its banner from the menu, and back to Menu with Done", async () => {
    const user = userEvent.setup();
    mount();
    await choose(user, "Customize");
    const banner = screen.getByRole("status");
    expect(banner.textContent).toMatch(/^Customizing\./);
    expect(document.activeElement).toBe(banner);
    await user.click(within(banner).getByRole("button", { name: "Done" }));
    expect(screen.queryByText("Customizing.")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Menu" }));
  });

  // The review of #819: chosen from the Menu by a finger, the focus went to
  // the banner without moving the page, and on a phone scrolled to a
  // board's foot it stayed out of sight.
  it("brings its banner into view when it's chosen from the menu", async () => {
    const user = userEvent.setup();
    const asked: (ScrollIntoViewOptions | boolean | undefined)[] = [];
    const was = Element.prototype.getBoundingClientRect;
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (how?: ScrollIntoViewOptions | boolean) {
      if (this.getAttribute("role") === "status") asked.push(how);
    };
    Element.prototype.getBoundingClientRect = function () {
      return this.getAttribute("role") === "status" ? ({ top: -400, bottom: -360 } as DOMRect) : was.call(this);
    };
    try {
      mount();
      await choose(user, "Customize");
      expect(document.activeElement).toBe(screen.getByRole("status"));
      // Brought into view, whether or not a keyboard's ring would have
      // brought it (this file's matchMedia asks for reduced motion).
      expect(asked).toContainEqual({ block: "nearest", behavior: "auto" });
    } finally {
      Element.prototype.getBoundingClientRect = was;
      Element.prototype.scrollIntoView = scroll;
    }
  });

  // Favorites' Customize stays where it was pressed: the keyboard stays on
  // it, on and off.
  it("leaves the keyboard on a toggle that stays", async () => {
    const user = userEvent.setup();
    mount();
    const toggle = within(screen.getByRole("region", { name: "Favorites" })).getByRole("button", { name: "Customize" });
    await user.click(toggle);
    expect(screen.getByRole("status").textContent).toMatch(/^Customizing\./);
    expect(document.activeElement).toBe(toggle);
    await user.click(toggle);
    expect(screen.queryByText("Customizing.")).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });
});

// #1220: Customize named the card above "Upcoming" "Calendar", its type.
describe("Customize's names for the cards", () => {
  it("are what each is headed, with the editor's kept for the editor", async () => {
    const user = userEvent.setup();
    render(
      <PrefsProvider
        defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }}
        weatherEnabled={false}
        defaultTheme={DEFAULT_THEME}
        account={{ id: "sam", name: "Sam" }}
      >
        <EditModeProvider isAdmin>
          <CustomizeProvider>
            <Menu />
            <Dashboard
              boardId="home"
              isHome
              ownHome
              widgets={[{ id: "cal", type: "calendar", span: 24, hidden: false }]}
              data={{ ...DATA, labels: { cal: "Calendar" }, names: { cal: "Upcoming" }, nodes: { cal: <p>Bin day</p> } } as unknown as HomeData}
            />
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    await choose(user, "Customize");
    screen.getByRole("button", { name: "Hide Upcoming" });
    await choose(user, "Edit this dashboard");
    screen.getByRole("group", { name: "Calendar" });
  });
});

// #1056: an app pinned offline on one device as the other hid it ended up
// pinned and hidden, and showed in the Favorites row, on a phone too, while
// My account listed it under Hidden.
describe("Dashboard's favorites", () => {
  it("leave out an app hidden from this person's dashboard", () => {
    const app = (id: string, name: string) => ({ id, name, subtitle: "", url: `https://${id}.lan`, icon: "", onBoards: true, group: "media", tags: [] });
    window.localStorage.setItem("ctrlcenter:favorites", JSON.stringify(["plex", "jellyfin"]));
    window.localStorage.setItem("ctrlcenter:dashboard", JSON.stringify({ hiddenApps: ["plex"], hiddenGroups: [] }));
    render(
      <PrefsProvider
        defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }}
        weatherEnabled={false}
        defaultTheme={DEFAULT_THEME}
        account={{ id: "sam", name: "Sam" }}
      >
        <EditModeProvider isAdmin={false}>
          <CustomizeProvider>
            <Dashboard
              boardId="home"
              isHome
              widgets={[{ id: "favorites", type: "favorites", span: 24, hidden: false }]}
              data={{ ...DATA, apps: [app("plex", "Plex"), app("jellyfin", "Jellyfin")] } as unknown as HomeData}
            />
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    const row = screen.getAllByRole("region", { name: "Favorites" });
    for (const r of row) {
      expect(r.textContent).toContain("Jellyfin");
      expect(r.textContent).not.toContain("Plex");
    }
  });
});

// #1205: with nothing pinned, Favorites sat on the editor's grid as an
// unseen 0×0 Tab stop, neither a card nor under "Not on the live page".
describe("Dashboard's editor with nothing pinned", () => {
  it("lists Favorites under Not on the live page, saying why", () => {
    const app = { id: "plex", name: "Plex", subtitle: "", url: "https://plex.lan", icon: "", onBoards: true, group: "media", tags: [] };
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <EditModeProvider isAdmin initialEditing>
          <CustomizeProvider>
            <Dashboard
              boardId="home"
              isHome
              widgets={[
                { id: "favorites", type: "favorites", span: 24, hidden: false },
                { id: "apps-1", type: "apps", span: 24, hidden: false },
              ]}
              data={{ ...DATA, apps: [app], instances: { "apps-1": { type: "apps", title: "Apps", filter: {} } } } as unknown as HomeData}
            />
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    expect(document.body.textContent).toContain("Plex");
    expect(screen.queryByRole("region", { name: "Favorites" })).toBeNull();
    expect(document.body.textContent).toContain("Nothing pinned yet; on a phone it offers Customize");
  });
});

// #1213: the editor's bar was 39 Tab presses away.
describe("Dashboard's editor, by keyboard", () => {
  it("skips from the first Tab stop to Add widget", async () => {
    const user = userEvent.setup();
    mount();
    await choose(user, "Edit this dashboard");
    const skip = screen.getByRole("button", { name: "Skip to the editor's tools" });
    await user.click(skip);
    expect(document.activeElement?.textContent).toBe("Add widget");
  });
});

// #1218: a member on a phone looked in Customize for a way to move a card.
describe("Customize's banner, signed in", () => {
  it("points to My board for moving and resizing cards", async () => {
    const user = userEvent.setup();
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME} account={{ id: "sam", name: "Sam" }}>
        <EditModeProvider isAdmin={false}>
          <CustomizeProvider>
            <Menu />
            <main>
              <Dashboard boardId="home" isHome widgets={[{ id: "notes-1", type: "notes", span: 24, hidden: false }]} data={DATA} />
            </main>
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    await choose(user, "Customize");
    const banner = screen.getByRole("status");
    expect(banner.textContent).toContain("To move or resize cards, make My board on My account.");
    expect(within(banner).getByRole("link", { name: "My board" }).getAttribute("href")).toBe("/account?section=dashboard");
  });
});

// #1206: a member's Favorites keep their place in View as, saying whose
// they are; a visitor's board is as a new one gets it, with no row there.
describe("Favorites in View as", () => {
  const app = { id: "plex", name: "Plex", subtitle: "", url: "https://plex.lan", icon: "", onBoards: true, group: "media", tags: [] };
  const viewing = (account: string, favorites: object = {}) => (
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
      <EditModeProvider isAdmin={false}>
        <CustomizeProvider locked>
          <NoPrefsOfTheirs name="">
            <ViewAsAccount account={account}>
              <Dashboard
                boardId="home"
                isHome
                widgets={[
                  { id: "favorites", type: "favorites", span: 24, hidden: false, ...favorites },
                  { id: "apps", type: "apps", span: 24, hidden: false },
                ]}
                data={{ ...DATA, apps: [app], instances: { apps: { type: "apps", title: "", filter: { type: "all" } } } } as unknown as HomeData}
              />
            </ViewAsAccount>
          </NoPrefsOfTheirs>
        </CustomizeProvider>
      </EditModeProvider>
    </PrefsProvider>
  );

  it("is a row for a member, and none for a visitor on a larger screen", () => {
    window.localStorage.setItem("ctrlcenter:favorites", JSON.stringify(["plex"]));
    const { unmount } = render(viewing("sam"));
    screen.getByText(/Their favorites go here/);
    unmount();
    render(viewing("~visitor"));
    expect(screen.queryByText(/Their favorites go here/)).toBeNull();
    expect(screen.getByRole("region", { name: "Favorites" }).className).toContain("md:hidden");
  });

  it("keeps no height or space for a visitor's, where there's nothing to show", () => {
    const cell = (account: string) => {
      const { container, unmount } = render(viewing(account, { height: 400, space: { bottom: 40 } }));
      const el = container.querySelector("[aria-label='Favorites']")!.closest<HTMLElement>(".lg\\:col-span-24")!;
      const has = [el.style.height, el.dataset.spaceBottom];
      unmount();
      return has;
    };
    expect(cell("sam")).toEqual(["400px", "40"]);
    expect(cell("~visitor")).toEqual(["", undefined]);
  });
});

// #1206: the editor lays the board out with the admin's own pins.
describe("Favorites in the layout editor", () => {
  const app = { id: "plex", name: "Plex", subtitle: "", url: "https://plex.lan", icon: "", onBoards: true, group: "media", tags: [] };
  const edit = async (visibility: "public" | "private") => {
    window.localStorage.setItem("ctrlcenter:favorites", JSON.stringify(["plex"]));
    const user = userEvent.setup();
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <EditModeProvider isAdmin initialEditing>
          <CustomizeProvider>
            <Dashboard
              boardId="home"
              isHome
              boards={[{ id: "home", name: "Home", visibility }]}
              widgets={[
                { id: "favorites", type: "favorites", span: 24, hidden: false },
                { id: "notes-1", type: "notes", span: 24, hidden: false },
              ]}
              data={{ ...DATA, apps: [app] } as unknown as HomeData}
            />
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    await user.click(screen.getByRole("group", { name: "Favorites" }));
    return { user, bar: screen.getByRole("toolbar", { name: "Favorites controls" }) };
  };

  it("are said to be your own, with the board as a visitor beside them where one can open it", async () => {
    const { bar } = await edit("public");
    expect(bar.textContent).toContain("These are your pins");
    expect(within(bar).getByRole("link", { name: "View as a visitor" }).getAttribute("href")).toBe("/admin/view-as/~visitor/b/home");
    expect(screen.getByRole("group", { name: "House rules" }).textContent).not.toContain("your own");
    cleanup();
    expect(within((await edit("private")).bar).queryByRole("link", { name: "View as a visitor" })).toBeNull();
  });

  it("has View as a visitor wait for the layout to be saved, from the Board menu too", async () => {
    const { user, bar } = await edit("public");
    await user.click(within(bar).getByRole("button", { name: "Narrow Favorites" }));
    await user.click(screen.getByRole("button", { name: "Board: Home" }));
    const link = within(screen.getByRole("dialog", { name: "Boards" })).getByRole("link", { name: "View as a visitor" });
    const press = createEvent.click(link);
    fireEvent(link, press);
    expect(press.defaultPrevented).toBe(true);
    expect(link.textContent).toBe("Saving first…");
    // Before the save settles, and it leaves.
    cleanup();
  });
});

// #1182: other boards' widgets read as hidden on this one.
describe("Dashboard's editor, what's not on the live page", () => {
  it("folds away what's on other boards, says which, and tells two tiles apart", () => {
    const tile = (visibility: string) => ({ type: "integration", integration: "pihole", view: "glance", visibility });
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <EditModeProvider isAdmin initialEditing>
          <CustomizeProvider>
            <Dashboard
              boardId="home"
              isHome
              elsewhere={{ "notes-1": ["Kitchen", "Hall"] }}
              widgets={[
                { id: "notes-1", type: "notes", span: 8, hidden: true },
                { id: "t1", type: "integration", span: 8, hidden: true },
                { id: "t2", type: "integration", span: 8, hidden: true },
              ]}
              data={{ ...DATA, instances: { ...DATA.instances, t1: tile("admin"), t2: tile("public") }, labels: { ...DATA.labels, t1: "Pi-hole", t2: "Pi-hole" } } as unknown as HomeData}
            />
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    const folded = screen.getByText("1 widget on another board").closest("details")!;
    expect(folded.open).toBe(false);
    expect(folded.textContent).toContain("On Kitchen, Hall");
    const entry = (id: string) => document.querySelector(`[data-widget-id="${id}"]`)!;
    expect(folded.contains(entry("t1"))).toBe(false);
    expect(entry("t1").textContent).toMatch(/^Pi-holefor adminsHidden/);
    expect(entry("t2").textContent).toMatch(/^Pi-holefor everyoneHidden/);
  });
});

// #830: several cards selected, and done to as one; and a card copied.
describe("Dashboard's editor with several cards selected", () => {
  const ids = ["a", "b", "c", "d"];
  const data = {
    ...DATA,
    instances: Object.fromEntries(ids.map((id) => [id, { type: "notes", title: `Card ${id}`, content: id }])),
    labels: Object.fromEntries(ids.map((id) => [id, `Card ${id}`])),
  } as unknown as HomeData;
  const rows = () => ids.map((id) => ({ id, type: "notes" as const, span: 6, hidden: false }));
  const ui = (d: HomeData = data) => (
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
      <EditModeProvider isAdmin initialEditing>
        <CustomizeProvider>
          <Dashboard boardId="home" isHome widgets={rows()} data={d} />
        </CustomizeProvider>
      </EditModeProvider>
    </PrefsProvider>
  );
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({ media: query, matches: query.includes("min-width"), addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  });
  // jsdom has no scrolling.
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {};
  });
  const card = (id: string) => screen.getByRole("group", { name: `Card ${id}` });
  const order = () => [...document.querySelectorAll("[data-widget-id]")].map((e) => e.getAttribute("data-widget-id")).join("");
  const selected = () => [...document.querySelectorAll("[data-selected]")].map((e) => e.getAttribute("data-widget-id")).join("");
  const spans = () => ids.map((id) => /lg:col-span-(\d+)/.exec(card(id).className)?.[1]);

  it("adds with Shift, by mouse or keyboard, and moves them as one, one Undo for all", () => {
    render(ui());
    fireEvent.click(card("a"));
    fireEvent.click(card("c"), { shiftKey: true });
    expect(selected()).toBe("ac");
    expect(screen.getAllByRole("toolbar", { name: "2 cards controls" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Move 2 cards later" }));
    expect(order()).toBe("bdac");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(order()).toBe("abcd");
    // The keyboard's way, and out again.
    fireEvent.keyDown(card("d"), { key: "Enter", shiftKey: true });
    expect(selected()).toBe("acd");
    fireEvent.keyDown(card("d"), { key: "Enter", shiftKey: true });
    expect(selected()).toBe("ac");
    fireEvent.keyDown(card("a"), { key: "ArrowLeft" });
    expect(order()).toBe("acbd");
    // A plain press is one card again.
    fireEvent.click(card("b"));
    expect(selected()).toBe("b");
  });

  it("resizes and hides them together, each one Undo", () => {
    render(ui());
    fireEvent.click(card("a"));
    fireEvent.click(card("b"), { metaKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Half" }));
    expect(spans()).toEqual(["12", "12", "6", "6"]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(spans()).toEqual(["6", "6", "6", "6"]);
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.getAllByRole("group", { name: /^Card/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getAllByRole("group", { name: /^Card/ })).toHaveLength(4);
  });

  it("selects several without a key to hold, from More", () => {
    render(ui());
    fireEvent.click(card("a"));
    fireEvent.click(screen.getByRole("button", { name: "Select more" }));
    fireEvent.click(card("b"));
    fireEvent.click(card("d"));
    expect(selected()).toBe("abd");
    fireEvent.click(card("b"));
    expect(selected()).toBe("ad");
    fireEvent.click(screen.getByRole("button", { name: "Done selecting" }));
    fireEvent.click(card("c"));
    expect(selected()).toBe("c");
  });

  it("copies a card right after it, as large, and focuses the copy once it's drawn", async () => {
    const { duplicateWidget } = await import("./admin/settingsApi");
    vi.mocked(duplicateWidget).mockResolvedValue({ id: "e", type: "notes", title: "Card a", content: "a" });
    const { rerender } = render(ui());
    fireEvent.click(card("a"));
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    await act(async () => {});
    expect(duplicateWidget).toHaveBeenCalledWith("a");
    rerender(ui({ ...data, instances: { ...data.instances, e: { type: "notes", title: "Card a", content: "a" } }, labels: { ...data.labels, e: "Card a 2" } } as unknown as HomeData));
    expect(order()).toBe("aebcd");
    expect(selected()).toBe("e");
    expect(document.activeElement?.getAttribute("data-widget-id")).toBe("e");
  });

  it("takes a copy away for good when it's undone, unless it's been configured", async () => {
    const { duplicateWidget, deleteWidget } = await import("./admin/settingsApi");
    vi.mocked(duplicateWidget).mockResolvedValue({ id: "e", type: "notes", title: "Card a", content: "a" });
    vi.mocked(deleteWidget).mockClear();
    render(ui({ ...data, instances: { ...data.instances, e: { type: "notes", title: "Card a", content: "a" } }, labels: { ...data.labels, e: "Card a 2" } } as unknown as HomeData));
    fireEvent.click(card("a"));
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    await act(async () => {});
    expect(order()).toBe("aebcd");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await act(async () => {});
    expect(deleteWidget).toHaveBeenCalledExactlyOnceWith("e");
    expect(order()).toBe("abcd");
  });

  it("steps each from its own size, sets them all the same by a width, and puts each back on Escape", () => {
    render(ui());
    fireEvent.click(card("a"));
    fireEvent.click(screen.getByRole("button", { name: "Half" }));
    fireEvent.click(card("b"), { shiftKey: true });
    expect(screen.getByRole("toolbar", { name: "2 cards controls" }).textContent).toContain("Mixed");
    fireEvent.click(screen.getByRole("button", { name: "Widen 2 cards" }));
    expect(spans()).toEqual(["13", "7", "6", "6"]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    // By the edge: one size for both, until Escape.
    const edge = screen.getByRole("slider", { name: "2 cards width" });
    fireEvent.pointerDown(edge, { button: 0, clientX: 0 });
    fireEvent.pointerMove(edge, { clientX: 5 });
    const [a, b] = spans();
    expect(a).toBe(b);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(spans()).toEqual(["12", "6", "6", "6"]);
    // b has the controls and is a quarter already: a is made one too.
    fireEvent.click(screen.getByRole("button", { name: "A quarter" }));
    expect(spans()).toEqual(["6", "6", "6", "6"]);
  });

  it("ends Select more with the selection", () => {
    render(ui());
    fireEvent.click(card("a"));
    fireEvent.click(screen.getByRole("button", { name: "Select more" }));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(selected()).toBe("");
    fireEvent.click(card("a"));
    fireEvent.click(card("b"));
    expect(selected()).toBe("b");
  });

  it("says why a card couldn't be copied", async () => {
    const { duplicateWidget } = await import("./admin/settingsApi");
    vi.mocked(duplicateWidget).mockRejectedValue(new Error("At most 64 widgets"));
    render(ui());
    fireEvent.click(card("a"));
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    expect((await screen.findByRole("alert")).textContent).toBe("At most 64 widgets");
    expect(order()).toBe("abcd");
  });
});
