import type { Metadata } from "next";
import { readPublicConfig } from "@/lib/api-auth";
import StatusRoutePage from "@/components/site-pages/StatusRoutePage";
import SiteBar from "@/components/site-bar/SiteBar";

export const metadata: Metadata = {
  title: "Status",
  // Lets feed readers find the incidents feed from the page URL (#295).
  alternates: { types: { "application/atom+xml": "/status/feed.xml" } },
};
export const dynamic = "force-dynamic";

export default async function StatusRoute() {
  const pub = await readPublicConfig();
  return <StatusRoutePage pub={pub} bar={<SiteBar site={pub} current="status" here="/status" />} />;
}
