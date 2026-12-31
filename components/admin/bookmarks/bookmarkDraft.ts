import type { Audience, BookmarkItem, Group } from "@/lib/schema";
import { groupName } from "@/lib/groups";
import { withHttpScheme } from "@/lib/urls";
import { NEW_ITEM_VISIBILITY, storedAudience, visibilityOf } from "../editor/visibility";
import { webAddressProblem } from "../apps/appDraft";

// A bookmark as its in-place editor holds it (#585), and how that becomes
// what is stored.
export type BookmarkDraft = {
  name: string;
  // The group's name (#299): an existing group, or a new one to create.
  groupName: string;
  url: string;
  icon: string;
  // Whether its icon was chosen by hand, as an app's (#1370).
  iconChosen: boolean;
  private: boolean;
  // Who else sees it while private (#423); null for admins only.
  audience: Audience | null;
  // "Admins and the people you choose" is picked, whether or not anyone is.
  some: boolean;
};

export const blankBookmark = (group = ""): BookmarkDraft => ({
  name: "",
  groupName: group,
  url: "",
  icon: "",
  iconChosen: false,
  // Every signed-in account, to start (#720).
  ...NEW_ITEM_VISIBILITY,
});

export function draftOfBookmark(b: BookmarkItem, groups: Group[]): BookmarkDraft {
  return {
    name: b.name,
    groupName: b.group ? groupName(groups, b.group) : "",
    url: b.url,
    icon: b.icon,
    iconChosen: true,
    ...visibilityOf(b),
  };
}

export function bookmarkPayload(d: BookmarkDraft) {
  return {
    name: d.name.trim(),
    groupName: d.groupName.trim(),
    url: withHttpScheme(d.url),
    icon: d.icon.trim(),
    private: d.private,
    // Only a private bookmark has an audience; null clears a stored one.
    audience: storedAudience(d),
  };
}

// Why the draft can't be stored as it is, or null.
export function validateBookmark(d: BookmarkDraft): string | null {
  if (!d.name.trim()) return "It needs a name.";
  if (!d.groupName.trim()) return "It needs a group.";
  return webAddressProblem(d.url);
}
