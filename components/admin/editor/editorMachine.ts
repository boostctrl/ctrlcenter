// The in-place editor's open, save and close logic (#585), kept apart from
// React so each rule can be tested on its own. One editor is open at a time,
// on an existing item or on a new one; an existing item saves by itself, a
// new one is added by hand; and anything that would take the editor away
// (Close, Esc, another row, Add, a link out of the page) is a "leave" that
// saves what is pending first and asks before dropping what can't be saved.
import { failedWhy } from "../useAutosave";

// What an editor is open on. `at` places a new item's editor (the group a
// new bookmark starts in).
export type Target = { kind: "item"; id: string } | { kind: "new"; at?: string };

// Where a leave is headed once the editor lets go.
export type Leave = { to: "close" } | { to: "open"; target: Target } | { to: "navigate"; href: string };

export type EditorState = {
  open: Target | null;
  // The draft differs from what is stored (for a new item: something was
  // entered).
  dirty: boolean;
  // Why the draft can't be stored as it is, or null.
  invalid: string | null;
  save: "idle" | "saving" | "saved" | "error";
  // The last save's failure.
  error: string | null;
  // Something was stored while this editor was open, for the row's "Saved".
  changed: boolean;
  // A leave waiting for the save in flight.
  pending: Leave | null;
  // A leave waiting for an answer: the draft can't be saved, and why.
  asking: { leave: Leave; reason: string } | null;
  // A new item's Add was pressed: from then on, what it still needs is
  // said, and not before, while it's being filled in (#969).
  tried: boolean;
  // Why the draft waits for Save now, Close or Ctrl/⌘+S instead of saving
  // after a pause, said in the footer (#1164), or null.
  held: string | null;
  // The last change was typed in a field that's still being typed in, one
  // that saves once it's left: half an address was checked, and read as down
  // (#1474).
  typing: boolean;
  // The item isn't as this editor has it (#1529): a field changed here was
  // changed elsewhere too, or the item was deleted there. Nothing's saved
  // till that's answered.
  elsewhere: "changed" | "gone" | null;
  // What was changed elsewhere came in with the last save, and is said so.
  also: boolean;
};

export type EditorEvent =
  | { type: "leave"; leave: Leave }
  // The draft changed (or was checked again). `held`: it waits for an
  // explicit save, and why. `typing`: it waits for its field to be left.
  | { type: "edited"; dirty: boolean; invalid: string | null; held?: string | null; typing?: boolean }
  // That field was left.
  | { type: "typed" }
  // What's held changed with no edit (a key a test found turned down):
  // only that, the footer's last word left as it was.
  | { type: "rechecked"; held: string | null }
  // A new item's Add, refused for what it still needs.
  | { type: "addRefused"; invalid: string }
  | { type: "saveStarted" }
  // `dirty` is whether the draft moved on while the save was out, and
  // `held` whether that waits for an explicit save, measured against what
  // was just stored.
  | { type: "saveSucceeded"; dirty: boolean; held?: string | null; also?: boolean }
  // `dirty` as for saveSucceeded: a failure of a draft since changed;
  // `held` as for saveSucceeded.
  | { type: "saveFailed"; message: string; dirty?: boolean; held?: string | null }
  // A save refused, as the item was changed or deleted elsewhere.
  | { type: "elsewhere"; what: "changed" | "gone" }
  // One of the two was chosen.
  | { type: "answered"; dirty: boolean; invalid: string | null; held: string | null }
  // A new item was added and its editor is done.
  | { type: "added" }
  | { type: "keepEditing" }
  | { type: "discard" };

export type EditorEffect =
  // Save the draft now, without waiting out the debounce.
  | { type: "flush" }
  // The editor let go of `closed` (null when nothing was open): carry out the
  // leave. `changed` is whether anything was stored while it was open, and
  // `gone` that it has been deleted.
  | { type: "perform"; leave: Leave; closed: Target | null; changed: boolean; gone?: true };

export const CLOSED: EditorState = {
  open: null,
  dirty: false,
  invalid: null,
  save: "idle",
  error: null,
  changed: false,
  pending: null,
  asking: null,
  tried: false,
  held: null,
  typing: false,
  elsewhere: null,
  also: false,
};

const opened = (target: Target): EditorState => ({ ...CLOSED, open: target });

export const sameTarget = (a: Target | null, b: Target | null): boolean =>
  a === b ||
  (!!a &&
    !!b &&
    a.kind === b.kind &&
    (a.kind === "item" ? a.id === (b as typeof a).id : a.at === (b as typeof a).at));

// What a new item's editor says when it is left with something in it.
export const NOT_ADDED = "It hasn't been added yet.";

// Why nothing is saved for now.
const ELSEWHERE = { changed: "It was changed elsewhere meanwhile.", gone: "It was deleted elsewhere meanwhile." };

// The state after a leave is carried out: closed, or open on the next item.
function after(leave: Leave): EditorState {
  return leave.to === "open" ? opened(leave.target) : CLOSED;
}

function perform(state: EditorState, leave: Leave): [EditorState, EditorEffect[]] {
  return [after(leave), [{ type: "perform", leave, closed: state.open, changed: state.changed, ...(state.elsewhere === "gone" && { gone: true }) }]];
}

export function reduce(state: EditorState, event: EditorEvent): [EditorState, EditorEffect[]] {
  switch (event.type) {
    case "leave": {
      const { leave } = event;
      if (!state.open) return perform(state, leave);
      // Asked to open what is already open: nothing to do.
      if (leave.to === "open" && sameTarget(leave.target, state.open)) return [state, []];
      // A save is out: wait for it, then decide.
      if (state.save === "saving") return [{ ...state, pending: leave, asking: null }, []];
      if (!state.dirty) return perform(state, leave);
      // A new item is only ever added by hand; a draft that isn't valid, or
      // whose last save failed and hasn't changed since, can't be stored.
      if (state.open.kind === "new") return [{ ...state, asking: { leave, reason: state.invalid ?? NOT_ADDED } }, []];
      if (state.elsewhere) return [{ ...state, asking: { leave, reason: ELSEWHERE[state.elsewhere] } }, []];
      if (state.invalid) return [{ ...state, asking: { leave, reason: state.invalid } }, []];
      // Rule 2: save what is pending, then go.
      return [{ ...state, pending: leave, asking: null }, [{ type: "flush" }]];
    }
    case "edited": {
      if (!state.open) return [state, []];
      return [
        {
          ...state,
          dirty: event.dirty,
          invalid: event.invalid,
          held: event.held ?? null,
          typing: event.typing ?? false,
          // A changed draft is a fresh attempt: the last failure no longer
          // describes it.
          save: state.save === "error" || state.save === "saved" ? "idle" : state.save,
          error: null,
          // Back to what's stored, there's nothing left to lose, and so
          // nothing to ask about leaving (#975's Put back the key before).
          // A new one's says what it's short of now, as Add is offered there.
          asking: !event.dirty ? null : state.asking && state.open.kind === "new" ? { ...state.asking, reason: event.invalid ?? NOT_ADDED } : state.asking,
          elsewhere: event.dirty || state.elsewhere === "gone" ? state.elsewhere : null,
        },
        [],
      ];
    }
    case "typed":
      return state.open ? [{ ...state, typing: false }, []] : [state, []];
    case "rechecked":
      return state.open ? [{ ...state, held: event.held }, []] : [state, []];
    case "addRefused":
      return state.open ? [{ ...state, dirty: true, invalid: event.invalid, tried: true }, []] : [state, []];
    case "saveStarted": {
      if (!state.open) return [state, []];
      // A new one added from the question about leaving it (#1393): on to
      // where that was once it's in.
      const leave = state.open.kind === "new" ? state.asking?.leave : undefined;
      return [{ ...state, save: "saving", error: null, ...(leave ? { pending: leave, asking: null } : {}) }, []];
    }
    case "saveSucceeded": {
      if (!state.open) return [state, []];
      const next: EditorState = { ...state, save: "saved", error: null, dirty: event.dirty, held: event.held ?? null, changed: true, elsewhere: null, also: event.also ?? false };
      // Saved while a question about leaving was up (#975's Save it
      // anyway): what it asked about is stored, so it goes. The editor
      // stays, as the admin answered by saving, not by leaving; its Discard
      // would have seemed to undo the save.
      if (!state.pending) return [event.dirty ? next : { ...next, asking: null }, []];
      // The draft moved on while the save was out: store that too before going.
      if (event.dirty && !state.invalid) return [{ ...next, save: "idle" }, [{ type: "flush" }]];
      if (event.dirty && state.invalid)
        return [{ ...next, pending: null, asking: { leave: state.pending, reason: state.invalid } }, []];
      return perform(next, state.pending);
    }
    case "saveFailed": {
      if (!state.open) return [state, []];
      if (event.dirty) {
        // The draft moved on while the save was out: the failure was the
        // draft before's, and says nothing of this one, which is saved in
        // its turn, before a waiting leave too, as after a success. A
        // password refused while the rest of it was typed (#975) stood
        // beside the right one, and nothing saved it.
        const next: EditorState = { ...state, save: "idle", error: null, held: event.held ?? null };
        const leave = state.pending;
        if (!leave) return [next, []];
        if (state.open.kind === "item" && !state.invalid) return [next, [{ type: "flush" }]];
        return [{ ...next, pending: null, asking: { leave, reason: state.invalid ?? NOT_ADDED } }, []];
      }
      // A save's own words for having failed are no reason (#1371): "Couldn't
      // save: Failed to save boards".
      const why = failedWhy(event.message) || "Try again in a moment.";
      const next: EditorState = { ...state, save: "error", error: why, pending: null, held: event.held ?? null };
      return state.pending ? [{ ...next, asking: { leave: state.pending, reason: why } }, []] : [next, []];
    }
    case "elsewhere":
      return state.open ? [{ ...state, save: "idle", error: null, pending: null, held: null, elsewhere: event.what }, []] : [state, []];
    case "answered":
      return state.open ? [{ ...state, save: "idle", error: null, asking: null, elsewhere: null, dirty: event.dirty, invalid: event.invalid, held: event.held }, []] : [state, []];
    case "added":
      return state.open?.kind === "new" ? perform({ ...state, changed: true }, state.pending ?? { to: "close" }) : [state, []];
    case "keepEditing":
      return [{ ...state, asking: null, pending: null }, []];
    case "discard":
      return state.asking ? perform(state, state.asking.leave) : [state, []];
  }
}

// One line for the editor's footer: what the save is doing, or what is
// stopping it.
export function saveLine(state: EditorState): { text: string; tone: "quiet" | "ok" | "warn" | "down" } {
  if (state.open?.kind === "new") {
    if (state.save === "saving") return { text: "Adding…", tone: "quiet" };
    if (state.save === "error") return { text: `Couldn't add: ${state.error ?? "Try again in a moment."}`, tone: "down" };
    return state.invalid && state.tried ? { text: state.invalid, tone: "warn" } : { text: "", tone: "quiet" };
  }
  if (state.save === "saving") return { text: "Saving…", tone: "quiet" };
  if (state.dirty && state.invalid) return { text: `Not saved: ${state.invalid}`, tone: "warn" };
  if (state.save === "error") return { text: `Couldn't save: ${state.error ?? "Try again in a moment."}`, tone: "down" };
  if (state.dirty && state.held) return { text: state.held, tone: "warn" };
  if (state.dirty) return { text: state.typing ? "Saves once you leave the field" : "Saving…", tone: "quiet" };
  if (state.save === "saved") return { text: state.also ? "Saved. This was changed elsewhere too, and that change is here now" : "Saved", tone: "ok" };
  return { text: "Changes save as you make them", tone: "quiet" };
}
