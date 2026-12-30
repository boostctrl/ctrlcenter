// Each kind of card a board can hold, as an admin's search finds it (#1256):
// "status card" found nothing. It leads to what the Help says of that card.
import type { JumpTarget } from "./admin-search";
import { helpHref } from "./help-topics";
import type { WidgetType } from "./layout";
import { WIDGET_DEFS } from "./widgets/defs";

const MEDIA = "media plex jellyfin emby posters";

// The Help's part on a kind of card: its topic, and its heading's anchor
// where it has one of its own. And what else people call the card.
const HELP: Record<WidgetType, { topic: string; section?: string; words?: string }> = {
  greeting: { topic: "boards", section: "greeting-card", words: "good morning welcome" },
  headerCard: { topic: "boards", section: "header-card-and-clock" },
  clock: { topic: "boards", section: "header-card-and-clock", words: "time date" },
  weather: { topic: "boards", section: "weather-card", words: "forecast" },
  sky: { topic: "boards", section: "sun-moon-and-holidays-card", words: "sunrise sunset holiday" },
  status: { topic: "boards", section: "status-card", words: "uptime outages" },
  attention: { topic: "boards", section: "needs-a-look-card", words: "problems alerts wrong down warnings attention" },
  calendar: { topic: "calendar-feeds", words: "month agenda upcoming events" },
  notes: { topic: "boards", section: "notes-card" },
  todo: { topic: "boards", section: "to-do-list-card", words: "todo shopping groceries chores tasks checklist" },
  feed: { topic: "boards", section: "rss-feed-card", words: "news headlines" },
  countdown: { topic: "boards", section: "countdown-card" },
  worldClocks: { topic: "boards", section: "world-clocks-card", words: "time zones" },
  systemStats: { topic: "boards", section: "system-stats-card", words: "cpu memory disk load average temperature network uptime" },
  integration: { topic: "boards", section: "integration-tiles", words: "service" },
  sensors: { topic: "boards", section: "home-assistant-sensors-card", words: "hass entities temperature humidity doors locks motion" },
  api: { topic: "boards", section: "api-widgets" },
  embed: { topic: "boards", section: "embedded-page-card", words: "embed iframe frame website grafana dashboard panel camera" },
  mediaAdded: { topic: "boards", section: "the-media-page-s-cards", words: `${MEDIA} recently new` },
  mediaEpisodes: { topic: "boards", section: "the-media-page-s-cards", words: `${MEDIA} sonarr shows` },
  mediaFilms: { topic: "boards", section: "the-media-page-s-cards", words: `${MEDIA} radarr movies` },
  favorites: { topic: "favorites", words: "favourites pinned" },
  apps: { topic: "boards", section: "applications-card", words: "apps tiles" },
  bookmarks: { topic: "boards", section: "bookmarks-card", words: "links" },
};

export const CARD_TARGETS: JumpTarget[] = WIDGET_DEFS.map(({ id, label }): JumpTarget => {
  const { topic, section, words } = HELP[id];
  return {
    id: `card:${id}`,
    label: / card$/.test(label) ? label : `${label} card`,
    where: "Help",
    href: helpHref(topic, section),
    words: `cards widgets ${words ?? ""}`.trim(),
    kind: "card",
  };
});
