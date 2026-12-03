"use client";

import { useEffect, useId, useRef, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import { useFocusTrap } from "@/components/admin/useFocusTrap";
import { readLocalPrefs } from "@/lib/account-prefs-client";
import { favoriteNames, summarizePrefs, type PrefsSummary, type Swatch } from "@/lib/prefs-summary";
import type { ThemePack } from "@/lib/theme";
import type { AccountChoice } from "./useAccountSync";

// Asked once, on the first page load signed in on a browser that has its
// own choices when the account has others (#637): keep the account's (and
// perhaps add this browser's favorites to them), or bring this browser's
// along and use them everywhere. Each side is summed up so the two can be
// told apart. Escape puts it off; it's asked again on the next load.
export default function AccountPrefsChoice({
  choice,
  packs,
  site,
  appNames,
}: {
  choice: AccountChoice;
  packs: readonly ThemePack[];
  // The site's own look in each mode, for a side that keeps to it.
  site?: { dark: Swatch; light: Swatch };
  // The apps this person can see, by id, to name the favorites.
  appNames: Record<string, string>;
}) {
  const trapRef = useFocusTrap<HTMLDivElement>(true);
  const firstRef = useRef<HTMLInputElement>(null);
  const [keep, setKeep] = useState<"account" | "browser">("account");
  const [addFavorites, setAddFavorites] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const textId = useId();
  const [sides] = useState(() => {
    const deviceDark = typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    return {
      account: summarizePrefs(choice.account, { packs, deviceDark, site }),
      browser: summarizePrefs(readLocalPrefs(), { packs, deviceDark, site }),
    };
  });
  const extra = sides.browser.favorites.filter((id) => !sides.account.favorites.includes(id));
  const extraNames = favoriteNames(extra, appNames);

  useEffect(() => {
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") choice.later();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [choice]);

  async function go() {
    setBusy(true);
    setError(null);
    // Keeping the account's loads the page again; this stays on a failure.
    const message = await choice.choose(keep, keep === "account" && extra.length > 0 && addFavorites);
    setBusy(false);
    setError(message);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-[45rem] rounded-[var(--surface-radius)] bg-background">
        <div
          ref={trapRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={textId}
          className="glass-card flex flex-col gap-5 p-6 hover:transform-none sm:p-8"
        >
          <div className="space-y-2">
            <h2 id={titleId} className="text-2xl font-bold tracking-tight">
              This browser has its own look
            </h2>
            <p id={textId} className="text-[0.95rem] text-ink-65">
              You chose a look here before signing in. Keep the one on your account, or bring this browser&apos;s
              along and use it everywhere.
            </p>
          </div>
          <div role="radiogroup" aria-label="Which look to keep" className="flex flex-wrap gap-4">
            <Side
              id="account"
              label="Your account's"
              summary={sides.account}
              checked={keep === "account"}
              onCheck={() => setKeep("account")}
              inputRef={firstRef}
            />
            <Side
              id="browser"
              label="This browser's"
              summary={sides.browser}
              checked={keep === "browser"}
              onCheck={() => setKeep("browser")}
            />
          </div>
          {keep === "account" && extra.length > 0 && (
            <label className="flex cursor-pointer items-center gap-3 text-[0.95rem]">
              <input
                type="checkbox"
                checked={addFavorites}
                onChange={(e) => setAddFavorites(e.target.checked)}
                className="h-5 w-5 shrink-0 accent-[var(--accent-from)]"
              />
              Add this browser&apos;s favorites to mine{extraNames ? ` (${extraNames})` : ""}
            </label>
          )}
          {error && (
            <p role="alert" className="text-sm text-status-down">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-65">You can change any of it later.</p>
            <button type="button" disabled={busy} onClick={() => void go()} className={buttonClasses("primary")}>
              {keep === "account" ? "Keep my account's" : "Use this browser's everywhere"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Side({
  id,
  label,
  summary,
  checked,
  onCheck,
  inputRef,
}: {
  id: string;
  label: string;
  summary: PrefsSummary;
  checked: boolean;
  onCheck: () => void;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const favorites = summary.favorites.length;
  const factsId = useId();
  return (
    <label
      className={`flex min-w-0 flex-[1_1_16rem] cursor-pointer flex-col gap-3 rounded-2xl border p-4 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--accent-from)] ${
        checked ? "border-[var(--accent-from)] bg-[color-mix(in_srgb,var(--accent-from)_8%,transparent)]" : "border-fg/15 bg-fg/[0.03] hover:bg-fg/[0.05]"
      }`}
    >
      <span className="flex items-center gap-2.5">
        <input
          ref={inputRef}
          type="radio"
          name="keep-which"
          value={id}
          checked={checked}
          onChange={onCheck}
          aria-label={label}
          aria-describedby={factsId}
          className="h-5 w-5 shrink-0 accent-[var(--accent-from)]"
        />
        <span aria-hidden className="text-base font-bold">
          {label}
        </span>
      </span>
      <span
        aria-hidden
        className="flex h-[4.5rem] items-center gap-2 rounded-xl border border-fg/10 px-3.5"
        style={
          summary.swatch
            ? {
                background: `linear-gradient(120deg, ${summary.swatch.background ?? "var(--background)"} 35%, ${summary.swatch.accent})`,
              }
            : undefined
        }
      >
        <span className="h-1.5 w-6 rounded-full bg-white/80" />
        <span className="h-1.5 w-11 rounded-full bg-white/45" />
      </span>
      <ul id={factsId} className="flex flex-col gap-1 text-sm text-ink-80">
        <li>{summary.look}</li>
        <li>{summary.setup}</li>
        <li>{favorites === 0 ? "No favorites" : favorites === 1 ? "1 favorite" : `${favorites} favorites`}</li>
      </ul>
    </label>
  );
}

// When a change is more than an account keeps (#637): it stays in this
// browser, and this says so until dismissed or a later change fits.
export function PrefsTooLarge({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div
      role="status"
      className="glass-card fixed bottom-20 left-1/2 z-40 flex w-[min(28rem,calc(100%-2rem))] -translate-x-1/2 items-start gap-3 p-4 text-sm hover:transform-none"
    >
      <p className="flex-1 text-ink-80">{message}</p>
      <button type="button" onClick={onDismiss} className={buttonClasses("plain", "sm")}>
        OK
      </button>
    </div>
  );
}
