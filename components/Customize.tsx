"use client";

import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useMyDashboard } from "./PrefsProvider";
import { appMatches } from "@/lib/groups";
import type { AppItem } from "@/lib/schema";
import type { InstanceOf } from "@/lib/schema/instances";
import { focusLost, focusSiteMenu, handFocus } from "./handFocus";

// Customize (#642): your own changes to the dashboard, which only you see.
// A 44px pin on every app, so favorites can be made by touch (#633), and for
// a signed-in member a way to hide apps and whole groups (#643), and any
// other card on their home board (#716). Not the admin's layout editor,
// which changes the board for everyone.
// `locked`: a board seen read-only (View as, #786), where nothing is
// customized and nothing offers to.
const CustomizeContext = createContext<{ on: boolean; set: (on: boolean) => void; locked?: boolean }>({ on: false, set: () => {} });

export const useCustomize = () => useContext(CustomizeContext);

const LOCKED = { on: false, set: () => {}, locked: true };

export function CustomizeProvider({ locked = false, children }: { locked?: boolean; children: ReactNode }) {
  const [on, set] = useState(false);
  return <CustomizeContext.Provider value={locked ? LOCKED : { on, set }}>{children}</CustomizeContext.Provider>;
}

// Says Customize is on, and ends it. `cards`: on the account's home board,
// where any card can be hidden (#716).
//
// Turned on from the site's Menu, the keyboard goes to it, and turned off
// with what went away (its Done, the menu's item), back to Menu, where
// Customize is (#794): the menu item went with the menu, and Done with the
// banner, and the focus fell to the page with no ring anywhere. A toggle
// that stays (Favorites' Customize) keeps it.
export function CustomizeBanner({ cards = false }: { cards?: boolean }) {
  const { on, set } = useCustomize();
  const { canHide } = useMyDashboard();
  const ref = useRef<HTMLDivElement>(null);
  const was = useRef(on);
  useEffect(() => {
    if (was.current === on) return;
    was.current = on;
    // The bottom bar's sheet gives the keyboard back to its Menu as it
    // closes.
    const fromMenu = focusLost() || !!document.activeElement?.closest("[data-site-menu]");
    if (on && fromMenu) handFocus(ref.current);
    else if (!on && focusLost()) focusSiteMenu();
  }, [on]);
  if (!on) return null;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="status"
      className="flex items-center justify-between gap-3 rounded-2xl border outline-offset-2 focus-visible:outline-2 focus-visible:outline-[color:var(--scene-from)] border-[color-mix(in_srgb,var(--accent-from)_45%,transparent)] bg-[color-mix(in_srgb,var(--accent-from)_12%,transparent)] py-2 pr-2 pl-4 text-sm"
    >
      <span>
        <strong>Customizing.</strong>{" "}
        <span className="text-ink-60">
          {!canHide
            ? "Press the star on an app to pin it. Only you see this."
            : cards
              ? "Pin an app with its star, or hide an app, a group or any other card from your dashboard. Only you see this."
              : "Pin an app with its star, or hide it, or a whole group, from your dashboard. Only you see this."}
        </span>
      </span>
      <button type="button" onClick={() => set(false)} className="btn-accent min-h-11 shrink-0 rounded-[10px] px-4 font-bold">
        Done
      </button>
    </div>
  );
}

// A section that folds on a phone (#642): its title is a button there,
// with how many it holds, and the content shows or hides; on a larger
// screen it's the plain title over the content, always open. The content
// is handed its id and classes rather than wrapped, so it stays the
// section's last box, which a widget at a set height scrolls (#353).
export function PhoneFold({
  title,
  count,
  initiallyOpen,
  action,
  desktopTitle,
  children,
}: {
  title: string;
  count: string;
  initiallyOpen: boolean;
  // Beside the fold's button, not in it: Customize's Hide (#643).
  action?: ReactNode;
  // The title as a larger screen shows it (hidden on a phone, by its own
  // class), or nothing when the widget hides its label.
  desktopTitle: ReactNode;
  children: (box: { id: string; className: string }) => ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const id = useId();
  return (
    <>
      {/* Folded, no room is kept for the content under it, and the next
          folded group's heading sits close (globals.css, #900). */}
      <div data-phone-fold={open ? "open" : "closed"} className={`flex items-center gap-2 md:hidden ${open ? "mb-2.5" : ""}`}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span className="min-w-0 text-xs font-bold tracking-[0.16em] text-ink-70 uppercase [overflow-wrap:anywhere]">{title}</span>
          {/* "12 apps" stays on one line beside a long name (#900). */}
          <span className="shrink-0 text-[0.8125rem] whitespace-nowrap text-ink-55">{count}</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="ml-auto shrink-0 text-ink-55">
            <path d={open ? "M6 9l6 6 6-6" : "M9 18l6-6-6-6"} />
          </svg>
        </button>
        {action}
      </div>
      {desktopTitle}
      {children({ id, className: open ? "" : "max-md:hidden" })}
    </>
  );
}

// Customize's Hide for a whole group of apps (#643): an apps widget, by its
// id, leaves this member's dashboard; on a hidden one, Show brings it back.
// Nothing outside Customize, or for a visitor.
export function GroupHide({ id, name }: { id: string; name: string }) {
  const { on } = useCustomize();
  const { canHide, hiddenGroups, hideGroup, showGroup } = useMyDashboard();
  if (!on || !canHide) return null;
  const hidden = hiddenGroups.has(id);
  return (
    <button
      type="button"
      onClick={() => (hidden ? showGroup(id) : hideGroup(id))}
      aria-label={hidden ? `Show ${name}` : `Hide ${name}`}
      title={hidden ? "Show on your dashboard" : "Hide from your dashboard"}
      className="min-h-11 shrink-0 rounded-lg px-2 text-sm font-semibold tracking-normal text-ink-90 normal-case underline md:min-h-0 decoration-[var(--accent-from)] decoration-2 underline-offset-4"
    >
      {hidden ? "Show" : "Hide"}
    </button>
  );
}

// How many of a board's groups a member hid that Customize can show again:
// not one the admin hid for everyone, which isn't theirs to show (#660).
export function hiddenGroupsOn(sections: readonly { id: string; type: string; hidden: boolean }[], hidden: ReadonlySet<string>): number {
  return sections.filter((w) => w.type === "apps" && !w.hidden && hidden.has(w.id)).length;
}

// How many of the hidden apps this board would show (#1026): ones a group
// of apps on it takes. A board without one hides no apps, whatever was
// hidden elsewhere.
export function hiddenAppsOn(
  sections: readonly { id: string; type: string; hidden: boolean }[],
  instances: Readonly<Record<string, { type: string } | undefined>>,
  apps: readonly AppItem[],
  hidden: ReadonlySet<string>
): number {
  const filters = sections
    .filter((w) => w.type === "apps" && !w.hidden)
    .map((w) => instances[w.id])
    .filter((i): i is InstanceOf<"apps"> => i?.type === "apps")
    .map((i) => i.filter);
  return apps.filter((a) => hidden.has(a.id) && filters.some((f) => appMatches(a, f))).length;
}

// Any card but a group of apps, which hides from beside its title, can be
// hidden on the account's own home board, the one its / opens (#716): a
// member changes no other board. Kept with the groups, by the card's id.
export const cardHideable = (type: string, ownHome: boolean) => ownHome && type !== "apps";

// How many of the home board's other cards a member hid, as above.
export function hiddenCardsOn(sections: readonly { id: string; type: string; hidden: boolean }[], hidden: ReadonlySet<string>): number {
  return sections.filter((w) => w.type !== "apps" && !w.hidden && hidden.has(w.id)).length;
}

// Customize's Hide for one of those cards (#716), over its top corner, as a
// sibling of the card's content so a sized cell's rules still reach it; on a
// hidden one, Show. The cell fades what else it holds.
// A strip over the card while customizing: its name, and Hide or Show. Its
// own row, never over the card, so it covers none of what the card shows
// nor a control of its own (a group's Hide, Favorites' link).
export function CardHide({ id, name }: { id: string; name: string }) {
  const { on } = useCustomize();
  const { canHide, hiddenGroups, hideGroup, showGroup } = useMyDashboard();
  if (!on || !canHide) return null;
  const hidden = hiddenGroups.has(id);
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-dashed border-fg/20 py-0.5 pr-0.5 pl-3">
      <span className="min-w-0 truncate text-sm text-ink-70">
        {name}
        {hidden && <span className="text-ink-55"> · hidden</span>}
      </span>
      <button
        type="button"
        data-card-hide
        onClick={() => (hidden ? showGroup(id) : hideGroup(id))}
        aria-label={hidden ? `Show ${name}` : `Hide ${name}`}
        title={hidden ? "Show on your dashboard" : "Hide from your dashboard"}
        className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-ink-90 underline decoration-[var(--accent-from)] decoration-2 underline-offset-4 hover:bg-fg/[0.06] md:min-h-9"
      >
        {hidden ? "Show" : "Hide"}
      </button>
    </div>
  );
}

// What's hidden from this member's dashboard (#643), under the page, with
// the way back to the site's layout. Counts the apps they can see, this
// board's groups and, on their home board, its other cards (#716); nothing
// when none are hidden.
export function HiddenLine({ apps, groups, cards = 0 }: { apps: number; groups: number; cards?: number }) {
  const { canHide, showAll } = useMyDashboard();
  if (!canHide || apps + groups + cards === 0) return null;
  const parts = [
    apps > 0 ? `${apps} ${apps === 1 ? "app" : "apps"}` : "",
    groups > 0 ? `${groups} ${groups === 1 ? "group" : "groups"}` : "",
    cards > 0 ? `${cards} ${cards === 1 ? "card" : "cards"}` : "",
  ].filter(Boolean);
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-3 text-sm text-ink-60">
      <span>{parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]} hidden from your dashboard.</span>
      <button
        type="button"
        onClick={showAll}
        className="min-h-11 rounded-lg px-1 font-semibold text-ink-90 underline decoration-[var(--accent-from)] decoration-2 underline-offset-4"
      >
        Back to the site&apos;s layout
      </button>
    </p>
  );
}
