import type { Metadata } from "next";
import { readPublicConfig } from "@/lib/api-auth";
import WeatherPage from "@/components/site-pages/WeatherPage";
import SiteBar from "@/components/site-bar/SiteBar";

export const metadata: Metadata = { title: "Weather" };
export const dynamic = "force-dynamic";

export default async function Weather() {
  const pub = await readPublicConfig();
  return <WeatherPage pub={pub} bar={<SiteBar site={pub} current="weather" here="/weather" />} />;
}
