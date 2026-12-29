import type { Metadata } from "next";
import { readPublicConfig } from "@/lib/api-auth";
import { dayHref, isDay } from "@/lib/calendar-page";
import { requirePage } from "@/lib/page-access";
import CalendarPage from "@/components/site-pages/CalendarPage";
import SiteBar from "@/components/site-bar/SiteBar";

export const metadata: Metadata = { title: "Calendar" };
export const dynamic = "force-dynamic";

export default async function Calendar({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const pub = await readPublicConfig();
  // Its day kept through signing in: a link to one opened on today.
  const { day } = await searchParams;
  const here = typeof day === "string" && isDay(day) ? dayHref(day) : "/calendar";
  requirePage(pub, "calendarPage", here);
  return <CalendarPage pub={pub} bar={<SiteBar site={pub} current="calendar" here={here} />} />;
}
