"use client";

import { createContext, useContext, type ReactNode } from "react";

// Whether the headings under here are drawn: off for a card whose heading
// the layout editor's label toggle hides (`HeadingShown`).
const Shown = createContext(true);

// For a card the server drew (components/widgets/registry.tsx): by the time
// it reaches the board it's markup, or still on its way, with no prop left
// to turn its heading off by.
export const useHeadingShown = (): boolean => useContext(Shown);
export function HeadingShown({ shown, children }: { shown: boolean; children: ReactNode }) {
  return <Shown.Provider value={shown}>{children}</Shown.Provider>;
}

// Under a section's own title (#829) a card's is one level down.
const InSection = createContext(false);
export function CardsInSection({ children }: { children: ReactNode }) {
  return <InSection.Provider value>{children}</InSection.Provider>;
}

export const useInSection = (): boolean => useContext(InSection);

// The heading above a home-page dashboard section (Applications, Bookmarks,
// Favorites, the calendar widget, …). Shared so every section's title reads
// identically. `action` is an optional right-aligned control (e.g. the calendar
// widget's "View calendar" link). On a tablet it's a finger's 44px by reaching
// into the room around the heading (#1257), so no heading stands taller than
// the one beside it.
export default function SectionTitle({
  children,
  action,
  className = "",
}: {
  children: ReactNode;
  action?: ReactNode;
  // On the title itself, not a wrapper: a widget at a set height reaches its
  // tile box into this title's bottom margin (#353).
  className?: string;
}) {
  const Heading = useInSection() ? "h3" : "h2";
  if (!useContext(Shown)) return null;
  return (
    <div className={`on-page mb-5 flex items-baseline justify-between gap-4 ${className}`}>
      <Heading className="card-title min-w-0 text-sm font-semibold [overflow-wrap:anywhere] tracking-[0.2em] text-ink-60 section-label">
        {children}
      </Heading>
      {action}
    </div>
  );
}
