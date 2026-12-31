import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newInstance } from "@/lib/schema/instances";
import type { AppItem } from "@/lib/schema";
import type { HomeData } from "@/lib/widgets/data";
import type { LayoutWidget } from "@/lib/layout";
import { PrefsProvider, useFavorites, useMyDashboard, type DefaultTheme } from "../PrefsProvider";
import {
  CardHide,
  CustomizeBanner,
  CustomizeProvider,
  HiddenLine,
  appsOn,
  cardHideable,
  hiddenAppsOn,
  hiddenCardsOn,
  hiddenGroupsOn,
  useCustomize,
} from "../Customize";

// A signed-in page has the server draw it again for a board changed on
// another device (#1110), through the router.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
}));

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
  checkType: "http", checkUrl: "",
  keyword: "",
  private: false,
  monitor: true,
  onBoards: true,
  jsonQuery: "",
  dnsName: "",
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
  appFigures: {},
  instances: {
    media: { ...newInstance("apps", "media"), title: "Media", filter: { group: "media" } },
    tools: { ...newInstance("apps", "tools"), title: "Tools", filter: { group: "tools" } },
  },
} as unknown as HomeData;
const widget = (id: string, type: LayoutWidget["type"]): LayoutWidget => ({ id, type, span: 24, hidden: false });
const WIDGETS = [widget("favorites", "favorites"), widget("media", "apps"), widget("tools", "apps")];

// Wired as Dashboard wires it, on the account's own home board.
function Board() {
  const { on } = useCustomize();
  const { favorites } = useFavorites();
  const { hiddenApps, hiddenGroups } = useMyDashboard();
  const ctx = {
    data,
    editing: false,
    favoriteApps: apps.filter((a) => favorites.includes(a.id) && !hiddenApps.has(a.id)),
    hasApps: true,
    boardTitle: null,
    firstAppsId: "media",
    customizing: on,
    hiddenApps,
    hiddenGroups,
  };
  return (
    <>
      <CustomizeBanner apps cards home />
      {WIDGETS.map((w) => {
        const hideable = cardHideable(w.type, true);
        if (hideable && hiddenGroups.has(w.id) && !on) return <div key={w.id} data-testid={w.id} />;
        return (
          <div key={w.id} data-testid={w.id}>
            {WIDGET_RENDERERS[w.type](w, ctx)}
            {hideable && <CardHide id={w.id} name="Favorites" />}
          </div>
        );
      })}
      <HiddenLine
        apps={hiddenAppsOn(WIDGETS, data.instances, apps, hiddenApps)}
        groups={hiddenGroupsOn(WIDGETS, hiddenGroups)}
        cards={hiddenCardsOn(WIDGETS, hiddenGroups)}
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
  // #1026: a board with no apps said "1 app hidden".
  it("counts only the hidden apps this board would show", () => {
    const hidden = new Set(["plex", "wiki"]);
    expect(hiddenAppsOn(WIDGETS, data.instances, apps, hidden)).toBe(2);
    expect(hiddenAppsOn([widget("media", "apps")], data.instances, apps, hidden)).toBe(1);
    expect(hiddenAppsOn([widget("favorites", "favorites")], data.instances, apps, hidden)).toBe(0);
    expect(hiddenAppsOn([{ ...widget("media", "apps"), hidden: true }], data.instances, apps, hidden)).toBe(0);
  });

  // #819: a board with no apps offered pinning all the same.
  it("knows the apps a board has to pin", () => {
    expect(appsOn([widget("media", "apps")], data.instances, apps).length).toBeGreaterThan(0);
    expect(appsOn([widget("favorites", "favorites")], data.instances, apps)).toEqual([]);
    expect(appsOn([{ ...widget("media", "apps"), hidden: true }], data.instances, apps)).toEqual([]);
  });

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
    screen.getByText("1 app hidden just for you.");
    expect(JSON.parse(localStorage.getItem("ctrlcenter:dashboard")!)).toEqual({ hiddenApps: ["plex"], hiddenGroups: [] });
    await user.click(screen.getByRole("button", { name: "Back to the site's layout, on every board" }));
    group("media").getByRole("link", { name: "Plex" });
    expect(screen.queryByText(/hidden just for you/)).toBeNull();
    expect(localStorage.getItem("ctrlcenter:dashboard")).toBeNull();
  });

  // #1392: it cleared every hide with no word, and no way back.
  it("says what Back to the site's layout did, and undoes it with the same button", async () => {
    const user = userEvent.setup();
    localStorage.setItem("ctrlcenter:dashboard", JSON.stringify({ hiddenApps: ["plex"], hiddenGroups: ["tools", "on-another-board"] }));
    mount();
    screen.getByText("1 app and 1 card hidden just for you.");
    await user.click(screen.getByRole("button", { name: "Back to the site's layout, on every board" }));
    screen.getByText("Everything you'd hidden is back, on every board.");
    group("tools").getByRole("link", { name: "Wiki" });
    const undo = screen.getByRole("button", { name: "Undo" });
    expect(document.activeElement).toBe(undo);
    await user.click(undo);
    screen.getByText("1 app and 1 card hidden just for you.");
    expect(JSON.parse(localStorage.getItem("ctrlcenter:dashboard")!)).toEqual({ hiddenApps: ["plex"], hiddenGroups: ["tools", "on-another-board"] });
    // Hiding something after it is a new start.
    await user.click(screen.getByRole("button", { name: "Back to the site's layout, on every board" }));
    await user.click(customize());
    await user.click(screen.getByRole("button", { name: "Hide Jellyfin" }));
    screen.getByText("1 app hidden just for you.");
    await user.click(screen.getByRole("button", { name: "Show Jellyfin" }));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("leaves an app it hides out of the favorites, and brings it back pinned (#1481)", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(customize());
    await user.click(screen.getByRole("button", { name: "Pin Plex to favorites" }));
    expect(JSON.parse(localStorage.getItem("ctrlcenter:favorites")!)).toEqual(["plex"]);
    // The favorites' own card has its star, not a hide badge.
    expect(screen.getAllByRole("button", { name: "Hide Plex" })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Hide Plex" }));
    screen.getByText(/No favorites pinned/);
    // Out of sight, a P on its faded tile doesn't unpin it.
    screen.getByRole("link", { name: "Plex" }).focus();
    await user.keyboard("p");
    await user.click(screen.getByRole("button", { name: "Back to the site's layout, on every board" }));
    expect(screen.queryByText(/No favorites pinned/)).toBeNull();
    expect(JSON.parse(localStorage.getItem("ctrlcenter:favorites")!)).toEqual(["plex"]);
  });

  it("hides a whole group, and counts it with the apps as a card (#1392)", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(customize());
    await user.click(screen.getAllByRole("button", { name: "Hide Tools" })[0]);
    // Faded while customizing, with Show beside its title.
    expect(screen.getAllByRole("button", { name: "Show Tools" }).length).toBeGreaterThan(0);
    // And said to be, folded on a phone too (#1481).
    screen.getByText("1 app · hidden");
    screen.getByText("hidden");
    await user.click(screen.getByRole("button", { name: "Hide Jellyfin" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByTestId("tools").childElementCount).toBe(0);
    screen.getByText("1 app and 1 card hidden just for you.");
  });

  // #716: any card, on the account's own home board, for them alone.
  // The button was another one once it was pressed, and the keyboard was at the
  // top of the page (#1481).
  it("keeps the keyboard on a group's Hide as it turns to Show", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(customize());
    // Beside the title as a desktop has it, and as a phone does.
    for (const i of [0, 1]) {
      const press = async (name: string) => {
        group("tools").getAllByRole("button", { name })[i].focus();
        await user.keyboard("{Enter}");
      };
      await press("Hide Tools");
      expect(document.activeElement).toBe(group("tools").getAllByRole("button", { name: "Show Tools" })[i]);
      await press("Show Tools");
      expect(document.activeElement).toBe(group("tools").getAllByRole("button", { name: "Hide Tools" })[i]);
    }
  });

  it("hides any other card from the home board, and counts it", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(customize());
    screen.getByText(/hide an app, a group or any other card/);
    await user.click(screen.getByRole("button", { name: "Hide Favorites" }));
    // Still there while customizing, to show again.
    screen.getByRole("button", { name: "Show Favorites" });
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByTestId("favorites").childElementCount).toBe(0);
    screen.getByText("1 card hidden just for you.");
    expect(JSON.parse(localStorage.getItem("ctrlcenter:dashboard")!)).toEqual({ hiddenApps: [], hiddenGroups: ["favorites"] });
    await user.click(screen.getByRole("button", { name: "Back to the site's layout, on every board" }));
    expect(screen.getByTestId("favorites").childElementCount).toBeGreaterThan(0);
  });

  it("offers Hide on any card but a group of apps, and only on the home board", () => {
    expect(cardHideable("favorites", true)).toBe(true);
    expect(cardHideable("apps", true)).toBe(false);
    expect(cardHideable("favorites", false)).toBe(false);
    const hidden = new Set(["favorites", "media"]);
    expect(hiddenCardsOn([widget("favorites", "favorites"), widget("media", "apps")], hidden)).toBe(1);
    // Not one the admin hid for everyone (#660).
    expect(hiddenCardsOn([{ ...widget("favorites", "favorites"), hidden: true }], hidden)).toBe(0);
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
