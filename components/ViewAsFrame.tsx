import type { ReactNode } from "react";
import Link from "next/link";
import type { PublicConfig } from "@/lib/api-auth";
import { homeBoard, navPages } from "@/lib/nav";
import { buttonClasses } from "@/lib/buttons";
import { groupName } from "@/lib/groups";
import { boardApps } from "@/lib/schema";
import { UNSAVED_HREF, viewAsHref, viewedAs } from "@/lib/what-they-see";
import { NoPrefsOfTheirs } from "@/components/PrefsProvider";
import { ViewAsAccount } from "@/components/SiteHref";
import ViewAsBar from "@/components/ViewAsBar";
import SitePage from "@/components/kit/SitePage";
import { EmptyState } from "@/components/kit/states";
import BottomBar from "@/components/site-bar/BottomBar";
import type { MenuPlace } from "@/components/site-bar/SiteBarClient";

// View as (#786): a member's page, read as them, framed as the admin's
// look at it. Their boards and pages in the bar, each at View as's address
// (#948), and the links on the page kept there too; neither person's own
// choices on it. `current` is the site's address of the page on show.
export default function ViewAsFrame({ pub, current, children }: { pub: PublicConfig; current: string; children: ReactNode }) {
  const { config, viewer } = pub;
  // Whose they are: a member's, or a visitor's (#1206).
  const account = viewedAs(viewer, pub.unsaved);
  // Their start board and My board are theirs alone: the site's first is home.
  const nav = navPages(config, viewer, pub.access);
  const boardPlaces = nav.boards.map((b) => ({ id: b.id, name: b.name, path: b.href, icon: b.icon }));
  const pagePlaces = [
    ...(nav.status ? [{ id: "status" as const, name: "Status", path: "/status" }] : []),
    ...(nav.weather ? [{ id: "weather" as const, name: "Weather", path: "/weather" }] : []),
    ...(nav.calendar ? [{ id: "calendar" as const, name: "Calendar", path: "/calendar" }] : []),
    ...(nav.media ? [{ id: "media" as const, name: "Media", path: "/media" }] : []),
    ...(nav.reading ? [{ id: "reading" as const, name: "Reading", path: "/reading" }] : []),
  ];
  const places = [...boardPlaces, ...pagePlaces];
  // A status page for one app is under Status, and a story under Reading.
  const isCurrent = (path: string) => path === current || ((path === "/status" || path === "/reading") && current.startsWith(`${path}/`));
  // Their bottom bar and search (#953), at View as's addresses: what a
  // phone shows them, and what their search would offer.
  const boards: MenuPlace[] = boardPlaces.map((b) => ({
    id: b.id,
    name: b.name,
    href: viewAsHref(account.place, b.path),
    ...(b.icon ? { icon: b.icon } : {}),
    glyph: "board",
    current: isCurrent(b.path),
  }));
  const sitePages: MenuPlace[] = pagePlaces.map((p) => ({
    id: p.id,
    name: p.name,
    href: viewAsHref(account.place, p.path),
    glyph: p.id,
    current: isCurrent(p.path),
  }));
  const { settings } = config;
  // Back where they came from: the member's account, or for a visitor the
  // editor that led here, which ViewAsDone remembers, else of the board on
  // show (#1206). One whose every card is for others isn't in their menu. With
  // permissions not saved yet (#1404), back to those.
  const onShow = current.startsWith("/b/") ? decodeURIComponent(current.slice(3)) : null;
  const shown = config.boards.find((b) => b.id === onShow) ?? homeBoard(config.boards, viewer);
  const visitorsDone = shown ? `/b/${encodeURIComponent(shown.id)}?edit=1` : "/?edit=1";
  const done = account.unsaved ? UNSAVED_HREF : account.visitor ? visitorsDone : `/admin/people?edit=${encodeURIComponent(account.id)}&section=sees`;
  return (
    <NoPrefsOfTheirs name={account.name}>
      <ViewAsAccount account={account.place}>
        {/* The page's own box, as tall as all of it, for the bar to stick in:
            the body, which a page can outgrow, lets it go part way down. */}
        <div>
          <ViewAsBar
            as={account}
            done={done}
            places={places.map((p) => ({
              id: p.id,
              name: p.name,
              href: viewAsHref(account.place, p.path),
              current: isCurrent(p.path),
            }))}
            search={settings.search.field}
          />
          {children}
          <BottomBar
            viewAs={account.label}
            props={{
              index: {
                apps: boardApps(config.apps).map((a) => ({ id: a.id, name: a.name, subtitle: a.subtitle, url: a.url, icon: a.icon, tags: a.tags })),
                bookmarks: config.bookmarks.map((b) => ({ id: b.id, name: b.name, url: b.url, icon: b.icon, group: groupName(config.groups, b.group) })),
                boards: boards.map(({ id, name, href, icon }) => ({ id, name, href, icon })),
                pages: sitePages.map(({ id, name, href }) => ({ id, name, href })),
                search: { engine: settings.search.engine, customUrl: settings.search.customUrl, bangs: settings.search.bangs },
              },
              searchField: settings.search.field,
              backdrop: settings.siteBar.backdrop,
              boards,
              pages: sitePages,
              you: null,
              admin: false,
              onBoard: false,
              here: viewAsHref(account.place, current),
              current: null,
            }}
          />
        </div>
      </ViewAsAccount>
    </NoPrefsOfTheirs>
  );
}

// An address under View as that isn't one of theirs (#786's try-out): a
// board they can't open, or no page at all. Said in the frame, with their
// pages and Done, rather than a bare Not found with no way back. The Help
// and their account page are theirs, though View as doesn't show them:
// "can't open this page" was untrue of those (#958).
export function NotTheirs({ pub, current }: { pub: PublicConfig; current: string }) {
  const { id, label, visitor } = viewedAs(pub.viewer, pub.unsaved);
  const under = (path: string) => current === path || current.startsWith(`${path}/`) || current.startsWith(`${path}?`);
  // One set for them is left out until it has something (#1193).
  const boardNote = under("/b") ? "A board set for them opens once it has a card on show. " : "";
  const [title, said] = visitor
    ? under("/help")
      ? [
          "The Help isn't shown here",
          <>
            A visitor has the Help, without the admin guide; View as leaves it out, as it&apos;s the same for them all.{" "}
            <Link href={current} className="underline underline-offset-2 hover:text-fg">
              Open it as yourself
            </Link>
            .
          </>,
        ]
      : under("/account")
        ? [
            "Their settings are their own",
            <>
              A visitor has a Settings page, for how the site looks in their own browser, so View as leaves it out.{" "}
              <Link href={current} className="underline underline-offset-2 hover:text-fg">
                Open yours
              </Link>
              .
            </>,
          ]
      : ["Not open to visitors", <>Someone who isn&apos;t signed in can&apos;t open this page. {boardNote}The boards and pages they can open are in the bar above.</>]
    : under("/help")
    ? [
        "The Help isn't shown here",
        <>
          {label} has the Help, as every member does, without the admin guide; View as leaves it out, as it&apos;s the same for them all.{" "}
          <Link href={current} className="underline underline-offset-2 hover:text-fg">
            Open it as yourself
          </Link>
          .
        </>,
      ]
    : under("/account")
      ? [
          "Their account is theirs alone",
          <>
            {label}&apos;s account page holds their own settings, password and sign-in, so View as leaves it out.{" "}
            <Link href={`/admin/people?edit=${encodeURIComponent(id)}`} className="underline underline-offset-2 hover:text-fg">
              Their account in Accounts &amp; groups
            </Link>{" "}
            has what an admin can change of it.
          </>,
        ]
      : ["Not one of theirs", <>{label} can&apos;t open this page: for them, it isn&apos;t there. {boardNote}Their boards and pages are in the bar above.</>];
  return (
    <ViewAsFrame pub={pub} current={current}>
      <SitePage width="text">
        <EmptyState as="h1" title={title}>
          <p>{said}</p>
        </EmptyState>
      </SitePage>
    </ViewAsFrame>
  );
}

// An address of View as with permissions that weren't saved (#1404), and none
// held: they've been saved since, or it was a while ago.
export function NothingToTry() {
  return (
    <main id="main-content" tabIndex={-1} className="flex min-h-screen flex-col items-center justify-center gap-6 px-6">
      <div role="status" className="glass-card flex w-full max-w-sm flex-col gap-3 p-8">
        <h1 className="text-2xl font-bold">Nothing to try out</h1>
        <p className="text-sm text-ink-80">
          There are no unsaved permissions to look at the site with. They&apos;re kept for half an hour, or until you save them or sign out.
        </p>
        <Link href="/admin/people?view=permissions" className={`${buttonClasses("primary")} inline-flex min-h-11 items-center self-start`}>
          Open Permissions
        </Link>
      </div>
    </main>
  );
}
