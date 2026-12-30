// A story's own page (#1430), by its feed card and its id there
// (lib/story.ts's storyId). Apart from it, for a link drawn in the browser.
export const storyHref = (card: string, story: string): string => `/reading/${encodeURIComponent(card)}/${encodeURIComponent(story)}`;
