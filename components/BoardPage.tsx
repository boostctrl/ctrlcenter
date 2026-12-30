import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { reaches, shownElsewhere } from "./admin/boards/boardView";
import Dashboard from "@/components/Dashboard";
import { ToastProvider } from "@/components/admin/Toast";
import BoardKeys from "@/components/BoardKeys";
import { StatusProvider } from "@/components/StatusProvider";
import { EditModeProvider } from "@/components/EditMode";
import { areasUsed, inKnownAreas } from "@/lib/areas";
import { phoneFor, phoneWidgets, resolveLayout, smallScreenTopGap } from "@/lib/layout";
import { readConfigInternal } from "@/lib/config";
import { setsOf } from "@/lib/permissions";
import { templateLooks } from "@/lib/board-template-plan";
import { anyoneSignedIn, readConfigAs, readPublicConfig, type PublicConfig } from "@/lib/api-auth";
import { adminsOnly, emptyNote, forOthers, visibleTo } from "@/lib/visibility";
import { nothingOnWall } from "@/lib/board-notes";
import { NOTHING_ON_WALL } from "@/lib/wall-words";
import { boardsWithCards, editorInstead, homeBoard, navPages, pickBoard, startWorthOpening, visibleBoards, waitsForCards } from "@/lib/nav";
import { dashboardOf } from "@/lib/account-prefs";
import { MY_BOARD_HREF, MY_BOARD_ID, MY_BOARD_NAME, myBoardChoices, myBoardSections } from "@/lib/my-board";
import { boardApps, boardLayoutSchema, boardName, capReached, monitoredApps, type Board } from "@/lib/schema";
import { WIDGET_DEFS } from "@/lib/widgets/defs";
import { loadHomeData } from "@/lib/widgets/load";
import { publicApp } from "@/lib/widgets/public";
import { ambientOffered, loadAmbient } from "@/lib/widgets/ambient-load";
import { hasSomeOf, rowsFor } from "@/lib/board-rows";
import { MEDIA_CARD_TYPES } from "@/lib/media-access";
import { boardDefaultTheme } from "@/lib/board-theme";
import { packKey, resolveThemeGallery } from "@/lib/theme";
import BoardTheme from "@/components/BoardTheme";
import SitePage, { PAGE_COLUMN } from "@/components/kit/SitePage";
import { EmptyState } from "@/components/kit/states";
import SiteBar from "@/components/site-bar/SiteBar";
import { CustomizeProvider } from "@/components/Customize";
import Kiosk from "@/components/Kiosk";
import WallScreen from "@/components/WallScreen";
import Ambient from "@/components/Ambient";
import { maintenanceAhead } from "@/lib/status-announcements";
import { StoriesOnBoard } from "@/components/reading/cameFrom";
import SetupDone from "@/components/SetupDone";
import Link from "next/link";
import { buttonClasses } from "@/lib/buttons";
import { setupWaiting } from "@/lib/setup";
import { originOf } from "@/lib/public-origin";
import { viewAsHref, viewedAs } from "@/lib/what-they-see";
import ViewAsFrame, { NotTheirs } from "@/components/ViewAsFrame";

// One board, server-rendered (#298): the home page (`boardId` null, the first
// board this visitor can open) or /b/<id>. A private board is a 404 for
// anyone but the admin, the same answer as a board that doesn't exist, and
// a visitor who can open no board at all is sent to sign in. With `mine`,
// a member's My board (#643) at /mine, a 404 for anyone without one.
export default async function BoardPage({
  boardId,
  edit,
  customize = false,
  mine: atMine = false,
  kiosk = false,
  setupDone = false,
  viewAs,
}: {
  boardId: string | null;
  // ?edit=1, the deep link from Admin → Boards & widgets (admins only).
  edit: boolean;
  // ?customize=1: Customize open on it, for them alone (#1392).
  customize?: boolean;
  mine?: boolean;
  // ?kiosk (#548): the board on a wall tablet, as a visitor sees it, with
  // no page chrome; on a board set to ambient, its ambient view (#649).
  kiosk?: boolean;
  // ?setup=done: the admin, just through setup, lands here (#687).
  setupDone?: boolean;
  // View as (#786): the board as this member account sees it, for the
  // signed-in admin, read-only: their boards, apps and bookmarks, without
  // their own preferences (start board, My board, pins, what they hid). Or
  // as a visitor (#1206), with VISITOR_ID.
  viewAs?: string;
}) {
  // The page's script nonce, for the grid's first layout (#957).
  const asked = await headers();
  const nonce = asked.get("x-nonce") ?? undefined;
  // readPublicConfig already dropped private apps/bookmarks for guests, and
  // everything derived from the lists (search matches, per-app bangs, group
  // headings) follows from the filtered arrays for free. `isAdmin` also
  // unlocks the layout-editor UI (saves go through the gated API).
  const pub = viewAs !== undefined ? await readConfigAs(viewAs) : await readPublicConfig(undefined, { visitor: kiosk, emptyBoards: kiosk });
  if (!pub) notFound();
  const { config, isAdmin, viewer, access } = pub;
  const viewing = viewAs !== undefined ? viewedAs(viewer, pub.unsaved) : null;
  const { settings, apps, bookmarks } = config;

  // A member's own dashboard (#643): their start board opens at `/` in
  // place of the first, and My board is theirs alone. One who starts on that
  // (#1219) has it at `/`, its only address then.
  const dashboard = viewing ? null : await dashboardOf(viewer);
  const { who } = access;
  const start = startWorthOpening(config, access, dashboard?.start ?? null);
  const startsOnMine = start === MY_BOARD_ID;
  if (atMine && startsOnMine) redirect(customize ? "/?customize=1" : "/");
  const editor = edit && isAdmin && boardId === null ? editorInstead(config.boards, start) : null;
  if (editor) redirect(editor);
  const mine = atMine || (boardId === null && startsOnMine);
  let board: Board;
  if (mine) {
    if (!dashboard?.mine) notFound();
    const choices = myBoardChoices(config, viewer, apps, access);
    board = {
      id: MY_BOARD_ID,
      name: MY_BOARD_NAME,
      visibility: "private",
      layout: boardLayoutSchema.parse({ sections: myBoardSections(config.widgets, dashboard.mine, choices) }),
    };
  } else {
    const pick = pickBoard(config.boards, boardId, viewer, start);
    if (pick.kind === "signIn") {
      if (viewing) return <NothingSharedAs site={pub} />;
      redirect("/login");
    }
    if (pick.kind === "nothing") return viewing ? <NothingSharedAs site={pub} /> : <NothingShared site={pub} />;
    if (pick.kind === "notFound") {
      if (viewing) return <NotTheirs pub={pub} current={`/b/${boardId}`} />;
      notFound();
    }
    if (pick.kind === "home") redirect(viewing ? viewAsHref(viewing.place) : kiosk ? "/?kiosk" : edit && isAdmin ? "/?edit=1" : "/");
    board = pick.board;
  }

  const statusEnabled = settings.statusChecks && monitoredApps(apps).length > 0;
  // One that isn't monitored has only its maintenance to say (#1527), to whoever
  // is signed in.
  const ahead = maintenanceAhead(settings.statusAnnouncements);
  const asksStatus = statusEnabled || (who !== "visitor" && apps.some((a) => ahead.has(a.id)));
  // The incident announcements, for the status summaries to name one in
  // force (#767).
  const incidents = settings.statusAnnouncements.filter((a) => a.kind === "incident");
  // Resolved before the widget data loads: a loader can skip work for a widget
  // that's hidden (system stats on a guest render). A guest gets only what's
  // on show: the hidden rows, and the instances behind them (a notes card
  // placed only on a private board, say), never reach the page.
  const resolved = resolveLayout(board.layout.sections, config.widgets, board.layout.areas);
  // The rows with something for this viewer (lib/board-rows.ts): a member
  // gets the "Private Applications" widget when an app is shared with them
  // (#451), a guest never does. My board is never edited, so it has only
  // its rows on show, even for an admin.
  const rows = rowsFor(resolved, config.widgets, apps, access, config.mediaCards);
  const widgets = mine ? rows.filter((w) => !w.hidden) : rows;
  // The cards on show that are someone else's (#1172), so a board whose
  // cards are all for members or admins says so, not that it's empty. One
  // whose apps are all theirs is too (#1330), unless the viewer has no apps
  // at all: the page has words of its own for that (emptyNote). A kiosk is
  // told neither, as its words are the same for both.
  const withheld = mine ? 0 : resolved.filter((w) => !w.hidden).length - rows.length;
  const emptied = !mine && (boardApps(apps).length > 0 || bookmarks.length > 0) ? widgets.filter((w) => pub.emptied.includes(w.id)).length : 0;
  const othersOnly = kiosk
    ? null
    : forOthers(withheld + emptied, who === "visitor" && rowsFor(resolved, config.widgets, apps, pub.signedInAccess, config.mediaCards).length > 0);
  // A kiosk opens on a board with nothing for a visitor too (`emptyBoards`),
  // which is no page at its own address, so it doesn't give the name of one.
  const named = !kiosk || boardsWithCards(config.boards, config.widgets, null).some((b) => b.id === board.id);
  const name = named ? boardName(board) : "Wall screen";
  const onShow = new Set(widgets.map((w) => w.id));
  // A phone's own order of them (#828), naming no card they aren't given. A
  // kiosk is a screen on a wall, however narrow it hangs.
  const phone = kiosk ? undefined : phoneFor(board.layout.phone, onShow);
  const editable = isAdmin && !mine && !kiosk;
  // Its sections (#829) with a card that has something for this viewer: the
  // title of one without says what they can't see. The editor has them all.
  const byId = new Map(config.widgets.map((w) => [w.id, w]));
  const withSome = editable ? widgets : widgets.filter((w) => !w.hidden && hasSomeOf(byId.get(w.id)!, apps, bookmarks));
  const areas = areasUsed(board.layout.areas, withSome);
  const waiting = isAdmin ? setupWaiting(config) : null;
  // The site's own config, for its editor alone.
  const site = editable ? await readConfigInternal() : null;
  const nav = navPages(config, viewer, access, start, Boolean(dashboard?.mine));
  // The site's address of this board; under View as, at its own (#948).
  const sitePath = mine ? (startsOnMine ? "/" : MY_BOARD_HREF) : board.id === homeBoard(config.boards, viewer, start)?.id ? "/" : `/b/${board.id}`;
  const here = viewing ? viewAsHref(viewing.place, sitePath) : sitePath;
  // Their boards, at View as's addresses, so moving between them stays there.
  const boardLinks = viewing ? nav.boards.map((b) => ({ ...b, href: viewAsHref(viewing.place, b.href) })) : nav.boards;
  // The greeting is the page's heading; a board without one still names
  // itself to screen readers.
  const hasGreeting = widgets.some((w) => w.type === "greeting" && !w.hidden);
  // Left out on phones, it leaves the heading to the board's name there.
  const greetingOnPhones = phoneWidgets(widgets, phone).some((w) => w.type === "greeting" && !w.hidden);

  // The gap above the first row of widgets, tunable from the layout editor
  // (Dashboard keeps these variables live while editing). The stored value
  // applies on large screens; smaller ones cap it at the stock 48px.
  const { topGap, scale, gap } = settings.layout;
  // The board's own theme (#337), for PrefsProvider while it's open; the
  // editor's board menu offers the gallery to pin one.
  const gallery = resolveThemeGallery(config.themes).map((r) => r.pack);
  const boardTheme = board.theme ? boardDefaultTheme(settings.theme, board, gallery) : null;

  // A kiosk on a board set to ambient (#649): its own view, built from the
  // board's parts, which reads only what it shows. A kiosk is read as a
  // visitor, so these are a visitor's rows, widgets and apps (#847).
  const now = new Date();
  // What a kiosk left by a corner remembers as this browser's wall screen
  // (#819): this board, where nobody is signed in, as on the family tablet
  // the Help asks for. Not where someone is, who opened it to try it out
  // on their own computer (the second try-out of #819: the admin's board
  // then said it was a wall screen until they forgot it; its review: so
  // did a member's).
  const nobody = kiosk && !(await anyoneSignedIn());
  const wall = nobody && !mine ? board.id : undefined;
  // Left by a corner, it's this board's own page; a visitor's home where the
  // board has none for them.
  const exit = nobody && !named ? "/" : here;
  if (kiosk && !mine && board.kiosk === "ambient") {
    // A board with no card for a wall screen, or none with anything in it, is a
    // clock that looks like all there is to it (#1343).
    const nothing = nothingOnWall(widgets, config.widgets, { apps, bookmarks }, access, config.mediaCards) ? NOTHING_ON_WALL : undefined;
    const ambient = await loadAmbient({ settings, widgets, instances: config.widgets.filter((w) => onShow.has(w.id)), apps, statusEnabled, access, now });
    return (
      // Polled only for the ring, and for its favorites to say which is down
      // (#892): a board with neither asks for none.
      <StatusProvider enabled={ambient.status || ambient.appStatus === true} incidents={incidents}>
        {/* What hadn't answered by its deadline is asked for again soon (#883). */}
        <Kiosk exit={exit} wall={wall} waiting={ambient.late ? ambient.now : undefined} ambient nonce={nonce}>
          <main id="main-content" tabIndex={-1}>
            <h1 className="sr-only">{name}</h1>
            <BoardTheme theme={boardTheme} />
            <Ambient data={ambient} apps={apps.map(publicApp)} nothing={nothing} nonce={nonce} />
          </main>
        </Kiosk>
      </StatusProvider>
    );
  }

  // The boards a browser may have as its wall screen, for the way back on
  // every board (#819): those a visitor opens, as a kiosk shows them, each
  // with the apps its ambient view offers to pin, as a visitor sees them.
  const visitorApps = visibleTo(apps, null);
  const wallBoards =
    kiosk || viewing || mine
      ? null
      : visibleBoards(boardsWithCards(config.boards, config.widgets, null), null).map((b) => ({
          id: b.id,
          name: boardName(b),
          offered:
            b.kiosk === "ambient"
              ? ambientOffered(rowsFor(resolveLayout(b.layout.sections, config.widgets, b.layout.areas), config.widgets, visitorApps, pub.visitorAccess, config.mediaCards), config.widgets, visitorApps)
              : [],
        }));

  const data = await loadHomeData({
    settings,
    instances: editable ? config.widgets : config.widgets.filter((w) => onShow.has(w.id)),
    apps,
    bookmarks,
    groups: config.groups,
    widgets,
    isAdmin,
    access,
    viewer,
    origin: originOf(asked),
    now,
  });

  const main = (
    <main
      id="main-content" tabIndex={-1}
      style={
        {
          "--top-gap": `${smallScreenTopGap(topGap)}px`,
          "--top-gap-lg": `${topGap}px`,
        } as React.CSSProperties
      }
      className={`${PAGE_COLUMN} flex min-h-screen flex-col gap-12 pt-[var(--top-gap)] pb-24 lg:pt-[var(--top-gap-lg)]`}
    >
      {/* The way back, on every board of a browser that showed one as its
          wall screen (#819), first on each, above the heading or the
          greeting (the second try-out: under "Kitchen" on Kitchen, above
          "Good afternoon!" on Home). */}
      {wallBoards && <WallScreen boards={wallBoards} signedOut={!viewer && !isAdmin} />}
      {/* A board other than the first shows its name where the greeting
          would (#819: on a phone, Kitchen looked like Home without its
          greeting); the first, and a kiosk, name it to a screen reader. */}
      {!greetingOnPhones && (
        <h1 className={`${(!mine && board.id === config.boards[0].id) || kiosk ? "sr-only" : "on-page-plain text-4xl font-bold tracking-tight sm:text-5xl"} ${hasGreeting ? "lg:hidden" : ""}`}>{name}</h1>
      )}
      {/* On the admin's home page until its Got it (#761); not while a
          setup is waiting again, where it said the dashboard was ready
          over a line saying setup wasn't finished (#910). */}
      {isAdmin && !kiosk && here === "/" && !waiting && <SetupDone fromSetup={setupDone} />}
      {/* Setup left half-way (#789): nothing else on the board leads back
          to it, least of all on a phone. Before a step is saved, it isn't
          half-way (#910). */}
      {isAdmin && !kiosk && waiting && (
        <div role="region" aria-label="Setup" data-setup-waiting className="glass-card flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
          {waiting.started ? (
            <p className="min-w-0 flex-[1_1_16rem] text-sm text-ink-90">
              <strong className="font-semibold">Setup isn&apos;t finished.</strong>{" "}
              <span className="text-ink-60">
                It&apos;s waiting at step {waiting.step} of {waiting.of}.
              </span>
            </p>
          ) : (
            <p className="min-w-0 flex-[1_1_16rem] text-sm text-ink-90">
              <strong className="font-semibold">Setup hasn&apos;t started.</strong>{" "}
              <span className="text-ink-60">
                {waiting.of} quick steps, each one skippable, get your dashboard going.
              </span>
            </p>
          )}
          <Link href="/admin/setup" className={buttonClasses("primary")}>
            {waiting.started ? "Continue setup" : "Start setup"}
          </Link>
        </div>
      )}
      <BoardTheme theme={boardTheme} />
      <Dashboard
        // A fresh editor (state, undo stack) per board.
        key={board.id}
        nonce={nonce}
        // What an empty board says (#758): a visitor kept from apps that
        // exist is asked to sign in; only an admin can add any.
        empty={emptyNote(viewer, pub.hidden, kiosk)}
        forOthers={othersOnly}
        onlyAdmins={editable && !adminsOnly(board) && waitsForCards(board, config.boards, config.widgets)}
        here={here}
        boardId={board.id}
        isHome={!mine && board.id === config.boards[0].id}
        ownHome={!viewing && !mine && here === "/"}
        homeIsMine={startsOnMine}
        boardName={name}
        widgets={inKnownAreas(widgets, areas)}
        phone={phone}
        areas={areas}
        kiosk={kiosk}
        scale={scale}
        gap={gap}
        topGap={topGap}
        data={data}
        // The editor's board menu (#303); only the admin edits.
        boards={editable ? config.boards.map(({ id, name, visibility, theme, audience }) => ({ id, name, visibility, theme, audience })) : []}
        elsewhere={editable ? Object.fromEntries(config.widgets.map((w) => [w.id, shownElsewhere(w.id, config.boards, board.id)] as const).filter(([, on]) => on.length > 0)) : undefined}
        full={editable ? Object.fromEntries(WIDGET_DEFS.map((d) => [d.id, capReached(config.widgets, d.id) ?? undefined])) : undefined}
        // The Media page's cards aren't offered while it's off (#1202), which
        // is the editor's to know.
        notOffered={editable && config.mediaCards.mediaAdded === "off" ? MEDIA_CARD_TYPES : undefined}
        templates={site ? templateLooks(site) : undefined}
        // By their permissions too: a tile for everyone takes "Counts and
        // states" to see (#1481).
        reach={site ? reaches(config.widgets, config.mediaCards, setsOf(site)) : undefined}
        packs={editable ? gallery.map((p) => ({ key: packKey(p), name: p.name })) : []}
      />
      {/* A kiosk has no keyboard to jump between boards with. */}
      {!kiosk && <BoardKeys boards={boardLinks} />}
    </main>
  );

  // What a story opened from a card here goes back to (#1431).
  const page = (
    <StoriesOnBoard href={sitePath} name={name}>
      {main}
    </StoriesOnBoard>
  );

  return (
    <StatusProvider enabled={asksStatus} incidents={incidents} who={who} style={settings.statusStyle.boards}>
      <EditModeProvider isAdmin={editable} initialEditing={editable && edit}>
        {/* Your own changes to the board, which only you see (#642): its
            menus turn Customize on too (#643). */}
        <CustomizeProvider locked={Boolean(viewing)} initial={customize && !kiosk}>
          {kiosk ? (
            // No site bar or bottom bar, no editing (#548).
            <Kiosk exit={exit} wall={wall} nonce={nonce}>
              {page}
            </Kiosk>
          ) : viewing ? (
            // In place of their site bar, whose search, bell and account
            // menu would be the admin's own (#786).
            <ViewAsFrame pub={pub} current={sitePath}>
              {page}
            </ViewAsFrame>
          ) : (
            <>
              {/* Flush with the top edge, above the board's own top gap (#640). */}
              <SiteBar site={pub} current={`board:${board.id}`} here={here} onBoard />
              {/* For what a card has to say past its own edges: a thing taken
                  off a list, to undo (#1438). */}
              <ToastProvider>{page}</ToastProvider>
            </>
          )}
        </CustomizeProvider>
      </EditModeProvider>
    </StatusProvider>
  );
}

// View as (#786) for an account that can open no board, or for a visitor
// when none is open to everyone (#1206): what they'd be told.
function NothingSharedAs({ site }: { site: PublicConfig }) {
  return (
    <ViewAsFrame pub={site} current="/">
      <SitePage width="text">
        <EmptyState
          as="h1"
          title={site.viewer ? "Nothing to show yet" : "A visitor is asked to sign in"}
          action={
            <Link href="/admin/boards" className={buttonClasses("primary", "sm")}>
              Open Boards &amp; widgets
            </Link>
          }
        >
          {site.viewer
            ? "No board is shared with this account, so this is what they see when they sign in. Share a board with them, or with a group they are in."
            : "No board is open to everyone, so someone who isn't signed in gets the sign-in page. Who can open a board is set in Boards & widgets."}
        </EmptyState>
      </SitePage>
    </ViewAsFrame>
  );
}

// A signed-in member who can open no board yet (#423): say so, with the
// site bar for the pages they can reach and their Sign out.
function NothingShared({ site }: { site: PublicConfig }) {
  return (
    <SitePage width="text" bar={<SiteBar site={site} current={null} here="/" />}>
      <EmptyState as="h1" title="Nothing to show yet">
        No board is shared with your account. Ask an admin to share one with you, or with a group you are in.
      </EmptyState>
    </SitePage>
  );
}
