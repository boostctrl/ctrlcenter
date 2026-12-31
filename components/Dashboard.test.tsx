import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MY_BOARD_ID } from "@/lib/my-board-ids";
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { NoPrefsOfTheirs, PrefsProvider, type DefaultTheme } from "./PrefsProvider";
import { ViewAsAccount } from "./SiteHref";
import { EditModeProvider, useEditMode } from "./EditMode";
import { CUSTOMIZE_FOR_KEY, CustomizeProvider, useCustomize } from "./Customize";
import { CustomizeToggle } from "./widgets/PhoneFavorites";
import { FOLDS_KEY } from "./areaFolds";
import { HeldBack } from "./useHeldPage";
import { StatusProvider } from "./StatusProvider";
import { newInstance } from "@/lib/schema";
import type { HomeData } from "@/lib/widgets/data";
import type { Audience } from "@/lib/schema/audience";

const router = vi.hoisted(() => ({ push: (href: string) => void href, refresh: () => {}, replace: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));
vi.mock("./admin/settingsApi", () => ({
  saveBoardLayout: vi.fn(async () => {}),
  saveBoards: vi.fn(async () => {}),
  createBoard: vi.fn(),
  createWidget: vi.fn(),
  duplicateWidget: vi.fn(),
  deleteWidget: vi.fn(async () => {}),
  fetchWidgetForEditing: vi.fn(() => new Promise(() => {})),
  saveWidget: vi.fn(async () => {}),
}));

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
  names: { "notes-1": "House rules" },
  nodes: {},
  systemStats: {},
  integrationTiles: {}, appFigures: {},
  apiViews: {},
} as unknown as HomeData;

// The site's menu, as the site bar has it: a choice closes it, and goes
// with it. Its Customize opens either side (#1389). Favorites' Customize
// toggle, which stays.
function Menu() {
  const [open, setOpen] = useState(false);
  const customize = useCustomize();
  const { leaveFor } = useEditMode();
  return (
    <>
      {/* As a result of the site's search goes somewhere (#1392). */}
      <button type="button" onClick={() => leaveFor(() => router.push("/found"))}>
        Found
      </button>
      <button type="button" data-site-menu aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Menu
      </button>
      {open && (
        <nav aria-label="Site menu" onClick={(e) => (e.target as HTMLElement).closest("button") && setOpen(false)}>
          <button type="button" aria-pressed={customize.open} onClick={customize.toggle}>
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

// One side of Customize's switch (#1389).
const sideButton = (name: "Just for me" | "For everyone") => within(screen.getByRole("group", { name: "Who sees your changes" })).getByRole("button", { name });

// Customize at For everyone, the layout editor, from the menu: where it
// opens when that's where they were last, or by its switch.
async function edit(user: ReturnType<typeof userEvent.setup>) {
  await choose(user, "Customize");
  if (!screen.queryByRole("toolbar", { name: "Layout editor" })) await user.click(sideButton("For everyone"));
}

// What Customize's bar says.
const bar = () => document.querySelector<HTMLElement>("[data-customize-said]")!;

const escape = () =>
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });

function mount(initialEditing = false) {
  return render(
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
      <EditModeProvider isAdmin initialEditing={initialEditing}>
        <CustomizeProvider>
          <Menu />
          <main>
            <Dashboard boardId="home" isHome boards={[{ id: "home", name: "", visibility: "public" }]} widgets={[{ id: "notes-1", type: "notes", span: 24, hidden: false }]} data={DATA} />
          </main>
        </CustomizeProvider>
      </EditModeProvider>
    </PrefsProvider>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.matchMedia = ((query: string) =>
    ({ matches: !query.includes("max-width"), media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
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
    await edit(user);
    expect(screen.getByRole("toolbar", { name: "Layout editor" })).toBeTruthy();
    escape();
    expect(screen.queryByRole("toolbar", { name: "Layout editor" })).toBeNull();
    expect(document.querySelector("[aria-live='polite']")?.textContent).toBe("Left the layout editor.");
  });

  // #1087: it stayed at the end of the board until the page reloaded.
  it("takes back its closing words a few seconds after saying them", async () => {
    const user = userEvent.setup();
    mount();
    await edit(user);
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
  // with the editor: the focus fell to the page each time. #1389: it was on
  // the first card, and the Help's first Tab, Skip to the editor's tools,
  // was a Shift Tab back.
  it("takes the keyboard to For everyone as it opens, a Tab from Skip to the editor's tools, and back to Menu as it closes", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(CUSTOMIZE_FOR_KEY, "everyone");
    mount();
    await choose(user, "Customize");
    expect(document.activeElement).toBe(sideButton("For everyone"));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Skip to the editor's tools" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Menu" }));
    await choose(user, "Customize");
    escape();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Menu" }));
  });

  // From the search on another page (#1481), what had the keyboard went with
  // that page.
  it("takes the keyboard to For everyone where its address opened it, unless something has it", () => {
    const { unmount } = mount(true);
    expect(document.activeElement).toBe(sideButton("For everyone"));
    unmount();
    const typing = document.body.appendChild(document.createElement("input"));
    typing.focus();
    mount(true);
    expect(document.activeElement).toBe(typing);
    typing.remove();
  });
});

// #1389: Customize and Edit this dashboard, one over the other in an
// admin's menu, with nothing to tell them apart or say whom a change is for.
describe("Customize's two sides, for an admin", () => {
  const editor = () => screen.queryByRole("toolbar", { name: "Layout editor" });
  const banner = () => screen.queryByText("Customizing.");
  const side = () => screen.getByRole("group", { name: "Who sees your changes" });

  it("opens at Just for me the first time, and where they were last after that", async () => {
    const user = userEvent.setup();
    mount();
    await choose(user, "Customize");
    expect(banner()).not.toBeNull();
    expect(editor()).toBeNull();
    expect(within(side()).getByRole("button", { name: "Just for me" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(sideButton("For everyone"));
    expect(window.localStorage.getItem(CUSTOMIZE_FOR_KEY)).toBe("everyone");
    // The menu's Customize closes the editor, as its Done does.
    await choose(user, "Customize");
    expect(editor()).toBeNull();
    await choose(user, "Customize");
    expect(editor()).not.toBeNull();
    expect(banner()).toBeNull();
    expect(within(side()).getByRole("button", { name: "For everyone" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("goes to For everyone with Customize closed, and to Just for me keeping the editor's Undo to come back to", async () => {
    const user = userEvent.setup();
    mount();
    await choose(user, "Customize");
    await user.click(sideButton("For everyone"));
    expect(banner()).toBeNull();
    expect(editor()).not.toBeNull();
    expect(document.activeElement).toBe(sideButton("For everyone"));
    await user.click(screen.getByRole("group", { name: "House rules" }));
    await user.click(screen.getByRole("button", { name: "Narrow House rules" }));
    expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", false);
    await user.click(sideButton("Just for me"));
    expect(editor()).toBeNull();
    expect(banner()).not.toBeNull();
    expect(document.activeElement).toBe(sideButton("Just for me"));
    // Its bar says itself: not an editor by another name.
    expect(document.querySelector("[aria-live='polite']")?.textContent).toBe(bar().textContent);
    // Back at For everyone, its Undo is there (#1389's try-out), and the
    // keyboard is on the switch, not a card.
    await user.click(sideButton("For everyone"));
    expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", false);
    await waitFor(() => expect(document.activeElement).toBe(sideButton("For everyone")));
    // Done lets it go.
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(editor()).toBeNull();
    await edit(user);
    expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", true);
  });

  // #1389's try-outs: For everyone wasn't true on a private board, nor For
  // admins on one shared with members; and the editor's side said whom its
  // changes were for only in the switch's words.
  it.each<["public" | "private", Audience | undefined, string, string, string]>([
    ["public", undefined, "For everyone", "Your changes here are for everyone who opens it, signed in or not.", "for everyone, choose For everyone"],
    ["private", { members: true }, "For members", "Your changes here are for everyone who opens it: every signed-in account.", "for members, choose For members"],
    ["private", { users: ["sam"], groups: ["family"] }, "For admins and 2 more", "Your changes here are for everyone who opens it: admins and 2 more.", "for admins and the 2 more who can open it, choose For admins and 2 more"],
    ["private", undefined, "For admins", "Your changes here are for everyone who opens it: admins only.", "for admins, choose For admins"],
  ])("names its other side for who opens a %s board (%o): %s", async (visibility, audience, label, line, banner) => {
    const user = userEvent.setup();
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <EditModeProvider isAdmin>
          <CustomizeProvider>
            <Menu />
            <main>
              <Dashboard boardId="lab" isHome={false} boards={[{ id: "lab", name: "Lab", visibility, audience }]} widgets={[{ id: "notes-1", type: "notes", span: 24, hidden: false }]} data={DATA} />
            </main>
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    await choose(user, "Customize");
    const sides = () => within(screen.getByRole("group", { name: "Who sees your changes" })).getAllByRole("button").map((b) => b.textContent);
    expect(sides()).toEqual(["Just for me", label]);
    expect(bar().textContent).toContain(`To move or resize cards ${banner}.`);
    // What's heard is the sentence, not the switch with it, and the bar,
    // focused, is called by it.
    expect(bar().textContent).not.toMatch(/Just for me/);
    expect(document.activeElement).toBe(screen.getByRole("group", { name: bar().textContent! }));
    expect(screen.queryByText(line)).toBeNull();
    await user.click(screen.getByRole("button", { name: label }));
    expect(editor()).not.toBeNull();
    expect(sides()).toEqual(["Just for me", label]);
    screen.getByText(line);
  });

  // #1250: a card's tag spoke of visitors on a board none can open, and an
  // Uptime card's counted nothing; and one app is named (#1481).
  it.each<["public" | "private", Audience | undefined, string | null]>([
    ["public", undefined, "2 not for visitors"],
    ["private", { members: true }, "c not for members"],
    ["private", { users: ["sam"] }, null],
    ["private", undefined, null],
  ])("counts what isn't for those a %s board (%o) is open to: %s", async (visibility, audience, kept) => {
    const user = userEvent.setup();
    const app = (id: string, more: object) => ({ id, name: id, url: `http://${id}.lan`, icon: "", group: "", tags: [], onBoards: true, monitor: true, private: true, ...more });
    const data = {
      ...DATA,
      apps: [app("a", { private: false }), app("b", { audience: { members: true } }), app("c", {}), app("d", {})],
      statusEnabled: true,
      statusApps: { "status-1": ["a", "b", "c"] },
      instances: { "status-1": { type: "status", id: "status-1", title: "Uptime", view: "list", range: "d1" } },
      names: { "status-1": "Uptime" },
    } as unknown as HomeData;
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <EditModeProvider isAdmin>
          <CustomizeProvider>
            <Menu />
            <main>
              <Dashboard boardId="lab" isHome={false} boards={[{ id: "lab", name: "Lab", visibility, audience }]} widgets={[{ id: "status-1", type: "status", span: 24, hidden: false }]} data={data} />
            </main>
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    await choose(user, "Customize");
    await user.click(within(screen.getByRole("group", { name: "Who sees your changes" })).getAllByRole("button")[1]);
    expect(document.getElementById("kept-status-1")?.textContent ?? null).toBe(kept && `· ${kept}`);
  });

  it("lets the editor's Undo go once Customize is closed from Just for me", async () => {
    const user = userEvent.setup();
    mount();
    await edit(user);
    await user.click(screen.getByRole("group", { name: "House rules" }));
    await user.click(screen.getByRole("button", { name: "Narrow House rules" }));
    await user.click(sideButton("Just for me"));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(banner()).toBeNull();
    await edit(user);
    expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", true);
  });

  // #1389's review: on the same page, it stays where it was scrolled while
  // in Just for me; and leaving the board lets the Undo go, as Done does.
  it("leaves the page where it's scrolled, coming back from Just for me", async () => {
    const user = userEvent.setup();
    const to = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    mount();
    await edit(user);
    await user.click(screen.getByRole("group", { name: "House rules" }));
    await user.click(screen.getByRole("button", { name: "Narrow House rules" }));
    await user.click(sideButton("Just for me"));
    to.mockClear();
    await user.click(sideButton("For everyone"));
    expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", false);
    await waitFor(() => expect(document.activeElement).toBe(sideButton("For everyone")));
    await act(() => new Promise((r) => requestAnimationFrame(r)));
    expect(to).not.toHaveBeenCalled();
    to.mockRestore();
  });

  it("lets the editor's Undo go when the board is left with Just for me open", async () => {
    const user = userEvent.setup();
    const { unmount } = mount();
    await edit(user);
    await user.click(screen.getByRole("group", { name: "House rules" }));
    await user.click(screen.getByRole("button", { name: "Narrow House rules" }));
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("button", { name: "Redo" })).toHaveProperty("disabled", false);
    await user.click(sideButton("Just for me"));
    unmount();
    mount();
    await edit(user);
    expect(screen.getByRole("button", { name: "Redo" })).toHaveProperty("disabled", true);
  });

  it("moves between its sides with the arrows, and chooses with Enter, so passing over one ends nothing", async () => {
    const user = userEvent.setup();
    mount();
    await choose(user, "Customize");
    await user.click(sideButton("For everyone"));
    await user.click(screen.getByRole("group", { name: "House rules" }));
    await user.click(screen.getByRole("button", { name: "Narrow House rules" }));
    sideButton("For everyone").focus();
    await user.keyboard("{ArrowLeft}");
    // The editor and its Undo are still there.
    expect(editor()).not.toBeNull();
    expect(document.activeElement).toBe(sideButton("Just for me"));
    expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", false);
    await user.keyboard("{Enter}");
    expect(editor()).toBeNull();
    expect(banner()).not.toBeNull();
    expect(document.activeElement).toBe(sideButton("Just for me"));
    await user.keyboard("{ArrowRight}");
    expect(editor()).toBeNull();
    await user.keyboard(" ");
    expect(editor()).not.toBeNull();
    expect(document.activeElement).toBe(sideButton("For everyone"));
  });

  it("opens Favorites' Customize at Just for me, wherever they were last", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(CUSTOMIZE_FOR_KEY, "everyone");
    mount();
    await user.click(within(screen.getByRole("region", { name: "Favorites" })).getByRole("button", { name: "Customize" }));
    expect(editor()).toBeNull();
    expect(banner()).not.toBeNull();
    expect(window.localStorage.getItem(CUSTOMIZE_FOR_KEY)).toBe("me");
  });

  it("names the board beside the switch in the editor", async () => {
    const user = userEvent.setup();
    mount();
    await edit(user);
    expect(side().closest("[data-customize-for]")?.nextElementSibling?.textContent).toBe("Board: this board");
  });
});

describe("Customize (#794)", () => {
  it("takes the keyboard to its banner from the menu, and back to Menu with Done", async () => {
    const user = userEvent.setup();
    mount();
    await choose(user, "Customize");
    const banner = document.querySelector<HTMLElement>("[data-customize-banner]")!;
    expect(banner.textContent).toContain("Customizing.");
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
      if (this.hasAttribute("data-customize-banner")) asked.push(how);
    };
    Element.prototype.getBoundingClientRect = function () {
      return this.hasAttribute("data-customize-banner") ? ({ top: -400, bottom: -360 } as DOMRect) : was.call(this);
    };
    try {
      mount();
      await choose(user, "Customize");
      expect(document.activeElement).toBe(document.querySelector("[data-customize-banner]"));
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
    expect(bar().textContent).toContain("Customizing.");
    expect(document.activeElement).toBe(toggle);
    await user.click(toggle);
    expect(screen.queryByText("Customizing.")).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });
});

// #1220: Customize named the card above "Upcoming" "Calendar", its type.
describe("Customize's names for the cards", () => {
  // #1392: the editor said "Calendar" still, so one card had two names.
  it("are what each is headed, on both its sides", async () => {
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
              data={{ ...DATA, names: { cal: "Upcoming" }, nodes: { cal: <p>Bin day</p> } } as unknown as HomeData}
            />
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    await choose(user, "Customize");
    screen.getByRole("button", { name: "Hide Upcoming" });
    await user.click(sideButton("For everyone"));
    screen.getByRole("group", { name: "Upcoming" });
  });
});

// With no apps on the site, "Nothing here yet" stood under a board's real
// cards (#1294).
describe("Dashboard with no apps on the site yet", () => {
  const page = (widgets: { id: string; type: "notes" | "greeting" | "headerCard" }[], empty: "add" | "plain" | "visitor" | "signIn") =>
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <EditModeProvider isAdmin>
          <CustomizeProvider>
            <Dashboard boardId="home" isHome empty={empty} widgets={widgets.map((w) => ({ ...w, span: 24, hidden: false }))} data={DATA} />
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
  const HEAD = [{ id: "greeting", type: "greeting" as const }, { id: "headerCard", type: "headerCard" as const }];
  const NOTE = { id: "notes-1", type: "notes" as const };

  it("asks for the first app where there's nothing but the greeting and the clock", () => {
    page(HEAD, "add");
    screen.getByRole("link", { name: "Add your first app or bookmark" });
  });

  // #1427: a bare "Nothing here yet" for everyone else, who may be the admin
  // not signed in yet.
  it("tells a member who adds them, and a visitor to sign in if that's them", () => {
    page(HEAD, "plain");
    screen.getByText("Apps and bookmarks show here once an admin adds them.");
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
    cleanup();
    page(HEAD, "visitor");
    screen.getByText(/If that's you, sign in to add the first\./);
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toMatch(/^\/login\?next=/);
  });

  it("says nothing of the kind under a card", () => {
    page([...HEAD, NOTE], "add");
    screen.getByText("Be kind.");
    expect(screen.queryByText(/Nothing here yet/)).toBeNull();
    cleanup();
    page([NOTE], "plain");
    expect(screen.queryByText(/Nothing here yet/)).toBeNull();
  });

  it("still tells a visitor there are apps to sign in for", () => {
    page([NOTE], "signIn");
    screen.getByText(/to see this dashboard's apps/);
  });
});

// #1343: My board had its title and no word on what goes on it, and a wall
// screen a small line in a corner.
describe("Dashboard with nothing on the board", () => {
  const PLEX = [{ id: "plex", name: "Plex", subtitle: "", url: "https://plex.lan", icon: "", onBoards: true, group: "media", tags: [] }];
  const page = (boardId: string, widgets: { id: string; type: "notes" | "greeting" | "favorites" }[], over: object = {}, apps: unknown[] = PLEX) =>
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <EditModeProvider isAdmin={false}>
          <CustomizeProvider>
            <Dashboard boardId={boardId} boardName="My board" isHome={false} empty="plain" widgets={widgets.map((w) => ({ ...w, span: 24, hidden: false }))} data={{ ...DATA, apps } as unknown as HomeData} {...over} />
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    ).container.querySelector("[data-empty-board]");
  const GREETING = { id: "greeting", type: "greeting" as const };

  it("says so under My board's title until it has a card, and not on another board with one", () => {
    expect(page(MY_BOARD_ID, [GREETING])?.textContent).toContain("Nothing on My board yet");
    cleanup();
    // As a new one is, its Favorites waiting for the first pin.
    expect(page(MY_BOARD_ID, [GREETING, { id: "favorites", type: "favorites" }])?.textContent).toContain("Nothing on My board yet");
    cleanup();
    expect(page(MY_BOARD_ID, [GREETING, { id: "notes-1", type: "notes" }])).toBeNull();
    cleanup();
    expect(page("kitchen", [GREETING])).toBeNull();
    cleanup();
    // A note of theirs that's still blank is on it, if not to be seen.
    const blank = { data: { ...DATA, apps: PLEX, instances: { "notes-1": { type: "notes", title: "", content: "" } } } as unknown as HomeData };
    expect(page(MY_BOARD_ID, [GREETING, { id: "notes-1", type: "notes" }], blank)?.textContent).toMatch(/^The card on My board has nothing in it right nowTo pin an app here, /);
  });

  // #1477: a grid of no height still took the page's gap, on both sides.
  it("leaves no room for the cards that aren't there", () => {
    const says = page("kitchen", [])!;
    const grid = says.parentElement!.querySelector(".grid")!;
    expect(grid.childNodes.length).toBe(0);
    expect(grid.className).toContain("empty:hidden");
  });

  // One of notes alone took ten minutes to lose a card taken off it.
  it("is drawn again each minute on a wall screen, whatever is on it", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ status: "ok" })));
    const refresh = vi.spyOn(router, "refresh");
    const minute = () => act(() => vi.advanceTimersByTimeAsync(60_000));
    page("kitchen", [{ id: "notes-1", type: "notes" }]);
    await minute();
    expect(refresh).not.toHaveBeenCalled();
    cleanup();
    page("kitchen", [{ id: "notes-1", type: "notes" }], { kiosk: true });
    await minute();
    expect(refresh).toHaveBeenCalledTimes(1);
    cleanup();
    refresh.mockRestore();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("says so in the middle of a wall screen, with apps on the site or none", () => {
    expect(page("kitchen", [], { kiosk: true })?.className).toContain("m-auto");
    cleanup();
    expect(page("kitchen", [], { kiosk: true }, [])?.className).toContain("m-auto");
    expect(screen.queryByText(/Nothing here yet/)).toBeNull();
    cleanup();
    // Not that there are apps for those who sign in.
    expect(page("kitchen", [], { kiosk: true, empty: "members" }, [])?.textContent).toMatch(/^Nothing here for visitors\./);
    expect(screen.queryByText(/people who sign in/)).toBeNull();
  });
});

// A calendar with an address, hidden for want of anything coming up, was said
// to have none (#1322).
describe("Dashboard's editor, a calendar that isn't on show", () => {
  it.each([
    ["https://calendar.test/a.ics", "Shown when it has content. Nothing’s coming up, and it’s set to hide then."],
    ["", "Shown when it has content. No calendar address yet: add it in its settings."],
    // Its holidays may be on another's card, which an address wouldn't change.
    ["", "Shown when it has content. It has no calendar address yet, and the rest of what it’s set to show isn’t coming up, or is on another calendar here.", undefined, ["holidays"]],
    // #1374: one that's slow isn't known to be empty.
    ["https://calendar.test/a.ics", "Shown when it has content. It hadn’t answered when this page opened, and it’s set to hide when nothing’s coming up.", ["cal"]],
  ])("says why, its address being %j", async (url, why, unanswered: string[] | undefined = undefined, sources: string[] = []) => {
    const user = userEvent.setup();
    const data = { ...DATA, instances: { cal: { type: "calendar", url, sources } }, names: { cal: "Upcoming" }, unanswered } as unknown as HomeData;
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <EditModeProvider isAdmin>
          <CustomizeProvider>
            <Menu />
            <Dashboard boardId="home" isHome widgets={[{ id: "cal", type: "calendar", span: 24, hidden: false }]} data={data} />
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    await edit(user);
    screen.getByText(why);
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

// The button pressed goes with its app, and took the keyboard's place on the
// page along: from the top again for each app unpinned.
describe("Dashboard's favorites, unpinned from the keyboard", () => {
  const app = (id: string, name: string) => ({ id, name, subtitle: "", url: `https://${id}.lan`, icon: "", onBoards: true, group: "media", tags: [] });
  // Both screens' lists are in a test's document: `at`, a phone's or a larger one's.
  const mountAt = (at: 0 | 1) => {
    window.localStorage.setItem("ctrlcenter:favorites", JSON.stringify(["plex", "jellyfin", "sonarr"]));
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <EditModeProvider isAdmin={false}>
          <CustomizeProvider initial>
            <Dashboard
              boardId="home"
              isHome
              widgets={[{ id: "favorites", type: "favorites", span: 24, hidden: false }, { id: "apps", type: "apps", span: 24, hidden: false }]}
              data={{ ...DATA, instances: { apps: newInstance("apps", "apps") }, apps: [app("plex", "Plex"), app("jellyfin", "Jellyfin"), app("sonarr", "Sonarr")] } as unknown as HomeData}
            />
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    return (name: string) => screen.getAllByRole("button", { name: `Unpin ${name}` })[at];
  };

  it.each([["a phone", 0], ["a larger screen", 1]] as const)("goes to the next one's on %s, then the one before, then Customize", async (_, at) => {
    window.history.replaceState(null, "", "/?customize=1");
    const user = userEvent.setup();
    const unpin = mountAt(at);
    const press = async (name: string) => {
      unpin(name).focus();
      await user.keyboard("{Enter}");
    };
    await press("Jellyfin");
    expect(document.activeElement).toBe(unpin("Sonarr"));
    await press("Sonarr");
    expect(document.activeElement).toBe(unpin("Plex"));
    await press("Plex");
    expect(document.activeElement).toBe(at === 0 ? screen.getAllByRole("button", { name: "Customize" })[0] : document.querySelector("[data-customize-banner]"));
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
    expect(document.body.textContent).toContain("You haven't pinned any. Someone who has sees theirs here");
  });
});

// #1213: the editor's bar was 39 Tab presses away.
describe("Dashboard's editor, by keyboard", () => {
  it("skips from the first Tab stop to Add widget", async () => {
    const user = userEvent.setup();
    mount();
    await edit(user);
    const skip = screen.getByRole("button", { name: "Skip to the editor's tools" });
    await user.click(skip);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add widget" }));
  });
});

// #1218: a member on a phone looked in Customize for a way to move a card.
describe("Customize's banner, signed in", () => {
  it("points to My board for cards of one's own", async () => {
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
    const banner = bar();
    expect(banner.textContent).toContain("To choose cards and their order, make My board on My account.");
    expect(within(banner).getByRole("link", { name: "My board" }).getAttribute("href")).toBe("/account?section=dashboard");
    // Theirs alone: no For everyone (#1389), wherever an admin was last.
    expect(screen.queryByRole("group", { name: "Who sees your changes" })).toBeNull();
  });

  // #1215: Escape did nothing, and Tab walked through a card that's hidden.
  it("ends on Escape, and leaves a hidden card's Show as its only Tab stop", async () => {
    const user = userEvent.setup();
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME} account={{ id: "sam", name: "Sam" }}>
        <EditModeProvider isAdmin={false}>
          <CustomizeProvider>
            <Menu />
            <main>
              <Dashboard boardId="home" isHome widgets={[{ id: "notes-1", type: "notes", span: 24, hidden: false }]} data={DATA} ownHome />
            </main>
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    await choose(user, "Customize");
    const card = () => screen.getByText("Be kind.").closest("[inert]");
    expect(card()).toBeNull();
    await user.click(screen.getByRole("button", { name: "Hide House rules" }));
    expect(card()).not.toBeNull();
    expect(screen.getByRole("button", { name: "Show House rules" }).closest("[inert]")).toBeNull();
    escape();
    expect(screen.queryByText("Customizing.")).toBeNull();
  });

  it("points an admin to For everyone, and My board to My account (#1389's try-out)", async () => {
    const user = userEvent.setup();
    const { unmount } = mount();
    await choose(user, "Customize");
    expect(bar().textContent).toContain("To move or resize cards for everyone, choose For everyone.");
    unmount();
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME} account={{ id: "sam", name: "Sam" }}>
        <EditModeProvider isAdmin={false}>
          <CustomizeProvider>
            <Menu />
            <main>
              <Dashboard boardId={MY_BOARD_ID} isHome={false} widgets={[{ id: "notes-1", type: "notes", span: 24, hidden: false }]} data={DATA} />
            </main>
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    await choose(user, "Customize");
    const banner = bar();
    expect(banner.textContent).toContain("To arrange My board, go to Your dashboard on My account.");
    expect(banner.textContent).not.toContain("make My board");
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
    expect(screen.getByRole("region", { name: "Favorites" }).className).toContain("off-phone:hidden");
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
    // On a busy machine the save was done before the press.
    const { saveBoardLayout } = await import("./admin/settingsApi");
    vi.mocked(saveBoardLayout).mockImplementationOnce(() => new Promise(() => {}));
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

// #1314: the second of two editors saved over the first without a word.
describe("Dashboard's editor, a board changed elsewhere", () => {
  const theirs = { sections: [{ id: "notes-1", type: "notes" as const, span: 6, hidden: false }] };
  const conflict = async () => {
    const { saveBoardLayout } = await import("./admin/settingsApi");
    vi.mocked(saveBoardLayout).mockClear();
    vi.mocked(saveBoardLayout).mockResolvedValueOnce({ layout: theirs, refused: true });
    const user = userEvent.setup();
    mount();
    await edit(user);
    await user.click(screen.getByRole("group", { name: "House rules" }));
    await user.click(screen.getByRole("button", { name: "Narrow House rules" }));
    const alert = await screen.findByRole("alert", {}, { timeout: 3000 });
    return { user, alert, saves: vi.mocked(saveBoardLayout).mock.calls };
  };

  it("says both changes can't be kept, and shows the newer board when it's chosen", async () => {
    const { user, alert, saves } = await conflict();
    expect(alert.textContent).toContain("This board was changed elsewhere meanwhile, and both changes can't be kept. Yours isn't saved yet.");
    // Done leads there rather than lose it.
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(document.activeElement).toBe(within(alert).getByRole("button", { name: "Show the newer one" }));
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(saves).toHaveLength(1);
    // The change is a step back, and the keyboard is on it.
    const undo = screen.getByRole("button", { name: "Undo" });
    expect(document.activeElement).toBe(undo);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(saves).toHaveLength(2), { timeout: 3000 });
    expect(saves[1][1].sections?.[0].span).toBe(23);
  });

  it("saves yours over it when that's chosen, and comes back for the choice after Done", async () => {
    const { saveBoardLayout } = await import("./admin/settingsApi");
    let answer: (a: Awaited<ReturnType<typeof saveBoardLayout>>) => void = () => {};
    vi.mocked(saveBoardLayout).mockClear();
    vi.mocked(saveBoardLayout).mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const user = userEvent.setup();
    mount();
    await edit(user);
    await user.click(screen.getByRole("group", { name: "House rules" }));
    await user.click(screen.getByRole("button", { name: "Narrow House rules" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(vi.mocked(saveBoardLayout)).toHaveBeenCalledTimes(1), { timeout: 3000 });
    await act(async () => answer({ layout: theirs, refused: true }));
    await user.click(within(screen.getByRole("alert")).getByRole("button", { name: "Keep mine" }));
    await waitFor(() => expect(vi.mocked(saveBoardLayout)).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(vi.mocked(saveBoardLayout).mock.lastCall?.[1].sections?.[0].span).toBe(23);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

// The change was thrown away without a word, on a board that still showed it.
describe("Dashboard's editor, Done with a change that couldn't be saved", () => {
  const failing = async (times: number) => {
    const { saveBoardLayout } = await import("./admin/settingsApi");
    vi.mocked(saveBoardLayout).mockClear();
    for (let i = 0; i < times; i++) vi.mocked(saveBoardLayout).mockRejectedValueOnce(new Error("Failed to save layout"));
    const user = userEvent.setup();
    mount();
    await edit(user);
    await user.click(screen.getByRole("group", { name: "House rules" }));
    await user.click(screen.getByRole("button", { name: "Narrow House rules" }));
    return { user, saves: vi.mocked(saveBoardLayout).mock.calls };
  };
  const failed = () => screen.findByText("Couldn't save", {}, { timeout: 3000 });
  const editor = () => screen.queryByRole("toolbar", { name: "Layout editor" });

  it("saves it again first, and leaves once it's saved", async () => {
    const { user, saves } = await failing(1);
    await failed();
    // Nothing's asked until Done.
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(editor()).toBeNull());
    expect(saves).toHaveLength(2);
    expect(saves[1][1].sections?.[0].span).toBe(23);
  });

  it("asks when it can't be, and puts the board back when it's left without it", async () => {
    const { user, saves } = await failing(3);
    await failed();
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Your last changes couldn't be saved. Leaving now loses them.");
    // The keyboard goes to what's asked, and back to where it was (#1392).
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep editing" })));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Done" }));
    expect(editor()).not.toBeNull();
    // The browser asks before a reload.
    const reload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(reload);
    expect(reload.defaultPrevented).toBe(true);
    await user.click(screen.getByRole("button", { name: "Done" }));
    await user.click(await screen.findByRole("button", { name: "Leave without them" }));
    expect(editor()).toBeNull();
    // As it was, and nothing more is sent.
    await edit(user);
    await user.click(screen.getByRole("group", { name: "House rules" }));
    await act(() => new Promise((r) => setTimeout(r, 700)));
    expect(saves).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: "Narrow House rules" }));
    await waitFor(() => expect(saves).toHaveLength(4), { timeout: 3000 });
    expect(saves[3][1].sections?.[0].span).toBe(23);
  });

  it("comes back to ask when it fails just after Done", async () => {
    const { user } = await failing(1);
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(editor()).toBeNull();
    await screen.findByRole("alert", {}, { timeout: 3000 });
    screen.getByRole("button", { name: "Leave without them" });
    expect(editor()).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep editing" }));
  });

  // Just for me, pressed first, opened Customize when they were next done.
  it.each([
    ["Try again", (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("button", { name: "Try again" }))],
    [
      "another change",
      async (user: ReturnType<typeof userEvent.setup>) => {
        await user.click(screen.getByRole("group", { name: "House rules" }));
        await user.click(screen.getByRole("button", { name: "Narrow House rules" }));
      },
    ],
  ])("lets go of Just for me by %s", async (_, stay) => {
    const { user } = await failing(2);
    await failed();
    await user.click(sideButton("Just for me"));
    await screen.findByRole("alert");
    await stay(user);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await screen.findByText("Saved", {}, { timeout: 3000 });
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(editor()).toBeNull());
    expect(screen.queryByText("Customizing.")).toBeNull();
  });

  it("still goes to Just for me when that's pressed again", async () => {
    const { user } = await failing(2);
    await failed();
    await user.click(sideButton("Just for me"));
    await screen.findByRole("alert");
    await user.click(sideButton("Just for me"));
    await waitFor(() => expect(editor()).toBeNull());
    screen.getByText("Customizing.");
  });

  // #1392: only another change, or Done, tried it again.
  it("saves it by Try again, and asks nothing", async () => {
    const { user, saves } = await failing(2);
    await failed();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(saves).toHaveLength(2));
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByText("Saved");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(saves[2][1].sections?.[0].span).toBe(23);
  });

  // Another change after one that failed: its save is waited for as well.
  it("asks by a link while a change after one that failed is still to be saved", async () => {
    const push = vi.spyOn(router, "push");
    const { user, saves } = await failing(2);
    await failed();
    await user.click(screen.getByRole("button", { name: "Narrow House rules" }));
    await user.click(screen.getByRole("button", { name: "Found" }));
    await screen.findByRole("alert");
    expect(saves[1][1].sections?.[0].span).toBe(22);
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
  });

  // #1392: another board from the menu, any link, or Back lost it without a
  // word.
  describe("going to another page", () => {
    const link = (href: string, more: Partial<HTMLAnchorElement> = {}) => {
      const a = Object.assign(document.createElement("a"), { href, textContent: href, ...more });
      document.querySelector("main")!.append(a);
      return a;
    };
    // Whether the page would have been left for it.
    const press = (a: HTMLElement, init: MouseEventInit = {}) => {
      let left = false;
      const see = (e: Event) => {
        left = !e.defaultPrevented;
        e.preventDefault();
      };
      document.addEventListener("click", see, { once: true });
      act(() => void a.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init })));
      document.removeEventListener("click", see);
      return left;
    };

    it("asks by a link, once it can't be saved, and goes there without it", async () => {
      const push = vi.spyOn(router, "push");
      const { user, saves } = await failing(3);
      // Until one has failed, a link is the router's.
      expect(press(link("/calendar"))).toBe(true);
      await failed();
      expect(press(link("/calendar?month=1"))).toBe(false);
      expect((await screen.findByRole("alert")).textContent).toContain("Leaving now loses them.");
      expect(saves).toHaveLength(2);
      expect(push).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Keep editing" }));
      expect(screen.queryByRole("alert")).toBeNull();
      press(link("/calendar"));
      await user.click(await screen.findByRole("button", { name: "Leave without them" }));
      expect(push.mock.calls).toEqual([["/calendar"]]);
      push.mockRestore();
    });

    it("goes there once what failed is saved, without asking", async () => {
      const push = vi.spyOn(router, "push");
      const { saves } = await failing(1);
      await failed();
      expect(press(link("/calendar"))).toBe(false);
      await waitFor(() => expect(push.mock.calls).toEqual([["/calendar"]]));
      expect(saves).toHaveLength(2);
      expect(screen.queryByRole("alert")).toBeNull();
      push.mockRestore();
    });

    it("leaves a new tab, another site, this page and what asks for itself alone", async () => {
      await failing(1);
      await failed();
      expect(press(link("/calendar"), { ctrlKey: true })).toBe(true);
      expect(press(link("/calendar", { target: "_blank" }))).toBe(true);
      expect(press(link("https://plex.example/"))).toBe(true);
      expect(press(link("#cards"))).toBe(true);
      const own = link("/view-as/visitor");
      own.setAttribute("data-saves-first", "");
      expect(press(own)).toBe(true);
      expect(screen.queryByRole("alert")).toBeNull();
    });

    // It stayed, with no word of why, and nothing to press.
    it("asks by View as a visitor", async () => {
      const { user, saves } = await failing(3);
      await failed();
      const view = async () => {
        await user.click(screen.getByRole("button", { name: /^Board: / }));
        await user.click(screen.getByRole("link", { name: "View as a visitor" }));
      };
      await view();
      await screen.findByRole("alert");
      expect(saves).toHaveLength(2);
      // The menu's out of its way.
      expect(screen.queryByRole("dialog", { name: "Boards" })).toBeNull();
      await user.click(screen.getByRole("button", { name: "Keep editing" }));
      expect(editor()).not.toBeNull();
      await view();
      await user.click(await screen.findByRole("button", { name: "Leave without them" }));
      // Come back to from there, without the steps to and from what's gone.
      expect(JSON.parse(window.sessionStorage.getItem("ctrlcenter:editor-session")!).session).toMatchObject({ undo: [], redo: [] });
    });

    it("asks by a result of the site's search", async () => {
      const push = vi.spyOn(router, "push");
      const { user } = await failing(2);
      await failed();
      await user.click(screen.getByRole("button", { name: "Found" }));
      await user.click(await screen.findByRole("button", { name: "Leave without them" }));
      expect(push.mock.calls).toEqual([["/found"]]);
      push.mockRestore();
    });

    // jsdom has listeners that capture hear first, and a browser doesn't: only
    // one in the root layout, over every page, is there before the router's.
    it("hears of Back from the root layout", () => {
      expect(readFileSync(join(__dirname, "..", "app/layout.tsx"), "utf8")).toContain("<HeldBack />");
    });

    it("asks by Back, with this page put back, and goes back without it", async () => {
      window.history.replaceState({ from: "before" }, "", "/calendar");
      window.history.pushState({ at: "editor" }, "", "/");
      const heard = vi.fn();
      // `heard` stands in for the router.
      render(<HeldBack />);
      const { user } = await failing(2);
      window.addEventListener("popstate", heard);
      try {
        await failed();
        act(() => window.history.back());
        await screen.findByRole("alert");
        expect(heard).not.toHaveBeenCalled();
        expect([window.location.pathname, window.history.state]).toEqual(["/", { at: "editor" }]);
        await user.click(screen.getByRole("button", { name: "Leave without them" }));
        await waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
        expect([window.location.pathname, window.history.state]).toEqual(["/calendar", { from: "before" }]);
      } finally {
        window.removeEventListener("popstate", heard);
        window.history.replaceState(null, "", "/");
      }
    });

    it("goes on to a board made meanwhile only once it's asked", async () => {
      const push = vi.spyOn(router, "push");
      const api = await import("./admin/settingsApi");
      vi.mocked(api.createBoard).mockResolvedValue({ board: { id: "den", name: "Den" } } as never);
      const { user } = await failing(2);
      await failed();
      await user.click(screen.getByRole("button", { name: /^Board: / }));
      await user.type(screen.getByLabelText("New board's name"), "Den{Enter}");
      await screen.findByRole("alert");
      expect(push).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Leave without them" }));
      expect(push.mock.calls).toEqual([["/b/den?edit=1"]]);
      push.mockRestore();
    });
  });

  // #1389's review: Just for me ends the editor as Done does.
  it("opens Just for me once what failed is saved, when that's what was pressed", async () => {
    const { user, saves } = await failing(1);
    await failed();
    await user.click(sideButton("Just for me"));
    await waitFor(() => expect(editor()).toBeNull());
    expect(saves).toHaveLength(2);
    expect(screen.queryByText("Customizing.")).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(sideButton("Just for me")));
    // With the editor's Undo kept for coming back, as without the retry.
    await user.click(sideButton("For everyone"));
    expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", false);
  });

  // #1392: Done, long after, opened Just for me.
  it("forgets Just for me once they've kept editing", async () => {
    const { user } = await failing(2);
    await failed();
    await user.click(sideButton("Just for me"));
    await user.click(await screen.findByRole("button", { name: "Keep editing" }));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Saved");
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(editor()).toBeNull();
    expect(screen.queryByText("Customizing.")).toBeNull();
  });

  it("leaves Just for me's bar for the editor when the save fails just after it", async () => {
    const { user } = await failing(1);
    await user.click(sideButton("Just for me"));
    expect(editor()).toBeNull();
    expect(screen.queryByText("Customizing.")).not.toBeNull();
    await screen.findByRole("alert", {}, { timeout: 3000 });
    expect(editor()).not.toBeNull();
    expect(screen.queryByText("Customizing.")).toBeNull();
    // The editor that came back is all that's open: leaving it leaves both.
    await user.click(screen.getByRole("button", { name: "Leave without them" }));
    expect(editor()).toBeNull();
    expect(screen.queryByText("Customizing.")).toBeNull();
  });

  it("stays out when a later change's save, on its way, has it too", async () => {
    const { saveBoardLayout } = await import("./admin/settingsApi");
    let fail = () => {};
    const { user, saves } = await failing(0);
    vi.mocked(saveBoardLayout).mockImplementationOnce(() => new Promise((_, reject) => (fail = () => reject(new Error("Failed to save layout")))));
    await waitFor(() => expect(saves).toHaveLength(1), { timeout: 3000 });
    await user.click(screen.getByRole("button", { name: "Narrow House rules" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(editor()).toBeNull();
    await act(async () => fail());
    await waitFor(() => expect(saves).toHaveLength(2), { timeout: 3000 });
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(saves[1][1].sections?.[0].span).toBe(22);
    expect(editor()).toBeNull();
  });
});

// #1392: what was typed there was lost without a question, by any way out.
describe("Dashboard's editor, a card's settings that couldn't be saved", () => {
  const note = (id: string) => ({ id, type: "notes" as const, visibility: "public" as const, title: `Card ${id}`, content: id });
  const data = {
    ...DATA,
    instances: { a: note("a"), b: note("b") },
    names: { a: "Card a", b: "Card b" },
  } as unknown as HomeData;
  afterEach(async () => {
    const api = await import("./admin/settingsApi");
    vi.mocked(api.fetchWidgetForEditing).mockReset();
    vi.mocked(api.saveWidget).mockReset().mockResolvedValue();
  });
  const editor = () => screen.queryByRole("toolbar", { name: "Layout editor" });
  const panel = (card = "a") => screen.queryByRole("dialog", { name: new RegExp(`^Card ${card}`) });
  const title = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Card title" });
  const inPanel = (name: string | RegExp) => within(panel()!).getByRole("button", { name });
  // Card a's settings open, typed in, not saved, and typed in again.
  const failing = async (times: number) => {
    const api = await import("./admin/settingsApi");
    vi.mocked(api.fetchWidgetForEditing).mockImplementation(async (id) => ({ widget: note(id), groups: [], tags: [], integrations: [], boards: ["Home"] }) as never);
    const save = vi.mocked(api.saveWidget).mockReset().mockResolvedValue();
    for (let i = 0; i < times; i++) save.mockRejectedValueOnce(new Error("Failed to save the widget"));
    Element.prototype.scrollIntoView = () => {};
    const user = userEvent.setup();
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <EditModeProvider isAdmin initialEditing>
          <CustomizeProvider>
            <Menu />
            <main>
              <Dashboard boardId="home" isHome widgets={["a", "b"].map((id) => ({ id, type: "notes" as const, span: 12, hidden: false }))} data={data} />
            </main>
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    await user.click(screen.getByRole("group", { name: "Card a" }));
    await user.click(screen.getByRole("button", { name: /^Configure/ }));
    await user.type(await screen.findByRole("textbox", { name: "Card title" }), "!");
    await user.click(inPanel("Save now"));
    await within(panel()!).findByText("Couldn't save");
    await user.type(title(), "?");
    return { user, sent: () => save.mock.calls.map(([w]) => (w as { title?: string }).title) };
  };
  const ways: [string, (user: ReturnType<typeof userEvent.setup>) => Promise<unknown>][] = [
    ["its Close", (user) => user.click(inPanel(/^Close/))],
    ["Escape", (user) => user.keyboard("{Escape}")],
    ["the editor's Done", (user) => user.click(within(editor()!).getByRole("button", { name: "Done" }))],
    ["Just for me", (user) => user.click(sideButton("Just for me"))],
    ["a link", (user) => user.click(screen.getByRole("button", { name: "Found" }))],
    [
      "another card's Configure",
      async (user) => {
        await user.click(screen.getByRole("group", { name: "Card b" }));
        await user.click(screen.getByRole("button", { name: /^Configure/ }));
      },
    ],
  ];

  it.each(ways)("asks by %s, once they've been tried again", async (_, leave) => {
    const push = vi.spyOn(router, "push");
    const { user, sent } = await failing(2);
    await leave(user);
    const asks = await within(panel()!).findByRole("alert");
    expect(asks.textContent).toContain("Your last changes couldn't be saved. Leaving now loses them.");
    expect(sent()).toEqual(["Card a!", "Card a!?"]);
    expect(document.activeElement).toBe(inPanel("Keep editing"));
    await user.click(inPanel("Keep editing"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(title().value).toBe("Card a!?");
    expect(editor()).not.toBeNull();
    expect(push).not.toHaveBeenCalled();
    // Saved from there, nothing's asked, nor goes where they were going.
    await user.click(inPanel("Try again"));
    await within(panel()!).findByText("Saved");
    expect(panel()).not.toBeNull();
    expect(editor()).not.toBeNull();
    push.mockRestore();
  });

  it("lets go of Just for me by typing on, and goes there when it's pressed again", async () => {
    const { user } = await failing(3);
    await user.click(sideButton("Just for me"));
    await within(panel()!).findByRole("alert");
    await user.type(title(), "!");
    expect(screen.queryByRole("alert")).toBeNull();
    await within(panel()!).findByText("Couldn't save", {}, { timeout: 3000 });
    await user.click(inPanel("Try again"));
    await within(panel()!).findByText("Saved");
    await user.click(within(editor()!).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(editor()).toBeNull());
    expect(screen.queryByText("Customizing.")).toBeNull();
  });

  it.each(ways)("goes by %s without them when that's chosen, and sends nothing more", async (way, leave) => {
    const push = vi.spyOn(router, "push");
    const { user, sent } = await failing(2);
    await leave(user);
    await user.click(await screen.findByRole("button", { name: "Leave without them" }));
    expect(panel()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    if (way.startsWith("another")) await waitFor(() => expect(panel("b")).not.toBeNull());
    expect(editor() === null).toBe(way === "the editor's Done" || way === "Just for me");
    expect(screen.queryByText("Customizing.") !== null).toBe(way === "Just for me");
    expect(push.mock.calls).toEqual(way === "a link" ? [["/found"]] : []);
    await act(() => new Promise((r) => setTimeout(r, 700)));
    expect(sent()).toHaveLength(2);
    push.mockRestore();
  });

  it.each(ways)("goes by %s once they're saved, without asking", async (way, leave) => {
    const push = vi.spyOn(router, "push");
    const { user, sent } = await failing(1);
    await leave(user);
    await waitFor(() => expect(panel()).toBeNull());
    expect(sent()).toEqual(["Card a!", "Card a!?"]);
    expect(screen.queryByRole("alert")).toBeNull();
    if (way === "a link") expect(push.mock.calls).toEqual([["/found"]]);
    if (way.startsWith("another")) await waitFor(() => expect(panel("b")).not.toBeNull());
    push.mockRestore();
  });

  it("says so over the settings, and has the browser ask before a reload until they're saved", async () => {
    const { user } = await failing(1);
    const reload = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    // While what's typed since waits its turn too.
    const again = inPanel("Try again");
    expect(again.closest(".overflow-y-auto")).toBeNull();
    expect(reload()).toBe(true);
    await user.click(again);
    await within(panel()!).findByText("Saved");
    expect(reload()).toBe(false);
    expect(document.activeElement).toBe(inPanel(/^Close/));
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
              data={{ ...DATA, instances: { ...DATA.instances, t1: tile("admin"), t2: tile("public") }, names: { ...DATA.names, t1: "Pi-hole", t2: "Pi-hole" } } as unknown as HomeData}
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
    names: Object.fromEntries(ids.map((id) => [id, `Card ${id}`])),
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
    rerender(ui({ ...data, instances: { ...data.instances, e: { type: "notes", title: "Card a", content: "a" } }, names: { ...data.names, e: "Card a 2" } } as unknown as HomeData));
    expect(order()).toBe("aebcd");
    expect(selected()).toBe("e");
    expect(document.activeElement?.getAttribute("data-widget-id")).toBe("e");
  });

  const withCopy = { ...data, instances: { ...data.instances, e: { type: "notes", title: "Card a", content: "a" } }, names: { ...data.names, e: "Card a 2" } } as unknown as HomeData;
  const said = () => document.querySelector("[aria-live='polite']")?.textContent;
  async function copied() {
    const { duplicateWidget, deleteWidget } = await import("./admin/settingsApi");
    vi.mocked(duplicateWidget).mockResolvedValue({ id: "e", type: "notes", title: "Card a", content: "a" });
    vi.mocked(deleteWidget).mockClear();
    const { unmount } = render(ui(withCopy));
    fireEvent.click(card("a"));
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    await act(async () => {});
    expect(order()).toBe("aebcd");
    return { deleteWidget, unmount };
  }

  it("takes a copy off the board and deletes it when it's undone (#1295)", async () => {
    const { deleteWidget } = await copied();
    // By the keys, from the copy itself.
    fireEvent.keyDown(document.activeElement!, { key: "z", ctrlKey: true });
    await act(async () => void (await new Promise((r) => requestAnimationFrame(r))));
    expect(order()).toBe("abcd");
    expect(said()).toBe("Undid: Card a 2 is gone");
    // In sight too, for a while (#1259).
    expect(document.querySelector("[data-editor-words]")?.textContent).toBe("Undid: Card a 2 is gone");
    // Back to the card it was of.
    expect(selected()).toBe("a");
    expect(document.activeElement).toBe(card("a"));
    // At once: another board's editor could offer it otherwise.
    expect(deleteWidget).toHaveBeenCalledExactlyOnceWith("e", { keepalive: true, onlyOn: "home", as: expect.any(String) });
    // Nor is there a Redo to a card that's gone.
    expect(screen.getByRole("button", { name: "Redo" })).toHaveProperty("disabled", true);
    cleanup();
    const again = await copied();
    fireEvent.click(screen.getByRole("button", { name: "Revert" }));
    expect(order()).toBe("abcd");
    expect(again.deleteWidget).toHaveBeenCalledExactlyOnceWith("e", { keepalive: true, onlyOn: "home", as: expect.any(String) });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(again.deleteWidget).toHaveBeenCalledTimes(1);
  });

  it("puts a copy that couldn't be deleted in the tray", async () => {
    const { deleteWidget } = await copied();
    vi.mocked(deleteWidget).mockRejectedValueOnce(new Error("Couldn't remove the widget"));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(order()).toBe("abcd");
    await act(async () => {});
    expect(order()).toBe("abcde");
    screen.getByRole("button", { name: "Show Card a 2" });
  });

  it("keeps a copy that's on the board, or was hidden or configured there", async () => {
    const { deleteWidget } = await copied();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    fireEvent.click(card("b"));
    fireEvent.click(screen.getByRole("button", { name: "Move Card b later" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(deleteWidget).not.toHaveBeenCalled();
    cleanup();
    await copied();
    fireEvent.click(screen.getByRole("button", { name: "Configure" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    // In the tray, with its settings.
    expect(order()).toBe("abcde");
    fireEvent.click(within(screen.getByRole("toolbar", { name: "Layout editor" })).getByRole("button", { name: "Done" }));
    expect(deleteWidget).not.toHaveBeenCalled();
  });

  // A card added, whose settings open with it.
  async function added(d: HomeData = withCopy) {
    const { createWidget, deleteWidget, fetchWidgetForEditing } = await import("./admin/settingsApi");
    const made = { id: "e", type: "notes" as const, visibility: "public" as const, title: "Card e", content: "e" };
    vi.mocked(createWidget).mockResolvedValue(made as never);
    vi.mocked(fetchWidgetForEditing).mockResolvedValue({ widget: made, groups: [], tags: [], integrations: [], boards: [] } as never);
    vi.mocked(deleteWidget).mockClear();
    const { rerender } = render(ui(d));
    fireEvent.click(card("a"));
    fireEvent.click(screen.getByRole("button", { name: "Add widget" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Add a widget" })).getByRole("button", { name: /^Notes/ }));
    const panel = await screen.findByRole("dialog", { name: /Card a 2|Notes/ });
    return { deleteWidget, panel, rerender };
  }
  afterEach(async () => {
    const { fetchWidgetForEditing } = await import("./admin/settingsApi");
    vi.mocked(fetchWidgetForEditing).mockReset().mockImplementation(() => new Promise(() => {}));
  });

  // #1490: each one was a spare more in every board's tray.
  it("deletes a card just added when it's undone, and closes its settings", async () => {
    const { deleteWidget } = await added();
    expect(order()).toBe("aebcd");
    expect(selected()).toBe("e");
    fireEvent.keyDown(document.activeElement!, { key: "z", ctrlKey: true });
    await act(async () => void (await new Promise((r) => requestAnimationFrame(r))));
    expect(order()).toBe("abcd");
    expect(deleteWidget).toHaveBeenCalledExactlyOnceWith("e", { keepalive: true, onlyOn: "home", as: expect.any(String) });
    expect(document.querySelector("[data-widget-panel]")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(card("a")));
  });

  // It was in neither the board nor the tray, and not deleted.
  it("has it in the tray, undone after Customize's Just for me", async () => {
    const { deleteWidget } = await added();
    const who = (name: string) => within(screen.getByRole("group", { name: "Who sees your changes" })).getByRole("button", { name });
    fireEvent.click(who("Just for me"));
    await act(async () => {});
    fireEvent.click(who("For everyone"));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await act(async () => {});
    expect(order()).toBe("abcde");
    screen.getByRole("button", { name: "Show Card a 2" });
    expect(deleteWidget).not.toHaveBeenCalled();
  });

  it("is deleted once from its own settings", async () => {
    const { deleteWidget, panel } = await added();
    fireEvent.click(await within(panel).findByRole("button", { name: "Remove widget" }));
    fireEvent.click(await within(await screen.findByRole("alertdialog")).findByRole("button", { name: "Remove widget" }));
    await act(async () => {});
    await act(async () => {});
    expect(order()).toBe("abcd");
    expect(deleteWidget).toHaveBeenCalledExactlyOnceWith("e");
  });

  it("leaves one with something set up in it in the tray", async () => {
    const { deleteWidget, panel } = await added();
    fireEvent.change(await within(panel).findByRole("textbox", { name: "Card title" }), { target: { value: "Bins" } });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await act(async () => {});
    expect(order()).toBe("abcde");
    screen.getByRole("button", { name: "Show Card a 2" });
    expect(deleteWidget).not.toHaveBeenCalled();
  });

  // #1490: its settings opened, and the page stayed where it was.
  it("brings a card just added into sight, and again when it goes from the tray to its place", async () => {
    const seen: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(`${this.getAttribute("role") === "group" ? "board" : "tray"} ${(this as HTMLElement).dataset.widgetId}`);
    };
    const blank = { ...withCopy, instances: { ...withCopy.instances, e: { type: "notes", title: "", content: "" } } } as unknown as HomeData;
    const { rerender } = await added(data);
    // But the switch, with the keyboard, as the editor opens.
    seen.length = 0;
    rerender(ui(blank));
    expect(seen).toEqual(["tray e"]);
    rerender(ui(withCopy));
    expect(seen).toEqual(["tray e", "board e"]);
    // The keyboard is left in its settings.
    expect(document.activeElement?.closest("[data-widget-panel]")).not.toBeNull();
  });

  it("selects the last card of a board, when its Hide is taken back", () => {
    render(ui());
    for (const id of ["b", "c", "d", "a"]) {
      fireEvent.click(card(id));
      fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    }
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(selected()).toBe("a");
  });

  it("selects the cards of a Hide taken back, as they were (#1295)", () => {
    render(ui());
    fireEvent.click(card("a"));
    fireEvent.click(card("c"), { shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(selected()).toBe("");
    fireEvent.keyDown(document.activeElement!, { key: "z", ctrlKey: true });
    expect(selected()).toBe("ac");
    expect(document.activeElement).toBe(card("c"));
    // Its button keeps the keyboard, for the next step.
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    const undo = screen.getByRole("button", { name: "Undo" });
    undo.focus();
    fireEvent.click(undo);
    expect(selected()).toBe("ac");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Redo" }));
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

  // #1295: 17 Tab presses past a card's controls to the next one.
  it("skips a card's controls to the next card, and from the last to the editor's bar", () => {
    render(ui());
    const skip = () => fireEvent.click(screen.getByRole("button", { name: "Skip these controls" }));
    fireEvent.click(card("a"));
    expect(within(screen.getByRole("toolbar", { name: "Card a controls" })).getAllByRole("button")[0].textContent).toBe("Skip these controls");
    skip();
    expect(document.activeElement).toBe(card("b"));
    // It's only passed: the selection stays.
    expect(selected()).toBe("a");
    fireEvent.click(card("d"));
    skip();
    expect(document.activeElement).toBe(document.querySelector("[data-editor-tools]"));
  });

  it("says how many land where they're held, and in the tray", () => {
    render(ui());
    fireEvent.click(screen.getByRole("button", { name: "Phone" }));
    const drag = () => {
      fireEvent.pointerDown(card("a"), { button: 0, clientX: 0, clientY: 0, pointerType: "mouse" });
      fireEvent.pointerMove(window, { clientX: 40, clientY: 40, pointerType: "mouse" });
    };
    fireEvent.click(card("a"));
    drag();
    expect(screen.queryByText(/cards go here/)).toBeNull();
    expect(screen.getByText("Drop here to leave it out on phones")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(window);
    fireEvent.click(card("a"));
    fireEvent.click(card("c"), { shiftKey: true });
    drag();
    expect(within(card("a")).getByText("2 cards go here")).toBeTruthy();
    expect(screen.getByText("Drop here to leave them out on phones")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(window);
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

  // #1313: on a long board it was a step at a time, or a drag of seconds.
  it("sends a card straight to the top or the end, and several with it", () => {
    render(ui());
    const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.click(card("c"));
    press("Move to top");
    expect(order()).toBe("cabd");
    expect(said()).toBe("Card c moved to position 1 of 4");
    expect(screen.getByRole("button", { name: "Move to top" })).toHaveProperty("disabled", true);
    press("Move to end");
    expect(order()).toBe("abdc");
    press("Undo");
    expect(order()).toBe("cabd");
    // Ones apart, in the order they're in.
    fireEvent.click(card("b"), { shiftKey: true });
    press("Move to end");
    expect(order()).toBe("adcb");
    expect(said()).toBe("2 cards moved to positions 3 to 4 of 4");
    press("Move to end");
    expect(said()).toBe("2 cards are already at the end");
    press("Move to top");
    expect(order()).toBe("cbad");
  });

  // #1313: one at a time, each time selected again.
  it("copies several cards after the last of them, in one step to undo", async () => {
    const { duplicateWidget, deleteWidget } = await import("./admin/settingsApi");
    vi.mocked(duplicateWidget).mockImplementation(async (id) => ({ id: id === "a" ? "e" : "f", type: "notes", title: `Card ${id}`, content: id }));
    vi.mocked(deleteWidget).mockClear();
    const both = { ...withCopy, instances: { ...withCopy.instances, f: { type: "notes", title: "Card c", content: "c" } }, names: { ...withCopy.names, f: "Card c 2" } } as unknown as HomeData;
    render(ui(both));
    fireEvent.click(card("a"));
    fireEvent.click(card("c"), { shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    await act(async () => {});
    expect(order()).toBe("abcefd");
    expect(said()).toBe("Copies of 2 cards added after them");
    // The copies are the ones selected.
    expect(selected()).toBe("ef");
    expect(document.activeElement?.getAttribute("data-widget-id")).toBe("f");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await act(async () => {});
    expect(order()).toBe("abcd");
    expect(vi.mocked(deleteWidget).mock.calls.map(([id]) => id)).toEqual(["e", "f"]);
    // Back to one they were of.
    expect(selected()).toBe("c");
  });

  it("keeps the copies it made when the rest can't be, and says how many", async () => {
    const { duplicateWidget } = await import("./admin/settingsApi");
    vi.mocked(duplicateWidget)
      .mockReset()
      .mockResolvedValueOnce({ id: "e", type: "notes", title: "Card a", content: "a" })
      .mockRejectedValueOnce(new Error("At most 64 widgets"));
    render(ui(withCopy));
    fireEvent.click(card("a"));
    fireEvent.click(card("b"), { shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Copied 1 of 2. At most 64 widgets");
    expect(order()).toBe("abecd");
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

describe("a phone's own arrangement (#828)", () => {
  const ids = ["a", "b", "c"];
  const data = {
    ...DATA,
    instances: Object.fromEntries(ids.map((id) => [id, { type: "notes", title: `Card ${id}`, content: `Words of ${id}` }])),
    names: Object.fromEntries(ids.map((id) => [id, `Card ${id}`])),
  } as unknown as HomeData;
  const ui = (phone?: { widget: string; hidden?: true }[], { editing = false, admin = true, off = "" } = {}) => (
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
      <EditModeProvider isAdmin={admin} initialEditing={editing}>
        <CustomizeProvider>
          <Dashboard boardId="home" isHome boardName="Home" widgets={ids.map((id) => ({ id, type: "notes" as const, span: 8, hidden: id === off }))} phone={phone} data={data} />
        </CustomizeProvider>
      </EditModeProvider>
    </PrefsProvider>
  );
  const screenIs = (wide: boolean) => {
    window.matchMedia = ((query: string) => ({ media: query, matches: wide && query.includes("min-width"), addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  };
  beforeEach(() => {
    screenIs(true);
    Element.prototype.scrollIntoView = () => {};
  });
  // The page's own order, which a screen reader and Tab follow.
  const read = () => screen.getAllByText(/^Words of/).map((e) => e.textContent!.slice(-1)).join("");
  const cellOf = (id: string) => screen.getByText(`Words of ${id}`).closest<HTMLElement>("[style*='--phone-order']")!;
  const cards = () => screen.getAllByRole("group", { name: /^Card/ }).map((e) => e.getAttribute("data-widget-id")).join("");

  it("reads in the order on screen, and leaves a card out on phones alone", () => {
    const phone = [{ widget: "c" }, { widget: "a", hidden: true as const }];
    const { unmount } = render(ui(phone));
    expect(read()).toBe("abc");
    unmount();
    screenIs(false);
    render(ui(phone));
    expect(read()).toBe("cab");
    expect(cellOf("a").className).toContain("max-lg:hidden");
    expect(cellOf("b").className).not.toContain("max-lg:hidden");
    expect(cellOf("c").style.getPropertyValue("--phone-order")).toBe("0");
    expect(cellOf("c").style.getPropertyValue("--wide-order")).toBe("2");
  });

  it("changes nothing of a board without one", () => {
    screenIs(false);
    render(ui());
    expect(read()).toBe("abc");
    expect(document.querySelector("[style*='--phone-order']")).toBeNull();
    expect(document.querySelector("[class*='max-lg:hidden']")).toBeNull();
  });

  it("says so when a phone leaves every card out, with the way back for an admin", () => {
    const none = ids.map((widget) => ({ widget, hidden: true as const }));
    const { unmount } = render(ui(none));
    expect(screen.getByText(/Every card on Home is left out on a screen this narrow/).className).toContain("lg:hidden");
    fireEvent.click(screen.getByRole("button", { name: "Customize for everyone" }));
    screen.getByRole("toolbar", { name: "Layout editor" });
    unmount();
    render(ui(none, { admin: false }));
    expect(screen.getByText(/Every card on Home is left out on a screen this narrow/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Customize for everyone" })).toBeNull();
  });

  it("is arranged in the editor's Phone view, and the wide screen's stays", () => {
    render(ui(undefined, { editing: true }));
    expect(screen.getByText("Phones and most upright tablets follow this order until you give them their own.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "More spacing between cards" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Phone" }));
    expect(document.querySelector("[data-phone-view]")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reset phone layout" })).toBeNull();
    // Spacing is every board's, on every screen.
    expect(screen.queryByRole("button", { name: "More spacing between cards" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("group", { name: "Card c" }), { key: "Enter" });
    // A card's place and whether it's there are all a phone has of its own.
    expect(screen.queryByRole("button", { name: "Half" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Taller/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Move Card c up" }));
    expect(cards()).toBe("acb");
    fireEvent.click(screen.getByRole("button", { name: "Hide on phones" }));
    expect(cards()).toBe("ab");
    expect(screen.getByText("Wide screens only")).toBeTruthy();
    expect(document.querySelector("[aria-live='polite']")?.textContent).toBe("Card c hidden on phones and most upright tablets");
    fireEvent.click(screen.getByRole("button", { name: "Wide screen" }));
    expect(cards()).toBe("abc");
    expect(within(screen.getByRole("group", { name: "Card c" })).getByText("· not on phones")).toBeTruthy();
    // Undo goes to the screen the change was on.
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(cards()).toBe("acb");
    fireEvent.click(screen.getByRole("button", { name: "Reset phone layout" }));
    expect(cards()).toBe("abc");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Phone" }));
  });

  // The tray is at the foot of a phone's page: hiding a card scrolled there,
  // and back up for the next.
  it("opens on the screen in hand", () => {
    const pressed = () => screen.getByRole("group", { name: "Screen to arrange" }).querySelector('[aria-pressed="true"]')?.textContent;
    const width = (px: number) => {
      window.matchMedia = ((query: string) => {
        const [, end, at] = /\((min|max)-width: ([\d.]+)rem\)/.exec(query) ?? [];
        return { media: query, matches: end === "min" ? px >= Number(at) * 16 : end === "max" && px <= Number(at) * 16, addEventListener: () => {}, removeEventListener: () => {} };
      }) as unknown as typeof window.matchMedia;
    };
    const own = [{ widget: "b" }];
    const opensOn = (px: number, list?: typeof own) => {
      width(px);
      const { unmount } = render(ui(list, { editing: true }));
      const on = pressed();
      unmount();
      return on;
    };
    expect(opensOn(390)).toBe("Phone");
    expect(opensOn(820)).toBe("Wide screen");
    expect(opensOn(820, own)).toBe("Phone");
    expect(opensOn(1440, own)).toBe("Wide screen");
  });

  it("stays where it is when a card's hidden on a phone, with the next one in hand", () => {
    screenIs(false);
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    try {
      render(ui(undefined, { editing: true }));
      // The switch, with the keyboard, as it opens.
      scrolled.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Phone" }));
      fireEvent.click(screen.getByRole("group", { name: "Card a" }));
      // Picked, it's brought above its controls (#1312).
      expect(scrolled).toHaveBeenCalledTimes(1);
      scrolled.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Hide on phones" }));
      act(() => vi.advanceTimersByTime(50));
      expect(scrolled).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(screen.getByRole("group", { name: "Card b" }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a card with nothing to show where it can be found", () => {
    const empty = { ...data, instances: { ...data.instances, b: { type: "notes", title: "Card b", content: "" } } } as unknown as HomeData;
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <EditModeProvider isAdmin initialEditing>
          <CustomizeProvider>
            <Dashboard boardId="home" isHome widgets={ids.map((id) => ({ id, type: "notes" as const, span: 8, hidden: false }))} data={empty} />
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: "Phone" }));
    expect(cards()).toBe("ac");
    expect(screen.getByText("Not on the live page")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hide Card b" })).toBeTruthy();
  });

  // A phone's editor opens on its own view, which a card the board doesn't
  // have isn't in.
  it("doesn't go back to another card when one of several is left out", () => {
    screenIs(false);
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    render(ui(undefined, { editing: true }));
    scrolled.mockClear();
    const card = (id: string) => screen.getByRole("group", { name: `Card ${id}` });
    fireEvent.click(card("a"));
    fireEvent.click(card("c"), { shiftKey: true });
    expect(scrolled).toHaveBeenCalledTimes(2);
    fireEvent.click(card("c"), { shiftKey: true });
    expect(scrolled).toHaveBeenCalledTimes(2);
  });

  // #1313: the slot it would leave stayed open among the cards.
  it("has no slot for a card held over the tray beside them", async () => {
    render(ui(undefined, { editing: true }));
    fireEvent.click(screen.getByRole("button", { name: "Phone" }));
    const card = screen.getByRole("group", { name: "Card a" });
    const tray = screen.getByText("Not on phones and upright tablets").parentElement!;
    tray.getBoundingClientRect = () => ({ left: 500, top: 0, right: 800, bottom: 300, width: 300, height: 300 }) as DOMRect;
    fireEvent.pointerDown(card, { button: 0, clientX: 0, clientY: 0, pointerType: "mouse" });
    fireEvent.pointerMove(window, { clientX: 40, clientY: 40, pointerType: "mouse" });
    expect(card.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    fireEvent.pointerMove(window, { clientX: 600, clientY: 100, pointerType: "mouse" });
    await waitFor(() => expect(card.className).toMatch(/(^|\s)hidden(\s|$)/));
    fireEvent.pointerUp(window, { clientX: 600, clientY: 100, pointerType: "mouse" });
    expect(tray.textContent).toContain("Card a");
  });

  // By finger it stayed at the top of the page, where the next arrow key went.
  it("gives a card dragged by finger the keyboard, where it is", async () => {
    render(ui(undefined, { editing: true }));
    const arrow = screen.getByRole("button", { name: "Phone" });
    const card = screen.getByRole("group", { name: "Card c" });
    const focused = vi.spyOn(card, "focus");
    act(() => arrow.focus());
    fireEvent.pointerDown(card, { button: 0, clientX: 0, clientY: 0, pointerType: "touch" });
    await waitFor(() => expect(document.body.style.userSelect).toBe("none"));
    fireEvent.pointerMove(window, { clientX: 40, clientY: 40, pointerType: "touch" });
    fireEvent.pointerUp(window, { clientX: 40, clientY: 40, pointerType: "touch" });
    await waitFor(() => expect(document.activeElement).toBe(card));
    expect(focused.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  it("leaves a board that all but fits at its top after Done, and a longer one where it was", () => {
    const scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const page = vi.spyOn(document.documentElement, "scrollHeight", "get");
    const was = window.scrollY;
    Object.defineProperty(window, "scrollY", { value: 64, configurable: true });
    try {
      for (const [over, times] of [[64, 1], [window.innerHeight, 0]]) {
        page.mockReturnValue(window.innerHeight + over);
        scrolled.mockClear();
        const { unmount } = render(ui(undefined, { editing: true }));
        fireEvent.click(screen.getByRole("button", { name: "Done" }));
        expect(scrolled).toHaveBeenCalledTimes(times);
        unmount();
      }
    } finally {
      Object.defineProperty(window, "scrollY", { value: was, configurable: true });
      scrolled.mockRestore();
      page.mockRestore();
    }
  });

  it("leads to the cards the board doesn't have", () => {
    render(ui(undefined, { editing: true, off: "c" }));
    fireEvent.click(screen.getByRole("button", { name: "Phone" }));
    expect(screen.getByText(/1 card isn’t on this board/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show it under Wide screen" }));
    expect(screen.getByRole("button", { name: "Wide screen" }).getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement?.getAttribute("data-widget-id")).toBe("c");
  });
});

describe("sections (#829)", () => {
  const ids = ["a", "b", "c", "d"];
  const data = {
    ...DATA,
    instances: Object.fromEntries(ids.map((id) => [id, { type: "notes", title: `Card ${id}`, content: `Words of ${id}` }])),
    names: Object.fromEntries(ids.map((id) => [id, `Card ${id}`])),
  } as unknown as HomeData;
  const films = [{ id: "s", title: "Films" }];
  type Over = { editing?: boolean; areas?: { id: string; title: string; collapsed?: boolean }[]; inIt?: string; off?: string; blank?: string; phone?: { widget: string; hidden?: true }[]; kiosk?: boolean; elsewhere?: Record<string, string[]> };
  // a, then b and c in Films, then d. `blank`: those with nothing to show.
  const ui = ({ editing = false, areas = films, inIt = "bc", off = "", blank = "", phone, kiosk, elsewhere }: Over = {}) => (
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
      <EditModeProvider isAdmin initialEditing={editing}>
        <CustomizeProvider>
          <Dashboard
            boardId="home"
            isHome
            boardName="Home"
            widgets={ids.map((id) => ({ id, type: "notes" as const, span: 8, hidden: off.includes(id), ...(inIt.includes(id) ? { area: areas[0].id } : {}) }))}
            areas={areas}
            phone={phone}
            kiosk={kiosk}
            elsewhere={elsewhere}
            data={blank ? { ...data, instances: Object.fromEntries(Object.entries(data.instances).map(([id, w]) => [id, blank.includes(id) ? { ...w, content: "" } : w])) as HomeData["instances"] } : data}
          />
        </CustomizeProvider>
      </EditModeProvider>
    </PrefsProvider>
  );
  const screenIs = (wide: boolean) => {
    window.matchMedia = ((query: string) => ({ media: query, matches: wide && query.includes("min-width"), addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  };
  beforeEach(() => {
    screenIs(true);
    Element.prototype.scrollIntoView = () => {};
  });
  // The page in order: a card's letter, and a section's in its brackets.
  const read = () => {
    const of = (el: Element): string =>
      el.hasAttribute("data-area-id") ? `[${[...el.querySelector("[data-area-grid]")!.children].map(of).join("")}]` : (/Words of (.)/.exec(el.textContent ?? "")?.[1] ?? "?");
    return [...document.querySelector("[style*='--cell-bleed']")!.children].map(of).join("");
  };
  const said = () => document.querySelector("[aria-live='polite']")?.textContent;
  const pick = (id: string, shiftKey = false) => fireEvent.click(screen.getByRole("group", { name: `Card ${id}` }), { shiftKey });
  const sections = () => within(screen.getByRole("group", { name: "Section" }));

  describe("on the page", () => {
    it("is a heading over its cards, which are one level down", () => {
      render(ui());
      expect(read()).toBe("a[bc]d");
      expect(screen.getByRole("heading", { level: 2, name: /^Films/ })).toBeTruthy();
      expect(screen.getByRole("heading", { level: 3, name: "Card b" })).toBeTruthy();
      expect(screen.getByRole("heading", { level: 2, name: "Card a" })).toBeTruthy();
    });

    it("folds and opens, and this device remembers it", () => {
      const { unmount } = render(ui());
      const button = () => screen.getByRole("button", { name: /^Films/ });
      expect(button().getAttribute("aria-expanded")).toBe("true");
      fireEvent.click(button());
      expect(button().getAttribute("aria-expanded")).toBe("false");
      expect(document.querySelector("[data-area-id]")!.getAttribute("data-open")).toBe("false");
      expect(button().textContent).toBe("Films 2 cards");
      unmount();
      render(ui());
      expect(button().getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(button());
      expect(button().getAttribute("aria-expanded")).toBe("true");
    });

    // #1325: "2 cards" stood for thirteen apps.
    it("says how many apps it has, closed", () => {
      const app = (id: string, group: string) => ({ id, name: id, url: `https://${id}.example`, icon: "", group, tags: [], private: false });
      const some = {
        ...data,
        instances: { ...data.instances, b: { type: "apps", title: "", filter: { group: "Films", tag: "", private: "show" } } },
        apps: [app("one", "Films"), app("two", "Films"), app("other", "Home")],
      } as unknown as HomeData;
      const holds = (inIt: string) => {
        const { unmount } = render(
          <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
            <CustomizeProvider>
              <Dashboard
                boardId="home"
                isHome
                widgets={ids.map((id) => ({ id, type: id === "b" ? ("apps" as const) : ("notes" as const), span: 8, hidden: false, ...(inIt.includes(id) ? { area: "s" } : {}) }))}
                areas={[{ ...films[0], collapsed: true }]}
                data={some}
              />
            </CustomizeProvider>
          </PrefsProvider>
        );
        const text = screen.getByRole("button", { name: /^Films/ }).textContent;
        unmount();
        return text;
      };
      expect(holds("b")).toBe("Films 2 apps");
      expect(holds("bcd")).toBe("Films 2 apps, 2 cards");
    });

    // #1221: closed, it looked the same with an app in it down.
    it("says an app in it is down, a favorite too, closed", async () => {
      const app = (id: string, group: string) => ({ id, name: id, url: `https://${id}.example`, icon: "", group, tags: [], private: false });
      const some = {
        ...data,
        instances: { ...data.instances, b: { type: "apps", title: "", filter: { group: "Films", tag: "", private: "show" } }, c: { type: "favorites" } },
        apps: [app("one", "Films"), app("two", "Films"), app("other", "Home")],
      } as unknown as HomeData;
      const asked = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ checkedAt: Date.now(), results: ["one", "other"].map((id) => ({ id, up: false, status: null, ms: 0 })) }));
      const types = { b: "apps", c: "favorites" } as const;
      const closed = async (inIt: string, want: string) => {
        const { unmount } = render(
          <StatusProvider>
            <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
              <CustomizeProvider>
                <Dashboard
                  boardId="home"
                  isHome
                  widgets={ids.map((id) => ({ id, type: types[id as "b" | "c"] ?? ("notes" as const), span: 8, hidden: false, ...(inIt.includes(id) ? { area: "s" } : {}) }))}
                  areas={[{ ...films[0], collapsed: true }]}
                  data={some}
                />
              </CustomizeProvider>
            </PrefsProvider>
          </StatusProvider>
        );
        await waitFor(() => expect(screen.getByRole("button", { name: /^Films/ }).textContent).toBe(want));
        unmount();
      };
      localStorage.setItem("ctrlcenter:favorites", JSON.stringify(["other", "one"]));
      try {
        await closed("b", "Films 2 apps · 1 down");
        // The one pinned of its own two counts once, and the other isn't one
        // of those two.
        await closed("bc", "Films 2 apps, 1 card · 2 apps down");
        await closed("c", "Films 1 card · 2 apps down");
        await closed("d", "Films 1 card");
      } finally {
        localStorage.removeItem("ctrlcenter:favorites");
        asked.mockRestore();
      }
    });

    it("starts closed when it's set to", () => {
      render(ui({ areas: [{ ...films[0], collapsed: true }] }));
      expect(screen.getByRole("button", { name: /^Films/ }).getAttribute("aria-expanded")).toBe("false");
    });

    it("is open on a kiosk, whatever was folded in its browser, with nothing to press", () => {
      const { unmount } = render(ui());
      fireEvent.click(screen.getByRole("button", { name: /^Films/ }));
      unmount();
      render(ui({ areas: [{ ...films[0], collapsed: true }], kiosk: true }));
      expect(document.querySelector("[data-area-id]")!.getAttribute("data-open")).toBe("true");
      expect(screen.getByRole("heading", { level: 2, name: "Films" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^Films/ })).toBeNull();
      expect(document.body.innerHTML).not.toContain("localStorage");
    });

    it("has a line where it ends, unless it's the last there", () => {
      const line = () => document.querySelector("[data-area-end]")?.className.match(/(max-)?lg:hidden/)?.[0] ?? document.querySelectorAll("[data-area-end]").length;
      const { unmount } = render(ui());
      expect(line()).toBe(1);
      unmount();
      // Last on every screen; on a phone alone; on a wide one alone.
      for (const [over, is] of [
        [{ inIt: "cd" }, 0],
        [{ phone: [{ widget: "a" }, { widget: "d" }, { widget: "b" }, { widget: "c" }] }, "max-lg:hidden"],
        [{ inIt: "cd", phone: [{ widget: "c" }, { widget: "d" }, { widget: "a" }, { widget: "b" }] }, "lg:hidden"],
        // What comes after it is left out on phones.
        [{ phone: [{ widget: "d", hidden: true }] }, "max-lg:hidden"],
      ] as [Over, number | string][]) {
        const { unmount } = render(ui(over));
        expect(line()).toBe(is);
        unmount();
      }
    });

    it("with only Favorites, and none pinned, is on a phone alone", () => {
      const pins = { ...data, instances: { b: { type: "favorites" }, c: { type: "apps", title: "", filter: { group: "", tag: "", private: "show" } } }, apps: [{ id: "tv", name: "TV", url: "https://tv.example", icon: "", group: "", tags: [], private: false }] } as unknown as HomeData;
      const board = (withApps: boolean) => (
        <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
          <CustomizeProvider>
            <Dashboard
              boardId="home"
              isHome
              widgets={[
                { id: "b", type: "favorites", span: 24, hidden: false, area: "s" },
                { id: "c", type: "apps", span: 24, hidden: false, ...(withApps ? { area: "s" } : {}) },
              ]}
              areas={films}
              data={pins}
            />
          </CustomizeProvider>
        </PrefsProvider>
      );
      const { unmount } = render(board(false));
      expect(document.querySelector("[data-area-id]")!.className).toContain("off-phone:hidden");
      expect(screen.getAllByRole("heading", { name: "Favorites" }).map((h) => h.tagName)).toEqual(["H3"]);
      unmount();
      render(board(true));
      expect(document.querySelector("[data-area-id]")!.className).not.toContain("off-phone:hidden");
    });

    it("isn't there with none of its cards on show, and is where the first on show is", () => {
      const { unmount } = render(ui({ off: "bc" }));
      expect(screen.queryByText("Films")).toBeNull();
      unmount();
      render(ui({ inIt: "ad", off: "a" }));
      expect(read()).toBe("bc[d]");
    });

    it("goes as one on a phone with an order of its own", () => {
      screenIs(false);
      const { unmount } = render(ui({ phone: [{ widget: "d" }, { widget: "c" }, { widget: "b", hidden: true }, { widget: "a" }] }));
      expect(read()).toBe("d[cb]a");
      const frame = document.querySelector<HTMLElement>("[data-area-id]")!;
      expect(frame.style.getPropertyValue("--phone-order")).toBe("1");
      expect(frame.style.getPropertyValue("--wide-order")).toBe("2");
      expect(frame.className).not.toContain("max-lg:hidden");
      fireEvent.click(screen.getByRole("button", { name: /^Films/ }));
      expect(screen.getByRole("button", { name: /^Films/ }).textContent).toBe("Films 1 card");
      unmount();
      render(ui({ phone: [{ widget: "b", hidden: true }, { widget: "c", hidden: true }] }));
      expect(document.querySelector("[data-area-id]")!.className).toContain("max-lg:hidden");
    });

    // #1173: every card had a tablet's whole width, a third of it used.
    it("puts cards side by side on a tablet held upright, by the order it shows them in", () => {
      screenIs(false);
      const across = (over: Over) => {
        const { unmount } = render(ui(over));
        const of = (el: Element): [string, string][] => {
          const span = /md:max-lg:col-span-(\d)/.exec(el.className)?.[1] ?? "?";
          if (el.hasAttribute("data-area-id")) return [["s", span], ...[...el.querySelector("[data-area-grid]")!.children].flatMap(of)];
          return [[/Words of (.)/.exec(el.textContent ?? "")![1], span]];
        };
        const all = Object.fromEntries([...document.querySelector("[style*='--cell-bleed']")!.children].flatMap(of));
        unmount();
        return all;
      };
      expect(across({ inIt: "" })).toEqual({ a: "1", b: "1", c: "1", d: "1" });
      // A section has the whole row, so a and d have nothing beside them.
      expect(across({})).toEqual({ a: "2", s: "2", b: "1", c: "1", d: "2" });
      // A phone's own order, less what it leaves out, is a tablet's too.
      expect(across({ phone: [{ widget: "a" }, { widget: "d" }, { widget: "b", hidden: true }, { widget: "c" }] })).toMatchObject({ a: "1", d: "1", s: "2", c: "2" });
    });
  });

  describe("in the editor", () => {
    it("is made of the cards selected, with its title ready to type", () => {
      render(ui({ editing: true, areas: [], inIt: "" }));
      pick("b");
      pick("d", true);
      fireEvent.click(sections().getByRole("button", { name: "New section" }));
      expect(read()).toBe("a[bd]c");
      expect(said()).toBe("New section with 2 cards");
      const title = screen.getByRole<HTMLInputElement>("textbox", { name: "Section title" });
      expect(document.activeElement).toBe(title);
      expect([title.selectionStart, title.selectionEnd]).toEqual([0, "New section".length]);
      fireEvent.change(title, { target: { value: "Cinema" } });
      fireEvent.keyDown(title, { key: "Enter" });
      expect(said()).toBe("Section named Cinema");
      expect(screen.getByRole("group", { name: "Cinema, section" })).toBeTruthy();
    });

    it("keeps its title when what's typed is given up, or is nothing, and the editor stays", () => {
      render(ui({ editing: true }));
      const title = screen.getByRole<HTMLInputElement>("textbox", { name: "Section title" });
      title.focus();
      fireEvent.change(title, { target: { value: "Cin" } });
      fireEvent.keyDown(title, { key: "Escape" });
      expect(title.value).toBe("Films");
      expect(screen.getByRole("toolbar", { name: "Layout editor" })).toBeTruthy();
      fireEvent.change(title, { target: { value: "  " } });
      expect(screen.queryByRole("alert")).toBeNull();
      fireEvent.blur(title);
      expect(title.value).toBe("Films");
      expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", true);
      // Said why, until it's typed in again (#1325).
      expect(screen.getByRole("alert").textContent).toBe("A section needs a title to open it by, so it’s still Films.");
      fireEvent.change(title, { target: { value: "Cinema" } });
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("is made of all of another's cards, which is said to be gone", () => {
      render(ui({ editing: true }));
      pick("b");
      pick("c", true);
      fireEvent.click(sections().getByRole("button", { name: "New section" }));
      expect(read()).toBe("a[bc]d");
      expect(said()).toBe("New section with 2 cards. Films had no other card, and is gone");
    });

    it("moves past a card, and a card past it, when its first has nothing to show", () => {
      render(ui({ editing: true, blank: "b" }));
      expect(read()).toBe("a[c]d");
      fireEvent.click(screen.getByRole("button", { name: "Move Films down" }));
      expect(read()).toBe("ad[c]");
      pick("d");
      fireEvent.click(screen.getByRole("button", { name: "Move Card d later" }));
      expect(read()).toBe("a[c]d");
      fireEvent.click(screen.getByRole("button", { name: "Move Card d earlier" }));
      expect(read()).toBe("ad[c]");
    });

    it("is in the tray with nothing to show, to take apart", () => {
      render(ui({ editing: true, blank: "bc", off: "c" }));
      const tray = () => screen.getByRole("group", { name: "Films, hidden section" });
      fireEvent.click(within(tray()).getByRole("button", { name: "Show Films and its cards" }));
      const empty = screen.getByRole("group", { name: "Films, section with nothing to show" });
      expect(document.activeElement).toBe(empty);
      expect(within(empty).queryByRole("button", { name: "Show Films and its cards" })).toBeNull();
      fireEvent.click(within(empty).getByRole("button", { name: "Ungroup Films" }));
      expect(screen.queryByText("Films")).toBeNull();
      expect(document.activeElement?.getAttribute("data-widget-id")).toBe("b");
    });

    it("can have the id of one of the cards", () => {
      render(ui({ editing: true, areas: [{ id: "d", title: "Films" }] }));
      expect(read()).toBe("a[bc]d");
      fireEvent.click(screen.getByRole("button", { name: "Move Films down" }));
      expect(read()).toBe("ad[bc]");
      fireEvent.click(within(screen.getByRole("group", { name: "Films, section" })).getByRole("button", { name: "Hide" }));
      expect(read()).toBe("ad");
      const outlined = [...document.querySelectorAll("[data-widget-id], [data-area-id]")].filter((el) => el.className.includes("ring-violet-400/60"));
      expect(outlined.map((el) => el.getAttribute("aria-label"))).toEqual(["Films, hidden section"]);
    });

    it("keeps the keyboard through an Undo and a Redo", async () => {
      render(ui({ editing: true }));
      const frame = () => screen.getByRole("group", { name: "Films, section" });
      fireEvent.click(within(frame()).getByRole("button", { name: "Hide" }));
      const show = within(screen.getByRole("group", { name: "Films, hidden section" })).getByRole("button", { name: "Show Films and its cards" });
      show.focus();
      fireEvent.keyDown(window, { key: "z", ctrlKey: true });
      await waitFor(() => expect(document.activeElement).toBe(frame()));
      within(frame()).getByRole("button", { name: "Hide" }).focus();
      fireEvent.keyDown(window, { key: "y", ctrlKey: true });
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("group", { name: "Films, hidden section" })));
    });

    it("goes with its cards that are selected with others in the Phone view", () => {
      render(ui({ editing: true }));
      fireEvent.click(screen.getByRole("button", { name: "Phone" }));
      pick("c");
      pick("a", true);
      const press = (key: string) => fireEvent.keyDown(screen.getByRole("group", { name: "Card a" }), { key });
      press("ArrowDown");
      expect(read()).toBe("da[bc]");
      expect(said()).toBe("2 cards moved down, with their sections");
      press("ArrowDown");
      expect(read()).toBe("da[bc]");
      expect(said()).toBe("2 cards are already at the end, with their sections");
      press("ArrowUp");
      expect(read()).toBe("a[bc]d");
      expect(said()).toBe("2 cards moved up, with their sections");
    });

    it("moves as one, and a card beside it steps over it", () => {
      render(ui({ editing: true }));
      fireEvent.click(screen.getByRole("button", { name: "Move Films up" }));
      expect(read()).toBe("[bc]ad");
      expect(said()).toBe("Films moved to position 1 of 3");
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move Films down" }));
      pick("a");
      fireEvent.click(screen.getByRole("button", { name: "Move Card a earlier" }));
      expect(read()).toBe("a[bc]d");
      expect(said()).toBe("Card a moved to position 1 of 3");
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      expect(said()).toBe("Undid: Films and Card a have swapped back");
      expect(screen.getByRole("button", { name: "Revert" }).hasAttribute("aria-disabled")).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      // As it was when they started (#1250).
      expect(screen.getByRole("button", { name: "Revert" }).getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      expect(said()).toBe("Redid: Card a and Films have swapped again");
    });

    it("keeps a card within it that's moved by its keys and buttons", () => {
      render(ui({ editing: true }));
      pick("b");
      expect(screen.getByRole("button", { name: "Move Card b earlier" })).toHaveProperty("disabled", true);
      fireEvent.click(screen.getByRole("button", { name: "Move Card b later" }));
      expect(read()).toBe("a[cb]d");
      expect(said()).toBe("Card b moved to position 2 of 2 in Films");
      expect(screen.getByRole("button", { name: "Move Card b later" })).toHaveProperty("disabled", true);
    });

    it("takes a card in and out by its menu, and goes with its last", () => {
      render(ui({ editing: true }));
      pick("a");
      expect(sections().getByRole("button", { name: "None" }).getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(sections().getByRole("button", { name: "Films" }));
      expect(read()).toBe("[bca]d");
      expect(said()).toBe("Card a moved into Films");
      expect(sections().getByRole("button", { name: "Films" }).getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(sections().getByRole("button", { name: "None" }));
      expect(read()).toBe("[bc]ad");
      expect(said()).toBe("Card a moved out of Films");
      pick("b");
      pick("c", true);
      fireEvent.click(sections().getByRole("button", { name: "None" }));
      expect(read()).toBe("bcad");
      expect(said()).toBe("2 cards moved out of Films. Films had no other card, and is gone");
    });

    it("brings cards selected in and out of it together where the last one picked is", () => {
      render(ui({ editing: true }));
      pick("a");
      pick("b", true);
      fireEvent.keyDown(screen.getByRole("group", { name: "Card b" }), { key: "ArrowDown" });
      expect(read()).toBe("[abc]d");
    });

    it("moves with the arrow keys once it's named, and says so", () => {
      render(ui({ editing: true }));
      const frame = () => screen.getByRole("group", { name: "Films, section" });
      fireEvent.keyDown(screen.getByRole("textbox", { name: "Section title" }), { key: "Enter" });
      expect(document.activeElement).toBe(frame());
      expect(document.getElementById(frame().getAttribute("aria-describedby")!)?.textContent).toBe("The up and down arrow keys move it.");
      fireEvent.keyDown(frame(), { key: "ArrowDown" });
      expect(read()).toBe("ad[bc]");
      expect(said()).toBe("Films moved to position 3 of 3");
      // The keyboard stays with it, and there's nowhere further.
      expect(document.activeElement).toBe(frame());
      fireEvent.keyDown(frame(), { key: "ArrowDown" });
      expect(read()).toBe("ad[bc]");
      // A card's own keys are its own.
      pick("c");
      fireEvent.keyDown(screen.getByRole("group", { name: "Card c" }), { key: "ArrowUp" });
      expect(read()).toBe("ad[cb]");
    });

    it("hides whole into the tray, and is shown whole from there", () => {
      render(ui({ editing: true }));
      fireEvent.click(within(screen.getByRole("group", { name: "Films, section" })).getByRole("button", { name: "Hide" }));
      expect(read()).toBe("ad");
      expect(said()).toBe("Films hidden, with its 2 cards");
      const tray = screen.getByRole("group", { name: "Films, hidden section" });
      expect(within(tray).getByRole("button", { name: "Show Card b" })).toBeTruthy();
      expect(document.activeElement).toBe(tray);
      fireEvent.click(within(tray).getByRole("button", { name: "Show Films and its cards" }));
      expect(read()).toBe("a[bc]d");
      expect(document.activeElement).toBe(screen.getByRole("group", { name: "Films, section" }));
    });

    it("starts closed for others, open here, and comes apart", () => {
      localStorage.setItem(FOLDS_KEY, '{"home/s":true,"home/t":true}');
      window.dispatchEvent(new StorageEvent("storage", { key: FOLDS_KEY }));
      render(ui({ editing: true }));
      const frame = () => within(screen.getByRole("group", { name: "Films, section" }));
      fireEvent.click(frame().getAllByRole("button", { name: "Starts closed" })[0]);
      expect(frame().getAllByRole("button", { name: "Starts closed" })[0].getAttribute("aria-pressed")).toBe("true");
      expect(said()).toBe("Films starts closed");
      // On this device too, which remembered it open.
      expect(JSON.parse(localStorage.getItem(FOLDS_KEY)!)).toEqual({ "home/t": true });
      expect(read()).toBe("a[bc]d");
      fireEvent.click(frame().getAllByRole("button", { name: "Ungroup" })[0]);
      expect(read()).toBe("abcd");
      expect(said()).toBe("Films taken apart. Its cards keep their order");
    });

    it("says when a title is as long as it can be", () => {
      render(ui({ editing: true }));
      const title = screen.getByRole<HTMLInputElement>("textbox", { name: "Section title" });
      fireEvent.change(title, { target: { value: "x".repeat(59) } });
      expect(screen.queryByText("It takes up to 60 characters.")).toBeNull();
      fireEvent.change(title, { target: { value: "x".repeat(60) } });
      expect(screen.getByText("It takes up to 60 characters.")).toBeTruthy();
      fireEvent.keyDown(title, { key: "Enter" });
      expect(screen.queryByText("It takes up to 60 characters.")).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("group", { name: `${"x".repeat(60)}, section` }));
    });

    it("goes past a whole row of cards, not between two of them", () => {
      // Three cards side by side, then the section.
      render(ui({ editing: true, inIt: "d" }));
      expect(read()).toBe("abc[d]");
      fireEvent.click(screen.getByRole("button", { name: "Move Films up" }));
      expect(read()).toBe("[d]abc");
      expect(said()).toBe("Films moved to position 1 of 4");
      fireEvent.click(screen.getByRole("button", { name: "Move Films down" }));
      expect(read()).toBe("abc[d]");
    });

    it("says what its heading's button does, and no more", () => {
      render(ui({ editing: true }));
      pick("a");
      fireEvent.click(screen.getByRole("button", { name: "Hide heading" }));
      const button = screen.getByRole("button", { name: "Show heading" });
      expect(button.hasAttribute("aria-pressed")).toBe(false);
    });

    it("says when an arrow key has nowhere to take a card", () => {
      render(ui({ editing: true }));
      pick("c");
      fireEvent.keyDown(screen.getByRole("group", { name: "Card c" }), { key: "ArrowRight" });
      expect(said()).toBe("Card c can’t go further right in its section");
      pick("d");
      fireEvent.keyDown(screen.getByRole("group", { name: "Card d" }), { key: "ArrowRight" });
      expect(said()).toBe("Card d can’t go further right");
      expect(read()).toBe("a[bc]d");
    });

    // A card focused after a finger's drag had the browser take it for the
    // keyboard's, and what the keys do lay over the next one.
    it("says whether a press or a key came last, for what the keys do", () => {
      render(ui({ editing: true }));
      const pressed = () => document.querySelector("[style*='--cell-bleed']")!.hasAttribute("data-pressed");
      expect(pressed()).toBe(false);
      fireEvent.pointerDown(document.body);
      expect(pressed()).toBe(true);
      fireEvent.keyDown(document.body, { key: "Tab" });
      expect(pressed()).toBe(false);
    });

    it("is made from the Phone view, under Wide screen", () => {
      render(ui({ editing: true, areas: [], inIt: "", phone: [{ widget: "d" }] }));
      fireEvent.click(screen.getByRole("button", { name: "Phone" }));
      expect(read()).toBe("dabc");
      pick("b");
      fireEvent.click(sections().getByRole("button", { name: "New section" }));
      expect(screen.getByRole("button", { name: "Wide screen" }).getAttribute("aria-pressed")).toBe("true");
      expect(read()).toBe("a[b]cd");
      expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Section title" }));
      expect(said()).toBe("New section with 1 card, under Wide screen");
    });

    it("lists one of its cards it hides with this board's, though another board has it", () => {
      render(ui({ editing: true, off: "c", elsewhere: { c: ["Media"] } }));
      expect(screen.getByText("Hidden in Films")).toBeTruthy();
      expect(screen.queryByText(/widgets? on your other boards/)).toBeNull();
    });

    it("is moved and left out in the Phone view, and no more", () => {
      render(ui({ editing: true }));
      fireEvent.click(screen.getByRole("button", { name: "Phone" }));
      const frame = () => within(screen.getByRole("group", { name: "Films, section" }));
      expect(screen.queryByRole("textbox", { name: "Section title" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Ungroup" })).toBeNull();
      // Where those are, and the way there (#1325).
      expect(frame().getByText(/are under Wide screen/)).toBeTruthy();
      fireEvent.click(frame().getByRole("button", { name: "Open it under Wide screen" }));
      expect(screen.getByRole("button", { name: "Wide screen" }).getAttribute("aria-pressed")).toBe("true");
      expect(document.activeElement).toBe(screen.getByRole("group", { name: "Films, section" }));
      expect(frame().getAllByRole("button", { name: "Ungroup" }).length).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole("button", { name: "Phone" }));
      fireEvent.click(screen.getByRole("button", { name: "Move Films down" }));
      expect(read()).toBe("ad[bc]");
      // Which cards are in it isn't a phone's to say: a new one is made under
      // Wide screen, where its title is typed.
      pick("a");
      expect(sections().getAllByRole("button").map((b) => b.textContent)).toEqual(["New section"]);
      expect(sections().getByText("Sections are the same on every screen. Making one takes you to Wide screen.")).toBeTruthy();
      fireEvent.click(frame().getByRole("button", { name: "Hide on phones" }));
      expect(read()).toBe("ad");
      expect(said()).toBe("Films hidden on phones and most upright tablets, with its 2 cards");
      fireEvent.click(screen.getByRole("button", { name: "Wide screen" }));
      expect(read()).toBe("a[bc]d");
    });
  });
});

// #831: a card's own look, on its place on the board.
describe("Dashboard's cards with a look of their own", () => {
  const look = { fill: "none", accent: "sky" } as const;
  const notes = (id: string, own?: object) => ({ id, type: "notes", title: `Card ${id}`, content: id, ...(own ? { look: own } : {}) });
  const data = { ...DATA, instances: { a: notes("a", look), b: notes("b") }, names: { a: "Card a", b: "Card b" } } as unknown as HomeData;
  const ui = (editing = false) => (
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
      <EditModeProvider isAdmin initialEditing={editing}>
        <CustomizeProvider>
          <Dashboard
            boardId="home"
            isHome
            widgets={["a", "b"].map((id) => ({ id, type: "notes" as const, span: 12, hidden: false, ...(id === "a" ? { height: 240 } : {}) }))}
            data={data}
          />
        </CustomizeProvider>
      </EditModeProvider>
    </PrefsProvider>
  );
  // The heading the card draws: the editor's own chip says its name too.
  const heading = (card: string) => [...document.querySelectorAll("h2.card-title")].find((h) => h.textContent === card);
  const looks = (card: string) => [...(heading(card)?.closest(".card-look")?.classList ?? [])].filter((c) => /^(card-)?look/.test(c));
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {};
  });

  it("wear it on their cell, at a set height too, and leave the others alone", () => {
    render(ui());
    expect(looks("Card a")).toEqual(["card-look", "look-fill-none", "look-accent", "look-accent-sky"]);
    // The cell a set height is found by, with no box between it and the card.
    expect(heading("Card a")!.closest(".card-look")!.classList).toContain("widget-sized");
    expect(document.querySelectorAll(".card-look")).toHaveLength(1);
    expect(looks("Card b")).toEqual([]);
  });

  it("wear it in the editor, and a choice in the panel before it's saved", async () => {
    const user = userEvent.setup();
    const api = await import("./admin/settingsApi");
    vi.mocked(api.fetchWidgetForEditing).mockResolvedValue({ widget: notes("b"), groups: [], tags: [], integrations: [], boards: ["Home"] } as never);
    render(ui(true));
    expect(looks("Card a")).toContain("look-fill-none");
    await user.click(screen.getByRole("group", { name: "Card b" }));
    await user.click(screen.getByRole("button", { name: /^Configure/ }));
    const panel = await screen.findByRole("region", { name: "Look" });
    const choose = (group: string, name: string) => user.click(within(within(panel).getByRole("group", { name: group })).getByRole("button", { name }));
    await choose("Border", "None");
    expect(looks("Card b")).toContain("look-borderless");
    expect(api.saveWidget).not.toHaveBeenCalled();
    await choose("Border", "As themed");
    expect(looks("Card b")).toEqual([]);
    // Its heading is this board's to hide: the layout's own label toggle.
    await choose("Heading", "Hidden");
    expect(heading("Card b")).toBeUndefined();
    await choose("Heading", "Large");
    expect(looks("Card b")).toContain("look-title-large");
  });

  // The board went on showing a look that was never saved.
  it("drop a choice that couldn't be saved, once the panel closes", async () => {
    const user = userEvent.setup();
    const api = await import("./admin/settingsApi");
    vi.mocked(api.fetchWidgetForEditing).mockResolvedValue({ widget: notes("b"), groups: [], tags: [], integrations: [], boards: ["Home"] } as never);
    vi.mocked(api.saveWidget).mockRejectedValue(new Error("Couldn't save"));
    render(ui(true));
    await user.click(screen.getByRole("group", { name: "Card b" }));
    await user.click(screen.getByRole("button", { name: /^Configure/ }));
    const panel = await screen.findByRole("region", { name: "Look" });
    await user.click(within(within(panel).getByRole("group", { name: "Border" })).getByRole("button", { name: "None" }));
    await user.click(screen.getByRole("button", { name: "Save now" }));
    await screen.findByText(/Couldn't save/);
    // Still what the panel says, while it's open.
    expect(looks("Card b")).toContain("look-borderless");
    await user.click(within(screen.getByRole("dialog", { name: /Card b/ })).getByRole("button", { name: /^Close/ }));
    await user.click(await screen.findByRole("button", { name: "Leave without them" }));
    await waitFor(() => expect(looks("Card b")).toEqual([]));
    vi.mocked(api.saveWidget).mockReset();
  });

  it("say a hidden heading is shown again from the wide screen, beside a phone's view", async () => {
    const user = userEvent.setup();
    const api = await import("./admin/settingsApi");
    vi.mocked(api.fetchWidgetForEditing).mockResolvedValue({ widget: notes("b"), groups: [], tags: [], integrations: [], boards: ["Home"] } as never);
    render(ui(true));
    await user.click(screen.getByRole("group", { name: "Card b" }));
    await user.click(screen.getByRole("button", { name: /^Configure/ }));
    const chips = async () => within(await screen.findByRole("group", { name: "Heading" }));
    await user.click((await chips()).getByRole("button", { name: "Hidden" }));
    await user.click(screen.getByRole("button", { name: "Phone" }));
    expect((await chips()).queryByRole("button", { name: "Hidden" })).toBeNull();
    screen.getByText(/Under Wide screen it can be shown again/);
  });
});

// #1392: what Just for me and the editor showed of each other's, and of a
// board with nothing to pin or hide.
describe("Just for me and For everyone, each about its own (#1392)", () => {
  const app = (id: string, name: string) => ({ id, name, url: `https://${id}.example`, icon: "", group: "", tags: [], private: false });
  const some = (apps = [app("plex", "Plex")]) =>
    ({
      ...DATA,
      apps,
      instances: { ...DATA.instances, favorites: { type: "favorites" }, apps: { type: "apps", title: "Media", filter: { group: "", tag: "", private: "show" } } },
    }) as unknown as HomeData;
  type Row = { id: string; type: "favorites" | "apps" | "notes" | "status"; area?: string };
  const show = (rows: Row[], { data = some(), ownHome = true, homeIsMine }: { data?: HomeData; ownHome?: boolean; homeIsMine?: boolean } = {}) =>
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME} account={{ id: "sam", name: "Sam" }}>
        <EditModeProvider isAdmin>
          <CustomizeProvider>
            <Menu />
            <Dashboard
              boardId="kitchen"
              boardName="Kitchen"
              isHome={ownHome}
              ownHome={ownHome}
              homeIsMine={homeIsMine}
              widgets={rows.map((w) => ({ span: 24, hidden: false, ...w }))}
              areas={rows.some((w) => w.area) ? [{ id: "s", title: "Later", collapsed: true }] : undefined}
              data={data}
            />
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );

  it("says how to pin under an empty Favorites' strip, on a larger screen too", async () => {
    const user = userEvent.setup();
    show([{ id: "favorites", type: "favorites" }, { id: "apps", type: "apps" }]);
    const words = () => screen.queryAllByText("No favorites pinned. Press the star on an app.").filter((p) => p.className.includes("on-phone:hidden"));
    expect(words()).toHaveLength(0);
    await choose(user, "Customize");
    screen.getByRole("button", { name: "Hide Favorites" });
    expect(words()).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Pin Plex to favorites" }));
    expect(words()).toHaveLength(0);
  });

  it("shows an app hidden just for me as everyone has it, in the editor", async () => {
    const user = userEvent.setup();
    localStorage.setItem("ctrlcenter:dashboard", JSON.stringify({ hiddenApps: ["plex"], hiddenGroups: [] }));
    show([{ id: "apps", type: "apps" }]);
    await choose(user, "Customize");
    const tile = () => screen.getByText("Plex").closest(".glass-card")!;
    expect(tile().hasAttribute("data-hidden")).toBe(true);
    await user.click(sideButton("For everyone"));
    expect(tile().hasAttribute("data-hidden")).toBe(false);
    expect(tile().className).not.toContain("border-dashed");
  });

  it("opens a section with something to pin or hide, and leaves the others to be folded", async () => {
    const user = userEvent.setup();
    const later = () => screen.queryByRole("button", { name: /^Later/ });
    const isOpen = () => document.querySelector("[data-area-id]")!.getAttribute("data-open");
    // Nothing in it to pin, on a board whose cards can't be hidden.
    const first = show([{ id: "notes-1", type: "notes", area: "s" }, { id: "apps", type: "apps" }], { ownHome: false });
    await choose(user, "Customize");
    expect(isOpen()).not.toBe("true");
    await user.click(later()!);
    expect(isOpen()).toBe("true");
    first.unmount();
    localStorage.clear();
    // Its apps; and on the home board, any card.
    for (const [rows, ownHome] of [
      [[{ id: "apps", type: "apps", area: "s" }], false],
      [[{ id: "notes-1", type: "notes", area: "s" }], true],
    ] as [Row[], boolean][]) {
      const { unmount } = show(rows, { ownHome });
      expect(isOpen()).not.toBe("true");
      await choose(user, "Customize");
      expect(isOpen()).toBe("true");
      expect(later()).toBeNull();
      unmount();
    }
  });

  // The page is headed with the board's name where nothing greets on it.
  it.each([
    ["with a greeting", "greeting", "H1"],
    ["without one", "notes", "H2"],
  ] as const)("names the editor under the page's one heading, %s", (_, type, tag) => {
    render(
      <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
        <EditModeProvider isAdmin initialEditing>
          <CustomizeProvider>
            <Dashboard boardId="home" isHome widgets={[{ id: "notes-1", type, span: 24, hidden: false }]} data={DATA} />
          </CustomizeProvider>
        </EditModeProvider>
      </PrefsProvider>
    );
    expect(screen.getByRole("heading", { name: "Editing the layout" }).tagName).toBe(tag);
  });

  it("starts an empty board with Add widget, and says where what's hidden goes", async () => {
    const user = userEvent.setup();
    const { unmount } = show([], { ownHome: false });
    await edit(user);
    const empty = () => document.querySelector<HTMLElement>("[data-empty-editor]");
    expect(empty()!.textContent).toBe("Nothing on Kitchen yetAdd a widget to start.Add widget");
    // The script that lays the grid out takes what follows it for the grid.
    expect(empty()!.nextElementSibling?.tagName).toBe("SCRIPT");
    await user.click(within(empty()!).getByRole("button", { name: "Add widget" }));
    screen.getByRole("dialog", { name: "Add a widget" });
    unmount();
    window.localStorage.clear();
    show([{ id: "notes-1", type: "notes" }], { ownHome: false });
    await edit(user);
    expect(empty()).toBeNull();
    await user.click(screen.getByRole("group", { name: "House rules" }));
    await user.click(screen.getByRole("button", { name: "Hide" }));
    expect(empty()!.textContent).toContain("Add a widget, or show one from the list below.");
    // Not only visitors: the board may not be one they can open.
    screen.getByText(/^The page leaves these out: the hidden ones by choice/);
  });

  it("says a card with nothing to show yet is on the board, waiting", async () => {
    const user = userEvent.setup();
    const { unmount } = show([{ id: "status-1", type: "status" }], { ownHome: false });
    await edit(user);
    const empty = () => document.querySelector("[data-empty-editor]")!.textContent;
    expect(empty()).toBe("Status is on Kitchen, waiting for something to showThe list below says for what.Add widget");
    unmount();
    window.localStorage.clear();
    show([{ id: "status-1", type: "status" }, { id: "favorites-1", type: "favorites" }], { ownHome: false });
    await edit(user);
    expect(empty()).toBe("2 cards are on Kitchen, waiting for something to showThe list below says for what.Add widget");
  });

  it("says an empty board is, without pointing to the switch beside it", async () => {
    const user = userEvent.setup();
    show([], { ownHome: false });
    const line = () => document.querySelector("[data-empty-board]")!.textContent;
    expect(line()).toBe("Nothing on Kitchen yetCustomize for everyone");
    await choose(user, "Customize");
    expect(bar().textContent).toContain("There's nothing to pin or hide on Kitchen. Any card can be hidden on your home board.");
    expect(line()).toBe("Nothing on Kitchen yet");
  });

  it("sends nobody to their home board to hide a card when that's My board", async () => {
    const user = userEvent.setup();
    show([], { ownHome: false, homeIsMine: true });
    await choose(user, "Customize");
    expect(bar().textContent).toContain("There's nothing to pin or hide on Kitchen.");
    expect(bar().textContent).not.toContain("home board");
  });
});
