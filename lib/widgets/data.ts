// What the home page hands the widgets (#285): one object, built on the
// server by lib/widgets/load.tsx and read by each widget's renderer
// (components/widgets/registry.tsx), in place of a prop per widget. Widget
// content is per instance since 3.0 (#297), keyed by instance id.
import type { ReactNode } from "react";
import type { Group } from "../schema";
import type { SearchConfig } from "../search";
import type { CardForecast, CurrentWeather } from "../weather";
import type { SkyData } from "../sky";
import type { SystemStats } from "../system-stats";
import type { IntegrationTile } from "./integration-tiles";
import type { AppFiguresRead } from "./app-figures";
import type { ApiResult } from "../api-widget";
import type { TodoList } from "../todo";
import type { PublicApp, PublicBookmark, PublicInstance } from "./public";

export type HomeData = {
  apps: PublicApp[];
  bookmarks: PublicBookmark[];
  search: SearchConfig;
  // The groups apps and bookmarks belong to (#299), in display order.
  groups: Group[];
  // Server-computed seeds for the header widgets (admin default tz /
  // location), updated client-side to the visitor's effective prefs after
  // mount.
  initialDate: string;
  initialGreeting: string;
  initialWeather: CurrentWeather | null;
  // What the weather cards show (#1226): null with none on the board.
  initialForecast: CardForecast | null;
  // What the cards for the sky and the days show (#1229): null with none on
  // the board.
  sky: SkyData | null;
  // The server's request instant (ISO), seeding the World Clocks widget so its
  // clocks render with the right time before the client tick takes over.
  initialNow: string;
  weatherEnabled: boolean;
  // Whether the calendar page is theirs to open (#1183), for a card's link.
  calendarPage: boolean;
  statusEnabled: boolean;
  // The checked apps each status card is about, by instance id (#1227): the
  // viewer's own, never one its filter names that they can't see.
  statusApps: Record<string, string[]>;
  // Every widget instance on show by id: each renderer reads its own content
  // here. A visitor gets each cut down to what its renderer reads
  // (lib/widgets/public.ts, #380), never the settings behind it; the admin's
  // are whole.
  instances: Record<string, PublicInstance>;
  // What each is called on both of Customize's sides (lib/widgets/labels.ts):
  // as it's headed ("Upcoming", #1220). The editor said "Calendar", by its
  // type, as Boards & widgets does: two names for one card (#1392).
  names: Record<string, string>;
  // Widgets rendered server-side (calendar, feed, the Media page's cards), by instance id. A missing
  // entry means off or empty, and its layout cell renders nothing.
  nodes: Record<string, ReactNode>;
  // The calendars left out of `nodes` as they hadn't answered yet, and hide
  // when nothing's coming up: what the editor says of one (#1374). The
  // admin's alone.
  unanswered?: string[];
  // System Stats snapshots by instance id; null when collection was skipped
  // (hidden for a guest) or failed.
  systemStats: Record<string, SystemStats | null>;
  // Integration tiles by instance id (#301), built on the server: only the
  // tile's content, never the service's snapshot. Missing = nothing to show.
  integrationTiles: Record<string, IntegrationTile>;
  // What an app's card shows of its integration, by app id (#1231). An app
  // whose figures aren't for this viewer isn't in it.
  appFigures: Record<string, AppFiguresRead>;
  // What's on each to-do list by instance id (#1438), null for one that can't
  // be read, and whether whoever's looking may change it.
  todo: Record<string, { list: TodoList | null; changeable: boolean }>;
  // API widgets' views by instance id (#302): the mapped values only, never
  // the raw response.
  apiViews: Record<string, ApiResult>;
};
