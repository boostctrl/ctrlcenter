import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { readPublicConfig } from "@/lib/api-auth";
import { feedFor } from "@/lib/member-alerts";
import { readMemberNotifications } from "@/lib/member-notifications";
import SiteBar from "@/components/site-bar/SiteBar";
import SitePage from "@/components/kit/SitePage";
import NotificationsFeed from "@/components/NotificationsFeed";

export const metadata: Metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

// The bell's feed (#635): what this account was told, newest first, while
// an admin has members' notifications on. Not there otherwise, and for a
// visitor it's the sign-in page first.
export default async function Notifications() {
  const pub = await readPublicConfig(undefined, { held: true });
  const { config, viewer } = pub;
  if (!config.settings.alerts.members.enabled) notFound();
  if (!viewer || viewer.token) redirect(`/login?next=${encodeURIComponent("/notifications")}`);
  const n = await readMemberNotifications(viewer.account.id);
  return (
    <SitePage width="text" bar={<SiteBar site={pub} current="notifications" here="/notifications" />}>
      <NotificationsFeed feed={feedFor(n.feed, viewer.isAdmin)} readAt={n.readAt} following={n.apps.length} />
    </SitePage>
  );
}
