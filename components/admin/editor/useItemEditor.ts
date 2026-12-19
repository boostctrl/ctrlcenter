"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLeaveGuard } from "../AdminContext";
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
// isn't held as new (#1167's review).
export class PartlySaved<D> extends Error {
  constructor(
    message: string,
    readonly stored: D
  ) {
    super(message);
  }
}

// How long after the last change an existing item saves, as the settings
// pages do (useAutosave).
export const SAVE_DELAY_MS = 600;
// How long a closed row stays marked "Saved" (rule 4).
const FLASH_MS = 2400;

export type ItemEditorOptions<D> = {
  // The list's address, which carries the open item as ?edit=<id> (rule 9).
  basePath: string;
  // The item the address named when the page loaded.
  initialEdit?: string;
  // The section that item opens on, when the address names one.
  initialSection?: string;
  // The address asks for a new item (?add=, #735): its editor opens, from
  // this seed when there is one, unless the address names an item too.
  initialAdd?: { seed?: D };
  // An existing item's draft (null once the item is gone), or a new one's.
  draftOf: (target: Target) => D | null;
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
  // has to outlive the page.
  save: (id: string, draft: D, opts?: { keepalive?: boolean; leaving?: boolean }) => Promise<void>;
  // Add a new item; resolves with its id. `reopen` keeps its editor open on
  // the item as stored (a push check's address only exists once it is).
  add: (draft: D) => Promise<{ id: string; reopen?: { section?: string } }>;
};

type OpenOptions<D> = {
  // The element the admin pressed, so the page can hold it still (rule 7).
  anchor?: Element | null;
  // Start from this draft instead of the stored item's.
  seed?: D;
  section?: string;
};

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function useItemEditor<D>(options: ItemEditorOptions<D>) {
  const router = useRouter();
  const opts = useRef(options);
  useEffect(() => {
    opts.current = options;
  });

  const [state, setState] = useState<EditorState>(CLOSED);
  const stateRef = useRef(state);
  const [draft, setDraft] = useState<D | null>(null);
  const draftRef = useRef<D | null>(null);
  const [section, setSection] = useState("");
  // The stored form of the draft as last saved (or as opened), and that
  // draft, for what's held (#1164).
  const savedKey = useRef("");
  const savedDraft = useRef<D | null>(null);
  const heldOf = (d: D): string | null => (savedDraft.current === null ? null : (opts.current.hold?.(d, savedDraft.current) ?? null));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  // An existing item's save while it's out, for leaving the page to wait on
  // (#1093).
  const flight = useRef<Promise<void> | null>(null);
  // The row marked "Saved" for a moment after its editor closed.
  const [flashId, setFlashId] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // What the next render has to do to the page: keep a pressed row still,
  // bring a new editor into view, or hand the focus back to a row.
  const after = useRef<{ anchorTop?: number; reveal?: boolean; focusRow?: string; focusEditor?: boolean; focusOpener?: boolean } | null>(null);
  // What opened a new item's editor ("Connect a service", "New app"), for
  // the keyboard to go back to when it closes unsaved (#881): with no row
  // of its own to return to, focus fell to the page, which stayed scrolled
  // wherever the editor had been.
  const opener = useRef<HTMLElement | null>(null);
  const seed = useRef<OpenOptions<D> | null>(null);
  // Whether this page pushed the ?edit= entry the address is on.
  const pushed = useRef(false);
  const mounted = useRef(true);

  const keyOf = (d: D) => JSON.stringify(opts.current.stored(d));

  const syncUrl = useCallback((target: Target | null) => {
    if (typeof window === "undefined") return;
    const base = opts.current.basePath;
    const want = target?.kind === "item" ? `${base}?edit=${encodeURIComponent(target.id)}` : base;
    if (window.location.pathname !== base) return;
    if (window.location.pathname + window.location.search === want) return;
    if (target?.kind === "item") {
      // An entry already naming this item is the one it opened on (a link
      // with ?section=, #613): tidied in place, not pushed over. Pushing
      // over it would make Close go Back to it, and that opens it again.
      const named = new URLSearchParams(window.location.search).get("edit") === target.id;
      if (pushed.current || named) window.history.replaceState(null, "", want);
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
      window.history.replaceState(null, "", want);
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
        const { leave, closed, changed } = fx;
        if (timer.current) clearTimeout(timer.current);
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
          setSection(from?.section ?? "");
          opener.current = leave.target.kind === "new" && from?.anchor instanceof HTMLElement ? from.anchor : null;
          after.current = {
            anchorTop: from?.anchor?.getBoundingClientRect().top,
            reveal: true,
            focusEditor: true,
          };
          syncUrl(leave.target);
        } else {
          draftRef.current = null;
          setDraft(null);
          if (leave.to === "close") {
            if (closed?.kind === "item") after.current = { focusRow: closed.id };
            else if (closed?.kind === "new") after.current = { focusOpener: true };
            syncUrl(null);
          } else {
            router.push(leave.href);
          }
        }
      }
    },
    // keyOf and the refs are stable in effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flash, router, syncUrl]
  );

  const saveNow = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    const st = stateRef.current;
    const d = draftRef.current;
    if (!st.open || st.open.kind !== "item" || d === null || inFlight.current) return;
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
    const out = opts.current.save(target.id, d);
    flight.current = out;
    out.then(
      () => {
        savedKey.current = key;
        savedDraft.current = d;
        const now = draftRef.current;
        const dirty = now !== null && keyOf(now) !== key;
        const waiting = stateRef.current.pending !== null;
        // Held or not as it differs from what was just stored: a rename
        // typed while a new address was saved goes on a pause (#1164).
        const held = dirty && now ? heldOf(now) : null;
        settle({ type: "saveSucceeded", dirty, held });
        // Typed on while the save was out: that goes after its own pause,
        // unless a leave is waiting (the machine asks for it at once).
        if (dirty && !waiting && !held && mounted.current && sameTarget(stateRef.current.open, target)) {
          timer.current = setTimeout(() => saveNowRef.current(), SAVE_DELAY_MS);
        }
      },
      (e: unknown) => {
        if (e instanceof PartlySaved) {
          savedKey.current = keyOf(e.stored as D);
          savedDraft.current = e.stored as D;
        }
        // Typed on while the save was out: that's saved after its own
        // pause, as after a success, unless a leave is waiting (the
        // machine asks for it at once). The failure was the draft before's.
        const now = draftRef.current;
        const dirty = now !== null && keyOf(now) !== key;
        const waiting = stateRef.current.pending !== null;
        // A refusal can end a hold (a key turned down isn't sent again).
        const held = now ? heldOf(now) : null;
        settle({ type: "saveFailed", message: e instanceof Error ? e.message : "try again", dirty, held });
        if (dirty && !waiting && !held && mounted.current && sameTarget(stateRef.current.open, target)) {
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

  // Change the draft: to a value, or by a function of the latest one, so two
  // changes batched in one tick compose instead of the second starting from
  // the draft as rendered (#163). An existing item saves after a pause; a new
  // one waits for Add.
  const update = useCallback(
    (change: D | ((prev: D) => D)) => {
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
      dispatch({ type: "edited", dirty, invalid, held });
      if (timer.current) clearTimeout(timer.current);
      if (st.open.kind === "item" && dirty && !invalid && !held) {
        timer.current = setTimeout(() => saveNowRef.current(), SAVE_DELAY_MS);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dispatch]
  );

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
    if (dirty && !invalid && !held) timer.current = setTimeout(() => saveNowRef.current(), SAVE_DELAY_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const requestOpen = useCallback(
    (target: Target, how: OpenOptions<D> = {}) => {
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
      return;
    }
    inFlight.current = true;
    setAdding(true);
    dispatch({ type: "saveStarted" });
    try {
      const added = await opts.current.add(d);
      inFlight.current = false;
      if (!mounted.current) return;
      dispatch({ type: "added" });
      flash(added.id);
      if (added.reopen) {
        seed.current = { seed: d, section: added.reopen.section };
        dispatch({ type: "leave", leave: { to: "open", target: { kind: "item", id: added.id } } });
      } else if (stateRef.current.open === null) {
        after.current = { focusRow: added.id };
      }
    } catch (e) {
      inFlight.current = false;
      // Changed while it was being added: the failure was the draft before's.
      const now = draftRef.current;
      const dirty = now !== null && keyOf(now) !== keyOf(d);
      if (mounted.current) dispatch({ type: "saveFailed", message: e instanceof Error ? e.message : "try again", dirty });
    } finally {
      if (mounted.current) setAdding(false);
    }
    // keyOf and the refs are stable in effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, flash]);

  const keepEditing = useCallback(() => {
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
    const st = stateRef.current;
    if (!st.open || (!st.dirty && st.save !== "saving")) return true;
    dispatch({ type: "leave", leave: { to: "navigate", href } });
    return false;
  });

  // The address names an item: open it on load, and follow Back and Forward.
  useEffect(() => {
    const fromAddress = () => {
      // Back or Forward to another page altogether: it's the router's to
      // show. Closing here first flashed this list, its editor shut, before
      // the page went: Back after View as's Done showed Accounts on the way
      // back to View as (#958).
      if (window.location.pathname !== opts.current.basePath) return;
      const id = new URLSearchParams(window.location.search).get("edit");
      const open = stateRef.current.open;
      if (id) {
        // Arrived by Back or Forward: there is an entry behind this one.
        pushed.current = true;
        if (open?.kind === "item" && open.id === id) return;
        dispatch({ type: "leave", leave: { to: "open", target: { kind: "item", id } } });
      } else if (open?.kind === "item") {
        pushed.current = false;
        dispatch({ type: "leave", leave: { to: "close" } });
      }
    };
    if (opts.current.initialEdit) {
      // On the section the address names, when it names one.
      seed.current = opts.current.initialSection ? { section: opts.current.initialSection } : null;
      dispatch({ type: "leave", leave: { to: "open", target: { kind: "item", id: opts.current.initialEdit } } });
    }
    window.addEventListener("popstate", fromAddress);
    return () => window.removeEventListener("popstate", fromAddress);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    const named = new URLSearchParams(window.location.search).get("edit");
    if (named === open.id) {
      const here = window.location.pathname + window.location.search + window.location.hash;
      window.history.replaceState(null, "", base);
      window.history.pushState(null, "", here);
    } else if (named === null) {
      window.history.pushState(null, "", `${base}?edit=${encodeURIComponent(open.id)}`);
    } else return;
    pushed.current = true;
  }, [state.held, state.pending, state.asking]);

  // A new item, when the address asks for one: on load, and when a link on
  // this page asks (a Jump to a setting result, #735). Opening it tidies
  // the address back to the list's, so Back doesn't open it again.
  const wantsAdd = Boolean(options.initialAdd);
  useEffect(() => {
    if (!wantsAdd || opts.current.initialEdit || stateRef.current.open?.kind === "new") return;
    const from = opts.current.initialAdd?.seed;
    seed.current = from === undefined ? null : { seed: from };
    dispatch({ type: "leave", leave: { to: "open", target: { kind: "new" } } });
  }, [wantsAdd, dispatch]);

  // The page going away. A draft that can be stored is stored on the way
  // out; one that can't makes the browser ask. A held one (#1164) can't be
  // as the tab closes, with nothing there to confirm it's you: the browser
  // asks then too.
  useEffect(() => {
    mounted.current = true;
    const storable = (orHeld = false) => {
      const st = stateRef.current;
      const d = draftRef.current;
      if (st.open?.kind !== "item" || d === null || !st.dirty) return null;
      if (opts.current.validate(d, st.open) || keyOf(d) === savedKey.current) return null;
      if (!orHeld && heldOf(d)) return null;
      return { id: st.open.id, draft: d };
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const st = stateRef.current;
      if (st.open && st.dirty && !storable()) e.preventDefault();
    };
    const onPageHide = () => {
      const s = storable();
      if (s) void opts.current.save(s.id, s.draft, { keepalive: true, leaving: true }).catch(() => undefined);
    };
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
        if (s) void opts.current.save(s.id, s.draft, { leaving: true }).catch(() => undefined);
      };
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
      const back = opener.current;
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
      if (top < 0 || top > window.innerHeight * 0.6) {
        editor.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
      }
    }
    if (todo.focusEditor) {
      // A saved one's first field to type in, where there's one: an
      // integration's name rather than the Turned on switch above it
      // (#875: opened from the admin's search, the switch took the
      // keyboard). A new one starts at its first, Connect's Service.
      const first =
        (stateRef.current.open?.kind === "item"
          ? editor.querySelector<HTMLElement>(
              '[data-editor-pane] input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not(:disabled), [data-editor-pane] textarea:not(:disabled)'
            )
          : null) ??
        editor.querySelector<HTMLElement>("[data-editor-pane] input, [data-editor-pane] select, [data-editor-pane] textarea") ??
        editor;
      first.focus({ preventScroll: true });
    }
  });

  return {
    state,
    target: state.open,
    draft,
    update,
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

export type ItemEditor<D> = ReturnType<typeof useItemEditor<D>>;
