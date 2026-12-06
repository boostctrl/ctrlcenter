"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ADMIN_HOME } from "@/lib/admin-nav";
import { buttonClasses } from "@/lib/buttons";

// This browser still owes the note a Got it (#761).
const OPEN_KEY = "ctrlcenter:setup-note";

const STRONG = "font-medium text-ink-80";

// Where setup ends (#687): on the dashboard it made, with a word on where
// the rest is. The address loses its ?setup=done at once, so a bookmark
// doesn't carry it, but the note stays until Got it (#761): this browser
// remembers it's open, and the home page shows it again until then.
// `fromSetup` is the arrival from setup; otherwise the home page asks the
// browser.
export default function SetupDone({ fromSetup = false }: { fromSetup?: boolean }) {
  const [open, setOpen] = useState(fromSetup);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!fromSetup) {
      try {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of browser storage after mount
        if (window.localStorage.getItem(OPEN_KEY)) setOpen(true);
      } catch {
        // Blocked storage: shown on the arrival only.
      }
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("setup");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    try {
      window.localStorage.setItem(OPEN_KEY, "1");
    } catch {
      // As above.
    }
    // Where a screen reader picks up after the wizard.
    ref.current?.focus();
  }, [fromSetup]);
  const dismiss = () => {
    try {
      window.localStorage.removeItem(OPEN_KEY);
    } catch {
      // As above.
    }
    setOpen(false);
  };
  if (!open) return null;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="region"
      aria-label="Setup finished"
      data-setup-done
      className="glass-card flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4 outline-none"
    >
      <div className="min-w-0 flex-[1_1_20rem]">
        <p className="text-sm font-semibold text-ink-90">Your dashboard is ready.</p>
        {/* Names and icons are the apps' own, under Admin → Apps; the
            layout editor only arranges the cards (#761). Its way in is the
            site menu, and on a phone the Boards sheet. */}
        <p className="mt-0.5 text-sm text-ink-60">
          Name your apps and change their icons under{" "}
          <Link href="/admin/apps" className={`${STRONG} underline hover:text-ink-90`}>
            Apps
          </Link>{" "}
          in the admin. Arrange the dashboard with <strong className={STRONG}>Edit this dashboard</strong>,{" "}
          <span className="max-md:hidden">in the menu</span>
          <span className="md:hidden">
            under <strong className={STRONG}>Boards</strong>
          </span>
          . The admin has everything else, and what&apos;s left to look at.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={ADMIN_HOME} className={buttonClasses("ghost")}>
          Open the admin
        </Link>
        <button type="button" className={buttonClasses("primary")} onClick={dismiss}>
          Got it
        </button>
      </div>
    </div>
  );
}
