"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

type ToastType = "success" | "error";
// An optional inline action, e.g. Undo after a delete (#307).
type ToastAction = { label: string; onClick: () => void };
type Toast = { id: number; message: string; type: ToastType; action?: ToastAction };
type PushToast = (message: string, type?: ToastType, action?: ToastAction) => void;

const ToastContext = createContext<PushToast>(() => {});

export function useToast(): PushToast {
  return useContext(ToastContext);
}

let nextId = 1;
const DURATION_MS = 3500;
// Long enough to notice and reach an action button.
const ACTION_DURATION_MS = 8000;

// Minimal toast system: a provider holds the queue and renders a stacked
// list; `useToast()` returns a `push(message, type)` function.
//
// Where the list sits (#1074): bottom right, it sat over the rows a change
// was made on ("Changed who sees 3 bookmarks" over the first row's
// "Everyone"), and on a phone over the bottom bar's tabs. On a phone it's
// now above the bottom bar. On a larger screen it's over the site bar, in
// the middle (#1144): under the bar at the right, it covered whatever the
// page had there, a field of Alerts' or a card's Open and Configure. A toast
// with nothing to press lets a press through to what's under it.
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback(
    (id: number) => setToasts((prev) => prev.filter((t) => t.id !== id)),
    []
  );

  // The dismissals still to come, dropped with the provider: a toast raised
  // just before the page went away would otherwise set state on a tree that
  // is gone.
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const t of pending) clearTimeout(t);
      pending.clear();
    };
  }, []);

  const push = useCallback<PushToast>(
    (message, type = "success", action) => {
      const id = nextId++;
      setToasts((prev) => [...prev, { id, message, type, action }]);
      const t = setTimeout(
        () => {
          timers.current.delete(t);
          dismiss(id);
        },
        action ? ACTION_DURATION_MS : DURATION_MS
      );
      timers.current.add(t);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div
        aria-live="polite"
        data-toasts
        className="pointer-events-none fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-end gap-2 md:top-1.5 md:bottom-auto md:items-center"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`${t.action ? "pointer-events-auto" : ""} max-w-md rounded-lg border px-4 py-2.5 text-sm text-white shadow-lg backdrop-blur-xl ${
              t.type === "error"
                ? "border-red-500/40 bg-red-600/90"
                : "border-emerald-500/40 bg-emerald-700/95"
            }`}
          >
            <span className="flex items-center gap-3">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {t.message}
                {/* Several at once were read as one line (#1110). */}
                {!/[.!?…]$/.test(t.message) && <span className="sr-only">.</span>}
              </span>
              {t.action && (
                <button
                  type="button"
                  onClick={() => {
                    dismiss(t.id);
                    t.action?.onClick();
                  }}
                  // A finger's 44px, the toast's own height, on a screen that's touched.
                  className="relative shrink-0 rounded-md border border-white/40 px-2 py-0.5 text-xs font-semibold after:absolute after:-inset-x-2 pointer-coarse:after:-inset-y-3 hover:bg-white/15"
                >
                  {t.action.label}
                </button>
              )}
            </span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
