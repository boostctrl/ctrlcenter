import Link from "next/link";
import { buttonClasses } from "@/lib/buttons";

// View as (#786): in place of the site bar while the admin looks at a
// member's pages, saying whose they are, that nothing here is theirs to
// change, and the way back. Their boards and pages are links that stay in
// View as (#948). It sticks to the top, so it's there however far down the
// page is read (ViewAsFrame's box around the page is what it sticks in), and
// keeps its places to one row that scrolls sideways when there are many: one
// row in all on a larger screen, two on a phone.
export default function ViewAsBar({
  account,
  places,
}: {
  account: { id: string; name: string; enabled: boolean };
  places: { id: string; name: string; href: string; current: boolean }[];
}) {
  const label = account.name || account.id;
  return (
    <div
      role="region"
      aria-label={`Viewing as ${label}`}
      data-view-as
      className="sticky top-0 z-40 border-b border-[color-mix(in_srgb,var(--accent-from)_45%,transparent)] bg-[color-mix(in_srgb,var(--background)_82%,var(--accent-from))] backdrop-blur"
    >
      <div className={`mx-auto grid w-full max-w-8xl grid-cols-[minmax(0,1fr)_auto] items-center ${places.length > 1 ? "h-[6.5rem] grid-rows-2" : "h-14 grid-rows-1"} gap-x-4 px-4 sm:px-10 md:h-14 md:grid-cols-[minmax(0,auto)_minmax(0,1fr)_auto] md:grid-rows-1`}>
        <p
          className="min-w-0 truncate text-sm text-ink-90"
          title={`Viewing as ${label}: read-only, without what they pinned or hid`}
        >
          <strong className="font-semibold">Viewing as {label}</strong>
          {account.name && (
            <span className="text-ink-60">
              {" "}
              (<span className="font-mono">{account.id}</span>)
            </span>
          )}
          <span className="text-ink-60">
            {account.enabled ? " · read-only" : " · disabled, read-only"}
          </span>
        </p>
        {places.length > 1 && (
          <nav
            aria-label={`${label}'s pages`}
            className="col-span-2 row-start-2 -mx-1 flex min-w-0 gap-1 overflow-x-auto px-1 [scrollbar-width:none] md:col-span-1 md:col-start-2 md:row-start-1 md:[&>:first-child]:ml-auto"
          >
            {places.map((p) => (
              <Link
                key={p.id}
                href={p.href}
                aria-current={p.current ? "page" : undefined}
                className={`inline-flex min-h-11 shrink-0 items-center rounded-[var(--control-radius)] px-3 text-sm whitespace-nowrap ${
                  p.current
                    ? "bg-fg/10 font-semibold text-fg"
                    : "text-ink-70 hover:bg-fg/5 hover:text-fg"
                }`}
              >
                {p.name}
              </Link>
            ))}
          </nav>
        )}
        <Link
          href={`/admin/people?edit=${encodeURIComponent(account.id)}&section=sees`}
          className={`${buttonClasses("ghost")} inline-flex min-h-11 shrink-0 items-center col-start-2 row-start-1 md:col-start-3`}
        >
          Done
        </Link>
      </div>
    </div>
  );
}
