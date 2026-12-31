"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { useFavorites, useLookPrefs } from "@/components/PrefsProvider";
import { ToastProvider } from "@/components/admin/Toast";
import { ConfirmProvider } from "@/components/admin/Confirm";
import ReauthDialog from "@/components/admin/ReauthDialog";
import { TextField } from "@/components/admin/ui";
import { apiErrorMessage } from "@/components/admin/apiError";
import { fetchWithReauth } from "@/components/admin/reauth";
import Passkeys from "@/components/admin/Passkeys";
import { ChipGroup } from "@/components/ChipGroup";
import ThemeBuilder from "@/components/ThemeBuilder";
import Icon from "@/components/Icon";
import { buttonClasses } from "@/lib/buttons";
import type { ThemePack, VisitorTheming } from "@/lib/theme";
import type { SiteThemeTile } from "@/lib/site-theme";
import { passkeyObstacle } from "@/lib/passkey-obstacles";
import { NameLine, useDisplayName } from "@/components/account/ProfileCard";

export type WelcomeApp = { id: string; name: string; icon: string };
type StepId = "password" | "look" | "pins" | "passkey" | "done";

// A new account's first steps (#644), one a screen: its own password when
// an admin set the first one, a look, the apps it uses, and a passkey
// where one can work, then the dashboard. Every step after the password
// can be skipped, and all of it is on My account afterwards.
export default function WelcomeFlow(props: {
  name: string;
  // The account's own display name, "" when it has none (#1062), and its
  // sign-in name.
  displayName?: string;
  id?: string;
  choosePassword: boolean;
  apps: WelcomeApp[];
  theme: { packs: ThemePack[]; policy: VisitorTheming; siteTheme?: SiteThemeTile };
}) {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <ReauthDialog />
        <Flow {...props} />
      </ConfirmProvider>
    </ToastProvider>
  );
}

function Flow({
  name,
  displayName,
  id,
  choosePassword,
  apps,
  theme,
}: {
  name: string;
  displayName?: string;
  id?: string;
  choosePassword: boolean;
  apps: WelcomeApp[];
  theme: { packs: ThemePack[]; policy: VisitorTheming; siteTheme?: SiteThemeTile };
}) {
  // Whether a passkey can be made here (#573), as the passkey list judges
  // it: a secure page, at a domain name, where the server expects it, in a
  // browser that has them. Known after mount (null till then); the step is
  // left out else.
  const [passkeysHere, setPasskeysHere] = useState<boolean | null>(null);
  useEffect(() => {
    if (!window.isSecureContext || !browserSupportsWebAuthn()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- what the browser can do, known only after mount
      setPasskeysHere(false);
      return;
    }
    let live = true;
    void fetch("/api/passkeys")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { host?: string; origin?: string } | null) => {
        if (!live) return;
        setPasskeysHere(
          Boolean(data?.host) &&
            passkeyObstacle({ secure: true, supported: true, host: data!.host!, expectedOrigin: data!.origin, origin: window.location.origin }) === null
        );
      })
      .catch(() => live && setPasskeysHere(false));
    return () => {
      live = false;
    };
  }, []);
  const steps = [
    choosePassword && "password",
    theme.policy !== "none" && "look",
    apps.length > 0 && "pins",
    passkeysHere && "passkey",
    "done",
  ].filter((s): s is StepId => Boolean(s));
  const [at, setAt] = useState<StepId>(steps[0]);
  // Whether the steps were skipped, for the last screen's words (#1035).
  const [skipped, setSkipped] = useState(false);
  const [passkeys, setPasskeys] = useState(0);
  const { favorites } = useFavorites();
  const index = steps.indexOf(at);
  const next = () => setAt(steps[Math.min(index + 1, steps.length - 1)]);
  // The steps counted are the ones that can be skipped (#1062): the
  // password comes before them, so the count is the same whether or not
  // it's still to choose, as when the welcome is opened again after it.
  // Shown once it's known whether a passkey is one of them, so it doesn't
  // change as you read it.
  const counted: StepId[] = steps.filter((s) => s !== "password" && s !== "done");
  // Asked as the welcome opens, of an account with no display name
  // (#1062), and kept: one saved here mustn't take the field away.
  const [askName] = useState(() => (displayName === "" && id ? id : null));
  const place = counted.indexOf(at);
  const known = passkeysHere !== null;

  // Left part-way, past its password, the welcome is set aside as if
  // skipped (#1047): it came back on every new browser until finished. One
  // finished says so itself (Done).
  const atNow = useRef(at);
  useEffect(() => {
    atNow.current = at;
  }, [at]);
  useEffect(() => {
    const setAside = () => {
      if (atNow.current === "password" || atNow.current === "done") return;
      void fetch("/api/account/welcome", { method: "POST", keepalive: true }).catch(() => undefined);
    };
    // A phone that puts the page away and then closes it says only that it's
    // out of sight: the welcome came back at each new sign-in.
    const outOfSight = () => {
      if (document.visibilityState === "hidden") setAside();
    };
    window.addEventListener("pagehide", setAside);
    document.addEventListener("visibilitychange", outOfSight);
    return () => {
      window.removeEventListener("pagehide", setAside);
      document.removeEventListener("visibilitychange", outOfSight);
      setAside();
    };
  }, []);

  // A new screen is announced by its heading, which takes the focus.
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [at]);

  if (at === "done") return <Done name={name} heading={heading} passkeys={passkeys} askName={askName} skipped={skipped} />;

  const frame = (title: string, blurb: ReactNode, body: ReactNode, footer: ReactNode) => (
    <section aria-labelledby="welcome-step" className="glass-card flex w-full max-w-2xl flex-col gap-6 p-6 sm:p-8">
      <div className="flex items-center justify-between gap-3 text-xs text-ink-60">
        {/* A long name gives way, not the step or Skip (#1034). */}
        <span data-welcome-step className="flex min-w-0 whitespace-nowrap">
          <span className="truncate">Welcome, {name}</span>
          {at === "password" ? (
            <span className="shrink-0">&nbsp;· Before you start</span>
          ) : (
            known && (
              <span className="shrink-0">
                &nbsp;· Step {place + 1} of {counted.length}
              </span>
            )
          )}
        </span>
        {/* The password comes first and can't be skipped; the rest can. */}
        {at !== "password" && (
          <button
            type="button"
            onClick={() => {
              setSkipped(true);
              setAt("done");
            }}
            className="min-h-11 shrink-0 rounded-lg px-1 text-sm font-medium whitespace-nowrap text-ink-70 underline underline-offset-4 hover:text-fg md:min-h-0">
            Skip the rest
          </button>
        )}
      </div>
      <ol aria-hidden className="-mt-3 flex min-h-1 gap-1.5">
        {known &&
          counted.map((s, i) => <li key={s} className={`h-1 flex-1 rounded-full ${i <= place ? "bg-[var(--accent-from)]" : "bg-fg/10"}`} />)}
      </ol>
      <div className="space-y-2">
        <h1 id="welcome-step" ref={heading} tabIndex={-1} className="text-2xl font-bold tracking-tight outline-none sm:text-3xl">
          {title}
        </h1>
        <p className="text-sm leading-relaxed text-ink-70">{blurb}</p>
      </div>
      {body}
      {/* In sight however long the step is: a phone's themes ran three screens
          on before the way past them. */}
      <div
        data-welcome-foot
        className="glass-card-solid sticky bottom-0 z-10 -mx-6 -mb-6 flex flex-wrap items-center justify-end gap-3 rounded-b-[inherit] border-t border-fg/10 px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:-mx-8 sm:-mb-8 sm:px-8 sm:py-5"
      >
        {footer}
      </div>
    </section>
  );

  // One way on from each step: what's chosen applies as it's chosen, so
  // it reads Skip (or Not now) until there is something, then Continue.
  const onward = (chosen: boolean, skip = "Skip") => (
    <button type="button" onClick={next} className={buttonClasses(chosen ? "primary" : "ghost", "md")}>
      {chosen ? "Continue" : skip}
    </button>
  );

  if (at === "password") {
    return frame(
      "Choose your password",
      "The one you signed in with was set for you. Choose your own: at least 12 characters, and not one you use elsewhere.",
      <PasswordForm onDone={next} />,
      <button type="submit" form="welcome-password" className={buttonClasses("primary", "md")}>
        Save and continue
      </button>
    );
  }
  if (at === "look") {
    return frame(
      "Pick a look",
      "Light, dark or your device's, and one of the site's themes, or keep the site's as it is. You can make your own later, on the My account page.",
      <Look theme={theme} />,
      // The site's look is what's there until one is picked.
      <button type="button" onClick={next} className={buttonClasses("primary", "md")}>
        Continue
      </button>
    );
  }
  if (at === "pins") {
    return frame(
      "Pin what you use",
      "The apps you open most, together on your dashboard under Favorites. You can change and reorder them later on My account.",
      <Pins apps={apps} />,
      onward(apps.some((a) => favorites.includes(a.id)))
    );
  }
  return frame(
    "Add a passkey",
    "Sign in with your fingerprint, face or device PIN instead of typing a password. Your password stays as the way back in.",
    <Passkeys onCount={setPasskeys} />,
    onward(passkeys > 0, "Not now")
  );
}

// The password an admin set, replaced (POST /api/password, as on the You
// page), with the one just signed in with to prove it.
function PasswordForm({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== confirm) {
      setError("The two new passwords don't match.");
      return;
    }
    setSaving(true);
    setError(null);
    const res = await fetchWithReauth("/api/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ current, next }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      setError(res ? apiErrorMessage(await res.json().catch(() => null), "Couldn't change the password.") : "Couldn't reach CtrlCenter. Check the connection and try again.");
      return;
    }
    setCurrent("");
    setNext("");
    setConfirm("");
    onDone();
  }
  return (
    <form id="welcome-password" onSubmit={submit} className="flex flex-col gap-4" aria-busy={saving}>
      <TextField label="The password you were given" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      <TextField label="Your new password" type="password" autoComplete="new-password" required minLength={12} value={next} onChange={(e) => setNext(e.target.value)} />
      <TextField label="Your new password again" type="password" autoComplete="new-password" required minLength={12} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      {error && (
        <p role="alert" className="text-sm text-status-down">
          {error}
        </p>
      )}
    </form>
  );
}

// The mode, and the site's themes (#335: only those, whatever the site's
// policy, here; My account offers the rest).
function Look({ theme }: { theme: { packs: ThemePack[]; policy: VisitorTheming; siteTheme?: SiteThemeTile } }) {
  const look = useLookPrefs();
  // Named on screen, as the theme list's own switch is: two unnamed rows
  // of Light and Dark read as one control twice (#730).
  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-2">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-ink-90">Light or dark</h2>
          <p className="text-[0.8125rem] leading-relaxed text-ink-60">Kept with your account. System follows each device&apos;s own.</p>
        </div>
        <ChipGroup
          label="Light or dark"
          size="md"
          fit
          capitalize
          options={(["system", "light", "dark"] as const).map((m) => ({ value: m, label: m }))}
          value={look.theme}
          onChange={look.setTheme}
        />
      </div>
      {theme.packs.length > 0 && <ThemeBuilder packs={theme.packs} policy="packs" siteTheme={theme.siteTheme} bothLooks />}
    </div>
  );
}

// Each app a toggle: pressed, it's pinned.
function Pins({ apps }: { apps: WelcomeApp[] }) {
  const { favorites, toggleFavorite } = useFavorites();
  const pinned = apps.filter((a) => favorites.includes(a.id)).length;
  return (
    <div className="flex flex-col gap-3">
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {apps.map((app) => {
          const on = favorites.includes(app.id);
          return (
            <li key={app.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggleFavorite(app.id)}
                className={`flex min-h-14 w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-sm font-medium transition-colors sm:gap-3 sm:px-3 ${
                  on
                    ? "border-[color-mix(in_srgb,var(--accent-from)_60%,transparent)] bg-[color-mix(in_srgb,var(--accent-from)_12%,transparent)] text-fg"
                    : "border-fg/10 bg-fg/[0.03] text-ink-80 hover:bg-fg/[0.06]"
                }`}
              >
                <Icon icon={app.icon} name={app.name} size={28} className="icon-toned" />
                {/* Broken between words only, and a word too long for its
                    line ends in an ellipsis: on a phone's two columns a name
                    broken mid-word read as two (#709). */}
                <span className="line-clamp-2 min-w-0 flex-1 text-ellipsis">{app.name}</span>
                <svg width="18" height="18" viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden className={on ? "text-[color:var(--accent-from)]" : "text-ink-40"}>
                  <path d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z" />
                </svg>
              </button>
            </li>
          );
        })}
      </ul>
      <p aria-live="polite" className="text-sm text-ink-60">
        {pinned === 0 ? "Nothing pinned yet." : pinned === 1 ? "1 app pinned." : `${pinned} apps pinned.`}
      </p>
    </div>
  );
}

// The end: the welcome is over (it isn't offered again), and the
// dashboard is next.
// An account with no display name is asked for one here, if it likes
// (#1062): signed in, the greeting says only that, so it greeted no one.
function Done({
  name,
  heading,
  passkeys,
  askName,
  skipped = false,
}: {
  name: string;
  heading: React.RefObject<HTMLHeadingElement | null>;
  passkeys: number;
  // The account's id, when it has no display name to greet it by.
  askName: string | null;
  // Reached by Skip the rest, where "everything you chose" was untrue.
  skipped?: boolean;
}) {
  const { favorites } = useFavorites();
  const router = useRouter();
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    void fetch("/api/account/welcome", { method: "POST" }).catch(() => undefined);
    heading.current?.focus();
  }, [heading]);
  // With a name given here, leaving waits for it to reach the account,
  // then renders the next page again for it: the greeting's name comes
  // with the page's frame, which a move within the page keeps (#1062).
  const nameGivenRef = useRef<(() => Promise<boolean>) | null>(null);
  function leave(e: React.MouseEvent<HTMLAnchorElement>) {
    const settle = nameGivenRef.current;
    if (!settle || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    const href = e.currentTarget.getAttribute("href") ?? "/";
    void settle().then(() => {
      router.push(href);
      router.refresh();
    });
  }
  return (
    <section aria-labelledby="welcome-step" className="glass-card flex w-full max-w-xl flex-col gap-6 p-6 text-center sm:p-10">
      <span aria-hidden className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--accent-from)_18%,transparent)] text-[color:var(--accent-from)]">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
      <div className="space-y-2">
        <h1 id="welcome-step" ref={heading} tabIndex={-1} className="text-3xl font-bold tracking-tight outline-none">
          You&apos;re set, {name}
        </h1>
        <p className="text-sm leading-relaxed text-ink-70">
          {favorites.length > 0 ? `${favorites.length === 1 ? "1 favorite" : `${favorites.length} favorites`} pinned. ` : ""}
          {passkeys > 0 ? "Your passkey signs you in. " : ""}
          {skipped
            ? "What you skipped, and more, is on the My account page, whenever you want it."
            : "Everything you chose here, and more, is on the My account page."}
        </p>
      </div>
      {askName && <NameField id={askName} givenRef={nameGivenRef} />}
      <div className="flex flex-wrap justify-center gap-3">
        {/* Moves within the page, not loads: what was just chosen is in this
            browser, on its way to the account (#637). */}
        <Link href="/account" onClick={leave} className={buttonClasses("ghost", "md")}>
          Open My account
        </Link>
        <Link href="/" onClick={leave} className={buttonClasses("primary", "md")}>
          Go to your dashboard
        </Link>
      </div>
    </section>
  );
}

// The name the greeting uses, saved to the account as it's typed, as on My
// account's Profile, without rendering the page again: /welcome, over by
// now, would send it home (#1062). Once one is given, `givenRef` holds what
// waits for it.
function NameField({ id, givenRef }: { id: string; givenRef: React.RefObject<(() => Promise<boolean>) | null> }) {
  const { name, setName, line, idle, trouble, status, settle } = useDisplayName(id, "", { refresh: false });
  useEffect(() => {
    givenRef.current = status === "idle" ? null : settle;
  }, [givenRef, status, settle]);
  return (
    <div className="flex flex-col gap-1.5 text-left">
      <TextField
        label="Your name, if you like"
        placeholder="How the greeting says hello"
        maxLength={80}
        autoComplete="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        hint="The greeting on your dashboard uses it: “Good morning, Sam!”. Change it any time on the My account page."
      />
      <NameLine line={line} idle={idle} className={`text-xs ${trouble ? "text-status-down" : "text-ink-50"}`} />
    </div>
  );
}
