"use client";

// The per-type widget editors (#285, #297), beside the widget registry
// (lib/widgets/defs.ts): what one instance of a content widget shows. Each is
// hosted by the widget's in-place editor on Admin → Boards & widgets (#588)
// and by the panel beside a board (#303). The site settings some widgets read
// live elsewhere: the search engine and bangs in the Search widget's editor,
// the weather's place and units on General. Widgets without settings
// (greeting, favorites, …) have no entry.
import type { ComponentType } from "react";
import type { WidgetType } from "@/lib/layout";
import type { ResolvedSets } from "@/lib/permissions";
import type { AppItem, Group, InstanceOf, MediaSource } from "@/lib/schema";
import type { FeedHealth } from "@/lib/feed";
import type { TileChoice } from "@/lib/services/ids";
import type { InstancePatch } from "../instancePatch";
import CalendarSettings from "./CalendarSettings";
import FeedSettings from "./FeedSettings";
import NotesSettings from "./NotesSettings";
import TodoSettings from "./TodoSettings";
import CountdownSettings from "./CountdownSettings";
import { ClockSettings, HeaderCardSettings } from "./ClockSettings";
import WorldClocksSettings from "./WorldClocksSettings";
import SystemStatsSettings from "./SystemStatsSettings";
import AppsSettings from "./AppsSettings";
import BookmarksSettings from "./BookmarksSettings";
import IntegrationTileSettings from "./IntegrationTileSettings";
import SensorsSettings from "./SensorsSettings";
import ApiSettings from "./ApiSettings";
import EmbedSettings from "./EmbedSettings";
import WeatherCardSettings from "./WeatherCardSettings";
import SkySettings from "./SkySettings";
import StatusCardSettings from "./StatusCardSettings";
import AttentionSettings from "./AttentionSettings";

export type CheckedApp = Pick<AppItem, "id" | "name" | "group" | "tags">;

export type InstanceEditorProps<T extends WidgetType> = {
  w: InstanceOf<T>;
  // What the admin calls this instance, for row labels.
  label: string;
  onChange: (patch: InstancePatch<InstanceOf<T>>) => void;
  // Fetch health for the RSS feeds' URLs (read by the feed editor only).
  feedHealth?: Record<string, FeedHealth> | null;
  // The groups and app tags, for the apps and bookmarks filters (#299).
  groups: Group[];
  tags: string[];
  // The apps with status checks, for a status card to pick from (#1227).
  apps?: CheckedApp[];
  // The apps with a tile (#775), for an Applications card to say it would
  // show none.
  tiles?: Pick<AppItem, "group" | "tags" | "private">[];
  // Whether the site's status checks are on: a status card shows nothing
  // while they're off.
  checksOn?: boolean;
  // Whether a country is chosen for the site's public holidays (#1229).
  holidaysOn?: boolean;
  // Whether a place is chosen for the site's weather and its sun (#1261).
  placeOn?: boolean;
  // Whether the Media page is on, for a calendar's episodes and films.
  mediaOn?: boolean;
  // The kinds of integration that feed it.
  mediaFrom?: MediaSource[];
  // The integrations, for the integration tiles (#301).
  integrations: TileChoice[];
  // The boards showing it, by name, for a Who sees it to say it changes on
  // each (#1181: setting a tile to Members from Kitchen quietly took it from
  // visitors on Everything).
  boards?: string[];
  // What everyone, members and each group see (#1183), for a tile's words.
  permissions?: ResolvedSets | null;
};

// "It's on Home and Everything: who sees it changes on both", when a
// widget is on more than one board, or nothing.
export function onEachBoard(boards: string[] | undefined): string {
  if (!boards || boards.length < 2) return "";
  const list = `${boards.slice(0, -1).join(", ")} and ${boards.at(-1)}`;
  return ` It's on ${list}: who sees it changes on ${boards.length === 2 ? "both" : "all of them"}.`;
}

export type InstanceGroup = {
  type: WidgetType;
  title: string;
  intro: string;
  // Typed loosely here; each editor is typed to its own instance.
  Editor: ComponentType<InstanceEditorProps<never>>;
};

const group = <T extends WidgetType>(
  g: Omit<InstanceGroup, "Editor"> & { type: T; Editor: ComponentType<InstanceEditorProps<T>> }
): InstanceGroup => g as unknown as InstanceGroup;

export const INSTANCE_GROUPS: InstanceGroup[] = [
  group({
    type: "apps",
    title: "Applications",
    intro:
      "Grids of your apps. Each one can show a single group or tag, and leave out (or show only) the private apps — two of them make separate Media and Infra cards.",
    Editor: AppsSettings,
  }),
  group({
    type: "bookmarks",
    title: "Bookmarks",
    intro: "Your bookmarks under their groups: every group, or just one per card.",
    Editor: BookmarksSettings,
  }),
  group({
    type: "headerCard",
    title: "Header card",
    intro: "The weather now, the date and the clock, and a line on how your apps are.",
    Editor: HeaderCardSettings,
  }),
  group({
    type: "clock",
    title: "Clocks",
    intro: "The date and the time, on a card of their own.",
    Editor: ClockSettings,
  }),
  group({
    type: "calendar",
    title: "Calendars",
    intro:
      "Upcoming events from a published iCal (.ics) URL, or a private CalDAV/WebDAV calendar (e.g. a Nextcloud DAV URL) with credentials.",
    Editor: CalendarSettings,
  }),
  group({
    type: "feed",
    title: "RSS feeds",
    intro:
      "The latest entries from one or more RSS, Atom, or JSON feeds, merged newest-first. Fetched server-side and cached for a few minutes.",
    Editor: FeedSettings,
  }),
  group({
    type: "integration",
    title: "Integration tiles",
    intro:
      "A service from Admin → Integrations as a tile on a board. Only admins get it unless you set it to Members or Everyone, and each sees it at their level: an admin all of it, anyone signed in a little less, a visitor counts and states. Its editor says what that comes to for the one you pick.",
    Editor: IntegrationTileSettings,
  }),
  group({
    type: "sensors",
    title: "Home Assistant sensors",
    intro: "What the sensors, doors, locks and other entities you pick from your Home Assistant say just now. It only reads them: nothing on the card can switch or open anything.",
    Editor: SensorsSettings,
  }),
  group({
    type: "api",
    title: "API widgets",
    intro:
      "Any JSON endpoint as a number, a gauge, rows or a list: point it at a URL, pick fields with JSONPath, and check them with Test. Fetched on the server; only the values you pick reach the page.",
    Editor: ApiSettings,
  }),
  group({
    type: "embed",
    title: "Embedded pages",
    intro: "Another page in a frame on the board: a graph, a map, a page of your wiki. It does only what you allow it to, and a page can refuse to be shown.",
    Editor: EmbedSettings,
  }),
  group({
    type: "weather",
    title: "Weather cards",
    intro: "The weather now, with the next hours or days under it if you like. It opens the weather page.",
    Editor: WeatherCardSettings,
  }),
  group({
    type: "sky",
    title: "Sun, moon & holidays",
    intro: "Sunrise and sunset, the moon, and the next public holidays. It needs no calendar.",
    Editor: SkySettings,
  }),
  group({
    type: "status",
    title: "Status cards",
    intro: "Whether your apps are up: a line that says what’s down, or a list of them with their uptime. Each card can be about one group or tag, or the apps you pick.",
    Editor: StatusCardSettings,
  }),
  group({
    type: "attention",
    title: "Needs a look",
    intro: "What’s down or worth a look across your apps and integrations, the worst first, or a line that says nothing is.",
    Editor: AttentionSettings,
  }),
  group({
    type: "notes",
    title: "Notes",
    intro: "Free-form note cards, written in markdown.",
    Editor: NotesSettings,
  }),
  group({
    type: "todo",
    title: "To-do lists",
    intro: "A list to share, for the shopping or the chores. It’s filled in on the board, by anyone signed in who sees it.",
    Editor: TodoSettings,
  }),
  group({
    type: "countdown",
    title: "Countdowns",
    intro: "Labeled dates shown as “in N days” rows — renewals, birthdays, deadlines.",
    Editor: CountdownSettings,
  }),
  group({
    type: "worldClocks",
    title: "World clocks",
    intro: "Live clocks for the time zones you follow.",
    Editor: WorldClocksSettings,
  }),
  group({
    type: "systemStats",
    title: "System stats",
    intro:
      "CPU, memory and disk usage of whatever runs the app. The card says whether it's measuring this container or the host machine.",
    Editor: SystemStatsSettings,
  }),
];
