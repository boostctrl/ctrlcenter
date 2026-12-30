"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { apiErrorMessage } from "../admin/apiError";
import { useToast } from "../admin/Toast";
import { controlClasses } from "../admin/ui";
import { handFocus, pressAway } from "../handFocus";
import SectionTitle from "../SectionTitle";
import CardScroll from "./CardScroll";
import { buttonClasses } from "@/lib/buttons";
import { newThemeId } from "@/lib/prefs";
import { MAX_TODO_ITEMS, MAX_TODO_TEXT, TODO_TITLE, changedTodo, todoText, type TodoChange, type TodoItem, type TodoList, type TodoPut } from "@/lib/todo";

// Two presses this close are one, made twice (ms): the next row has moved up
// under the pointer, or has the keyboard, and would go as well.
const ONE_PRESS = 500;
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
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
  if (list !== drawn) {
    setDrawn(list);
    // A board drawn while the change was on its way has the list from before
    // it. Only the one after an answer can: an older list later than that is
    // one put back from a backup.
    const before = last.answer && list && last.list && list.at < last.list.at;
    setLast({ list: before ? last.list : list, answer: false });
  }
  const [unanswered, setUnanswered] = useState<TodoChange[]>([]);
  const sending = useRef(Promise.resolve());
  // `as`: the id it was sent under, for one that's back as it wasn't saved. Sent
  // again as it is, it counts once, in case only the answer was lost.
  const [draft, setDraft] = useState<{ text: string; as?: string }>({ text: "" });
  const [problem, setProblem] = useState("");
  const [said, setSaid] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const toast = useToast();
  const removedAt = useRef(-ONE_PRESS);

  const items = unanswered.reduce<TodoItem[]>(changedTodo, last.list?.items ?? []);
  const ticked = items.filter((i) => i.done);

  const send = async (change: TodoChange, off?: { words: string; back: TodoPut[] }) => {
    let list: TodoList | null = null;
    let why = "CtrlCenter didn't answer, so that wasn't saved. Try again.";
    try {
      const res = await fetch(`/api/todo/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
        // Ticked on the way out of the page, it's still sent.
        keepalive: true,
      });
      const data: unknown = await res.json().catch(() => null);
      if (res.ok) list = (data as { list?: TodoList } | null)?.list ?? null;
      else if (res.status === 401) why = "You're signed out, so that wasn't saved. Sign in to change the list.";
      else why = apiErrorMessage(data, "That wasn't saved. Try again.");
    } catch {
      // Said above.
    }
    setUnanswered((u) => u.filter((c) => c !== change));
    if (list) {
      setLast({ list, answer: true });
      // Once it's so: one that wasn't saved is on the list still.
      if (off) toast(`Removed ${off.words}`, "success", { label: "Undo", onClick: () => make({ do: "put", items: off.back }, `Put back ${off.words}`) });
      return;
    }
    setProblem(why);
    if (change.do !== "add") return;
    // Back to where it was typed, unless something else is being typed there.
    setDraft((d) => (d.text.trim() === "" ? { text: change.text, as: change.id } : d));
  };
  const make = (change: TodoChange, words = "", off?: { words: string; back: TodoPut[] }) => {
    setProblem("");
    setSaid(words);
    setUnanswered((u) => [...u, change]);
    sending.current = sending.current.then(() => send(change, off));
  };
  // Where each was, to go back there.
  const takeOff = (change: TodoChange, those: TodoItem[], words: string) =>
    make(change, "", { words, back: items.flatMap((i, at) => (those.includes(i) ? [{ ...i, at }] : [])) });

  const add = (e: FormEvent) => {
    e.preventDefault();
    const text = todoText(draft.text);
    if (text === "") return;
    flushSync(() => {
      make({ do: "add", id: draft.as ?? newThemeId(), text }, `Added ${text}`);
      setDraft({ text: "" });
    });
    // The new item pushed the field down, out of a card at a set height.
    field.current?.scrollIntoView?.({ block: "nearest" });
  };

  return (
    <section>
      {showTitle && <SectionTitle>{name}</SectionTitle>}
      <div className="glass-card p-6">
        <CardScroll>
          {last.list === null ? (
            <p className="text-sm text-ink-60">The list can&apos;t be read just now.</p>
          ) : (
            <>
              {items.length === 0 && <p className="text-sm text-ink-55">Nothing on the list.</p>}
              {items.length > 0 && !changeable && (
                <ul className="space-y-2.5" data-rows>
                  {items.map((item) => (
                    <li key={item.id} className="flex items-start gap-3 text-sm leading-relaxed">
                      <Box done={item.done} />
                      <Words item={item} />
                      {item.done && <span className="sr-only">, done</span>}
                    </li>
                  ))}
                </ul>
              )}
              {items.length > 0 && changeable && (
                <ul className="-my-1" data-rows>
                  {items.map((item) => (
                    <li key={item.id} className="group flex items-start gap-1">
                      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 py-1.5 text-sm leading-relaxed on-phone:py-[calc(1.375rem-0.5lh)] off-phone:pointer-coarse:py-[calc(1.375rem-0.5lh)]">
                        <input
                          type="checkbox"
                          checked={item.done}
                          onChange={(e) => make({ do: "tick", id: item.id, done: e.target.checked })}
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
                          pressAway(e.currentTarget, "[data-remove]", () => takeOff({ do: "remove", ids: [item.id] }, [item], short(item.text)), () => field.current);
                        }}
                        className="-mr-2 flex h-[calc(1lh+0.75rem)] w-8 shrink-0 items-center justify-center rounded-[var(--control-radius)] text-sm leading-relaxed text-ink-55 transition-colors group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-fg/10 hover:text-fg on-phone:-mr-3 on-phone:h-11 on-phone:w-11 off-phone:not-pointer-coarse:opacity-0 off-phone:pointer-coarse:-mr-3 off-phone:pointer-coarse:h-11 off-phone:pointer-coarse:w-11"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                          <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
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
                        className={`${controlClasses} min-w-0 flex-1 text-sm`}
                      />
                      <button type="submit" className={`${buttonClasses("ghost", "sm")} shrink-0`}>
                        Add
                      </button>
                    </form>
                  ) : (
                    <p className="mt-3 text-xs text-ink-55">The list is full. Clear what&apos;s ticked, or remove something, to add more.</p>
                  )}
                  {problem !== "" && (
                    <p role="alert" className="mt-2 text-xs text-status-down">
                      {problem}
                    </p>
                  )}
                  {ticked.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        flushSync(() => takeOff({ do: "clear", ids: ticked.map((i) => i.id) }, ticked, count(ticked.length, "ticked thing")));
                        handFocus(field.current);
                      }}
                      className={`${buttonClasses("plain", "sm")} mt-2 -ml-3`}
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

// The box of an item nobody here can tick.
function Box({ done }: { done: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="mt-[calc(0.5lh-0.5rem)] shrink-0 text-ink-50">
      <rect x="1.5" y="1.5" width="13" height="13" rx="3" />
      {done && <path d="M4.5 8.5l2.5 2.5 4.5-5.5" />}
    </svg>
  );
}
