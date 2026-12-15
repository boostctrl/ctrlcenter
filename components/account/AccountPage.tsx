"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useAccountSyncStatus, useFavorites, useLocalePrefs, useLookPrefs, useMyDashboard } from "@/components/PrefsProvider";
import type { AccountSyncState } from "@/components/prefs/useAccountSync";
import { ToastProvider } from "@/components/admin/Toast";
import { ConfirmProvider } from "@/components/admin/Confirm";
import ReauthDialog from "@/components/admin/ReauthDialog";
import Sessions from "@/components/admin/Sessions";
import ApiTokens from "@/components/admin/ApiTokens";
import ProfileCard, { NAME_OFFLINE } from "@/components/account/ProfileCard";
import { UNSAVED_WORDS } from "@/components/site-bar/Unsaved";
import { buttonClasses } from "@/lib/buttons";
import { signOut } from "@/lib/sign-out";
import { secondFactorSummary } from "@/lib/sign-in-summary";
import { flushAccountPrefs, keepsOwnPrefs, readLocalPrefs } from "@/lib/account-prefs-client";
import { DASHBOARD_KEYS, MODE_KEY } from "@/lib/account-prefs-keys";
import { DASHBOARD_KEY, DENSITY_KEY, FAVORITES_KEY, MOTION_KEY, PREFS_KEY, SCHEDULE_KEY, THEMES_KEY } from "@/lib/prefs";
import { summarizePrefs } from "@/lib/prefs-summary";
import type { ThemePack, VisitorTheming } from "@/lib/theme";
import LookSection from "./LookSection";
import PreferencesSection, { takeSwitched } from "./PreferencesSection";
import type { AccountSection } from "@/lib/account-page";
import FavoritesSection, { type AccountApp } from "./FavoritesSection";
import DashboardSection, { homeCards, type AccountBoard, type AccountGroup, type AccountWidget } from "./DashboardSection";
import SignInSection from "./SignInSection";
import NotificationsSection, { type NotificationChoices } from "./NotificationsSection";
import { Row } from "./Row";

// Your own settings, in one place (#638), laid out like the admin's editor:
// the sections down the side, each with a line saying where it stands, and
// the open one beside them. On a phone the sections are a list, and each
// opens full screen. Everything personal saves as it is changed: for a
// signed-in account with the account (#637), for a visitor in this browser.

export type AccountView = {
  id: string;
  name: string;
  role: "admin" | "member";
  groups: string[];
  isAdmin: boolean;
  twoFactorEnabled: boolean;
  twoFactorRequired: boolean;
  passkeyCount: number;
  // How many API tokens it has. Making one is an admin's (#718); a member
  // sees the section only to keep or revoke the ones made before that.
  tokens: number;
  // ADMIN_PASSWORD stands in for this account's password (#576).
  envPassword: boolean;
  mustChangePassword: boolean;
  // Just arrived from an invite link (#579).
  welcome: boolean;
  // Its welcome is still to come (#644): a second factor an admin required
  // came first.
  welcomePending?: boolean;
  provider: { label: string; connected: { name: string; linkedAt: number } | null } | null;
};

type SectionId = AccountSection;
type Section = { id: SectionId; label: string; summary: string; warn?: boolean; title: string; blurb: ReactNode; saves?: boolean; body: ReactNode };

export default function AccountPage(props: {
  account: AccountView | null;
  // The section the address names (?section=).
  section?: string;
  apps: AccountApp[];
  // An account's boards and groups of apps, for its start board and what
  // it hid (#643).
  boards?: AccountBoard[];
  groups?: AccountGroup[];
  // The widgets My board may hold (#643).
  widgets?: AccountWidget[];
  // What its bell tells it about (#635); null while an admin has members'
  // notifications off.
  notifications?: NotificationChoices | null;
  theme: { packs: ThemePack[]; policy: VisitorTheming; promote?: { siteMode: "system" | "light" | "dark" } };
}) {
  return (
    <ToastProvider>
      <ConfirmProvider>
        {/* Making a token or changing a password asks for it again (#538). */}
        {props.account && <ReauthDialog />}
        <Account {...props} />
      </ConfirmProvider>
    </ToastProvider>
  );
}

function initials(name: string): string {
  const words = name.trim().split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? words[words.length - 1][0] : (words[0]?.[1] ?? ""))).toUpperCase();
}

function Account({ account, section: asked, apps, boards = [], groups = [], widgets = [], notifications = null, theme }: Parameters<typeof AccountPage>[0]) {
  const look = useLookPrefs();
  const locale = useLocalePrefs();
  const { favorites } = useFavorites();
  const { hiddenApps, hiddenGroups, start } = useMyDashboard();
  const [twoFactor, setTwoFactor] = useState(account?.twoFactorEnabled ?? false);
  const [passkeys, setPasskeys] = useState(account?.passkeyCount ?? 0);
  const [sessions, setSessions] = useState<number | null>(null);
  const [tokens, setTokens] = useState<number | null>(null);
  const [following, setFollowing] = useState(notifications?.following.length ?? 0);

  // Whether this browser keeps its own choices for this account (#1020),
  // read once storage is there.
  const [ownHere, setOwnHere] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from storage after mount
    setOwnHere(account ? keepsOwnPrefs(account.id) : false);
  }, [account]);
  // Kept with the account, or in this browser only.
  const synced = Boolean(account) && !ownHere;
  // The badge was drawn with the page: until the page knows, it's as drawn.
  // A display name still to reach the account is a change waiting too
  // (#1052): the badge said "Saved to your account" beside it. And one on
  // its way is saving, as a preference is (#1074).
  const [nameUnsent, setNameUnsent] = useState<string | null>(null);
  const [nameSaving, setNameSaving] = useState(false);
  const prefsState = ((s) => (s === "checking" ? "saved" : s))(useAccountSyncStatus().state);
  const syncState: AccountSyncState = prefsState !== "saved" ? prefsState : nameUnsent ? "unsent" : nameSaving ? "saving" : "saved";
  const badgeOffline = syncState === "unsent" && (offline() || (prefsState === "saved" && nameUnsent === NAME_OFFLINE));
  // Which sections have a change that hasn't reached the account (#1043):
  // the list says so beside each, as the badge can't say where.
  const notSaved = unsavedSections(useAccountSyncStatus());

  // The look summed up from what this browser holds, once it's there.
  const [lookLine, setLookLine] = useState("");
  useEffect(() => {
    const deviceDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from storage after mount
    setLookLine(summarizePrefs(readLocalPrefs(), { packs: theme.packs, deviceDark }).look);
  }, [look, theme.packs]);

  const second = account ? secondFactorSummary(twoFactor, passkeys, account.twoFactorRequired) : null;
  // Held for a second factor (#449), or a password to change first: Sign-in
  // is where to start.
  const mustSignIn = Boolean(account && (account.mustChangePassword || (account.twoFactorRequired && !twoFactor && passkeys === 0)));
  const pinned = favorites.filter((id) => apps.some((a) => a.id === id)).length;
  const hidden =
    apps.filter((a) => hiddenApps.has(a.id)).length +
    groups.filter((g) => hiddenGroups.has(g.id)).length +
    homeCards(boards, start).filter((c) => hiddenGroups.has(c.id)).length;
  const pinnedLine = pinned === 0 ? "No favorites" : pinned === 1 ? "1 favorite" : `${pinned} favorites`;
  const where = locale.location.isDefault ? locale.timezone : (locale.location.label ?? locale.timezone);
  const prefsLine = locale.weatherEnabled ? `${where} · ${locale.units === "imperial" ? "°F" : "°C"}` : where;
  const kept = synced ? "the same on every device you sign in on" : "in this browser";

  // The sections there are, in order: an account's seven (six for a member
  // with no API tokens), and Notifications while they're on; a visitor's
  // three.
  const hasTokens = Boolean(account && (account.isAdmin || account.tokens > 0));
  const hasNotifications = Boolean(account && notifications);
  const ids: SectionId[] = account
    ? [
        "profile",
        "look",
        "preferences",
        "dashboard",
        ...(hasNotifications ? (["notifications"] as const) : []),
        "sign-in",
        "sessions",
        ...(hasTokens ? (["tokens"] as const) : []),
      ]
    : ["look", "preferences", "dashboard"];
  const valid = (id: string | undefined): id is SectionId => ids.includes(id as SectionId);
  const [active, setActive] = useState<SectionId>(() => (mustSignIn ? "sign-in" : valid(asked) ? asked : ids[0]));
  // On a phone: the list, or one section full screen. A link to a section
  // opens it.
  const [phoneOpen, setPhoneOpen] = useState(mustSignIn || valid(asked));
  const tabRefs = useRef(new Map<SectionId, HTMLButtonElement>());
  const headingRefs = useRef(new Map<SectionId, HTMLHeadingElement>());

  function choose(id: SectionId, focus: "tab" | "heading" | null = "heading") {
    setActive(id);
    setPhoneOpen(true);
    const url = new URL(window.location.href);
    url.searchParams.set("section", id);
    window.history.replaceState(window.history.state, "", url);
    if (focus === "heading" && window.matchMedia?.("(max-width: 767px)").matches) {
      requestAnimationFrame(() => headingRefs.current.get(id)?.focus());
    } else if (focus === "tab") {
      tabRefs.current.get(id)?.focus();
    }
  }

  // Just switched On this browser (#1020): the page loaded again, and opens
  // where the switch was made, so focus can come back to the choice, even
  // for an account that would open on Sign-in (#1031).
  const [switched, setSwitched] = useState<"account" | "own" | null>(null);
  useEffect(() => {
    const to = account ? takeSwitched() : null;
    if (!to) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from storage after mount
    setSwitched(to);
    choose("preferences", null);
    // Once, as the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sections: Section[] = [
    ...(account
      ? [
          {
            id: "profile" as const,
            label: "Profile",
            summary: account.name || account.id,
            title: "Profile",
            blurb: "How you appear. Your role and groups are set by an admin.",
            body: (
              <>
                <div className="flex flex-col gap-4 pb-5">
                  <ProfileCard id={account.id} name={account.name} onUnsent={setNameUnsent} onSaving={setNameSaving} />
                </div>
                <Row label="Role and groups" hint="Set by an admin.">
                  <div className="flex flex-wrap gap-1.5">
                    {[account.role === "admin" ? "Admin" : "Member", ...account.groups].map((g) => (
                      <span key={g} className="rounded-full border border-fg/15 px-2.5 py-1 text-xs text-ink-80">
                        {g}
                      </span>
                    ))}
                  </div>
                </Row>
              </>
            ),
          },
        ]
      : []),
    {
      id: "look",
      label: "Look",
      summary: lookLine,
      title: "Look",
      blurb: `Mode, theme, motion and density, ${kept}.`,
      saves: true,
      body: <LookSection packs={theme.packs} policy={theme.policy} promote={theme.promote} />,
    },
    {
      id: "preferences",
      label: "Preferences",
      summary: prefsLine,
      title: "Preferences",
      blurb: `Your greeting, time zone, units and weather, ${kept}.`,
      saves: true,
      body: (
        <PreferencesSection signedIn={Boolean(account)} accountId={account?.id} ownHere={ownHere} switched={switched} onProfile={() => choose("profile")} />
      ),
    },
    {
      id: "dashboard",
      label: account ? "Your dashboard" : "Favorites",
      summary: hidden > 0 ? `${pinnedLine} · ${hidden} hidden` : pinnedLine,
      title: account ? "Your dashboard" : "Favorites",
      blurb: account
        ? "What your dashboard shows you. Only you see these changes."
        : "Apps you pin show in each board's Favorites card. Saved in this browser.",
      saves: true,
      body: account ? <DashboardSection apps={apps} boards={boards} groups={groups} widgets={widgets} /> : <FavoritesSection apps={apps} label="Pinned apps" />,
    },
    ...(account && notifications
      ? [
          {
            id: "notifications" as const,
            label: "Notifications",
            summary: following === 0 ? "No apps followed" : following === 1 ? "1 app followed" : `${following} apps followed`,
            title: "Notifications",
            // Saved straight to the server, each change as it's made, with
            // a word only when one fails: not the look's save line, which
            // says where the synced preferences stand.
            blurb: "What your bell tells you about. Only you see these, and each change is saved as you make it.",
            body: <NotificationsSection initial={notifications} onCount={setFollowing} />,
          },
        ]
      : []),
    ...(account && second
      ? [
          {
            id: "sign-in" as const,
            label: "Sign-in",
            summary: second.on ? second.text : "Password only",
            warn: !second.on,
            title: "Sign-in",
            blurb:
              "How you prove it's you. A password alone can be guessed or phished: an authenticator app makes a password sign-in ask for a code too, and a passkey signs you in without the password at all.",
            body: (
              <SignInSection
                twoFactor={twoFactor}
                setTwoFactor={setTwoFactor}
                passkeys={passkeys}
                setPasskeys={setPasskeys}
                required={account.twoFactorRequired}
                mustChangePassword={account.mustChangePassword}
                envPassword={account.envPassword}
                welcome={account.welcome}
                welcomePending={account.welcomePending ?? false}
                provider={account.provider}
              />
            ),
          },
          {
            id: "sessions" as const,
            label: "Sessions",
            summary: sessions === null ? "" : `${sessions} signed in`,
            title: "Sessions",
            blurb: account.isAdmin
              ? "Where you're signed in. Only your own; Admin → Security lists everyone's."
              : "Where you're signed in. End one you don't recognise, or sign out everywhere else.",
            body: <Sessions idleControl={false} signIn="/login" own onCount={setSessions} />,
          },
          ...(hasTokens
            ? [
                {
                  id: "tokens" as const,
                  label: "API tokens",
                  summary: tokens === null ? "" : tokens === 0 ? "None yet" : tokens === 1 ? "1 token" : `${tokens} tokens`,
                  title: "API tokens",
                  blurb: account.isAdmin
                    ? "For a script, Home Assistant or an assistant to read CtrlCenter as you, with “Authorization: Bearer <token>”. A token sees what you see, on the status and Monitor APIs only, and never changes settings or accounts."
                    : "Tokens you made for a script, Home Assistant or an assistant. Each still reads CtrlCenter as you, on the status and Monitor APIs. Revoke one you no longer use; only an admin can make one.",
                  body: <ApiTokens canMake={account.isAdmin} onCount={setTokens} />,
                },
              ]
            : []),
        ]
      : []),
  ];

  function onTabKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: sections.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    choose(sections[(to + sections.length) % sections.length].id, "tab");
  }

  return (
    <div className="flex flex-col gap-7">
      {/* With a section open on a phone the header goes, and its h1 with it:
          the page keeps one for a screen reader. */}
      {phoneOpen && <h1 className="sr-only md:hidden">{account ? account.name || account.id : "Your settings"}</h1>}
      <header className={`flex flex-wrap items-center justify-between gap-5 ${phoneOpen ? "max-md:hidden" : ""}`}>
        {account ? (
          <div className="flex min-w-0 items-center gap-4">
            <span
              aria-hidden
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--accent-from),var(--accent-to))] text-xl font-extrabold text-[var(--accent-fg,#0b0712)]"
            >
              {initials(account.name || account.id)}
            </span>
            <div className="min-w-0 space-y-1.5">
              <h1 className="truncate text-3xl font-bold tracking-tight sm:text-4xl">{account.name || account.id}</h1>
              <div className="flex flex-wrap items-center gap-2.5 text-sm text-ink-60">
                <span>
                  {/* The role as its chip says it (#1054). */}
                  <span className="font-mono">{account.id}</span> · {account.role === "admin" ? "Admin" : "Member"}
                </span>
                {synced && syncState !== "saved" ? (
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs ${
                      troubled(syncState) && !badgeOffline ? "border-status-down/45 text-status-down" : "border-fg/20 text-ink-60"
                    }`}
                  >
                    {SYNC_BADGE[badgeOffline ? "offline" : syncState]}
                  </span>
                ) : synced ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-status-up/45 px-2.5 py-0.5 text-xs text-status-up">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M17.5 19a4.5 4.5 0 1 0-1.4-8.78A6 6 0 0 0 4.5 12.5 3.5 3.5 0 0 0 6 19z" />
                      <path d="M9 14l2 2 4-4" />
                    </svg>
                    Saved to your account
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-fg/20 px-2.5 py-0.5 text-xs text-ink-60">
                    This browser&apos;s own settings
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Your settings</h1>
            <p className="text-sm text-ink-60">Saved in this browser only. Sign in to keep them on every device.</p>
          </div>
        )}
        {account ? (
          <div className="flex flex-wrap gap-2">
            {/* The way to the admin from here too (#793): an admin back
                mid-setup looked for it on their account first. */}
            {account.isAdmin && (
              <a href="/admin" className={`${buttonClasses("ghost")} inline-flex min-h-11 items-center sm:min-h-0`}>
                Admin portal
              </a>
            )}
            {/* A full tap target on a phone (#793). */}
            <button type="button" onClick={() => void signOut()} className={`${buttonClasses("ghost")} inline-flex min-h-11 items-center sm:min-h-0`}>
              Sign out
            </button>
          </div>
        ) : (
          <a href="/login?next=/account" className={buttonClasses("primary")}>
            Sign in
          </a>
        )}
      </header>

      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <div
          role="tablist"
          aria-orientation="vertical"
          aria-label={account ? "Your settings" : "Settings"}
          className={`flex flex-col gap-1 md:w-64 md:shrink-0 lg:w-72 ${phoneOpen ? "max-md:hidden" : ""}`}
        >
          {sections.map((s, i) => (
            <button
              key={s.id}
              ref={(el) => {
                if (el) tabRefs.current.set(s.id, el);
              }}
              type="button"
              role="tab"
              id={`you-tab-${s.id}`}
              aria-selected={s.id === active}
              aria-controls={`you-panel-${s.id}`}
              tabIndex={s.id === active ? 0 : -1}
              onClick={() => choose(s.id)}
              onKeyDown={(e) => onTabKey(e, i)}
              className={`flex min-h-14 w-full flex-col items-start gap-0.5 rounded-xl border px-3.5 py-3 text-left text-[0.95rem] font-semibold transition-colors ${
                s.id === active
                  ? "md:border-[color-mix(in_srgb,var(--accent-from)_40%,transparent)] md:bg-[color-mix(in_srgb,var(--accent-from)_12%,transparent)]"
                  : "border-transparent"
              } border-transparent hover:bg-fg/5 max-md:border-fg/10 max-md:bg-fg/[0.03]`}
            >
              <span>{s.label}</span>
              <span className="flex min-h-[1.25rem] items-center gap-1.5 text-[0.8125rem] font-normal text-ink-60">
                {(s.warn || notSaved.has(s.id)) && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-status-warning-mark" />}
                {/* One piece of text for a screen reader, the summary and
                    what's not saved: a part of its own in this row was read
                    with a space before its comma ("Look The site's theme ,
                    a change…"). */}
                {notSaved.has(s.id) ? (
                  <>
                    <span aria-hidden="true">{s.summary}</span>
                    <span className="sr-only">{s.summary ? `${s.summary}${UNSAVED_WORDS}` : UNSAVED_WORDS.replace(/^, /, "")}</span>
                  </>
                ) : (
                  s.summary
                )}
              </span>
            </button>
          ))}
        </div>

        <div className={`min-w-0 flex-1 ${phoneOpen ? "" : "max-md:hidden"}`}>
          {sections.map((s) => (
            <section
              key={s.id}
              role="tabpanel"
              id={`you-panel-${s.id}`}
              aria-labelledby={`you-title-${s.id}`}
              hidden={s.id !== active}
              // It doesn't lift under the pointer: hover:transform-none lost
              // to .glass-card:hover, and a save line stuck to the foot of
              // the screen rose 2px off it, the rows under it showing below.
              className="glass-card flex flex-col px-5 pt-6 [--surface-lift:0px] sm:px-7 sm:pt-7"
            >
              <button
                type="button"
                onClick={() => {
                  setPhoneOpen(false);
                  requestAnimationFrame(() => tabRefs.current.get(s.id)?.focus());
                }}
                className="-mt-3 mb-1 inline-flex min-h-11 items-center gap-1.5 self-start pr-2 text-sm text-ink-60 hover:text-ink-90 md:hidden"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M19 12H5M12 19l-7-7 7-7" />
                </svg>
                {account ? "My account" : "Settings"}
              </button>
              <div className="space-y-1.5 pb-5">
                <h2
                  id={`you-title-${s.id}`}
                  tabIndex={-1}
                  ref={(el) => {
                    if (el) headingRefs.current.set(s.id, el);
                  }}
                  className="text-xl font-bold outline-none"
                >
                  {s.title}
                </h2>
                <p className="text-sm leading-relaxed text-ink-60">{s.blurb}</p>
              </div>
              <div className="pb-6">{s.body}</div>
              {/* A browser keeping its own (#1020) keeps the look and
                  preferences; the dashboard still follows the account. */}
              {s.saves && <SaveBar signedIn={Boolean(account)} ownHere={ownHere && (s.id === "look" || s.id === "preferences")} />}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

// What a change made here that wasn't kept was to (#1024, #1055, #1056): a
// setting by its name where one key is one, else the part of the page, in
// the page's order. The rest of the look's keys are the theme's.
const THEME_NAME = "your theme";
const REPLACED_NAMES: [string | null, string][] = [
  [MODE_KEY, "Mode"],
  [MOTION_KEY, "Motion"],
  [SCHEDULE_KEY, "Day and night"],
  [DENSITY_KEY, "Density"],
  [null, THEME_NAME],
  [THEMES_KEY, "your saved themes"],
  [PREFS_KEY, "Preferences"],
  [FAVORITES_KEY, "your favorites"],
  [DASHBOARD_KEY, "your dashboard"],
];
const replacedName = (key: string) => REPLACED_NAMES.find(([k]) => k === key)?.[1] ?? THEME_NAME;

// The account can't know when a change made offline was made, as a
// device's clock isn't trusted: one saved from another device while this
// one waited is kept, even when this one was made later. So that's what
// the line says, not that the other was newer: "a change to Density from
// another device, saved while the one made here waited, was kept instead".
function replacedWords(keys: readonly string[]): string {
  const names = REPLACED_NAMES.map(([, name]) => name).filter((name) => keys.some((k) => replacedName(k) === name));
  const what = names.length === 0 ? "" : ` to ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`}`;
  return names.length > 1
    ? `changes${what} from another device, saved while the ones made here waited, were kept instead`
    : `a change${what} from another device, saved while the one made here waited, was kept instead`;
}

// Under the sections that save as they change: where they're kept, and for
// an account a Save now that sends a change still waiting (#637). For an
// account, it says where its changes stand (#1022): "saved" only once the
// account has them.
const SYNC_SAID: Record<AccountSyncState, string> = {
  checking: "",
  saved: "Saved to your account · follows you to every device",
  saving: "Saving to your account…",
  unsent: "Not saved to your account yet: kept in this browser, and sent when it can be",
  "too-large": "Some of it is more than an account keeps, so it stays in this browser",
  off: "Not syncing with your account on this page: load it again to try once more",
  "signed-out": "Not saved: you've been signed out here. Sign in again, and it's sent",
  replaced: `Saved to your account · ${replacedWords([])}`,
};
// The badge by the name says the same, shorter.
const SYNC_BADGE: Record<Exclude<AccountSyncState, "saved" | "checking"> | "offline", string> = {
  saving: "Saving…",
  unsent: "Not saved to your account yet",
  offline: "Offline · kept here for now",
  "too-large": "Partly kept in this browser",
  off: "Not syncing on this page",
  "signed-out": "Signed out",
  replaced: "Saved · another device's change was kept",
};
// Offline, a change waiting is no trouble: it goes once the browser's back.
const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;
const troubled = (state: AccountSyncState) =>
  (state === "unsent" && !offline()) || state === "too-large" || state === "off" || state === "signed-out";

// The section of My account a kept key is changed in (#1043).
type SyncedSection = "look" | "preferences" | "dashboard";
const SYNCED_ORDER: SyncedSection[] = ["look", "preferences", "dashboard"];
const sectionOf = (key: string): SyncedSection =>
  key === PREFS_KEY ? "preferences" : (DASHBOARD_KEYS as readonly string[]).includes(key) ? "dashboard" : "look";
const sectionsOf = (keys: readonly string[]): SyncedSection[] => SYNCED_ORDER.filter((id) => keys.some((k) => sectionOf(k) === id));

// The sections with a change that hasn't reached the account: one waiting
// to be sent while it can't be, or kept here as too big.
function unsavedSections({ state, waiting }: ReturnType<typeof useAccountSyncStatus>): Set<SectionId> {
  const out = new Set<SectionId>(sectionsOf(waiting.kept));
  if (state === "unsent" || state === "signed-out") for (const id of sectionsOf(waiting.keys)) out.add(id);
  return out;
}

// "a change to Look", "changes to Look and your dashboard".
const SECTION_WORDS: Record<SyncedSection, string> = { look: "Look", preferences: "Preferences", dashboard: "your dashboard" };
function changeTo(ids: SyncedSection[]): { words: string; many: boolean } {
  const names = ids.map((id) => SECTION_WORDS[id]);
  if (names.length <= 1) return { words: `a change to ${names[0] ?? "your settings"}`, many: false };
  return { words: `changes to ${names.slice(0, -1).join(", ")} and ${names.at(-1)}`, many: true };
}

// The save lines that stick, each with the room it takes at the foot of the
// screen: its height, and above a phone's bottom bar, that too. The page's
// scroll padding is the most of them, so a control the keyboard reaches is
// scrolled clear of the line, not left under it (WCAG 2.4.11): on Your
// dashboard, 14 of 53 Tab stops ended partly under it, and 6 entirely.
const stuckBars = new Map<HTMLElement, number>();
function padForStuckBars() {
  const room = Math.max(0, ...stuckBars.values());
  const root = document.documentElement.style;
  if (room > 0) root.setProperty("scroll-padding-bottom", `${Math.ceil(room) + 8}px`);
  else root.removeProperty("scroll-padding-bottom");
}
function useClearOfFocus(ref: { current: HTMLElement | null }, sticks: boolean) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !sticks) return;
    // A section out of sight has a line of no height.
    const measure = () => {
      const height = el.getBoundingClientRect().height;
      stuckBars.set(el, height > 0 ? height + (parseFloat(getComputedStyle(el).bottom) || 0) : 0);
      padForStuckBars();
    };
    measure();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    watch?.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      watch?.disconnect();
      window.removeEventListener("resize", measure);
      stuckBars.delete(el);
      padForStuckBars();
    };
  }, [ref, sticks]);
}

// How long "Saved" stays in sight once a change has reached the account,
// and Save now's word on what it did.
const SETTLED_MS = 4000;

// One line for the page, in sight wherever the open section is scrolled to
// (#1043): it was at the foot of each section, some 1,300px down Look, and
// said the same under each, a Look change offline making Preferences "not
// saved" too. It names the sections a change is waiting in. It stays in
// sight only while there's something to see, a change on its way, kept
// here, or not kept, and a moment after it's saved; in step, it sits at the
// foot of the section, where it covers nothing: on a phone it stood some
// 106px over the bottom bar, and at the top of Your dashboard it covered
// half of Make my board.
function SaveBar({ signedIn, ownHere }: { signedIn: boolean; ownHere: boolean }) {
  const { state, tooLarge, waiting: left, replaced } = useAccountSyncStatus();
  const pending = changeTo(sectionsOf(left.keys.filter((k) => !left.kept.includes(k))));
  const kept = changeTo(sectionsOf(left.kept));
  // A moment's word on what Save now did: saved, or not just now (it said
  // nothing when the account answered with an error).
  const [said, setSaid] = useState<"saved" | "failed" | null>(null);
  const clear = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(clear.current), []);
  // A change just saved: the line says so a moment before it goes back to
  // the section's foot.
  const [settled, setSettled] = useState(false);
  const was = useRef(state);
  useEffect(() => {
    const from = was.current;
    was.current = state;
    if (state !== "saved" || (from !== "saving" && from !== "unsent")) return;
    setSettled(true);
    const t = setTimeout(() => setSettled(false), SETTLED_MS);
    return () => {
      clearTimeout(t);
      setSettled(false);
    };
  }, [state]);
  const synced = signedIn && !ownHere;
  const failed = said === "failed" && state === "unsent";
  const trouble = synced && (troubled(state) || (failed && !offline()));
  // Offered only with a change to send (#1049). Held with aria-disabled,
  // not disabled, so focus stays on it once what it sent is saved.
  const waiting = state === "unsent" || state === "saving";
  const sticks = synced && ((state !== "saved" && state !== "checking") || said !== null || settled);
  const bar = useRef<HTMLDivElement>(null);
  useClearOfFocus(bar, sticks);
  const isAre = pending.many ? "are" : "is";
  return (
    <div
      ref={bar}
      className={`-mx-5 flex min-h-14 flex-wrap items-center justify-between gap-3 rounded-b-[var(--surface-radius)] border-t border-fg/10 px-5 py-3 text-sm sm:-mx-7 sm:px-7 ${
        // Opaque, the card's own surface over the page's color: what's under
        // it showed through, its text over the line's.
        sticks ? "glass-card-solid sticky bottom-0 z-10 max-md:bottom-[calc(4rem+env(safe-area-inset-bottom))]" : ""
      }`}
    >
      {/* Wrapped evenly: the error's line left "be" alone on a second line. */}
      <span className={`text-balance ${trouble ? "text-status-down" : "text-ink-60"}`} role="status">
        {signedIn && ownHere
          ? "Saved in this browser only · it keeps its own settings"
          : signedIn
            ? said === "saved" && state === "saved"
              ? "Saved to your account just now"
              : failed
                ? offline()
                  ? `Couldn't save just now, as you're offline: ${left.keys.length ? `${pending.words} ${isAre}` : "it's"} kept in this browser, and sent when you're back`
                  : `Couldn't save just now: ${left.keys.length ? `${pending.words} ${isAre}` : "it's"} kept in this browser, and sent when it can be`
              : state === "unsent" && offline()
                ? left.keys.length
                  ? `You're offline: ${pending.words} ${isAre} kept in this browser, and sent when you're back`
                  : "You're offline: kept in this browser, and sent when you're back"
                : state === "unsent" && left.keys.length
                  ? `Not saved to your account yet: ${pending.words}, kept in this browser, and sent when it can be`
                  : state === "too-large" && tooLarge
                  ? left.kept.length
                    ? `Saved to your account, all but ${kept.words}, which ${kept.many ? "are" : "is"} too big and ${kept.many ? "stay" : "stays"} in this browser. ${tooLarge}`
                    : `Saved to your account, all but what's too big, which stays in this browser. ${tooLarge}`
                  : state === "signed-out"
                    ? (
                        <>
                          Not saved: you&apos;ve been signed out here.{" "}
                          <a href="/login" className="underline underline-offset-2">
                            Sign in again
                          </a>
                          , and it&apos;s sent
                        </>
                      )
                    : state === "replaced"
                      ? `Saved to your account · ${replacedWords(replaced ?? [])}`
                      : // On its way, and what wasn't kept still said with it.
                        state === "saving" && replaced
                        ? `${SYNC_SAID.saving} · ${replacedWords(replaced)}`
                        : SYNC_SAID[state]
            : "Saved in this browser"}
      </span>
      {signedIn && !ownHere && (
        <button
          type="button"
          aria-disabled={!waiting}
          onClick={async () => {
            if (!waiting) return;
            const done = await flushAccountPrefs();
            clearTimeout(clear.current);
            setSaid(done === "ok" ? "saved" : done === "failed" ? "failed" : null);
            clear.current = setTimeout(() => setSaid(null), SETTLED_MS);
          }}
          className={`${buttonClasses("ghost", "sm")} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
        >
          Save now
        </button>
      )}
    </div>
  );
}
