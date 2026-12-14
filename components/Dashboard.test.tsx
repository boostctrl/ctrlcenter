import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, render, screen, fireEvent } from "@testing-library/react";
import { PrefsProvider, type DefaultTheme } from "./PrefsProvider";
import { EditModeProvider, useEditMode } from "./EditMode";
import { CustomizeProvider } from "./Customize";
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

// The way into the editor, as the site bar's menu offers it.
function Opener() {
  const { setEditing } = useEditMode();
  return (
    <button type="button" onClick={() => setEditing(true)}>
      Edit this dashboard
    </button>
  );
}

function mount() {
  return render(
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={DEFAULT_THEME}>
      <EditModeProvider isAdmin>
        <CustomizeProvider>
          <Opener />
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
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Edit this dashboard" }));
    expect(screen.getByRole("toolbar", { name: "Layout editor" })).toBeTruthy();
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(screen.queryByRole("toolbar", { name: "Layout editor" })).toBeNull();
    expect(document.querySelector("[aria-live='polite']")?.textContent).toBe("Left the layout editor.");
  });
});
