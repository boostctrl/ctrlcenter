"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useAccountSyncStatus, useFavorites, useLocalePrefs, useMyDashboard } from "@/components/PrefsProvider";
import type { AccountSyncState } from "@/components/prefs/useAccountSync";
import { ToastProvider } from "@/components/admin/Toast";
import { ConfirmProvider } from "@/components/admin/Confirm";
import ReauthDialog from "@/components/admin/ReauthDialog";
import Sessions from "@/components/admin/Sessions";
import ApiTokens from "@/components/admin/ApiTokens";
import ProfileCard, { NAME_OFFLINE } from "@/components/account/ProfileCard";
import { UNSAVED_WORDS } from "@/components/site-bar/Unsaved";
import { buttonClasses } from "@/lib/buttons";
import { MY_BOARD_ID, MY_BOARD_NAME } from "@/lib/my-board-ids";
import { signOut } from "@/lib/sign-out";
import { secondFactorSummary } from "@/lib/sign-in-summary";
import { keepsOwnPrefs, waitsForSignIn } from "@/lib/account-prefs-client";
import type { Promote } from "@/lib/prefs";
import { PageHeader } from "@/components/kit/SitePage";
import { useLookLine } from "./useLookLine";
import type { ThemePack, VisitorTheming } from "@/lib/theme";
import type { SiteThemeTile } from "@/lib/site-theme";
import LookSection from "./LookSection";
import { SYNC_BADGE, SaveBar, SaveStrip, SaveWords, WaitingIcon, lineShows, offline, saysWhatWasntKept, troubled, unsavedSections, useLineFocus, useSaveLine } from "./SaveLine";
import PreferencesSection, { takeSwitched } from "./PreferencesSection";
import { ROW_PARAM, isAccountRow, rowId, type AccountSection } from "@/lib/account-page";
import { landOn } from "@/components/landOn";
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
  recoveryCodesLeft?: number;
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
  // Whether this browser keeps its own look and settings for the account
  // (#1020), as its cookie says (#1108).
  ownHere?: boolean;
  // What that cookie calls the account (#1394).
  ownMark?: string;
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
  // The Reading page has something on it for them (#1431).
  reads?: boolean;
  theme: { packs: ThemePack[]; policy: VisitorTheming; promote?: Promote; siteTheme?: SiteThemeTile };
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

function Account({ account, ownHere: ownAtFirst = false, ownMark, section: asked, apps, boards = [], groups = [], widgets = [], notifications = null, reads = false, theme }: Parameters<typeof AccountPage>[0]) {
  const locale = useLocalePrefs();
  const { favorites } = useFavorites();
  const { hiddenApps, hiddenGroups, start } = useMyDashboard();
  const [twoFactor, setTwoFactor] = useState(account?.twoFactorEnabled ?? false);
  const [passkeys, setPasskeys] = useState(account?.passkeyCount ?? 0);
  const [sessions, setSessions] = useState<number | null>(null);
  const [tokens, setTokens] = useState<number | null>(null);
  const [following, setFollowing] = useState(notifications?.following.length ?? 0);

  // Whether this browser keeps its own choices for this account (#1020), as
  // the page was drawn, then from storage once it's there.
  const [ownHere, setOwnHere] = useState(ownAtFirst);
  // Signed out, a change made while signed in, still waiting to go (#1102).
  const [waitsHere, setWaitsHere] = useState(false);
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- read from storage after mount */
    setOwnHere(account ? keepsOwnPrefs(account.id) : false);
    setWaitsHere(!account && waitsForSignIn());
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [account]);
  // Kept with the account, or in this browser only.
  const synced = Boolean(account) && !ownHere;
  // The badge was drawn with the page: until the page knows, it's as drawn.
  // A display name still to reach the account is a change waiting too
  // (#1052): the badge said "Saved to your account" beside it. And one on
  // its way is saving, as a preference is (#1074).
  const [nameUnsent, setWhyUnsent] = useState<string | null>(null);
  const [nameSaving, setNameSaving] = useState(false);
  const sync = useAccountSyncStatus();
  const { setNameUnsent } = sync;
  const onNameUnsent = useCallback(
    (why: string | null) => {
      setWhyUnsent(why);
      setNameUnsent(why !== null);
    },
    [setNameUnsent]
  );
  const prefsState = sync.state === "checking" ? "saved" : sync.state;
  const syncState: AccountSyncState = prefsState !== "saved" ? prefsState : nameUnsent ? "unsent" : nameSaving ? "saving" : "saved";
  const badgeOffline = syncState === "unsent" && (offline() || (prefsState === "saved" && nameUnsent === NAME_OFFLINE));
  // Which sections have a change that hasn't reached the account (#1043):
  // the list says so beside each, as the badge can't say where.
  const notSaved = unsavedSections(sync);
  const saveLine = useSaveLine((id) => (id === MY_BOARD_ID ? MY_BOARD_NAME : boards.find((b) => b.id === id)?.name), !account);

  const lookLine = useLookLine(theme.packs);

  const second = account ? secondFactorSummary(twoFactor, passkeys, account.twoFactorRequired) : null;
  // Held for a second factor (#449), or a password to change first: Sign-in
  // is where to start.
  const mustSignIn = Boolean(account && (account.mustChangePassword || (account.twoFactorRequired && !twoFactor && passkeys === 0)));
  const pinned = favorites.filter((id) => !hiddenApps.has(id) && apps.some((a) => a.id === id)).length;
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
    // At its top (#1393's try-out): pressed from far down another, with the
    // sections in sight there, it opened part-way through.
    requestAnimationFrame(() => {
      const panel = document.getElementById(`you-panel-${id}`);
      if (panel && panel.getBoundingClientRect().top < 0) panel.scrollIntoView({ block: "start", behavior: "instant" });
    });
    if (focus === "heading" && window.matchMedia?.("(max-width: 767px)").matches) {
      requestAnimationFrame(() => headingRefs.current.get(id)?.focus());
    } else if (focus === "tab") {
      tabRefs.current.get(id)?.focus();
    }
  }

  const forgetLineFocus = useLineFocus(() => headingRefs.current.get(active));
  // From the save line to the section it's about: read from its title, at
  // any width, as the link pressed goes with the section left.
  function goTo(id: SectionId) {
    forgetLineFocus();
    choose(id, null);
    requestAnimationFrame(() => headingRefs.current.get(id)?.focus());
  }

  // Gone to while it's open already, from the site's search or a link in one
  // of its sections: the address changed, and the page stayed on the section
  // it had. By the address itself: a section chosen here is in it at once.
  // The search names the row it was about too, which the keyboard lands on,
  // as the admin's own lands on a setting: "location" left it on the search,
  // some fifteen presses of Tab away. Said once: it leaves the address then.
  const followed = useSearchParams();
  useEffect(() => {
    if (mustSignIn) return;
    const url = new URL(window.location.href);
    const to = url.searchParams.get("section") ?? undefined;
    if (!valid(to)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from the address
    if (to !== active) choose(to, null);
    const row = url.searchParams.get(ROW_PARAM);
    if (row === null) return;
    url.searchParams.delete(ROW_PARAM);
    window.history.replaceState(window.history.state, "", url);
    requestAnimationFrame(() => {
      // Not every row is there for everyone.
      if (isAccountRow(row) && document.getElementById(rowId(row))) landOn(rowId(row));
      else headingRefs.current.get(to)?.focus();
    });
    // What it calls reads nothing of a later drawing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followed]);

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
  // A link with a theme in it (#329) opens Look, where the theme builder
  // answers it: what it said of a damaged one was in a section out of sight
  // (#1353). The server isn't told of what follows a #.
  useEffect(() => {
    if (mustSignIn) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from the address after mount
    if (window.location.hash.startsWith("#theme=")) choose("look", null);
    // Or pasted over the address while the page is open (#1371). By the
    // event's own address: the builder may have read the link by now, and
    // cleared it.
    const pasted = (e: HashChangeEvent) => {
      if (new URL(e.newURL).hash.startsWith("#theme=")) choose("look", null);
    };
    window.addEventListener("hashchange", pasted);
    return () => window.removeEventListener("hashchange", pasted);
    // As the page opens: what it calls reads nothing of a later drawing.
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
                <div className="flex max-w-xl flex-col gap-4 pb-5">
                  <ProfileCard id={account.id} name={account.name} onUnsent={onNameUnsent} onSaving={setNameSaving} />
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
      blurb: `${lookParts(theme.policy)}, ${kept}.`,
      saves: true,
      body: <LookSection packs={theme.packs} policy={theme.policy} promote={theme.promote} siteTheme={theme.siteTheme} />,
    },
    {
      id: "preferences",
      label: "Preferences",
      summary: prefsLine,
      title: "Preferences",
      blurb: `Your greeting, times, units and weather, and where apps open, ${kept}.`,
      saves: true,
      body: (
        <PreferencesSection signedIn={Boolean(account)} accountId={account?.id} ownMark={ownMark} ownHere={ownHere} switched={switched} stories={reads} onProfile={() => choose("profile")} />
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
                codesLeft={account.recoveryCodesLeft}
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
              : "Where you're signed in. End one you don't recognize, or sign out everywhere else.",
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

  // Whose choices a section's are, if not the account's.
  const keptHere = (id: SectionId) => (!account ? "visitor" : ownHere && (id === "look" || id === "preferences") ? "own" : null);
  // The line that says a change made here wasn't kept is in sight (#1110):
  // read, as far as the rest of CtrlCenter goes. Not in a tab nobody's
  // looking at, until someone does.
  const { seeNotKept } = sync;
  const saysNotKept = saysWhatWasntKept(sync.state, sync.replaced);
  useEffect(() => {
    if (!saysNotKept || !(phoneOpen || window.matchMedia?.("(min-width: 768px)").matches)) return;
    const see = () => {
      if (!document.hidden) seeNotKept();
    };
    see();
    document.addEventListener("visibilitychange", see);
    return () => document.removeEventListener("visibilitychange", see);
  }, [saysNotKept, sync.replaced, seeNotKept, phoneOpen]);

  function onTabKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: sections.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    choose(sections[(to + sections.length) % sections.length].id, "tab");
  }

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      {/* With a section open on a phone the header goes, and its h1 with it:
          the page keeps one for a screen reader. */}
      {phoneOpen && <h1 className="sr-only md:hidden">{account ? account.name || account.id : "Your settings"}</h1>}
      <div className={phoneOpen ? "max-md:hidden" : ""}>
        {account ? (
          <PageHeader
            // One long name takes one line, cut short, beside its picture.
            title={<span className="block truncate">{account.name || account.id}</span>}
            icon={
              <span
                aria-hidden
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--accent-from),var(--accent-to))] text-xl font-extrabold text-[var(--accent-fg,#0b0712)] sm:h-16 sm:w-16"
              >
                {initials(account.name || account.id)}
              </span>
            }
            actions={
              <>
                {/* The way to the admin from here too (#793): an admin back
                    mid-setup looked for it on their account first. */}
                {account.isAdmin && (
                  <a href="/admin" className={buttonClasses("ghost", "md", { onPage: true })}>
                    Admin portal
                  </a>
                )}
                <button type="button" onClick={() => void signOut()} className={buttonClasses("ghost", "md", { onPage: true })}>
                  Sign out
                </button>
              </>
            }
          >
            <div className="on-page mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-ink-60">
              <span>
                {/* The role as its chip says it (#1054). */}
                <span className="font-mono">{account.id}</span> · {account.role === "admin" ? "Admin" : "Member"}
              </span>
              {/* A browser keeping its own (#1020) still sends your
                  dashboard and name: what's waiting is said there too
                  (#1108), not each save. */}
              {account && syncState !== "saved" && (synced || syncState !== "saving") ? (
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
          </PageHeader>
        ) : (
          <PageHeader
            title="Your settings"
            intro="Saved in this browser only. Sign in to keep them on every device."
            actions={
              <a href="/login?next=/account" className={buttonClasses("primary")}>
                Sign in
              </a>
            }
          >
            {waitsHere && <p className="on-page mt-1 text-sm text-status-warning">A change made while signed in hasn&apos;t reached its account yet: it&apos;s sent once you sign in again.</p>}
          </PageHeader>
        )}
      </div>

      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <div
          role="tablist"
          aria-orientation="vertical"
          aria-label={account ? "Your settings" : "Settings"}
          // In sight as a long section is scrolled: beside Look, some 4,000px
          // tall, it left an empty column (#1393). On a short window it
          // scrolls by itself. The room at its edges is for the focus ring.
          className={`flex flex-col gap-1 md:sticky md:top-0 md:-m-1.5 md:max-h-dvh md:w-67 md:shrink-0 md:overflow-y-auto md:p-1.5 lg:w-75 ${phoneOpen ? "max-md:hidden" : ""}`}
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
              className={`page-control md:marks-chosen flex min-h-14 w-full flex-col items-start gap-0.5 rounded-xl border px-3.5 py-3 text-left text-[0.95rem] font-semibold transition-colors ${
                s.id === active
                  ? "md:border-[color-mix(in_srgb,var(--accent-from)_40%,transparent)] md:bg-[color-mix(in_srgb,var(--accent-from)_12%,transparent)] md:[--control-color:var(--accent-from)] md:[--control-ink:12%]"
                  : "border-transparent md:hover:[--control-ink:5%]"
              } border-transparent hover:bg-fg/5 max-md:border-fg/10 max-md:bg-fg/[0.03] max-md:[--control-ink:3%]`}
            >
              <span>{s.label}</span>
              <span className="flex min-h-[1.25rem] items-center gap-1.5 text-[0.8125rem] font-normal [overflow-wrap:anywhere] text-ink-60">
                {notSaved.has(s.id) ? <WaitingIcon /> : s.warn && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-status-warning-mark" />}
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
                  preferences; the dashboard still follows the account. In
                  the open section only: it's the page's one line. */}
              {s.id === active && (
                <SaveBar
                  line={saveLine}
                  section={s.id}
                  saves={Boolean(s.saves)}
                  here={keptHere(s.id)}
                  onSection={goTo}
                />
              )}
            </section>
          ))}
        </div>
      </div>
      <SaveWords line={saveLine} />
      {phoneOpen && lineShows(saveLine, Boolean(sections.find((s) => s.id === active)?.saves), keptHere(active)) && (
        <SaveStrip line={saveLine} section={active} onSection={goTo} />
      )}
    </div>
  );
}

// What the Look page holds, by what the site lets visitors change (#335):
// motion and the text size are always the reader's own; the mode and the
// theme come with "Themes only", the density with full theming alone.
export const lookParts = (policy: VisitorTheming) =>
  policy === "none" ? "Motion and text size" : policy === "packs" ? "Mode, theme, motion and text size" : "Mode, theme, motion, text size and density";
