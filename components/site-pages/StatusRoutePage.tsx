import Link from "next/link";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import type { PublicConfig } from "@/lib/api-auth";
import StatusPage from "@/components/StatusPage";
import StatusAnnouncements from "@/components/StatusAnnouncements";
import { checkAddresses } from "@/lib/check-address";
import { monitoredApps } from "@/lib/schema";
import { groupName } from "@/lib/groups";
import { originOf } from "@/lib/public-origin";
import type { StatusRangeKey } from "@/lib/status";

// `bar` is the site bar, or View as's (#948) with `pub` read as the member;
// `range` the one its address asks for, over the site's own.
export default async function StatusRoutePage({ pub, range, bar }: { pub: PublicConfig; range?: StatusRangeKey | null; bar: ReactNode }) {
  // readPublicConfig already filtered private apps out of the server-rendered
  // list for guests — same visibility rule as the home page.
  const { config, viewer } = pub;
  const { settings } = config;
  const address = await checkAddresses(pub.isAdmin);
  // Only the apps that get checks have a row (#296); a phone lists them by
  // group (#645).
  const items = monitoredApps(config.apps).map((a) => ({
    id: a.id,
    name: a.name,
    icon: a.icon,
    subtitle: a.subtitle,
    // Shown to the admin alone (#1190).
    url: address(a),
    group: groupName(config.groups, a.group),
  }));

  const feed = `${originOf(await headers())}/status/feed.xml`;

  return (
    <>
      {bar}
      <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen w-full max-w-8xl flex-col gap-8 px-6 pt-12 pb-24 sm:px-10 md:pt-7">
        <div>
          <h1 className="on-page-plain mt-3 text-3xl font-bold">Status</h1>
        </div>

        {settings.statusChecks ? (
          // Announcements render inside StatusPage, between its summary banner
          // and the per-app rows (the Statuspage pattern, per #118).
          <StatusPage
            apps={items}
            defaultRange={range ?? settings.statusDefaultRange}
            groups={config.groups.map((g) => g.name)}
            announcements={settings.statusAnnouncements}
            isAdmin={pub.isAdmin}
            style={settings.statusStyle.page}
          />
        ) : (
          <>
            {/* With checks off there's no summary banner to slot under, but a
                maintenance notice is content in its own right — it renders
                above the "turned off" note. */}
            <StatusAnnouncements announcements={settings.statusAnnouncements} />
            {/* Turning checks on is an admin's to do; a visitor is told only
                that they're off (#632). */}
            <p className="on-page text-ink-60">
              Status checks aren&apos;t turned on.
              {viewer?.isAdmin && (
                <>
                  {" "}
                  Turn them on in{" "}
                  <Link href="/admin/checks" className="underline hover:text-ink-80">
                    Admin → Monitors
                  </Link>
                  .
                </>
              )}
            </p>
          </>
        )}

        {/* What it's for, and its address to copy: opened in a browser, a
            feed is a page of code (#1399). */}
        <p className="on-page text-sm text-ink-50">
          Outages and announcements are a feed too. To follow them, add its address to a feed reader, an app that tells you what&apos;s new on the sites you choose:{" "}
          <a href="/status/feed.xml" className="[overflow-wrap:anywhere] underline hover:text-ink-80">
            {feed}
          </a>
        </p>
      </main>
    </>
  );
}
