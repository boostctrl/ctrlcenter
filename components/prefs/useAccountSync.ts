"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ACCOUNT_PREF_KEYS, type AccountPrefs, type PrefTimes } from "@/lib/account-prefs-keys";
import {
  addPending,
  dashboardOf,
  pendingFrom,
  fingerprint,
  mergedPending,
  readRefused,
  writeRefused,
  prefsDiff,
  readAccountCopy,
  readLocalPrefs,
  readPending,
  registerPrefsFlush,
  sendPrefs,
  sendable,
  settlePending,
  type SendResult,
} from "@/lib/account-prefs-client";
import { droppedChoice } from "@/lib/account-prefs-merge";
import { watchForUse, type FreeReload } from "./reloadWhenFree";

// How long after a change it's sent: a slider dragged or a theme tuned
// sends once, when it settles.
const SEND_AFTER_MS = 800;
// A browser refuses a keepalive request's body past 64 KiB: a bigger send
// as the page goes is made without it, and if it's cut short, the change
// is still pending and goes again from the next page (#654).
const KEEPALIVE_MAX = 60_000;
// How long after a send that failed it's tried again, the page left open
// (#1022).
const RETRY_AFTER_MS = 30_000;
// A page left open asks the account for its copy again (#1057): when it's
// come back to, and now and then while it's in sight, for a wall tablet
// nobody switches away from; never twice within a few seconds. When the
// account had a change from another device, the page loads again to show
// it, as a load would, once nobody's using it (reloadWhenFree.ts).
const REFRESH_EVERY_MS = 5 * 60_000;
const REFRESH_GAP_MS = 15_000;

// `from` with the sent changes made.
const applied = (from: AccountPrefs, diff: Record<string, string | null>): AccountPrefs => {
  const out: AccountPrefs = { ...from };
  for (const [k, v] of Object.entries(diff)) {
    if (v === null) delete out[k as keyof AccountPrefs];
    else out[k as keyof AccountPrefs] = v;
  }
  return out;
};

// Where this page's changes stand with the account, for the page to say
// (#1022): in step ("saved"), on their way ("saving"), kept here because
// the account couldn't be reached and sent when it can be ("unsent"), some
// kept here because it's more than an account keeps ("too-large"), or not
// syncing on this page, the account's copy unread ("off").
// Also: this page's session is over, so nothing goes until the account
// signs in again ("signed-out"), and a change made here that waited was
// left for one the account had from another device meanwhile ("replaced",
// #1024), as the page loaded or as it was sent.
// Before the page knows ("checking"), it says nothing, so it doesn't say
// saved with a change still waiting (#1044).
export type AccountSyncState = "checking" | "saved" | "saving" | "unsent" | "too-large" | "off" | "signed-out" | "replaced";

// Which keys are still to reach the account, and which of those are kept
// in this browser as more than it holds (#1043).
export type Waiting = { keys: readonly string[]; kept: readonly string[] };
export const NOTHING_WAITING: Waiting = { keys: [], kept: [] };

// Keeps a signed-in account's preferences in step with the server (#637).
// The page arrived with the account's copy already in this browser
// (mirrorAccountPrefs); from then on each change is sent shortly after it is
// made, and before the page goes or the person signs out. Call `changed`
// whenever a preference may have changed: it reads the browser's copy once
// things settle and sends the keys that differ.
export function useAccountSync(accountId: string | null) {
  // What the server holds, as far as this page knows; null while not
  // syncing (a visitor, or storage refused).
  const held = useRef<AccountPrefs | null>(null);
  // When each of those last changed, by the account's clock (#1055), kept
  // in step with them, so a change made here records the time of what it
  // was changed from; null where the page wasn't told.
  const times = useRef<PrefTimes | null>(null);
  // Whether this browser kept its own look and settings for the account
  // when the page loaded, so only the dashboard is synced (#1020).
  const keepsOwn = useRef(false);
  // `values`, as much of them as this page may send now.
  const scoped = useCallback(
    (values: AccountPrefs) => (accountId ? sendable(accountId, keepsOwn.current, values) : values),
    [accountId]
  );
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [syncing, setSyncing] = useState(false);
  const [tooLarge, setTooLarge] = useState<string | null>(null);
  // Whether the size message has been read and put away; the save line
  // still says it (#1023).
  const [tooLargeSeen, setTooLargeSeen] = useState(false);
  const [state, setState] = useState<AccountSyncState>("checking");
  // The keys whose change made here wasn't kept, where known, so the page
  // can name the setting, while that's still to say ("replaced", or with
  // a change on its way); null when there's nothing to say.
  const [replacedKeys, setReplacedKeys] = useState<readonly string[] | null>(null);

  // Sends wait their turn, so they reach the server in the order they were
  // made (#654).
  const line = useRef<Promise<unknown>>(Promise.resolve());
  // A key the account refused as too large, with the value refused (its
  // fingerprint): it stays in this browser, and the rest still go (#654).
  // Remembered across loads, so it isn't sent again until it changes (#1053).
  const setAside = useRef<Record<string, string>>({});

  // Tries a failed send again later, unless something sends sooner.
  const retryRef = useRef<() => void>(() => {});
  const retry = useCallback(() => retryRef.current(), []);

  // Changes that waited (#1024), with the value that waited: a send of it
  // failed, or an earlier page here left it. One goes with what it was
  // changed from, so a newer one made elsewhere meanwhile isn't undone. A
  // change made since is fresh, and goes as one: the latest made wins.
  const waited = useRef<Record<string, string | null>>({});
  // Favorites or the dashboard, whose change that waited the account merged
  // with a newer one (#1056) while this page stays as it was: until it
  // loads again, each send of the key goes as one that waited, from what
  // was sent, so the account merges it again rather than taking this
  // page's list over the merge; and the page loads again once it's free,
  // as for any change from elsewhere (#1057).
  const merging = useRef<Set<string>>(new Set());

  // A change made here the account didn't keep (#1024, #1056), said until
  // something is changed here: the send of what was still waiting as the
  // page loaded, or any later send, doesn't end it (the notice a load gave
  // went to "Saved" as the merge it made was sent). Each key with what this
  // browser held for it then, and `lost` for a start board or My board a
  // merge left out as the page sent it: the sends after that go from what
  // was sent, so the account can't tell again, and it stays said until the
  // page loads again or that key is changed here. `at`: this browser's copy
  // as it was then, to know a change made since.
  const notKept = useRef<{ keys: Map<string, { value: string | null; lost: boolean }>; at: AccountPrefs } | null>(null);
  const markNotKept = useCallback((keys: readonly string[], lost = false) => {
    const local = readLocalPrefs();
    const was = notKept.current?.keys ?? new Map<string, { value: string | null; lost: boolean }>();
    for (const k of keys) was.set(k, { value: local[k as keyof AccountPrefs] ?? null, lost: lost || (was.get(k)?.lost ?? false) });
    notKept.current = { keys: was, at: local };
    setReplacedKeys([...was.keys()]);
  }, []);
  // Something changed here since: the notice ends, but for a start board or
  // My board a merge left out, still chosen here as it was (hiding an app
  // changes the same key, not the choice), while the page waits to load
  // again.
  const changedSinceNotKept = useCallback(() => {
    const was = notKept.current;
    if (!was) return;
    const local = readLocalPrefs();
    if (Object.keys(prefsDiff(was.at, local)).length === 0) return;
    for (const [k, e] of was.keys) {
      const here = local[k as keyof AccountPrefs] ?? null;
      // Whether this browser's start board or My board is another than it
      // was: from the choice it had to the one it has, one "left out" of
      // the choice it had.
      const chosenAgain = droppedChoice(e.value, here, e.value);
      if (!(e.lost && merging.current.has(k) && !chosenAgain)) was.keys.delete(k);
    }
    notKept.current = was.keys.size > 0 ? { keys: was.keys, at: local } : null;
    setReplacedKeys(notKept.current ? [...was.keys.keys()] : null);
  }, []);

  // Loads the page again once nobody's using it, to show what the account
  // holds: the one way it loads again on its own, whatever asks.
  const freeReload = useRef<FreeReload | null>(null);
  const reloadWhenFree = useCallback(() => freeReload.current?.request(), []);
  useEffect(() => {
    if (!accountId) return;
    const watch = watchForUse();
    freeReload.current = watch;
    return () => {
      watch.stop();
      if (freeReload.current === watch) freeReload.current = null;
    };
  }, [accountId]);

  const sendNow = useCallback(
    async (keepalive: boolean): Promise<SendResult> => {
      const base = held.current;
      if (base === null || !accountId) return "ok";
      let diff = prefsDiff(scoped(base), scoped(readLocalPrefs()));
      for (const [k, v] of Object.entries(setAside.current)) {
        if (k in diff && fingerprint(diff[k]) === v) delete diff[k];
        else {
          delete setAside.current[k];
          if (readRefused(accountId)?.key === k) writeRefused(null);
        }
      }
      const keptHere = () => Object.keys(setAside.current).length > 0;
      if (Object.keys(diff).length === 0) {
        // Nothing to send: another device's change kept over one made here
        // stays said until the next change (#1024).
        setState(keptHere() ? "too-large" : notKept.current ? "replaced" : "saved");
        return "ok";
      }
      // A retry of what couldn't be sent says nothing new until it goes
      // (#1059): a screen reader heard it twice a minute.
      setState((was) => (was === "unsent" || was === "signed-out" ? was : "saving"));
      addPending(accountId, Object.keys(diff), base, times.current);
      const big = JSON.stringify({ values: diff }).length > KEEPALIVE_MAX;
      // With what each was changed from, and the account's time for it
      // then, so one changed since on another device isn't undone (#1024,
      // #1055).
      const from = (d: Record<string, string | null>) =>
        pendingFrom(
          accountId,
          Object.keys(d).filter((k) => (k in waited.current && waited.current[k] === d[k]) || merging.current.has(k))
        );
      let { result, message, conflicts, merged, replaced, changed } = await sendPrefs("PATCH", diff, { keepalive: keepalive && !big, ...from(diff) });
      if (result === "too-large") {
        // The largest change stays here; the others are sent without it.
        const largest = Object.keys(diff).sort((a, b) => (diff[b]?.length ?? 0) - (diff[a]?.length ?? 0))[0];
        const said = message ?? "Your choices are more than an account keeps, so they stay in this browser.";
        setAside.current[largest] = fingerprint(diff[largest]);
        // Shown on this page until it's put away, and not again on the next
        // ones: the save line on My account keeps saying it.
        const before = readRefused(accountId);
        writeRefused({ id: accountId, key: largest, hash: setAside.current[largest], message: said });
        setTooLarge(said);
        if (!before || before.key !== largest || before.hash !== setAside.current[largest]) setTooLargeSeen(false);
        const { [largest]: _kept, ...rest } = diff;
        void _kept;
        diff = rest;
        if (Object.keys(diff).length === 0) {
          setState("too-large");
          return "too-large";
        }
        ({ result, message, conflicts, merged, replaced, changed } = await sendPrefs("PATCH", diff, { keepalive: keepalive && !big, ...from(diff) }));
      }
      if (result === "ok") {
        // A key the account had another change to since (#1024) wasn't
        // made: it stays pending, the page says so, and it loads again once
        // it's free, which brings the account's. One to favorites or the
        // dashboard was merged with the other (#1056): it stays pending
        // too, as a change from what was sent, and the page loads again to
        // show the merge; where the merge kept the account's start board or
        // My board over one chosen here, the page says so, as for a
        // conflict, and so does the next load. One the account already
        // holds as it is here was made, as good as, as what the account
        // holds.
        const local = readLocalPrefs();
        const newer = Object.keys(conflicts ?? {}).filter((k) => (conflicts?.[k] ?? undefined) !== local[k as keyof AccountPrefs]);
        const mixed = Object.keys(merged ?? {}).filter((k) => (merged?.[k] ?? undefined) !== local[k as keyof AccountPrefs]);
        const lost = mixed.filter((k) => replaced?.includes(k));
        const left = [...newer, ...mixed];
        const made = Object.fromEntries(
          Object.entries(diff)
            .filter(([k]) => !left.includes(k))
            .map(([k, v]) => [k, merged && k in merged ? merged[k] : conflicts && k in conflicts ? conflicts[k] : v])
        );
        // A merged one, what the account holds now: whatever this page has
        // that isn't that goes again, to be merged again.
        const mergedIn = Object.fromEntries(mixed.map((k) => [k, merged?.[k] ?? null]));
        held.current = applied(applied(base, made), mergedIn);
        // With the account's times for them; an answer without any is from
        // a version that keeps none, and the page stops counting on them.
        if (!changed) times.current = null;
        else if (times.current) {
          for (const k of [...Object.keys(made), ...mixed]) times.current[k as keyof PrefTimes] = changed[k as keyof PrefTimes] ?? 0;
        }
        settlePending(accountId, made, times.current);
        mergedPending(accountId, Object.fromEntries(mixed.map((k) => [k, diff[k]])), lost);
        for (const k of mixed) merging.current.add(k);
        for (const k of Object.keys(made)) {
          delete waited.current[k];
          merging.current.delete(k);
          // What a merge left out, once the account holds what's here: the
          // last of them gone, nothing more to say.
          const was = notKept.current;
          if (was?.keys.get(k)?.lost) {
            was.keys.delete(k);
            if (was.keys.size === 0) notKept.current = null;
          }
        }
        // Never under someone's hands (#1057's rule): the try-out saw a load
        // over an open dialog, and over text being typed, seconds after the
        // page came back online. A page on its way out loads nothing.
        if (left.length > 0 && !keepalive) reloadWhenFree();
        if (!keptHere()) {
          setTooLarge(null);
          writeRefused(null);
        }
        // Still pending: changed again while this was out, and on its way
        // (one left for another change, or merged, is settled on the next load).
        const waiting = readPending(accountId).some((k) => !(k in setAside.current) && !left.includes(k));
        if (newer.length > 0) markNotKept(newer);
        if (lost.length > 0) markNotKept(lost, true);
        setReplacedKeys(notKept.current ? [...notKept.current.keys.keys()] : null);
        // Not kept is said in place of "saved", never of "saving": it read
        // "Saved to your account" with a change on its way (#1044).
        setState(keptHere() ? "too-large" : waiting ? "saving" : notKept.current ? "replaced" : "saved");
      } else if (result === "too-large") setState("too-large");
      else {
        Object.assign(waited.current, diff);
        if (result === "signed-out") setState("signed-out");
        else {
          setState("unsent");
          retry();
        }
      }
      return result;
    },
    [accountId, scoped, retry, reloadWhenFree, markNotKept]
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
    retryRef.current = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void send(), RETRY_AFTER_MS);
    };
  }, [send]);

  useEffect(() => {
    if (!accountId) return;
    const markWaited = () => {
      const local = readLocalPrefs();
      for (const k of readPending(accountId)) waited.current[k] = local[k as keyof AccountPrefs] ?? null;
    };
    const b = window.__ccAccountPrefs;
    if (!b || b.id !== accountId) {
      // The account's copy wasn't brought: this page doesn't sync.
      setState("off");
      return;
    }
    // In step, unless what follows says otherwise.
    setState("saved");
    // A change made here was left, on loading, for one another device
    // saved meanwhile (#1024).
    if (b.replaced) {
      markNotKept(b.replacedKeys ?? []);
      setState("replaced");
    }
    // A value refused as too big on an earlier page, still as it was: not
    // sent again, and said on My account, without the message again.
    const refused = readRefused(accountId);
    if (refused) {
      if (fingerprint(readLocalPrefs()[refused.key as keyof AccountPrefs] ?? null) === refused.hash) {
        setAside.current[refused.key] = refused.hash;
        setTooLarge(refused.message);
        setTooLargeSeen(true);
        setState("too-large");
      } else writeRefused(null);
    }
    times.current = b.changed ? { ...b.changed } : null;
    if (b.state === "own") {
      // This browser keeps its own look and settings for this account
      // (#1020): only the dashboard is synced.
      keepsOwn.current = true;
      held.current = dashboardOf(b.values ?? {});
      if (readPending(accountId).length > 0) {
        markWaited();
        void send();
      }
    } else if (b.state === "upload") {
      // The account had nothing kept: this browser's choices become its,
      // ahead of any change sent after.
      const mine = readLocalPrefs();
      held.current = {};
      setState("saving");
      const put = sendPrefs("PUT", mine).then(({ result, changed }) => {
        if (result === "ok") {
          held.current = mine;
          times.current = changed ?? null;
          // What changed while the PUT was out stays pending.
          settlePending(accountId, Object.fromEntries(ACCOUNT_PREF_KEYS.map((k) => [k, mine[k] ?? null])), times.current);
          setState(readPending(accountId).length > 0 ? "saving" : "saved");
        } else if (result === "too-large") {
          // All at once is too much: sent again key by key, which keeps the
          // biggest here and sends the rest.
          setState("too-large");
          void send();
        } else if (result === "signed-out") setState("signed-out");
        else {
          // Sent again, all of it, from what the account holds: nothing.
          setState("unsent");
          retry();
        }
      });
      line.current = put.catch(() => undefined);
    } else {
      held.current = b.values ?? {};
      // What an earlier page here changed and never had confirmed goes now,
      // as a change that waited.
      if (readPending(accountId).length > 0) {
        markWaited();
        void send();
      }
    }
    setSyncing(true);
    // `send` and `retry` change only with the account: this runs once per account.
  }, [accountId, send, retry, markNotKept]);

  // While in step: sign-out waits for a change still to send, and one made
  // just before the page goes is sent as it goes.
  useEffect(() => {
    if (!syncing) return;
    registerPrefsFlush(() => send());
    const onHide = () => void send(true);
    // Back online: what couldn't be sent goes now.
    const onOnline = () => void send();
    window.addEventListener("pagehide", onHide);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("online", onOnline);
      registerPrefsFlush(null);
      clearTimeout(timer.current);
    };
  }, [syncing, send]);

  // A page left open picks up what other devices changed (#1057): it still
  // said °F and "Saved to your account" a minute after a phone set °C. It
  // asks the account for its copy when it's come back to, and now and then
  // while in sight; when that holds something this page doesn't know of,
  // beyond a change of its own still to go, it loads again once it's free,
  // which brings the account's as any load does and keeps a change waiting
  // here. Only the load waits for the page to be free; the checks go on, so
  // one search typed on a wall tablet doesn't stop it following the account.
  useEffect(() => {
    if (!syncing || !accountId) return;
    let lastCheck = Date.now();
    const check = async () => {
      if (freeReload.current?.waiting() || Date.now() - lastCheck < REFRESH_GAP_MS) return;
      lastCheck = Date.now();
      // After any send in line, so what this page sent is what it holds.
      await line.current;
      const was = held.current;
      if (was === null) return;
      const copy = await readAccountCopy();
      // Unread, or a send of this page's landed meanwhile: the next look
      // tells.
      if (copy === undefined || held.current !== was) return;
      const theirs = copy.values ?? {};
      // A key the account holds as this page does may have changed and come
      // back meanwhile (#1055): its time now is what a change made here
      // is made from.
      const now = times.current;
      if (now && copy.changed) {
        for (const k of ACCOUNT_PREF_KEYS) if (was[k] === theirs[k]) now[k] = copy.changed[k] ?? 0;
      }
      const waiting = new Set([...readPending(accountId), ...Object.keys(setAside.current)]);
      const news = Object.keys(prefsDiff(scoped(was), scoped(theirs))).filter((k) => !waiting.has(k));
      // A change of this page's the account merged with another's (#1056),
      // the page staying as it was: the merge is still to show here.
      const local = readLocalPrefs();
      const unshown = [...merging.current].filter((k) => local[k as keyof AccountPrefs] !== theirs[k as keyof AccountPrefs]);
      if (news.length > 0 || unshown.length > 0) reloadWhenFree();
    };
    const onVisibility = () => {
      if (!document.hidden) void check();
    };
    const onFocus = () => void check();
    const every = setInterval(() => {
      if (!document.hidden) void check();
    }, REFRESH_EVERY_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [syncing, accountId, scoped, reloadWhenFree]);

  const changed = useCallback(() => {
    if (held.current === null || !accountId) return;
    // Marked pending at once, so a reload before the send keeps it (#654).
    changedSinceNotKept();
    const keys = Object.keys(prefsDiff(scoped(held.current), scoped(readLocalPrefs())));
    addPending(accountId, keys, held.current, times.current);
    if (keys.some((k) => !(k in setAside.current))) setState("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void send(), SEND_AFTER_MS);
  }, [send, accountId, scoped, changedSinceNotKept]);

  // The keys a change made here is waiting on, and those of them kept here
  // as too big (#1043), so My account can say which of its sections has
  // one: read again whenever where things stand changes.
  const [waiting, setWaiting] = useState<Waiting>(NOTHING_WAITING);
  useEffect(() => {
    if (!accountId) return;
    const keys = readPending(accountId);
    const kept = Object.keys(setAside.current);
    setWaiting((was) => (was.keys.join() === keys.join() && was.kept.join() === kept.join() ? was : { keys, kept }));
  }, [state, accountId]);

  return {
    changed,
    tooLarge,
    showTooLarge: tooLarge !== null && !tooLargeSeen,
    dismissTooLarge: () => setTooLargeSeen(true),
    state,
    waiting,
    replaced: replacedKeys,
  };
}
