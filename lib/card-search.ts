// Each kind of card a board can hold, as an admin's search finds it (#1256):
// "status card" found nothing. It leads to what the Help says of that card,
// and to Boards & widgets, where cards are added, for one it has no part on.
import { adminPage } from "./admin-nav";
import type { JumpTarget } from "./admin-search";
import { helpHref } from "./help-topics";
import type { WidgetType } from "./layout";
import { WIDGET_DEFS } from "./widgets/defs";

// The Help's part on a kind of card: its topic, and its heading's anchor.
const HELP: Partial<Record<WidgetType, [topic: string, section?: string]>> = {
  headerCard: ["boards", "header-card-and-clock"],
  clock: ["boards", "header-card-and-clock"],
  weather: ["boards", "weather-card"],
  sky: ["boards", "sun-moon-and-holidays-card"],
  status: ["boards", "status-card"],
  calendar: ["calendar-feeds"],
  notes: ["boards", "notes-card"],
  feed: ["boards", "rss-feed-card"],
  countdown: ["boards", "countdown-card"],
  worldClocks: ["boards", "world-clocks-card"],
  systemStats: ["boards", "system-stats-card"],
  integration: ["boards", "integration-tiles"],
  api: ["boards", "api-widgets"],
  mediaAdded: ["boards", "the-media-page-s-cards"],
  mediaEpisodes: ["boards", "the-media-page-s-cards"],
  mediaFilms: ["boards", "the-media-page-s-cards"],
  favorites: ["favorites"],
};

export const CARD_TARGETS: JumpTarget[] = WIDGET_DEFS.map(({ id, label }): JumpTarget => {
  const [topic, section] = HELP[id] ?? [];
  return {
    id: `card:${id}`,
    label: / card$/.test(label) ? label : `${label} card`,
    where: topic ? "Help" : adminPage("boards").label,
    href: topic ? helpHref(topic, section) : adminPage("boards").href,
    words: "cards widgets",
    kind: "card",
  };
});
