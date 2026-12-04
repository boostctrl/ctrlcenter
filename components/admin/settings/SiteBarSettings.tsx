"use client";

import { ChipGroup } from "@/components/ChipGroup";
import { SEARCH_ALIGNS, SITE_BAR_BACKDROPS, type SearchAlign, type SiteBarBackdrop } from "@/lib/schema";
import { Card, Hint, fieldLabelClasses } from "../ui";
import type { SettingsDraft } from "./useSettingsDraft";

const BACKDROPS: Record<SiteBarBackdrop, { label: string; hint: string }> = {
  fade: { label: "Fade", hint: "A soft darkening at the top edge, with no band of its own: the page runs up to the top." },
  toolbar: { label: "Toolbar", hint: "A band of the page's own background, tinted and blurred, so the bar reads as a toolbar." },
};

// Where the search field sits, or Off (#672). Off is the search's own switch
// (also on General's Search card); picking a place turns the field back on.
type FieldPlace = SearchAlign | "off";
const FIELD_PLACES: Record<FieldPlace, { label: string; hint: string }> = {
  left: { label: "Left", hint: "At the left end of the bar, where the page's content starts." },
  center: { label: "Center", hint: "In the middle of the bar." },
  right: { label: "Right", hint: "At the right end of the bar, next to the menu." },
  off: { label: "Off", hint: "No search field. The bar and its menu stay; the engine and bangs are on General." },
};

// The site bar on Admin → Site look (#640): the bar along the top of every
// page on a larger screen, where its search field sits (#672), and what's
// behind it. The search's engine and bangs are on General.
export default function SiteBarSettings({ d }: { d: SettingsDraft }) {
  const { settings, setSettings } = d;
  const backdrop = settings.siteBar.backdrop;
  const place: FieldPlace = settings.search.field ? settings.siteBar.searchAlign : "off";
  function setPlace(p: FieldPlace) {
    setSettings({
      ...settings,
      search: { ...settings.search, field: p !== "off" },
      siteBar: p === "off" ? settings.siteBar : { ...settings.siteBar, searchAlign: p },
    });
  }
  return (
    <Card
      title="Site bar"
      intro="Along the top of every page on a larger screen: the search field, and the menu on the right. Its surfaces follow the theme."
    >
      <div className="flex flex-col gap-1.5">
        <span id="site-bar-search" className={fieldLabelClasses}>
          Search field
        </span>
        <ChipGroup
          label="Search field"
          size="md"
          fit
          options={([...SEARCH_ALIGNS, "off"] as FieldPlace[]).map((p) => ({ value: p, label: FIELD_PLACES[p].label }))}
          value={place}
          onChange={setPlace}
        />
        <Hint>{FIELD_PLACES[place].hint}</Hint>
      </div>
      <div className="flex flex-col gap-1.5">
        <span id="site-bar-backdrop" className={fieldLabelClasses}>
          Backdrop
        </span>
        <ChipGroup
          label="Backdrop"
          size="md"
          fit
          options={SITE_BAR_BACKDROPS.map((b) => ({ value: b, label: BACKDROPS[b].label }))}
          value={backdrop}
          onChange={(b) => setSettings({ ...settings, siteBar: { ...settings.siteBar, backdrop: b } })}
        />
        <Hint>{BACKDROPS[backdrop].hint}</Hint>
      </div>
    </Card>
  );
}
