import Link from "next/link";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import type { PublicConfig } from "@/lib/api-auth";
import StatusPage from "@/components/StatusPage";
import StatusAnnouncements from "@/components/StatusAnnouncements";
import SitePage, { PageHeader } from "@/components/kit/SitePage";
import { EmptyState } from "@/components/kit/states";
import { buttonClasses } from "@/lib/buttons";
import { checkAddresses } from "@/lib/check-address";
import { monitoredApps } from "@/lib/schema";
import { groupName } from "@/lib/groups";
import { NO_APPS } from "@/lib/status";
import { originOf } from "@/lib/public-origin";
import { loadInside } from "@/lib/widgets/app-inside";
import DrawAgain from "@/components/DrawAgain";
import { LIVE_TILE_MS } from "@/components/useLiveTiles";

// `bar` is the site bar, or View as's (#948) with `pub` read as the member.
export default async function StatusRoutePage({ pub, bar }: { pub: PublicConfig; bar: ReactNode }) {
  // readPublicConfig already filtered private apps out of the server-rendered
  // list for guests — same visibility rule as the home page.
  const { config, viewer } = pub;
  const { settings } = config;
  const address = await checkAddresses(pub.isAdmin);
  // Only the apps that get checks have a row (#296); a phone lists them by
  // group (#645). With none of them in one there's nothing to head: a lone
  // "Other" stood over them all.
  const checked = monitoredApps(config.apps);
  const grouped = checked.some((a) => a.group);
  const { inside, live } = settings.statusChecks ? await loadInside(checked.map((a) => a.id), pub) : { inside: {}, live: false };
  const items = checked.map((a) => ({
    id: a.id,
    name: a.name,
    icon: a.icon,
    subtitle: a.subtitle,
    // Shown to the admin alone (#1190).
    url: address(a),
    group: grouped ? groupName(config.groups, a.group) : "",
    inside: inside[a.id],
  }));

  // What there is to do about a page with no apps is an admin's (#1427): add
  // one, or have the ones there are checked.
  const none = (
    <EmptyState
      title={NO_APPS}
      action={
        pub.isAdmin && (
          <Link href={config.apps.length > 0 ? "/admin/checks" : "/admin/apps?add=1"} className={buttonClasses("primary", "sm")}>
            {config.apps.length > 0 ? "Open Monitors" : "Add an app"}
          </Link>
        )
      }
    >
      {!pub.isAdmin
        ? null
        : config.apps.length > 0
          ? "None of your apps has a check. One that has is listed here, with whether it's up and how much of the time it was."
          : "Each app with a check is listed here, with whether it's up and how much of the time it was."}
    </EmptyState>
  );

  const feed = `${originOf(await headers())}/status/feed.xml`;

  return (
    <SitePage bar={bar}>
      <PageHeader title="Status" />
      {live && <DrawAgain every={LIVE_TILE_MS} />}

      {settings.statusChecks ? (
        // Announcements render inside StatusPage, between its summary banner
        // and the per-app rows (the Statuspage pattern, per #118).
        <StatusPage
          apps={items}
          defaultRange={settings.statusDefaultRange}
          groups={config.groups.map((g) => g.name)}
          announcements={settings.statusAnnouncements}
          isAdmin={pub.isAdmin}
          none={none}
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
          <EmptyState
            title="Status checks aren't turned on"
            action={
              viewer?.isAdmin && (
                <Link href="/admin/checks" className={buttonClasses("primary", "sm")}>
                  Turn them on in Monitors
                </Link>
              )
            }
          />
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
    </SitePage>
  );
}
