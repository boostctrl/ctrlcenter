// Who sees an app or bookmark, as its editor and a bulk change hold it
// (#423), and the four levels it is chosen from (#720). Plain functions,
// tested without a browser.
import { andList } from "@/lib/format";
import { MEMBERS, type Audience } from "@/lib/schema";

// `audience` keeps the people ticked for "Admins and the people you choose"
// while another level is picked, so picking it again brings them back; `some`
// is that level picked, whether or not anyone is ticked.
export type Visibility = { private: boolean; audience: Audience | null; some: boolean };

export type VisibilityLevel = "everyone" | "members" | "some" | "admins";

export const audienceSize = (a: Audience | null | undefined) => (a?.users?.length ?? 0) + (a?.groups?.length ?? 0);

export function visibilityLevel(v: Visibility): VisibilityLevel {
  if (!v.private) return "everyone";
  if (v.some) return "some";
  return v.audience?.members ? "members" : "admins";
}

// What a new app or bookmark starts at: every signed-in account (#720).
export const NEW_ITEM_VISIBILITY: Visibility = { private: true, audience: MEMBERS, some: false };

// A stored item's, for its editor. One for members is that, whoever else it
// also names.
export function visibilityOf(item: { private: boolean; audience?: Audience | null }): Visibility {
  const audience = item.audience ?? null;
  return { private: item.private, audience, some: item.private && !audience?.members && audienceSize(audience) > 0 };
}

const people = (a: Audience | null): Audience | null => {
  if (!a) return null;
  const { members: _members, ...rest } = a;
  void _members;
  return audienceSize(rest) > 0 ? rest : null;
};

// The level picked.
export function withLevel(v: Visibility, level: VisibilityLevel): Visibility {
  const chosen = people(v.audience);
  if (level === "members") return { private: true, audience: { ...chosen, ...MEMBERS }, some: false };
  return { private: level !== "everyone", audience: chosen, some: level === "some" };
}

// The audience stored with it: for members, or the people chosen; none for
// everyone or admins alone (null clears a stored one).
export function storedAudience(v: Visibility): Audience | null {
  switch (visibilityLevel(v)) {
    case "members":
      return MEMBERS;
    case "some":
      return people(v.audience);
    default:
      return null;
  }
}

// What a list's filter finds: the ones whose words hold what's typed, and
// those it's who sees (#1101): "everyone", "members", "admins" or "admins
// only". The whole word, as "admin" looks for phpMyAdmin, not for every app
// only admins see; but half of one will do while it's in no name, so the
// list isn't empty on the way to "members".
export function finds<T extends { private: boolean; audience?: Audience | null }>(items: readonly T[], query: string, words: (item: T) => readonly string[]): (item: T) => boolean {
  const q = query.trim().toLowerCase();
  if (!q) return () => true;
  const named = (item: T) => words(item).some((w) => w.toLowerCase().includes(q));
  const half = q.length > 2 && !items.some(named);
  return (item) => {
    const who = visibilitySummary(visibilityOf(item)).toLowerCase();
    return named(item) || q === who || q === who.split(" ")[0] || (half && who.startsWith(q));
  };
}

// "Everyone", "Members", "Admins only" or "Admins and 3 more".
export function visibilitySummary(v: Visibility): string {
  const level = visibilityLevel(v);
  if (level === "everyone") return "Everyone";
  if (level === "members") return "Members";
  const n = level === "some" ? audienceSize(v.audience) : 0;
  return n === 0 ? "Admins only" : `Admins and ${n} more`;
}

// The same with the people chosen by name, where two choices are compared
// (#1529).
export function visibilityNames(v: Visibility): string {
  if (visibilityLevel(v) !== "some") return visibilitySummary(v);
  return andList(["Admins", ...(v.audience?.users ?? []), ...(v.audience?.groups ?? []).map((g) => `the group ${g}`)]);
}
