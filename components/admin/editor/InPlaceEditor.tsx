"use client";

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { buttonClasses } from "@/lib/buttons";
import { useClearOfFocus } from "@/components/useClearOfFocus";
import AsideStrip from "./AsideStrip";
import ElsewhereBar from "./ElsewhereBar";
import { useEscapeAround } from "@/components/useEscapeAround";
import { useIsPhone } from "@/components/useIsLarge";
import { NOT_ADDED, saveLine, type EditorState } from "./editorMachine";
import { NumberFieldsContext, useNumberFields } from "./numberFields";
import type { Elsewhere } from "./useItemEditor";

// The editor a row opens into, in place (#585): a header (what is open and
// how it stands), its sections down the left with a line each on what they
// hold, the open section's form, and a footer with the save state. Under
// about 680px of its own width the sections become a strip across the top,
// and on a phone it is the whole page (see globals.css, data-inplace-editor).
//
// It shows; the list's useItemEditor decides. Esc asks to close, and
// Ctrl/⌘+S saves at once.

export type EditorSection = {
  id: string;
  label: string;
  // One line on what the section holds as it stands.
  summary: string;
  // The summary on as many lines as it needs, where it lists several
  // things and its end matters as much as its start (a theme's fonts).
  summaryWraps?: boolean;
  // A dot beside the label, for a section with a state of its own.
  dot?: string;
  content: ReactNode;
};

const TONE = { quiet: "text-ink-50", ok: "text-status-up", warn: "text-status-warning", down: "text-status-down" };

// A field where Enter means "done" rather than a new line or a choice.
const LINE_TYPES = new Set(["text", "url", "email", "password", "search", "number", "tel"]);
const isLineField = (t: EventTarget | null): boolean =>
  t instanceof HTMLInputElement && LINE_TYPES.has(t.type) && t.getAttribute("role") !== "combobox";

// At the foot of the screen while the form runs on under it, above a phone's
// bottom bar, as the theme builder's strip of changes is.
export const STUCK = "sticky bottom-0 z-10 max-md:bottom-[calc(3.625rem+max(0.375rem,env(safe-area-inset-bottom)))]";

// A question in the footer's place.
const QUESTION = "rounded-b-[inherit] border-t border-status-warning/40 bg-[color-mix(in_srgb,var(--status-warning)_10%,var(--background))] px-4 py-3 sm:px-5";

// Save now, which a save turns off: with the keyboard on it, it says so and
// stays where it is, as one that's disabled drops the focus to the page.
function SaveNow({ off, onSave }: { off: boolean; onSave: () => void }) {
  const [here, setHere] = useState(false);
  return (
    <button
      type="button"
      data-editor-save
      onClick={() => !off && onSave()}
      onFocus={() => setHere(true)}
      onBlur={() => setHere(false)}
      disabled={off && !here}
      aria-disabled={off || undefined}
      className={`${buttonClasses("ghost", "sm")} aria-disabled:cursor-default aria-disabled:opacity-50`}
    >
      Save now
    </button>
  );
}

export default function InPlaceEditor({
  label,
  icon,
  title,
  statusLine,
  statusWarn = false,
  // What the back button on a phone says: the list's name.
  listName,
  sections,
  section,
  onSection,
  state,
  elsewhere = null,
  adding,
  noun,
  addLabel,
  deleteLabel = "Delete",
  headerExtra,
  aside,
  asideStrip,
  footerActions,
  note,
  onClose: close,
  onSaveNow,
  onDoneTyping,
  onAdd,
  onDelete: remove,
  onKeepEditing: keepEditing,
  onDiscard: discard,
}: {
  label: string;
  icon: ReactNode;
  title: string;
  statusLine: ReactNode;
  // A line of words that says what's wrong, in the warning's color.
  statusWarn?: boolean;
  listName: string;
  sections: EditorSection[];
  section: string;
  onSection: (id: string) => void;
  state: EditorState;
  // What was done to the item elsewhere meanwhile, to be answered (#1529).
  elsewhere?: Elsewhere | null;
  adding: boolean;
  // "app", "bookmark": for the Add button, unless `addLabel` names it
  // ("Connect").
  noun: string;
  addLabel?: string;
  deleteLabel?: string;
  // A control for the whole editor, in its header (a theme's Dark / Light).
  headerExtra?: ReactNode;
  // Shown beside the form, whichever section is open (a theme's preview);
  // above it once the editor is narrow.
  aside?: ReactNode;
  // The aside in a line or two, kept in sight at the top of the screen once
  // the aside above the form has scrolled away.
  asideStrip?: ReactNode;
  // More to do to the item, beside Delete in the footer.
  footerActions?: ReactNode;
  // Said at the foot in place of "Changes save as you make them", while
  // something in it waits for a Save of its own (#1195).
  note?: string;
  onClose: () => void;
  onSaveNow: () => void;
  // A field was left, or Enter pressed in it (useItemEditor's `typing`).
  onDoneTyping?: () => void;
  onAdd: () => void;
  onDelete?: () => void;
  onKeepEditing: () => void;
  onDiscard: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const uid = useId();
  const isNew = state.open?.kind === "new";
  const current = sections.find((s) => s.id === section) ?? sections[0];
  const numbers = useNumberFields();
  const onClose = () => {
    numbers.leave();
    close();
  };
  // Nothing to say of a number in what isn't going, or isn't kept.
  const forgetting = (does: () => void) => () => {
    numbers.forget();
    does();
  };
  const onKeepEditing = forgetting(keepEditing);
  const onDiscard = forgetting(discard);
  const onDelete = remove && forgetting(remove);
  const said = saveLine(state);
  const line = note && said.tone === "quiet" ? { ...said, text: note } : said;
  // A number a field doesn't take isn't in the draft, so the line above knows
  // nothing of it: "Saved", under the field's error (#1536).
  const typed = !isNew && (line.tone === "ok" || line.tone === "quiet") ? numbers.error : null;
  // What stopped a save stays in sight (#1347): said at the foot of a long
  // form, it was below the screen, and the change looked saved. The same for
  // the question about leaving. What only waits to be saved doesn't: it's
  // chosen, not wrong.
  const wrong = line.tone === "down" || (line.tone === "warn" && line.text !== state.held);
  // On a phone the foot is half a screen or more below the field being
  // changed, and nothing there said it was saved: once something's changed,
  // that stays in sight too, with Close. What else can be done to the item is
  // under it, in its place at the end.
  const phone = useIsPhone();
  const stuck = wrong || (phone && !isNew && (state.dirty || state.save !== "idle"));
  const more = (onDelete || footerActions) && (
    <>
      {onDelete && (
        <button type="button" onClick={onDelete} className={buttonClasses("danger", "sm")}>
          {deleteLabel}
        </button>
      )}
      {footerActions}
    </>
  );
  const asideRef = useRef<HTMLDivElement>(null);

  // The question about leaving takes the footer's place, and with it the
  // Close or Cancel just pressed: the keyboard fell to the page, and the
  // next Tab started again from the top (#794). It goes to the question's
  // first button, and once that's answered by keeping on, back to the
  // button that asked to leave. Only when it fell: Escape in a field, or
  // the header's Close, leaves it where it is. The same for the question about
  // what was changed elsewhere, which comes as somebody types: answered, it's
  // back in the field it was in, where the next Enter doesn't close the editor
  // (#1529's try-out).
  const asking = state.asking ? "leave" : elsewhere ? "elsewhere" : null;
  const addable = isNew && state.asking?.reason === NOT_ADDED;
  const bar = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const elsewhereBar = useRef<HTMLDivElement>(null);
  useClearOfFocus(bar, asking === "leave");
  useClearOfFocus(elsewhereBar, asking === "elsewhere");
  useClearOfFocus(footer, stuck && !asking);
  const wasAsking = useRef(asking);
  const lastField = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const was = wasAsking.current;
    if (was === asking) return;
    wasAsking.current = asking;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    if (!asking && was === "elsewhere" && lastField.current?.isConnected) return lastField.current.focus();
    const to = asking
      ? (asking === "leave" ? bar : elsewhereBar).current?.querySelector<HTMLElement>("button")
      : footer.current?.querySelector<HTMLElement>("[data-editor-leave]");
    to?.focus();
  }, [asking]);

  // Escape with the keyboard still outside it, on the Configure or Connect
  // that opened it, closes it too (#1159: only Escape from inside did).
  useEscapeAround(ref, () => (state.asking ? onKeepEditing() : onClose()));

  function onKeyDown(e: KeyboardEvent) {
    // A dialog opened from in here (the icon picker) is rendered elsewhere
    // but its keys still bubble through React: leave those to it.
    if (!(e.target instanceof Node) || !ref.current?.contains(e.target)) return;
    if (e.key === "Escape" && !e.defaultPrevented) {
      e.preventDefault();
      if (state.asking) onKeepEditing();
      else onClose();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (isNew) onAdd();
      else onSaveNow();
    } else if (isNew && e.key === "Enter" && !e.defaultPrevented && !e.shiftKey && !e.nativeEvent.isComposing && isLineField(e.target)) {
      // Enter in a one-line field adds it, as a form's would (#881).
      e.preventDefault();
      if (!adding) onAdd();
    } else if (!isNew && e.key === "Enter" && !e.nativeEvent.isComposing && isLineField(e.target)) {
      onDoneTyping?.();
    }
  }

  // Arrow keys move between the sections, as a tab list does.
  function onTabKey(e: KeyboardEvent, index: number) {
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    const to = e.key === "Home" ? 0 : e.key === "End" ? sections.length - 1 : step ? (index + step + sections.length) % sections.length : -1;
    if (to < 0) return;
    e.preventDefault();
    onSection(sections[to].id);
    document.getElementById(`${uid}-tab-${sections[to].id}`)?.focus();
  }

  return (
    <section
      ref={ref}
      data-inplace-editor
      // An item's fields are saved as they're typed, once they're saved; a
      // new item's are a draft till it's added, and an item's changes that
      // can't be saved yet are one too (whenFree.ts).
      data-text-kept={!isNew && !state.dirty && !numbers.error ? "true" : "false"}
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      // Not as the window goes behind another, for the rest of an address to
      // be looked up: the field still has the keyboard when it's back.
      onBlur={(e) => e.target !== document.activeElement && onDoneTyping?.()}
      // A card like any other, so the text tokens tuned for a card's surface
      // keep their contrast (#273), with the accent on its border to mark it
      // as the row that is open.
      className="inplace-editor glass-card @container my-2 scroll-mt-20 border-[color-mix(in_srgb,var(--accent-from)_45%,transparent)] outline-none [--surface-lift:0px]"
    >
      {/* On the narrowest phones what's in the header has a line of its own:
          beside it, a title broke mid-word ("Grandmot/her's"). */}
      <div className="flex items-center gap-3 border-b border-fg/10 py-3 pr-3 pl-4 sm:pl-5 @max-[20rem]:flex-wrap">
        <button
          type="button"
          onClick={onClose}
          aria-label={`Back to ${listName}`}
          className={`${buttonClasses("plain", "icon")} -ml-2 sm:hidden`}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        {/* On a phone it gives its room to the title, where there's a control
            in the header too. */}
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-fg/5 ring-1 ring-fg/10 ${headerExtra ? "max-sm:hidden" : ""}`}>{icon}</span>
        <div className="min-w-0 flex-1">
          {/* On up to three lines on a phone, where it's cut soonest: names
              that start alike couldn't be told apart (#1347). */}
          <h2 title={title} className="text-base leading-tight font-semibold text-ink-90 max-sm:line-clamp-3 max-sm:[overflow-wrap:anywhere] sm:truncate">
            {title}
          </h2>
          {/* Room inside for a status dot's halo, which the line's edge cut. */}
          <p className="-mx-1 -mt-0.5 -mb-1 flex min-w-0 items-center gap-2 truncate p-1 text-xs text-ink-50">
            {/* A line of words takes up to three lines on a phone rather than
                stopping mid-list ("Integration · for members · a third
                width ·", #1173), and ends in an ellipsis where it's cut. */}
            {typeof statusLine === "string" ? (
              <span className={`min-w-0 max-sm:line-clamp-3 max-sm:whitespace-normal sm:truncate ${statusWarn ? "text-status-warning" : ""}`}>{statusLine}</span>
            ) : (
              statusLine
            )}
          </p>
        </div>
        {headerExtra && <div className="shrink-0 @max-[20rem]:basis-full">{headerExtra}</div>}
        <button type="button" onClick={onClose} aria-label="Close" className={`${buttonClasses("plain", "icon")} max-sm:hidden`}>
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M18 6L6 18 M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* An aside is above the rest until there's room for three columns: beside
          them it left the fields some 200px (#1287). */}
      <div className="relative flex flex-col gap-x-7 gap-y-3 px-4 pt-4 pb-5 sm:px-5 @[680px]:flex-row @[680px]:flex-wrap @[900px]:flex-nowrap">
        {asideStrip && <AsideStrip of={asideRef}>{asideStrip}</AsideStrip>}
        <div
          role="tablist"
          aria-label={`${title} settings`}
          aria-orientation="vertical"
          // Narrow, the tabs wrap onto a second line rather than scroll out
          // of sight with nothing to say they're there (#726).
          className="-mx-1 flex shrink-0 flex-wrap gap-1 px-1 pb-1 @[680px]:w-48 @[680px]:flex-col @[680px]:flex-nowrap @[680px]:pb-0"
        >
          {sections.map((s, i) => {
            const on = s.id === current.id;
            return (
              <button
                key={s.id}
                id={`${uid}-tab-${s.id}`}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls={`${uid}-pane`}
                tabIndex={on ? 0 : -1}
                onClick={() => onSection(s.id)}
                onKeyDown={(e) => onTabKey(e, i)}
                className={`marks-chosen flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors max-sm:px-2 max-md:min-h-11 pointer-coarse:min-h-11 ${
                  on ? "bg-fg/10 font-semibold text-fg" : "font-medium text-ink-70 hover:bg-fg/5 hover:text-fg"
                }`}
              >
                <span className="flex min-w-0 flex-col">
                  <span>{s.label}</span>
                  <span className={`hidden text-xs font-normal text-ink-50 @[680px]:block ${s.summaryWraps ? "[overflow-wrap:anywhere]" : "truncate"}`}>{s.summary}</span>
                </span>
                {s.dot && <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${s.dot}`} />}
              </button>
            );
          })}
        </div>
        {/* As tall as what it holds, or the sections beside it: a set
            height left a short section over an empty stretch (#916: an
            integration's Alerts, a hint over some 200px of nothing). */}
        <div
          id={`${uid}-pane`}
          role="tabpanel"
          aria-labelledby={`${uid}-tab-${current.id}`}
          data-editor-pane
          onFocus={(e) => (lastField.current = e.target)}
          className="flex min-w-0 flex-1 flex-col gap-4"
        >
          <NumberFieldsContext value={numbers.fields}>{current.content}</NumberFieldsContext>
        </div>
        {aside && <div ref={asideRef} className="order-first shrink-0 @[680px]:basis-full @[900px]:sticky @[900px]:top-4 @[900px]:order-none @[900px]:w-72 @[900px]:basis-auto @[900px]:self-start">{aside}</div>}
      </div>

      {state.asking ? (
        <div
          ref={bar}
          role="group"
          aria-label={isNew ? "Not added yet" : "Changes that can't be saved"}
          className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${QUESTION} ${STUCK}`}
        >
          {/* A new one has nothing saved to change: it isn't added yet, or
              can't be, and says why (#1116's try-out: "has changes that
              can't be saved" of a form Add would have taken). */}
          <p role="alert" className="min-w-0 flex-1 basis-60 text-sm text-ink-90">
            <strong className="font-semibold">{title}</strong>{" "}
            {isNew
              ? addable
                ? "hasn't been added yet."
                : `can't be added yet. ${state.asking.reason}`
              : `has changes that can't be saved. ${state.asking.reason}`}
          </p>
          <button type="button" onClick={onKeepEditing} className={buttonClasses(addable ? "ghost" : "primary", "sm")}>
            Keep editing
          </button>
          <button type="button" onClick={onDiscard} className={buttonClasses("ghost", "sm")}>
            Discard changes
          </button>
          {/* One Add would take can be added from here (#1393's try-out),
              and what was pressed goes on. */}
          {addable && (
            <button type="button" onClick={onAdd} className={buttonClasses("primary", "sm")}>
              {addLabel ?? `Add ${noun}`}
            </button>
          )}
        </div>
      ) : elsewhere ? (
        <ElsewhereBar
          ref={elsewhereBar}
          title={title}
          elsewhere={elsewhere}
          error={state.error}
          saving={state.save === "saving"}
          className={`${QUESTION} ${STUCK}`}
        />
      ) : (
        <div ref={footer} className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-fg/10 px-4 py-3 sm:px-5 ${stuck ? `glass-card-solid ${phone && more ? "" : "rounded-b-[inherit]"} ${STUCK}` : ""}`}>
          {!phone && more}
          <span role="status" className={`min-w-0 flex-1 basis-40 text-right text-xs ${TONE[typed ? "warn" : line.tone]}`}>
            {typed ? `Not saved yet. ${typed}` : line.text}
          </span>
          {isNew ? (
            // Together, Add after Cancel, when the line wraps on a phone,
            // where Add went to the left of the next line (#881).
            <span className="ml-auto flex shrink-0 gap-2">
              <button type="button" data-editor-leave onClick={onClose} className={buttonClasses("ghost", "sm")}>
                Cancel
              </button>
              {/* Held, not disabled, while adding: a disabled button lets go
                  of the keyboard, which a failed add then left on the page
                  (#1103). */}
              <button
                type="button"
                onClick={() => {
                  if (!adding) onAdd();
                }}
                aria-disabled={adding || undefined}
                className={`${buttonClasses("primary", "sm")} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
              >
                {addLabel ?? `Add ${noun}`}
              </button>
            </span>
          ) : (
            // Together too: at a tablet's width Close went to the left of a
            // line of its own.
            <span className="ml-auto flex shrink-0 gap-2">
              <SaveNow off={!state.dirty || !!state.invalid || state.save === "saving"} onSave={onSaveNow} />
              <button type="button" data-editor-leave onClick={onClose} className={buttonClasses("primary", "sm")}>
                Close
              </button>
            </span>
          )}
        </div>
      )}
      {phone && !asking && more && <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-fg/10 px-4 py-3">{more}</div>}
    </section>
  );
}
