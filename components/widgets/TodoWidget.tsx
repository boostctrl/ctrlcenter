"use client";

import { useId, useRef, useState, type ClipboardEvent, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { apiErrorMessage } from "../admin/apiError";
import { useToast } from "../admin/Toast";
import { controlClasses } from "../admin/ui";
import { handFocus, pressAway } from "../handFocus";
import SectionTitle from "../SectionTitle";
import { useOnWall } from "../useAppLink";
import CardScroll from "./CardScroll";
import { buttonClasses } from "@/lib/buttons";
import { newThemeId } from "@/lib/prefs";
import { MAX_TODO_ITEMS, MAX_TODO_TEXT, TODO_TITLE, changedTodo, todoLines, todoText, type TodoChange, type TodoItem, type TodoList } from "@/lib/todo";

// Two presses this close are one, made twice (ms): the next row has moved up
// under the pointer, or has the keyboard, and would go as well.
const ONE_PRESS = 500;
// How long to wait for an answer (ms): in a shop with little signal one can
// take minutes to fail, and whoever ticked it has gone on by then.
const ANSWER_MS = 20_000;
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

// A change on its way: what it's about, for saying it wasn't saved, what to
// say to a screen reader now, and what to say once it's saved, for one that
// can be undone.
type Sent = { change: TodoChange; about?: string; said?: string; undo?: { words: string; by: Sent } };
type Failed = { change: TodoChange; why: string; retry?: () => void };

// The row a change is made on; null for one made to the list.
const rowOf = (change: TodoChange): string | null => (change.do === "tick" ? change.id : change.do === "remove" && change.ids.length === 1 ? change.ids[0] : null);

// Whether a change that wasn't saved still isn't so: someone else may have
// ticked it, or taken it off, since.
const stillNot = (list: TodoList | null) => (f: Failed) => {
  const row = rowOf(f.change);
  const item = list?.items.find((i) => i.id === row);
  return row === null || !list || (item !== undefined && !(f.change.do === "tick" && f.change.done === item.done));
};

// Whether something can be seen where it is: on the screen, and not scrolled
// out of its card or under a bar. Taken to be where nothing can tell.
function inSight(el: Element | null | undefined): boolean {
  if (!el) return false;
  if (!document.elementFromPoint) return true;
  const { left, top, width, height } = el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
}

const short = (text: string) => (text.length > 60 ? `${text.slice(0, 58).trimEnd()}…` : text);

// A list the household shares (#1438). Whoever's signed in and sees the card
// adds to it and ticks things off; anyone else reads it.
//
// A change shows at once and is sent on its own, one after another, and the
// answer is the list with everyone else's changes in it. So what's here is
// always the server's last list with the changes it hasn't answered made to
// it: one it refuses goes from the card by itself. What's taken off can be put
// back for as long as the word of it is up, as elsewhere in the app.
export default function TodoWidget({
  id,
  title,
  list,
  changeable,
  showTitle = true,
}: {
  id: string;
  title: string;
  // As the board was drawn with it; null when the server couldn't read it.
  list: TodoList | null;
  changeable: boolean;
  showTitle?: boolean;
}) {
  const name = title.trim() || TODO_TITLE;
  // The server's last list, and whether an answer to a change here brought it.
  const [last, setLast] = useState({ list, answer: false });
  const [drawn, setDrawn] = useState(list);
  const [failed, setFailed] = useState<Failed[]>([]);
  if (list !== drawn) {
    setDrawn(list);
    // A board drawn while the change was on its way has the list from before
    // it. Only the one after an answer can: an older list later than that is
    // one put back from a backup.
    const before = last.answer && list && last.list && list.at < last.list.at;
    setLast({ list: before ? last.list : list, answer: false });
    if (!before) setFailed((f) => f.filter(stillNot(list)));
  }
  const [unanswered, setUnanswered] = useState<TodoChange[]>([]);
  const sending = useRef(Promise.resolve());
  // `as`: the id it was sent under, for one that's back as it wasn't saved. Sent
  // again as it is, it counts once, in case only the answer was lost.
  const [draft, setDraft] = useState<{ text: string; as?: string }>({ text: "" });
  const card = useRef<HTMLElement>(null);
  const [said, setSaid] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const full = useRef<HTMLParagraphElement>(null);
  const fieldId = useId();
  const toast = useToast();
  const removedAt = useRef(-ONE_PRESS);

  const all = unanswered.reduce<TodoItem[]>(changedTodo, last.list?.items ?? []);
  // A wall screen, where nobody can tick or clear, has what's left alone.
  const onWall = useOnWall();
  const items = onWall ? all.filter((i) => !i.done) : all;
  const ticked = items.filter((i) => i.done);
  const notOn = (item: TodoItem) => failed.find((f) => rowOf(f.change) === item.id);

  const send = async (sent: Sent) => {
    const { change, undo } = sent;
    const row = rowOf(change);
    let list: TodoList | null = null;
    let why = "CtrlCenter didn't answer, so that wasn't saved.";
    // Said where there's no button by it that says so.
    let tryAgain = " Try again.";
    let again = true;
    try {
      const res = await fetch(`/api/todo/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
        // Ticked on the way out of the page, it's still sent. A browser takes
        // no more than 64 KB of such, which a long list pasted can be over.
        keepalive: change.do !== "put",
        signal: AbortSignal.timeout(ANSWER_MS),
      });
      const data: unknown = await res.json().catch(() => null);
      if (res.ok) list = (data as { list?: TodoList } | null)?.list ?? null;
      else if (res.status === 401) {
        why = "You're signed out, so that wasn't saved. Sign in to change the list.";
        again = false;
        tryAgain = "";
      } else {
        const said = apiErrorMessage(data, "");
        why = said || "That wasn't saved.";
        if (said) tryAgain = "";
      }
    } catch {
      // Said above.
    }
    setUnanswered((u) => u.filter((c) => c !== change));
    if (list) {
      setLast({ list, answer: true });
      setFailed((f) => f.filter(stillNot(list)));
      // Its row has gone from under the finger that ticked it.
      if (change.do === "tick" && !list.items.some((i) => i.id === change.id)) toast(`Someone has removed ${sent.about} from the list`);
      // Once it's so: one that wasn't saved is on the list still.
      if (undo) toast(undo.words, "success", { label: "Undo", onClick: () => make(undo.by) });
      return;
    }
    const retry = () => make(sent);
    const byIt = again && row === null && change.do !== "add" && change.do !== "clear";
    flushSync(() => {
      setFailed((f) => [...f, byIt ? { change, why, retry } : { change, why: why + tryAgain }]);
      // Back to where it was typed, unless something else is being typed there.
      if (change.do === "add") setDraft((d) => (d.text.trim() === "" ? { text: change.text, as: change.id } : d));
    });
    // Said on the row it's about, or by the field; over the page as well where
    // that's out of sight, a list's length away or on a board since left.
    if (inSight(card.current?.querySelector(`[data-failed="${row ?? ""}"]`))) return;
    const over = again && change.do !== "add";
    toast(`${sent.about ? `${sent.about}: ` : ""}${why}${over ? "" : tryAgain}`, "error", over ? { label: "Try again", onClick: retry } : undefined);
  };
  const make = (sent: Sent) => {
    // What it failed at before, on that row or by the field.
    setFailed((f) => f.filter((was) => rowOf(was.change) !== rowOf(sent.change)));
    setSaid(sent.said ?? "");
    setUnanswered((u) => [...u, sent.change]);
    sending.current = sending.current.then(() => send(sent));
  };
  // Where each was, to go back there.
  const takeOff = (change: TodoChange, those: TodoItem[], words: string) =>
    make({
      change,
      about: words,
      undo: {
        words: `Removed ${words}`,
        by: { change: { do: "put", items: items.flatMap((i, at) => (those.includes(i) ? [{ ...i, at }] : [])) }, about: words, said: `Put back ${words}` },
      },
    });
  // Ready for the next thing, by the button too, with a phone's keyboard still
  // up; what's added pushed the field down, out of a card at a set height. A
  // list that's full now has no field.
  const stay = () => {
    if (!field.current) return void handFocus(full.current);
    field.current.focus({ preventScroll: true });
    field.current.scrollIntoView?.({ block: "nearest" });
  };
  // What has the keyboard once there's nothing left to press where it was: the
  // field, or after a finger, which it would open a phone's keyboard for, the
  // button by it. `presses`: a click's, none for one made with a key.
  const beside = (presses: number) => (presses === 0 ? field.current : field.current?.form?.querySelector("button"));
  // A list pasted from a note or a message, a thing to a line: as many as
  // there's room for. One line goes into the field as it does anywhere.
  const paste = (e: ClipboardEvent) => {
    const lines = todoLines(e.clipboardData.getData("text"));
    if (lines.length < 2) return;
    e.preventDefault();
    const put = lines.slice(0, MAX_TODO_ITEMS - items.length).map((text) => ({ id: newThemeId(), text, done: false }));
    if (put.length === 0) return;
    const words = count(put.length, "thing");
    flushSync(() =>
      make({
        change: { do: "put", items: put },
        about: words,
        undo: {
          words: put.length < lines.length ? `Added ${put.length} of ${lines.length} things. A list holds ${MAX_TODO_ITEMS} at most.` : `Added ${words}`,
          by: { change: { do: "remove", ids: put.map((i) => i.id) }, about: words, said: `Removed ${words}` },
        },
      })
    );
    stay();
  };

  const add = (e: FormEvent) => {
    e.preventDefault();
    const text = todoText(draft.text);
    if (text === "") return;
    flushSync(() => {
      make({ change: { do: "add", id: draft.as ?? newThemeId(), text }, about: short(text), said: `Added ${text}` });
      setDraft({ text: "" });
    });
    stay();
  };

  return (
    <section ref={card}>
      {showTitle && <SectionTitle>{name}</SectionTitle>}
      <div className="glass-card p-6">
        <CardScroll>
          {last.list === null ? (
            <p className="text-sm text-ink-60">The list can&apos;t be read just now.</p>
          ) : (
            <>
              {items.length === 0 && <p className="text-sm text-ink-55">{all.length > 0 ? "Nothing left to do." : "Nothing on the list."}</p>}
              {items.length > 0 && !changeable && (
                <ul className="space-y-2.5" data-rows>
                  {items.map((item) => (
                    <li key={item.id} className="flex items-start gap-3 text-sm leading-relaxed">
                      <Mark done={item.done} />
                      <Words item={item} />
                      {item.done && <span className="sr-only">, done</span>}
                    </li>
                  ))}
                </ul>
              )}
              {items.length > 0 && changeable && (
                <ul className="-my-1" data-rows>
                  {items.map((item) => (
                    <li key={item.id} className="group flex flex-wrap items-start gap-x-1">
                      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 py-1.5 text-sm leading-relaxed on-phone:py-[calc(1.375rem-0.5lh)] off-phone:pointer-coarse:py-[calc(1.375rem-0.5lh)]">
                        <input
                          type="checkbox"
                          checked={item.done}
                          onChange={(e) => make({ change: { do: "tick", id: item.id, done: e.target.checked }, about: short(item.text) })}
                          className="accent-focus mt-[calc(0.5lh-0.5rem)] h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent-from)]"
                        />
                        <Words item={item} />
                      </label>
                      {/* Seen when the row is pointed at or has the keyboard,
                          so a list isn't half crosses; always for a finger. */}
                      <button
                        type="button"
                        data-remove
                        aria-label={`Remove ${item.text}`}
                        title="Remove"
                        onClick={(e) => {
                          if (e.detail > 1 || e.timeStamp - removedAt.current < ONE_PRESS) return;
                          removedAt.current = e.timeStamp;
                          pressAway(e.currentTarget, "[data-remove]", () => takeOff({ do: "remove", ids: [item.id] }, [item], short(item.text)), () => beside(e.detail));
                        }}
                        className="-mr-2 flex h-[calc(1lh+0.75rem)] w-8 shrink-0 items-center justify-center rounded-[var(--control-radius)] text-sm leading-relaxed text-ink-55 transition-colors group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-fg/10 hover:text-fg on-phone:-mr-3 on-phone:h-11 on-phone:w-11 off-phone:not-pointer-coarse:opacity-0 off-phone:pointer-coarse:-mr-3 off-phone:pointer-coarse:h-11 off-phone:pointer-coarse:w-11"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                          <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                      </button>
                      <NotSaved of={item.id} failed={notOn(item)} className="mb-1.5 basis-full pl-7" />
                    </li>
                  ))}
                </ul>
              )}
              {/* Its ticks look pressable, and pressing one did nothing. */}
              {!changeable && !onWall && items.length > 0 && <p className="mt-3 text-xs text-ink-60">To change it, sign in.</p>}
              {changeable && (
                <>
                  {items.length < MAX_TODO_ITEMS || draft.text !== "" ? (
                    <form onSubmit={add} className="mt-3 flex items-center gap-2">
                      <label htmlFor={fieldId} className="sr-only">
                        Add to {name}
                      </label>
                      <input
                        id={fieldId}
                        ref={field}
                        value={draft.text}
                        maxLength={MAX_TODO_TEXT}
                        autoComplete="off"
                        enterKeyHint="done"
                        placeholder="Add to the list"
                        onChange={(e) => setDraft({ text: e.target.value })}
                        onPaste={paste}
                        // With room under it for a word over the page, on a phone.
                        className={`${controlClasses} min-w-0 flex-1 text-sm on-phone:scroll-mb-20`}
                      />
                      {/* Pressed, it leaves the field the focus it has. */}
                      <button type="submit" onMouseDown={(e) => e.preventDefault()} className={`${buttonClasses("ghost", "sm")} shrink-0`}>
                        Add
                      </button>
                    </form>
                  ) : (
                    <p ref={full} tabIndex={-1} className="mt-3 text-xs text-ink-55 outline-none">The list is full. Clear what&apos;s ticked, or remove something, to add more.</p>
                  )}
                  <NotSaved of="" failed={failed.findLast((f) => rowOf(f.change) === null)} className="mt-2" />
                  {ticked.length > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        flushSync(() => takeOff({ do: "clear", ids: ticked.map((i) => i.id) }, ticked, count(ticked.length, "ticked thing")));
                        handFocus(beside(e.detail));
                      }}
                      className={`${buttonClasses("ghost", "sm")} mt-3`}
                    >
                      Clear {ticked.length} ticked
                    </button>
                  )}
                  <p role="status" className="sr-only">
                    {said}
                  </p>
                </>
              )}
            </>
          )}
        </CardScroll>
      </div>
    </section>
  );
}

const Words = ({ item }: { item: TodoItem }) => (
  <span className={`min-w-0 [overflow-wrap:anywhere] ${item.done ? "text-ink-50 line-through" : "text-ink-80"}`}>{item.text}</span>
);

// Why a change wasn't saved, where it was made.
const NotSaved = ({ of, failed, className }: { of: string; failed: Failed | undefined; className: string }) =>
  failed ? (
    <p role="alert" data-failed={of} className={`${className} text-xs text-status-down`}>
      {failed.why}
      {failed.retry && (
        <button type="button" onClick={failed.retry} className={`${buttonClasses("ghost", "sm")} ml-3`}>
          Try again
        </button>
      )}
    </p>
  ) : null;

// Beside an item nobody here can tick: a dot, or a tick on its own. A box, even
// a grey one, looked as if it could be pressed.
const Mark = ({ done }: { done: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="mt-[calc(0.5lh-0.5rem)] shrink-0 text-ink-50">
    {done ? <path d="M3.5 8.5l3 3 6-7" /> : <circle cx="8" cy="8" r="2.25" fill="currentColor" stroke="none" />}
  </svg>
);
