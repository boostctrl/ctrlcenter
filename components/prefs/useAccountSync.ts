"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FAVORITES_KEY } from "@/lib/prefs";
import type { AccountPrefs, AccountPrefsBoot } from "@/lib/account-prefs-keys";
import {
  addPending,
  clearPending,
  markAccount,
  mergeFavorites,
  prefsDiff,
  readLocalPrefs,
  readPending,
  registerPrefsFlush,
  sendPrefs,
  settlePending,
  writeLocalPrefs,
  type SendResult,
} from "@/lib/account-prefs-client";

// How long after a change it's sent: a slider dragged or a theme tuned
// sends once, when it settles.
const SEND_AFTER_MS = 800;
// A browser refuses a keepalive request's body past 64 KiB: a bigger send
// as the page goes is made without it, and if it's cut short, the change
// is still pending and goes again from the next page (#654).
const KEEPALIVE_MAX = 60_000;

// `from` with the sent changes made.
const applied = (from: AccountPrefs, diff: Record<string, string | null>): AccountPrefs => {
  const out: AccountPrefs = { ...from };
  for (const [k, v] of Object.entries(diff)) {
    if (v === null) delete out[k as keyof AccountPrefs];
    else out[k as keyof AccountPrefs] = v;
  }
  return out;
};

export type AccountChoice = {
  // The account's stored choices and this browser's differ (#637): which to keep.
  asking: boolean;
  // What the account keeps, to set beside this browser's.
  account: AccountPrefs;
  choose: (which: "account" | "browser", addFavorites: boolean) => Promise<string | null>;
  later: () => void;
};

// Keeps a signed-in account's preferences in step with the server (#637).
// The page arrived with the account's copy already in this browser
// (mirrorAccountPrefs); from then on each change is sent shortly after it is
// made, and before the page goes or the person signs out. Call `changed`
// whenever a preference may have changed: it reads the browser's copy once
// things settle and sends the keys that differ.
export function useAccountSync(accountId: string | null) {
  // What the server holds, as far as this page knows; null while not
  // syncing (a visitor, storage refused, or a choice still to make).
  const held = useRef<AccountPrefs | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [boot, setBoot] = useState<AccountPrefsBoot | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [tooLarge, setTooLarge] = useState<string | null>(null);

  // Sends wait their turn, so they reach the server in the order they were
  // made (#654).
  const line = useRef<Promise<unknown>>(Promise.resolve());
  // A key the account refused as too large, with the value refused: it
  // stays in this browser, and the rest still go (#654).
  const setAside = useRef<Record<string, string | null>>({});

  const sendNow = useCallback(
    async (keepalive: boolean): Promise<SendResult> => {
      const from = held.current;
      if (from === null || !accountId) return "ok";
      const now = readLocalPrefs();
      let diff = prefsDiff(from, now);
      for (const [k, v] of Object.entries(setAside.current)) {
        if (diff[k] === v) delete diff[k];
        else delete setAside.current[k];
      }
      if (Object.keys(diff).length === 0) return "ok";
      addPending(accountId, Object.keys(diff));
      const big = JSON.stringify({ values: diff }).length > KEEPALIVE_MAX;
      let { result, message } = await sendPrefs("PATCH", diff, { keepalive: keepalive && !big });
      if (result === "too-large") {
        // The largest change stays here; the others are sent without it.
        const largest = Object.keys(diff).sort((a, b) => (diff[b]?.length ?? 0) - (diff[a]?.length ?? 0))[0];
        setAside.current[largest] = diff[largest];
        setTooLarge(message ?? "Your choices are more than an account keeps, so they stay in this browser.");
        const { [largest]: _kept, ...rest } = diff;
        void _kept;
        diff = rest;
        if (Object.keys(diff).length === 0) return "too-large";
        ({ result, message } = await sendPrefs("PATCH", diff, { keepalive: keepalive && !big }));
      }
      if (result === "ok") {
        held.current = applied(from, diff);
        settlePending(accountId, diff);
        if (Object.keys(setAside.current).length === 0) setTooLarge(null);
      }
      return result;
    },
    [accountId]
  );

  const send = useCallback(
    (keepalive = false): Promise<SendResult> => {
      clearTimeout(timer.current);
      // The page is going: there's no waiting in line.
      if (keepalive) return sendNow(true);
      const next = line.current.then(() => sendNow(false));
      line.current = next.catch(() => undefined);
      return next;
    },
    [sendNow]
  );

  useEffect(() => {
    if (!accountId) return;
    const b = window.__ccAccountPrefs;
    if (!b || b.id !== accountId) return;
    if (b.state === "ask") {
      // The question waits for the person; nothing is sent until then.
      // What the inline script left is only there once the page has
      // loaded, so this is the place to read it.
      setBoot(b);
      return;
    }
    if (b.state === "upload") {
      // The account had nothing kept: this browser's choices become its,
      // ahead of any change sent after.
      const local = readLocalPrefs();
      held.current = {};
      const put = sendPrefs("PUT", local).then(({ result, message }) => {
        if (result === "ok") {
          held.current = local;
          clearPending();
        } else if (result === "too-large") setTooLarge(message ?? null);
      });
      line.current = put.catch(() => undefined);
    } else {
      held.current = b.values ?? {};
      // What an earlier page here changed and never had confirmed goes now.
      if (readPending(accountId).length > 0) void send();
    }
    setSyncing(true);
    // `send` changes only with the account: this runs once per account.
  }, [accountId, send]);

  // While in step: sign-out waits for a change still to send, and one made
  // just before the page goes is sent as it goes.
  useEffect(() => {
    if (!syncing) return;
    registerPrefsFlush(() => send());
    const onHide = () => void send(true);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      registerPrefsFlush(null);
      clearTimeout(timer.current);
    };
  }, [syncing, send]);

  const changed = useCallback(() => {
    if (held.current === null || !accountId) return;
    // Marked pending at once, so a reload before the send keeps it (#654).
    addPending(accountId, Object.keys(prefsDiff(held.current, readLocalPrefs())));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void send(), SEND_AFTER_MS);
  }, [send, accountId]);

  // The answer to the question. The account's: its copy replaces this
  // browser's (with this browser's favorites added, if asked), and the page
  // loads again to show it. This browser's: it replaces the account's,
  // everywhere. Answers with a message when it couldn't be done.
  const choose = useCallback(
    async (which: "account" | "browser", addFavorites: boolean): Promise<string | null> => {
      if (!boot) return null;
      const local = readLocalPrefs();
      if (which === "browser") {
        const { result, message } = await sendPrefs("PUT", local);
        if (result !== "ok") return message ?? "Your account couldn't be reached. Try again in a moment.";
        markAccount(boot.id);
        clearPending();
        held.current = local;
        setBoot(null);
        setSyncing(true);
        return null;
      }
      const values: AccountPrefs = { ...(boot.values ?? {}) };
      if (addFavorites) {
        const merged = mergeFavorites(values[FAVORITES_KEY], local[FAVORITES_KEY]);
        if (merged !== values[FAVORITES_KEY]) {
          const { result, message } = await sendPrefs("PATCH", { [FAVORITES_KEY]: merged ?? null });
          if (result !== "ok") return message ?? "Your account couldn't be reached. Try again in a moment.";
          if (merged) values[FAVORITES_KEY] = merged;
        }
      }
      writeLocalPrefs(values);
      markAccount(boot.id);
      clearPending();
      window.location.reload();
      return null;
    },
    [boot]
  );

  // One object while the question stands, so the dialog's focus isn't
  // moved on every render of the provider (#654).
  const choice: AccountChoice | null = useMemo(
    () => (boot ? { asking: true, account: boot.values ?? {}, choose, later: () => setBoot(null) } : null),
    [boot, choose]
  );

  return { changed, choice, tooLarge, dismissTooLarge: () => setTooLarge(null) };
}
