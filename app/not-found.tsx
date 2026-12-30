import type { Metadata } from "next";
import Link from "next/link";
import { readPublicConfig } from "@/lib/api-auth";
import { buttonClasses } from "@/lib/buttons";
import SiteBar from "@/components/site-bar/SiteBar";
import SitePage, { PageHeader } from "@/components/kit/SitePage";

export const metadata: Metadata = { title: "Page not found" };

// The 404 for any unknown URL (and every notFound() call, e.g. an unknown
// status or Monitor detail id): the same subpage shell as the other pages, so
// a mistyped link lands somewhere that looks like this site and leads back,
// instead of Next's bare default.
//
// Its site bar is a visitor's, whoever is signed in (#882): Next carries the
// root not-found in every page's payload, so the signed-in viewer's own bar
// (an admin's private apps and boards) rode along on every page, a kiosk's
// too. A signed-in person who meets a 404 sees Sign in there until they
// move on.
export default async function NotFound() {
  const pub = await readPublicConfig(undefined, { visitor: true });
  return (
    <SitePage width="text" bar={<SiteBar site={pub} current={null} here="/" />}>
      <PageHeader
        title="Page not found"
        intro="There's nothing at this address, or it isn't shared with you. It may have moved, or the link may be mistyped."
      />
      <div>
        <Link href="/" className={buttonClasses("primary")}>
          Back to the dashboard
        </Link>
      </div>
    </SitePage>
  );
}
