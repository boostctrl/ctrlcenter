import { describe, it, expect } from "vitest";
import { VISITOR_ID, permissionsHref, readPlace, viewAsHref, viewAsPath, whatTheySee, viewedAs, withUnsaved } from "./what-they-see";
import { USER_ID_PATTERN } from "./schema/auth";
import { newInstance, type Board } from "./schema";

const layout = { sections: [{ widget: "note" }] } as Board["layout"];
const source = {
  widgets: [newInstance("notes", "note")],
  boards: [
    { id: "home", name: "Home", visibility: "public" as const, layout },
    { id: "infra", name: "Infrastructure", visibility: "private" as const, layout },
    { id: "family", name: "", visibility: "private" as const, audience: { groups: ["family"] }, layout },
  ],
  apps: [
    { name: "i1", group: "media", private: false },
    { name: "i2", group: "media", private: true, audience: { users: ["jordan"] } },
    { name: "i3", group: "infra", private: true },
    { name: "i4", group: "infra", private: true },
    // Kept off the boards: nobody sees it there.
    { name: "i5", group: "infra", private: false, onBoards: false },
    { name: "i6", group: "gone", private: false },
  ],
  bookmarks: [
    { name: "i7", group: "media", private: true, audience: { members: true } },
    { name: "i8", group: "infra", private: true, audience: { groups: ["ops"] } },
  ],
  groups: [
    { id: "infra", name: "Infrastructure" },
    { id: "media", name: "Media" },
  ],
};

describe("what an account sees (#786)", () => {
  it("says a board of theirs with nothing on it isn't theirs to open yet (#1193)", () => {
    const boards = source.boards.map((b) => (b.id === "family" ? { ...b, layout: { sections: [] } } : b));
    const seen = whatTheySee({ ...source, boards }, { id: "jordan", role: "member", groups: ["family"] });
    expect(seen).toMatchObject({
      boards: [{ id: "home", name: "Home" }],
      hiddenBoards: [
        { name: "Infrastructure", why: "admins only" },
        { name: "family", why: "nothing on it yet" },
      ],
    });
  });

  // #1235: one of nothing but other people's cards isn't there for them.
  it("says when no card on a board of theirs is for them", () => {
    const boards = source.boards.map((b) => (b.id === "family" ? { ...b, layout: { sections: [{ widget: "plans" }] } as Board["layout"] } : b));
    const seen = whatTheySee({ ...source, boards, widgets: [...source.widgets, { ...newInstance("notes", "plans"), visibility: "admin" }] }, { id: "jordan", role: "member", groups: ["family"] });
    expect(seen).toMatchObject({ boards: [{ id: "home" }], hiddenBoards: [{ name: "Infrastructure" }, { name: "family", why: "no card on it is for them" }] });
  });

  it("lists the boards they can open, and their apps and bookmarks by group", () => {
    const seen = whatTheySee(source, { id: "jordan", role: "member", groups: ["family"] });
    expect(seen).toEqual({
      admin: false,
      boards: [
        { id: "home", name: "Home" },
        { id: "family", name: "family" },
      ],
      boardTotal: 3,
      // Named, with who each is for (#958).
      hiddenBoards: [{ name: "Infrastructure", why: "admins only" }],
      apps: {
        shown: 3,
        total: 5,
        groups: [
          {
            id: "infra",
            name: "Infrastructure",
            shown: 0,
            total: 2,
            hidden: [
              { name: "i3", why: "admins only" },
              { name: "i4", why: "admins only" },
            ],
          },
          { id: "media", name: "Media", shown: 2, total: 2, hidden: [] },
          { id: "gone", name: "gone", shown: 1, total: 1, hidden: [] },
        ],
      },
      bookmarks: {
        shown: 1,
        total: 2,
        groups: [
          { id: "infra", name: "Infrastructure", shown: 0, total: 1, hidden: [{ name: "i8", why: "for ops" }] },
          { id: "media", name: "Media", shown: 1, total: 1, hidden: [] },
        ],
      },
    });
  });

  it("follows their groups", () => {
    const seen = whatTheySee(source, { id: "sam", role: "member", groups: ["ops"] });
    if (seen.admin) throw new Error("not an admin");
    expect(seen.boards.map((b) => b.id)).toEqual(["home"]);
    expect(seen.hiddenBoards).toEqual([
      { name: "Infrastructure", why: "admins only" },
      { name: "family", why: "for family" },
    ]);
    expect(seen.apps.shown).toBe(2);
    expect(seen.bookmarks.shown).toBe(2);
  });

  // #958: their heading for items in no group is the boards' "Other".
  it("heads items in no group as the boards do", () => {
    const seen = whatTheySee({ ...source, apps: [{ name: "loose", group: "", private: true }] }, { id: "sam", role: "member", groups: [] });
    if (seen.admin) throw new Error("not an admin");
    expect(seen.apps.groups).toEqual([{ id: "", name: "Other", shown: 0, total: 1, hidden: [{ name: "loose", why: "admins only" }] }]);
  });

  it("says an admin sees everything", () => {
    expect(whatTheySee(source, { id: "kim", role: "admin", groups: [] })).toEqual({ admin: true });
  });

  it("keeps the site's addresses under View as's, and reads them back (#948)", () => {
    expect(viewAsHref("jordan")).toBe("/admin/view-as/jordan");
    expect(viewAsHref("jordan.p", "/b/infra")).toBe("/admin/view-as/jordan.p/b/infra");
    expect(viewAsHref("jordan", "/status/plex")).toBe("/admin/view-as/jordan/status/plex");
    expect(viewAsPath("/admin/view-as/jordan")).toEqual({ account: "jordan", path: "/" });
    expect(viewAsPath("/admin/view-as/jordan/b/family/")).toEqual({ account: "jordan", path: "/b/family" });
    expect(viewAsPath("/admin/view-as/jordan/calendar")).toEqual({ account: "jordan", path: "/calendar" });
    expect(viewAsPath("/admin/people")).toBeNull();
    expect(viewAsPath("/admin/view-as/")).toBeNull();
    expect(viewAsPath(null)).toBeNull();
  });
});

describe("View as a visitor (#1206)", () => {
  it("goes by a name no account can have, at an address of its own", () => {
    expect(USER_ID_PATTERN.test(VISITOR_ID)).toBe(false);
    expect(viewAsPath(viewAsHref(VISITOR_ID, "/b/media"))).toEqual({ account: VISITOR_ID, path: "/b/media" });
  });

  it("says whose pages they are", () => {
    expect(viewedAs(null)).toEqual({ id: VISITOR_ID, name: "", label: "a visitor", enabled: true, visitor: true, unsaved: false, place: VISITOR_ID });
    expect(viewedAs({ account: { id: "sam", name: "", enabled: false } })).toEqual({ id: "sam", name: "", label: "sam", enabled: false, visitor: false, unsaved: false, place: "sam" });
  });

  // #1404: with permissions that aren't saved, at addresses no account has.
  it("keeps the pages with unsaved permissions at addresses of their own", () => {
    for (const account of ["jordan.p", VISITOR_ID]) {
      const place = withUnsaved(account);
      expect(USER_ID_PATTERN.test(place)).toBe(false);
      expect(viewAsPath(viewAsHref(place, "/b/media"))).toEqual({ account: place, path: "/b/media" });
      expect(readPlace(place)).toEqual({ account, unsaved: true });
      expect(readPlace(account)).toEqual({ account, unsaved: false });
    }
    expect(viewedAs({ account: { id: "sam", name: "Sam", enabled: true } }, true)).toMatchObject({ id: "sam", label: "Sam", unsaved: true, place: withUnsaved("sam") });
    expect(viewedAs(null, true)).toMatchObject({ id: VISITOR_ID, visitor: true, unsaved: true, place: withUnsaved(VISITOR_ID) });
    const back = (unsaved: boolean) => Object.fromEntries(new URL(permissionsHref({ account: VISITOR_ID, unsaved }), "http://x").searchParams);
    expect(back(true)).toEqual({ view: "permissions", as: VISITOR_ID, unsaved: "1" });
    expect(back(false)).toEqual({ view: "permissions", as: VISITOR_ID });
  });
});
