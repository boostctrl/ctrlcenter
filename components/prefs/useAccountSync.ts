"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FAVORITES_KEY } from "@/lib/prefs";
import type { AccountPrefs, AccountPrefsBoot } from "@/lib/account-prefs-keys";
import {
  markAccount,
  mergeFavorites,
  prefsDiff,
  readLocalPrefs,
  registerPrefsFlush,
  sendPrefs,
  writeLocalPrefs,
} from "@/lib/account-prefs-client";

// How long after a change it's sent: a slider dragged or a theme tuned
// sends once, when it settles.
const SEND_AFTER_MS = 800;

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

  const send = useCallback(async (keepalive = false) => {
    clearTimeout(timer.current);
    const from = held.current;
    if (from === null) return;
    const now = readLocalPrefs();
    const diff = prefsDiff(from, now);
    if (Object.keys(diff).length === 0) return;
    const { result, message } = await sendPrefs("PATCH", diff, { keepalive });
    if (result === "ok") {
      held.current = now;
      setTooLarge(null);
    } else if (result === "too-large") {
      setTooLarge(message ?? "Your choices are more than an account keeps, so they stay in this browser.");
    }
  }, []);

  useEffect(() => {
    if (!accountId) return;
    const b = window.__ccAccountPrefs;
    if (!b || b.id !== accountId) return;
    if (b.state === "ask") {
      // The question waits for the person; nothing is sent until then.
      // What the inline script left is only there once the page has
      // loaded, so this is the place to read it, despite the rule.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setBoot(b);
      return;
    }
    if (b.state === "upload") {
      // The account had nothing kept: this browser's choices become its.
      const local = readLocalPrefs();
      held.current = {};
      void sendPrefs("PUT", local).then(({ result, message }) => {
        if (result === "ok") held.current = local;
        else if (result === "too-large") setTooLarge(message ?? null);
      });
    } else {
      held.current = b.values ?? {};
    }
    setSyncing(true);
  }, [accountId]);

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
    if (held.current === null) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void send(), SEND_AFTER_MS);
  }, [send]);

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
      window.location.reload();
      return null;
    },
    [boot]
  );

  const choice: AccountChoice | null = boot
    ? { asking: true, account: boot.values ?? {}, choose, later: () => setBoot(null) }
    : null;

  return { changed, choice, tooLarge, dismissTooLarge: () => setTooLarge(null) };
}
