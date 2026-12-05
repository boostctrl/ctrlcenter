"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ADMIN_HOME } from "@/lib/admin-nav";
import { buttonClasses } from "@/lib/buttons";

// Where setup ends (#687): on the dashboard it made, with a word on where
// the rest is. Shown once: the address loses its ?setup=done at once, so a
// reload or a bookmark doesn't bring it back.
export default function SetupDone() {
  const [open, setOpen] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete("setup");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    // Where a screen reader picks up after the wizard.
    ref.current?.focus();
  }, []);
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
        <p className="mt-0.5 text-sm text-ink-60">
          Change what&apos;s on it with <strong className="font-medium text-ink-80">Edit this dashboard</strong> in the menu. The
          admin has everything else, and what&apos;s left to look at.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={ADMIN_HOME} className={buttonClasses("ghost")}>
          Open the admin
        </Link>
        <button type="button" className={buttonClasses("primary")} onClick={() => setOpen(false)}>
          Got it
        </button>
      </div>
    </div>
  );
}
