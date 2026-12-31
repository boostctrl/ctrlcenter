import { describe, it, expect } from "vitest";
import { ADMIN_VIEW, canSee, cardShownTo, emptyNote, inAudience, isMember, isPrivate, visibleTo, type Viewing } from "./visibility";

const sam: Viewing = { account: { id: "sam", groups: ["family"] }, isAdmin: false };
const kim: Viewing = { account: { id: "kim", groups: [] }, isAdmin: false };

describe("who can see what (#423)", () => {
  it("shows a public item to everyone and a private one to admins only, by default", () => {
    const pub = { private: false };
    const priv = { private: true };
    for (const v of [null, sam, kim, ADMIN_VIEW]) expect(canSee(pub, v)).toBe(true);
    expect(canSee(priv, null)).toBe(false);
    expect(canSee(priv, sam)).toBe(false);
    expect(canSee(priv, ADMIN_VIEW)).toBe(true);
  });

  it("shows a private item to the accounts and groups in its audience, never to a visitor", () => {
    const byUser = { private: true, audience: { users: ["sam"] } };
    const byGroup = { visibility: "private" as const, audience: { groups: ["family"] } };
    expect(canSee(byUser, sam)).toBe(true);
    expect(canSee(byUser, kim)).toBe(false);
    expect(canSee(byGroup, sam)).toBe(true);
    expect(canSee(byGroup, kim)).toBe(false);
    expect(canSee(byUser, null)).toBe(false);
    expect(canSee(byGroup, null)).toBe(false);
    // An empty audience names no one.
    expect(canSee({ private: true, audience: { users: [], groups: [] } }, sam)).toBe(false);
    expect(inAudience(undefined, sam)).toBe(false);
  });

  it("reads a board's visibility and an item's flag the same way", () => {
    expect(isPrivate({ visibility: "public" })).toBe(false);
    expect(isPrivate({ visibility: "private" })).toBe(true);
    expect(isPrivate({ private: true })).toBe(true);
    const boards = [
      { id: "home", visibility: "public" as const },
      { id: "family", visibility: "private" as const, audience: { groups: ["family"] } },
      { id: "ops", visibility: "private" as const },
    ];
    expect(visibleTo(boards, null).map((b) => b.id)).toEqual(["home"]);
    expect(visibleTo(boards, sam).map((b) => b.id)).toEqual(["home", "family"]);
    expect(visibleTo(boards, kim).map((b) => b.id)).toEqual(["home"]);
    expect(visibleTo(boards, ADMIN_VIEW).map((b) => b.id)).toEqual(["home", "family", "ops"]);
  });

  // #720: every signed-in account, and no signed-out visitor.
  it("shows an item for members to every signed-in account, and to no visitor", () => {
    const members = { private: true, audience: { members: true } };
    expect(canSee(members, sam)).toBe(true);
    expect(canSee(members, kim)).toBe(true);
    expect(canSee(members, ADMIN_VIEW)).toBe(true);
    expect(canSee(members, null)).toBe(false);
    expect(canSee({ visibility: "private" as const, audience: { members: true } }, kim)).toBe(true);
    // Only while private: a public item is everyone's whatever it names.
    expect(canSee({ private: false, audience: { members: true } }, null)).toBe(true);
  });

  // #1235: a card's own Who sees it.
  it("shows a card to those it's set to, and one that says nothing to everyone", () => {
    const to = (visibility?: "admin" | "members" | "public") => (["visitor", "member", "admin"] as const).filter((who) => cardShownTo({ visibility }, who));
    expect([to(), to("public"), to("members"), to("admin")]).toEqual([["visitor", "member", "admin"], ["visitor", "member", "admin"], ["member", "admin"], ["admin"]]);
  });

  it("calls a signed-in non-admin a member", () => {
    expect(isMember(null)).toBe(false);
    expect(isMember(sam)).toBe(true);
    expect(isMember(ADMIN_VIEW)).toBe(false);
  });

  // #758: a new install's apps are for members (#720), and a signed-out
  // visitor was told "Nothing here yet. Add your first app or bookmark."
  it("asks a visitor kept from what exists to sign in, and offers adding only to an admin", () => {
    expect(emptyNote(null, 5)).toBe("signIn");
    expect(emptyNote(null, 5, true)).toBe("members");
    // A visitor can't add any, so isn't offered to (#911), but may be the
    // admin, not signed in yet (#1427). A kiosk isn't.
    expect(emptyNote(null, 0)).toBe("visitor");
    expect(emptyNote(null, 0, true)).toBe("plain");
    expect(emptyNote(ADMIN_VIEW, 0)).toBe("add");
    expect(emptyNote(sam, 3)).toBe("plain");
  });
});
