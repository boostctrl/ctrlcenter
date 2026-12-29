import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import BoardPage from "@/components/BoardPage";
import ViewAsFrame, { NotTheirs } from "@/components/ViewAsFrame";
import CalendarPage from "@/components/site-pages/CalendarPage";
import { MediaRoutePage } from "@/components/site-pages/MediaPage";
import { canSeeMedia } from "@/lib/media-access";
import ReadingPage from "@/components/site-pages/ReadingPage";
import StatusDetailPage from "@/components/site-pages/StatusDetailPage";
import StatusRoutePage from "@/components/site-pages/StatusRoutePage";
import WeatherPage from "@/components/site-pages/WeatherPage";
import { readConfigAs, requireAdminPage } from "@/lib/api-auth";
import { monitoredApps } from "@/lib/schema";
import { askedRange } from "@/lib/status";
import { viewAsHref, viewedAs } from "@/lib/what-they-see";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ account: string; path?: string[] }>; searchParams: Promise<{ range?: string | string[] }> };

// Named as the page names them (#786's try-out), for an admin only.
export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { account } = await params;
  const as = await readConfigAs(account);
  return { title: `Viewing as ${as ? viewedAs(as.viewer).label : account}` };
}

// View as (#786): a member's pages as they see them, or a visitor's (#1206,
// VISITOR_ID in the account's place), for the admin alone and
// read-only, at the site's own addresses under /admin/view-as/<account>
// (#948): their home board, /b/<board>, and the calendar, media (#840),
// reading (#841), weather and status pages. Under /admin, so the proxy
// keeps everyone else out; the page checks again, and readConfigAs reads
// the config as them only for an admin.
export default async function ViewAs({ params, searchParams }: Props) {
  const { account, path = [] } = await params;
  const range = askedRange((await searchParams).range);
  const sitePath = `/${path.join("/")}`;
  await requireAdminPage(viewAsHref(account, sitePath));
  const [page, id, ...rest] = path;
  if (page === undefined) return <BoardPage boardId={null} edit={false} viewAs={account} />;
  if (page === "b" && id && rest.length === 0) return <BoardPage boardId={id} edit={false} viewAs={account} />;
  const pub = await readConfigAs(account);
  if (!pub) notFound();
  const frame = (children: ReactNode) => (
    <ViewAsFrame pub={pub} current={sitePath}>
      {children}
    </ViewAsFrame>
  );
  // Each page draws its bar where the site bar goes; View as's frame holds
  // the page whole, so it's there already.
  if (rest.length > 0) return <NotTheirs pub={pub} current={sitePath} />;
  if (id === undefined) {
    if (page === "calendar" && pub.access.can.has("calendarPage")) return frame(<CalendarPage pub={pub} bar={null} />);
    // Not theirs to open (it's off, for everyone but them, or nothing
    // feeds it, as their menu has it): said in View as's frame, as any
    // other page of theirs that isn't there.
    if (page === "media") return canSeeMedia(pub.config.settings.media, pub.access) ? frame(<MediaRoutePage pub={pub} bar={null} />) : <NotTheirs pub={pub} current={sitePath} />;
    if (page === "reading" && pub.access.can.has("readingPage")) return frame(<ReadingPage pub={pub} bar={null} />);
    if (page === "weather") return frame(<WeatherPage pub={pub} bar={null} />);
    if (page === "status") return frame(<StatusRoutePage pub={pub} range={range} bar={null} />);
  } else if (page === "status") {
    const app = monitoredApps(pub.config.apps).find((a) => a.id === id);
    if (app) return frame(<StatusDetailPage pub={pub} app={app} range={range} bar={null} />);
  }
  return <NotTheirs pub={pub} current={sitePath} />;
}
