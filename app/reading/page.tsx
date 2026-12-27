import type { Metadata } from "next";
import { readPublicConfig } from "@/lib/api-auth";
import { requirePage } from "@/lib/page-access";
import ReadingPage from "@/components/site-pages/ReadingPage";
import SiteBar from "@/components/site-bar/SiteBar";

export const metadata: Metadata = { title: "Reading" };
export const dynamic = "force-dynamic";

export default async function Reading() {
  const pub = await readPublicConfig();
  requirePage(pub, "readingPage", "/reading");
  return <ReadingPage pub={pub} bar={<SiteBar site={pub} current="reading" here="/reading" />} />;
}
