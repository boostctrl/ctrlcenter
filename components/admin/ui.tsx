"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  type ButtonHTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import {
  buttonClasses,
  type ButtonSize,
  type ButtonVariant,
} from "@/lib/buttons";
import { settingsCardId } from "@/lib/nav";

// The admin form chrome, in one place. The layout rules these primitives
// encode (#180): labels sit ABOVE text/select controls (TextField,
// SelectField, TextArea, NumberField); label-LEFT rows are only for toggles,
// chip groups, and compact numbers (ToggleRow, ControlRow, NumberRow). Short
// fields pair up in a grid at the call site; numeric inputs stay compact.

// Control chrome for the odd inputs the components below don't cover
// (datalist text inputs, datetime-local) — so even those can't drift.
export const controlClasses =
  "accent-focus rounded-lg border border-fg/10 bg-fg/[0.06] px-3 py-2 text-fg placeholder-fg/30 outline-none transition-colors hover:border-fg/25";

// The label above a stacked field, and the heading of a list panel — one
// class so every field name in the portal carries the same weight.
export const fieldLabelClasses = "text-[13px] font-medium text-ink-60";

// The muted explainer under a control or at the end of a card.
export function Hint({ children }: { children: ReactNode }) {
  return <p className="text-xs text-ink-40">{children}</p>;
}

// What a field with a limit says once it's reached (#916, #928, #940): it
// stopped taking what was typed, and cut a pasted name short mid-word,
// without a word why. A status, so it's said as it appears: empty below the
// limit, and then out of the layout but still there to a screen reader,
// which says a status's change and not one that arrives with its words.
// Outside the field's label, which would take it into the field's name;
// the field points its aria-describedby at `id` instead.
export function MaxLengthNote({ id, value, max }: { id?: string; value: unknown; max: number | undefined }) {
  const at = typeof value === "string" && !!max && value.length >= max;
  return (
    <span id={id} role="status" className="text-xs text-ink-60 empty:sr-only">
      {at ? `It takes up to ${max} characters.` : ""}
    </span>
  );
}

// `ref` reaches the input (React 19 passes it as a prop), for a form that
// decides where focus starts.
export function TextField({
  label,
  hint,
  ...props
}: {
  label: string;
  hint?: ReactNode;
  ref?: Ref<HTMLInputElement>;
} & InputHTMLAttributes<HTMLInputElement>) {
  const noteId = useId();
  const hintId = useId();
  if (props.maxLength === undefined) {
    return (
      <label className="flex flex-col gap-1.5 text-sm">
        <span className={fieldLabelClasses}>{label}</span>
        <input {...props} className={controlClasses} />
        {hint && <span className="text-xs text-ink-40">{hint}</span>}
      </label>
    );
  }
  // With a limit, its note sits beside the label, not in it, laid out as
  // if it were (`contents`), and describes the field; so does its hint,
  // which often says the limit (#1173).
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <label className="contents">
        <span className={fieldLabelClasses}>{label}</span>
        <input
          {...props}
          aria-describedby={[props["aria-describedby"], hint ? hintId : null, noteId].filter(Boolean).join(" ")}
          className={controlClasses}
        />
      </label>
      {hint && (
        <span id={hintId} className="text-xs text-ink-40">
          {hint}
        </span>
      )}
      <MaxLengthNote id={noteId} value={props.value} max={props.maxLength} />
    </div>
  );
}

export function SelectField({
  label,
  hint,
  ...props
}: {
  label: string;
  hint?: ReactNode;
} & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className={fieldLabelClasses}>{label}</span>
      {/* The native dropdown arrow differs per OS and disappears into the
          dark surface; draw our own chevron so every select matches. */}
      <span className="relative">
        <select
          {...props}
          className={`${controlClasses} w-full appearance-none pr-9`}
        />
        <svg
          aria-hidden
          viewBox="0 0 16 16"
          fill="none"
          className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-ink-40"
        >
          <path
            d="M4 6l4 4 4-4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      {hint && <span className="text-xs text-ink-40">{hint}</span>}
    </label>
  );
}

export function TextArea({
  label,
  hint,
  mono = false,
  ...props
}: {
  label: string;
  hint?: ReactNode;
  /** Monospace at code size — for markdown/source editors. */
  mono?: boolean;
} & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className={fieldLabelClasses}>{label}</span>
      <textarea
        {...props}
        className={`${controlClasses} leading-relaxed ${
          mono ? "font-mono text-xs" : "text-sm"
        }`}
      />
      {hint && <span className="text-xs text-ink-40">{hint}</span>}
    </label>
  );
}

// The number fields parse what the admin types only once it reads as a
// number, never rewriting it under the cursor (#397): the field shows the raw
// text while it's being edited, so "0.8", "-5" and "30" can be typed in full.
// A keystroke that leaves a valid number stores it at once; one that leaves
// the value out of range says what the field takes instead of clamping it.
// The one exception to the rule above (#921): a number already over the
// maximum, which more digits only push further out, stops at the maximum as
// it's typed.
// Leaving the field (or Enter) settles it: an out-of-range number moves to
// the nearest limit, a blank or unreadable one goes back to the stored value.
type NumberSpec = {
  min?: number;
  max?: number;
  // Fractions allowed (step="any"); whole numbers otherwise.
  decimal?: boolean;
  // Greater than 0, with no lower limit to settle on (a gauge's "full").
  positive?: boolean;
  // Stop a positive value above the maximum at that maximum as it is typed.
  clampOnInput?: boolean;
};

// A required field holds a number; an optional one (an API widget's
// thresholds) may be blank, which stores null.
type NumberValue =
  | { optional?: false; value: number; onChange: (value: number) => void }
  | { optional: true; value: number | null; onChange: (value: number | null) => void };

type NumberProps = NumberSpec & NumberValue;

function rangeMessage({ min, max, decimal, positive }: NumberSpec): string {
  const kind = decimal ? "a number" : "a whole number";
  if (positive) return `Enter ${kind} greater than 0${max === undefined ? "" : `, up to ${max}`}.`;
  if (min !== undefined && max !== undefined) return `Enter ${kind} from ${min} to ${max}.`;
  if (min !== undefined) return `Enter ${kind} of ${min} or more.`;
  if (max !== undefined) return `Enter ${kind} of ${max} or less.`;
  return `Enter ${kind}.`;
}

// The number in a field's text: null when blank, NaN when unreadable.
function readNumber(text: string): number | null {
  const t = text.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

const accepts = (n: number, { min, max, decimal, positive }: NumberSpec) =>
  (decimal || Number.isInteger(n)) &&
  (!positive || n > 0) &&
  (min === undefined || n >= min) &&
  (max === undefined || n <= max);

// The nearest value the field takes, or null when there is none (0 or less
// for a positive-only field).
function settle(n: number, { min, max, decimal, positive }: NumberSpec): number | null {
  let v = decimal ? n : Math.round(n);
  if (positive && v <= 0) return null;
  if (min !== undefined) v = Math.max(min, v);
  if (max !== undefined) v = Math.min(max, v);
  return v;
}

function useNumberInput(props: NumberProps) {
  const {
    value,
    min,
    max,
    decimal = false,
    positive = false,
    clampOnInput = false,
    optional = false,
  } = props;
  const spec: NumberSpec = { min, max, decimal, positive };
  // Only an optional field is ever handed null.
  const emit = props.onChange as (value: number | null) => void;
  const id = useId();
  // "At most …", with the value it was said of: once the value changes by
  // other means (an import, a reset), it no longer says the field is at
  // its maximum (#929).
  const [announcement, setAnnouncement] = useState<{ text: string; value: number } | null>(null);
  const announcementTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (announcementTimer.current !== null) window.clearTimeout(announcementTimer.current);
    },
    []
  );
  // The raw text while the admin types, with the stored value it belongs to:
  // when the value changes under it (a city search sets the coordinates), the
  // text is dropped for the new value.
  const [draft, setDraft] = useState<{ text: string; value: number | null } | null>(null);
  const typing = draft !== null && draft.value === value;
  const text = typing ? draft.text : value === null ? "" : String(value);
  const typed = typing ? readNumber(draft.text) : null;
  const error =
    typed !== null && (Number.isNaN(typed) || !accepts(typed, spec)) ? rangeMessage(spec) : null;

  const onInput = (raw: string) => {
    if (announcementTimer.current !== null) window.clearTimeout(announcementTimer.current);
    announcementTimer.current = null;
    setAnnouncement(null);
    const n = readNumber(raw);
    if (n === null && optional) {
      setDraft({ text: raw, value: null });
      if (value !== null) emit(null);
    } else if (n !== null && !Number.isNaN(n) && accepts(n, spec)) {
      setDraft({ text: raw, value: n });
      if (n !== value) emit(n);
    } else if (clampOnInput && n !== null && max !== undefined && n > max && n > 0) {
      // Over the top, where more digits only take it further: stop at the top.
      setDraft({ text: String(max), value: max });
      // Cleared above, set again a moment later: a live region only speaks
      // when its text changes, so a second clamp in a row is read out too.
      announcementTimer.current = window.setTimeout(() => setAnnouncement({ text: `At most ${max}.`, value: max }), 120);
      if (max !== value) emit(max);
    } else {
      setDraft({ text: raw, value });
    }
  };
  const commit = () => {
    if (typing) {
      const n = readNumber(draft.text);
      const settled = n === null || Number.isNaN(n) ? null : settle(n, spec);
      if (settled !== null && settled !== value) emit(settled);
    }
    setDraft(null);
  };

  const input: InputHTMLAttributes<HTMLInputElement> = {
    id,
    type: "number",
    step: decimal ? "any" : undefined,
    min,
    max,
    value: text,
    onChange: (e) => onInput(e.target.value),
    onBlur: commit,
    onKeyDown: (e) => {
      if (e.key === "Enter") commit();
    },
    "aria-invalid": error ? true : undefined,
  };
  return { id, errorId: `${id}-error`, hintId: `${id}-hint`, error, announcement: clampOnInput ? (announcement?.value === value ? announcement.text : "") : undefined, input };
}

const describedBy = (...ids: (string | false | null | undefined)[]) =>
  ids.filter(Boolean).join(" ") || undefined;

// Stacked (label above) number field, for grid layouts beside text fields.
export function NumberField({
  label,
  hint,
  placeholder,
  ...props
}: NumberProps & {
  label: string;
  hint?: ReactNode;
  placeholder?: string;
}) {
  const { id, errorId, hintId, error, announcement, input } = useNumberInput(props);
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <label htmlFor={id} className={fieldLabelClasses}>
        {label}
      </label>
      <input
        {...input}
        placeholder={placeholder}
        aria-describedby={describedBy(error && errorId, hint ? hintId : null)}
        className={controlClasses}
      />
      {error && (
        <p id={errorId} role="alert" className="text-xs text-status-down">
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="text-xs text-ink-40">
          {hint}
        </p>
      )}
      {announcement !== undefined && (
        <p role="status" className="sr-only">
          {announcement}
        </p>
      )}
    </div>
  );
}

// Label-left row with a compact number input — for "Entries to show"-style
// counts that don't deserve a full-width control.
export function NumberRow({
  label,
  hint,
  ...props
}: NumberProps & {
  label: ReactNode;
  hint?: ReactNode;
}) {
  const { id, errorId, error, announcement, input } = useNumberInput(props);
  return (
    <div className="flex flex-col gap-1 text-sm">
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={id} className="text-ink-70">
          {label}
          {hint && <span className="block text-xs text-ink-45">{hint}</span>}
        </label>
        <input
          {...input}
          aria-describedby={describedBy(error && errorId)}
          className={`${controlClasses} w-20 shrink-0 text-center`}
        />
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-right text-xs text-status-down">
          {error}
        </p>
      )}
      {announcement !== undefined && (
        <p role="status" className="sr-only">
          {announcement}
        </p>
      )}
    </div>
  );
}

// The on/off control: an accent-filled sliding switch, not a native checkbox.
// Renders no <label> of its own — compose it inside one (ToggleRow, a card
// header) so the whole row stays clickable; `label` is the accessible name.
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <span className={`relative inline-flex shrink-0 items-center ${disabled ? "opacity-50" : ""}`}>
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className="h-5 w-9 rounded-full bg-fg/20 transition-colors peer-checked:[background-image:linear-gradient(135deg,var(--accent-from),var(--accent-to))] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--accent-from)] peer-focus-visible:ring-offset-1"
      />
      <span
        aria-hidden
        className="absolute top-1/2 left-0.5 h-4 w-4 -translate-y-1/2 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4"
      />
    </span>
  );
}

// Label-left row with a switch on the right.
export function ToggleRow({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  // A switch that can't be flipped right now; the hint says what unlocks it.
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-center justify-between gap-4 text-sm ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`}>
      <span className="text-ink-70">
        {label}
        {hint && <span className="block text-xs text-ink-45">{hint}</span>}
      </span>
      <Switch checked={checked} onChange={onChange} label={label} disabled={disabled} />
    </label>
  );
}

// Label-left row for a non-checkbox control (chip group, inline select). A
// div, not a label: the control carries its own accessible name.
export function ControlRow({
  label,
  hint,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    // Wraps when the control and its words don't fit side by side (a phone,
    // a three-way choice): the control goes under them, rather than the
    // words being squeezed to a word a line.
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
      <div className="min-w-0 flex-1 basis-48 text-ink-70">
        {label}
        {hint && <p className="text-xs text-ink-45">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  ref,
  ...props
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  ref?: Ref<HTMLButtonElement>;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      ref={ref}
      className={`${buttonClasses(variant, size)} ${className}`}
    />
  );
}

// The "+ Add …" action under an editable list — the compact ghost button,
// left-aligned so it reads as part of the list it extends.
export function AddButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <Button variant="ghost" size="sm" className="self-start" onClick={onClick}>
      {children}
    </Button>
  );
}

// The ✕ that removes one row of an editable list.
export function RemoveButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="shrink-0 rounded-md px-2 py-1 text-ink-40 transition-colors hover:bg-fg/10 hover:text-status-down"
    >
      ✕
    </button>
  );
}

// Bordered sub-card for one entry of an editable list that's too rich for a
// single row (announcement entries; the apps/bookmarks rows use the same
// surface).
export const subCardClasses = "rounded-xl border border-fg/10 bg-fg/[0.03]";

// One settings card: a glass surface with an anchored, deep-linkable id
// (#settings-card-…), an eyebrow title, optional intro, and — for cards that
// are a feature with an on/off switch — an enable toggle in the header, so
// every card shares one shape instead of hand-rolling its own header row.
//
// The cards stack one to a row (#670). Where a card is wide, what it is for
// sits on the left and its settings on the right (.settings-card in
// globals.css): the intro keeps a readable line, a switch stays near its
// label, and the card still uses the page's width. Narrower, the header sits
// over the settings, ruled off from them.
export function Card({
  title,
  intro,
  toggle,
  meta,
  children,
}: {
  title: string;
  intro?: ReactNode;
  // `label` names the switch for screen readers (default "<title> enabled").
  toggle?: { checked: boolean; onChange: (checked: boolean) => void; label?: string };
  // A short fact under the intro: how many are on, say.
  meta?: ReactNode;
  children?: ReactNode;
}) {
  const id = settingsCardId(title);
  return (
    // Named by its title, as the in-place editors' sections are (#585), so a
    // screen reader can move from card to card.
    <section id={id} aria-labelledby={`${id}-title`} className="settings-card glass-card p-5">
      <div className="settings-card-layout">
        {/* The header is ruled off only when a body follows — a disabled
            feature card is just its header, and a rule over nothing looks
            broken. */}
        <div className="settings-card-head flex items-start justify-between gap-4">
          <div className="min-w-0">
            {/* A page's cards sit straight under its heading (#584), on the
                admin pages and the account page alike, so a card is an h2: an
                h3 here skipped a level (#582). */}
            <h2 id={`${id}-title`} className="text-[15px] leading-snug font-semibold text-ink-90">
              {title}
            </h2>
            {intro && <p className="mt-1 max-w-prose text-[13px] text-ink-45">{intro}</p>}
            {meta && <p className="mt-1 text-xs text-ink-50">{meta}</p>}
          </div>
          {toggle && (
            <label className="flex shrink-0 cursor-pointer items-center pt-0.5">
              <Switch
                checked={toggle.checked}
                onChange={toggle.onChange}
                label={toggle.label ?? `${title} enabled`}
              />
            </label>
          )}
        </div>
        {/* Empty (and hidden) when the card is only its header. */}
        <div className="settings-card-body flex min-w-0 flex-col gap-4">{children}</div>
      </div>
    </section>
  );
}

// Bordered panel grouping an editable list's rows and its "+ Add" action into
// one visual unit, instead of rows floating loose in the card.
export function ListPanel({
  label,
  children,
}: {
  label?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {label && <span className={fieldLabelClasses}>{label}</span>}
      <div className={`${subCardClasses} flex flex-col gap-2 p-3`}>
        {children}
      </div>
    </div>
  );
}

// Keyboard- and touch-accessible reorder controls. HTML5 drag-and-drop doesn't
// work on touch and isn't reachable by keyboard, so these buttons (which call
// the same reorder logic) are the primary, universal way to reorder a list.
//
// `flow` is for 2-D flow grids (the layout editor), where "up" is really
// "earlier in the flow" — on a row of side-by-side cards the same move goes
// LEFT, so the labels say earlier/later and on lg+ (where rows happen) the
// arrows point left and right, ◂ ▸. The pair sits side by side either way
// (#626).
export function MoveButtons({
  index,
  count,
  label,
  onMove,
  flow = false,
}: {
  index: number;
  count: number;
  label: string;
  onMove: (from: number, to: number) => void;
  flow?: boolean;
}) {
  // Side by side, each a 24 px target (WCAG 2.5.8): stacked, two that size
  // would stand taller than the row they sit in (#626). On coarse pointers
  // these are the ONLY reorder path (HTML5 drag needs a mouse), so there
  // they are the full 44 px a fingertip wants (#102).
  const btn =
    "flex h-6 w-6 items-center justify-center rounded text-[10px] leading-none text-ink-55 select-none hover:bg-fg/10 hover:text-fg disabled:pointer-events-none disabled:opacity-20 pointer-coarse:h-11 pointer-coarse:w-11 pointer-coarse:text-sm";
  const prevLabel = flow ? `Move ${label} earlier` : `Move ${label} up`;
  const nextLabel = flow ? `Move ${label} later` : `Move ${label} down`;
  return (
    <div className="flex shrink-0 gap-0.5">
      <button
        type="button"
        aria-label={prevLabel}
        title={flow ? prevLabel : undefined}
        disabled={index === 0}
        onClick={() => onMove(index, index - 1)}
        className={btn}
      >
        {flow ? (
          <>
            <span className="lg:hidden">▲</span>
            {/* The small triangles (U+25C2/U+25B8) have no emoji presentation,
                unlike ◀/▶ which Chromium renders as orange emoji. */}
            <span className="hidden lg:inline">◂</span>
          </>
        ) : (
          "▲"
        )}
      </button>
      <button
        type="button"
        aria-label={nextLabel}
        title={flow ? nextLabel : undefined}
        disabled={index === count - 1}
        onClick={() => onMove(index, index + 1)}
        className={btn}
      >
        {flow ? (
          <>
            <span className="lg:hidden">▼</span>
            <span className="hidden lg:inline">▸</span>
          </>
        ) : (
          "▼"
        )}
      </button>
    </div>
  );
}

// Row badge for items flagged "Only show when logged in". Shared by the app
// and bookmark managers so the two lists can't drift apart.
const CHIP_CLASS =
  "shrink-0 rounded-full border border-fg/15 px-2 py-0.5 text-[10px] font-normal tracking-wide text-ink-45 uppercase";

export function PrivateChip() {
  return (
    <span className={CHIP_CLASS} title="Only shown when logged in">
      Private
    </span>
  );
}

// Marks an app whose status checks are switched off (#296).
export function UnmonitoredChip() {
  return (
    <span className={CHIP_CLASS} title="No status checks for this app">
      Not monitored
    </span>
  );
}

// A check alone (#662): on no board, still checked.
export function OffBoardsChip() {
  return (
    <span className={CHIP_CLASS} title="No Applications card shows this app; it's still checked">
      Not on boards
    </span>
  );
}

// The ⠿ handle that starts a drag-reorder; spread a useReorder `grip(index)`
// onto it. MoveButtons' mouse-only sibling: hidden below sm, where touch rules
// and the buttons are the reorder path. One component so the three reorderable
// lists (apps, bookmarks, group headings) can't drift apart.
export function DragGrip(props: React.ComponentProps<"span">) {
  return (
    <span
      className="hidden cursor-grab text-ink-30 select-none active:cursor-grabbing sm:inline"
      aria-hidden
      title="Drag to reorder"
      {...props}
    >
      ⠿
    </span>
  );
}
