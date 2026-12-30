"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Context,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  detectTimezone,
  loadPrefs,
  savePrefs,
  loadFavorites,
  saveFavorites,
  loadDashboard,
  saveDashboard,
  DASHBOARD_KEY,
  EMPTY_DASHBOARD,
  type DashboardPrefs,
  type FirstPrefs,
  type Units,
  type VisitorPrefs,
} from "@/lib/prefs";
import { isValidTimeZone, localZone, zoneTag, type TimeFormat, type WeekStart } from "@/lib/datetime";
import { hasWall, onWallChange } from "@/lib/kiosk";
import { MY_BOARD_ID } from "@/lib/my-board-ids";
import type { OpenApps, OpenStories } from "@/lib/open-apps";
import type { Mode, Theme } from "./prefs/themeApply";
import { useLocationDetect } from "./prefs/useLocationDetect";
import { useLook, type DefaultTheme, type LookValue } from "./prefs/useLook";
import type { ThemePack, VisitorTheming } from "@/lib/theme";
import { useScheduledTheme, type ScheduleProps, type ThemeScheduleValue } from "./prefs/useScheduledTheme";
import type { SiteLook } from "./prefs/siteLook";
import { NOTHING_WAITING, useAccountSync, type AccountSyncState, type Waiting } from "./prefs/useAccountSync";
import { useOtherTabs } from "./prefs/useOtherTabs";
import { PrefsTooLarge } from "./prefs/PrefsTooLarge";
import { flushAccountPrefs, readLocalPrefs, sendPrefs, tellOwnPrefs, tellVisitorPrefs } from "@/lib/account-prefs-client";
import { NAME_SETTLED, nameWaits } from "@/lib/pending-name";
import { reloadWhenShownAfterSignOut } from "@/lib/sign-out";
import type { ReplacedChoices } from "@/lib/account-prefs-keys";

// The open board's own theme (#337), set by BoardTheme while it's mounted.
const BoardThemeContext = createContext<((theme: DefaultTheme | null) => void) | null>(null);
export const useSetBoardTheme = (): ((theme: DefaultTheme | null) => void) =>
  useRequired(BoardThemeContext, "useSetBoardTheme");

// Per-visitor preferences, client-only (localStorage), in three contexts so a
// change re-renders only what reads it (#290): the locale (time zone, units,
// weather location, greeting name), the look (./prefs/useLook — mode,
// design/scene/font, colors, saved themes) and favorites. An app icon reads
// only the look's surface lightness; it no longer re-renders when a pin or
// the location changes. Read through useLocalePrefs, useLookPrefs and
// useFavorites; useVisitorPrefs merges all three (plus the global reset) for
// the settings surfaces that use most of it.
export type { Theme, Mode, DefaultTheme, LookValue };
export { THEME_KEY } from "./prefs/useLook";

type EffectiveLocation = {
  latitude: number;
  longitude: number;
  // The place's name: the visitor's own, or the site's (#741).
  label?: string;
  isDefault: boolean;
  // A rough place from the visitor's IP address, not one they chose (#741).
  guessed?: boolean;
};

export type LocaleValue = {
  timezone: string;
  // Where it comes from (#727): the zone chosen in Preferences, else this
  // browser's own (shown, never kept), else the site's. Only a chosen zone
  // goes with the account, so what's sent to it goes by the site's until
  // one is.
  chosenTimezone: string;
  browserTimezone: string;
  siteTimezone: string;
  // The site's units, which the server's weather reading is in (#1030).
  siteUnits: Units;
  // The name put beside a time shown in `timezone` where that isn't the
  // site's ("Berlin"), else "" (#747): see withZone in lib/datetime.
  zoneTag: string;
  // How times are written (#1225): the visitor's choice, else the site's.
  timeFormat: TimeFormat;
  // The one chosen here, "" while it's the site's.
  chosenTimeFormat: TimeFormat | "";
  siteTimeFormat: TimeFormat;
  // The day weeks start on (#1408), and where apps open (#1407), the same way.
  weekStart: WeekStart;
  chosenWeekStart: WeekStart | "";
  siteWeekStart: WeekStart;
  openApps: OpenApps;
  chosenOpenApps: OpenApps | "";
  siteOpenApps: OpenApps;
  // Where a story opens (#1431): each person's own, with none of the site's.
  openStories: OpenStories;
  units: Units;
  location: EffectiveLocation;
  detecting: boolean;
  locationError: string | null;
  weatherEnabled: boolean;
  // The visitor's greeting name; "" signed in (#1029).
  greetingName: string;
  // The signed-in account's display name (#637), which the greeting uses
  // in place of the greeting name; "" for a visitor or an account without
  // one, which is greeted without a name.
  accountName: string;
  setTimezone: (tz: string) => void;
  // "" goes back to the site's.
  setTimeFormat: (format: TimeFormat | "") => void;
  setWeekStart: (day: WeekStart | "") => void;
  setOpenApps: (open: OpenApps | "") => void;
  setOpenStories: (open: OpenStories) => void;
  setUnits: (units: Units) => void;
  setGreetingName: (name: string) => void;
  useMyLocation: () => void;
  // Set the weather location by hand (city search) — the path that works on
  // plain-HTTP deployments where device geolocation is unavailable (#122).
  setManualLocation: (latitude: number, longitude: number, label?: string) => void;
  // Return to the site default location (also stops the IP auto-detection from
  // re-overriding the choice on the next visit).
  clearLocation: () => void;
};

export type FavoritesValue = {
  // Per-visitor pinned app IDs (pin order) and a toggle. Surfaced as a Favorites
  // row on the dashboard; client-only.
  favorites: string[];
  // False until they've been read from this browser, after the first
  // render: an empty list isn't yet "none pinned" (#892: the kiosk's ambient
  // view said to pin some, then swapped that for the ones there were).
  loaded: boolean;
  toggleFavorite: (id: string) => void;
  // Put the favorites in this order (#638); ids not pinned are ignored, and
  // pinned ones left out keep their places at the end.
  orderFavorites: (ids: string[]) => void;
};

// A signed-in member's own dashboard (#643): the apps and the groups of
// apps (apps widgets, by id) they've hidden from it, which only they see.
// A visitor can't hide anything: `canHide` is false and the lists empty.
export type Hidden = { apps: string[]; groups: string[] };
export type MyDashboardValue = {
  canHide: boolean;
  hiddenApps: ReadonlySet<string>;
  hiddenGroups: ReadonlySet<string>;
  // A hidden app that's pinned keeps its place in the favorites, which leave
  // it out until it's shown again (#1481: hiding one took its pin, and "Back
  // to the site's layout" brought the app back without it).
  hideApp: (id: string) => void;
  showApp: (id: string) => void;
  hideGroup: (id: string) => void;
  showGroup: (id: string) => void;
  // Back to the site's layout: everything hidden shows again.
  showAll: () => void;
  // Its Undo (#1392): what that showed, hidden again.
  hideAgain: (was: Hidden) => void;
  // The board the site's address opens for them, or null for the site's
  // first; the server reads it from the account, so it's sent at once,
  // resolving to whether the account has it (#654).
  start: string | null;
  setStart: (id: string | null) => Promise<boolean>;
  // My board: the site's widgets they put on it, in order, or null while
  // they have none. Read on the server too, so sent at once.
  mine: string[] | null;
  setMine: (ids: string[] | null) => Promise<boolean>;
};

// The look plus the global reset and, when the site runs a day/night
// schedule (#336), the visitor's switch for it.
export type LookPrefs = LookValue & {
  reset: () => void;
  themeSchedule: ThemeScheduleValue | null;
};

export type PrefsValue = LocaleValue & LookPrefs & FavoritesValue;

// Shows the open page, and the ones gone to from it, in a look of the site's
// that was just stored (#937): the layout that draws the site's look isn't
// asked for again on a move between pages. Nothing without a provider.
const SiteLookContext = createContext<(look: SiteLook) => void>(() => {});
export const useShowSiteLook = () => useContext(SiteLookContext);

const LocaleContext = createContext<LocaleValue | null>(null);
// The same with nobody signed in, where someone is (AsSignedOut).
const SignedOutLocaleContext = createContext<LocaleValue | null>(null);
// Whom this page was drawn for, to sign back in where it is and to tell when
// they're no longer an admin (#1403); null for a visitor, or on its own in a
// test.
export type SignedInAs = { id: string; admin: boolean };
const SignedInContext = createContext<SignedInAs | null>(null);
export const useSignedInAs = (): SignedInAs | null => useContext(SignedInContext);
const LookContext = createContext<LookPrefs | null>(null);
const FavoritesContext = createContext<FavoritesValue | null>(null);
const MyDashboardContext = createContext<MyDashboardValue | null>(null);
// Where a signed-in account's changes stand (#1022), for My account to say,
// with what the account said of one too big to keep (#1023), which keys are
// still to reach it (#1043), and those whose change made here wasn't kept
// while that's still to say (null: nothing to say).
type AccountSyncStatus = {
  state: AccountSyncState;
  tooLarge: string | null;
  waiting: Waiting;
  replaced: readonly string[] | null;
  // Which of the dashboard's single choices weren't kept (#1056).
  replacedChoices: ReplacedChoices | null;
  // Whether My account has shown them, which it says once it has, and their
  // notice put away (#1110).
  replacedSeen: boolean;
  seeNotKept: () => void;
  dismissNotKept: () => void;
  // Whether a display name typed here is still to reach the account
  // (#1102): it has a route of its own, so its card says so.
  nameUnsent: boolean;
  setNameUnsent: (unsent: boolean) => void;
};
const AccountSyncContext = createContext<AccountSyncStatus>({
  state: "saved",
  tooLarge: null,
  waiting: NOTHING_WAITING,
  replaced: null,
  replacedChoices: null,
  replacedSeen: false,
  seeNotKept: () => {},
  dismissNotKept: () => {},
  nameUnsent: false,
  setNameUnsent: () => {},
});
export const useAccountSyncStatus = (): AccountSyncStatus => useContext(AccountSyncContext);

function useRequired<T>(ctx: Context<T | null>, name: string): T {
  const value = useContext(ctx);
  if (!value) throw new Error(`${name} must be used within PrefsProvider`);
  return value;
}

export const useLocalePrefs = (): LocaleValue => useRequired(LocaleContext, "useLocalePrefs");
// The viewer's zone, the name put beside a time in it (#752) and how one is
// written (#1225), for the
// integration pages' kit, which also renders on its own in tests: there,
// outside the provider, it is this runtime's zone, unnamed.
export function useViewerZone(): Pick<LocaleValue, "timezone" | "zoneTag" | "timeFormat"> {
  const locale = useContext(LocaleContext);
  return locale ? { timezone: locale.timezone, zoneTag: locale.zoneTag, timeFormat: locale.timeFormat } : { timezone: localZone(), zoneTag: "", timeFormat: "12h" };
}
// Their units, where there's anyone to have some.
export const useViewerUnits = (): Units | undefined => useContext(LocaleContext)?.units;
// The zone chosen in Preferences, or "" while the clock goes by the device's.
export const useChosenZone = (): string => useContext(LocaleContext)?.chosenTimezone ?? "";
// Where an app opens (#1407), for a list that's also drawn on its own in
// tests: there, outside the provider, in a new tab.
export const useOpenApps = (): OpenApps => useContext(LocaleContext)?.openApps ?? "new-tab";
// And a story, the same way.
export const useOpenStories = (): OpenStories => useContext(LocaleContext)?.openStories ?? "here";
export const useLookPrefs = (): LookPrefs => useRequired(LookContext, "useLookPrefs");
export const useFavorites = (): FavoritesValue => useRequired(FavoritesContext, "useFavorites");
export const useMyDashboard = (): MyDashboardValue => useRequired(MyDashboardContext, "useMyDashboard");

// Everything at once — subscribes to all three contexts, so prefer the
// narrow hooks above outside the settings surfaces.
export function useVisitorPrefs(): PrefsValue {
  const locale = useLocalePrefs();
  const look = useLookPrefs();
  const favorites = useFavorites();
  return useMemo(() => ({ ...locale, ...look, ...favorites }), [locale, look, favorites]);
}

type Defaults = {
  timezone: string;
  // The site's (#1225): 12 hours without one.
  timeFormat?: TimeFormat;
  // And Sunday, and a new tab.
  weekStart?: WeekStart;
  openApps?: OpenApps;
  latitude: number;
  longitude: number;
  // The site location's name, when it has one (#741).
  place?: string;
  units: Units;
};

const NO_PACKS: ThemePack[] = [];
const NO_CHOICES: VisitorPrefs = {};

export function PrefsProvider({
  defaults,
  weatherEnabled,
  ipLocation = true,
  defaultTheme: servedTheme,
  initialBoardTheme = null,
  visitorTheming = "all",
  packs: servedPacks = NO_PACKS,
  schedule: servedSchedule = null,
  account = null,
  first = null,
  children,
}: {
  defaults: Defaults;
  weatherEnabled: boolean;
  // Whether a first visit looks the location up from the IP address (#404).
  ipLocation?: boolean;
  // The site's own theme (the current phase's, under a schedule), never a
  // board's: this provider outlives every page, so a board's theme handed
  // in here stayed on after the board was left (#385).
  defaultTheme: DefaultTheme;
  // The theme of the board this page load opened on, when it pins one
  // (#337): where the board theme below starts, so the first render
  // matches what the layout painted. BoardTheme takes it back on the way
  // out, as it does for a board opened later.
  initialBoardTheme?: DefaultTheme | null;
  // What this visitor may change about the theme (#335), and the site's
  // themes a "packs" choice resolves against.
  visitorTheming?: VisitorTheming;
  packs?: ThemePack[];
  // The day/night schedule (#336), when the site runs one.
  schedule?: ScheduleProps | null;
  // The signed-in account (#637), whose preferences are kept with it: the
  // page brought its copy, and changes are sent back.
  // `mark`: what this browser's own-settings cookie calls it (#1394).
  account?: { id: string; name: string; mark?: string; admin?: boolean } | null;
  // For a signed-in account, its own time zone, units and dashboard from
  // the copy the server read (#1030), which the first render shows; for a
  // visitor, the settings chosen in this browser (#1473).
  first?: FirstPrefs | null;
  children: ReactNode;
}) {
  // The site's look as the server drew it, or as Admin has stored it since:
  // that stands until the server draws the page again.
  const [stored, setStored] = useState<{ over: DefaultTheme; look: SiteLook | null }>({ over: servedTheme, look: null });
  if (stored.over !== servedTheme) setStored({ over: servedTheme, look: null });
  const showSiteLook = useCallback((next: SiteLook) => setStored((s) => ({ ...s, look: next })), []);
  const { defaultTheme, schedule, packs } = stored.look ?? { defaultTheme: servedTheme, schedule: servedSchedule, packs: servedPacks };
  // Start as the server drew the page, so the first client render matches
  // it: the site's defaults, or a signed-in account's own from its copy
  // (#1030: the page was drawn with °F and no favorites, then jumped).
  // This browser's, and detection, are applied after mount.
  const [prefs, setPrefs] = useState<VisitorPrefs>(() => first?.prefs ?? {});
  const [detectedTz, setDetectedTz] = useState<string | undefined>();
  // Pinned app IDs (as the server drew them; read from localStorage on mount).
  const [favorites, setFavorites] = useState<string[]>(() => first?.favorites ?? []);
  const [favoritesLoaded, setFavoritesLoaded] = useState(false);
  // What a signed-in member hid from their dashboard (#643), the same way.
  const [dashboard, setDashboard] = useState<DashboardPrefs>(() => first?.dashboard ?? EMPTY_DASHBOARD);
  // Under a schedule the site default is the current phase's theme, flipped
  // live at each switch; the visitor's own choices still win over it, and
  // their switch (held by the look, #395) puts the site's usual theme in its
  // place. A board's own theme (#337) comes first, for as long as that board
  // is open — whatever the switch says, as the no-flash script paints it.
  const scheduled = useScheduledTheme(schedule ?? null);
  const [boardTheme, setBoardTheme] = useState<DefaultTheme | null>(initialBoardTheme);
  const { look, resetLook, followSchedule, setFollowSchedule, reread } = useLook(
    boardTheme ?? scheduled.theme ?? defaultTheme,
    {
      policy: visitorTheming,
      packs,
      unscheduled: boardTheme || !schedule ? null : schedule.base,
    },
    first?.look
  );

  // Another device's changes, put in this browser's copy, shown in place
  // (#1110).
  const show = useCallback(() => {
    setPrefs(loadPrefs());
    setFavorites(loadFavorites());
    setDashboard(loadDashboard());
    reread();
  }, [reread]);
  const redrawRef = useRef<(() => void) | null>(null);
  const redraw = useCallback(() => redrawRef.current?.(), []);
  const sync = useAccountSync(account?.id ?? null, show, redraw);
  const [nameUnsent, setNameUnsent] = useState(false);
  const signedInAs = account?.id;
  const signedInName = account?.name ?? "";
  useEffect(() => {
    if (!signedInAs) return;
    const look = () => setNameUnsent(nameWaits(signedInAs, signedInName));
    look();
    window.addEventListener(NAME_SETTLED, look);
    return () => window.removeEventListener(NAME_SETTLED, look);
  }, [signedInAs, signedInName]);
  // For the next page's first paint (#1108), as the zone, clock and units
  // change.
  const mark = account?.mark ?? "";
  const admin = account?.admin === true;
  const signedIn = useMemo<SignedInAs | null>(() => (signedInAs ? { id: signedInAs, admin } : null), [signedInAs, admin]);
  useEffect(() => {
    if (signedInAs) tellOwnPrefs(signedInAs, mark);
    else tellVisitorPrefs();
  }, [signedInAs, mark, prefs]);
  useOtherTabs();

  const persist = useCallback((next: VisitorPrefs) => {
    setPrefs(next);
    savePrefs(next);
  }, []);

  const {
    detecting,
    locationError,
    detectFromIp,
    setManualLocation,
    clearLocation,
    useMyLocation,
  } = useLocationDetect({ prefs, persist, weatherEnabled, ipLocation });

  // Brought back by Back after this browser signed out, a page loads again
  // rather than show the account that was signed out of (#1109).
  useEffect(() => reloadWhenShownAfterSignOut(), []);

  // On mount: load stored prefs, silently detect timezone, and IP-detect the
  // location on a first visit (no stored location, not previously reset).
  useEffect(() => {
    const stored = loadPrefs();
    // Deliberately hydrate from client-only sources (localStorage, Intl) after
    // mount: starting empty keeps the first client render identical to the SSR
    // output, so this is the correct place to apply them despite the lint rule.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrefs(stored);
    setDetectedTz(detectTimezone());
    setFavorites(loadFavorites());
    setFavoritesLoaded(true);
    setDashboard(loadDashboard());

    return detectFromIp(stored);
  }, [detectFromIp]);

  // This browser's pins and what it hides are on the page now, so what was
  // held back for them shows (#1362), in the same paint.
  useLayoutEffect(() => {
    if (favoritesLoaded) document.documentElement.removeAttribute("data-catching-up");
  }, [favoritesLoaded]);

  const toggleFavorite = useCallback((id: string) => {
    setFavorites((prev) => {
      const next = prev.includes(id)
        ? prev.filter((x) => x !== id)
        : [...prev, id];
      saveFavorites(next);
      return next;
    });
  }, []);

  const orderFavorites = useCallback((ids: string[]) => {
    setFavorites((prev) => {
      const next = [...ids.filter((id) => prev.includes(id)), ...prev.filter((id) => !ids.includes(id))];
      saveFavorites(next);
      return next;
    });
  }, []);

  const editDashboard = useCallback((change: (d: DashboardPrefs) => DashboardPrefs) => {
    setDashboard((prev) => {
      const next = change(prev);
      saveDashboard(next);
      return next;
    });
  }, []);
  const hideApp = useCallback(
    (id: string) => editDashboard((d) => (d.hiddenApps.includes(id) ? d : { ...d, hiddenApps: [...d.hiddenApps, id] })),
    [editDashboard]
  );
  const showApp = useCallback(
    (id: string) => editDashboard((d) => ({ ...d, hiddenApps: d.hiddenApps.filter((x) => x !== id) })),
    [editDashboard]
  );
  const hideGroup = useCallback(
    (id: string) => editDashboard((d) => (d.hiddenGroups.includes(id) ? d : { ...d, hiddenGroups: [...d.hiddenGroups, id] })),
    [editDashboard]
  );
  const showGroup = useCallback(
    (id: string) => editDashboard((d) => ({ ...d, hiddenGroups: d.hiddenGroups.filter((x) => x !== id) })),
    [editDashboard]
  );
  const showAll = useCallback(
    () => editDashboard((d) => ({ ...d, hiddenApps: [], hiddenGroups: [] })),
    [editDashboard]
  );
  const hideAgain = useCallback(
    (was: Hidden) =>
      editDashboard((d) => ({ ...d, hiddenApps: [...new Set([...d.hiddenApps, ...was.apps])], hiddenGroups: [...new Set([...d.hiddenGroups, ...was.groups])] })),
    [editDashboard]
  );
  // Stored before the send, which reads the browser's copy: `/` and My
  // board are drawn on the server, from the account's.
  // A page that isn't syncing (the account's copy couldn't be read) still
  // sends this one key, which the account must have to draw them (#654).
  const accountId = account?.id ?? null;
  const storeNow = useCallback(
    async (next: DashboardPrefs): Promise<boolean> => {
      saveDashboard(next);
      setDashboard(next);
      const flushed = await flushAccountPrefs();
      if (flushed !== "inactive") return flushed === "ok";
      if (!accountId) return false;
      const raw = readLocalPrefs()[DASHBOARD_KEY] ?? null;
      return (await sendPrefs("PATCH", { [DASHBOARD_KEY]: raw })).result === "ok";
    },
    [accountId]
  );
  const setStart = useCallback(
    (id: string | null) => {
      const { start: _drop, ...rest } = dashboard;
      void _drop;
      return storeNow(id ? { ...rest, start: id } : rest);
    },
    [dashboard, storeNow]
  );
  const setMine = useCallback(
    (ids: string[] | null) => {
      const { mine: _drop, ...rest } = dashboard;
      void _drop;
      if (ids) return storeNow({ ...rest, mine: ids });
      // Without it, the site's address is the site's first board again (#1219).
      if (rest.start === MY_BOARD_ID) delete rest.start;
      return storeNow(rest);
    },
    [dashboard, storeNow]
  );

  // Only a zone there is, or none (#1038): what's half typed isn't chosen.
  const setTimezone = useCallback(
    (tz: string) => {
      if (tz && !isValidTimeZone(tz)) return;
      persist({ ...prefs, timezone: tz || undefined });
    },
    [prefs, persist]
  );

  const setTimeFormat = useCallback(
    (timeFormat: TimeFormat | "") => persist({ ...prefs, timeFormat: timeFormat || undefined }),
    [prefs, persist]
  );

  const setWeekStart = useCallback(
    (weekStart: WeekStart | "") => persist({ ...prefs, weekStart: weekStart || undefined }),
    [prefs, persist]
  );

  const setOpenApps = useCallback(
    (openApps: OpenApps | "") => persist({ ...prefs, openApps: openApps || undefined }),
    [prefs, persist]
  );

  const setOpenStories = useCallback(
    (openStories: OpenStories) => persist({ ...prefs, openStories }),
    [prefs, persist]
  );

  const setUnits = useCallback(
    (units: Units) => persist({ ...prefs, units }),
    [prefs, persist]
  );

  const setGreetingName = useCallback(
    (name: string) =>
      persist({ ...prefs, greetingName: name.trim() ? name.slice(0, 60) : undefined }),
    [prefs, persist]
  );

  const reset = useCallback(() => {
    // Clear overrides and remember the reset so auto IP-detection won't re-run,
    // then drop all theme customizations so the visitor falls back to the
    // admin default theme (mode, design, colors, accent).
    persist({ dismissedAuto: true });
    resetLook();
  }, [persist, resetLook]);

  // A tablet that goes back to its wall screen by itself (#819), as one does
  // with nobody signed in, keeps the page that takes it there (#1407).
  const goesBack = useSyncExternalStore(onWallChange, hasWall, () => false) && !account;

  const localeOf = useCallback((prefs: VisitorPrefs, account: { name: string } | null): LocaleValue => {
    const location: EffectiveLocation = prefs.location
      ? {
          latitude: prefs.location.latitude,
          longitude: prefs.location.longitude,
          label: prefs.location.label,
          isDefault: false,
          guessed: prefs.location.source === "ip",
        }
      : {
          latitude: defaults.latitude,
          longitude: defaults.longitude,
          label: defaults.place || undefined,
          isDefault: true,
        };
    const timezone = prefs.timezone || detectedTz || defaults.timezone;
    const siteTimeFormat = defaults.timeFormat ?? "12h";
    const siteWeekStart = defaults.weekStart ?? "sunday";
    const siteOpenApps = defaults.openApps ?? "new-tab";
    return {
      timezone,
      zoneTag: zoneTag(timezone, defaults.timezone),
      chosenTimezone: prefs.timezone ?? "",
      browserTimezone: detectedTz ?? "",
      siteTimezone: defaults.timezone,
      timeFormat: prefs.timeFormat || siteTimeFormat,
      chosenTimeFormat: prefs.timeFormat ?? "",
      siteTimeFormat,
      weekStart: prefs.weekStart || siteWeekStart,
      chosenWeekStart: prefs.weekStart ?? "",
      siteWeekStart,
      openApps: goesBack ? "new-tab" : prefs.openApps || siteOpenApps,
      chosenOpenApps: prefs.openApps ?? "",
      siteOpenApps,
      openStories: prefs.openStories ?? "here",
      siteUnits: defaults.units,
      units: prefs.units || defaults.units,
      location,
      detecting,
      locationError,
      weatherEnabled,
      // Signed in, the greeting is the display name, or no name (#1029):
      // never a greeting name from this browser.
      greetingName: account ? "" : (prefs.greetingName ?? ""),
      accountName: account?.name ?? "",
      setTimezone,
      setTimeFormat,
      setWeekStart,
      setOpenApps,
      setOpenStories,
      setUnits,
      setGreetingName,
      useMyLocation,
      setManualLocation,
      clearLocation,
    };
  }, [
    goesBack,
    detectedTz,
    defaults,
    detecting,
    locationError,
    weatherEnabled,
    setTimezone,
    setTimeFormat,
    setWeekStart,
    setOpenApps,
    setOpenStories,
    setUnits,
    setGreetingName,
    useMyLocation,
    setManualLocation,
    clearLocation,
  ]);
  const locale = useMemo(() => localeOf(prefs, account), [localeOf, prefs, account]);
  // What a wall screen opened by someone signed in goes by (#1260): this
  // browser with nobody signed in, as it will hang.
  const signedOutLocale = useMemo(() => (account ? localeOf(NO_CHOICES, null) : null), [localeOf, account]);

  // The visitor's schedule switch, as one stable value per phase and
  // setting, so the look memo below holds across unrelated renders (#290).
  const themeSchedule = useMemo<ThemeScheduleValue | null>(
    () => (schedule ? { phase: scheduled.phase, follow: followSchedule, setFollow: setFollowSchedule } : null),
    [schedule, scheduled.phase, followSchedule, setFollowSchedule]
  );
  const lookValue = useMemo<LookPrefs>(
    () => ({ ...look, reset, themeSchedule }),
    [look, reset, themeSchedule]
  );
  const favoritesValue = useMemo<FavoritesValue>(
    () => ({ favorites, loaded: favoritesLoaded, toggleFavorite, orderFavorites }),
    [favorites, favoritesLoaded, toggleFavorite, orderFavorites]
  );

  // Only an account keeps a dashboard of its own; a visitor's browser
  // still holds whatever it held, unused.
  const canHide = Boolean(account);
  const myDashboardValue = useMemo<MyDashboardValue>(
    () => ({
      canHide,
      hiddenApps: new Set(canHide ? dashboard.hiddenApps : []),
      hiddenGroups: new Set(canHide ? dashboard.hiddenGroups : []),
      hideApp,
      showApp,
      hideGroup,
      showGroup,
      showAll,
      hideAgain,
      start: canHide ? (dashboard.start ?? null) : null,
      setStart,
      mine: canHide ? (dashboard.mine ?? null) : null,
      setMine,
    }),
    [canHide, dashboard, hideApp, showApp, hideGroup, showGroup, showAll, hideAgain, setStart, setMine]
  );

  // Any change to what's stored may need sending to the account (#637);
  // the sync reads the browser's copy once things settle.
  const { changed } = sync;
  const syncStatus = useMemo(
    () => ({
      state: sync.state,
      tooLarge: sync.tooLarge,
      waiting: sync.waiting,
      replaced: sync.replaced,
      replacedChoices: sync.replacedChoices,
      replacedSeen: sync.replacedSeen,
      seeNotKept: sync.seeNotKept,
      dismissNotKept: sync.dismissNotKept,
      nameUnsent,
      setNameUnsent,
    }),
    [sync.state, sync.tooLarge, sync.waiting, sync.replaced, sync.replacedChoices, sync.replacedSeen, sync.seeNotKept, sync.dismissNotKept, nameUnsent]
  );
  useEffect(() => changed(), [prefs, favorites, dashboard, look, changed]);

  return (
    <SiteLookContext.Provider value={showSiteLook}>
    {account && <Redraw byRef={redrawRef} />}
    <SignedOutLocaleContext.Provider value={signedOutLocale}>
    <LocaleContext.Provider value={locale}>
      <BoardThemeContext.Provider value={setBoardTheme}>
      <LookContext.Provider value={lookValue}>
        <FavoritesContext.Provider value={favoritesValue}>
        <MyDashboardContext.Provider value={myDashboardValue}>
          <SignedInContext.Provider value={signedIn}>
            <AccountSyncContext.Provider value={syncStatus}>{children}</AccountSyncContext.Provider>
          </SignedInContext.Provider>
          {sync.showTooLarge && sync.tooLarge && <PrefsTooLarge message={sync.tooLarge} onDismiss={sync.dismissTooLarge} />}
        </MyDashboardContext.Provider>
        </FavoritesContext.Provider>
      </LookContext.Provider>
      </BoardThemeContext.Provider>
    </LocaleContext.Provider>
    </SignedOutLocaleContext.Provider>
    </SiteLookContext.Provider>
  );
}

// Has the server draw the page again, keeping what's open and typed on it.
function Redraw({ byRef }: { byRef: { current: (() => void) | null } }) {
  const router = useRouter();
  useEffect(() => {
    byRef.current = () => router.refresh();
    return () => {
      byRef.current = null;
    };
  }, [byRef, router]);
  return null;
}

const NO_FAVORITES: FavoritesValue = { favorites: [], loaded: true, toggleFavorite: () => {}, orderFavorites: () => {} };
const NO_DASHBOARD: MyDashboardValue = {
  canHide: false,
  hiddenApps: new Set(),
  hiddenGroups: new Set(),
  hideApp: () => {},
  showApp: () => {},
  hideGroup: () => {},
  showGroup: () => {},
  showAll: () => {},
  hideAgain: () => {},
  start: null,
  setStart: async () => false,
  mine: null,
  setMine: async () => false,
};

// A wall screen (#1260): a signed-in person's own clock, units and time zone
// stay off it, so trying one out shows what the tablet will.
export function AsSignedOut({ children }: { children: ReactNode }) {
  const own = useContext(LocaleContext);
  return <LocaleContext.Provider value={useContext(SignedOutLocaleContext) ?? own}>{children}</LocaleContext.Provider>;
}

// View as (#786): a member's board, seen by the admin, with neither's own
// choices on it. The admin's pins and what they hid stay off it, and the
// member's are never read; the greeting names the member. The look, and
// the time and weather's place, stay this browser's.
export function NoPrefsOfTheirs({ name, children }: { name: string; children: ReactNode }) {
  const locale = useLocalePrefs();
  const value = useMemo<LocaleValue>(() => ({ ...locale, accountName: name, greetingName: "" }), [locale, name]);
  return (
    <LocaleContext.Provider value={value}>
      <FavoritesContext.Provider value={NO_FAVORITES}>
        <MyDashboardContext.Provider value={NO_DASHBOARD}>{children}</MyDashboardContext.Provider>
      </FavoritesContext.Provider>
    </LocaleContext.Provider>
  );
}
