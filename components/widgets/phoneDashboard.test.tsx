import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { newInstance } from "@/lib/schema/instances";
import type { AppItem } from "@/lib/schema";
import type { HomeData } from "@/lib/widgets/data";
import type { LayoutWidget } from "@/lib/layout";
import { CustomizeBanner, CustomizeProvider } from "../Customize";
import { AppServices } from "../FoldedApps";
import { StatusProvider } from "../StatusProvider";
import type { AppFigures } from "@/lib/widgets/app-figures";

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
  checkType: "http", checkUrl: "",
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
  appFigures: {},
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
        <CustomizeBanner apps cards={false} home />
        {WIDGET_RENDERERS.favorites(widget("favorites", "favorites"), ctx())}
        {WIDGET_RENDERERS.apps(widget("media", "apps"), ctx())}
      </CustomizeProvider>
    );
    screen.getByText(/No favorites pinned/);
    // No pin to find on a phone's compact tile until Customize is on.
    expect(screen.getByRole("button", { name: "Pin Plex to favorites" }).className).toContain("on-phone:hidden");
    await user.click(screen.getAllByRole("button", { name: "Customize" })[0]);
    screen.getByText("Customizing.");
    const pin = screen.getByRole("button", { name: "Pin Plex to favorites" });
    expect(pin.className).not.toContain("on-phone:hidden");
    expect(pin.className).toContain("h-11 w-11");
    await user.click(pin);
    expect(screen.getByRole("button", { name: "Unpin Plex" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("Customizing.")).toBeNull();
  });

  // #819: pressed at the foot of a phone's board, Customize put its banner
  // at the top, off the screen.
  it("brings the banner into view when Customize is turned on from below it", async () => {
    const user = userEvent.setup();
    const scrolled: Element[] = [];
    const was = Element.prototype.getBoundingClientRect;
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function () {
      scrolled.push(this);
    };
    // The banner above the screen's top.
    Element.prototype.getBoundingClientRect = function () {
      return this.hasAttribute("data-customize-banner") ? ({ top: -400, bottom: -360 } as DOMRect) : was.call(this);
    };
    try {
      render(
        <CustomizeProvider>
          <CustomizeBanner apps cards={false} home />
          {WIDGET_RENDERERS.favorites(widget("favorites", "favorites"), ctx())}
        </CustomizeProvider>
      );
      await user.click(screen.getAllByRole("button", { name: "Customize" })[0]);
      expect(scrolled).toEqual([document.querySelector("[data-customize-banner]")]);
    } finally {
      Element.prototype.getBoundingClientRect = was;
      Element.prototype.scrollIntoView = scroll;
    }
  });

  // The review of #819: the scroll was smooth under CtrlCenter's own
  // Reduce motion, which only the browser's setting stilled.
  it("brings it into view at once under CtrlCenter's Reduce motion", async () => {
    const user = userEvent.setup();
    const asked: (ScrollIntoViewOptions | boolean | undefined)[] = [];
    const was = Element.prototype.getBoundingClientRect;
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (how?: ScrollIntoViewOptions | boolean) {
      asked.push(how);
    };
    Element.prototype.getBoundingClientRect = function () {
      return this.hasAttribute("data-customize-banner") ? ({ top: -400, bottom: -360 } as DOMRect) : was.call(this);
    };
    document.documentElement.dataset.motion = "off";
    try {
      render(
        <CustomizeProvider>
          <CustomizeBanner apps cards={false} home />
          {WIDGET_RENDERERS.favorites(widget("favorites", "favorites"), ctx())}
        </CustomizeProvider>
      );
      await user.click(screen.getAllByRole("button", { name: "Customize" })[0]);
      expect(asked).toEqual([{ block: "nearest", behavior: "auto" }]);
    } finally {
      delete document.documentElement.dataset.motion;
      Element.prototype.getBoundingClientRect = was;
      Element.prototype.scrollIntoView = scroll;
    }
  });

  // #726: with no apps to pin, it doesn't ask for one.
  it("leaves Favorites out while there are no apps to pin", () => {
    expect(WIDGET_RENDERERS.favorites(widget("favorites", "favorites"), ctx({ hasApps: false }))).toBeNull();
  });

  it("shows the pinned apps four across as icons", () => {
    render(<CustomizeProvider>{WIDGET_RENDERERS.favorites(widget("favorites", "favorites"), ctx({ favoriteApps: [apps[0], apps[2]] }))}</CustomizeProvider>);
    const phone = screen.getAllByRole("button", { name: "Customize" })[0].closest("div.off-phone\\:hidden")!;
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
    expect(toolsBox.className).toContain("on-phone:hidden");
    expect(toolsBox.firstElementChild!.className).toContain("on-phone:grid-cols-2");
    await user.click(tools);
    expect(tools.getAttribute("aria-expanded")).toBe("true");
    expect(toolsBox.className).not.toContain("on-phone:hidden");
  });

  // #1221: "Tools 3 apps" gave no sign that the NAS in it was down.
  it("says when an app in a folded group is down, or in maintenance, open or not (#1400)", async () => {
    const user = userEvent.setup();
    const asked = vi.spyOn(globalThis, "fetch");
    const answer = (results: object[]) => asked.mockImplementation(async () => Response.json({ checkedAt: Date.now(), results }));
    const nas = { id: "nas", up: false, status: null, ms: 0 };
    const plex = { id: "plex", up: true, status: 200, ms: 20 };
    const show = () =>
      render(
        <StatusProvider who="member">
          <CustomizeProvider>{WIDGET_RENDERERS.apps(widget("tools", "apps"), ctx())}</CustomizeProvider>
        </StatusProvider>
      );
    const said = () => screen.getByRole("button", { name: /^Tools/ }).textContent;
    try {
      // An app of another group, which this viewer's answer has too.
      answer([plex, nas, { ...nas, id: "elsewhere" }]);
      const one = show();
      await waitFor(() => expect(said()).toBe("Tools3 apps · 1 down"));
      await user.click(screen.getByRole("button", { name: /^Tools/ }));
      expect(said()).toBe("Tools3 apps · 1 down");
      one.unmount();

      // The NAS is in maintenance down, and up (#1486), as its card says.
      for (const its of [{ maintenance: true }, { up: true, planned: true }]) {
        answer([{ ...plex, up: false }, { ...nas, ...its }]);
        const two = show();
        await waitFor(() => expect(said()).toBe("Tools3 apps · 1 down · 1 in maintenance"));
        two.unmount();
      }

      // One whose integration needs a look, which its own check says nothing
      // of (#1486): once it's in, where that was slow to answer.
      answer([{ ...plex, up: false }, { ...nas, up: true }]);
      const mark = { word: "Worth a look", title: "Unraid: 1 alert" };
      let arrive: (figures: AppFigures) => void = () => {};
      const late = new Promise<AppFigures>((r) => (arrive = r));
      const three = render(
        <StatusProvider>
          <AppServices.Provider value={{ plex: { figures: [], mark }, nas: { figures: [], late } }}>
            <CustomizeProvider>{WIDGET_RENDERERS.apps(widget("tools", "apps"), ctx())}</CustomizeProvider>
          </AppServices.Provider>
        </StatusProvider>
      );
      await waitFor(() => expect(said()).toBe("Tools3 apps · 1 down"));
      arrive({ figures: [], mark });
      await waitFor(() => expect(said()).toBe("Tools3 apps · 1 down · 1 needs a look"));
      three.unmount();

      // Not one still waiting for its first check, nor one with a warning.
      answer([{ ...plex, warning: "Certificate expires in 5 days" }, { ...nas, pending: true }]);
      show();
      await screen.findByRole("img", { name: /Certificate/, hidden: true });
      expect(said()).toBe("Tools3 apps");
    } finally {
      asked.mockRestore();
    }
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
