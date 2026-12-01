import type { ReactNode } from "react";
import { GettingAround, Search, Favorites, YourSettings, Pages, YourAccount, Privacy } from "./using";
import { AdminPortal, Apps, Boards, SearchEngine, CalendarFeeds, Themes } from "./admin-content";
import { Checks, Integrations, Alerts, InboundWebhooks, Announcements, Badges } from "./admin-monitoring";
import { Accounts, Security, Backup, Upgrading } from "./admin-system";

// Each topic's words, by its id in lib/help-topics.ts. Plain functions
// returning the topic's tree, so its parts can be read off it (partsOf) as
// well as rendered.
export const TOPIC_BODIES: Record<string, () => ReactNode> = {
  "getting-around": GettingAround,
  "search": Search,
  "favorites": Favorites,
  "settings": YourSettings,
  "pages": Pages,
  "your-account": YourAccount,
  "privacy": Privacy,
  "admin-portal": AdminPortal,
  "apps": Apps,
  "boards": Boards,
  "search-engine": SearchEngine,
  "calendar-feeds": CalendarFeeds,
  "themes": Themes,
  "checks": Checks,
  "integrations": Integrations,
  "alerts": Alerts,
  "inbound-webhooks": InboundWebhooks,
  "announcements": Announcements,
  "badges": Badges,
  "accounts": Accounts,
  "security": Security,
  "backup": Backup,
  "upgrading": Upgrading,
};
