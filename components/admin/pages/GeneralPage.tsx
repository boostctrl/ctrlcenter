"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import GeneralSection from "../settings/GeneralSection";
import WeatherSettings from "../settings/widgets/WeatherSettings";
import CalendarPageSettings from "../settings/CalendarPageSettings";
import SearchSettings from "../settings/widgets/SearchSettings";
import MediaSettings from "../settings/widgets/MediaSettings";
import { SavedAsTyped } from "../useAutosave";

export default function GeneralPage() {
  const { draft, themePacks, permissions } = useAdmin();
  return (
    <AdminPageFrame page="general" save={draft} cards>
      <SavedAsTyped status={draft.status}>
        <GeneralSection d={draft} themePacks={themePacks} only="site" />
        {/* The site's weather location and units: every weather widget and
            header card reads them, so they sit with the site (#588). */}
        <WeatherSettings d={draft} />
        {/* What the calendar page shows beside the boards' calendars (#839). */}
        <CalendarPageSettings d={draft} members={permissions?.members.includes("mediaPage") ?? true} />
        {/* The household's Media page (#840): a page of the site, as the
            weather's is. */}
        <MediaSettings d={draft} membersHave={permissions?.members.includes("mediaPage") ?? true} />
        {/* Search, the site bar's field on every page (#640). */}
        <SearchSettings d={draft} />
      </SavedAsTyped>
    </AdminPageFrame>
  );
}
