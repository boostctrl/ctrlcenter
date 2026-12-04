"use client";

import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { useMyDashboard } from "./PrefsProvider";

// Customize (#642): your own changes to the dashboard, which only you see.
// A 44px pin on every app, so favorites can be made by touch (#633), and for
// a signed-in member a way to hide apps and whole groups (#643). Not the
// admin's layout editor, which changes the board for everyone.
const CustomizeContext = createContext<{ on: boolean; set: (on: boolean) => void }>({ on: false, set: () => {} });

export const useCustomize = () => useContext(CustomizeContext);

export function CustomizeProvider({ children }: { children: ReactNode }) {
  const [on, set] = useState(false);
  return <CustomizeContext.Provider value={{ on, set }}>{children}</CustomizeContext.Provider>;
}

// Says Customize is on, and ends it.
export function CustomizeBanner() {
  const { on, set } = useCustomize();
  const { canHide } = useMyDashboard();
  if (!on) return null;
  return (
    <div
      role="status"
      className="flex items-center justify-between gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--accent-from)_45%,transparent)] bg-[color-mix(in_srgb,var(--accent-from)_12%,transparent)] py-2 pr-2 pl-4 text-sm"
    >
      <span>
        <strong>Customizing.</strong>{" "}
        <span className="text-ink-60">
          {canHide
            ? "Pin an app with its star, or hide it, or a whole group, from your dashboard. Only you see this."
            : "Press the star on an app to pin it. Only you see this."}
        </span>
      </span>
      <button type="button" onClick={() => set(false)} className="btn-accent min-h-10 shrink-0 rounded-[10px] px-4 font-bold">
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
      <div className="mb-2.5 flex items-center gap-2 md:hidden">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span className="text-xs font-bold tracking-[0.16em] text-ink-70 uppercase">{title}</span>
          <span className="text-[0.8125rem] text-ink-55">{count}</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="ml-auto text-ink-55">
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

// What's hidden from this member's dashboard (#643), under the page, with
// the way back to the site's layout. Counts the apps they can see and this
// board's groups; nothing when none are hidden.
export function HiddenLine({ apps, groups }: { apps: number; groups: number }) {
  const { canHide, showAll } = useMyDashboard();
  if (!canHide || apps + groups === 0) return null;
  const parts = [
    apps > 0 ? `${apps} ${apps === 1 ? "app" : "apps"}` : "",
    groups > 0 ? `${groups} ${groups === 1 ? "group" : "groups"}` : "",
  ].filter(Boolean);
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-3 text-sm text-ink-60">
      <span>{parts.join(" and ")} hidden from your dashboard.</span>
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
