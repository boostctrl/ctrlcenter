// Who can see what (#423): one rule for boards (`visibility`), apps and
// bookmarks (`private`), with the audience a private item names.
import { type Audience } from "./schema/audience";
import type { CardAudience, InstanceOf } from "./schema";
import type { Access } from "./permissions";

// A viewer as the rule needs one: the account and whether it is an admin.
// lib/api-auth's Viewer satisfies it; null is a signed-out visitor.
export type Viewing = { account: { id: string; groups: readonly string[] }; isAdmin: boolean };

// An item the rule applies to: a board, or an app or bookmark.
export type Visible = { audience?: Audience } & ({ visibility: "public" | "private" } | { private: boolean });

export function isPrivate(item: Visible): boolean {
  return "visibility" in item ? item.visibility === "private" : item.private;
}

// Whether the viewer is in the audience: every account when it is for
// members (#720), or named by account or by group.
export function inAudience(audience: Audience | undefined, viewer: Viewing): boolean {
  if (!audience) return false;
  if (audience.members) return true;
  if (audience.users?.includes(viewer.account.id)) return true;
  return audience.groups?.some((g) => viewer.account.groups.includes(g)) ?? false;
}

// A public item is for everyone; a private one for admins and the audience
// it names, never for a signed-out visitor.
export function canSee(item: Visible, viewer: Viewing | null): boolean {
  if (!isPrivate(item)) return true;
  if (!viewer) return false;
  return viewer.isAdmin || inAudience(item.audience, viewer);
}

// Whether an item is for admins alone, and so nobody signing in as anyone else
// would see it.
export const adminsOnly = (item: Visible): boolean => isPrivate(item) && !(item.audience?.members || item.audience?.users?.length || item.audience?.groups?.length);

// The viewer an admin-only surface can assume (the admin portal's pages,
// which requireAdminPage already gated): the rules read only `isAdmin` for
// one, so the account named here never matters.
export const ADMIN_VIEW: Viewing = { account: { id: "admin", groups: [] }, isAdmin: true };

// Who can open a board, as Boards & widgets words it: everyone, signed in
// or not; members, every signed-in account; admins and the people and
// groups it names (`named` of them); or admins only. What the calendar
// page's add card says before a calendar goes on one (#839).
export type Openers = { level: "everyone" | "members" | "some" | "admins"; named: number };
export function boardOpeners(board: { visibility: "public" | "private"; audience?: Audience }): Openers {
  if (board.visibility === "public") return { level: "everyone", named: 0 };
  if (board.audience?.members) return { level: "members", named: 0 };
  const named = (board.audience?.users?.length ?? 0) + (board.audience?.groups?.length ?? 0);
  return named > 0 ? { level: "some", named } : { level: "admins", named: 0 };
}

export function visibleTo<T extends Visible>(items: readonly T[], viewer: Viewing | null): T[] {
  return items.filter((item) => canSee(item, viewer));
}

// Whether a signed-in viewer is a member rather than an admin: the one who
// needs a Sign out of their own, having no admin portal to do it from.
export function isMember(viewer: Viewing | null): boolean {
  return viewer !== null && !viewer.isAdmin;
}

// What an empty board says (#758): `add`, nothing yet and a link to add
// some, for an admin; `signIn` for a visitor kept from apps or bookmarks
// that exist; `members`, the same on a kiosk, which shows a visitor's view
// whoever signs in; `plain` for a member or a visitor when nothing exists,
// neither of whom can add any (#911). The admin signs in to add them.
export type EmptyNote = "add" | "signIn" | "members" | "plain";

// A board that isn't empty, only empty for this viewer (#1172): every card on
// show is for someone else. `signIn`, a visitor who'd see some of it signed
// in; `kiosk`, a wall screen, which shows a visitor's view whoever is there;
// `others`, nothing on it is for them at all. Null when nothing was withheld.
export type ForOthers = "signIn" | "kiosk" | "others" | null;

export function forOthers(withheld: number, kiosk: boolean, membersSee: boolean): ForOthers {
  // Below none for an admin, who gets the hidden rows too.
  if (withheld <= 0) return null;
  if (kiosk) return "kiosk";
  return membersSee ? "signIn" : "others";
}

export function emptyNote(viewer: Viewing | null, hidden: number, kiosk = false): EmptyNote {
  if (!viewer) return hidden > 0 ? (kiosk ? "members" : "signIn") : "plain";
  return viewer.isAdmin ? "add" : "plain";
}

// Who's looking: an admin, someone else signed in, or a signed-out
// visitor (a kiosk is one).
export type Who = "admin" | "member" | "visitor";

export const whoOf = (viewer: Viewing | null): Who => (!viewer ? "visitor" : viewer.isAdmin ? "admin" : "member");

// Whether a card's own Who sees it (#1235) has them in it: "Admins only"
// reaches an admin, "Members" (#1165) anyone signed in, "Everyone", which a
// card without one is, a visitor too. It only narrows: what's on a card, and
// whether they get it at all, still goes by their permissions, an app's own
// audience and the board's.
//
// The public config (lib/api-auth.ts) leaves out the cards this says aren't
// theirs, so a page made from that has nothing to tell them of one. What reads
// the site's whole config for someone asks it (lib/nav.ts).
export const cardShownTo = (w: { visibility?: CardAudience }, who: Who): boolean =>
  who === "admin" || (w.visibility ?? "public") === "public" || (who === "member" && w.visibility === "members");

// The kinds of card that are the admins' until they're set to more: what's on
// one is a service's, or the site's. Every other kind starts as everyone's, and
// is stored with nothing said of it.
const ADMINS_FIRST: ReadonlySet<string> = new Set(["integration", "sensors", "api", "attention"]);
export const adminsFirst = (type: string): boolean => ADMINS_FIRST.has(type);

// The cards of an integration's own counts and states: its tile, and one of a
// Home Assistant's sensors (#1233).
const TILES = ["integration", "sensors"] as const;
type Tile = InstanceOf<(typeof TILES)[number]>;
export const isTile = <W extends { type: string }>(w: W): w is Extract<W, { type: Tile["type"] }> => (TILES as readonly string[]).includes(w.type);

// Whether this viewer may receive an integration tile or a card of sensors:
// only with counts in their permission set too (#1183), as it has nothing
// else to show them.
export const tileShownTo = (w: Pick<Tile, "visibility">, { who, can }: Access): boolean =>
  who === "admin" || (can.has("counts") && cardShownTo(w, who));
