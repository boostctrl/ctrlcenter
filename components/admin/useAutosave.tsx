"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Unreached, UNREACHED, useOnceBack } from "./unreached";

export type SaveState = "idle" | "saving" | "saved" | "error";

// For data-text-kept (components/prefs/whenFree.ts): what's typed in
// fields an autosave saves is kept once it's saved, so a load of the page to
// show another device's change loses nothing; not while it's waiting out its
// pause, on its way, or refused.
export const keptOnceSaved = (status: SaveState): "true" | "false" => (status === "idle" || status === "saved" ? "true" : "false");

// The settings sections whose every field the page's autosave saves as it's
// typed: kept once saved, as above. Laid out as if it weren't there.
export function SavedAsTyped({ status, children }: { status: SaveState; children: ReactNode }) {
  return (
    <div data-text-kept={keptOnceSaved(status)} className="contents">
      {children}
    </div>
  );
}

// Passed to `save` when the hook flushes a still-debouncing edit as the
// component or page goes away. Fetch-based savers should forward `keepalive`
// to fetch so the browser finishes the request even after the page unloads
// (keepalive bodies are limited to 64 KB, so it's only set on flushes).
export type SaveOptions = { keepalive?: boolean };

// Debounced autosave for the admin forms. Watches `value` (serialized, so only
// real content changes fire and identical re-renders don't), skips the initial
// server-provided value, and runs `save` after `delay` ms of quiet. It never
// writes back into the caller's state, so there's no save loop — the local form
// state stays authoritative.
//
// `saveNow` is the manual option every autosaving page has (#585, #589): it
// sends an edit still waiting out the pause at once, and tries a save that
// failed again. `canSaveNow` says whether either is there to do. One that never
// reached the server goes again by itself once it can (#1532).
//
// `rebase` is for a change the caller has just stored another way: it makes it
// in every save still to go out, which would otherwise undo it (#1336). A save
// is of the value as last drawn, so one whose pause ended between the change
// and the page being drawn again sent the value without it, and an integration
// just added was removed. `queue` runs such a change in line with the saves,
// so neither lands over the other.
export function useAutosave<T>(
  value: T,
  save: (value: T, opts?: SaveOptions) => Promise<void>,
  delay = 600
): { status: SaveState; error: string | null; saveNow: () => void; canSaveNow: boolean; rebase: (change: (value: T) => T) => void; queue: <R>(task: () => Promise<R>) => Promise<R> } {
  const [{ status, error }, setShown] = useState<{ status: SaveState; error: string | null }>({ status: "idle", error: null });
  // Set only when it changes: told "saving" again after each key, React drew
  // once more each time, and at the 50th key it hadn't got round to that for,
  // it threw "Maximum update depth exceeded" and lost the letter (#1262).
  const shown = useRef({ status, error });
  const show = (status: SaveState, error: string | null = null) => {
    if (shown.current.status === status && shown.current.error === error) return;
    shown.current = { status, error };
    setShown(shown.current);
  };
  // Only real content changes should trigger a save (and identical re-renders
  // shouldn't), so key the effect on the serialized value.
  const key = JSON.stringify(value);
  // The serialization the server is already assumed to have: the initial
  // server-provided value, then each scheduled save's payload. Saving only when
  // `key` departs from it makes mount runs no-ops — including StrictMode's dev
  // replay, which used to consume a one-shot "skip the first run" flag and then
  // save the untouched initial value on the replay (#73). It also keeps
  // reverting-to-initial saving correctly: once an edit is scheduled the
  // snapshot moves with it, so a later revert still differs and writes.
  const savedKey = useRef(key);
  // Serialize the actual writes so two saves can never land out of order (an
  // older value clobbering a newer one when the first request is slower than the
  // debounce window), and a monotonic sequence so only the latest save drives the
  // visible status.
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const latestSeq = useRef(0);
  // The edit still waiting out the debounce, if any, so it can be flushed when
  // the component unmounts or the page unloads instead of being dropped (#103).
  const pending = useRef<{ value: T } | null>(null);
  // Every save still to go out: that one, one in line behind another, and one
  // that failed.
  const unsent = useRef(new Set<{ value: T }>());
  // Runs the save that is waiting out the pause, now; and the last save that
  // failed, for Save now to try again.
  const fire = useRef<(() => void) | null>(null);
  const failed = useRef<(() => void) | null>(null);
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });

  useEffect(() => {
    if (key === savedKey.current) return;
    savedKey.current = key;
    let cancelled = false;
    const seq = ++latestSeq.current;
    const held = { value };
    const saves = unsent.current;
    saves.add(held);
    let queued = false;
    pending.current = held;
    show("saving");
    const run = () => {
      // Committed to the chain now — the flush no longer needs to cover it.
      pending.current = null;
      fire.current = null;
      failed.current = null;
      queued = true;
      // `.catch` first so a prior failed save never blocks the next one, then run
      // this save after the previous one has fully settled (preserving order).
      chain.current = chain.current.catch(() => undefined).then(async () => {
        try {
          saves.delete(held);
          await saveRef.current(held.value);
          if (!cancelled && seq === latestSeq.current) show("saved");
        } catch (e) {
          if (!cancelled && seq === latestSeq.current) {
            queued = false;
            saves.add(held);
            show("error", e instanceof Unreached ? UNREACHED : e instanceof Error ? e.message : "Couldn't save");
            failed.current = () => {
              show("saving");
              run();
            };
          }
        }
      });
    };
    const t = setTimeout(run, delay);
    fire.current = () => {
      clearTimeout(t);
      run();
    };
    return () => {
      // A newer edit takes over: its own save carries this one's changes.
      cancelled = true;
      clearTimeout(t);
      if (!queued) saves.delete(held);
    };
    // `save`/`value`/`delay` are intentionally read via closure; `key` captures
    // value changes and the save fns are stable (module-level).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Flush an edit still inside the debounce window when the component goes away
  // (in-app navigation) or the page unloads (tab close, reload) — otherwise the
  // last edit is silently dropped while the status may still read "Saving…".
  // The flush goes through the chain too, so it can never race ahead of an
  // in-flight older save; fire-and-forget since there's nothing left to notify.
  // `keepalive` only when the page itself is going away: it caps the body at
  // 64 KB, which a large widget list can exceed, and the flush on an in-app
  // navigation has a page to finish a plain request in (#399).
  useEffect(() => {
    const flush = (keepalive: boolean) => {
      const p = pending.current;
      if (!p) return;
      pending.current = null;
      chain.current = chain.current
        .catch(() => undefined)
        .then(() => saveRef.current(p.value, keepalive ? { keepalive: true } : undefined))
        .catch(() => undefined);
    };
    const onPageHide = () => flush(true);
    // Before the next page is asked for, where the browser says so (#937): by
    // the time this one is taken away the next is drawn, without the edit.
    // Should the page stay after all, the pause ends as usual, with nothing
    // left to store.
    window.addEventListener("beforeunload", onPageHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("beforeunload", onPageHide);
      window.removeEventListener("pagehide", onPageHide);
      flush(false);
    };
  }, []);

  const saveNow = () => (fire.current ?? failed.current)?.();
  useOnceBack(status === "error" && error === UNREACHED, saveNow);
  const rebase = (change: (value: T) => T) => unsent.current.forEach((held) => (held.value = change(held.value)));
  const queue = <R,>(task: () => Promise<R>): Promise<R> => {
    const run = chain.current.catch(() => undefined).then(task);
    chain.current = run;
    return run;
  };
  return { status, error, saveNow, canSaveNow: status === "saving" || status === "error", rebase, queue };
}

// A subtle inline indicator for the autosave state.
// Why a save failed, where that's known. Its own words for having failed are
// no reason: "Couldn't save — Failed to save layout" said it twice (#1392).
export const failedWhy = (error: string | null): string => (error && !/^(Failed to|Couldn't) save/.test(error) ? error : "");

export function SaveStatus({
  status,
  error,
}: {
  status: SaveState;
  error: string | null;
}) {
  if (status === "idle") return null;
  const why = status === "error" ? failedWhy(error) : "";
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-1.5 text-xs ${
        status === "error" ? "text-status-down" : "text-ink-45"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
          status === "saving"
            ? "bg-status-warning-mark"
            : status === "saved"
              ? "bg-status-up"
              : "bg-status-down"
        }`}
        aria-hidden
      />
      <span data-save-word>
        {status === "saving" ? "Saving…" : status === "saved" ? "Saved" : "Couldn't save"}
        {why && <span data-save-why> — {why}</span>}
      </span>
    </span>
  );
}
