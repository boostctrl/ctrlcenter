import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { newInstance } from "@/lib/schema/instances";
import type { AppItem } from "@/lib/schema";
import type { HomeData } from "@/lib/widgets/data";
import type { LayoutWidget } from "@/lib/layout";
import { CustomizeBanner, CustomizeProvider } from "../Customize";

// The dashboard on a phone (#642): favorites first as icons, with
// Customize to pin by touch (#633); apps widgets that fold.
let favorites: string[] = [];
vi.mock("../PrefsProvider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../PrefsProvider")>()),
  useFavorites: () => {
    const [list, setList] = useState(favorites);
    return {
      favorites: list,
      toggleFavorite: (id: string) => setList((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id])),
    };
  },
  useLookPrefs: () => ({ surfaceIsLight: false }),
  useMyDashboard: () => ({ canHide: false, hiddenApps: new Set(), hiddenGroups: new Set() }),
}));
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  }
);

const { WIDGET_RENDERERS } = await import("./registry");

const app = (id: string, name: string): AppItem => ({
  id,
  name,
  subtitle: "",
  url: `https://${id}.example`,
  icon: "",
  expectStatus: "",
  checkType: "http",
  keyword: "",
  private: false,
  monitor: true,
  onBoards: true,
  jsonQuery: "",
  dnsName: "",
  pushToken: "",
  group: "",
  tags: [],
  mac: "",
  wakeAddress: "",
});
const apps = [app("plex", "Plex"), app("nas", "NAS"), app("wiki", "Wiki")];
const data = {
  apps,
  bookmarks: [],
  groups: [],
  instances: {
    media: { ...newInstance("apps", "media"), title: "Media" },
    tools: { ...newInstance("apps", "tools"), title: "Tools" },
  },
} as unknown as HomeData;
const ctx = (over: { favoriteApps?: AppItem[]; editing?: boolean; hasApps?: boolean } = {}) => ({
  data,
  editing: false,
  favoriteApps: [],
  hasApps: true,
  boardTitle: null,
  firstAppsId: "media",
  customizing: false,
  hiddenApps: new Set<string>(),
  hiddenGroups: new Set<string>(),
  ...over,
});
const widget = (id: string, type: LayoutWidget["type"]): LayoutWidget => ({ id, type, span: 24, hidden: false });

beforeEach(() => {
  favorites = [];
});

describe("the dashboard on a phone (#642)", () => {
  it("offers Customize beside Favorites even before anything is pinned, and pins by touch", async () => {
    const user = userEvent.setup();
    render(
      <CustomizeProvider>
        <CustomizeBanner />
        {WIDGET_RENDERERS.favorites(widget("favorites", "favorites"), ctx())}
        {WIDGET_RENDERERS.apps(widget("media", "apps"), ctx())}
      </CustomizeProvider>
    );
    screen.getByText(/Nothing pinned yet/);
    // No pin to find on a phone's compact tile until Customize is on.
    expect(screen.getByRole("button", { name: "Pin Plex to favorites" }).className).toContain("max-md:hidden");
    await user.click(screen.getAllByRole("button", { name: "Customize" })[0]);
    screen.getByText("Customizing.");
    const pin = screen.getByRole("button", { name: "Pin Plex to favorites" });
    expect(pin.className).not.toContain("max-md:hidden");
    expect(pin.className).toContain("h-11 w-11");
    await user.click(pin);
    expect(screen.getByRole("button", { name: "Unpin Plex" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("Customizing.")).toBeNull();
  });

  // #726: with no apps to pin, it doesn't ask for one.
  it("leaves Favorites out while there are no apps to pin", () => {
    expect(WIDGET_RENDERERS.favorites(widget("favorites", "favorites"), ctx({ hasApps: false }))).toBeNull();
  });

  it("shows the pinned apps four across as icons", () => {
    render(<CustomizeProvider>{WIDGET_RENDERERS.favorites(widget("favorites", "favorites"), ctx({ favoriteApps: [apps[0], apps[2]] }))}</CustomizeProvider>);
    const phone = screen.getAllByRole("button", { name: "Customize" })[0].closest("div.md\\:hidden")!;
    expect(within(phone as HTMLElement).getAllByRole("link")).toHaveLength(2);
    within(phone as HTMLElement).getByRole("link", { name: "Plex" });
    within(phone as HTMLElement).getByRole("link", { name: "Wiki" });
    expect(phone.querySelector("ul")!.className).toContain("grid-cols-4");
  });

  it("folds an apps widget to its count, the first one open, and lays its apps two across", async () => {
    const user = userEvent.setup();
    render(
      <CustomizeProvider>
        {WIDGET_RENDERERS.apps(widget("media", "apps"), ctx())}
        {WIDGET_RENDERERS.apps(widget("tools", "apps"), ctx())}
      </CustomizeProvider>
    );
    const media = screen.getByRole("button", { name: /^Media/ });
    const tools = screen.getByRole("button", { name: /^Tools/ });
    expect(media.textContent).toContain("3 apps");
    expect(media.getAttribute("aria-expanded")).toBe("true");
    expect(tools.getAttribute("aria-expanded")).toBe("false");
    const toolsBox = document.getElementById(tools.getAttribute("aria-controls")!)!;
    expect(toolsBox.className).toContain("max-md:hidden");
    expect(toolsBox.firstElementChild!.className).toContain("max-md:grid-cols-2");
    await user.click(tools);
    expect(tools.getAttribute("aria-expanded")).toBe("true");
    expect(toolsBox.className).not.toContain("max-md:hidden");
  });

  it("leaves an apps widget unfolded in the layout editor", () => {
    render(<CustomizeProvider>{WIDGET_RENDERERS.apps(widget("tools", "apps"), ctx({ editing: true }))}</CustomizeProvider>);
    expect(screen.queryByRole("button", { name: /^Tools/ })).toBeNull();
    screen.getByRole("heading", { name: "Tools" });
  });
});

describe("a member's board in View as (#786)", () => {
  it("keeps Favorites in its place without their pins, and offers nothing to pin", () => {
    favorites = ["plex"];
    render(
      <CustomizeProvider locked>
        {WIDGET_RENDERERS.favorites(widget("favorites", "favorites"), { ...ctx(), viewAs: true })}
        {WIDGET_RENDERERS.apps(widget("media", "apps"), { ...ctx(), viewAs: true })}
      </CustomizeProvider>
    );
    screen.getByText(/Their favorites go here/);
    expect(screen.queryByText(/Nothing pinned/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Customize" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Pin / })).toBeNull();
  });
});
