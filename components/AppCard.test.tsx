import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, within } from "@testing-library/react";
import { RESPONSE_FIGURE, type AppItem } from "@/lib/schema";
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
let response: string | null = null;
vi.mock("./StatusProvider", async (original) => ({ ...(await original<typeof import("./StatusProvider")>()), useAppMark: () => mark, useResponse: () => response }));

let customizing = false;
let locked = false;
vi.mock("./Customize", () => ({ useCustomize: () => ({ on: customizing, set: () => {}, locked }) }));

const { default: AppCard } = await import("./AppCard");
const { Reason } = await import("./AppFigures");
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
  response = null;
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
      // Never by color alone: the word is on the card's edge, or beside the
      // dot in place of what the app is (#1486).
      expect(screen.getAllByText("Down"), style).toHaveLength(1);
      expect(screen.queryByText("Media") === null, style).toBe(style === "dot");
      // What the dot says under a pointer, the card does.
      expect(card().getAttribute("title"), style).toBe("Not responding · Timed out after 5s");
      unmount();
    }
  });

  // #1535: a tap on it opened an address that didn't answer.
  it("leads to the app's status page from the word Down, beside the app's own link", () => {
    const links = () => screen.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]);
    const own = ["Plex", app.url];
    const status = ["Down: Plex\u2019s status", "/status/plex"];
    for (const style of BOARD_STATUS_STYLES) {
      mark = down(style);
      const { unmount } = render(<AppCard app={app} />);
      expect(links(), style).toEqual([own, status]);
      unmount();
      mark = { ...down(style), state: "maintenance" };
      const planned = render(<AppCard app={app} />);
      expect(links(), style).toEqual([own]);
      planned.unmount();
    }
    // A phone's favorite has the word under its name (and its icon's letter).
    mark = down("dot");
    render(<PhoneFavorites apps={[app]} showTitle />);
    expect(links()).toEqual([["PPlex Down, Not responding", app.url], status]);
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

// #1231: a row of its integration's figures, and the integration's trouble on
// the card's own mark.
describe("an app card's figures", () => {
  const figures = [{ key: "streams", label: "streams", value: "3" }, { key: "response", label: "response", value: null }];
  const card = () => document.querySelector(".glass-card")!;
  const row = () => [...document.querySelectorAll("dl > div")].map((d) => `${d.querySelector("dd")!.textContent} ${d.querySelector("dt")!.textContent}`);

  it("are a list after the name, the response time filled in from the checks", () => {
    const { rerender } = render(<AppCard app={app} service={{ figures }} />);
    // Its room is held till the check answers.
    expect(row()).toEqual(["3 streams", "– response"]);
    // On a line of its own, not beside the name.
    expect(document.querySelector("dl")!.className).toContain("w-full");
    response = "42 ms";
    rerender(<AppCard app={app} service={{ figures }} />);
    expect(row()).toEqual(["3 streams", "42 ms response"]);
    expect(screen.getByRole("link").compareDocumentPosition(document.querySelector("dl")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("leaves a card with none exactly as it was", () => {
    const plain = render(<AppCard app={app} />).container.innerHTML;
    for (const service of [{ figures: [] }, { figures }]) {
      const { container, unmount } = render(<AppCard app={app} service={service} figures={service.figures.length === 0} />);
      expect(container.innerHTML).toBe(plain);
      unmount();
    }
    expect(plain).not.toMatch(/flex-wrap/);
  });

  it("has the figure its dot is amber for first on a phone, where one or two fit", () => {
    const wrong = [...figures, { key: "unhealthy", label: "unhealthy", value: "1", wrong: true as const }];
    const { rerender } = render(<AppCard app={app} service={{ figures: wrong, mark: { word: "Worth a look", title: "Docker: 1 problem" } }} />);
    const first = () => [...document.querySelectorAll("dl > div")].filter((el) => el.className.includes("on-phone:order-first")).map((el) => el.querySelector("dt")!.textContent);
    expect(first()).toEqual(["unhealthy"]);
    // With no amber dot, the order it was given.
    rerender(<AppCard app={app} service={{ figures: wrong }} />);
    expect(first()).toEqual([]);
  });

  it("says to the admin why there are none", () => {
    const off = { note: "Its integration is off", details: "/admin/integrations?edit=plex" };
    const { rerender } = render(<AppCard app={app} service={{ figures: [], ...off }} />);
    expect(screen.getByText("Its integration is off")).toBeTruthy();
    expect(screen.getByRole("link", { name: `Settings: ${app.name}. Its integration is off` }).getAttribute("href")).toBe("/admin/integrations?edit=plex");
    expect(document.querySelector("dl")).toBeNull();
    // Beside the app's own time, where it's one of them (#1486).
    rerender(<AppCard app={app} service={{ figures: [{ key: RESPONSE_FIGURE, label: "response", value: null }], ...off }} />);
    expect(screen.getByText("Its integration is off")).toBeTruthy();
    expect(row()).toEqual(["– response"]);
  });

  it("fills a late service's in when it answers, and keeps the last there were while the next is late", async () => {
    let go: (value: { figures: typeof figures }) => void = () => {};
    const late = () => ({ figures: [{ key: "streams", label: "streams", value: null }], late: new Promise<{ figures: typeof figures }>((r) => (go = r)) });
    const first = late();
    const { rerender } = render(<AppCard app={app} service={first} />);
    expect(row()).toEqual(["– streams"]);
    await act(async () => go({ figures: [{ key: "streams", label: "streams", value: "3" }] } as never));
    expect(row()).toEqual(["3 streams"]);
    const second = late();
    rerender(<AppCard app={app} service={second} />);
    expect(row()).toEqual(["3 streams"]);
    await act(async () => go({ figures: [{ key: "streams", label: "streams", value: "4" }] } as never));
    expect(row()).toEqual(["4 streams"]);
  });

  // Red is an app that's down, which the board counts: five red rings under
  // "1 down" was the first try-out.
  it("is amber when only its integration needs a look, and says both", () => {
    const up: AppMark = { style: "dot", state: "up", label: "Working", title: "Working · 20ms" };
    const theirs = { word: "Needs fixing", title: "Plex: Transcoding failed" };
    const says = (own: AppMark | null) => {
      mark = own;
      const { unmount } = render(<AppCard app={app} service={{ figures, mark: theirs }} />);
      const dot = screen.getByRole("img");
      const out = [card().getAttribute("title"), dot.getAttribute("aria-label"), /status-(\w+)/.exec(dot.outerHTML)?.[1]];
      unmount();
      return out;
    };
    expect(says(up)).toEqual(["Plex: Transcoding failed\nIts own check: Working · 20ms", "Plex: Transcoding failed. Its own check: Working", "warning"]);
    // The app being down is said first, whatever its integration says.
    expect(says({ ...up, state: "down", label: "Not responding", title: "Not responding" })).toEqual(["Not responding\nPlex: Transcoding failed", "Not responding. Plex: Transcoding failed", "down"]);
    expect(says({ ...up, state: "maintenance", label: "Under maintenance", title: "Under maintenance" })[0]).toBe("Under maintenance\nPlex: Transcoding failed");
    // One that isn't checked has a mark only for this.
    expect(says(null)).toEqual(["Plex: Transcoding failed", "Plex: Transcoding failed", "warning"]);
    // In the integration's word where a style has one, never "Down".
    mark = { ...up, style: "pill" };
    render(<AppCard app={app} service={{ figures, mark: theirs }} />);
    expect(screen.getByText("Needs fixing")).toBeTruthy();
    expect(screen.queryByText("Down")).toBeNull();
  });

  it("leads an admin to what its integration needs, beside the figures", () => {
    render(<AppCard app={app} service={{ figures, mark: { word: "Needs fixing", title: "Plex: Transcoding failed" }, details: "/admin/integrations/plex" }} />);
    const link = screen.getByRole("link", { name: "Details: Plex: Transcoding failed" });
    expect(link.getAttribute("href")).toBe("/admin/integrations/plex");
    expect(link.textContent).toBe("Details");
    expect(row()).toEqual(["3 streams", "– response"]);
    // Itself saying why, by count, where there is one (#1475), and with that
    // first for whoever hears it or says it.
    render(<AppCard app={app} service={{ figures, mark: { word: "Worth a look", title: "Plex: A download is stuck: A film", why: "1 download stuck" }, details: "/admin/integrations/plex" }} />);
    expect(screen.getByRole("link", { name: "1 download stuck. Details: Plex: A download is stuck: A film" }).textContent).toBe("1 download stuck");
  });
});

// #1486: Old NAS, down, said "Backups" beside a small red ring, and a phone's
// favorites had neither a dot nor a word.
describe("what a favorite says of how an app is", () => {
  const own = (state: AppMark["state"], over: Partial<AppMark> = {}): AppMark => ({ style: "dot", state, label: "Not responding", title: "Not responding", ...over });
  const amber = { word: "Worth a look", title: "Plex: 1 error · 1 download stuck", why: "1 error · 1 download stuck" };
  const phone = (service?: object) => {
    const { container, unmount } = render(<PhoneFavorites apps={[app]} services={service ? { plex: { figures: [], mark: service } as never } : {}} showTitle />);
    const link = within(container).getAllByRole("link")[0];
    const out = { said: link.lastElementChild!.textContent, dot: /border-status-down|bg-status-[a-z-]+(?!\/)/.exec(link.querySelector(".app-dot > :last-child")?.className ?? "")?.[0], ring: link.querySelectorAll(".state-ring").length };
    unmount();
    return out;
  };
  const card = (service?: object) => {
    const { container, unmount } = render(<AppCard app={app} figures={false} service={service ? ({ figures: [], mark: service } as never) : undefined} />);
    container.querySelector("p .sr-only")?.remove();
    const said = container.querySelector("p")!.textContent;
    unmount();
    return said;
  };

  it("is the same on a phone as on a larger screen: down is Down, and amber says why", () => {
    mark = own("down");
    expect([phone(), card()]).toEqual([{ said: "Plex Down, Not responding", dot: "border-status-down", ring: 0 }, "Down"]);
    // Whatever its integration says, too.
    expect([phone(amber).said, card(amber)]).toEqual(["Plex Down, Not responding. Plex: 1 error · 1 download stuck", "Down"]);
    mark = own("maintenance", { label: "Under maintenance" });
    expect([phone().said, card()]).toEqual(["Plex Maintenance, Under maintenance", "Maintenance"]);
    mark = own("up", { label: "Working" });
    expect([phone(), card()]).toEqual([{ said: "Plex Working", dot: "bg-status-up", ring: 0 }, "Media"]);
    expect([phone(amber), card(amber)]).toEqual([{ said: "Plex 1 error · 1 download stuck", dot: "bg-status-warning-mark", ring: 0 }, "1 error · 1 download stuck"]);
    mark = null;
    expect([phone(), card()]).toEqual([{ said: "Plex ", dot: undefined, ring: 0 }, "Media"]);
  });

  it("is a ring around the icon where the site has rings, and nothing while customizing", () => {
    mark = own("down", { style: "ring" });
    expect(phone()).toMatchObject({ dot: undefined, ring: 1 });
    mark = own("down", { style: "glow" });
    expect(phone()).toMatchObject({ dot: "border-status-down", ring: 0 });
    customizing = true;
    expect([phone(amber), card(amber)]).toEqual([{ said: "Plex ", dot: undefined, ring: 0 }, "Media"]);
  });

  it("is left to the row under it where a card has one", () => {
    mark = own("up");
    render(<AppCard app={app} service={{ figures: [{ key: "warnings", label: "warning", value: "1", wrong: true }], mark: amber }} />);
    expect(screen.getByText("Media")).toBeTruthy();
    // Beside a figure that's some of it, all of it, two things on a line each.
    expect(screen.getByText("1 error · 1 download stuck").innerHTML).toBe("1 error · <br>1 download stuck");
  });

  // A phone's card cut "1 warning · 1 download stuck" to "1 download", and
  // the figure beside it to "importec".
  it("is whole beside the figures: they give way to it, and it takes the lines it needs", () => {
    mark = own("up");
    const figures = [{ key: "imported", label: "imported", value: "10" }];
    for (const details of [undefined, "/admin/integrations/sonarr"]) {
      const { container, unmount } = render(<AppCard app={app} service={{ figures, mark: amber, details }} />);
      const words = screen.getByText("1 error · 1 download stuck");
      const beside = words.parentElement!;
      // Whatever has a height or a share of its own cuts it.
      expect(beside.className).not.toMatch(/(^| )(shrink-0|h-|max-w-\[)/);
      expect(beside.parentElement!.className).toMatch(/(^| )min-h-\[2\.25rem\]/);
      expect(words.className).not.toMatch(/line-clamp-2/);
      // A figure that doesn't fit whole goes under the row, out of sight: with
      // nothing before it on the line, the first stayed there and was cut.
      expect(container.querySelector("dl")!.className).toContain("before:h-full");
      unmount();
    }
  });

  // "Figures missing. It…", with Settings in the room for the rest.
  it("says why there are no figures whole on a phone too, and is itself the way to put it right", () => {
    render(<AppCard app={app} service={{ figures: [], note: "Figures missing. It didn't answer in time", details: "/admin/integrations?edit=plex" }} />);
    const link = screen.getByRole("link", { name: /^Settings: / });
    expect(within(link).getByText("Settings").className).toContain("on-phone:hidden");
    // Its reach is then the row's, not its own.
    expect(link.className).toContain("on-phone:static");
    expect(link.parentElement!.className).toMatch(/(^| )relative .*(^| )min-h-/);
    expect(screen.getByText(/^Figures missing/).parentElement!.className).toContain("on-phone:underline");
  });

  it("is in two lines of about one length, so more fits beside it", () => {
    const lines = (says: string) => {
      const { container, unmount } = render(<Reason says={says} even />);
      const out = container.innerHTML.split(" <br>");
      unmount();
      return out;
    };
    expect(lines("1 warning · 1 download stuck")).toEqual(["1 warning ·", "1 download stuck"]);
    expect(lines("Figures can't be read right now")).toEqual(["Figures can't be", "read right now"]);
    expect(lines("1 alert · 1 repair · 2 notifications")).toEqual(["1 alert · 1 repair ·", "2 notifications"]);
    expect(lines("1 download stuck")).toEqual(["1 download stuck"]);
    expect(lines("Unreachable-since-Tuesday")).toEqual(["Unreachable-since-Tuesday"]);
  });

  it("isn't said twice where the row's figures are all of it", () => {
    mark = own("up");
    render(<AppCard app={app} service={{ figures: [{ key: "stuck", label: "stuck", value: "1", wrong: true }], mark: { word: "Worth a look", title: "x", why: "1 download stuck", said: true } }} />);
    expect(screen.queryByText("1 download stuck")).toBeNull();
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
