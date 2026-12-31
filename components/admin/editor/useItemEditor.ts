"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { OPEN_AGAIN } from "@/lib/admin-search";
import { replaceAddress } from "@/lib/replace-address";
import { useLeaveGuard, type LeaveGuard } from "../AdminContext";
import { Unreached, UNREACHED, useOnceBack } from "../unreached";
import { ChangedElsewhere, GoneElsewhere } from "./changedElsewhere";
import { afterSave, answered, askedAbout, changedHere, ownSince, type Base, type Shared } from "./elsewhere";
import {
  CLOSED,
  reduce,
  sameTarget,
  type EditorEffect,
  type EditorEvent,
  type EditorState,
  type Target,
} from "./editorMachine";

// One list's in-place editor (#585): which item is open, its draft, the
// autosave of an existing item, the adding of a new one, and the closing
// rules (editorMachine). The list supplies what a draft is and how it is
// stored; everything about when lives here, so Apps, Bookmarks and the pages
// after them behave alike.

// A save that stored part of the draft (`stored`) and refused the rest,
// saying why: a key the service turned down, the rest saved beside the key
// before (#1099). What's next is measured from `stored`, so what it stored
// isn't held as new (#1167's review). `item`: the item as it's stored then,
// where that stored anything and others can change it too.
export class PartlySaved<D> extends Error {
  constructor(
    message: string,
    readonly stored: D,
    readonly item?: unknown
  ) {
    super(message);
  }
}

// How long after the last change an existing item saves, as the settings
// pages do (useAutosave).
export const SAVE_DELAY_MS = 600;
// How long a closed row stays marked "Saved" (rule 4).
const FLASH_MS = 2400;

// `T`: the item as it's stored, for one that others can change while its editor
// is open (`shared`).
export type ItemEditorOptions<D, T = unknown> = {
  // The list's address, which carries the open item as ?edit=<id> (rule 9).
  basePath: string;
  // That address with this item open, or with none, where it says more than
  // which (Boards & widgets' names the board).
  addressOf?: (edit: string | null) => string;
  // The item the address named when the page loaded.
  initialEdit?: string;
  // The section that item opens on, when the address names one.
  initialSection?: string;
  // The address asks for a new item (?add=, #735): its editor opens, from
  // this seed and on this section when there is one, unless the address names
  // an item too.
  initialAdd?: { seed?: D; section?: string };
  // An existing item's draft (null once the item is gone), or a new one's.
  draftOf: (target: Target) => D | null;
  // The section with what a new one still needs, for Add to go to.
  askedOn?: (draft: D) => string | null;
  // What would be stored of a draft: drafts that store alike are alike.
  stored: (draft: D) => unknown;
  // A new item's draft with nothing typed in it, though it differs from the
  // one opened (another service chosen, #881): closing it asks nothing.
  untouched?: (draft: D) => boolean;
  // Why a draft can't be stored, or null.
  validate: (draft: D, target: Target) => string | null;
  // Why an existing item's draft waits for an explicit save (Save now,
  // Close, Ctrl/⌘+S, or a leave) instead of a pause, or null: a change
  // whose save asks "Confirm it's you" took the keyboard mid-typing
  // (#1164). `saved`: the draft as last stored (or as opened), which it
  // differs from. Said in the footer. Closing the tab asks first, as the
  // save can't ask then.
  hold?: (draft: D, saved: D) => string | null;
  // Store an existing item's draft. Rejects with a message to show.
  // `leaving`: the editor is gone (the page left), so nothing can be said
  // to the admin and what can be stored is; `keepalive`: and the request
  // has to outlive the page. `from`: what the draft was made from, with
  // `shared`; then it resolves with the item as it's stored now, and rejects
  // with ChangedElsewhere or GoneElsewhere where it's that.
  save: (id: string, draft: D, opts?: { keepalive?: boolean; leaving?: boolean; from?: Base<T, D> }) => Promise<T | void>;
  // Two people can have the item open (#1529).
  shared?: Shared<T, D> & {
    // The item as this page has it.
    itemOf: (id: string) => T | undefined;
    // Add one that was deleted again, as the draft has it.
    again: (id: string, draft: D, from: Base<T, D>) => Promise<T>;
    // Its editor closed on one that was deleted: it goes from the list.
    onGone: (id: string) => void;
    // The change the page before this one sent as it went, sent again, if there
    // was one: the item as it's stored now, and which of its keys were changed.
    resume?: () => Promise<{ item: T & { id: string }; ours: string[] } | null>;
    // What else to say of adding it again.
    againNote?: (draft: D) => string | null;
  };
  // Add a new item; resolves with its id. `reopen` keeps its editor open on
  // the item as stored (a push check's address only exists once it is), from
  // `draft`, which is what was sent.
  add: (draft: D) => Promise<{ id: string; reopen?: { section?: string; draft: D } }>;
  // What else on the page has a say before a link leaves it (#1183), asked
  // before the open editor is.
  mayLeave?: LeaveGuard;
};

type OpenOptions<D> = {
  // The element the admin pressed, so the page can hold it still (rule 7).
  anchor?: Element | null;
  // Only if this item is still the open one, for what's asked once a save is
  // back.
  from?: string;
  // Start from this draft instead of the stored item's.
  seed?: D;
  section?: string;
  // The field the keyboard goes to, by its data-field.
  field?: string;
};

// The field of an open editor named in the address (?field=, #875), by its
// data-field.
const fieldIn = (editor: Element, name: string | undefined) =>
  name ? editor.querySelector<HTMLElement>(`[data-editor-pane] [data-field="${CSS.escape(name)}"]:not(:disabled)`) : null;

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// The item the address names now.
export const editInAddress = () => new URLSearchParams(window.location.search).get("edit");

// The list's address with this item open, or none.
const listAddress = <D, T>({ basePath, addressOf }: ItemEditorOptions<D, T>, edit: string | null): string =>
  addressOf ? addressOf(edit) : edit === null ? basePath : `${basePath}?edit=${encodeURIComponent(edit)}`;

// What an editor asks when its item isn't as it has it any more: one of the two
// for each field, or whether to add it again.
// `name` is what the item is called, or was before both renamed it, and `rest`
// whether more was changed here than what's asked about.
export type Elsewhere = { name?: string } & (
  | { gone: false; fields: { id: string; label: string; newer: string; mine: string; icon: boolean }[]; rest: boolean; choose: (keep: "mine" | "newer") => void }
  | { gone: true; note: string | null; again: () => void; leave: () => void }
);

// What an item is called, one with no name of its own not being.
const nameOf = (item: unknown): string | undefined => (item as { name?: string } | undefined)?.name || undefined;

export function useItemEditor<D, T = unknown>(options: ItemEditorOptions<D, T>) {
  const router = useRouter();
  const opts = useRef(options);
  useEffect(() => {
    opts.current = options;
  });

  const [state, setState] = useState<EditorState>(CLOSED);
  const stateRef = useRef(state);
  const [draft, setDraft] = useState<D | null>(null);
  // Whether the last save that failed never reached the server.
  const [away, setAway] = useState(false);
  const draftRef = useRef<D | null>(null);
  const [section, setSection] = useState("");
  const keyOf = (d: D) => JSON.stringify(opts.current.stored(d));
  // The stored form of the draft as last saved (or as opened), and that
  // draft, for what's held (#1164).
  const savedKey = useRef("");
  const savedDraft = useRef<D | null>(null);
  // The item that draft was made from, with `shared`: null for one this page has
  // only just added, till it's needed.
  const savedItem = useRef<T | null>(null);
  const fromOf = (id: string): Base<T, D> | undefined => {
    savedItem.current ??= opts.current.shared?.itemOf(id) ?? null;
    return savedItem.current === null || savedDraft.current === null ? undefined : { item: savedItem.current, draft: savedDraft.current };
  };
  // The drafts sent since the last save that was answered, any of which may
  // have been stored: its answer can be what didn't come.
  const unheard = useRef<D[]>([]);
  const madeFrom = ({ item, draft: d }: Base<T, D>) => {
    savedItem.current = item;
    savedDraft.current = d;
    savedKey.current = keyOf(d);
  };
  // What a save was refused for, while it's asked about, and what the draft was
  // made from.
  const [refusal, setRefusal] = useState<{ why: ChangedElsewhere<T>; from: Base<T, D> } | null>(null);
  const heldOf = (d: D): string | null => (savedDraft.current === null ? null : (opts.current.hold?.(d, savedDraft.current) ?? null));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The last change came from a field that saves once it's left (`typing`).
  const typing = useRef(false);
  const inFlight = useRef(false);
  // An existing item's save while it's out, for leaving the page to wait on
  // (#1093).
  const flight = useRef<Promise<unknown> | null>(null);
  // The row marked "Saved" for a moment after its editor closed.
  const [flashId, setFlashId] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // What the next render has to do to the page: keep a pressed row still,
  // bring a new editor into view, or hand the focus back to a row.
  const after = useRef<{
    anchorTop?: number;
    reveal?: boolean;
    focusRow?: string;
    focusEditor?: boolean;
    field?: string;
    focusOpener?: boolean;
  } | null>(null);
  // Bumped to do it with nothing else to draw.
  const [, setDraws] = useState(0);
  // What opened a new item's editor ("Connect a service", "New app"), for
  // the keyboard to go back to when it closes unsaved (#881): with no row
  // of its own to return to, focus fell to the page, which stayed scrolled
  // wherever the editor had been.
  const opener = useRef<HTMLElement | null>(null);
  const seed = useRef<OpenOptions<D> | null>(null);
  // Whether this page pushed the ?edit= entry the address is on.
  const pushed = useRef(false);
  // Whether the address last changed by Back or Forward, which says for itself
  // what opens and closes.
  const popped = useRef(false);
  const mounted = useRef(true);

  const syncUrl = useCallback((target: Target | null) => {
    if (typeof window === "undefined") return;
    const base = opts.current.basePath;
    const want = listAddress(opts.current, target?.kind === "item" ? target.id : null);
    if (window.location.pathname !== base) return;
    if (window.location.pathname + window.location.search === want) return;
    if (target?.kind === "item") {
      // An entry already naming this item is the one it opened on (a link
      // with ?section=, #613): tidied in place, not pushed over. Pushing
      // over it would make Close go Back to it, and that opens it again.
      // One that names another, which the page was opened on, too: Close went
      // Back to that one, and opened it again (#1529's try-out).
      const named = editInAddress() !== null;
      if (pushed.current || named) replaceAddress(want);
      else {
        window.history.pushState(null, "", want);
        pushed.current = true;
      }
    } else if (pushed.current) {
      // Closing takes back the entry opening made, so Back isn't left with a
      // press that does nothing.
      pushed.current = false;
      window.history.back();
    } else {
      replaceAddress(want);
    }
  }, []);

  const flash = useCallback((id: string) => {
    setFlashId(id);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashId(null), FLASH_MS);
  }, []);

  // Declared before dispatch, which runs effects that save, and can raise a
  // further event of its own.
  const saveNowRef = useRef<() => void>(() => {});
  const sectionRef = useRef(section);
  const dispatchRef = useRef<(event: EditorEvent) => void>(() => {});

  const dispatch = useCallback(
    (event: EditorEvent) => {
      const [next, effects] = reduce(stateRef.current, event);
      stateRef.current = next;
      setState(next);
      for (const fx of effects) run(fx);

      function run(fx: EditorEffect) {
        if (fx.type === "flush") {
          saveNowRef.current();
          return;
        }
        const { leave, closed, changed, gone } = fx;
        if (timer.current) clearTimeout(timer.current);
        typing.current = false;
        if (closed?.kind === "item" && changed) flash(closed.id);
        if (leave.to === "open") {
          const from = seed.current;
          seed.current = null;
          const d = from?.seed ?? opts.current.draftOf(leave.target);
          if (!d) {
            // The item went away (deleted elsewhere): there is nothing to open.
            dispatchRef.current({ type: "leave", leave: { to: "close" } });
            return;
          }
          draftRef.current = d;
          setDraft(d);
          savedKey.current = keyOf(d);
          savedDraft.current = d;
          savedItem.current = (leave.target.kind === "item" && opts.current.shared?.itemOf(leave.target.id)) || null;
          unheard.current = [];
          setRefusal(null);
          setSection(from?.section ?? "");
          opener.current = leave.target.kind === "new" && from?.anchor instanceof HTMLElement ? from.anchor : null;
          after.current = {
            anchorTop: from?.anchor?.getBoundingClientRect().top,
            reveal: true,
            focusEditor: true,
            field: from?.field,
          };
          syncUrl(leave.target);
        } else {
          draftRef.current = null;
          setDraft(null);
          if (leave.to === "close") {
            if (closed?.kind === "item") after.current = gone ? { focusOpener: true } : { focusRow: closed.id };
            else if (closed?.kind === "new") after.current = { focusOpener: true };
            syncUrl(null);
          } else {
            router.push(leave.href);
          }
        }
        if (gone && closed?.kind === "item") opts.current.shared?.onGone(closed.id);
      }
    },
    // keyOf and the refs are stable in effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flash, router, syncUrl]
  );

  // What was done elsewhere that a save was refused for, kept to be asked about.
  // A change that's only this editor's own, from a save whose answer never came,
  // is no question: "own", and the draft is made from it now.
  const refusedFor = (e: unknown, from: Base<T, D> | undefined, target: Target): "changed" | "gone" | "own" | null => {
    if (e instanceof GoneElsewhere) return "gone";
    if (!(e instanceof ChangedElsewhere) || !from) return null;
    const { shared } = opts.current;
    const d = draftRef.current;
    if (!mounted.current || !shared || d === null || !sameTarget(stateRef.current.open, target)) return "changed";
    const since = ownSince<T, D>(shared, from, unheard.current, e);
    const asked = askedAbout(shared, since.base, d, since.refused);
    if (asked.length > 0) {
      setRefusal({ why: since.refused, from: since.base });
      return "changed";
    }
    const next = answered(shared, since.base, d, e.now as T, [], "mine");
    madeFrom(next.base);
    drawNow(next.draft);
    return "own";
  };

  // Draw a draft that has more in it than was typed, before anything else is: a
  // key pressed on the form as it was put back what had been changed elsewhere,
  // and saved that (#1529's try-out).
  const drawNow = (d: D) => {
    draftRef.current = d;
    if (mounted.current) flushSync(() => setDraft(d));
  };

  // `d` is saved: what's changed next is measured from it, and with `shared`,
  // from the item as it's stored (`item`), what was changed elsewhere with it.
  // Whether anything was.
  const tookIn = (target: Target, d: D, from: Base<T, D> | undefined, item: T | void | undefined): boolean => {
    const { shared } = opts.current;
    const now = draftRef.current;
    if (!sameTarget(stateRef.current.open, target)) return false;
    unheard.current = [];
    if (!shared || !from || !item || now === null) {
      savedKey.current = keyOf(d);
      savedDraft.current = d;
      return false;
    }
    const next = afterSave(shared, from, d, now, item);
    madeFrom(next.base);
    if (next.taken) drawNow(next.draft);
    return next.taken;
  };

  const saveNow = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    const st = stateRef.current;
    const d = draftRef.current;
    if (!st.open || st.open.kind !== "item" || d === null || inFlight.current || st.elsewhere) return;
    const target = st.open;
    const key = keyOf(d);
    if (key === savedKey.current || opts.current.validate(d, target)) return;
    inFlight.current = true;
    dispatch({ type: "saveStarted" });
    const settle = (event: EditorEvent) => {
      inFlight.current = false;
      // The editor moved on (a discard) while the save was out.
      if (!mounted.current || !sameTarget(stateRef.current.open, target)) return;
      dispatch(event);
    };
    const from = fromOf(target.id);
    const out = from ? opts.current.save(target.id, d, { from }) : opts.current.save(target.id, d);
    flight.current = out;
    const stored = (also: boolean) => {
      const now = draftRef.current;
      const dirty = now !== null && keyOf(now) !== savedKey.current;
      const waiting = stateRef.current.pending !== null;
      // Held or not as it differs from what was just stored: a rename
      // typed while a new address was saved goes on a pause (#1164).
      const held = dirty && now ? heldOf(now) : null;
      settle({ type: "saveSucceeded", dirty, held, ...(also && { also }) });
      // Typed on while the save was out: that goes after its own pause,
      // unless a leave is waiting (the machine asks for it at once).
      if (dirty && !waiting && !held && !typing.current && mounted.current && sameTarget(stateRef.current.open, target)) {
        timer.current = setTimeout(() => saveNowRef.current(), SAVE_DELAY_MS);
      }
    };
    out.then(
      (item) => stored(tookIn(target, d, from, item)),
      (e: unknown) => {
        const what = refusedFor(e, from, target);
        if (what === "own") return stored(false);
        if (what) return settle({ type: "elsewhere", what });
        if (e instanceof PartlySaved) tookIn(target, e.stored as D, from, e.item as T | undefined);
        else if (sameTarget(stateRef.current.open, target)) unheard.current.push(d);
        // Typed on while the save was out: that's saved after its own
        // pause, as after a success, unless a leave is waiting (the
        // machine asks for it at once). The failure was the draft before's.
        const now = draftRef.current;
        const dirty = now !== null && keyOf(now) !== key;
        const waiting = stateRef.current.pending !== null;
        // A refusal can end a hold (a key turned down isn't sent again).
        const held = now ? heldOf(now) : null;
        const lost = e instanceof Unreached;
        setAway(lost);
        // One that waits to be asked for, or that a leave waits on, isn't said
        // to go by itself.
        settle({ type: "saveFailed", message: lost && !held && !waiting ? UNREACHED : e instanceof Error ? e.message : "", dirty, held });
        if (dirty && !waiting && !held && !typing.current && mounted.current && sameTarget(stateRef.current.open, target)) {
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => saveNowRef.current(), SAVE_DELAY_MS);
        }
      }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);
  useEffect(() => {
    saveNowRef.current = saveNow;
    dispatchRef.current = dispatch;
  }, [saveNow, dispatch]);
  useOnceBack(away && state.save === "error" && state.open?.kind === "item" && !state.held, saveNow);
  useEffect(() => {
    sectionRef.current = section;
  }, [section]);

  // Change the draft: to a value, or by a function of the latest one, so two
  // changes batched in one tick compose instead of the second starting from
  // the draft as rendered (#163). An existing item saves after a pause; a new
  // one waits for Add. `typing`: it's from a field where half of what's meant
  // would be acted on, as an app's address is checked once it's saved, so it
  // saves once the field is left (doneTyping, #1474). Closing the editor or
  // leaving the page saves it all the same.
  const update = useCallback(
    (change: D | ((prev: D) => D), how?: { typing?: boolean }) => {
      const st = stateRef.current;
      if (!st.open) return;
      const prev = draftRef.current;
      const next = typeof change === "function" ? (prev === null ? null : (change as (prev: D) => D)(prev)) : change;
      if (next === null) return;
      draftRef.current = next;
      setDraft(next);
      const dirty = keyOf(next) !== savedKey.current && !(st.open.kind === "new" && opts.current.untouched?.(next));
      const invalid = opts.current.validate(next, st.open);
      const held = st.open.kind === "item" && dirty && !invalid ? heldOf(next) : null;
      typing.current = how?.typing ?? false;
      dispatch({ type: "edited", dirty, invalid, held, typing: typing.current });
      if (timer.current) clearTimeout(timer.current);
      if (st.open.kind === "item" && dirty && !invalid && !held && !typing.current && !st.elsewhere) {
        timer.current = setTimeout(() => saveNowRef.current(), SAVE_DELAY_MS);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dispatch]
  );

  // The field was left, or Enter pressed in it: what was typed saves as any
  // other change does.
  const doneTyping = useCallback(() => {
    if (!typing.current) return;
    typing.current = false;
    dispatch({ type: "typed" });
    const st = stateRef.current;
    if (st.open?.kind !== "item" || !st.dirty || st.invalid || st.held) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => saveNowRef.current(), SAVE_DELAY_MS);
  }, [dispatch]);

  // What's held can change with no edit: a key Test connection found turned
  // down isn't sent again, so isn't held (#1167). Said, and the pause's save
  // started or stopped, leaving the footer's last word as it was: a no-op
  // edit cleared "Couldn't save" (#1164's review).
  const recheck = useCallback(() => {
    const st = stateRef.current;
    const d = draftRef.current;
    if (st.open?.kind !== "item" || d === null) return;
    const dirty = keyOf(d) !== savedKey.current;
    const invalid = opts.current.validate(d, st.open);
    const held = dirty && !invalid ? heldOf(d) : null;
    if (held === st.held) return;
    dispatch({ type: "rechecked", held });
    if (timer.current) clearTimeout(timer.current);
    if (dirty && !invalid && !held && !typing.current) timer.current = setTimeout(() => saveNowRef.current(), SAVE_DELAY_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const requestOpen = useCallback(
    (target: Target, how: OpenOptions<D> = {}) => {
      const open = stateRef.current.open;
      if (how.from !== undefined && !(open?.kind === "item" && open.id === how.from)) return;
      seed.current = how;
      dispatch({ type: "leave", leave: { to: "open", target } });
      // Held back (a save first, or a question): the seed waits with it.
    },
    [dispatch]
  );
  const requestClose = useCallback(() => dispatch({ type: "leave", leave: { to: "close" } }), [dispatch]);

  const [adding, setAdding] = useState(false);
  const addNow = useCallback(async () => {
    const st = stateRef.current;
    const d = draftRef.current;
    if (st.open?.kind !== "new" || d === null || inFlight.current) return;
    const invalid = opts.current.validate(d, st.open);
    if (invalid) {
      dispatch({ type: "addRefused", invalid });
      // To what it needs, where that's on another section (#1359): said beside
      // Add, with no such field in sight.
      // "" is the first, which is where it opened.
      const at = opts.current.askedOn?.(d);
      if (at && sectionRef.current && at !== sectionRef.current) {
        setSection(at);
        after.current = { focusEditor: true };
        setDraws((n) => n + 1);
      }
      return;
    }
    inFlight.current = true;
    setAdding(true);
    dispatch({ type: "saveStarted" });
    try {
      const added = await opts.current.add(d);
      inFlight.current = false;
      if (!mounted.current) return;
      // Left for another, or for another page, meanwhile: it isn't opened again
      // over that.
      const { pending } = stateRef.current;
      dispatch({ type: "added" });
      flash(added.id);
      if (added.reopen && (!pending || pending.to === "close")) {
        seed.current = { seed: added.reopen.draft, section: added.reopen.section };
        dispatch({ type: "leave", leave: { to: "open", target: { kind: "item", id: added.id } } });
      } else if (stateRef.current.open === null) {
        after.current = { focusRow: added.id };
      }
    } catch (e) {
      inFlight.current = false;
      // Changed while it was being added: the failure was the draft before's.
      const now = draftRef.current;
      const dirty = now !== null && keyOf(now) !== keyOf(d);
      if (mounted.current) dispatch({ type: "saveFailed", message: e instanceof Error ? e.message : "", dirty });
    } finally {
      if (mounted.current) setAdding(false);
    }
    // keyOf and the refs are stable in effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, flash]);

  // One of the two chosen, for the fields that were changed here and elsewhere.
  // The rest of what was changed here is saved with it.
  const choose = (keep: "mine" | "newer") => {
    const { open } = stateRef.current;
    const { shared } = opts.current;
    const d = draftRef.current;
    if (!open || !shared || !refusal || d === null) return;
    const { why, from } = refusal;
    const next = answered(shared, from, d, why.now, askedAbout(shared, from, d, why), keep);
    madeFrom(next.base);
    draftRef.current = next.draft;
    setDraft(next.draft);
    setRefusal(null);
    typing.current = false;
    const dirty = keyOf(next.draft) !== savedKey.current;
    const invalid = opts.current.validate(next.draft, open);
    const held = dirty && !invalid ? heldOf(next.draft) : null;
    dispatch({ type: "answered", dirty, invalid, held });
    if (dirty && !invalid && (keep === "mine" || !held)) saveNowRef.current();
  };

  const again = async () => {
    const { open } = stateRef.current;
    const { shared } = opts.current;
    const d = draftRef.current;
    const from = open?.kind === "item" ? fromOf(open.id) : undefined;
    if (open?.kind !== "item" || !shared || !from || d === null || inFlight.current) return;
    const still = () => mounted.current && sameTarget(stateRef.current.open, open);
    const invalid = opts.current.validate(d, open);
    if (invalid) return dispatch({ type: "saveFailed", message: invalid });
    const added = () => {
      const now = draftRef.current;
      const dirty = now !== null && keyOf(now) !== savedKey.current;
      dispatch({ type: "saveSucceeded", dirty, held: dirty && now ? heldOf(now) : null });
      if (dirty) saveNowRef.current();
    };
    inFlight.current = true;
    dispatch({ type: "saveStarted" });
    try {
      const item = await shared.again(open.id, d, from);
      inFlight.current = false;
      if (!still()) return;
      tookIn(open, d, from, item);
      added();
    } catch (e) {
      inFlight.current = false;
      if (!still()) return;
      const what = refusedFor(e, from, open);
      if (what === "own") added();
      else if (what) dispatch({ type: "elsewhere", what });
      else dispatch({ type: "saveFailed", message: e instanceof Error ? e.message : "" });
    }
  };

  const keepEditing = useCallback(() => {
    // What was to open next isn't now, and nor is the draft it came with: the
    // next one opened took it for its own.
    seed.current = null;
    dispatch({ type: "keepEditing" });
    // Back was pressed and then thought better of: the address is the item's
    // again.
    syncUrl(stateRef.current.open);
  }, [dispatch, syncUrl]);
  const discard = useCallback(() => dispatch({ type: "discard" }), [dispatch]);

  // Replace the open item's draft with one that is already stored (it was
  // reset to what it shipped as, say): nothing is pending afterwards.
  const adopt = useCallback(
    (d: D) => {
      if (stateRef.current.open?.kind !== "item") return;
      if (timer.current) clearTimeout(timer.current);
      typing.current = false;
      draftRef.current = d;
      setDraft(d);
      savedKey.current = keyOf(d);
      savedDraft.current = d;
      dispatch({ type: "edited", dirty: false, invalid: null });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dispatch]
  );

  // Forget an item that was deleted while its editor was open.
  const dropIfOpen = useCallback(
    (id: string) => {
      const open = stateRef.current.open;
      if (open?.kind !== "item" || open.id !== id) return;
      if (timer.current) clearTimeout(timer.current);
      stateRef.current = { ...stateRef.current, dirty: false, save: "idle", pending: null, asking: null, changed: false };
      dispatch({ type: "leave", leave: { to: "close" } });
    },
    [dispatch]
  );

  // A link out of the page (the frame asks before following it).
  useLeaveGuard((href) => {
    if (opts.current.mayLeave?.(href) === false) return false;
    const st = stateRef.current;
    if (!st.open || (!st.dirty && st.save !== "saving")) return true;
    dispatch({ type: "leave", leave: { to: "navigate", href } });
    return false;
  });

  // The address names an item: open it on load, and follow Back and Forward.
  // On load it's the address that says which, if any: Back brings the page as
  // it was first asked for, the item it was opened on with it, though that's
  // been closed since (#1374).
  useEffect(() => {
    const fromAddress = () => {
      // Back or Forward to another page altogether: it's the router's to
      // show. Closing here first flashed this list, its editor shut, before
      // the page went: Back after View as's Done showed Accounts on the way
      // back to View as (#958).
      if (window.location.pathname !== opts.current.basePath) return;
      popped.current = true;
      const id = editInAddress();
      const open = stateRef.current.open;
      if (id) {
        // Arrived by Back or Forward: there is an entry behind this one.
        pushed.current = true;
        if (open?.kind === "item" && open.id === id) return;
        seed.current = {};
        dispatch({ type: "leave", leave: { to: "open", target: { kind: "item", id } } });
      } else if (open?.kind === "item") {
        pushed.current = false;
        dispatch({ type: "leave", leave: { to: "close" } });
      }
    };
    const asked = opts.current.initialEdit && editInAddress();
    if (asked) {
      // On the section the address names, when it names one, and the field.
      seed.current = {
        section: asked === opts.current.initialEdit ? opts.current.initialSection : undefined,
        field: new URLSearchParams(window.location.search).get("field") ?? undefined,
      };
      dispatch({ type: "leave", leave: { to: "open", target: { kind: "item", id: asked } } });
    }
    window.addEventListener("popstate", fromAddress);
    return () => window.removeEventListener("popstate", fromAddress);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A link followed on this page to an item, or to add one (a result of the
  // admin's search): the page stays, so nothing above sees it, and the
  // address changed with nothing opened. The address also changes as an
  // editor opens and closes, and goes Back and Forward: by then what it
  // names is open.
  const address = useSearchParams()?.toString() ?? "";
  const firstAddress = useRef(true);
  useEffect(() => {
    if (firstAddress.current) {
      firstAddress.current = false;
      return;
    }
    const byBack = popped.current;
    popped.current = false;
    if (window.location.pathname !== opts.current.basePath) return;
    const asked = new URLSearchParams(address);
    const follow = () => {
      // Moved on since, by an editor that opened or closed, or to another page.
      if (window.location.pathname !== opts.current.basePath || new URLSearchParams(window.location.search).toString() !== address) return;
      const id = asked.get("edit");
      const open = stateRef.current.open;
      const at = { section: asked.get("section") ?? undefined, field: asked.get("field") ?? undefined };
      if (id && open?.kind === "item" && open.id === id) {
        if (!at.section && !at.field) return;
        // The entry behind this one is wherever the link was followed from:
        // the item itself, say, which Close would go Back to and reopen.
        pushed.current = false;
        setSection(at.section ?? "");
        after.current = { reveal: true, focusEditor: true, field: at.field };
        setDraws((n) => n + 1);
        syncUrl(open);
      } else if (id) {
        pushed.current = false;
        seed.current = at;
        dispatch({ type: "leave", leave: { to: "open", target: { kind: "item", id } } });
      } else if (asked.has("add") && open?.kind !== "new") {
        pushed.current = false;
        seed.current = opts.current.initialAdd ?? null;
        dispatch({ type: "leave", leave: { to: "open", target: { kind: "new" } } });
      } else if (asked.has("add")) {
        // One with nothing typed in it yet starts from what the link brings:
        // the service a search named (#1505).
        const from = opts.current.initialAdd?.seed;
        if (from && !stateRef.current.dirty) {
          draftRef.current = from;
          savedDraft.current = from;
          savedKey.current = keyOf(from);
          setDraft(from);
          dispatch({ type: "edited", dirty: false, invalid: null });
        }
        after.current = { reveal: true, focusEditor: true };
        setDraws((n) => n + 1);
        syncUrl(open);
      } else if (open?.kind === "item" && !byBack) {
        // To the list itself: it closes. Left open, it was one the address
        // no longer named, and the next to close went Back to it.
        pushed.current = false;
        dispatch({ type: "leave", leave: { to: "close" } });
      }
    };
    const frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
    // keyOf is stable in effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, dispatch, syncUrl]);

  // A link to the one that's open, whose address is this page's already.
  useEffect(() => {
    let frame = 0;
    const again = () => {
      frame = requestAnimationFrame(() => {
        if (window.location.pathname !== opts.current.basePath || !stateRef.current.open) return;
        after.current = { reveal: true, focusEditor: true };
        setDraws((n) => n + 1);
      });
    };
    window.addEventListener(OPEN_AGAIN, again);
    return () => {
      window.removeEventListener(OPEN_AGAIN, again);
      cancelAnimationFrame(frame);
    };
  }, []);

  // While a change is held, Back closes the editor here first, as it does
  // one opened from the list: Close saves it where "Confirm it's you" can
  // say what for, and a cancel leaves it in the editor. Opened straight
  // from an address, Back left the page, and the held change went from the
  // next one, asked about without a word of what it was, or lost where
  // nothing there could ask (#1179). With nothing held, Back still leaves
  // at once (#958). And again once a close Back started is called off
  // ("Confirm it's you" cancelled, then Keep editing): the editor is still
  // open, and the address follows it, so the next Back closes it here too
  // (#1179's review).
  useEffect(() => {
    if (!state.held || state.pending || state.asking || pushed.current || typeof window === "undefined") return;
    const open = stateRef.current.open;
    const base = opts.current.basePath;
    if (open?.kind !== "item" || window.location.pathname !== base) return;
    const named = editInAddress();
    if (named === open.id) {
      const here = window.location.pathname + window.location.search + window.location.hash;
      window.history.replaceState(null, "", listAddress(opts.current, null));
      window.history.pushState(null, "", here);
    } else if (named === null) {
      window.history.pushState(null, "", listAddress(opts.current, open.id));
    } else return;
    pushed.current = true;
  }, [state.held, state.pending, state.asking]);

  // A new item, when the address asks for one: on load, and when a link on
  // this page asks (a Jump to a setting result, #735). Opening it tidies
  // the address back to the list's, so Back doesn't open it again: the page
  // comes back as it was first asked for, the ?add= with it (#1349).
  const wantsAdd = Boolean(options.initialAdd);
  useEffect(() => {
    if (!wantsAdd || opts.current.initialEdit || stateRef.current.open?.kind === "new") return;
    if (!new URLSearchParams(window.location.search).has("add")) return;
    // The editor that was open made the entry behind this one: going Back to
    // it would open it again in the new one's place.
    pushed.current = false;
    seed.current = opts.current.initialAdd ?? null;
    dispatch({ type: "leave", leave: { to: "open", target: { kind: "new" } } });
  }, [wantsAdd, dispatch]);

  // What the page before this one sent as it went (#1532). This one may be
  // drawn from before that, with the same editor open again: it takes in what's
  // stored now, and what was that change is no other's.
  useEffect(() => {
    void opts.current.shared?.resume?.().then((last) => {
      const { shared } = opts.current;
      if (!last || !shared || !mounted.current || stateRef.current.elsewhere) return;
      const target: Target = { kind: "item", id: last.item.id };
      if (!sameTarget(stateRef.current.open, target)) return;
      const from = fromOf(target.id);
      if (!from) return;
      const own = shared.draftOf({ ...from.item, ...Object.fromEntries(last.ours.map((k) => [k, (last.item as Record<string, unknown>)[k]])) });
      if (!inFlight.current) tookIn(target, from.draft, from, last.item);
      unheard.current.push(own);
    });
    // As the page opens, once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The page going away. A draft that can be stored is stored on the way
  // out; one that can't makes the browser ask. A held one (#1164) can't be
  // as the tab closes, with nothing there to confirm it's you: the browser
  // asks then too.
  useEffect(() => {
    mounted.current = true;
    const storable = (orHeld = false) => {
      const st = stateRef.current;
      const d = draftRef.current;
      if (st.open?.kind !== "item" || d === null || !st.dirty || st.elsewhere) return null;
      if (opts.current.validate(d, st.open) || keyOf(d) === savedKey.current) return null;
      if (!orHeld && heldOf(d)) return null;
      return { id: st.open.id, draft: d };
    };
    let sent: D | null = null;
    const store = () => {
      const s = storable();
      if (!s || sent === s.draft) return;
      sent = s.draft;
      const from = fromOf(s.id);
      // The page may stay after all, and what's typed on in it is no change
      // made elsewhere.
      void opts.current.save(s.id, s.draft, { keepalive: true, leaving: true, from }).then(
        (item) => {
          const target: Target = { kind: "item", id: s.id };
          if (!from || inFlight.current || !mounted.current || !sameTarget(stateRef.current.open, target)) return;
          const also = tookIn(target, s.draft, from, item);
          const now = draftRef.current;
          const dirty = now !== null && keyOf(now) !== savedKey.current;
          dispatch({ type: "saveSucceeded", dirty, held: dirty && now ? heldOf(now) : null, also });
        },
        () => {
          sent = null;
          if (sameTarget(stateRef.current.open, { kind: "item", id: s.id })) unheard.current.push(s.draft);
        }
      );
    };
    // Stored before the next page is asked for (#937). As this one is taken
    // away the next is already drawn: a reload straight after an edit showed
    // the page without it, and the next edit there stored it so.
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const st = stateRef.current;
      if (st.open && st.dirty && !storable()) e.preventDefault();
      else store();
    };
    // Where the browser doesn't say so beforehand (iOS).
    const onPageHide = store;
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      mounted.current = false;
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("pagehide", onPageHide);
      if (timer.current) clearTimeout(timer.current);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      // The page was left by a route the guard doesn't see (Back to another
      // page): what can be stored still is. With a save still out, once it's
      // back, so what was typed after it started isn't lost (#1093), and
      // nothing is sent twice.
      // A held one too (#1164): an admin page that's next can still ask to
      // confirm it, where dropping it would lose the address every time.
      // Where none can, the server refuses it, and nothing is sent with
      // the saved key.
      const leave = () => {
        const s = storable(true);
        if (s) void opts.current.save(s.id, s.draft, { leaving: true, from: fromOf(s.id) }).catch(() => undefined);
      };
      const { open, elsewhere } = stateRef.current;
      if (open?.kind === "item" && elsewhere === "gone") opts.current.shared?.onGone(open.id);
      const out = inFlight.current ? flight.current : null;
      if (out) void out.then(leave, leave);
      else if (!inFlight.current) leave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After the editor opened or closed: hold the pressed row still, show the
  // editor, and put the keyboard where the work is.
  useLayoutEffect(() => {
    const todo = after.current;
    if (!todo) return;
    after.current = null;
    if (todo.focusOpener) {
      // One the address opened (a link from Monitors) goes back to the
      // button that would have (#1359's try-out), and so does one opened from
      // an empty list's card, which went as the editor came (#1427).
      const back = opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>("[data-new-item]");
      opener.current = null;
      if (back?.isConnected) {
        back.focus({ preventScroll: true });
        const box = back.getBoundingClientRect();
        if (box.top < 0 || box.bottom > window.innerHeight) back.scrollIntoView({ block: "center" });
      }
      return;
    }
    if (todo.focusRow) {
      const row = document.querySelector<HTMLElement>(`[data-row="${CSS.escape(todo.focusRow)}"] [data-row-open]`);
      row?.focus({ preventScroll: true });
      // It may not be where the editor was (a bookmark saved into another
      // group): the page follows it.
      const box = row?.getBoundingClientRect();
      if (row && box && (box.top < 0 || box.bottom > window.innerHeight)) {
        row.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "center" });
      }
      return;
    }
    const editor = document.querySelector<HTMLElement>("[data-inplace-editor]");
    if (!editor) return;
    if (todo.anchorTop !== undefined) {
      // Rule 7: an editor closing above moved the row that was pressed.
      window.scrollBy(0, editor.getBoundingClientRect().top - todo.anchorTop);
    }
    if (todo.reveal) {
      const { top } = editor.getBoundingClientRect();
      // At once where no row was pressed, as from a link: a smooth scroll
      // stopped short when a card above the list came in on its way.
      const behavior = reducedMotion() || todo.anchorTop === undefined ? "auto" : "smooth";
      // Opened on a part of itself (#775): a push check's address was under
      // the message that said to copy it, or below the screen.
      const start = editor.querySelector<HTMLElement>("[data-editor-start]");
      if (start) start.scrollIntoView({ behavior, block: "center" });
      else if (top < 0 || top > window.innerHeight * 0.6) {
        editor.scrollIntoView({ behavior, block: "start" });
      }
    }
    if (todo.focusEditor) {
      // The field a link names, or a new one's first, Connect's Service.
      const named = fieldIn(editor, todo.field);
      const saved = stateRef.current.open?.kind === "item";
      const first =
        named ??
        editor.querySelector<HTMLElement>("[data-editor-start] textarea") ??
        // A saved one is opened to be looked at first. The editor has the
        // keyboard, so Escape and Tab go on from there: in its first field,
        // its name, the next key typed renamed it (#1364, #1386), and by
        // touch the screen's own keyboard came up over half of it (#1347).
        (saved ? editor : null) ??
        editor.querySelector<HTMLElement>("[data-editor-pane] input, [data-editor-pane] select, [data-editor-pane] textarea") ??
        editor;
      first.focus({ preventScroll: true });
      // One lower down the form than the screen shows, or under a bar.
      if (named) {
        const box = named.getBoundingClientRect();
        if (box.top < 96 || box.bottom > window.innerHeight - 96) named.scrollIntoView({ block: "center" });
      }
    }
  });

  // What's asked, in words, of the draft as it is now.
  const { shared } = options;
  let elsewhere: Elsewhere | null = null;
  if (shared && draft !== null && state.elsewhere === "gone") {
    const { open } = state;
    elsewhere = { name: open?.kind === "item" ? nameOf(shared.itemOf(open.id)) : undefined, gone: true, note: shared.againNote?.(draft) ?? null, again: () => void again(), leave: () => open?.kind === "item" && dropIfOpen(open.id) };
  } else if (shared && draft !== null && state.elsewhere === "changed" && refusal) {
    const newer = shared.draftOf(refusal.why.now);
    const was = shared.draftOf(refusal.from.item);
    const asked = askedAbout(shared, refusal.from, draft, refusal.why);
    const fields = asked.map((id) => {
      const f = shared.form[id];
      const label = typeof f?.label === "function" ? f.label(draft) : f?.label;
      return { id, label: label ?? id, newer: f?.says(newer, was) ?? "", mine: f?.says(draft, was) ?? "", icon: f?.icon === true };
    });
    elsewhere = { name: nameOf(asked.includes("name") ? refusal.from.item : refusal.why.now), gone: false, fields, rest: changedHere(shared, refusal.from, draft).some((id) => !asked.includes(id)), choose };
  }

  return {
    state,
    elsewhere,
    target: state.open,
    draft,
    update,
    doneTyping,
    recheck,
    section,
    setSection,
    requestOpen,
    requestClose,
    saveNow,
    addNow,
    adding,
    keepEditing,
    discard,
    dropIfOpen,
    adopt,
    flashId,
  };
}

export type ItemEditor<D, T = unknown> = ReturnType<typeof useItemEditor<D, T>>;
