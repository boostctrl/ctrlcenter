"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, type ComponentProps, type ReactNode } from "react";
import { viewAsHref } from "@/lib/what-they-see";

// The site's own addresses, as a page's links should use them (#948): as
// they are, or under View as (#786) while the admin looks at a member's
// pages, so following one there stays in View as.
const ViewAsContext = createContext<string | null>(null);

export function ViewAsAccount({ account, children }: { account: string; children: ReactNode }) {
  return <ViewAsContext.Provider value={account}>{children}</ViewAsContext.Provider>;
}

export function useSiteHref(): (path: string) => string {
  const account = useContext(ViewAsContext);
  return useCallback((path: string) => (account === null ? path : viewAsHref(account, path)), [account]);
}

// A link to one of the site's pages, kept under View as there (#948).
export function SiteLink({ href, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const siteHref = useSiteHref();
  return <Link href={siteHref(href)} {...props} />;
}
