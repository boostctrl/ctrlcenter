"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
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
import { useGroups, type GroupMerges, type GroupsState } from "./useGroups";
import { useItems, useThemeGallery, type ItemsState, type ThemeGalleryState } from "./useAdminData";
import { useSettingsDraft, type SettingsDraft } from "./settings/useSettingsDraft";
import { useAutosave, type SaveState } from "./useAutosave";
import { saveThemes } from "./settingsApi";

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
  changeTwoFactor: (enabled: boolean) => void;
  // What the open in-place editor has to say about leaving the page (#585):
  // set by the page that holds one, asked by the frame before a link is
  // followed. See useLeaveGuard.
  leaveGuardRef: RefObject<LeaveGuard | null>;
};

// Asked with the address a link leads to. True lets the link go; false holds
// it, and the guard takes it from there (it saves first, or asks, and then
// goes to the address itself).
export type LeaveGuard = (href: string) => boolean;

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
  // Saved from here, not from the Themes page: a save that failed is still
  // on show, and still retried by the next edit, after a look at another page.
  const themesSave = useAutosave(themes.entries, saveThemes);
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

  // Whether two-factor authentication is on, kept live here (#384): the
  // Security page changes it and Integrations needs it to unlock the
  // actions opt-in (#367) without a reload.
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(initial.twoFactorEnabled);
  function changeTwoFactor(enabled: boolean) {
    setTwoFactorEnabled(enabled);
    if (enabled) return;
    // Turning it off turned every integration's actions off on the server;
    // clear them in the draft too, or its next save would send them back on,
    // asking to confirm the password for a rename, and re-arming them if the
    // factor comes back this session. Turning actions off needs no step-up
    // (app/api/integrations), so the save this sets off goes straight out.
    for (const i of draft.integrations) {
      if (i.allowActions) draft.updateIntegration(i.id, { allowActions: false });
    }
  }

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
        changeTwoFactor,
        leaveGuardRef,
      }}
    >
      {children}
    </AdminContext.Provider>
  );
}
