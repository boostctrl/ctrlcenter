import type { Metadata } from "next";
import { readPublicConfig } from "@/lib/api-auth";
import { askedRange } from "@/lib/status";
import StatusRoutePage from "@/components/site-pages/StatusRoutePage";
import SiteBar from "@/components/site-bar/SiteBar";

export const metadata: Metadata = {
  title: "Status",
  // Lets feed readers find the incidents feed from the page URL (#295).
  alternates: { types: { "application/atom+xml": "/status/feed.xml" } },
};
export const dynamic = "force-dynamic";

// `?range=` opens it on that range (#1256), as a status card's foot does.
export default async function StatusRoute({ searchParams }: { searchParams: Promise<{ range?: string | string[] }> }) {
  const pub = await readPublicConfig();
  const range = askedRange((await searchParams).range);
  return <StatusRoutePage pub={pub} range={range} bar={<SiteBar site={pub} current="status" here="/status" />} />;
}
