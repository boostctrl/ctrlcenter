"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useRouter } from "next/navigation";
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
import { withMediaWho, type ResolvedSets } from "@/lib/permissions";
import { useShowSiteLook } from "../PrefsProvider";
import { siteLookOf } from "../prefs/siteLook";
import { siteBarOf, type SiteBarSettings } from "../site-bar/stored";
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
  // Whether this admin may run dashboard actions: their own second factor
  // (#1089). Only the boolean crosses to the client, never a secret (#198).
  twoFactorEnabled: boolean;
  // The signed-in admin's own second factor, for the Security page's
  // pointer to the account page (#578): whether it has an authenticator,
  // how many passkeys, and whether an admin requires two-factor of it (#620).
  me?: { twoFactor: boolean; passkeys: number; twoFactorRequired: boolean };
  // What needs attention across the site (#591), as the layout read it: the
  // sidebar's counts are there from the first paint.
  overview?: Overview;
  // What each permission set gives (#1183), for the Media page's card.
  permissions?: ResolvedSets;
  // The accounts' groups, by name, for the search.
  accountGroups?: string[];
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
  // The monitored apps, for the alert channels' pickers.
  monitored: { id: string; name: string }[];
  twoFactorEnabled: boolean;
  // The signed-in admin's own second factor (#578).
  me: { twoFactor: boolean; passkeys: number; twoFactorRequired: boolean };
  // What needs attention across the site (#591): the Overview page's content
  // and the counts beside the sidebar's items, re-read every minute and on
  // request. Null until the first reading.
  overview: Overview | null;
  refreshOverview: () => void;
  // The site bar as it's stored, for the one over these pages (#1269).
  siteBar: SiteBarSettings;
  // What each permission set gives (#1183): with the sets just stored, which
  // the Media page's own setting goes by, and as Accounts & groups last read
  // them, a group removed there gone from them.
  permissions: ResolvedSets | null;
  adoptPermissions: (sets: ResolvedSets) => void;
  readPermissions: (sets: ResolvedSets) => void;
  // The accounts' groups, as Accounts & groups last read them.
  accountGroups: string[];
  readAccountGroups: (groups: string[]) => void;
  // What the open in-place editor has to say about leaving the page (#585):
  // set by the page that holds one, asked by the frame before a link is
  // followed. See useLeaveGuard.
  leaveGuardRef: RefObject<LeaveGuard | null>;
  // Back into Admin, until what's stored has been read again.
  rereading: boolean;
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

// Go to an address from code, as a link to it would: past the open editor's
// leave guard, which saves or asks first.
export function useFollow(): (href: string) => void {
  const router = useRouter();
  const { leaveGuardRef } = useAdmin();
  return (href) => {
    if (leaveGuardRef.current?.(href) ?? true) router.push(href);
  };
}

// Each copy of what the layout read that has been on the page. Back into Admin
// brings one of them again, out of Next's history and without a word to the
// server: every form had the values from before the last edits, the page went
// back to the look from then, and an edit to a theme stored the old gallery
// over the new one (#937).
const shown = new WeakSet<AdminInitial>();

export function AdminProvider({ initial, children }: { initial: AdminInitial; children: ReactNode }) {
  const router = useRouter();
  const [old] = useState(() => (shown.has(initial) ? initial : null));
  // One that's been shown holds the page's place, and its scroll, until the
  // server's answer takes over. Nothing on it can be changed meanwhile.
  const rereading = initial === old;
  useEffect(() => {
    shown.add(initial);
    if (rereading) router.refresh();
  }, [initial, rereading, router]);
  return (
    <AdminData key={rereading ? "old" : "read"} initial={initial} rereading={rereading}>
      {children}
    </AdminData>
  );
}

function AdminData({ initial, rereading, children }: { initial: AdminInitial; rereading: boolean; children: ReactNode }) {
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
  const showSiteLook = useShowSiteLook();
  // As the layout read it, until it's changed here or read again.
  const [bar, setBar] = useState({ of: initial.settings, siteBar: siteBarOf(initial.settings) });
  if (bar.of !== initial.settings) setBar({ of: initial.settings, siteBar: siteBarOf(initial.settings) });
  const themes = useThemeGallery(initial.themes);
  const themesSave = themes.save;
  const themePacks = useMemo(() => resolveThemeGallery(themes.entries).map((r) => r.pack), [themes.entries]);
  const draft = useSettingsDraft(
    initial.settings,
    initial.widgets,
    initial.boards,
    initial.integrations,
    themePacks,
    groupMerges,
    // This page wears the site's look too, and so does the one gone to next:
    // both kept the old one until they were loaded again (#937).
    // The site bar over it is the same (#1269).
    (settings) => {
      showSiteLook(siteLookOf(settings, themes.stored()));
      setBar((b) => ({ ...b, siteBar: siteBarOf(settings) }));
    }
  );
  // Read after the look this page was drawn in (app/admin/(portal)/layout.tsx).
  useEffect(() => {
    if (!rereading) showSiteLook(siteLookOf(initial.settings, initial.themes));
  }, [showSiteLook, rereading, initial.settings, initial.themes]);
  const monitored = useMemo(() => monitoredApps(items.apps).map(({ id, name }) => ({ id, name })), [items.apps]);

  // Whether this admin may run dashboard actions (#384, #367): their own
  // second factor, an authenticator or a passkey they signed in with
  // (#1089), which unlocks the actions opt-in. It is changed on the account
  // page (#578), outside this frame, which is read afresh on the way back in.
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

  const [stored, setPermissions] = useState(initial.permissions ?? null);
  const [accountGroups, readAccountGroups] = useState(initial.accountGroups ?? []);
  const { adoptMediaWho } = draft;
  // The Media page's setting, chosen on General, changes the sets too, on
  // the server as here.
  const mediaWho = draft.settings.media.who;
  const [lastWho, setLastWho] = useState(mediaWho);
  if (lastWho !== mediaWho) {
    setLastWho(mediaWho);
    setPermissions((sets) => sets && withMediaWho(sets, mediaWho));
  }
  const permissions = useMemo(() => stored && withMediaWho(stored, mediaWho), [stored, mediaWho]);
  const adoptPermissions = useCallback(
    (sets: ResolvedSets) => {
      setPermissions(sets);
      adoptMediaWho(sets.everyone.includes("mediaPage") ? "everyone" : "members");
    },
    [adoptMediaWho]
  );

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
        siteBar: bar.siteBar,
        permissions,
        adoptPermissions,
        readPermissions: setPermissions,
        accountGroups,
        readAccountGroups,
        leaveGuardRef,
        rereading,
      }}
    >
      {children}
    </AdminContext.Provider>
  );
}
