// What of the site's config is a viewer's (#423, #1235, #1193): the apps,
// bookmarks, boards and cards they get, and what the Media page is to them.
// Every page is made from this (lib/api-auth.ts), and what going back to an
// earlier version of the config would show more people is worked out from it
// (lib/config/more-seen.ts).
import { withoutWidgets } from "./layout";
import { mediaCardAudiences, mediaForViewer } from "./media-access";
import { boardsWithCards } from "./nav";
import type { Access } from "./permissions";
import type { Config } from "./schema";
import { cardShownTo, visibleTo, type Viewing } from "./visibility";

type Site = Pick<Config, "apps" | "bookmarks" | "boards" | "widgets" | "integrations"> & { settings: Pick<Config["settings"], "media"> };

export function theirsOf(site: Site, viewer: Viewing | null, access: Access, emptyBoards = false) {
  const isAdmin = viewer?.isAdmin === true;
  // The cards that are for this viewer (#1235). Another's isn't here at all,
  // nor is its place on a board, so no page can say there is one.
  const widgets = isAdmin ? site.widgets : site.widgets.filter((w) => cardShownTo(w, access.who));
  const others = new Set(site.widgets.filter((w) => !widgets.includes(w)).map((w) => w.id));
  const boards = others.size === 0 ? site.boards : site.boards.map((b) => ({ ...b, layout: withoutWidgets(b.layout, others) }));
  return {
    apps: visibleTo(site.apps, viewer),
    bookmarks: visibleTo(site.bookmarks, viewer),
    widgets,
    // One with nothing on it yet is only its editors' (#1193).
    boards: isAdmin || emptyBoards ? boards : boardsWithCards(boards, widgets, viewer),
    // The Media page (#840): whether it's this viewer's to open, and never
    // what feeds it.
    media: mediaForViewer(site.settings.media, access, site.integrations),
    // Who its cards on a board are for (#1202), for the server to say which
    // rows a viewer gets; never sent to a page.
    mediaCards: mediaCardAudiences(site.settings.media, site.integrations),
  };
}
