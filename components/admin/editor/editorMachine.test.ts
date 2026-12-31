import { describe, it, expect } from "vitest";
import {
  CLOSED,
  NOT_ADDED,
  reduce,
  saveLine,
  type EditorEffect,
  type EditorEvent,
  type EditorState,
  type Leave,
  type Target,
} from "./editorMachine";

// The closing rules of #585, one test each, over the pure machine.
const item = (id: string): Target => ({ kind: "item", id });
const NEW: Target = { kind: "new" };
const open = (target: Target): Leave => ({ to: "open", target });
const CLOSE: Leave = { to: "close" };

// Run events in order; returns the final state and every effect raised.
function run(events: EditorEvent[], from: EditorState = CLOSED): { state: EditorState; effects: EditorEffect[] } {
  let state = from;
  const effects: EditorEffect[] = [];
  for (const e of events) {
    const [next, fx] = reduce(state, e);
    state = next;
    effects.push(...fx);
  }
  return { state, effects };
}
const leave = (l: Leave): EditorEvent => ({ type: "leave", leave: l });
const edited = (invalid: string | null = null): EditorEvent => ({ type: "edited", dirty: true, invalid });
const performed = (effects: EditorEffect[]) => effects.filter((e) => e.type === "perform");

describe("the in-place editor's rules (#585)", () => {
  it("opens an item when nothing is open", () => {
    const { state, effects } = run([leave(open(item("a")))]);
    expect(state.open).toEqual(item("a"));
    expect(performed(effects)).toEqual([{ type: "perform", leave: open(item("a")), closed: null, changed: false }]);
  });

  it("rule 1: opening another item closes the one that was open", () => {
    const { state, effects } = run([leave(open(item("a"))), leave(open(item("b")))]);
    expect(state.open).toEqual(item("b"));
    expect(performed(effects)[1]).toMatchObject({ closed: item("a"), leave: open(item("b")) });
  });

  it("does nothing when asked to open what is already open", () => {
    const { state, effects } = run([leave(open(item("a"))), edited(), leave(open(item("a")))]);
    expect(state.open).toEqual(item("a"));
    expect(state.dirty).toBe(true);
    expect(effects).toHaveLength(1);
  });

  it("rule 2: closing saves what is pending first, then closes", () => {
    const first = run([leave(open(item("a"))), edited(), leave(CLOSE)]);
    // Still open, with the save asked for at once.
    expect(first.state.open).toEqual(item("a"));
    expect(first.effects.at(-1)).toEqual({ type: "flush" });
    const done = run([{ type: "saveStarted" }, { type: "saveSucceeded", dirty: false }], first.state);
    expect(done.state.open).toBeNull();
    expect(done.effects).toEqual([{ type: "perform", leave: CLOSE, closed: item("a"), changed: true }]);
  });

  it("rule 2: another row, Add and a link out all save first too", () => {
    for (const to of [open(item("b")), open(NEW), { to: "navigate", href: "/admin/themes" } as Leave]) {
      const asked = run([leave(open(item("a"))), edited(), leave(to)]);
      expect(asked.effects.at(-1)).toEqual({ type: "flush" });
      const done = run([{ type: "saveStarted" }, { type: "saveSucceeded", dirty: false }], asked.state);
      expect(done.effects).toEqual([{ type: "perform", leave: to, closed: item("a"), changed: true }]);
    }
  });

  it("rule 2: a leave during a save waits for it, without a second save", () => {
    const { state, effects } = run([leave(open(item("a"))), edited(), { type: "saveStarted" }, leave(CLOSE)]);
    expect(state.open).toEqual(item("a"));
    expect(effects.filter((e) => e.type === "flush")).toEqual([]);
    expect(run([{ type: "saveSucceeded", dirty: false }], state).state.open).toBeNull();
  });

  it("rule 2: an edit made while the save was out is saved as well before leaving", () => {
    const waiting = run([leave(open(item("a"))), edited(), { type: "saveStarted" }, leave(CLOSE)]);
    const again = run([{ type: "saveSucceeded", dirty: true }], waiting.state);
    expect(again.state.open).toEqual(item("a"));
    expect(again.effects).toEqual([{ type: "flush" }]);
    const done = run([{ type: "saveStarted" }, { type: "saveSucceeded", dirty: false }], again.state);
    expect(done.state.open).toBeNull();
  });

  it("closes at once when nothing changed", () => {
    const { state, effects } = run([leave(open(item("a"))), leave(CLOSE)]);
    expect(state.open).toBeNull();
    expect(performed(effects)[1]).toMatchObject({ closed: item("a"), changed: false });
  });

  it("rule 3: a draft that isn't valid asks before it is left, with the reason", () => {
    const { state, effects } = run([leave(open(item("a"))), edited("Name is required."), leave(CLOSE)]);
    expect(state.open).toEqual(item("a"));
    expect(state.asking).toEqual({ leave: CLOSE, reason: "Name is required." });
    expect(effects.filter((e) => e.type === "flush")).toEqual([]);
  });

  it("rule 3: a save that fails on the way out asks, with what went wrong", () => {
    const asked = run([leave(open(item("a"))), edited(), leave(open(item("b")))]);
    const failed = run([{ type: "saveStarted" }, { type: "saveFailed", message: "That address is already used." }], asked.state);
    expect(failed.state.open).toEqual(item("a"));
    expect(failed.state.asking).toEqual({ leave: open(item("b")), reason: "That address is already used." });
  });

  it("rule 3: Keep editing stays; Discard goes where the leave was headed", () => {
    const asked = run([leave(open(item("a"))), edited("Name is required."), leave(open(item("b")))]);
    const kept = run([{ type: "keepEditing" }], asked.state);
    expect(kept.state.asking).toBeNull();
    expect(kept.state.open).toEqual(item("a"));
    const gone = run([{ type: "discard" }], asked.state);
    expect(gone.state.open).toEqual(item("b"));
    expect(gone.effects).toEqual([{ type: "perform", leave: open(item("b")), closed: item("a"), changed: false }]);
  });

  it("rule 3: a started new item asks, since it is only ever added by hand", () => {
    const untouched = run([leave(open(NEW)), leave(CLOSE)]);
    expect(untouched.state.open).toBeNull();
    const started = run([leave(open(NEW)), edited(), leave(CLOSE)]);
    expect(started.state.asking).toEqual({ leave: CLOSE, reason: NOT_ADDED });
    const invalid = run([leave(open(NEW)), edited("URL is required."), leave(CLOSE)]);
    expect(invalid.state.asking?.reason).toBe("URL is required.");
    // Beside Add in the question, it says what's still missing.
    expect(run([edited("Name is required.")], invalid.state).state.asking?.reason).toBe("Name is required.");
    expect(run([edited()], invalid.state).state.asking).toEqual({ leave: CLOSE, reason: NOT_ADDED });
  });

  it("adding a new item closes its editor and reports the change", () => {
    const { state, effects } = run([leave(open(NEW)), edited(), { type: "added" }]);
    expect(state.open).toBeNull();
    expect(effects.at(-1)).toEqual({ type: "perform", leave: CLOSE, closed: NEW, changed: true });
  });

  // #1393: named and ready, a new theme closed by accident could only be
  // discarded or gone back to.
  it("added from the question about leaving it, goes where the leave was headed", () => {
    const asked = run([leave(open(NEW)), edited(), leave(open(item("b")))]);
    const adding = run([{ type: "saveStarted" }], asked.state);
    expect(adding.state).toMatchObject({ open: NEW, pending: open(item("b")), asking: null, save: "saving" });
    expect(run([{ type: "added" }], adding.state).state.open).toEqual(item("b"));
    // Turned down, it asks again, with why.
    const failed = run([{ type: "saveFailed", message: "Offline" }], adding.state);
    expect(failed.state.asking).toEqual({ leave: open(item("b")), reason: "Offline" });
  });

  it("rule 4: the row is marked Saved only when something was stored", () => {
    const saved = run([leave(open(item("a"))), edited(), { type: "saveStarted" }, { type: "saveSucceeded", dirty: false }, leave(CLOSE)]);
    expect(saved.effects.at(-1)).toMatchObject({ type: "perform", changed: true });
    const looked = run([leave(open(item("a"))), leave(CLOSE)]);
    expect(looked.effects.at(-1)).toMatchObject({ type: "perform", changed: false });
  });

  it("a changed draft clears the last failure, so it is tried again", () => {
    const failed = run([leave(open(item("a"))), edited(), { type: "saveStarted" }, { type: "saveFailed", message: "Offline" }]);
    expect(failed.state.save).toBe("error");
    const retyped = run([edited()], failed.state);
    expect(retyped.state.save).toBe("idle");
    expect(retyped.state.error).toBeNull();
  });

  // #975's review: a password refused while the rest of it was typed said
  // "Couldn't save" beside the right one, and nothing saved it.
  it("says nothing of a failed save of a draft since changed, and saves the draft now before a waiting leave", () => {
    const out = run([leave(open(item("a"))), edited(), { type: "saveStarted" }, edited()]);
    const quiet = run([{ type: "saveFailed", message: "Invalid API key", dirty: true }], out.state);
    expect(quiet.state).toMatchObject({ save: "idle", error: null, asking: null });
    expect(quiet.effects).toEqual([]);
    expect(saveLine(quiet.state).text).toBe("Saving…");

    const leaving = run([leave(CLOSE), { type: "saveFailed", message: "Invalid API key", dirty: true }], out.state);
    expect(leaving.state).toMatchObject({ open: item("a"), pending: CLOSE, asking: null, error: null });
    expect(leaving.effects).toEqual([{ type: "flush" }]);

    // One that can't be saved as it is now asks, with why.
    const invalid = run([edited("Name is required."), leave(CLOSE), { type: "saveFailed", message: "Offline", dirty: true }], out.state);
    expect(invalid.state.asking).toEqual({ leave: CLOSE, reason: "Name is required." });
    // A new one's asks as it does for any change not added.
    const added = run([leave(open(NEW)), edited(), { type: "saveStarted" }, edited(), leave(CLOSE), { type: "saveFailed", message: "Offline", dirty: true }]);
    expect(added.state.asking).toEqual({ leave: CLOSE, reason: NOT_ADDED });
    expect(saveLine(added.state).text).toBe("");
  });

  // #975's review: Save it anyway, pressed while the editor asked about
  // leaving, saved the key but left the question up, and its Discard then
  // closed as if it had been undone.
  it("takes the question about leaving down once nothing is left to lose", () => {
    const asked = run([leave(open(item("a"))), edited(), leave(CLOSE), { type: "saveStarted" }, { type: "saveFailed", message: "Invalid API key" }]);
    expect(asked.state.asking).toEqual({ leave: CLOSE, reason: "Invalid API key" });
    // Saved all the same: the editor stays, without the question.
    const saved = run([{ type: "saveStarted" }, { type: "saveSucceeded", dirty: false }], asked.state);
    expect(saved.state).toMatchObject({ open: item("a"), asking: null, save: "saved" });
    expect(performed(saved.effects)).toEqual([]);
    // Saved, but changed meanwhile: still something to lose.
    expect(run([{ type: "saveStarted" }, { type: "saveSucceeded", dirty: true }], asked.state).state.asking).not.toBeNull();
    // Put back as stored.
    const back = run([{ type: "edited", dirty: false, invalid: null }], asked.state);
    expect(back.state).toMatchObject({ open: item("a"), asking: null, dirty: false });
    // Changed again, but not back: the question stays.
    expect(run([edited()], asked.state).state.asking).not.toBeNull();
  });

  it("says in one line what the save is doing or what is stopping it", () => {
    const at = (events: EditorEvent[]) => saveLine(run([leave(open(item("a"))), ...events]).state).text;
    expect(at([])).toBe("Changes save as you make them");
    expect(at([edited()])).toBe("Saving…");
    expect(at([edited(), { type: "saveStarted" }])).toBe("Saving…");
    expect(at([edited(), { type: "saveStarted" }, { type: "saveSucceeded", dirty: false }])).toBe("Saved");
    expect(at([edited("Name is required.")])).toBe("Not saved: Name is required.");
    expect(at([edited(), { type: "saveStarted" }, { type: "saveFailed", message: "Offline" }])).toBe("Couldn't save: Offline");
    // A new item says what is missing once Add was pressed, not while it's
    // being filled in (#969), and then as it changes.
    expect(saveLine(run([leave(open(NEW))]).state).text).toBe("");
    expect(saveLine(run([leave(open(NEW)), edited("Name is required.")]).state).text).toBe("");
    const tried: EditorEvent[] = [leave(open(NEW)), edited("Name is required."), { type: "addRefused", invalid: "Name is required." }];
    expect(saveLine(run(tried).state).text).toBe("Name is required.");
    expect(saveLine(run([...tried, edited("A URL is required.")]).state).text).toBe("A URL is required.");
    expect(saveLine(run([...tried, edited(null)]).state).text).toBe("");
    // Opening another starts afresh.
    expect(saveLine(run([...tried, leave(open(item("a"))), { type: "discard" }, leave(open(NEW))]).state).text).toBe("");
  });

  // #1371: it read "Couldn't save: Failed to save boards".
  it("says once that a save failed, and what to do where there's no reason", () => {
    const words = (message: string) => saveLine(run([leave(open(item("a"))), edited(), { type: "saveStarted" }, { type: "saveFailed", message }]).state).text;
    for (const message of ["Failed to save boards", "Failed to save the widget", "Failed to save", "Couldn't save the order", ""])
      expect(words(message)).toBe("Couldn't save: Try again in a moment.");
    const asked = run([leave(open(item("a"))), edited(), leave(CLOSE), { type: "saveStarted" }, { type: "saveFailed", message: "Failed to save integrations" }]);
    expect(asked.state.asking?.reason).toBe("Try again in a moment.");
  });

  // #1164: a draft waiting for Save now or Close says so, not "Saving…".
  it("says why a held draft waits, until it's saved or changed back", () => {
    const at = (events: EditorEvent[]) => saveLine(run([leave(open(item("a"))), ...events]).state);
    const held: EditorEvent = { type: "edited", dirty: true, invalid: null, held: "Saves when you press Save now." };
    expect(at([held])).toEqual({ text: "Saves when you press Save now.", tone: "warn" });
    expect(at([held, { type: "saveStarted" }]).text).toBe("Saving…");
    expect(at([held, { type: "saveStarted" }, { type: "saveSucceeded", dirty: false }]).text).toBe("Saved");
    expect(at([held, { type: "edited", dirty: false, invalid: null }]).text).toBe("Changes save as you make them");
    expect(at([held, edited()]).text).toBe("Saving…");
    // Close saves it first, as any pending draft.
    expect(run([leave(open(item("a"))), held, leave({ to: "close" })]).effects.at(-1)).toEqual({ type: "flush" });
  });

  // #1164's review: a test's answer that ends a hold cleared "Couldn't save".
  it("changes only what's held when it's checked again, the last failure still said", () => {
    const failed: EditorEvent = { type: "saveFailed", message: "Sonarr refused the API key" };
    const before = run([leave(open(item("a"))), edited(), { type: "saveStarted" }, failed]).state;
    const out = run([{ type: "rechecked", held: "Saves when you press Save now." }], before);
    expect(out.state).toMatchObject({ save: "error", error: "Sonarr refused the API key", held: "Saves when you press Save now." });
    expect(out.effects).toEqual([]);
    expect(run([{ type: "rechecked", held: "x" }]).state.held).toBeNull();
  });

  // #1529: the item was changed or deleted elsewhere while it was open.
  it("stays on a save refused for a change made elsewhere, and asks before it's left unanswered", () => {
    const asked = run([leave(open(item("a"))), edited(), leave(CLOSE), { type: "saveStarted" }, { type: "elsewhere", what: "changed" }]);
    expect(asked.state).toMatchObject({ open: item("a"), dirty: true, save: "idle", pending: null, asking: null, elsewhere: "changed" });
    const left = run([leave(CLOSE)], asked.state);
    expect(left.effects).toEqual([]);
    expect(left.state.asking).toEqual({ leave: CLOSE, reason: "It was changed elsewhere meanwhile." });
    expect(run([{ type: "answered", dirty: false, invalid: null, held: null }], left.state).state).toMatchObject({ dirty: false, asking: null, elsewhere: null });
    // Changed back by hand, there's nothing left to ask.
    expect(run([{ type: "edited", dirty: false, invalid: null }], asked.state).state.elsewhere).toBeNull();
  });

  it("closes on an item deleted elsewhere as on one that's gone", () => {
    const gone = run([leave(open(item("a"))), edited(), { type: "saveStarted" }, { type: "elsewhere", what: "gone" }]).state;
    expect(run([{ type: "edited", dirty: false, invalid: null }], gone).state.elsewhere).toBe("gone");
    const out = run([leave(CLOSE), { type: "discard" }], gone);
    expect(out.state.open).toBeNull();
    expect(performed(out.effects)).toEqual([{ type: "perform", leave: CLOSE, closed: item("a"), changed: false, gone: true }]);
  });

  it("says a save brought in what was changed elsewhere, till the next one", () => {
    const saved: EditorEvent[] = [edited(), { type: "saveStarted" }, { type: "saveSucceeded", dirty: false, also: true }];
    expect(saveLine(run([leave(open(item("a"))), ...saved]).state).text).toBe("Saved. This was changed elsewhere too, and that change is here now");
    expect(saveLine(run([leave(open(item("a"))), ...saved, edited(), { type: "saveStarted" }, { type: "saveSucceeded", dirty: false }]).state).text).toBe("Saved");
  });
});
