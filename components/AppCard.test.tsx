import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { AppItem } from "@/lib/schema";
import type { OpenApps } from "@/lib/open-apps";
import type { AppMark } from "./StatusProvider";
import { BOARD_STATUS_STYLES } from "@/lib/status-style";

// App cards (#274): one Tab stop each, P pins the focused card, and the
// search's top match is marked.
const toggleFavorite = vi.fn();
let favorites: string[] = [];
let openApps: OpenApps = "new-tab";
vi.mock("./PrefsProvider", () => ({
  useFavorites: () => ({ favorites, toggleFavorite }),
  useLookPrefs: () => ({ surfaceIsLight: false }),
  useMyDashboard: () => ({ canHide: false, hiddenApps: new Set(), hiddenGroups: new Set() }),
  useOpenApps: () => openApps,
}));

let mark: AppMark | null = null;
vi.mock("./StatusProvider", async (original) => ({ ...(await original<typeof import("./StatusProvider")>()), useAppMark: () => mark }));

let customizing = false;
let locked = false;
vi.mock("./Customize", () => ({ useCustomize: () => ({ on: customizing, set: () => {}, locked }) }));

const { default: AppCard } = await import("./AppCard");
const { default: BookmarkGroup } = await import("./BookmarkGroup");
const { default: PhoneFavorites } = await import("./widgets/PhoneFavorites");
const { OnWall } = await import("./useAppLink");

const app: AppItem = {
  id: "plex",
  name: "Plex",
  subtitle: "Media",
  url: "https://plex.example.com",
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
};

beforeEach(() => {
  toggleFavorite.mockClear();
  favorites = [];
  customizing = false;
  openApps = "new-tab";
  mark = null;
});

// #1407: each list of links asks one place, so none differs.
describe("where an app or a bookmark opens", () => {
  const lists = (
    <>
      <AppCard app={app} />
      <PhoneFavorites apps={[app]} showTitle />
      <BookmarkGroup name="Docs" items={[{ id: "wiki", name: "Wiki", url: "https://wiki.example.com", icon: "", private: false, group: "" }]} />
    </>
  );
  const links = () => screen.getAllByRole("link").map((a) => [a.getAttribute("target"), a.getAttribute("rel")]);

  it("is a new tab, or this one where that's chosen, and never says where it was opened from", () => {
    const { rerender } = render(lists);
    expect(links()).toEqual(Array(3).fill(["_blank", "noreferrer"]));
    openApps = "same-tab";
    rerender(<div>{lists}</div>);
    expect(links()).toEqual(Array(3).fill([null, "noreferrer"]));
  });

  it("is a new tab on a wall, whatever is chosen", () => {
    openApps = "same-tab";
    render(<OnWall>{lists}</OnWall>);
    expect(links()).toEqual(Array(3).fill(["_blank", "noreferrer"]));
  });

  it("is asked of that one place by every list", () => {
    for (const file of ["AppCard", "BookmarkGroup", "widgets/PhoneFavorites", "ambient/Favorites", "site-bar/Results"]) {
      const source = readFileSync(`components/${file}.tsx`, "utf8");
      expect(source, file).not.toContain("_blank");
      expect(source, file).toMatch(/useApp(Link|sOpen)\(\)/);
    }
  });
});

// #833: the site chooses how a tile shows its status.
describe("an app card's status", () => {
  const down = (style: AppMark["style"]): AppMark => ({ style, state: "down", label: "Not responding", title: "Not responding · Timed out after 5s" });
  const card = () => document.querySelector(".glass-card")!;

  it("has a dot, or the mark the site chose, and says the state in words with any of them", () => {
    for (const style of BOARD_STATUS_STYLES) {
      mark = down(style);
      const { unmount } = render(<AppCard app={app} />);
      expect(screen.getByRole("img", { name: "Not responding" }), style).toBeTruthy();
      expect(document.querySelectorAll(".app-dot"), style).toHaveLength(style === "dot" ? 1 : 0);
      expect(card().classList.contains(`state-${style}`), style).toBe(["border", "bar", "glow"].includes(style));
      expect(document.querySelectorAll(".icon-tile.state-ring.state-is-down"), style).toHaveLength(style === "ring" ? 1 : 0);
      // Never by color alone: the word is on the card, or the dot is hollow.
      expect(screen.queryAllByText("Down"), style).toHaveLength(style === "dot" ? 0 : 1);
      // What the dot says under a pointer, the card does.
      expect(card().getAttribute("title"), style).toBe("Not responding · Timed out after 5s");
      unmount();
    }
  });

  it("says Up in the pill alone, and nothing of an app that isn't checked", () => {
    for (const style of BOARD_STATUS_STYLES) {
      mark = { style, state: "up", label: "Working", title: "Working · HTTP 200 · 20ms" };
      const { unmount } = render(<AppCard app={app} />);
      expect(screen.queryAllByText("Up"), style).toHaveLength(style === "pill" ? 1 : 0);
      unmount();
    }
    mark = null;
    render(<AppCard app={app} />);
    expect(card().className).not.toContain("state-is-");
  });

  it("has none while customizing, when a dashed line is a hidden app's", () => {
    customizing = true;
    mark = down("border");
    render(<AppCard app={app} />);
    expect(card().className).not.toContain("state-is-");
    expect(screen.queryByText("Down")).toBeNull();
  });
});

describe("AppCard", () => {
  it("is a single Tab stop: the pin button is out of the Tab order", () => {
    render(<AppCard app={app} />);
    const link = screen.getByRole("link", { name: "Plex" });
    expect(link.getAttribute("tabindex")).toBeNull();
    const pin = screen.getByRole("button", { name: "Pin Plex to favorites" });
    expect(pin.getAttribute("tabindex")).toBe("-1");
  });

  // #1392: one from another board had nothing to unpin it by on a phone.
  it("has its star on a phone's Favorites too, while customizing", () => {
    favorites = ["plex"];
    const { unmount } = render(<PhoneFavorites apps={[app]} showTitle />);
    expect(screen.queryByRole("button", { name: "Unpin Plex" })).toBeNull();
    unmount();
    customizing = true;
    render(<PhoneFavorites apps={[app]} showTitle />);
    fireEvent.click(screen.getByRole("button", { name: "Unpin Plex" }));
    expect(toggleFavorite).toHaveBeenCalledWith("plex");
  });

  // #707: Customize says to pin an app with its star, which a keyboard
  // couldn't reach.
  it("puts the pin in the Tab order while customizing, where pinning is the point", () => {
    customizing = true;
    render(<AppCard app={app} />);
    expect(screen.getByRole("button", { name: "Pin Plex to favorites" }).tabIndex).toBe(0);
  });

  it("pins with P on the focused card, ignoring modified keys", () => {
    render(<AppCard app={app} />);
    const link = screen.getByRole("link", { name: "Plex" });
    expect(link.getAttribute("aria-keyshortcuts")).toBe("P");
    fireEvent.keyDown(link, { key: "p" });
    fireEvent.keyDown(link, { key: "P" });
    fireEvent.keyDown(link, { key: "p", ctrlKey: true });
    fireEvent.keyDown(link, { key: "x" });
    expect(toggleFavorite).toHaveBeenCalledTimes(2);
    expect(toggleFavorite).toHaveBeenCalledWith("plex");
  });

  it("labels the pin as Unpin once favorited", () => {
    favorites = ["plex"];
    render(<AppCard app={app} />);
    expect(screen.getByRole("button", { name: "Unpin Plex" }).getAttribute("aria-pressed")).toBe(
      "true"
    );
  });

  // #1206's try-out: without it a long name fit on one line in View as and
  // wrapped for the visitor.
  it("keeps the pin's room in a read-only View as, with no pin", () => {
    locked = true;
    const { container } = render(<AppCard app={app} />);
    locked = false;
    expect(screen.queryByRole("button")).toBeNull();
    const room = container.querySelector("[aria-hidden].p-1.shrink-0")!;
    expect(room.firstElementChild!.className).toContain("w-[18px]");
  });

  it("outlines the search's top match only", () => {
    const { container, rerender } = render(<AppCard app={app} />);
    expect(container.firstElementChild?.className).not.toMatch(/outline-2/);
    rerender(<AppCard app={app} top />);
    expect(container.firstElementChild?.className).toMatch(/outline-2/);
  });
});
