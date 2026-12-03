import type { Metadata } from "next";
import Link from "next/link";
import { readPublicConfig } from "@/lib/api-auth";
import { fetchForecast } from "@/lib/weather";
import WeatherDetails from "@/components/WeatherDetails";
import PageNav from "@/components/PageNav";
import FloatingNav from "@/components/FloatingNav";
import { navPages } from "@/lib/nav";
import SiteBar from "@/components/site-bar/SiteBar";

export const metadata: Metadata = { title: "Weather" };
export const dynamic = "force-dynamic";

export default async function WeatherPage() {
  const pub = await readPublicConfig();
  const { config: site, viewer } = pub;
  const { settings } = site;
  const { weather } = settings;
  const initial = weather.enabled
    ? await fetchForecast(weather.latitude, weather.longitude, weather.units)
    : null;

  return (
    <>
      <SiteBar site={pub} current="weather" here="/weather" />
      <main id="main-content" className="mx-auto flex min-h-screen w-full max-w-8xl flex-col gap-8 px-6 pt-12 pb-24 sm:px-10 md:pt-7">
        <div>
          <PageNav current="weather" {...navPages(site, viewer)} />
          <h1 className="mt-3 text-3xl font-bold">Weather</h1>
        </div>

        {weather.enabled ? (
          <WeatherDetails initial={initial} />
        ) : (
          // Turning it on is an admin's to do; a visitor is told only that
          // it's off (#632).
          <p className="text-ink-60">
            Weather isn&apos;t turned on.
            {viewer?.isAdmin && (
              <>
                {" "}
                Turn it on in{" "}
                <Link href="/admin/general" className="underline hover:text-ink-80">
                  Admin → General
                </Link>
                .
              </>
            )}
          </p>
        )}
      </main>
      {settings.settingsButton && <FloatingNav {...navPages(site, viewer)} />}
    </>
  );
}
