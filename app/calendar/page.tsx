import type { Metadata } from "next";
import { readPublicConfig } from "@/lib/api-auth";
import { requirePage } from "@/lib/page-access";
import CalendarPage from "@/components/site-pages/CalendarPage";
import SiteBar from "@/components/site-bar/SiteBar";

export const metadata: Metadata = { title: "Calendar" };
export const dynamic = "force-dynamic";

export default async function Calendar() {
  const pub = await readPublicConfig();
  requirePage(pub, "calendarPage", "/calendar");
  return <CalendarPage pub={pub} bar={<SiteBar site={pub} current="calendar" here="/calendar" />} />;
}
