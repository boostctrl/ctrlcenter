"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "./ui";
import { useFocusTrap } from "./useFocusTrap";
import { BACKDROP, onBackdrop } from "@/components/backdrop";

type ConfirmOptions = {
  title: string;
  message?: string;
  // Things to know one by one before a yes, under the message.
  points?: string[];
  confirmLabel?: string;
  danger?: boolean;
  // It comes by itself, from an address that was opened, and not from a press
  // here: the keyboard starts on Cancel, as for a danger, so a press meant for
  // the page doesn't say yes (#1480).
  unasked?: boolean;
  // What it's about, to look at. The words say it all without it.
  picture?: ReactNode;
  // A choice that goes with it, off until it's ticked; `set` hears of it, and
  // `message` is what's asked instead while it's on.
  also?: { label: string; message?: string; set: (on: boolean) => void };
  // A third answer, between Cancel and yes, such as saving what yes lets go
  // (#1393): `choose` hears of it, and the question resolves false.
  instead?: { label: string; choose: () => void };
};

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

const ConfirmContext = createContext<(opts: ConfirmOptions) => Promise<boolean>>(
  () => Promise.resolve(false)
);

export function useConfirm() {
  return useContext(ConfirmContext);
}

// Styled in-app replacement for window.confirm(): `await confirm({ title })`
// resolves true/false. A single dialog host is rendered by the provider.
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [alsoOn, setAlsoOn] = useState(false);
  const trapRef = useFocusTrap<HTMLDivElement>(pending !== null);
  const acceptRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const messageId = useId();
  const pointsId = useId();

  const confirm = useCallback(
    (opts: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setAlsoOn(false);
        // One question at a time: another's asked over this one is a no to
        // it, where whoever asked it waited for good.
        setPending((p) => {
          p?.resolve(false);
          return { ...opts, resolve };
        });
      }),
    []
  );

  const settle = useCallback(
    (ok: boolean) => {
      setPending((p) => {
        p?.resolve(ok);
        return null;
      });
    },
    []
  );

  useEffect(() => {
    if (!pending) return;
    // Guard against the keystroke that OPENED the dialog also accepting it. When
    // a "press Enter → confirm" flow opens us, React can flush this effect
    // synchronously mid-keydown, so an Enter listener attached now still catches
    // that same Enter (bubbling up, or its trailing keyup) and self-approves —
    // and React's `autoFocus` would focus the confirm button right into the
    // keystroke's path too. So both accepting Enter and seeding focus wait a
    // task, by which point the opening keystroke is fully over (#146). Callers no
    // longer need a per-site preventDefault guard.
    //
    // A destructive dialog, or an unasked one, seeds focus on Cancel and
    // leaves Enter to the focused button, so a reflexive Enter backs out
    // instead of deleting (#269); the destructive action takes a deliberate
    // Tab or click. Any dialog leaves Enter to a button of its own that has
    // focus, so Enter on Cancel cancels (#1021).
    const careful = Boolean(pending.danger || pending.unasked);
    let ready = false;
    const arm = setTimeout(() => {
      ready = true;
      // A long question is read from its top, not from where its buttons are.
      (careful ? cancelRef : acceptRef).current?.focus({ preventScroll: true });
    }, 0);
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") settle(false);
      else if (e.key === "Enter" && ready && !careful) {
        const focused = document.activeElement;
        if (focused instanceof HTMLButtonElement && trapRef.current?.contains(focused)) return;
        settle(true);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(arm);
      document.removeEventListener("keydown", onKey);
    };
  }, [pending, settle, trapRef]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {pending && (
        <div
          // Over the menu it can be asked from, which stayed bright (#1294).
          className={`${BACKDROP} z-[55] bg-black/50 p-4`}
          onMouseDown={(e) => onBackdrop(e) && settle(false)}
        >
          {/* Opaque base under the translucent card: the glass surface alone
              takes its color from whatever is behind it, which over the dark
              scrim made light-mode text unreadable (#269). */}
          <div className="my-auto w-full max-w-sm rounded-[var(--surface-radius)] bg-background">
            <div
              ref={trapRef}
              role="alertdialog"
              aria-modal="true"
              aria-labelledby={titleId}
              aria-describedby={[pending.message && messageId, pending.points?.length && pointsId].filter(Boolean).join(" ") || undefined}
              className={`glass-card space-y-4 p-5 [--surface-lift:0px] ${pending.picture || pending.points?.length ? "max-h-[calc(100dvh-2rem)] overflow-y-auto" : ""}`}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <h2 id={titleId} className="font-semibold [overflow-wrap:anywhere]">
                {pending.title}
              </h2>
              {pending.picture && (
                <div aria-hidden inert>
                  {pending.picture}
                </div>
              )}
              {pending.message && (
                <p id={messageId} className="text-sm [overflow-wrap:anywhere] text-ink-75">
                  {(alsoOn && pending.also?.message) || pending.message}
                </p>
              )}
              {pending.points && pending.points.length > 0 && (
                <ul id={pointsId} className="list-disc space-y-1.5 pl-4 text-sm font-medium [overflow-wrap:anywhere] text-ink-90">
                  {pending.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
              {pending.also && (
                <label className="flex min-h-11 items-center gap-3 text-sm text-ink-75">
                  <input
                    type="checkbox"
                    checked={alsoOn}
                    onChange={(e) => {
                      setAlsoOn(e.target.checked);
                      pending.also?.set(e.target.checked);
                    }}
                    className="size-4 shrink-0 accent-violet-500"
                  />
                  {pending.also.label}
                </label>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  ref={cancelRef}
                  variant="ghost"
                  type="button"
                  onClick={() => settle(false)}
                >
                  Cancel
                </Button>
                {pending.instead && (
                  <Button
                    variant="primary"
                    type="button"
                    onClick={() => {
                      pending.instead?.choose();
                      settle(false);
                    }}
                  >
                    {pending.instead.label}
                  </Button>
                )}
                <Button
                  ref={acceptRef}
                  variant={pending.danger ? "danger" : "primary"}
                  type="button"
                  onClick={() => settle(true)}
                >
                  {pending.confirmLabel ?? "Confirm"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
