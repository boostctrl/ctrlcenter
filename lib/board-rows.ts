import type { LayoutWidget } from "./layout";
import { whyBlank } from "./blank-cards";
import { appMatches, statusMatches } from "./groups";
import { boardApps, monitoredApps, type AppItem, type BookmarkItem, type Config, type WidgetInstance } from "./schema";
import { NO_MEDIA_CARDS, isMediaCard, mediaCardShownTo, type MediaCardAudiences } from "./media-access";
import type { Access } from "./permissions";
import { hasOwnAudience, isTile, levelShownTo, tileShownTo } from "./visibility";

// The rows of a board this viewer gets. An admin sees every row, the hidden
// ones included (the editor shows them dimmed). Anyone else sees the rows on
// show, less the ones with nothing for them: an apps widget showing only
// private apps when none of the viewer's apps is private (#299) — a
// visitor's never are, a member's are the ones shared with them (#451) —
// an integration tile not set for them (#301: "Everyone", or for a member
// "Members" too, #1165), an API widget that isn't public (#302), and a
// card of the Media page's while that isn't theirs (#1202: `media`). `apps` is the list already filtered for the viewer
// (readPublicConfig), so the test is on what they may see, not on the flag.
export function rowsFor(
  resolved: readonly LayoutWidget[],
  instances: Config["widgets"],
  apps: readonly { private: boolean }[],
  access: Access,
  media: MediaCardAudiences = NO_MEDIA_CARDS
): LayoutWidget[] {
  if (access.who === "admin") return [...resolved];
  const anyPrivate = apps.some((a) => a.private);
  const withheld = new Set(
    instances
      .filter((w) => (w.type === "apps" && w.filter.private === "only" && !anyPrivate) || setForOthers(w, access, media))
      .map((w) => w.id)
  );
  return resolved.filter((w) => !w.hidden && !withheld.has(w.id));
}

// Whether a card of what this viewer may see has any of it: a group whose apps
// are all private has none for a visitor, whose page then leaves the card out.
// `apps` and `bookmarks` are the lists already filtered for them. Any other
// card counts as having something.
export function hasSomeOf(w: Config["widgets"][number], apps: readonly AppItem[], bookmarks: readonly Pick<BookmarkItem, "group">[]): boolean {
  if (w.type === "apps") return apps.some((a) => appMatches(a, w.filter));
  if (w.type === "status") return monitoredApps([...apps]).some((a) => statusMatches(a, w.filter));
  if (w.type === "bookmarks") return bookmarks.some((b) => !w.filter.group || b.group === w.filter.group);
  return true;
}

// Whether a card has nothing in it for anyone, by what it's set to (#1343):
// one whose calendar or feed has nothing on today isn't blank, nor is a
// calendar with no address that's set to show the holidays, say.
export function isBlank(w: WidgetInstance, apps: readonly AppItem[], bookmarks: readonly Pick<BookmarkItem, "group">[]): boolean {
  if (w.type === "calendar" && w.sources.length > 0) return false;
  return whyBlank(w) !== null || !hasSomeOf(w, w.type === "status" ? apps : boardApps([...apps]), bookmarks);
}

// The cards with something on them and none of it this viewer's (#1330): an
// apps card whose apps are all for members, say, on a wall screen. `theirs`
// is what's left of `all` for them.
type Items = { apps: readonly AppItem[]; bookmarks: readonly Pick<BookmarkItem, "group">[] };
export function emptiedFor(instances: Config["widgets"], all: Items, theirs: Items): string[] {
  return instances.filter((w) => hasSomeOf(w, all.apps, all.bookmarks) && !hasSomeOf(w, theirs.apps, theirs.bookmarks)).map((w) => w.id);
}

// A card set for someone other than this viewer, whatever else they see:
// an integration tile or a card of sensors not set for them, an API widget that isn't public, a
// Needs a look card that isn't for them, a card of the Media page's that isn't.
export function setForOthers(w: Config["widgets"][number], access: Access, media: MediaCardAudiences): boolean {
  if (access.who === "admin") return false;
  return (isTile(w) && !tileShownTo(w, access)) || (hasOwnAudience(w) && !levelShownTo(w.visibility, access.who)) || (isMediaCard(w.type) && !mediaCardShownTo(media[w.type], access));
}

// Whether a board has cards on show and every one is for someone else
// (#1172): the navigation leaves it out of this viewer's menu, where it
// would open on nothing for them.
export function onlyForOthers(
  resolved: readonly LayoutWidget[],
  instances: readonly Config["widgets"][number][],
  access: Access,
  media: MediaCardAudiences = NO_MEDIA_CARDS
): boolean {
  const shown = resolved.filter((w) => !w.hidden);
  const byId = new Map(instances.map((w) => [w.id, w]));
  return (
    shown.length > 0 &&
    shown.every((w) => {
      const instance = byId.get(w.id);
      return instance !== undefined && setForOthers(instance, access, media);
    })
  );
}
