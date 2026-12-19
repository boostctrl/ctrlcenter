"use client";

// The per-type widget editors (#285, #297), beside the widget registry
// (lib/widgets/defs.ts): what one instance of a content widget shows. Each is
// hosted by the widget's in-place editor on Admin → Boards & widgets (#588)
// and by the panel beside a board (#303). The site settings some widgets read
// live elsewhere: the search engine and bangs in the Search widget's editor,
// the weather location on General. Widgets without settings (greeting,
// favorites, …) have no entry.
import type { ComponentType } from "react";
import type { WidgetType } from "@/lib/layout";
import type { Group, InstanceOf } from "@/lib/schema";
import type { FeedHealth } from "@/lib/feed";
import type { TileChoice } from "@/lib/services/ids";
import type { InstancePatch } from "../instancePatch";
import CalendarSettings from "./CalendarSettings";
import FeedSettings from "./FeedSettings";
import NotesSettings from "./NotesSettings";
import CountdownSettings from "./CountdownSettings";
import WorldClocksSettings from "./WorldClocksSettings";
import SystemStatsSettings from "./SystemStatsSettings";
import AppsSettings from "./AppsSettings";
import BookmarksSettings from "./BookmarksSettings";
import IntegrationTileSettings from "./IntegrationTileSettings";
import ApiSettings from "./ApiSettings";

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
  // The integrations, for the integration tiles (#301).
  integrations: TileChoice[];
  // The boards showing it, by name, for a Who sees it to say it changes on
  // each (#1181: setting a tile to Members from Kitchen quietly took it from
  // visitors on Everything).
  boards?: string[];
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
      "A service from Admin → Integrations as a tile on a board. Only admins get it unless you set it to Members or Everyone, and each sees it at their level: an admin all of it, anyone signed in counts and states with a few safe details (what Plex, Jellyfin or Tautulli plays), a visitor counts and states.",
    Editor: IntegrationTileSettings,
  }),
  group({
    type: "api",
    title: "API widgets",
    intro:
      "Any JSON endpoint as a number, a gauge, rows or a list: point it at a URL, pick fields with JSONPath, and check them with Test. Fetched on the server; only the values you pick reach the page.",
    Editor: ApiSettings,
  }),
  group({
    type: "notes",
    title: "Notes",
    intro: "Free-form note cards, written in markdown.",
    Editor: NotesSettings,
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
