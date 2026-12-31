// The building blocks of an integration's page (#508): stat tiles for the
// headline numbers, section cards, list rows, chips and markers. Every page
// is composed from these, so the nine read as one family: the same type
// scale, spacing, surfaces and status colors, in every design and scheme.
import { Fragment, useId, useState, type ReactNode } from "react";
import { formatInZone } from "@/lib/datetime";
import { sizesWhole } from "@/lib/format";
import { useViewerZone } from "@/components/PrefsProvider";
import { Glyph, type GlyphName } from "./glyphs";
import { TONE_DOT, TONE_SOFT, TONE_TEXT, type Tone } from "./tone";

// A static surface: the design's card, without the hover lift that marks a
// card as something to click.
const SURFACE = "glass-card [--surface-lift:0px]";

// --- Stats ---

// The row of headline numbers under the page header.
// Four across by default; `six` for a page with six headline numbers, and
// `across` for one with three or five (#1442), whose last has the width left
// over where two are to a row.
const ACROSS: Record<number, string> = {
  3: "lg:grid-cols-3 max-lg:*:last:col-span-2",
  5: "lg:grid-cols-5 max-lg:*:last:col-span-2",
};
export function StatGrid({ children, six = false, across = 4 }: { children: ReactNode; six?: boolean; across?: number }) {
  return (
    <div className={`grid grid-cols-2 gap-3 ${six ? "md:grid-cols-3 2xl:grid-cols-6" : (ACROSS[across] ?? "lg:grid-cols-4")}`}>{children}</div>
  );
}

export function Stat({
  label,
  value,
  unit,
  hint,
  tone,
  visual,
}: {
  label: string;
  value: ReactNode;
  // A unit set smaller beside the value ("MiB/s", "%").
  unit?: string;
  hint?: ReactNode;
  // Colors the value: a count of errors in `down`, say.
  tone?: Tone;
  // A small chart or bar under the number.
  visual?: ReactNode;
}) {
  return (
    <div className={`${SURFACE} flex min-w-0 flex-col gap-1 p-4`}>
      <span className="truncate text-[11px] font-medium tracking-wide text-ink-50 section-label">{label}</span>
      {/* On the narrowest phones the unit goes under a long value, and a long
          version breaks at a dot, rather than run out of the tile. */}
      <span className={`flex flex-wrap items-baseline gap-x-1 text-2xl font-semibold [overflow-wrap:anywhere] tracking-tight tabular-nums ${tone ? TONE_TEXT[tone] : "text-ink-90"}`}>
        {typeof value === "string" && /^v?\d+(\.\d+){2}/.test(value) ? <span>{value.match(/[^.]+\.?/g)?.map((part, i) => <Fragment key={i}>{part}<wbr /></Fragment>)}</span> : value}
        {unit && <span className="text-sm font-medium text-ink-50">{unit}</span>}
      </span>
      {/* Two lines where it's narrow rather than one cut short, as a list's
          rows do (#772, #870): a phone's tiles, and a tablet's, which cut a
          speed's unit off (#1134). */}
      {hint && <span className="text-xs text-ink-50 line-clamp-2 [overflow-wrap:anywhere]">{typeof hint === "string" ? sizesWhole(hint) : hint}</span>}
      {visual && <div className="mt-1.5">{visual}</div>}
    </div>
  );
}

// --- Sections ---

// A titled card. `flush` lets a list's rows run edge to edge, their dividers
// included; otherwise the body is padded.
export function Section({
  title,
  count,
  actions,
  description,
  flush = false,
  className = "",
  children,
}: {
  title: string;
  count?: ReactNode;
  actions?: ReactNode;
  description?: ReactNode;
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={`${SURFACE} flex min-w-0 flex-col ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pt-4 pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2 id={id} className="truncate text-[15px] font-semibold text-ink-90">
            {title}
          </h2>
          {count !== undefined && (
            <span className="rounded-full bg-fg/[0.07] px-2 py-0.5 text-[11px] font-medium whitespace-nowrap tabular-nums text-ink-60">
              {count}
            </span>
          )}
        </div>
        {actions}
      </div>
      {/* Wrapped anywhere: what an action did, or didn't, names a torrent. */}
      {description && <p className="-mt-1 px-5 pb-3 text-xs text-ink-50 [overflow-wrap:anywhere]">{description}</p>}
      <div className={flush ? "border-t border-fg/[0.07] pb-1" : "px-5 pb-5"}>{children}</div>
    </section>
  );
}

// --- Lists ---

// `columns`: two side by side where the card (a @container) is as wide as a
// large screen's board (#1232). An odd one at the end has the whole width: in
// one column, its line stopped halfway beside an empty cell (#1487).
export function List({ children, columns = false }: { children: ReactNode; columns?: boolean }) {
  return (
    <ul
      className={
        columns
          ? "grid grid-cols-1 @4xl:grid-cols-2 [&>li]:border-t [&>li]:border-fg/[0.07] [&>li:first-child]:border-t-transparent @4xl:[&>li:nth-child(2)]:border-t-transparent @4xl:[&>li:last-child:nth-child(odd)]:col-span-2"
          : "divide-y divide-fg/[0.07]"
      }
    >
      {children}
    </ul>
  );
}

// One row: an optional marker, the name and a line under it, and what sits
// at the right (a time, a chip, a number). `below` takes a progress bar or
// actions, run from under the name to the row's right edge, so the bars of
// a list line up whatever sits at the right of each row.
// How a row's words fit it: on one line for a mouse, whose tooltip has the
// rest, and in full on a phone or a tablet, a name on two lines at the most
// (#772, #1355).
export const LINE_FIT = "max-sm:[overflow-wrap:anywhere] sm:pointer-coarse:[overflow-wrap:anywhere] sm:not-pointer-coarse:truncate";
export const NAME_FIT = `max-sm:line-clamp-2 sm:pointer-coarse:line-clamp-2 ${LINE_FIT}`;

export function Row({
  leading,
  primary,
  secondary,
  trailing,
  below,
  title,
  href,
  wrap = false,
  top = false,
  cover = false,
  under = false,
}: {
  // Where the row's item opens in the service itself, in a new tab (#522).
  href?: string;
  leading?: ReactNode;
  primary: ReactNode;
  secondary?: ReactNode;
  trailing?: ReactNode;
  below?: ReactNode;
  // The full name, for a primary that may be cut short.
  title?: string;
  // The name and its line under wrapped in full at every width, rather
  // than cut, where what they say can't be (an error's words, Proxmox
  // VE's) or rows are told apart by what's at their end (an entity's id,
  // Home Assistant's) (#651).
  wrap?: boolean;
  // The marker and the chips beside the name's line, not the row's middle,
  // for a row whose line under runs to several on a phone.
  top?: boolean;
  // Pressing anywhere on the row opens `href`: on a board, where the row does
  // nothing else and a finger wants more than the name's own line (#1232).
  cover?: boolean;
  // What sits at the right goes under the name on a phone: two buttons beside
  // it left it a few letters a line (#1531).
  under?: boolean;
}) {
  const fit = wrap ? "[overflow-wrap:anywhere]" : LINE_FIT;
  return (
    <li className={`px-5 py-3 ${cover && href ? "relative transition-colors hover:bg-fg/[0.04]" : ""}`}>
      <div className={`flex gap-3 ${under ? "max-sm:flex-wrap" : ""} ${top ? "items-start" : "items-center"}`}>
        {leading && <span className={`shrink-0 ${top ? "flex h-5 items-center" : ""}`}>{leading}</span>}
        <div className="min-w-0 flex-1">
          {/* A phone's row wraps a long name to a second line and its line
              under in full, rather than cutting them (#772), and so does a
              tablet's, which never shows the tooltip with the rest (#1355). */}
          <p className={`text-sm text-ink-85 ${wrap ? fit : NAME_FIT}`} title={title}>
            {href ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className={cover ? "outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-[color:var(--accent-to)]" : "hover:underline"}
              >
                {primary}
              </a>
            ) : (
              primary
            )}
          </p>
          {secondary && <p className={`mt-0.5 text-xs text-ink-50 ${fit}`}>{secondary}</p>}
        </div>
        {trailing && (
          <div className={`flex shrink-0 flex-col items-end gap-1 text-right text-xs even-figures text-ink-55 ${under ? `max-sm:basis-full max-sm:items-start ${leading ? "max-sm:pl-12" : ""}` : ""}`}>
            {trailing}
          </div>
        )}
      </div>
      {/* Under the name: the leading marker is 2.25rem wide, with a 0.75rem gap. */}
      {below && <div className={`mt-2.5 ${leading ? "pl-12" : ""}`}>{below}</div>}
    </li>
  );
}

// The foot of a list cut short: shows the rest, or folds them away again.
// `of`: how many there are, where the list holds fewer than that, so the
// button says what it shows ("Show 200 of 320", #651's try-out) rather
// than "Show all 200". `inline`: under a few lines of text rather than at the
// foot of a card (which ones a problem is about, #1442). `on`: whose they are,
// as a row of a list of several servers' (#802).
export function MoreButton({
  expanded,
  total,
  of,
  inline = false,
  on,
  onToggle,
}: {
  expanded: boolean;
  total: number;
  of?: number;
  inline?: boolean;
  on?: string;
  onToggle: () => void;
}) {
  const whose = on ? ` on ${on}` : "";
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onToggle}
      className={`text-xs font-medium text-ink-60 transition-colors hover:text-ink-85 ${
        inline ? "mt-0.5 block rounded-sm py-1.5 underline underline-offset-2 pointer-coarse:py-2.5" : `w-full px-5 py-3 hover:bg-fg/[0.03] ${on ? "[overflow-wrap:anywhere]" : "border-t border-fg/[0.07]"}`
      }`}
    >
      {(expanded ? "Show fewer" : of !== undefined && of > total ? `Show ${total} of ${of.toLocaleString("en-US")}` : `Show all ${total}`) + whose}
    </button>
  );
}

// A quiet line in place of a list with nothing in it.
export function EmptyRow({ children }: { children: ReactNode }) {
  return <p className="px-5 py-6 text-center text-sm text-ink-50">{children}</p>;
}

// --- Markers ---

export function Dot({ tone, className = "" }: { tone: Tone; className?: string }) {
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${TONE_DOT[tone]} ${className}`} />;
}

// A small tinted chip with a word in it: "Imported", "Degraded", "Update".
export function Pill({ tone = "muted", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${TONE_SOFT[tone]}`}>
      {children}
    </span>
  );
}

// A row's leading icon in a tinted square.
export function GlyphBubble({ name, tone = "muted" }: { name: GlyphName; tone?: Tone }) {
  return (
    <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${TONE_SOFT[tone]}`}>
      <Glyph name={name} />
    </span>
  );
}

// A row's leading poster (#522): the service's artwork, or the title's
// initial on a tint when it has none or it won't load. As wide as the other
// markers, so `below` still lines up under the name.
export function Poster({ src, title }: { src?: string; title: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="flex h-[3.25rem] w-9 items-center justify-center overflow-hidden rounded-md bg-fg/[0.08] text-sm font-semibold text-ink-50">
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- artwork on the service's own CDN, not known at build time
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span aria-hidden>{title.trim().charAt(0).toUpperCase()}</span>
      )}
    </span>
  );
}

// A row's leading date: the month over the day of the month. Empty until
// mounted, so the viewer's zone decides the day: the one chosen in
// Preferences, else the browser's (#752).
export function DateBadge({ at, zone }: { at: number | null; zone?: string }) {
  const viewer = useViewerZone().timezone;
  const timezone = zone ?? viewer;
  const d = at === null ? null : new Date(at);
  return (
    <span className="flex h-9 w-9 flex-col items-center justify-center rounded-xl bg-fg/[0.06] leading-none">
      <span className="text-[9px] font-semibold tracking-wide text-ink-50 uppercase">
        {d ? formatInZone(d, timezone, { month: "short" }) : ""}
      </span>
      <span className="mt-0.5 text-sm font-semibold tabular-nums text-ink-85">{d ? formatInZone(d, timezone, { day: "numeric" }) : ""}</span>
    </span>
  );
}

// --- Notices ---

const NOTICE_GLYPH: Record<Tone, GlyphName> = {
  down: "error",
  warn: "alert",
  info: "info",
  up: "check",
  muted: "info",
};

// What a service reports about itself (health checks, alerts), most severe
// first, each with its tone's icon and a word where it says more, and a line under it where it
// has one (when it was raised, what about: Unraid's, #1133).
export function Notices({ items }: { items: { tone: Tone; label?: string; message: string; detail?: ReactNode }[] }) {
  return (
    <ul className="divide-y divide-fg/[0.07]">
      {items.map((n, i) => (
        <li key={`${n.message}-${i}`} className="flex items-start gap-3 px-5 py-3">
          <span className={`mt-0.5 shrink-0 ${TONE_TEXT[n.tone]}`}>
            <Glyph name={NOTICE_GLYPH[n.tone]} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-3">
              <p className="min-w-0 flex-1 text-sm text-ink-80 [overflow-wrap:anywhere]">{n.message}</p>
              {n.label && (
                <span className="flex shrink-0">
                  <Pill tone={n.tone}>{n.label}</Pill>
                </span>
              )}
            </div>
            {/* Under the pill as well: beside it, a phone had half its width
                for a dozen names (#1442). */}
            {n.detail && <p className="mt-0.5 text-xs text-ink-50 [overflow-wrap:anywhere]">{n.detail}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
