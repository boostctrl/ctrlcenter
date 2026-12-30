// Where a link out of a page goes, in one place, so that no two lists differ.
//
// Where an app, a bookmark or a search of the web opens (#1407): the site's
// (settings.openApps), or the one a visitor chose in Preferences. A kiosk
// keeps to a new tab, whatever is chosen: the wall's own page stays up.
export const OPEN_APPS = ["new-tab", "same-tab"] as const;
export type OpenApps = (typeof OPEN_APPS)[number];
export const OPEN_APPS_NAMES: Record<OpenApps, string> = { "new-tab": "A new tab", "same-tab": "The same tab" };

// What the link itself carries. An app is never told where it was opened
// from, either way.
export type AppLinkProps = { target?: "_blank"; rel: "noreferrer" };
export const appLinkProps = (open: OpenApps): AppLinkProps => (open === "same-tab" ? { rel: "noreferrer" } : { target: "_blank", rel: "noreferrer" });

// Where a story opens (#1431): here, on its page in Reading, or on its own
// site; each person's own choice. Its site always opens in a new tab.
export const OPEN_STORIES = ["here", "site"] as const;
export type OpenStories = (typeof OPEN_STORIES)[number];
export const OPEN_STORIES_NAMES: Record<OpenStories, string> = { here: "Here", site: "On their sites" };

// A story, by its site's address ("" when its feed gives none) and its page
// here, on a list that can lead to one (lib/story.ts's storyPage).
export type StoryPlaces = { url: string; page?: string };
export type StoryPlace = { page: string } | ({ site: string } & AppLinkProps);

// Where a story's link goes, or null for one with nowhere to go. One whose
// page is all there is opens there, whatever is chosen. On a kiosk nothing
// takes the wall's own page away, as with the apps.
export function storyPlace({ url, page }: StoryPlaces, open: OpenStories, onWall = false): StoryPlace | null {
  if (page && !onWall && (open === "here" || !url)) return { page };
  return url ? { site: url, ...appLinkProps("new-tab") } : null;
}

// Opens an address as a press on such a link does, for what has no link of
// its own to press: a result the search's Enter goes to.
export function openApp(href: string, open: OpenApps): void {
  if (open === "new-tab") window.open(href, "_blank", "noopener,noreferrer");
  else Object.assign(document.createElement("a"), { href, ...appLinkProps(open) }).click();
}
