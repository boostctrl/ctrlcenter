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
