import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactNode } from "react";
import { CARDS_FOR, CARDS_THEIRS, CARD_KINDS, cardId, mark, marksIn, openSite, type CardsFor, type Site, type ViewerKind } from "@/lib/testing/viewers";

// Each card's own audience (#1235), from every page: a card of every kind for
// everyone, for members and for admins, on a board everyone can open, and what
// each page then has of them for each viewer. A card that isn't for someone
// isn't in their page at all, by its id, its section's title or what's on it.
// The routes are app/api/who-gets-what.test.ts's.

const jar = { session: "", path: "/" };
vi.mock("next/headers", () => ({
  cookies: async () => {
    const { SESSION_COOKIE_NAME } = await import("@/lib/auth");
    return { get: (name: string) => (name === SESSION_COOKIE_NAME && jar.session ? { value: jar.session } : undefined) };
  },
  headers: async () => new Headers({ "x-pathname": jar.path }),
}));

vi.mock("next/font/local", () => ({ default: () => ({ className: "", variable: "" }) }));

// What's on a page, as text: every prop of every element on it, those that
// only the server has among them, and what its server components come to. What
// a browser gets is less than this.
async function onPage(node: unknown, seen = new Set<unknown>()): Promise<string> {
  if (node === null || node === undefined || typeof node === "boolean" || typeof node === "symbol") return "";
  if (typeof node === "function") return "";
  if (typeof node !== "object") return String(node);
  if (seen.has(node)) return "";
  seen.add(node);
  if (node instanceof Promise) return onPage(await node, seen);
  if (isValidElement(node)) {
    const type = node.type as unknown;
    if (typeof type === "function" && type.constructor.name === "AsyncFunction") return onPage(await (type as (props: unknown) => Promise<ReactNode>)(node.props), seen);
    return onPage(node.props, seen);
  }
  const of = node instanceof Map ? [...node.entries()].flat() : node instanceof Set || Array.isArray(node) ? [...node] : Object.entries(node).flat();
  return (await Promise.all(of.map((x) => onPage(x, seen)))).join("\n");
}

// Their cards' marks alone: a page's server components are handed more of the
// site's boards and apps than they draw.
const cardMarks = async (page: Promise<ReactNode>) => marksIn(await onPage(await page)).filter((m) => /^zz-\w+-card-/.test(m));
const ended = (page: Promise<unknown>) =>
  page.then(
    () => "a page",
    (e: { digest?: string }) => e.digest ?? String(e)
  );

let site: Site;
let page: Record<"board" | "account" | "calendar" | "reading" | "story" | "viewAs", (props: never) => Promise<ReactNode>>;
let others: Record<string, () => Promise<ReactNode>>;
const SEEN: ViewerKind[] = ["visitor", "member", "group", "held", "admin"];
const query = (searchParams: Record<string, string> = {}) => ({ searchParams: Promise.resolve(searchParams) });

beforeAll(async () => {
  site = await openSite();
  const BoardPage = (await import("@/components/BoardPage")).default;
  const calendar = (await import("./calendar/page")).default;
  const reading = (await import("./reading/page")).default;
  const story = (await import("./reading/[card]/[story]/page")).default;
  const account = (await import("./account/page")).default;
  const viewAs = (await import("./admin/view-as/[account]/[[...path]]/page")).default;
  page = { board: BoardPage, account, calendar, reading, story, viewAs } as unknown as typeof page;
  const at = async (load: () => Promise<{ default: unknown }>) => (await load()).default as (props: unknown) => Promise<ReactNode>;
  const [weather, media, status, help, topic, notifications, notFound, layout, login] = await Promise.all([
    at(() => import("./weather/page")),
    at(() => import("./media/page")),
    at(() => import("./status/page")),
    at(() => import("./help/page")),
    at(() => import("./help/[topic]/page")),
    at(() => import("./notifications/page")),
    at(() => import("./not-found")),
    at(() => import("./layout")),
    at(() => import("./login/page")),
  ]);
  others = {
    "/weather": () => weather(query()),
    "/media": () => media(query()),
    "/status": () => status(query()),
    "/help": () => help(query()),
    "/help/boards": () => topic({ params: Promise.resolve({ topic: "boards" }), ...query() }),
    "/notifications": () => notifications(query()),
    "/login": () => login(query()),
    "a page that isn't there": () => notFound({}),
    "around every page": () => layout({ children: null }),
  };
}, 60_000);
afterAll(() => site.close());

const as = async (viewer: ViewerKind, path = "/") => {
  jar.session = (await site.as(viewer)).session ?? "";
  jar.path = path;
};
const theirs = (viewer: ViewerKind, whats: readonly string[]) => CARDS_THEIRS[viewer].flatMap((w) => whats.map((x) => mark(w, `card-${x}`))).sort();
// Another's, or the address of another's: the server has those of one's own.
const notTheirCards = (viewer: ViewerKind, marks: string[]) => marks.filter((m) => !CARDS_THEIRS[viewer].some((w) => m.startsWith(`zz-${w}-`) || (m.startsWith("zz-secret-") && m.endsWith(`-${w}`))));

// What each card has on it that says whose it is, once its data came.
const ON_BOARD = ["sky", "status", "attention", "calendar", "event", "notes", "note", "feed", "story", "summary", "countdown", "date", "clocks", "clock", "todo", "thing", "stats", "disk", "tile", "sensors", "sensor", "api", "field", "api-value", "embed", "page", "apps", "bookmarks", "section"].map((x) => `has-${x}`);
// The Media page's cards take the page's permission besides, which a visitor
// here hasn't, and something that feeds each.
const kindsFor = (viewer: ViewerKind) =>
  CARD_KINDS.filter((k) => viewer === "admin" || (k === "mediaAdded" ? viewer === "member" || viewer === "group" : k !== "mediaEpisodes" && k !== "mediaFilms")).map((k) => k.toLowerCase());
const idsFor = (viewer: ViewerKind) => theirs(viewer, kindsFor(viewer));
// My board, with every card there is asked for, or none.
const mine = async (id: string, cards: string[] | null) => {
  const { patchAccountPrefs } = await import("@/lib/account-prefs");
  await patchAccountPrefs(id, { "ctrlcenter:dashboard": cards && JSON.stringify({ hiddenApps: [], hiddenGroups: [], mine: cards }) });
};
const ACCOUNTS: Partial<Record<ViewerKind, string>> = { member: "sam", group: "olive", held: "kept", admin: "admin" };
// The id of the story on one's feed card.
const storyOf = async (w: CardsFor) => (await import("@/lib/story")).storyId({ url: `https://example.com/${mark(w, "card-has-story")}`, title: "", publishedAt: null });
const board = (boardId: string | null, more: object = {}) => page.board({ boardId, edit: false, ...more } as never);

describe.each(SEEN)("a card set for some people, as %s (#1235)", { timeout: 30_000 }, (viewer) => {
  it("is on a board with all that's on it for them, and isn't there for anyone else", async () => {
    await as(viewer, "/b/cards");
    const marks = await cardMarks(board("cards"));
    expect(notTheirCards(viewer, marks)).toEqual([]);
    expect(marks).toEqual(expect.arrayContaining([...idsFor(viewer), ...theirs(viewer, ON_BOARD)]));
  });

  // A kiosk shows a visitor's view, whoever is signed in.
  it("is on a wall screen when it's for everyone, by whoever it's opened", async () => {
    await as(viewer, "/b/cards");
    const marks = await cardMarks(board("cards", { kiosk: true }));
    expect(notTheirCards("visitor", marks)).toEqual([]);
    expect(marks).toEqual(expect.arrayContaining([...idsFor("visitor"), ...theirs("visitor", ON_BOARD)]));
    await as(viewer, "/b/wall");
    const ambient = await cardMarks(board("wall", { kiosk: true }));
    expect(notTheirCards("visitor", ambient)).toEqual([]);
    expect(ambient).toEqual(expect.arrayContaining(theirs("visitor", ["event", "note", "story", "date", "clock", "thing", "tile", "sensor", "api-value"].map((x) => `has-${x}`))));
  });

  // A board of nothing else would say there are some.
  it("takes its board along, where there's nothing else on it", async () => {
    const has = (w: CardsFor) => CARDS_THEIRS[viewer].includes(w);
    for (const w of ["members", "admins"] as const) {
      const id = mark(w, "card-has-board");
      await as(viewer, `/b/${id}`);
      if (has(w)) expect(await cardMarks(board(id))).toEqual(expect.arrayContaining([id, `${id}-name`, cardId(w, "notes")]));
      else expect(await ended(board(id))).toMatch(/;404$/);
    }
    await as(viewer, "/b/cards");
    const menu = (await cardMarks(board("cards"))).filter((m) => m.endsWith("-board-name"));
    expect(menu).toEqual(theirs(viewer, ["has-board-name"]).filter((m) => !m.startsWith("zz-everyone")));
  });

  // A wall screen opens on it all the same, to show what's put on it, and
  // gave its name.
  it("isn't told of by a wall screen on that board, nor is the board's name", async () => {
    for (const w of ["members", "admins"] as const) {
      const id = mark(w, "card-has-board");
      await as(viewer, `/b/${id}`);
      const text = await onPage(await board(id, { kiosk: true }));
      expect(text).toContain("Wall screen");
      // Left by a corner, it's a visitor's home, where it was a page not found.
      expect(text).toContain(`\nexit\n${viewer === "visitor" ? "/" : `/b/${id}`}\n`);
      // The id is in the address it was opened by.
      expect(marksIn(text).filter((m) => m.includes(id) && m !== id)).toEqual([]);
      expect(notTheirCards("visitor", marksIn(text).filter((m) => /^zz-\w+-card-/.test(m) && m !== id))).toEqual([]);
    }
  });

  it("is offered for My board, and shown there, to whoever it's for", async () => {
    const id = ACCOUNTS[viewer];
    if (id) await mine(id, CARDS_FOR.flatMap((w) => CARD_KINDS.map((k) => cardId(w, k))));
    await as(viewer, "/mine");
    // Held for its second factor, an account is a visitor there.
    if (!id || viewer === "held") return expect(await ended(board(null, { mine: true }))).toMatch(/;404$/);
    const marks = await cardMarks(board(null, { mine: true }));
    await mine(id, null);
    expect(notTheirCards(viewer, marks)).toEqual([]);
    expect(marks).toEqual(expect.arrayContaining(theirs(viewer, ["notes", "calendar", "integration", "has-note", "has-event", "has-tile"])));
  });

  it("is named on My account to whoever it's for", async () => {
    await as(viewer, "/account");
    const marks = await cardMarks(page.account(query() as never));
    expect(notTheirCards(viewer, marks)).toEqual([]);
    if (viewer !== "visitor") expect(marks).toEqual(expect.arrayContaining(theirs(viewer, ["notes", "has-notes", "has-tile", "has-apps"])));
  });

  it("feeds the calendar and reading pages of whoever it's for", async () => {
    await as(viewer, "/calendar");
    const calendar = await cardMarks(page.calendar(query() as never));
    expect(notTheirCards(viewer, calendar)).toEqual([]);
    expect(calendar).toEqual(expect.arrayContaining(theirs(viewer, ["has-calendar", "has-event", "has-date"])));
    await as(viewer, "/reading");
    const reading = await cardMarks(page.reading(query() as never));
    expect(notTheirCards(viewer, reading)).toEqual([]);
    expect(reading).toEqual(expect.arrayContaining(theirs(viewer, ["has-feed", "has-story", "has-summary"])));
  });

  // By its address (#1430), which a card that isn't theirs hasn't got.
  it("has a page for each of its stories, for whoever it's for", async () => {
    for (const w of CARDS_FOR) {
      const id = await storyOf(w);
      await as(viewer, `/reading/${cardId(w, "feed")}/${id}`);
      const open = () => page.story({ params: Promise.resolve({ card: cardId(w, "feed"), story: id }) } as never);
      if (!CARDS_THEIRS[viewer].includes(w)) {
        expect(await ended(open()), w).toMatch(/;404$/);
        continue;
      }
      const marks = await cardMarks(open());
      expect(notTheirCards(viewer, marks)).toEqual([]);
      expect(marks).toEqual(expect.arrayContaining([mark(w, "card-has-story"), mark(w, "card-has-summary")]));
      // One of another card's isn't in this one's feed, and nothing's said of it.
      const wrong = await cardMarks(page.story({ params: Promise.resolve({ card: cardId(w, "feed"), story: await storyOf(w === "admins" ? "everyone" : "admins") }) } as never));
      expect(notTheirCards(viewer, wrong)).toEqual([]);
      expect(wrong.filter((m) => m.includes("has-story"))).toEqual([]);
    }
  });

  it("isn't on any other page of someone it isn't for", async () => {
    for (const [path, open] of Object.entries(others)) {
      await as(viewer, path);
      const marks = await cardMarks(open()).catch((e: { digest?: string }) => {
        // Sent on, or not theirs to open.
        if (e.digest) return [];
        throw e;
      });
      expect(notTheirCards(viewer, marks), path).toEqual([]);
    }
  });
});

// #786, #1206: what an admin is shown of it is what they'd be sent.
describe.each([["a visitor", "~visitor", "visitor"], ["a member", "sam", "member"]] as const)("a card set for some people, viewed as %s (#1235)", (_, account, viewer) => {
  it.each([
    ["/b/cards", [...ON_BOARD]],
    ["/calendar", ["has-calendar", "has-event", "has-date"]],
    ["/reading", ["has-feed", "has-story", "has-summary"]],
    ["/weather", []],
    ["/status", []],
  ])("is on %s only when it's for them", async (path, whats) => {
    await as("admin", `/admin/view-as/${account}${path}`);
    const marks = await cardMarks(page.viewAs({ params: Promise.resolve({ account, path: path.slice(1).split("/") }) } as never));
    expect(notTheirCards(viewer, marks)).toEqual([]);
    expect(marks).toEqual(expect.arrayContaining(theirs(viewer, whats)));
  });

  it("has a page for a story only when its card is for them", async () => {
    for (const w of CARDS_FOR) {
      const path = ["reading", cardId(w, "feed"), await storyOf(w)];
      await as("admin", `/admin/view-as/${account}/${path.join("/")}`);
      const marks = await cardMarks(page.viewAs({ params: Promise.resolve({ account, path }) } as never));
      const stories = marks.filter((m) => /-has-(story|summary)$/.test(m));
      expect(stories, w).toEqual(CARDS_THEIRS[viewer].includes(w) ? [mark(w, "card-has-story"), mark(w, "card-has-summary")] : []);
    }
  });
});

// #1404: with permissions an admin is trying, the pages are what they'd make
// them, for that admin and at that address alone.
describe("View as with permissions not saved yet (#1404)", () => {
  const change = { everyone: { take: ["counts", "calendarPage"], give: ["mediaPage"] } };
  const look = async (account: string, path: string) => page.viewAs({ params: Promise.resolve({ account, path: path.slice(1).split("/").filter(Boolean) }) } as never);
  // The admin whose they are, signed in once.
  let session: string;
  const text = async (account: string, path: string) => {
    Object.assign(jar, { session, path: `/admin/view-as/${account}${path}` });
    return onPage(await look(account, path));
  };

  beforeAll(async () => {
    const { POST } = await import("./api/permissions/preview/route");
    const { request } = await import("@/lib/testing/routes");
    session = (await site.as("admin")).session!;
    expect((await POST(request("/api/permissions/preview", { method: "POST", session, body: change }))).status).toBe(200);
  });

  it("shows a visitor's pages as they'd be", async () => {
    const had = marksIn(await text("~visitor", "/b/cards"));
    expect(had).toContain(mark("everyone", "card-has-tile"));
    const marks = marksIn(await text("~unsaved-~visitor", "/b/cards"));
    expect(marks).not.toContain(mark("everyone", "card-has-tile"));
    expect(marks).toContain(mark("everyone", "card-has-note"));
    expect(notTheirCards("visitor", marks.filter((m) => /^zz-\w+-card-/.test(m)))).toEqual([]);
    // Which pages are theirs to open.
    const { NotTheirs } = await import("@/components/ViewAsFrame");
    const isOpen = async (account: string, path: string) => ((await look(account, path)) as { type?: unknown }).type !== NotTheirs;
    expect(await Promise.all(["~visitor", "~unsaved-~visitor"].flatMap((a) => ["/calendar", "/media"].map((p) => isOpen(a, p))))).toEqual([true, false, false, true]);
  });

  it("changes no page anyone else is sent", async () => {
    await as("visitor", "/b/cards");
    expect(marksIn(await onPage(await page.board({ boardId: "cards", edit: false } as never)))).toContain(mark("everyone", "card-has-tile"));
    for (const viewer of ["visitor", "member", "held"] as const) {
      await as(viewer, "/admin/view-as/~unsaved-~visitor");
      expect(await ended(look("~unsaved-~visitor", "/")), viewer).toMatch(/^NEXT_REDIRECT/);
    }
    // Nor the same admin's, signed in somewhere else.
    await as("admin", "/admin/view-as/~unsaved-~visitor/b/cards");
    const { NothingToTry } = await import("@/components/ViewAsFrame");
    expect(await look("~unsaved-~visitor", "/b/cards")).toMatchObject({ type: NothingToTry, props: {} });
  });
});
