"use client";

import { ChipGroup } from "@/components/ChipGroup";
import { SITE_BAR_BACKDROPS, type SiteBarBackdrop } from "@/lib/schema";
import { Card, Hint, fieldLabelClasses } from "../ui";
import type { SettingsDraft } from "./useSettingsDraft";

const BACKDROPS: Record<SiteBarBackdrop, { label: string; hint: string }> = {
  fade: { label: "Fade", hint: "A soft darkening at the top edge, with no band of its own: the page runs up to the top." },
  toolbar: { label: "Toolbar", hint: "A band of the page's own background, tinted and blurred, so the bar reads as a toolbar." },
};

// The site bar on Admin → Site look (#640): the bar along the top of every
// page on a larger screen, and what's behind it. Its search field is on
// General, with the engine and bangs.
export default function SiteBarSettings({ d }: { d: SettingsDraft }) {
  const { settings, setSettings } = d;
  const backdrop = settings.siteBar.backdrop;
  return (
    <Card
      title="Site bar"
      intro="Along the top of every page on a larger screen: the search field in the middle, and the menu on the right. Its surfaces follow the theme."
    >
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
