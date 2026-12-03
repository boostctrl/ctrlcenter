"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import GeneralSection from "../settings/GeneralSection";
import WeatherSettings from "../settings/widgets/WeatherSettings";
import SearchSettings from "../settings/widgets/SearchSettings";

export default function GeneralPage() {
  const { draft, themePacks } = useAdmin();
  return (
    <AdminPageFrame page="general" save={draft} cards="one">
      <GeneralSection d={draft} themePacks={themePacks} only="site" />
      {/* The site's weather location and units: every weather widget and
          header card reads them, so they sit with the site (#588). */}
      <WeatherSettings d={draft} />
      {/* Search, the site bar's field on every page (#640). */}
      <SearchSettings d={draft} />
    </AdminPageFrame>
  );
}
