import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import Dashboard from "@/components/Dashboard";
import BoardKeys from "@/components/BoardKeys";
import { StatusProvider } from "@/components/StatusProvider";
import { EditModeProvider } from "@/components/EditMode";
import { resolveLayout, smallScreenTopGap } from "@/lib/layout";
import { readConfigAs, readPublicConfig, type PublicConfig } from "@/lib/api-auth";
import { emptyNote } from "@/lib/visibility";
import { homeBoard, navPages, pickBoard } from "@/lib/nav";
import { dashboardOf } from "@/lib/account-prefs";
import { MY_BOARD_HREF, MY_BOARD_ID, MY_BOARD_NAME, myBoardChoices, myBoardSections } from "@/lib/my-board";
import { boardLayoutSchema, boardName, monitoredApps, type Board } from "@/lib/schema";
import { loadHomeData } from "@/lib/widgets/load";
import { loadAmbient } from "@/lib/widgets/ambient-load";
import { rowsFor } from "@/lib/board-rows";
import { boardDefaultTheme } from "@/lib/board-theme";
import { packKey, resolveThemeGallery } from "@/lib/theme";
import BoardTheme from "@/components/BoardTheme";
import SiteBar from "@/components/site-bar/SiteBar";
import { CustomizeProvider } from "@/components/Customize";
import Kiosk from "@/components/Kiosk";
import Ambient from "@/components/Ambient";
import SetupDone from "@/components/SetupDone";
import Link from "next/link";
import { buttonClasses } from "@/lib/buttons";
import { setupWaiting } from "@/lib/setup";
import { viewAsHref } from "@/lib/what-they-see";
import ViewAsFrame, { NotTheirs } from "@/components/ViewAsFrame";

// One board, server-rendered (#298): the home page (`boardId` null, the first
// board this visitor can open) or /b/<id>. A private board is a 404 for
// anyone but the admin, the same answer as a board that doesn't exist, and
// a visitor who can open no board at all is sent to sign in. With `mine`,
// a member's My board (#643) at /mine, a 404 for anyone without one.
export default async function BoardPage({
  boardId,
  edit,
  mine = false,
  kiosk = false,
  setupDone = false,
  viewAs,
}: {
  boardId: string | null;
  // ?edit=1, the deep link from Admin → Boards & widgets (admins only).
  edit: boolean;
  mine?: boolean;
  // ?kiosk (#548): the board on a wall tablet, as a visitor sees it, with
  // no page chrome; on a board set to ambient, its ambient view (#649).
  kiosk?: boolean;
  // ?setup=done: the admin, just through setup, lands here (#687).
  setupDone?: boolean;
  // View as (#786): the board as this member account sees it, for the
  // signed-in admin, read-only: their boards, apps and bookmarks, without
  // their own preferences (start board, My board, pins, what they hid).
  viewAs?: string;
}) {
  // The page's script nonce, for the grid's first layout (#957).
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // readPublicConfig already dropped private apps/bookmarks for guests, and
  // everything derived from the lists (search matches, per-app bangs, group
  // headings) follows from the filtered arrays for free. `isAdmin` also
  // unlocks the layout-editor UI (saves go through the gated API).
  const pub = viewAs !== undefined ? await readConfigAs(viewAs) : await readPublicConfig(undefined, { visitor: kiosk });
  if (!pub) notFound();
  const { config, isAdmin, viewer } = pub;
  const viewing = viewAs !== undefined && viewer ? viewer.account : null;
  const { settings, apps, bookmarks } = config;

  // A member's own dashboard (#643): their start board opens at `/` in
  // place of the first, and My board is theirs alone.
  const dashboard = viewing ? null : await dashboardOf(viewer);
  const start = dashboard?.start ?? null;
  let board: Board;
  if (mine) {
    if (!dashboard?.mine) notFound();
    const choices = myBoardChoices(config, viewer, apps, isAdmin);
    board = {
      id: MY_BOARD_ID,
      name: MY_BOARD_NAME,
      visibility: "private",
      layout: boardLayoutSchema.parse({ sections: myBoardSections(config.widgets, dashboard.mine, choices) }),
    };
  } else {
    const pick = pickBoard(config.boards, boardId, viewer, start);
    if (pick.kind === "signIn") redirect("/login");
    if (pick.kind === "nothing") return viewing ? <NothingSharedAs site={pub} /> : <NothingShared site={pub} />;
    if (pick.kind === "notFound") {
      if (viewing) return <NotTheirs pub={pub} current={`/b/${boardId}`} />;
      notFound();
    }
    if (pick.kind === "home") redirect(viewing ? viewAsHref(viewing.id) : kiosk ? "/?kiosk" : edit && isAdmin ? "/?edit=1" : "/");
    board = pick.board;
  }

  const statusEnabled = settings.statusChecks && monitoredApps(apps).length > 0;
  // The incident announcements, for the status summaries to name one in
  // force (#767).
  const incidents = settings.statusAnnouncements.filter((a) => a.kind === "incident");
  // Resolved before the widget data loads: a loader can skip work for a widget
  // that's hidden (system stats on a guest render). A guest gets only what's
  // on show: the hidden rows, and the instances behind them (a notes card
  // placed only on a private board, say), never reach the page.
  const resolved = resolveLayout(board.layout.sections, config.widgets);
  // The rows with something for this viewer (lib/board-rows.ts): a member
  // gets the "Private Applications" widget when an app is shared with them
  // (#451), a guest never does. My board is never edited, so it has only
  // its rows on show, even for an admin.
  const rows = rowsFor(resolved, config.widgets, apps, isAdmin);
  const widgets = mine ? rows.filter((w) => !w.hidden) : rows;
  const onShow = new Set(widgets.map((w) => w.id));
  const editable = isAdmin && !mine && !kiosk;
  const waiting = isAdmin ? setupWaiting(config) : null;
  const nav = navPages(config, viewer, start, Boolean(dashboard?.mine));
  // The site's address of this board; under View as, at its own (#948).
  const sitePath = mine ? MY_BOARD_HREF : board.id === homeBoard(config.boards, viewer, start)?.id ? "/" : `/b/${board.id}`;
  const here = viewing ? viewAsHref(viewing.id, sitePath) : sitePath;
  // Their boards, at View as's addresses, so moving between them stays there.
  const boardLinks = viewing ? nav.boards.map((b) => ({ ...b, href: viewAsHref(viewing.id, b.href) })) : nav.boards;
  // The greeting is the page's heading; a board without one still names
  // itself to screen readers.
  const hasGreeting = widgets.some((w) => w.type === "greeting" && !w.hidden);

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
  if (kiosk && !mine && board.kiosk === "ambient") {
    const ambient = await loadAmbient({ settings, widgets, instances: config.widgets.filter((w) => onShow.has(w.id)), apps, statusEnabled, now });
    return (
      // Polled only for the ring, and for its favorites to say which is down
      // (#892): a board with neither asks for none.
      <StatusProvider enabled={ambient.status || ambient.appStatus === true} incidents={incidents}>
        {/* What hadn't answered by its deadline is asked for again soon (#883). */}
        <Kiosk exit={here} waiting={ambient.late ? ambient.now : undefined}>
          <main id="main-content" tabIndex={-1}>
            <h1 className="sr-only">{boardName(board)}</h1>
            <BoardTheme theme={boardTheme} />
            <Ambient data={ambient} apps={apps} />
          </main>
        </Kiosk>
      </StatusProvider>
    );
  }

  const data = await loadHomeData({
    settings,
    instances: editable ? config.widgets : config.widgets.filter((w) => onShow.has(w.id)),
    apps,
    bookmarks,
    groups: config.groups,
    widgets,
    isAdmin,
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
      className="mx-auto flex min-h-screen w-full max-w-8xl flex-col gap-12 px-6 pt-[var(--top-gap)] pb-24 sm:px-10 lg:pt-[var(--top-gap-lg)]"
    >
      {!hasGreeting && <h1 className="sr-only">{boardName(board)}</h1>}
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
        here={here}
        boardId={board.id}
        isHome={!mine && board.id === config.boards[0].id}
        ownHome={!viewing && here === "/"}
        boardName={boardName(board)}
        widgets={widgets}
        scale={scale}
        gap={gap}
        topGap={topGap}
        data={data}
        // The editor's board menu (#303); only the admin edits.
        boards={editable ? config.boards.map(({ id, name, visibility, theme }) => ({ id, name, visibility, theme })) : []}
        packs={editable ? gallery.map((p) => ({ key: packKey(p), name: p.name })) : []}
      />
      {/* A kiosk has no keyboard to jump between boards with. */}
      {!kiosk && <BoardKeys boards={boardLinks} />}
    </main>
  );

  return (
    <StatusProvider enabled={statusEnabled} incidents={incidents} isAdmin={isAdmin}>
      <EditModeProvider isAdmin={editable} initialEditing={editable && edit}>
        {/* Your own changes to the board, which only you see (#642): its
            menus turn Customize on too (#643). */}
        <CustomizeProvider locked={Boolean(viewing)}>
          {kiosk ? (
            // No site bar or bottom bar, no editing (#548).
            <Kiosk exit={here}>{main}</Kiosk>
          ) : viewing ? (
            // In place of their site bar, whose search, bell and account
            // menu would be the admin's own (#786).
            <ViewAsFrame pub={pub} current={sitePath}>
              {main}
            </ViewAsFrame>
          ) : (
            <>
              {/* Flush with the top edge, above the board's own top gap (#640). */}
              <SiteBar site={pub} current={`board:${board.id}`} here={here} onBoard />
              {main}
            </>
          )}
        </CustomizeProvider>
      </EditModeProvider>
    </StatusProvider>
  );
}

// View as (#786) for an account that can open no board: what they'd be told.
function NothingSharedAs({ site }: { site: PublicConfig }) {
  return (
    <ViewAsFrame pub={site} current="/">
      <main id="main-content" tabIndex={-1} className="flex min-h-screen flex-col items-center justify-center gap-6 px-6">
        <div role="status" className="glass-card flex w-full max-w-sm flex-col gap-3 p-8">
          <h1 className="text-2xl font-bold">Nothing to show yet</h1>
          <p className="text-sm text-ink-80">
            No board is shared with this account, so this is what they see when they sign in. Share a board with them, or with a group they are in, from Boards &amp; widgets.
          </p>
        </div>
      </main>
    </ViewAsFrame>
  );
}

// A signed-in member who can open no board yet (#423): say so, with the
// site bar for the pages they can reach and their Sign out.
function NothingShared({ site }: { site: PublicConfig }) {
  return (
    <>
      <SiteBar site={site} current={null} here="/" />
      <main id="main-content" tabIndex={-1} className="flex min-h-screen flex-col items-center justify-center gap-6 px-6">
        <div role="status" className="glass-card flex w-full max-w-sm flex-col gap-3 p-8">
          <h1 className="text-2xl font-bold">Nothing to show yet</h1>
          <p className="text-sm text-ink-80">
            No board is shared with your account. Ask an admin to share one with you, or with a group you are in.
          </p>
        </div>
      </main>
    </>
  );
}
