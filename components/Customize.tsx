"use client";

import { createContext, useContext, useId, useState, type ReactNode } from "react";

// Customize (#642): your own changes to the dashboard, which only you see.
// For now a 44px pin on every app, so favorites can be made by touch (#633);
// hiding apps and groups follows with the personal dashboard (#643). Not
// the admin's layout editor, which changes the board for everyone.
const CustomizeContext = createContext<{ on: boolean; set: (on: boolean) => void }>({ on: false, set: () => {} });

export const useCustomize = () => useContext(CustomizeContext);

export function CustomizeProvider({ children }: { children: ReactNode }) {
  const [on, set] = useState(false);
  return <CustomizeContext.Provider value={{ on, set }}>{children}</CustomizeContext.Provider>;
}

// Says Customize is on, and ends it.
export function CustomizeBanner() {
  const { on, set } = useCustomize();
  if (!on) return null;
  return (
    <div
      role="status"
      className="flex items-center justify-between gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--accent-from)_45%,transparent)] bg-[color-mix(in_srgb,var(--accent-from)_12%,transparent)] py-2 pr-2 pl-4 text-sm"
    >
      <span>
        <strong>Customizing.</strong> <span className="text-ink-60">Press the star on an app to pin it. Only you see this.</span>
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
  desktopTitle,
  children,
}: {
  title: string;
  count: string;
  initiallyOpen: boolean;
  // The title as a larger screen shows it (hidden on a phone, by its own
  // class), or nothing when the widget hides its label.
  desktopTitle: ReactNode;
  children: (box: { id: string; className: string }) => ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const id = useId();
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="mb-2.5 flex min-h-11 w-full items-center gap-2 text-left md:hidden"
      >
        <span className="text-xs font-bold tracking-[0.16em] text-ink-70 uppercase">{title}</span>
        <span className="text-[0.8125rem] text-ink-55">{count}</span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="ml-auto text-ink-55">
          <path d={open ? "M6 9l6 6 6-6" : "M9 18l6-6-6-6"} />
        </svg>
      </button>
      {desktopTitle}
      {children({ id, className: open ? "" : "max-md:hidden" })}
    </>
  );
}
