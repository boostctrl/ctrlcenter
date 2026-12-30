"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ACCOUNT_PREF_KEYS, DASHBOARD_KEYS, type AccountPrefs, type PrefTimes, type ReplacedChoices } from "@/lib/account-prefs-keys";
import { DASHBOARD_KEY, FAVORITES_KEY, PREFS_KEY } from "@/lib/prefs";
import {
  addPending,
  copyIsFor,
  dashboardOf,
  pageIsLeaving,
  pendingFrom,
  putLocalPrefs,
  mergedPending,
  readNotKept,
  readRefused,
  writeNotKept,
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
import { droppedChoices, droppedPrefs, sinceSent } from "@/lib/account-prefs-merge";
import { fingerprint } from "@/lib/fingerprint";
import { QUIET_MS, watchForUse, type PageUse } from "./whenFree";

// How long after a change it's sent: a slider dragged or a theme tuned
// sends once, when it settles.
const SEND_AFTER_MS = 800;
// How long after a send that failed it's tried again, the page left open
// (#1022): soon at first, as most failures are a blip or a restart (#1110),
// then every half minute.
const RETRY_AFTER_MS = [5_000, 15_000, 30_000];
// A page left open asks the account for its copy again (#1057): when it's
// come back to, and each minute while it's in sight, for a wall tablet
// nobody switches away from; never twice within a few seconds. What another
// device changed shows in place (#1110).
const REFRESH_EVERY_MS = 60_000;
const REFRESH_GAP_MS = 15_000;

// Whether anything is pinned, by the favorites as they're kept.
const hasPins = (kept: string | undefined): boolean => kept !== undefined && kept !== "[]";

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
// #1024), as this page, or one before it, loaded or sent it.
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
// things settle and sends the keys that differ. `show` reads that copy into
// the page again, after a change of another device's is put in it, and
// `redraw` has the server draw the page again; both the same function
// however often the page renders.
export function useAccountSync(accountId: string | null, show: () => void, redraw: () => void) {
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
  // Of those, which of the dashboard's single choices a merge left out, and
  // the start board kept, so the page can name them (#1056).
  const [replacedChoices, setReplacedChoices] = useState<ReplacedChoices | null>(null);
  // Whether My account has shown it (#1110).
  const [replacedSeen, setReplacedSeen] = useState(false);

  // Sends wait their turn, so they reach the server in the order they were
  // made (#654).
  const line = useRef<Promise<unknown>>(Promise.resolve());
  // A key the account refused as too large, with the value refused (its
  // fingerprint): it stays in this browser, and the rest still go (#654).
  // Remembered across loads, so it isn't sent again until it changes (#1053).
  const setAside = useRef<Record<string, string>>({});

  // Tries a failed send again later, unless something sends sooner; and how
  // many in a row have failed.
  const failures = useRef(0);
  const retryRef = useRef<() => void>(() => {});
  const retry = useCallback(() => retryRef.current(), []);

  // Changes that waited (#1024), with the value that waited: a send of it
  // failed, or an earlier page here left it. One goes with what it was
  // changed from, so a newer one made elsewhere meanwhile isn't undone. A
  // change made since is fresh, and goes as one: the latest made wins. But
  // favorites and the dashboard always say what they were changed from
  // (#1110), and the account merges them with whatever it was given since:
  // a second pin made before the first was sent took the whole list along,
  // over one pinned on a phone.
  const waited = useRef<Record<string, string | null>>({});

  // A change made here the account didn't keep (#1024, #1056): each key,
  // with what this browser held for it once the account's was shown, `at`,
  // the whole copy then, and which of the dashboard's single choices and of
  // the preferences it was to, where known. Said until My account has shown
  // it (`seen`, #1110: one found on the home page was never said), on
  // whatever page that is, and from then until it's put away or something is
  // changed here.
  const notKept = useRef<{ keys: Map<string, string | null>; at: AccountPrefs; choices: ReplacedChoices | null; seen: boolean } | null>(null);
  // Says what's not kept, as notKept holds it now, and keeps it for the next
  // page while it's still to be read.
  const sayNotKept = useCallback(() => {
    const was = notKept.current;
    if (was?.choices) {
      const { start, mine, prefs } = was.choices;
      const left: ReplacedChoices = {
        ...(was.keys.has(DASHBOARD_KEY) && start !== undefined ? { start } : {}),
        ...(was.keys.has(DASHBOARD_KEY) && mine ? { mine } : {}),
        ...(was.keys.has(PREFS_KEY) && prefs?.length ? { prefs } : {}),
      };
      was.choices = Object.keys(left).length > 0 ? left : null;
    }
    setReplacedKeys(was ? [...was.keys.keys()] : null);
    setReplacedChoices(was?.choices ?? null);
    setReplacedSeen(was?.seen ?? false);
    if (accountId) writeNotKept(accountId, was && !was.seen ? { keys: [...was.keys.keys()], choices: was.choices } : null);
  }, [accountId]);
  const markNotKept = useCallback(
    (keys: readonly string[], choices: ReplacedChoices | null = null) => {
      const local = readLocalPrefs();
      const was = notKept.current;
      const all = was?.keys ?? new Map<string, string | null>();
      for (const k of keys) all.set(k, local[k as keyof AccountPrefs] ?? null);
      const prefs = [...new Set([...(was?.choices?.prefs ?? []), ...(choices?.prefs ?? [])])];
      notKept.current = {
        keys: all,
        at: local,
        choices: was?.choices || choices ? { ...was?.choices, ...choices, ...(prefs.length ? { prefs } : {}) } : null,
        seen: false,
      };
      sayNotKept();
    },
    [sayNotKept]
  );
  // Something changed here since: read, the notice ends; still to be read, it
  // ends for what's been chosen again here, which is the answer to it.
  const changedSinceNotKept = useCallback(() => {
    const was = notKept.current;
    if (!was) return;
    const local = readLocalPrefs();
    if (Object.keys(prefsDiff(was.at, local)).length === 0) return;
    if (was.seen) notKept.current = null;
    else {
      for (const [k, v] of was.keys) {
        const here = local[k as keyof AccountPrefs] ?? null;
        // From the choices it had to the ones it has: those "left out" of
        // what it had.
        const again =
          k === DASHBOARD_KEY && was.choices
            ? droppedChoices(v, here, v).some((c) => (c === "start" ? was.choices?.start !== undefined : was.choices?.mine))
            : k === PREFS_KEY && was.choices?.prefs
              ? droppedPrefs(v, here, v).some((c) => was.choices?.prefs?.includes(c))
              : v !== here;
        if (again) was.keys.delete(k);
      }
      if (was.keys.size === 0) notKept.current = null;
      else was.at = local;
    }
    sayNotKept();
  }, [sayNotKept]);
  // Where it stands with nothing on its way.
  const settledState = () => (Object.keys(setAside.current).length > 0 ? "too-large" : notKept.current ? "replaced" : "saved");
  // My account has shown it: other pages needn't.
  const seeNotKept = useCallback(() => {
    if (!notKept.current || notKept.current.seen) return;
    notKept.current.seen = true;
    sayNotKept();
  }, [sayNotKept]);
  // It's been read, and put away.
  const dismissNotKept = useCallback(() => {
    if (!notKept.current) return;
    notKept.current = null;
    sayNotKept();
    setState((was) => (was === "replaced" ? settledState() : was));
  }, [sayNotKept]);

  // Has the server draw the page again once nobody's using it, for what it
  // draws from the account: the start board at `/`, and My board.
  // Or loads it, once what's in this browser is no longer this account's.
  const use = useRef<PageUse | null>(null);
  const gone = useRef(false);
  useEffect(() => {
    if (!accountId) return;
    const watch = watchForUse(() => (gone.current ? window.location.reload() : redraw()));
    use.current = watch;
    return () => {
      watch.stop();
      if (use.current === watch) use.current = null;
    };
  }, [accountId, redraw]);

  // Whether this page is still its account's: another may have signed in to
  // this browser since, in another tab, or this one out. Then it keeps and
  // sends nothing more, which would be the other's, and says it isn't in
  // step until it's loaded again, by itself after a few seconds' quiet.
  const ours = useCallback((): boolean => {
    if (!accountId) return false;
    if (copyIsFor(accountId)) return true;
    gone.current = true;
    setState("off");
    use.current?.request(true);
    return false;
  }, [accountId]);

  // Puts these values of the account's in this browser's copy, and shows them
  // in place (#1110): the page used to load again for them, a minute or more
  // later. False, with nothing changed, when storage refused.
  const take = useCallback(
    (values: Record<string, string | null>): boolean => {
      const before = readLocalPrefs()[DASHBOARD_KEY] ?? null;
      if (!putLocalPrefs(values)) return false;
      show();
      const was = notKept.current;
      if (was) {
        was.at = readLocalPrefs();
        for (const [k, v] of Object.entries(values)) if (was.keys.has(k)) was.keys.set(k, v);
      }
      if (DASHBOARD_KEY in values && droppedChoices(values[DASHBOARD_KEY], before, values[DASHBOARD_KEY]).length > 0) use.current?.request();
      return true;
    },
    [show]
  );

  const sendNow = useCallback(
    async (keepalive: boolean): Promise<SendResult> => {
      const base = held.current;
      if (base === null || !accountId) return "ok";
      if (!ours()) return "signed-out";
      const here = readLocalPrefs();
      let diff = prefsDiff(scoped(base), scoped(here));
      for (const [k, v] of Object.entries(setAside.current)) {
        if (k in diff && fingerprint(diff[k]) === v) delete diff[k];
        else {
          delete setAside.current[k];
          if (readRefused(accountId)?.key === k) writeRefused(null);
        }
      }
      const keptHere = () => Object.keys(setAside.current).length > 0;
      // Changed here, and put back to what the account has: nothing of it
      // waits (it read "Saving…" from then on, #1110). But where a send of
      // the change failed, it may have got there with only its answer lost,
      // so what it was put back to is sent too.
      const back: Record<string, string | null> = {};
      for (const k of readPending(accountId)) {
        const v = here[k as keyof AccountPrefs] ?? null;
        if (k in diff || v !== (base[k as keyof AccountPrefs] ?? null)) continue;
        if (k in waited.current && k in scoped({ [k]: "" })) diff[k] = v;
        else back[k] = v;
      }
      if (Object.keys(back).length > 0) settlePending(accountId, back, times.current);
      if (Object.keys(diff).length === 0) {
        // Nothing to send: another device's change kept over one made here
        // stays said (#1024).
        failures.current = 0;
        setState(settledState());
        return "ok";
      }
      // A retry of what couldn't be sent says nothing new until it goes
      // (#1059): a screen reader heard it twice a minute.
      setState((was) => (was === "unsent" || was === "signed-out" ? was : "saving"));
      addPending(accountId, Object.keys(diff), base, times.current);
      // With what each that waited was changed from, and the account's time
      // for it then, so one changed since on another device isn't undone
      // (#1024, #1055). Favorites and the dashboard say so each time, where
      // the time is known, to be merged (`waited`, above), and which of them
      // are fresh, so a start board chosen just now stays.
      const from = (d: Record<string, string | null>) => {
        const known = pendingFrom(accountId, Object.keys(d));
        const out: { base: Record<string, string | null>; at: Record<string, number>; fresh: string[] } = { base: {}, at: {}, fresh: [] };
        for (const [k, v] of Object.entries(d)) {
          const tried = k in waited.current;
          const fresh = !tried || waited.current[k] !== v;
          const merges = (DASHBOARD_KEYS as readonly string[]).includes(k) && k in known.base && k in known.at;
          if (fresh && !merges) continue;
          if (k in known.base) out.base[k] = fresh && tried ? sinceSent(known.base[k], waited.current[k], v) : known.base[k];
          if (k in known.at) out.at[k] = known.at[k];
          if (fresh) out.fresh.push(k);
        }
        return out;
      };
      let { result, message, conflicts, merged, replaced, changed } = await sendPrefs("PATCH", diff, { keepalive, ...from(diff) });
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
        ({ result, message, conflicts, merged, replaced, changed } = await sendPrefs("PATCH", diff, { keepalive, ...from(diff) }));
      }
      if (result === "ok") {
        failures.current = 0;
        // A key the account had another change to since (#1024) wasn't
        // made, and one to favorites or the dashboard was merged with the
        // other (#1056): this page shows the account's at once (#1110), and
        // says what wasn't kept, a start board or My board the merge left
        // out with it. One changed again here while this was out stays as it
        // is here: a plain one is then a change from what the account holds
        // now, and goes next; favorites or the dashboard are merged again,
        // from what was sent. One the account already holds as it is here
        // was made, as good as, as what the account holds.
        const local = readLocalPrefs();
        const theirs: Record<string, string | null> = { ...conflicts, ...merged };
        const other = (k: string) => (theirs[k] ?? undefined) !== local[k as keyof AccountPrefs];
        const newer = Object.keys(conflicts ?? {}).filter(other);
        const mixed = Object.keys(merged ?? {}).filter(other);
        const lost = mixed.filter((k) => replaced?.includes(k));
        // Which of the dashboard's choices, with the start board kept, and of
        // the preferences, from what each was changed from here, before
        // that's moved on; and none that was put back to that.
        const from0 = pendingFrom(accountId, Object.keys(diff)).base;
        const unmade = (k: string) => k in from0 && from0[k] === (diff[k] ?? null);
        const lostChoices: ReplacedChoices = {};
        let lostNames: string[] = [];
        if (lost.includes(DASHBOARD_KEY)) {
          lostNames = droppedChoices(from0[DASHBOARD_KEY] ?? null, diff[DASHBOARD_KEY] ?? null, theirs[DASHBOARD_KEY] ?? null);
          if (lostNames.includes("mine")) lostChoices.mine = true;
          if (lostNames.includes("start")) {
            try {
              const kept = JSON.parse(theirs[DASHBOARD_KEY] ?? "null") as { start?: unknown } | null;
              lostChoices.start = kept && typeof kept.start === "string" && kept.start ? kept.start : null;
            } catch {
              lostChoices.start = null;
            }
          }
        }
        if (newer.includes(PREFS_KEY)) lostChoices.prefs = droppedPrefs(from0[PREFS_KEY] ?? null, diff[PREFS_KEY] ?? null, theirs[PREFS_KEY] ?? null);
        const left = [...newer, ...mixed];
        const pick = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, theirs[k] ?? null]));
        const made = Object.fromEntries(
          Object.entries(diff)
            .filter(([k]) => !left.includes(k))
            .map(([k, v]) => [k, k in theirs ? theirs[k] : v])
        );
        // What this page may show now: not what's been changed again here,
        // nor anything on a page about to go (sign-out puts this browser's
        // copy away). Where storage refuses, it's left for the next load.
        const as = (k: string) => (local[k as keyof AccountPrefs] ?? null) === (diff[k] ?? null);
        const going = pageIsLeaving();
        const shown = going ? [] : left.filter(as);
        const again = going ? [] : left.filter((k) => !as(k));
        // From what the account held as this page knew it now, not as it was
        // when this went: another device's change may have been shown since.
        const heldNow = () => held.current ?? base;
        held.current = applied(heldNow(), { ...made, ...pick(shown), ...pick(again) });
        const showing = shown.length === 0 || take(pick(shown));
        const kept = showing ? [...shown, ...again] : again;
        if (!showing) held.current = applied(heldNow(), Object.fromEntries(shown.map((k) => [k, base[k as keyof AccountPrefs] ?? null])));
        // With the account's times for them; an answer without any is from
        // a version that keeps none, and the page stops counting on them.
        if (!changed) times.current = null;
        else if (times.current) {
          for (const k of [...Object.keys(made), ...kept]) times.current[k as keyof PrefTimes] = changed[k as keyof PrefTimes] ?? 0;
        }
        const mergeAgain = again.filter((k) => mixed.includes(k));
        settlePending(accountId, { ...made, ...pick(kept.filter((k) => !mergeAgain.includes(k))) }, times.current);
        const unshown = left.filter((k) => !kept.includes(k));
        const stillMixed = mixed.filter((k) => mergeAgain.includes(k) || unshown.includes(k));
        mergedPending(
          accountId,
          Object.fromEntries(stillMixed.map((k) => [k, diff[k]])),
          lost.filter((k) => unshown.includes(k)),
          unshown.includes(DASHBOARD_KEY) ? lostNames : []
        );
        for (const k of [...Object.keys(made), ...kept]) delete waited.current[k];
        if (!keptHere()) {
          setTooLarge(null);
          writeRefused(null);
        }
        // Said once it's shown: a plain one changed again here is on its way,
        // and what it was before is nobody's loss.
        const dropped = [
          ...newer.filter((k) => shown.includes(k) && (k === PREFS_KEY ? (lostChoices.prefs?.length ?? 0) > 0 : !unmade(k))),
          ...lost,
        ].filter((k) => kept.includes(k));
        if (dropped.length > 0) {
          const { start, mine, prefs } = lostChoices;
          markNotKept(dropped, {
            ...(dropped.includes(DASHBOARD_KEY) && start !== undefined ? { start } : {}),
            ...(dropped.includes(DASHBOARD_KEY) && mine ? { mine } : {}),
            ...(dropped.includes(PREFS_KEY) && prefs ? { prefs } : {}),
          });
        }
        // Still pending: changed again while this was out, and on its way.
        // Not kept is said in place of "saved", never of "saving": it read
        // "Saved to your account" with a change on its way (#1044).
        const waiting = readPending(accountId).some((k) => !(k in setAside.current) && !unshown.includes(k));
        setState(keptHere() ? "too-large" : waiting ? "saving" : settledState());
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
    [accountId, scoped, ours, retry, take, markNotKept]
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
      const wait = RETRY_AFTER_MS[Math.min(failures.current++, RETRY_AFTER_MS.length - 1)];
      timer.current = setTimeout(() => void send(), wait);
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
    // saved meanwhile (#1024), or was on an earlier page and is still to be
    // read (#1110).
    const unread = readNotKept(accountId);
    if (unread) markNotKept(unread.keys, unread.choices);
    if (b.replaced) markNotKept(b.replacedKeys ?? [], b.replacedChoices ?? null);
    if (unread || b.replaced) setState("replaced");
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
  // asks the account for its copy when it's come back to, and each minute
  // while in sight; what that holds that this page doesn't know of, beyond a
  // change of its own still to go, shows in place (#1110), once nothing has
  // been pressed for a few seconds.
  useEffect(() => {
    if (!syncing || !accountId) return;
    let stopped = false;
    let lastCheck = Date.now();
    let next: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      clearTimeout(next);
      // Too soon: looked at once it isn't, not at the next minute's look.
      const early = REFRESH_GAP_MS - (Date.now() - lastCheck);
      if (early > 0) {
        next = setTimeout(() => {
          if (!document.hidden) void check();
        }, early);
        return;
      }
      await look();
    };
    const look = async () => {
      clearTimeout(next);
      lastCheck = Date.now();
      // After any send in line, so what this page sent is what it holds.
      await line.current;
      const was = held.current;
      if (was === null || stopped || !ours()) return;
      const copy = await readAccountCopy();
      // Unread: the next look tells.
      if (copy === undefined || stopped || !ours()) return;
      const theirs = copy.values ?? {};
      // A send of this page's landed meanwhile: looked at again.
      if (held.current !== was) {
        void check();
        return;
      }
      // A key the account holds as this page does may have changed and
      // come back meanwhile (#1055): its time now is what a change made
      // here is made from.
      const now = times.current;
      if (now && copy.changed) {
        for (const k of ACCOUNT_PREF_KEYS) if (was[k] === theirs[k]) now[k] = copy.changed[k] ?? 0;
      }
      const waiting = new Set([...readPending(accountId), ...Object.keys(setAside.current)]);
      const news = Object.fromEntries(Object.entries(prefsDiff(scoped(was), scoped(theirs))).filter(([k]) => !waiting.has(k)));
      // A first pin brings the board its Favorites card, and the last one
      // gone takes it away, moving what's under it (#1362): that waits until
      // nobody's using the page. The rest doesn't.
      const comesOrGoes = FAVORITES_KEY in news && hasPins(was[FAVORITES_KEY]) !== hasPins(theirs[FAVORITES_KEY]) && document.querySelector('[data-board-cards="favorites"]') !== null;
      if (comesOrGoes && !free()) {
        delete news[FAVORITES_KEY];
        once(free);
      }
      if (Object.keys(news).length === 0 || pageIsLeaving()) return;
      if (!quiet()) {
        once(quiet);
        return;
      }
      // Known as the account's before it's shown, so it isn't sent back.
      held.current = applied(was, news);
      if (!take(news)) {
        held.current = was;
        return;
      }
      if (now && copy.changed) for (const k of Object.keys(news)) now[k as keyof PrefTimes] = copy.changed[k as keyof PrefTimes] ?? 0;
    };
    const quiet = () => !use.current || use.current.quiet();
    const free = () => !use.current || use.current.free();
    // There's something to show, once the page is quiet, or free: what the
    // account has by then, asked for again, as another tab may have changed it.
    const once = (may: () => boolean) => {
      clearTimeout(next);
      next = setTimeout(() => (may() ? void look() : once(may)), QUIET_MS);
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
      stopped = true;
      clearTimeout(next);
      clearInterval(every);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [syncing, accountId, scoped, ours, take]);

  const changed = useCallback(() => {
    if (held.current === null || !accountId || !ours()) return;
    // Marked pending at once, so a reload before the send keeps it (#654).
    changedSinceNotKept();
    const keys = Object.keys(prefsDiff(scoped(held.current), scoped(readLocalPrefs())));
    addPending(accountId, keys, held.current, times.current);
    if (keys.some((k) => !(k in setAside.current))) setState("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void send(), SEND_AFTER_MS);
  }, [send, accountId, scoped, ours, changedSinceNotKept]);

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
    replacedChoices,
    replacedSeen,
    seeNotKept,
    dismissNotKept,
  };
}
