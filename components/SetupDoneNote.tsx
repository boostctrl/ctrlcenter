"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ADMIN_HOME } from "@/lib/admin-nav";
import { buttonClasses } from "@/lib/buttons";

// On the dashboard the setup just built (#687), once: the setup ends here
// rather than on the admin's Overview, so this says where that went.
// Dismissing it drops ?setup=done from the address, so a reload doesn't
// bring it back.
export default function SetupDoneNote({ here }: { here: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <section
      aria-labelledby="setup-done-title"
      className="glass-card flex flex-col gap-3 border border-violet-400/40 p-5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex flex-col gap-1">
        <h2 id="setup-done-title" className="text-lg font-semibold">
          Your dashboard is ready
        </h2>
        <p className="text-sm text-ink-70">
          Change it with <strong>Edit this dashboard</strong> in the menu. What&apos;s left to look at, like the
          security checklist, is on the admin&apos;s Overview.
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <Link href={ADMIN_HOME} className={buttonClasses("primary")}>
          Open the Overview
        </Link>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            router.replace(here, { scroll: false });
          }}
          className={buttonClasses("ghost")}
        >
          Dismiss
        </button>
      </div>
    </section>
  );
}
