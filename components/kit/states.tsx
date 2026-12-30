import type { ReactNode } from "react";

// What a page, a card or a list shows when there's nothing in it, and while
// what goes in it is on its way (#1427): they said so in a card, a heading, a
// page's title and plain lines of six greys, and what was loading held no
// room, so the page jumped when it came. No hook in either, so what the
// server draws can use them too.

// Nothing to show: what's missing as its title, a sentence on what would be
// here or what to do about it, and the button that does it.
//
// It's a card by itself. `inset`, it stands inside a card or a panel, as an
// admin's list with nothing on it does, under that card's own heading.
export function EmptyState({
  title,
  as,
  inset = false,
  action,
  children,
  ...marks
}: {
  title: ReactNode;
  // "h1" where it's all the page has.
  as?: "h1" | "h2" | "h3" | "p";
  inset?: boolean;
  action?: ReactNode;
  children?: ReactNode;
} & { [mark: `data-${string}`]: string | boolean | undefined }) {
  const Title = as ?? (inset ? "p" : "h2");
  return (
    <div
      {...marks}
      className={`flex flex-col items-center gap-1.5 text-center [overflow-wrap:anywhere] ${
        inset ? "rounded-2xl border border-dashed border-fg/15 px-5 py-6" : "glass-card px-6 py-12 [--surface-lift:0px]"
      }`}
    >
      <Title className={`max-w-prose text-balance ${inset ? "text-sm font-medium text-ink-80" : "text-lg font-semibold"}`}>{title}</Title>
      {children && <div className="flex max-w-md flex-col gap-1.5 text-sm text-pretty text-ink-60">{children}</div>}
      {action && <div className="mt-2.5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

const WIDTHS = ["w-2/5", "w-full", "w-11/12", "w-3/5"];

// On its way: grey shapes where it will be, which take the room it will, and
// for a screen reader the words. `rows` of text, or as `shape="rows"` of a
// list, or shapes of the page's own as `children`.
//
// What comes at once doesn't flash them: they wait a moment to be seen
// (.loading-in). `live={false}` on a board, where every card on a slow one
// would speak at once. Of spans alone, so it can stand in a line or a link.
export function Loading({
  what = "",
  rows = 3,
  shape = "lines",
  live = true,
  className = "",
  children,
}: {
  // As it goes after "Loading": "the forecast".
  what?: string;
  rows?: number;
  shape?: "lines" | "rows";
  live?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <span role={live ? "status" : undefined} data-loading="" className={`loading-in block ${className}`}>
      <span className="sr-only">Loading{what && ` ${what}`}…</span>
      <span aria-hidden className={`flex flex-col ${shape === "rows" ? "gap-2" : "gap-3"}`}>
        {children || Array.from({ length: rows }, (_, i) => <Bone key={i} className={shape === "rows" ? "h-14" : `h-3 ${WIDTHS[i % WIDTHS.length]}`} />)}
      </span>
    </span>
  );
}

// One of those shapes, for a page that draws its own.
export function Bone({ className = "" }: { className?: string }) {
  return <span className={`block rounded-[var(--control-radius)] bg-fg/[0.08] motion-safe:animate-pulse forced-colors:border ${className}`} />;
}
