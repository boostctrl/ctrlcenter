"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  monitoredApps,
  type AppItem,
  type BookmarkItem,
  type Board,
  type Group,
  type Integration,
  type Settings,
  type ThemeEntryConfig,
  type WidgetInstance,
} from "@/lib/schema";
import { resolveThemeGallery, type ThemePack } from "@/lib/theme";
import { isOverview, type Overview } from "@/lib/admin-overview";
import { usePolling } from "../usePolling";
import { useGroups, type GroupMerges, type GroupsState } from "./useGroups";
import { useItems, useThemeGallery, type ItemsState, type ThemeGalleryState } from "./useAdminData";
import { useSettingsDraft, type SettingsDraft } from "./settings/useSettingsDraft";
import type { SaveState } from "./useAutosave";

// What the admin's pages share (#584). The tabbed page held all of this in
// one component and kept its tabs mounted, so an app added on one tab was
// there on the next and an unsaved settings edit survived a look elsewhere
// (#317, #398). With a page per subject the same state lives here, in the
// layout, which stays mounted while the pages under it come and go: the
// apps, bookmarks and groups, the theme gallery, the settings draft with
// its autosaves, and whether two-factor is on.
export type AdminInitial = {
  apps: AppItem[];
  bookmarks: BookmarkItem[];
  settings: Settings;
  widgets: WidgetInstance[];
  boards: Board[];
  groups: Group[];
  integrations: Integration[];
  themes: ThemeEntryConfig[];
  // Only the boolean crosses to the client, never the TOTP secret (#198).
  twoFactorEnabled: boolean;
  // The signed-in admin's own second factor, for the Security page's
  // pointer to the account page (#578): whether it has an authenticator,
  // how many passkeys, and whether an admin requires two-factor of it (#620).
  me?: { twoFactor: boolean; passkeys: number; twoFactorRequired: boolean };
  // What needs attention across the site (#591), as the layout read it: the
  // sidebar's counts are there from the first paint.
  overview?: Overview;
};

export type AdminState = {
  items: ItemsState;
  groupsState: GroupsState;
  themes: ThemeGalleryState;
  // How the gallery's own autosave stands, for the Themes page's heading.
  themesSave: { status: SaveState; error: string | null };
  themePacks: ThemePack[];
  // The settings, widgets, boards and integrations as edited, each saving
  // itself (useSettingsDraft). One draft for every page, as it was one for
  // every Settings section.
  draft: SettingsDraft;
  // The monitored apps, for the alert channels' and maintenance windows'
  // pickers.
  monitored: { id: string; name: string }[];
  twoFactorEnabled: boolean;
  // The signed-in admin's own second factor (#578).
  me: { twoFactor: boolean; passkeys: number; twoFactorRequired: boolean };
  // What needs attention across the site (#591): the Overview page's content
  // and the counts beside the sidebar's items, re-read every minute and on
  // request. Null until the first reading.
  overview: Overview | null;
  refreshOverview: () => void;
  // What the open in-place editor has to say about leaving the page (#585):
  // set by the page that holds one, asked by the frame before a link is
  // followed. See useLeaveGuard.
  leaveGuardRef: RefObject<LeaveGuard | null>;
};

// Asked with the address a link leads to. True lets the link go; false holds
// it, and the guard takes it from there (it saves first, or asks, and then
// goes to the address itself).
export type LeaveGuard = (href: string) => boolean;

// How often the frame re-reads what needs attention.
const OVERVIEW_REFRESH_MS = 60_000;

const AdminContext = createContext<AdminState | null>(null);

export function useAdmin(): AdminState {
  const state = useContext(AdminContext);
  if (!state) throw new Error("useAdmin must be used inside the admin layout");
  return state;
}

// For a page with an in-place editor: have the frame ask `guard` before any
// link out of the page is followed, for as long as the page is mounted.
export function useLeaveGuard(guard: LeaveGuard) {
  const { leaveGuardRef } = useAdmin();
  const latest = useRef(guard);
  useEffect(() => {
    latest.current = guard;
  });
  useEffect(() => {
    const ask: LeaveGuard = (href) => latest.current(href);
    leaveGuardRef.current = ask;
    return () => {
      if (leaveGuardRef.current === ask) leaveGuardRef.current = null;
    };
  }, [leaveGuardRef]);
}

export function AdminProvider({ initial, children }: { initial: AdminInitial; children: ReactNode }) {
  // The groups (#299) and the apps and bookmarks (#317), shared by every
  // page that shows or filters by them.
  const items = useItems(initial.apps, initial.bookmarks);
  // The merges a group save made (#398), for the draft's widget filters.
  const [groupMerges, setGroupMerges] = useState<GroupMerges>({ seq: 0, map: {} });
  const groupsState = useGroups(initial.groups, (moved) => {
    items.setApps(moved.apps);
    items.setBookmarks(moved.bookmarks);
    if (Object.keys(moved.merged).length > 0) {
      setGroupMerges((m) => ({ seq: m.seq + 1, map: moved.merged }));
    }
  });
  // The theme gallery, edited on Themes and offered on Site look and the
  // boards: hidden packs included, since the site default may well be one
  // visitors can't pick themselves.
  const themes = useThemeGallery(initial.themes);
  const themesSave = themes.save;
  const themePacks = useMemo(() => resolveThemeGallery(themes.entries).map((r) => r.pack), [themes.entries]);
  const draft = useSettingsDraft(
    initial.settings,
    initial.widgets,
    initial.boards,
    initial.integrations,
    themePacks,
    groupMerges
  );
  const monitored = useMemo(() => monitoredApps(items.apps).map(({ id, name }) => ({ id, name })), [items.apps]);

  // Whether two-factor authentication is on (#384): Integrations needs it to
  // unlock the actions opt-in (#367). It is changed on the account page
  // (#578), outside this frame, which is read afresh on the way back in.
  const twoFactorEnabled = initial.twoFactorEnabled;
  const me = initial.me ?? { twoFactor: initial.twoFactorEnabled, passkeys: 0, twoFactorRequired: false };

  // What needs attention (#591). A reading that isn't one (a sign-in page,
  // an error) leaves the last good one showing.
  const [overview, setOverview] = useState<Overview | null>(initial.overview ?? null);
  const readOverview = usePolling(
    async (signal) => {
      const res = await fetch("/api/overview", { signal, cache: "no-store" });
      if (!res.ok) return;
      const data: unknown = await res.json().catch(() => null);
      if (isOverview(data)) setOverview(data);
    },
    OVERVIEW_REFRESH_MS,
    { immediate: !initial.overview }
  );
  const refreshOverview = useCallback(() => void readOverview(), [readOverview]);

  const leaveGuardRef = useRef<LeaveGuard | null>(null);

  return (
    <AdminContext.Provider
      value={{
        items,
        groupsState,
        themes,
        themesSave,
        themePacks,
        draft,
        monitored,
        twoFactorEnabled,
        me,
        overview,
        refreshOverview,
        leaveGuardRef,
      }}
    >
      {children}
    </AdminContext.Provider>
  );
}
