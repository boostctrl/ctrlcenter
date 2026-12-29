import { describe, it, expect } from "vitest";
import { activeCalendars, activeCountdowns, activeFeeds, boardsWithCards, editorInstead, homeBoard, navBoards, navPages, pickBoard, readingFeeds, startWorthOpening, visibleBoards } from "./nav";
import { MY_BOARD_ID } from "./my-board-ids";
import { boardsSchema, newInstance, settingsSchema } from "./schema";
import { ADMIN_VIEW } from "./visibility";
import { seenBy } from "./testing/access";
import { accessOf } from "./permissions";
import type { PermissionSets } from "./schema/permissions";

// Boards in the navigation, and who can open which (#298).
const boards = boardsSchema.parse([
  { id: "home", name: "Home", layout: { sections: [{ widget: "cal-public" }] } },
  { id: "infra", name: "Infra", visibility: "private", layout: { sections: [{ widget: "cal-private" }] } },
  { id: "media", icon: "jellyfin", layout: { sections: [{ widget: "cal-hidden", hidden: true }] } },
]);
const cal = (id: string) => ({ ...newInstance("calendar", id), url: `https://cal.test/${id}.ics` });
const widgets = [cal("cal-public"), cal("cal-private"), cal("cal-hidden"), { ...newInstance("calendar", "cal-nourl") }];
const site = { settings: settingsSchema.parse({}), boards, widgets };

describe("visibleBoards / navBoards", () => {
  it("lists every board for the admin, the public ones for everyone else", () => {
    expect(visibleBoards(boards, ADMIN_VIEW).map((b) => b.id)).toEqual(["home", "infra", "media"]);
    expect(visibleBoards(boards, null).map((b) => b.id)).toEqual(["home", "media"]);
  });

  it("links the visitor's first board to / and names a nameless one by id, with its icon (#316)", () => {
    expect(navBoards(boards, null)).toEqual([
      { id: "home", name: "Home", href: "/", icon: "" },
      { id: "media", name: "media", href: "/b/media", icon: "jellyfin" },
    ]);
  });

  it("makes the first public board a guest's home when the first board is private", () => {
    const privateFirst = boardsSchema.parse([{ id: "mine", visibility: "private" }, { id: "family" }]);
    expect(navBoards(privateFirst, null)).toEqual([{ id: "family", name: "family", href: "/", icon: "" }]);
    expect(navBoards(privateFirst, ADMIN_VIEW).map((b) => b.href)).toEqual(["/", "/b/family"]);
  });
});

// #1193: a new board showed in a visitor's Menu before it had anything.
describe("boardsWithCards", () => {
  const ids = (list: readonly { id: string }[]) => list.map((b) => b.id);
  it("leaves out a board they could open with nothing on show, and one that isn't theirs is visibleBoards' to judge", () => {
    expect(ids(boardsWithCards(boards, widgets, null))).toEqual(["home", "infra"]);
    const noInfra = boards.map((b) => (b.id === "infra" ? { ...b, layout: { sections: [] } } : b));
    expect(ids(boardsWithCards(noInfra, widgets, ADMIN_VIEW))).toEqual(["home"]);
  });

  it("counts a row whose widget is gone as nothing", () => {
    expect(ids(boardsWithCards(boards, [], null))).toEqual(["home", "infra"]);
  });

  it("keeps the first they could open when every one is empty", () => {
    const empty = boardsSchema.parse([{ id: "mine", visibility: "private" }, { id: "family" }, { id: "garden" }]);
    expect(ids(boardsWithCards(empty, widgets, null))).toEqual(["mine", "family"]);
  });

  it("has no board to keep for someone who could open none", () => {
    const none = boardsSchema.parse([{ id: "mine", visibility: "private" }]);
    expect(ids(boardsWithCards(none, widgets, null))).toEqual(["mine"]);
  });
});

// #1392: the menu's and the search's ways into the editor opened My board.
describe("editorInstead", () => {
  it("is the site's first board for an admin who starts on My board, and nobody else", () => {
    expect(editorInstead(boards, MY_BOARD_ID)).toBe("/b/home?edit=1");
    expect([editorInstead(boards, null), editorInstead(boards, "media")]).toEqual([null, null]);
  });
});

describe("pickBoard", () => {
  it("shows the visitor's home board at /", () => {
    expect(pickBoard(boards, null, null)).toEqual({ kind: "board", board: boards[0] });
  });

  it("answers a private board like a missing one for a guest", () => {
    expect(pickBoard(boards, "infra", null)).toEqual({ kind: "notFound" });
    expect(pickBoard(boards, "nope", null)).toEqual({ kind: "notFound" });
    expect(pickBoard(boards, "infra", ADMIN_VIEW)).toEqual({ kind: "board", board: boards[1] });
  });

  it("sends /b/<home> to /", () => {
    expect(pickBoard(boards, "home", ADMIN_VIEW)).toEqual({ kind: "home" });
  });

  it("sends a visitor who can open no board to sign in", () => {
    const allPrivate = boardsSchema.parse([{ id: "home", visibility: "private" }]);
    expect(pickBoard(allPrivate, null, null)).toEqual({ kind: "signIn" });
    expect(pickBoard(allPrivate, null, ADMIN_VIEW)).toEqual({ kind: "board", board: allPrivate[0] });
  });
});

describe("a start board (#643)", () => {
  it("opens at / in place of the first, which keeps an address of its own", () => {
    expect(pickBoard(boards, null, ADMIN_VIEW, "media")).toEqual({ kind: "board", board: boards[2] });
    expect(pickBoard(boards, "media", ADMIN_VIEW, "media")).toEqual({ kind: "home" });
    expect(pickBoard(boards, "home", ADMIN_VIEW, "media")).toEqual({ kind: "board", board: boards[0] });
    expect(navBoards(boards, ADMIN_VIEW, "media").map((b) => [b.id, b.href])).toEqual([
      ["home", "/b/home"],
      ["infra", "/b/infra"],
      ["media", "/"],
    ]);
    expect(navPages(site, ADMIN_VIEW, seenBy(ADMIN_VIEW), "infra").boards.find((b) => b.href === "/")?.id).toBe("infra");
  });

  it("lists My board after the site's boards, marked as theirs alone", () => {
    expect(navPages(site, ADMIN_VIEW, seenBy(ADMIN_VIEW), null, true).boards.at(-1)).toEqual({ id: "@mine", name: "My board", href: "/mine", icon: "", only: true });
    expect(navPages(site, ADMIN_VIEW, seenBy(ADMIN_VIEW)).boards.some((b) => b.only)).toBe(false);
  });

  // #1219: the board they arranged wasn't one they could start on.
  it("opens My board at /, every board of the site's keeping its own address", () => {
    expect(homeBoard(boards, ADMIN_VIEW, "@mine")).toBeUndefined();
    expect(pickBoard(boards, "home", ADMIN_VIEW, "@mine")).toEqual({ kind: "board", board: boards[0] });
    expect(pickBoard(boards, "gone", ADMIN_VIEW, "@mine")).toEqual({ kind: "notFound" });
    expect(navPages(site, ADMIN_VIEW, seenBy(ADMIN_VIEW), "@mine", true).boards.map((b) => [b.id, b.href])).toEqual([
      ["home", "/b/home"],
      ["infra", "/b/infra"],
      ["media", "/b/media"],
      ["@mine", "/"],
    ]);
  });

  it("falls back to the first board they can open when the start board is gone or closed to them", () => {
    expect(homeBoard(boards, null, "infra")?.id).toBe("home");
    expect(homeBoard(boards, ADMIN_VIEW, "gone")?.id).toBe("home");
    expect(pickBoard(boards, "home", null, "infra")).toEqual({ kind: "home" });
  });

  // #1403: a member landed on "None of the cards on TV are shown to you."
  it("falls back when nothing on the start board is theirs, and counts again once something is", () => {
    const tile = (visibility: "members" | "admin") => ({ ...newInstance("integration", "tile"), visibility });
    const tv = (visibility: "members" | "admin") => ({
      ...site,
      boards: boardsSchema.parse([{ id: "home", layout: { sections: [{ widget: "cal-public" }] } }, { id: "tv", layout: { sections: [{ widget: "tile" }] } }]),
      widgets: [...widgets, tile(visibility)],
    });
    const sam = { account: { id: "sam", groups: [] }, isAdmin: false };
    expect(startWorthOpening(tv("members"), seenBy(sam), "tv")).toBe("tv");
    expect(startWorthOpening(tv("admin"), seenBy(sam), "tv")).toBeNull();
    expect(startWorthOpening(tv("admin"), seenBy(ADMIN_VIEW), "tv")).toBe("tv");
    expect(startWorthOpening(tv("members"), seenBy(sam), "gone")).toBeNull();
    // The menu, which calls it Home and leaves the empty one out.
    expect(navPages(tv("admin"), sam, seenBy(sam), "tv").boards.map((b) => [b.id, b.href])).toEqual([["home", "/"]]);
  });
});

describe("activeCalendars", () => {
  it("counts a calendar shown on a board the visitor can open, with a URL", () => {
    expect(activeCalendars(site, null).map((c) => c.id)).toEqual(["cal-public"]);
    expect(activeCalendars(site, ADMIN_VIEW).map((c) => c.id)).toEqual(["cal-public", "cal-private"]);
  });

  // #839: the page is worth opening with no calendar at all, so its link
  // no longer waits for one.
  it("leaves the calendar link there for everyone, with a calendar or without", () => {
    const onlyPrivate = { ...site, boards: boardsSchema.parse([{ id: "home" }, boards[1]]) };
    expect(navPages(onlyPrivate, null, seenBy(null)).calendar).toBe(true);
    expect(navPages(onlyPrivate, ADMIN_VIEW, seenBy(ADMIN_VIEW)).calendar).toBe(true);
    expect(navPages({ ...site, widgets: [] }, null, seenBy(null)).calendar).toBe(true);
  });
});

describe("activeCountdowns (#839)", () => {
  const dates = (id: string) => ({ ...newInstance("countdown", id), items: [{ label: id, date: "2027-01-01" }] });
  const counted = {
    ...site,
    widgets: [dates("cal-public"), dates("cal-private"), dates("cal-hidden"), dates("placed-nowhere")],
  };
  it("counts a countdown shown on a board the visitor can open", () => {
    expect(activeCountdowns(counted, null).map((c) => c.id)).toEqual(["cal-public"]);
    expect(activeCountdowns(counted, ADMIN_VIEW).map((c) => c.id)).toEqual(["cal-public", "cal-private"]);
  });
});

describe("activeFeeds (#841)", () => {
  const sam = { account: { id: "sam", groups: [] }, isAdmin: false };
  const feedBoards = boardsSchema.parse([
    { id: "home", layout: { sections: [{ widget: "news" }, { widget: "blank" }] } },
    { id: "lab", visibility: "private", layout: { sections: [{ widget: "lab-feed" }, { widget: "hidden-feed", hidden: true }] } },
    { id: "sams", visibility: "private", audience: { users: ["sam"] }, layout: { sections: [{ widget: "sams-feed" }] } },
  ]);
  const feed = (id: string) => ({ ...newInstance("feed", id), urls: [`https://news.test/${id}.xml`] });
  const feedSite = {
    settings: settingsSchema.parse({}),
    boards: feedBoards,
    widgets: [feed("news"), feed("lab-feed"), feed("hidden-feed"), feed("sams-feed"), feed("nowhere"), { ...newInstance("feed", "blank"), urls: [" "] }],
  };

  it("counts a feed on a board the viewer can open, with an address", () => {
    expect(activeFeeds(feedSite, null).map((f) => f.id)).toEqual(["news"]);
    expect(activeFeeds(feedSite, sam).map((f) => f.id)).toEqual(["news", "sams-feed"]);
    expect(activeFeeds(feedSite, ADMIN_VIEW).map((f) => f.id)).toEqual(["news", "lab-feed", "sams-feed"]);
  });

  it("offers the reading page only once a feed is on a board they can open", () => {
    const onlyPrivate = { ...feedSite, boards: feedBoards.slice(1) };
    expect(navPages(onlyPrivate, null, seenBy(null)).reading).toBe(false);
    expect(navPages(onlyPrivate, sam, seenBy(sam)).reading).toBe(true);
    expect(navPages(onlyPrivate, ADMIN_VIEW, seenBy(ADMIN_VIEW)).reading).toBe(true);
    expect(navPages(site, ADMIN_VIEW, seenBy(ADMIN_VIEW)).reading).toBe(false);
  });

  it("leaves a card kept off Reading off it, and its menu entry with the last (#1147)", () => {
    const kept = { ...feedSite, widgets: feedSite.widgets.map((w) => (w.id === "news" ? { ...w, reading: "hidden" as const } : w)) };
    expect(readingFeeds(kept, ADMIN_VIEW).map((f) => f.id)).toEqual(["lab-feed", "sams-feed"]);
    expect(readingFeeds(kept, null)).toEqual([]);
    expect(navPages(kept, null, seenBy(null)).reading).toBe(false);
    expect(navPages(kept, ADMIN_VIEW, seenBy(ADMIN_VIEW)).reading).toBe(true);
    // Without its pictures, it's still there; the card on the board isn't touched.
    const plain = { ...feedSite, widgets: feedSite.widgets.map((w) => (w.id === "news" ? { ...w, reading: "noPictures" as const } : w)) };
    expect(readingFeeds(plain, null).map((f) => f.id)).toEqual(["news"]);
    expect(activeFeeds(kept, null).map((f) => f.id)).toEqual(["news"]);
  });
});

describe("boards for a member (#423)", () => {
  const sam = { account: { id: "sam", groups: ["family"] }, isAdmin: false };
  const boards = [
    { id: "ops", name: "Ops", visibility: "private" as const, layout: { sections: [] } },
    { id: "family", name: "Family", visibility: "private" as const, audience: { groups: ["family"] }, layout: { sections: [] } },
  ];
  it("is told nothing is shared when no board names them, where a visitor is sent to sign in", () => {
    expect(pickBoard([boards[0]], null, sam)).toEqual({ kind: "nothing" });
    expect(pickBoard([boards[0]], null, null)).toEqual({ kind: "signIn" });
    expect(pickBoard([boards[0]], "ops", sam)).toEqual({ kind: "nothing" });
  });
  it("gets the board shared with their group as their home, and a Sign out in the menu", () => {
    const pick = pickBoard(boards, null, sam);
    expect(pick.kind === "board" && pick.board.id).toBe("family");
    expect(pickBoard(boards, "family", sam)).toEqual({ kind: "home" });
    expect(pickBoard(boards, "ops", sam)).toEqual({ kind: "notFound" });
    expect(navBoards(boards, sam).map((b) => b.href)).toEqual(["/"]);
    const source = { settings: { weather: { enabled: false }, statusChecks: false, media: { enabled: false, who: "members", integrations: [] } }, boards, widgets: [] };
    expect(navPages(source as never, sam, seenBy(sam)).member).toBe(true);
    expect(navPages(source as never, null, seenBy(null)).member).toBe(false);
    expect(navPages(source as never, ADMIN_VIEW, seenBy(ADMIN_VIEW)).member).toBe(false);
    // And who gets a Sign in (#450): nobody signed in.
    expect(navPages(source as never, null, seenBy(null)).visitor).toBe(true);
    expect(navPages(source as never, sam, seenBy(sam)).visitor).toBe(false);
    expect(navPages(source as never, ADMIN_VIEW, seenBy(ADMIN_VIEW)).visitor).toBe(false);
    // And who gets the admin portal and the Monitor: an admin alone.
    expect(navPages(source as never, ADMIN_VIEW, seenBy(ADMIN_VIEW)).admin).toBe(true);
    expect(navPages(source as never, sam, seenBy(sam)).admin).toBe(false);
    expect(navPages(source as never, null, seenBy(null)).admin).toBe(false);
  });
});

// The Media page in the menu (#840): off for everyone until an admin turns
// it on, then for the audience the admin chose, and always for an admin.
describe("the Media page in the navigation", () => {
  const member = { account: { id: "sam", groups: [] }, isAdmin: false };
  const site = (media: object) => ({ settings: settingsSchema.parse({ media }), boards, widgets: [] });
  it("is off for everyone until it's turned on", () => {
    const off = site({ who: "everyone", integrations: ["plex"] });
    for (const viewer of [null, member, ADMIN_VIEW]) expect(navPages(off, viewer, seenBy(viewer)).media).toBe(false);
  });
  it("is for members and admins when it's for members, never a visitor", () => {
    const on = site({ enabled: true, who: "members" });
    expect(navPages(on, null, seenBy(null)).media).toBe(false);
    expect(navPages(on, member, seenBy(member)).media).toBe(true);
    expect(navPages(on, ADMIN_VIEW, seenBy(ADMIN_VIEW)).media).toBe(true);
  });
  it("is for a visitor too when it's for everyone", () => {
    expect(navPages(site({ enabled: true, who: "everyone" }), null, seenBy(null, "everyone")).media).toBe(true);
  });
});

// #1183: a page that isn't in a viewer's set isn't in their menu.
describe("the pages a permission set gives", () => {
  const member = { account: { id: "sam", groups: ["kids"] }, isAdmin: false };
  const site = {
    settings: settingsSchema.parse({ media: { enabled: true, who: "everyone" } }),
    boards: boardsSchema.parse([{ id: "home", layout: { sections: [{ widget: "news" }] } }]),
    widgets: [{ ...newInstance("feed", "news"), urls: ["https://news.test/a.xml"] }],
  };
  const pages = (viewer: typeof member | null, permissions: PermissionSets) => {
    const { calendar, reading, media } = navPages(site, viewer, accessOf({ auth: { permissions }, settings: site.settings }, viewer));
    return { calendar, reading, media };
  };
  it("are the ones offered, a group's with its members'", () => {
    const sets: PermissionSets = { everyone: ["readingPage"], members: ["mediaPage"], groups: { kids: ["calendarPage"] } };
    expect(pages(null, sets)).toEqual({ calendar: false, reading: true, media: false });
    expect(pages({ ...member, account: { id: "kim", groups: [] } }, sets)).toEqual({ calendar: false, reading: true, media: true });
    expect(pages(member, sets)).toEqual({ calendar: true, reading: true, media: true });
    expect(pages(member, { everyone: [], members: [] })).toEqual({ calendar: false, reading: false, media: false });
  });
});

describe("a board whose cards are all for someone else (#1172)", () => {
  const boards = boardsSchema.parse([
    { id: "home", name: "Home", layout: { sections: [{ widget: "pihole" }] } },
    { id: "household", name: "Household", layout: { sections: [{ widget: "plex" }] } },
    { id: "quiet", name: "Quiet", layout: { sections: [{ widget: "nas" }] } },
  ]);
  const widgets = [
    { ...newInstance("integration", "pihole"), integration: "pihole", visibility: "public" as const },
    { ...newInstance("integration", "plex"), integration: "plex", visibility: "members" as const },
    { ...newInstance("integration", "nas"), integration: "nas", visibility: "admin" as const },
  ];
  const source = { settings: settingsSchema.parse({}), boards, widgets };
  const sam = { account: { id: "sam", groups: [] }, isAdmin: false };
  const menu = (viewer: Parameters<typeof navPages>[1]) => navPages(source, viewer, seenBy(viewer)).boards.map((b) => b.id);

  it("is left out of the menu of whoever would see nothing on it", () => {
    expect(menu(null)).toEqual(["home"]);
    expect(menu(sam)).toEqual(["home", "household"]);
    expect(menu(ADMIN_VIEW)).toEqual(["home", "household", "quiet"]);
  });

  it("stays when it's the site's first, which / opens", () => {
    expect(navPages({ ...source, boards: [...source.boards].reverse() }, null, seenBy(null)).boards.map((b) => [b.id, b.href])).toContainEqual(["quiet", "/"]);
  });
});
