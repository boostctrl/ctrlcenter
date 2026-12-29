import { describe, it, expect } from "vitest";
import { emptiedFor, hasSomeOf, onlyForOthers, rowsFor } from "./board-rows";
import { resolveLayout, type LayoutWidget } from "./layout";
import { appItemSchema, newInstance, widgetInstanceSchema, type Config } from "./schema";
import { asWho } from "./testing/access";

// The rows a board shows a visitor, a member and an admin (#299, #451): the
// layout a 2.x install gets from the 3.0 upgrade, an apps widget hiding
// private apps beside a "Private Applications" one showing only them.
const instances: Config["widgets"] = [
  widgetInstanceSchema.parse({ id: "greeting", type: "greeting" }),
  widgetInstanceSchema.parse({ id: "apps", type: "apps", filter: { private: "hide" } }),
  widgetInstanceSchema.parse({ id: "apps-private", type: "apps", title: "Private Applications", filter: { private: "only" } }),
  widgetInstanceSchema.parse({ id: "health", type: "api", visibility: "admin" }),
];
const sections = [
  { widget: "greeting", span: 24 },
  { widget: "apps", span: 24 },
  { widget: "apps-private", span: 24 },
  { widget: "health", span: 24, hidden: true },
];
const resolved = resolveLayout(sections, instances);
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("rowsFor", () => {
  it("keeps the private-only apps widget off a visitor's page, who has no private app", () => {
    expect(ids(rowsFor(resolved, instances, [{ private: false }], asWho("visitor")))).toEqual(["greeting", "apps"]);
  });

  it("shows it to a member with a private app shared with them (#451)", () => {
    expect(ids(rowsFor(resolved, instances, [{ private: false }, { private: true }], asWho("member")))).toEqual([
      "greeting",
      "apps",
      "apps-private",
    ]);
  });

  it("still withholds it from a member with no private app shared", () => {
    expect(ids(rowsFor(resolved, instances, [{ private: false }], asWho("member")))).not.toContain("apps-private");
  });

  // #1165: an integration tile set to "Members".
  it("shows a members' integration tile to anyone signed in, and not to a visitor", () => {
    const tiles: Config["widgets"] = [
      widgetInstanceSchema.parse({ id: "media", type: "integration", integration: "plex", visibility: "members" }),
      widgetInstanceSchema.parse({ id: "arr", type: "integration", integration: "sonarr", visibility: "admin" }),
      widgetInstanceSchema.parse({ id: "dns", type: "integration", integration: "adguard", visibility: "public" }),
    ];
    const rows = resolveLayout(tiles.map((w) => ({ widget: w.id, span: 8 })), tiles);
    expect(ids(rowsFor(rows, tiles, [], asWho("visitor")))).toEqual(["dns"]);
    expect(ids(rowsFor(rows, tiles, [], asWho("member")))).toEqual(["media", "dns"]);
    expect(ids(rowsFor(rows, tiles, [], asWho("admin")))).toEqual(["media", "arr", "dns"]);
  });

  // #1230: it's whoever its Who sees it says, whatever their set has.
  it("gives a Needs a look card to who it's set for", () => {
    const looks = (["admin", "members", "public"] as const).map((visibility) => widgetInstanceSchema.parse({ id: visibility, type: "attention", visibility }));
    const rows = resolveLayout(looks.map((w) => ({ widget: w.id, span: 8 })), looks);
    expect(ids(rowsFor(rows, looks, [], asWho("visitor")))).toEqual(["public"]);
    expect(ids(rowsFor(rows, looks, [], { who: "member", can: new Set() }))).toEqual(["members", "public"]);
    expect(ids(rowsFor(rows, looks, [], asWho("admin")))).toEqual(["admin", "members", "public"]);
    expect(onlyForOthers(rows.slice(0, 1), looks, asWho("member"))).toBe(true);
  });

  // #1233: as a tile is, whoever it's set for, with Counts and states.
  it("gives a card of sensors to who it's set for and has their states", () => {
    const cards = (["admin", "members", "public"] as const).map((visibility) => widgetInstanceSchema.parse({ id: visibility, type: "sensors", integration: "ha", visibility }));
    const rows = resolveLayout(cards.map((w) => ({ widget: w.id, span: 8 })), cards);
    expect(ids(rowsFor(rows, cards, [], asWho("visitor")))).toEqual(["public"]);
    expect(ids(rowsFor(rows, cards, [], asWho("member")))).toEqual(["members", "public"]);
    expect(ids(rowsFor(rows, cards, [], { who: "member", can: new Set() }))).toEqual([]);
    expect(ids(rowsFor(rows, cards, [], asWho("admin")))).toEqual(["admin", "members", "public"]);
  });

  it("drops hidden rows and admin-only widgets for everyone but an admin, who gets every row", () => {
    expect(ids(rowsFor(resolved, instances, [{ private: true }], asWho("member")))).not.toContain("health");
    expect(ids(rowsFor(resolved, instances, [], asWho("admin")))).toEqual(["greeting", "apps", "apps-private", "health"]);
  });
});

// A board whose cards are all for someone else (#1172): left out of that
// viewer's menu, where it would open on nothing for them.
// #1202: the Media page's cards go by the page's audience, not the board's.
describe("the Media page's cards", () => {
  const cards = [newInstance("mediaAdded", "added"), newInstance("mediaFilms", "films"), newInstance("greeting", "greeting")];
  const rows: LayoutWidget[] = cards.map((w) => ({ id: w.id, type: w.type, span: 12, hidden: false }));
  const media = (added: "off" | "unfed" | "members" | "everyone", films = added) => ({ mediaAdded: added, mediaEpisodes: added, mediaFilms: films });
  const shown = (who: "admin" | "member" | "visitor", audiences?: ReturnType<typeof media>) => rowsFor(rows, cards, [], asWho(who, audiences?.mediaAdded === "everyone" ? "everyone" : "members"), audiences).map((w) => w.id);

  it("reach whoever the page is for, and an admin always", () => {
    expect(shown("visitor", media("everyone"))).toEqual(["added", "films", "greeting"]);
    expect(shown("visitor", media("members"))).toEqual(["greeting"]);
    expect(shown("member", media("members"))).toEqual(["added", "films", "greeting"]);
    expect(shown("member", media("off"))).toEqual(["greeting"]);
    expect(shown("admin", media("off"))).toEqual(["added", "films", "greeting"]);
  });
  it("are left out one by one where nothing feeds them", () => {
    expect(shown("member", media("members", "unfed"))).toEqual(["added", "greeting"]);
  });
  it("are left out where nobody says who they're for", () => {
    expect(shown("member")).toEqual(["greeting"]);
  });
  it("alone on a board, keep it out of the menu of whoever gets none", () => {
    expect(onlyForOthers(rows.slice(0, 2), cards, asWho("visitor"), media("members"))).toBe(true);
    expect(onlyForOthers(rows.slice(0, 2), cards, asWho("member"), media("members"))).toBe(false);
    expect(onlyForOthers(rows, cards, asWho("visitor"), media("members"))).toBe(false);
  });
});

describe("onlyForOthers", () => {
  const tiles: Config["widgets"] = [
    widgetInstanceSchema.parse({ id: "plex", type: "integration", integration: "plex", visibility: "members" }),
    widgetInstanceSchema.parse({ id: "nas", type: "integration", integration: "nas", visibility: "admin" }),
    widgetInstanceSchema.parse({ id: "pihole", type: "integration", integration: "pihole", visibility: "public" }),
    widgetInstanceSchema.parse({ id: "greeting", type: "greeting" }),
  ];
  const board = (...ids: string[]) => resolveLayout(ids.map((widget) => ({ widget })), tiles);

  it("is true for a visitor when every card is for members or admins", () => {
    expect(onlyForOthers(board("plex", "nas"), tiles, asWho("visitor"))).toBe(true);
    expect(onlyForOthers(board("plex", "nas"), tiles, asWho("member"))).toBe(false);
    expect(onlyForOthers(board("nas"), tiles, asWho("member"))).toBe(true);
  });

  it("is false when anything on it is theirs, for an admin, and for an empty board", () => {
    expect(onlyForOthers(board("plex", "pihole"), tiles, asWho("visitor"))).toBe(false);
    expect(onlyForOthers(board("nas", "greeting"), tiles, asWho("visitor"))).toBe(false);
    expect(onlyForOthers(board("nas"), tiles, asWho("admin"))).toBe(false);
    expect(onlyForOthers(board(), tiles, asWho("visitor"))).toBe(false);
  });
});

// #829: a section's title goes only to someone it has something for.
describe("hasSomeOf", () => {
  const app = (id: string, group: string, monitor = true) => appItemSchema.parse({ id, name: id, url: `https://${id}.example`, group, monitor });
  const card = (type: "apps" | "status" | "bookmarks" | "notes", filter?: object) => widgetInstanceSchema.parse({ id: type, type, ...(filter ? { filter } : {}) });

  it("is whether a card's own apps or bookmarks are among those the viewer has", () => {
    const apps = [app("tv", "media"), app("unwatched", "lab", false)];
    const bookmarks = [{ group: "reading" }];
    const some = (type: Parameters<typeof card>[0], filter?: object) => hasSomeOf(card(type, filter), apps, bookmarks);
    expect([some("apps"), some("apps", { group: "media" }), some("apps", { group: "secret" }), some("apps", { private: "only" })]).toEqual([true, true, false, false]);
    expect([some("status"), some("status", { group: "media" }), some("status", { group: "lab" }), some("status", { apps: ["vault"] })]).toEqual([true, true, false, false]);
    expect([some("bookmarks"), some("bookmarks", { group: "reading" }), some("bookmarks", { group: "secret" })]).toEqual([true, true, false]);
    expect(hasSomeOf(card("bookmarks"), apps, [])).toBe(false);
    expect(some("notes")).toBe(true);
  });

  // A wall screen said "Nothing on Household yet." of a board whose apps are
  // all for members (#1330).
  it("tells a card that's empty for this viewer from one that's empty", () => {
    const all = { apps: [app("tv", "media"), app("vault", "lab")], bookmarks: [{ group: "reading" }] };
    const theirs = { apps: [app("tv", "media")], bookmarks: [] };
    const cards = [card("apps", { group: "lab" }), card("status", { group: "media" }), card("bookmarks"), card("notes")];
    expect(emptiedFor(cards, all, theirs)).toEqual(["apps", "bookmarks"]);
    expect(emptiedFor([card("apps", { group: "nothing" })], all, theirs)).toEqual([]);
    expect(emptiedFor(cards, all, all)).toEqual([]);
  });
});
