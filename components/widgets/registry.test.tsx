import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SIZED_WIDGET_TYPES, type LayoutWidget } from "@/lib/layout";
import { newInstance } from "@/lib/schema/instances";
import type { AppItem, BookmarkItem, Group } from "@/lib/schema";
import type { HomeData } from "@/lib/widgets/data";
import CalendarWidget from "../CalendarWidget";
import SectionTitle from "../SectionTitle";
import { ViewAsAccount } from "../SiteHref";
import AttentionWidget from "./AttentionWidget";
import type { SystemStats } from "@/lib/system-stats";
import EmbedWidget from "./EmbedWidget";
import SensorsWidget from "./SensorsWidget";
import FeedWidget from "./FeedWidget";
import MediaWidget from "./MediaWidget";
import IntegrationCard, { IntegrationPending, WideEnough } from "./IntegrationCard";

// The visitor prefs the cards read, without a PrefsProvider around them.
vi.mock("../PrefsProvider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../PrefsProvider")>()),
  useFavorites: () => ({ favorites: [] as string[], toggleFavorite: () => {} }),
  useMyDashboard: () => ({ canHide: false, hiddenApps: new Set(), hiddenGroups: new Set() }),
  useLookPrefs: () => ({ surfaceIsLight: false }),
  useLocalePrefs: () => ({ timezone: "UTC", name: "", units: "metric", siteUnits: "metric", location: { latitude: 0, longitude: 0, isDefault: true } }),
}));
// jsdom has no ResizeObserver (TilesBox measures its overflow with one).
// No reading of the weather card's own: the server's stands.
vi.mock("../usePolling", () => ({ usePolling: () => {} }));
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  }
);

const { WIDGET_RENDERERS } = await import("./registry");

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
const bookmark: BookmarkItem = {
  id: "amazon",
  group: "shopping",
  name: "Amazon",
  url: "https://amazon.com",
  icon: "",
  private: false,
};
const groups: Group[] = [{ id: "shopping", name: "Shopping" }];

const data = {
  apps: [app],
  bookmarks: [bookmark],
  groups,
  instances: {
    notes: { ...newInstance("notes", "notes"), content: "Renew the certificates." },
    todo: newInstance("todo", "todo"),
    countdown: { ...newInstance("countdown", "countdown"), items: [{ label: "Launch", date: "2099-01-01" }] },
    worldClocks: { ...newInstance("worldClocks", "worldClocks"), items: [{ label: "UTC", timeZone: "UTC" }] },
    systemStats: newInstance("systemStats", "systemStats"),
    sky: newInstance("sky", "sky"),
    favorites: newInstance("favorites", "favorites"),
    apps: newInstance("apps", "apps"),
    bookmarks: newInstance("bookmarks", "bookmarks"),
    api: newInstance("api", "api"),
  },
  statusApps: {},
  names: {},
  nodes: {
    attention: <AttentionWidget title="" admin apps={[]} integrations={{ lines: [], beyond: 0, of: 2, waiting: false }} />,
    sensors: <SensorsWidget title="" view={{ rows: [{ name: "Front door", says: { value: "Locked" } }] }} />,
    calendar: <CalendarWidget entries={[]} now={Date.UTC(2026, 9, 11)} enabled />,
    feed: <FeedWidget feed={{ title: "News", items: [] }} titleOverride="" readingCard="news" />,
    embed: <EmbedWidget src="/api/embed/embed?v=1" url="https://graphs.home.lan/solar" title="Solar panels" said={{ silent: false, refuses: null, sentTo: null, blank: null }} admin={false} drawnAt={0} />,
    mediaAdded: <MediaWidget type="mediaAdded" title="Added lately" cards={[]} />,
    mediaEpisodes: <MediaWidget type="mediaEpisodes" title="This week’s episodes" cards={[]} />,
    mediaFilms: <MediaWidget type="mediaFilms" title="Films coming" cards={[]} />,
  },
  systemStats: {
    systemStats: { source: "container", cpu: { percent: 12, cores: 4 }, memory: null, disks: [] },
  },
  integrationTiles: {}, appFigures: {},
  apiViews: { api: { view: { display: "kv", rows: [{ label: "Kept", value: "412 GiB" }] } } },
  todo: { todo: { list: { at: 1, items: [{ id: "a", text: "Milk", done: false }] }, changeable: true } },
  initialNow: "2026-10-11T06:00:00.000Z",
  sky: { place: "", placeZone: "UTC", southern: false, sun: { "2026-10-11": "up" }, moon: {}, moons: [], holidays: [] },
  weatherEnabled: true,
  initialForecast: { current: { temperature: 50, humidity: 60, code: 3, isDay: true, feelsLike: 45 }, hourly: [], daily: [], utcOffsetSeconds: 0 },
} as unknown as HomeData;

const ctx = {
  data,
  editing: false,
  favoriteApps: [app],
  hasApps: true,
  boardTitle: null,
  firstAppsId: null,
  customizing: false,
  hiddenApps: new Set<string>(),
  hiddenGroups: new Set<string>(),
};

// The sized widgets' contract with .widget-sized (globals.css, #353): at an
// explicit height the cell stops clipping and what scrolls is the widget's
// own last box — so each renders a <section> whose last child is the card
// (.glass-card) or the tile grid's scroll box (.widget-tiles). Anything else
// would spill past the cell.
describe("sized widget renderers", () => {
  it.each(SIZED_WIDGET_TYPES)("%s renders a section ending in its card or tile box", (type) => {
    const widget: LayoutWidget = { id: type, type, span: 24, hidden: false };
    const node = WIDGET_RENDERERS[type](widget, ctx);
    expect(node).not.toBeNull();
    const { container } = render(<>{node}</>);
    expect(container.childElementCount).toBe(1);
    const root = container.firstElementChild!;
    expect(root.tagName).toBe("SECTION");
    const last = root.lastElementChild!;
    expect(
      last.classList.contains("glass-card") || last.classList.contains("widget-tiles"),
      `last child of ${type}: ${last.className}`
    ).toBe(true);
  });
});

// With everything on it switched off (#1234), or a server with no sensor for
// the one that's on, the card was an empty cell: nothing to see on the page,
// and nothing under "Not on the live page" to open it by.
describe("a System stats card with nothing to show", () => {
  const widget: LayoutWidget = { id: "systemStats", type: "systemStats", span: 8, hidden: false };
  const none = { source: "host" as const, cpu: null, memory: null, disks: [] };
  const drawn = (stats: SystemStats) => WIDGET_RENDERERS.systemStats(widget, { ...ctx, data: { ...data, systemStats: { systemStats: stats } } });
  it("is none, for the editor to list", () => {
    expect(drawn(none)).toBeNull();
    expect(drawn({ ...none, memory: { usedBytes: 0, totalBytes: 0 }, disks: [{ label: "Data", usedBytes: 0, totalBytes: 0 }] })).toBeNull();
    expect(drawn({ ...none, uptime: { seconds: 5, host: true } })).not.toBeNull();
    expect(drawn({ ...none, network: { measuring: true, host: true } })).not.toBeNull();
  });
});

// #1202's try-out: Hide heading did nothing to a card the server drew, which
// reaches the board as markup, with no prop to turn its heading off by.
describe("a server-drawn card's heading", () => {
  const Drawn = () => (
    <section>
      <SectionTitle action={<a href="/calendar">View calendar</a>}>Upcoming</SectionTitle>
      <div className="glass-card">Dentist</div>
    </section>
  );
  const drawn = { ...ctx, data: { ...data, nodes: { cal: <Drawn /> } } } as typeof ctx;
  const widget: LayoutWidget = { id: "cal", type: "calendar", span: 24, hidden: false };

  it("goes, its link with it, while the layout hides it", () => {
    const { rerender } = render(<>{WIDGET_RENDERERS.calendar(widget, drawn)}</>);
    expect(screen.getByRole("heading", { name: "Upcoming" })).toBeTruthy();
    rerender(<>{WIDGET_RENDERERS.calendar({ ...widget, hideLabel: true }, drawn)}</>);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Dentist")).toBeTruthy();
  });
});

// #1232: an integration's card is its tile, or the list it's set to be where
// it's wide enough, whether the server had it in time or streams it in.
describe("an integration's card", () => {
  const tile = { label: "Docker", state: "live" as const, center: "13", caption: "running", lines: ["1 stopped"], href: "/admin/integrations/docker" };
  const list = { rows: [{ key: "a", title: "backup", facts: ["Exited (1)"], lead: { glyph: "box" as const, tone: "warn" as const } }], foot: "13 running" };
  const draw = (over: Partial<LayoutWidget>, withList = true, late = false) => {
    const full = withList ? { ...tile, list } : tile;
    const drawn = { ...ctx, data: { ...data, ...(late ? { nodes: { d: <IntegrationCard tile={full} now={0} /> } } : { integrationTiles: { d: full } }) } } as unknown as typeof ctx;
    return render(<>{WIDGET_RENDERERS.integration({ id: "d", type: "integration", span: 8, hidden: false, ...over }, drawn)}</>);
  };
  it.each([false, true])("is a list under a heading the board can hide, a third wide or more (late: %s)", (late) => {
    const { unmount } = draw({}, true, late);
    expect(screen.getByRole("heading", { name: "Docker" })).toBeTruthy();
    expect(screen.getByRole("listitem").textContent).toContain("backup");
    expect(screen.getByRole("link", { name: "Details of Docker" }).getAttribute("href")).toBe("/admin/integrations/docker");
    unmount();
    draw({ hideLabel: true }, true, late);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByRole("region", { name: "Docker" }).textContent).toContain("backup");
    // The keyboard's way to its page was the heading's (#1487).
    expect(screen.getByRole("link", { name: "Details of Docker" }).tabIndex).toBe(0);
  });
  it("is the tile on a narrower card, but the list where cards stack, and the tile for whoever has no list", () => {
    const { container, unmount } = draw({ span: 7 });
    expect([...container.children].map((x) => [x.className, x.querySelector("li") !== null])).toEqual([["off-tablet:hidden", true], ["hidden off-tablet:block", false]]);
    unmount();
    draw({}, false);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByText("running")).toBeTruthy();
  });
  it("is a section ending in its card, as one with a height has to be", () => {
    const root = draw({}).container.firstElementChild!;
    expect([root.tagName, root.lastElementChild!.classList.contains("glass-card")]).toEqual(["SECTION", true]);
  });
  it("keeps its place while it's read", () => {
    render(
      <WideEnough value>
        <IntegrationPending label="Docker" list />
      </WideEnough>
    );
    expect(screen.getByRole("heading", { name: "Docker" })).toBeTruthy();
    expect(screen.getByText("Loading…")).toBeTruthy();
  });
});

// #1147: a feed card's heading links to the reading page, as Upcoming's
// does to the calendar; with the heading off, there's no link.
describe("a feed card's link to the reading page", () => {
  const feed = { title: "News", items: [{ title: "One", url: "https://example.com/a", publishedAt: null }] };

  it("is in its heading, and stays under View as", () => {
    const { unmount } = render(<FeedWidget readingCard="news" feed={feed} titleOverride="" />);
    expect(screen.getByRole("link", { name: "More in Reading" }).getAttribute("href")).toBe("/reading?card=news");
    unmount();
    render(
      <ViewAsAccount account="sam">
        <FeedWidget readingCard="news" feed={feed} titleOverride="" />
      </ViewAsAccount>
    );
    expect(screen.getByRole("link", { name: "More in Reading" }).getAttribute("href")).toBe("/admin/view-as/sam/reading?card=news");
  });

  it("goes with the heading", () => {
    render(<FeedWidget readingCard="news" feed={feed} titleOverride="" showTitle={false} />);
    expect(screen.queryByRole("link", { name: "More in Reading" })).toBeNull();
  });
});

// #819: on a phone a headline's link is the whole row, its padding in it,
// and the row's own padding goes. The review of #819: an entry with no link
// lost its padding too, and sat tight against the next.
describe("a feed's entries on a phone", () => {
  it("keeps the padding of an entry with no link", () => {
    const { container } = render(
      <FeedWidget
        readingCard="news"
        feed={{
          title: "News",
          items: [
            { title: "Linked", url: "https://example.com/a", publishedAt: null },
            { title: "Not linked", url: "", publishedAt: null },
          ],
        }}
        titleOverride=""
      />
    );
    const [linked, plain] = [...container.querySelectorAll("li")];
    expect(linked.className).toContain("on-phone:py-0");
    expect(linked.querySelector("a")!.className).toContain("on-phone:py-1");
    expect(plain.querySelector("a")).toBeNull();
    expect(plain.className).not.toContain("on-phone:py-0");
    expect(plain.className).toContain("py-2");
  });
});
