import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newInstance } from "@/lib/schema/instances";
import type { AppItem } from "@/lib/schema";
import type { HomeData } from "@/lib/widgets/data";
import type { LayoutWidget } from "@/lib/layout";
import { PrefsProvider, useFavorites, useMyDashboard, type DefaultTheme } from "../PrefsProvider";
import { CustomizeBanner, CustomizeProvider, HiddenLine, hiddenGroupsOn, useCustomize } from "../Customize";

// A member's own dashboard (#643): Customize hides apps and whole groups
// from it, for them alone, and a line under the page brings them back.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  }
);
const { WIDGET_RENDERERS } = await import("./registry");

const THEME: DefaultTheme = { mode: "dark", design: "glass", scene: "aurora", font: "jakarta", accentFrom: "#a5f3fc", accentTo: "#4ade80" };
const app = (id: string, name: string, group: string): AppItem => ({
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
  pushToken: "",
  group,
  tags: [],
  mac: "",
  wakeAddress: "",
});
const apps = [app("plex", "Plex", "media"), app("jellyfin", "Jellyfin", "media"), app("wiki", "Wiki", "tools")];
const data = {
  apps,
  bookmarks: [],
  groups: [],
  instances: {
    media: { ...newInstance("apps", "media"), title: "Media", filter: { group: "media" } },
    tools: { ...newInstance("apps", "tools"), title: "Tools", filter: { group: "tools" } },
  },
} as unknown as HomeData;
const widget = (id: string, type: LayoutWidget["type"]): LayoutWidget => ({ id, type, span: 24, hidden: false });
const WIDGETS = [widget("favorites", "favorites"), widget("media", "apps"), widget("tools", "apps")];

// Wired as Dashboard wires it.
function Board() {
  const { on } = useCustomize();
  const { favorites } = useFavorites();
  const { hiddenApps, hiddenGroups } = useMyDashboard();
  const ctx = {
    data,
    editing: false,
    favoriteApps: apps.filter((a) => favorites.includes(a.id)),
    boardTitle: null,
    firstAppsId: "media",
    customizing: on,
    hiddenApps,
    hiddenGroups,
  };
  return (
    <>
      <CustomizeBanner />
      {WIDGETS.map((w) => (
        <div key={w.id} data-testid={w.id}>
          {WIDGET_RENDERERS[w.type](w, ctx)}
        </div>
      ))}
      <HiddenLine
        apps={apps.filter((a) => hiddenApps.has(a.id)).length}
        groups={hiddenGroupsOn(WIDGETS, hiddenGroups)}
      />
    </>
  );
}

const mount = (signedIn = true) =>
  render(
    <PrefsProvider
      defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }}
      weatherEnabled={false}
      defaultTheme={THEME}
      account={signedIn ? { id: "sam", name: "Sam" } : null}
    >
      <CustomizeProvider>
        <Board />
      </CustomizeProvider>
    </PrefsProvider>
  );
const customize = () => screen.getAllByRole("button", { name: "Customize" })[0];
const group = (id: string) => within(screen.getByTestId(id));

beforeEach(() => {
  localStorage.clear();
  window.matchMedia = ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
});

describe("hiding from your dashboard (#643)", () => {
  it("hides an app, shows it faded while customizing, and brings it back from the line under the page", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(customize());
    await user.click(screen.getByRole("button", { name: "Hide Plex" }));
    // Still there while customizing, faded, to show again.
    const faded = screen.getByRole("button", { name: "Show Plex" }).closest("[data-hidden]")!;
    expect(faded.className).toContain("border-dashed");
    expect(within(faded as HTMLElement).queryByRole("button", { name: /Pin Plex/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(group("media").queryByRole("link", { name: "Plex" })).toBeNull();
    group("media").getByRole("link", { name: "Jellyfin" });
    screen.getByText("1 app hidden from your dashboard.");
    expect(JSON.parse(localStorage.getItem("ctrlcenter:dashboard")!)).toEqual({ hiddenApps: ["plex"], hiddenGroups: [] });
    await user.click(screen.getByRole("button", { name: "Back to the site's layout" }));
    group("media").getByRole("link", { name: "Plex" });
    expect(screen.queryByText(/hidden from your dashboard/)).toBeNull();
    expect(localStorage.getItem("ctrlcenter:dashboard")).toBeNull();
  });

  it("unpins an app it hides", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(customize());
    await user.click(screen.getByRole("button", { name: "Pin Plex to favorites" }));
    expect(JSON.parse(localStorage.getItem("ctrlcenter:favorites")!)).toEqual(["plex"]);
    // The favorites' own card has its star, not a hide badge.
    expect(screen.getAllByRole("button", { name: "Hide Plex" })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Hide Plex" }));
    expect(JSON.parse(localStorage.getItem("ctrlcenter:favorites")!)).toEqual([]);
    screen.getByText(/Nothing pinned yet/);
  });

  it("hides a whole group, and counts it with the apps", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(customize());
    await user.click(screen.getAllByRole("button", { name: "Hide Tools" })[0]);
    // Faded while customizing, with Show beside its title.
    expect(screen.getAllByRole("button", { name: "Show Tools" }).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Hide Jellyfin" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByTestId("tools").childElementCount).toBe(0);
    screen.getByText("1 app and 1 group hidden from your dashboard.");
  });

  // #660: one the admin hid for everyone isn't the member's to show again.
  it("counts no group the admin hid for everyone", () => {
    const hidden = new Set(["media", "tools"]);
    expect(hiddenGroupsOn([widget("media", "apps"), widget("tools", "apps")], hidden)).toBe(2);
    expect(hiddenGroupsOn([widget("media", "apps"), { ...widget("tools", "apps"), hidden: true }], hidden)).toBe(1);
    expect(hiddenGroupsOn([widget("favorites", "favorites")], new Set(["favorites"]))).toBe(0);
  });

  it("offers a visitor the pin alone", async () => {
    const user = userEvent.setup();
    mount(false);
    await user.click(customize());
    screen.getByText("Press the star on an app to pin it. Only you see this.");
    expect(screen.queryByRole("button", { name: /^Hide / })).toBeNull();
    screen.getByRole("button", { name: "Pin Plex to favorites" });
  });

  it("leaves a visitor's browser's hidden list unused", () => {
    localStorage.setItem("ctrlcenter:dashboard", JSON.stringify({ hiddenApps: ["plex"], hiddenGroups: ["tools"] }));
    mount(false);
    group("media").getByRole("link", { name: "Plex" });
    group("tools").getByRole("link", { name: "Wiki" });
  });
});
