"use client";

import { useEffect, useId, useRef, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import { useFocusTrap } from "@/components/admin/useFocusTrap";
import type { AccountChoice } from "./useAccountSync";

// Asked once, on the first page load signed in on a browser that has its
// own choices when the account has others (#637): keep the account's (and
// perhaps add this browser's favorites to them), or make this browser's the
// account's, everywhere. "Not now" keeps this browser's for this visit and
// asks again next time.
export default function AccountPrefsChoice({ choice }: { choice: AccountChoice }) {
  const trapRef = useFocusTrap<HTMLDivElement>(true);
  const firstRef = useRef<HTMLButtonElement>(null);
  const [addFavorites, setAddFavorites] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const textId = useId();

  useEffect(() => {
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") choice.later();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [choice]);

  async function pick(which: "account" | "browser") {
    setBusy(true);
    setError(null);
    const message = await choice.choose(which, addFavorites);
    // The account's choice reloads the page; this stays only on a failure.
    setBusy(false);
    setError(message);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-[var(--surface-radius)] bg-background">
        <div
          ref={trapRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={textId}
          className="glass-card space-y-4 p-5 hover:transform-none"
        >
          <h2 id={titleId} className="font-semibold">
            Which choices should this browser use?
          </h2>
          <p id={textId} className="text-sm text-ink-75">
            This browser has its own look, favorites and settings, and your account has others from where you
            signed in before. Whichever you keep, your account keeps it from now on.
          </p>
          <div className="space-y-2">
            <button
              ref={firstRef}
              type="button"
              disabled={busy}
              onClick={() => void pick("account")}
              className={`${buttonClasses("primary")} w-full text-left`}
            >
              Use my account&apos;s
            </button>
            <label className="flex items-center gap-2 px-1 text-sm text-ink-75">
              <input
                type="checkbox"
                checked={addFavorites}
                onChange={(e) => setAddFavorites(e.target.checked)}
                className="accent-[var(--accent-from)]"
              />
              Add this browser&apos;s favorites to mine
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() => void pick("browser")}
              className={`${buttonClasses("ghost")} w-full text-left`}
            >
              Keep this browser&apos;s, everywhere
            </button>
          </div>
          {error && (
            <p role="alert" className="text-sm text-status-down">
              {error}
            </p>
          )}
          <div className="flex justify-end">
            <button type="button" onClick={choice.later} className={buttonClasses("plain", "sm")}>
              Not now
            </button>
          </div>
        </div>
      </div>
    </div>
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
