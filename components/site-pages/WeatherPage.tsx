import Link from "next/link";
import type { ReactNode } from "react";
import type { PublicConfig } from "@/lib/api-auth";
import { buttonClasses } from "@/lib/buttons";
import { fetchForecast } from "@/lib/weather";
import WeatherDetails from "@/components/WeatherDetails";
import SitePage, { PageHeader } from "@/components/kit/SitePage";
import { EmptyState } from "@/components/kit/states";

// `bar` is the site bar, or View as's (#948).
export default async function WeatherPage({ pub, bar }: { pub: PublicConfig; bar: ReactNode }) {
  const { config: site, viewer } = pub;
  const { settings } = site;
  const { weather } = settings;
  const initial = weather.enabled
    ? await fetchForecast(weather.latitude, weather.longitude, weather.units)
    : null;

  return (
    <SitePage bar={bar}>
      <PageHeader title="Weather" />

      {weather.enabled ? (
        <WeatherDetails initial={initial} />
      ) : (
        // Turning it on is an admin's to do; a visitor is told only that
        // it's off (#632).
        <EmptyState
          title="Weather isn't turned on"
          action={
            viewer?.isAdmin && (
              <Link href="/admin/general" className={buttonClasses("primary", "sm")}>
                Turn it on in General
              </Link>
            )
          }
        />
      )}
    </SitePage>
  );
}
