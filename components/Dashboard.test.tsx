import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { PrefsProvider, type DefaultTheme } from "./PrefsProvider";
import { EditModeProvider, useEditMode } from "./EditMode";
import { CustomizeProvider, useCustomize } from "./Customize";
import { CustomizeToggle } from "./widgets/PhoneFavorites";
import type { HomeData } from "@/lib/widgets/data";

const router = vi.hoisted(() => ({ push: () => {}, refresh: () => {}, replace: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));
vi.mock("./admin/settingsApi", () => ({ saveBoardLayout: vi.fn(async () => {}), createWidget: vi.fn() }));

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
  initialNow: "2026-12-14T12:00:00Z",
  weatherEnabled: false,
  statusEnabled: false,
  instances: { "notes-1": { type: "notes", title: "House rules", content: "Be kind." } },
  labels: { "notes-1": "House rules" },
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
