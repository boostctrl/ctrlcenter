import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { readPublicConfig } from "@/lib/api-auth";
import { feedFor } from "@/lib/member-alerts";
import { readMemberNotifications } from "@/lib/member-notifications";
import SiteBar from "@/components/site-bar/SiteBar";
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
    <>
      <SiteBar site={pub} current="notifications" here="/notifications" />
      <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 px-4 pt-10 pb-24 sm:px-8 md:pt-7">
        <NotificationsFeed feed={feedFor(n.feed, viewer.isAdmin)} readAt={n.readAt} following={n.apps.length} />
      </main>
    </>
  );
}
