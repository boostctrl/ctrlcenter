import Link from "next/link";
import ViewAsDone from "@/components/ViewAsDone";
import { ViewAsSearchButton } from "@/components/site-bar/BottomBar";
import { NOT_SAVED, type ViewedAs } from "@/lib/what-they-see";

// View as (#786): in place of the site bar while the admin looks at a
// member's pages, saying whose they are, that nothing here is theirs to
// change, and the way back. Their boards and pages are links that stay in
// View as (#948). It sticks to the top, so it's there however far down the
// page is read (ViewAsFrame's box around the page is what it sticks in). Its
// places wrap onto as many rows as they need, under the name on a tablet or
// a laptop and beside it on a wide screen: one row that scrolled sideways
// hid boards and pages past the edge, out of a mouse's reach, and clipped
// their focus rings (#953's try-out). Rows of about the same width, as a
// heading's lines are balanced: eleven left two on a row of their own (#1343). On a phone it's one row, naming them,
// and their bottom bar's Menu holds the places, as on their own phone.
// `search`: their search, which a larger screen opens from here and a phone
// from their bottom bar (#953). It's in the warning's amber, with a firm
// edge and the name at the body's size: in the page's lavender, in small
// type, it was easy to forget (#958).
// `as`: whose they are, a member's or a visitor's (#1206), and whether with
// permissions that aren't saved yet (#1404), said on a line of its own, as a
// phone cuts the first short; `done`: where Done goes back to.
export default function ViewAsBar({
  as,
  done,
  places,
  search = false,
}: {
  as: ViewedAs;
  done: string;
  places: { id: string; name: string; href: string; current: boolean }[];
  search?: boolean;
}) {
  const { label } = as;
  const viewing = `Viewing as ${label}${as.unsaved ? `, ${NOT_SAVED}` : ""}`;
  return (
    <div
      role="region"
      aria-label={viewing}
      data-view-as
      className="sticky top-0 z-40 border-b-2 border-status-warning-mark bg-[color-mix(in_srgb,var(--background)_84%,var(--status-warning-mark))]"
    >
      <div className="mx-auto grid w-full max-w-8xl grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 sm:px-10 xl:grid-cols-[minmax(0,auto)_minmax(0,1fr)_auto]">
        <p
          className="min-w-0 truncate text-sm text-ink-90 sm:text-base"
          title={`${as.visitor && !as.unsaved ? "Viewing as someone who isn't signed in" : viewing}: read-only, ${as.visitor ? "with nothing pinned" : "without what they pinned or hid"}`}
        >
          <strong className="font-semibold">Viewing as {label}</strong>
          {as.name && (
            <span className="text-ink-70">
              {" "}
              (<span className="font-mono">{as.id}</span>)
            </span>
          )}
          <span className="text-ink-70">
            {as.enabled ? " · read-only" : " · disabled, read-only"}
          </span>
          {as.unsaved && <span className="block truncate text-xs text-ink-80">{NOT_SAVED[0].toUpperCase() + NOT_SAVED.slice(1)}</span>}
        </p>
        {places.length > 1 && (
          <nav
            aria-label={`${label}'s pages`}
            className="col-span-2 row-start-2 -mx-0.5 hidden min-w-0 pb-1 text-balance md:block xl:col-span-1 xl:col-start-2 xl:row-start-1 xl:py-1 xl:text-right"
          >
            {places.map((p) => (
              <Link
                key={p.id}
                href={p.href}
                aria-current={p.current ? "page" : undefined}
                className={`marks-chosen m-0.5 inline-flex min-h-11 items-center rounded-[var(--control-radius)] px-3 align-top text-sm whitespace-nowrap ${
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
        <div className="col-start-2 row-start-1 flex min-h-14 items-center gap-1 py-1.5 xl:col-start-3">
          {search && <ViewAsSearchButton />}
          <ViewAsDone href={done} visitor={as.visitor && !as.unsaved} />
        </div>
      </div>
    </div>
  );
}
