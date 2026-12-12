import Link from "next/link";
import { buttonClasses } from "@/lib/buttons";
import type { NavBoard } from "@/lib/nav";

// View as (#786): in place of the site bar while the admin looks at a
// member's board, saying whose it is, that nothing here is theirs to
// change, and the way back. Their boards are links that stay in View as.
export default function ViewAsBar({
  account,
  boards,
  current,
}: {
  account: { id: string; name: string };
  boards: NavBoard[];
  // The address of the board on show.
  current: string;
}) {
  const label = account.name || account.id;
  return (
    <div
      role="region"
      aria-label={`Viewing as ${label}`}
      data-view-as
      className="sticky top-0 z-40 border-b border-[color-mix(in_srgb,var(--accent-from)_45%,transparent)] bg-[color-mix(in_srgb,var(--background)_82%,var(--accent-from))] backdrop-blur"
    >
      <div className="mx-auto flex w-full max-w-8xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-2 sm:px-10">
        <p className="min-w-0 flex-[1_1_18rem] text-sm text-ink-90">
          <strong className="font-semibold">Viewing as {label}</strong>
          {account.name && (
            <span className="text-ink-60">
              {" "}
              (<span className="font-mono">{account.id}</span>)
            </span>
          )}
          <span className="text-ink-60">. Read-only: what they see, without the apps they pinned or hid.</span>
        </p>
        {boards.length > 1 && (
          <nav aria-label={`${label}'s boards`} className="flex flex-wrap gap-1">
            {boards.map((b) => (
              <Link
                key={b.id}
                href={b.href}
                aria-current={b.href === current ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-[var(--control-radius)] px-3 text-sm ${
                  b.href === current ? "bg-fg/10 font-semibold text-fg" : "text-ink-70 hover:bg-fg/5 hover:text-fg"
                }`}
              >
                {b.name}
              </Link>
            ))}
          </nav>
        )}
        <Link
          href={`/admin/people?edit=${encodeURIComponent(account.id)}&section=sees`}
          className={`${buttonClasses("ghost")} inline-flex min-h-11 shrink-0 items-center`}
        >
          Done
        </Link>
      </div>
    </div>
  );
}
