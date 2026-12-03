// The site bar (#640): the bar along the top of every page on a larger
// screen, with the search field and the menu. Its backdrop: Fade, a soft
// darkening at the top edge with no band of its own (the default), or
// Toolbar, the page's background tinted and blurred behind it.
import { z } from "zod";

export const SITE_BAR_BACKDROPS = ["fade", "toolbar"] as const;
export type SiteBarBackdrop = (typeof SITE_BAR_BACKDROPS)[number];

export const siteBarSchema = z.object({
  backdrop: z.enum(SITE_BAR_BACKDROPS).catch("fade").default("fade"),
});
export type SiteBar = z.infer<typeof siteBarSchema>;
