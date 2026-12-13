import type { ReactNode } from "react";
import type { PublicConfig } from "@/lib/api-auth";
import { navPages } from "@/lib/nav";
import { viewAsHref } from "@/lib/what-they-see";
import { NoPrefsOfTheirs } from "@/components/PrefsProvider";
import { ViewAsAccount } from "@/components/SiteHref";
import ViewAsBar from "@/components/ViewAsBar";

// View as (#786): a member's page, read as them, framed as the admin's
// look at it. Their boards and pages in the bar, each at View as's address
// (#948), and the links on the page kept there too; neither person's own
// choices on it. `current` is the site's address of the page on show.
export default function ViewAsFrame({ pub, current, children }: { pub: PublicConfig; current: string; children: ReactNode }) {
  const { config, viewer } = pub;
  const account = viewer!.account;
  // Their start board and My board are theirs alone: the site's first is home.
  const nav = navPages(config, viewer);
  const places = [
    ...nav.boards.map((b) => ({ id: b.id, name: b.name, path: b.href })),
    ...(nav.status ? [{ id: "status", name: "Status", path: "/status" }] : []),
    ...(nav.weather ? [{ id: "weather", name: "Weather", path: "/weather" }] : []),
    ...(nav.calendar ? [{ id: "calendar", name: "Calendar", path: "/calendar" }] : []),
  ];
  return (
    <NoPrefsOfTheirs name={account.name}>
      <ViewAsAccount account={account.id}>
        {/* The page's own box, as tall as all of it, for the bar to stick in:
            the body, which a page can outgrow, lets it go part way down. */}
        <div>
          <ViewAsBar
            account={{ id: account.id, name: account.name, enabled: account.enabled }}
            places={places.map((p) => ({
              id: p.id,
              name: p.name,
              href: viewAsHref(account.id, p.path),
              // A status page for one app is under Status.
              current: p.path === current || (p.path === "/status" && current.startsWith("/status/")),
            }))}
          />
          {children}
        </div>
      </ViewAsAccount>
    </NoPrefsOfTheirs>
  );
}

// An address under View as that isn't one of theirs (#786's try-out): a
// board they can't open, or no page at all. Said in the frame, with their
// pages and Done, rather than a bare Not found with no way back.
export function NotTheirs({ pub, current }: { pub: PublicConfig; current: string }) {
  const label = pub.viewer!.account.name || pub.viewer!.account.id;
  return (
    <ViewAsFrame pub={pub} current={current}>
      <main id="main-content" tabIndex={-1} className="flex min-h-[60vh] flex-col items-center justify-center gap-6 px-6">
        <div role="status" className="glass-card flex w-full max-w-sm flex-col gap-3 p-8">
          <h1 className="text-2xl font-bold">Not one of theirs</h1>
          <p className="text-sm text-ink-80">
            {label} can&apos;t open this page: for them, it isn&apos;t there. Their boards and pages are in the bar above.
          </p>
        </div>
      </main>
    </ViewAsFrame>
  );
}
