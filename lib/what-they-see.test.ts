import { describe, it, expect } from "vitest";
import { viewAsHref, viewAsPath, whatTheySee } from "./what-they-see";

const source = {
  boards: [
    { id: "home", name: "Home", visibility: "public" as const },
    { id: "infra", name: "Infrastructure", visibility: "private" as const },
    { id: "family", name: "", visibility: "private" as const, audience: { groups: ["family"] } },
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
  it("lists the boards they can open, and their apps and bookmarks by group", () => {
    const seen = whatTheySee(source, { id: "jordan", role: "member", groups: ["family"] });
    expect(seen).toEqual({
      admin: false,
      boards: [
        { id: "home", name: "Home" },
        { id: "family", name: "family" },
      ],
      boardTotal: 3,
      apps: {
        shown: 3,
        total: 5,
        groups: [
          { id: "infra", name: "Infrastructure", shown: 0, total: 2, hidden: ["i3", "i4"] },
          { id: "media", name: "Media", shown: 2, total: 2, hidden: [] },
          { id: "gone", name: "gone", shown: 1, total: 1, hidden: [] },
        ],
      },
      bookmarks: {
        shown: 1,
        total: 2,
        groups: [
          { id: "infra", name: "Infrastructure", shown: 0, total: 1, hidden: ["i8"] },
          { id: "media", name: "Media", shown: 1, total: 1, hidden: [] },
        ],
      },
    });
  });

  it("follows their groups", () => {
    const seen = whatTheySee(source, { id: "sam", role: "member", groups: ["ops"] });
    if (seen.admin) throw new Error("not an admin");
    expect(seen.boards.map((b) => b.id)).toEqual(["home"]);
    expect(seen.apps.shown).toBe(2);
    expect(seen.bookmarks.shown).toBe(2);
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
