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
        <ViewAsBar
          account={{ id: account.id, name: account.name }}
          places={places.map((p) => ({
            id: p.id,
            name: p.name,
            href: viewAsHref(account.id, p.path),
            // A status page for one app is under Status.
            current: p.path === current || (p.path === "/status" && current.startsWith("/status/")),
          }))}
        />
        {children}
      </ViewAsAccount>
    </NoPrefsOfTheirs>
  );
}
