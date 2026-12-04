"use client";

import { createContext, useContext } from "react";

// How the site search goes somewhere in this tab (#669). Outside the admin,
// the router alone. Inside it the frame has a say first, as it has for a
// link: an in-place editor's leave guard is asked, and a setting's card is
// landed on once its page is up, as "Jump to a setting" did. False: the
// frame has taken it from there (the guard goes itself, once it may).
export type SiteNavigate = (href: string, card?: string) => boolean;

export const SiteNavigateContext = createContext<SiteNavigate | null>(null);

export const useSiteNavigate = () => useContext(SiteNavigateContext);
