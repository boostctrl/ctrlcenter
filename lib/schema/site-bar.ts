// The site bar (#640): the bar along the top of every page on a larger
// screen, with the search field and the menu. Its backdrop: Fade, a soft
// darkening at the top edge with no band of its own (the default), or
// Toolbar, the page's background tinted and blurred behind it. Where the
// search field sits in it (#672): in the middle (the default), on the left,
// or on the right next to the menu. Whether it shows at all is the search's
// own `field`.
import { z } from "zod";

export const SITE_BAR_BACKDROPS = ["fade", "toolbar"] as const;
export type SiteBarBackdrop = (typeof SITE_BAR_BACKDROPS)[number];

export const SEARCH_ALIGNS = ["left", "center", "right"] as const;
export type SearchAlign = (typeof SEARCH_ALIGNS)[number];

export const siteBarSchema = z.object({
  backdrop: z.enum(SITE_BAR_BACKDROPS).catch("fade").default("fade"),
  searchAlign: z.enum(SEARCH_ALIGNS).catch("center").default("center"),
});
export type SiteBar = z.infer<typeof siteBarSchema>;
