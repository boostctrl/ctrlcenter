import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import * as YAML from "js-yaml";
import { TEST_ORIGIN, request } from "@/lib/testing/routes";
import { cardId, cardPictureAddress, HOOK_TOKEN, PUSH_TOKEN, VIEWERS, WHOSE, feedPictureAddress, mark, marksIn, notTheirs, openSite, type Site, type ViewerKind, type Whose } from "@/lib/testing/viewers";

// Who gets what, from every route (#1436). lib/api-auth.test.ts holds each
// route to asking who's there; this calls each one as everyone who can ask,
// against a sample site, and holds it to what it answers them, and to
// nothing in the answer that isn't theirs: another's app, a host, an error's
// own words, a credential.
//
// A new route, or a new method of one, fails until it's in ROUTES.

// What leaves by something other than fetch: mail, a picture and a wake packet.
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail: async () => ({}), close: () => {} }) } }));
vi.mock("@/lib/feed-picture", async (actual) => ({
  ...(await actual<typeof import("@/lib/feed-picture")>()),
  feedPicture: vi.fn(async () => ({ bytes: new Uint8Array([1]), type: "image/png" })),
}));
vi.mock("@/lib/wol", async (actual) => ({ ...(await actual<typeof import("@/lib/wol")>()), sendWake: vi.fn(async () => {}) }));

const APP = path.join(__dirname, "..");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

type Ask = { query?: string; body?: unknown; params?: Record<string, string>; headers?: Record<string, string> };
// A viewer who's left out isn't asked for.
type Answers = Partial<Record<ViewerKind, number>>;
type Case = {
  answers: Answers;
  ask?: Ask | ((viewer: ViewerKind) => Ask | Promise<Ask>);
  // The marks in the answer of each viewer who isn't refused, but an
  // admin's, who may have any but a credential: exactly these.
  gets?: Partial<Record<ViewerKind, string[]>>;
  // An admin's to be shown, once they've confirmed it's them.
  shows?: string[];
};

// Admins alone. A token that only reads is refused unless it's said.
const admins = (admin: number, ask?: Case["ask"], more: Answers = {}, shows?: string[]): Case => ({
  answers: { visitor: 401, member: 401, group: 401, held: 401, token: 401, admin, ...more },
  ask,
  shows,
});
// Anyone signed in, about themselves. One held for its second factor too,
// where its account page needs it (lib/two-factor-gate.ts).
const own = (status: number, ask?: Case["ask"], more: Answers = {}, gets?: Case["gets"]): Case => ({
  answers: { visitor: 401, member: status, group: status, held: status, token: 401, admin: status, ...more },
  ask,
  gets,
});
// Whoever asks, signed in or not.
const anyone = (status: number, ask?: Case["ask"], more: Answers = {}, gets?: Case["gets"]): Case => ({
  answers: { visitor: status, member: status, group: status, held: status, token: status, admin: status, ...more },
  ask,
  gets,
});

const OTHER = mark("admins", "account");
const id = (id: string) => ({ params: { id } });
const container = "a".repeat(64);
// The marks of what each viewer has one of: its own, and those of whoever
// has less.
const eachs = (what: string | string[], also: string[] = []): Case["gets"] => {
  const of = (whose: Whose[]) => [...whose.flatMap((w) => [what].flat().map((x) => mark(w, x))), ...also].sort();
  return { visitor: of(["everyone"]), member: of(["everyone", "members"]), group: of(["everyone", "members", "ops"]), held: of(["everyone"]) };
};

// What only some may have, asked for by one of them.
let poster = "";
let invite: () => Promise<string>;
let picture: (address: string) => string;

// The config as it was, with other keys in it, among its dated copies.
async function copy(): Promise<string> {
  const name = "2026-12-01T09-00-00-000Z.before-save.yaml";
  const folder = path.join(path.dirname(process.env.CONFIG_PATH!), "config-copies");
  const then = YAML.load(await site.text()) as { integrations: object[] };
  then.integrations = then.integrations.map((i) => ({ ...i, apiKey: mark("secret", "key-then") }));
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, name), YAML.dump(then));
  return name;
}

const ROUTES: Record<string, Case> = {
  // An account's own.
  "GET /api/account": own(200),
  "PATCH /api/account": own(200, { body: { name: "A new name" } }),
  "GET /api/account/notifications": own(200),
  "PATCH /api/account/notifications": own(200, { body: { apps: WHOSE.map((w) => mark(w, "app")) } }, { held: undefined }, eachs("app")),
  "GET /api/account/prefs": own(200),
  "PUT /api/account/prefs": own(200, { body: { values: {} } }),
  "PATCH /api/account/prefs": own(200, { body: { values: {} } }),
  "POST /api/account/welcome": own(200),
  "POST /api/2fa/activate": own(400, { body: { code: "000000" } }),
  "POST /api/2fa/disable": own(200, { body: { code: "000000" } }),
  "POST /api/2fa/recovery-codes": own(409),
  "POST /api/2fa/setup": own(200),
  "GET /api/passkeys": own(200),
  "POST /api/passkeys": own(400, { body: {} }),
  "POST /api/passkeys/options": own(200),
  "DELETE /api/passkeys/[id]": own(404, id("none")),
  "POST /api/password": own(403, { body: { current: "not it", next: "a-new-password-of-mine" } }),
  "POST /api/provider-link": own(200, undefined, { held: 401 }),
  "DELETE /api/provider-link": own(204, undefined, { held: 401 }),
  "POST /api/reauth": own(401, { body: { password: "not it" } }),
  "POST /api/reauth/passkey": own(400, { body: {} }),
  "POST /api/reauth/passkey/options": own(409),
  "GET /api/sessions": own(200),
  "DELETE /api/sessions/[id]": own(200, id("none")),
  "POST /api/sessions/others": own(200),
  // Everyone's sessions, and how long they last, are the admins'.
  "PATCH /api/sessions": admins(200, { body: { idleHours: 12 } }),
  "GET /api/tokens": own(200, undefined, { held: 401 }),
  "POST /api/tokens": own(403, { body: { name: "Mine" } }, { held: 401, admin: 201 }),
  "DELETE /api/tokens/[id]": own(404, id("none"), { held: 401 }),

  // Signing in and out.
  "POST /api/login": anyone(401, { body: { password: "not it" } }),
  "POST /api/logout": anyone(200),
  "POST /api/auth/code": anyone(401, { body: { totp: "000000" } }),
  "GET /api/auth/forward": anyone(303),
  "GET /api/auth/oidc/start": anyone(303),
  "GET /api/auth/oidc/callback": anyone(303),
  "POST /api/auth/passkey": anyone(400, { body: {} }),
  "POST /api/auth/passkey/options": anyone(200),
  "GET /api/auth/providers": anyone(200),
  "POST /api/invites/[token]": anyone(200, async () => ({ params: { token: await invite() }, body: { password: "a-new-password-of-mine" } })),

  // What's there for whoever it's for.
  "GET /api/health": anyone(200),
  "GET /api/status": anyone(200, undefined, {}, eachs("app", [mark("everyone", "alone")])),
  "GET /api/status/history": anyone(200, undefined, {}, eachs("app", [mark("everyone", "alone")])),
  "GET /api/status/history/[id]": anyone(200, id(mark("ops", "app")), { visitor: 404, member: 404, held: 404 }, { group: [mark("ops", "app"), mark("ops", "outage")] }),
  "GET /api/status/uptime": anyone(200, undefined, {}, eachs("app", [mark("everyone", "alone")])),
  "GET /api/status/badge/[id]": anyone(200, id(`${mark("members", "app")}.svg`), { visitor: 404, held: 404 }, { member: [mark("members", "app-name")], group: [mark("members", "app-name")] }),
  "GET /api/feed/picture": anyone(200, () => ({ query: `?feed=${mark("ops", "feed")}&p=${picture(feedPictureAddress("ops"))}` }), { visitor: 404, member: 404, held: 404, token: 404 }),
  "GET /api/media/poster/[token]": anyone(200, () => ({ params: { token: poster } }), { visitor: 404, held: 404, token: 404 }),
  // A list card set for members: who may tick what's on it.
  "PATCH /api/todo/[id]": own(200, { ...id(cardId("members", "todo")), body: { do: "tick", id: "a", done: true } }, { held: 401 }, { member: [mark("members", "card-has-thing")], group: [mark("members", "card-has-thing")] }),
  // The page an embed card frames, of one set for members. No API token
  // reads it (lib/token-routes.ts): it's for a browser.
  "GET /api/embed/[id]": anyone(200, id(cardId("members", "embed")), { visitor: 404, held: 404, token: 404 }, { member: [mark("members", "card-has-embed"), mark("members", "card-has-page")], group: [mark("members", "card-has-embed"), mark("members", "card-has-page")] }),
  "GET /status/feed.xml": anyone(200, undefined, {}, eachs(["app", "app-name", "outage"], [mark("everyone", "announcement"), mark("everyone", "alone"), mark("everyone", "alone-name")])),
  "GET /api/icons/[name]": anyone(404, { params: { name: "none.png" } }),
  "GET /api/icons/cdn/[slug]": anyone(404, { params: { slug: "none" } }),
  "GET /api/icons/metadata": anyone(200),
  // The admin's picker's list, which can't be had here.
  "GET /api/icons/names": admins(502),
  "GET /api/fonts/[id]": anyone(404, id("uploadnone")),

  // By a token of their own, in the address.
  "POST /api/hooks/[service]": anyone(200, { params: { service: "sonarr" }, query: `?token=${HOOK_TOKEN}`, body: { eventType: "Unknown" } }),
  "GET /api/push/[token]": anyone(200, { params: { token: PUSH_TOKEN } }),
  "POST /api/push/[token]": anyone(200, { params: { token: PUSH_TOKEN } }),
  "GET /api/mcp": anyone(405),
  "DELETE /api/mcp": anyone(405),
  "POST /api/mcp": { answers: { visitor: 401, member: 401, group: 401, held: 401, token: 200, admin: 401 }, ask: { body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "app_status", arguments: {} } } } },

  // The admins'.
  "GET /api/accounts": admins(200),
  "POST /api/accounts": admins(201, { body: { id: "new", invite: true } }),
  "PATCH /api/accounts/[id]": admins(200, { ...id(OTHER), body: { name: "Renamed" } }),
  "DELETE /api/accounts/[id]": admins(204, id(OTHER)),
  "POST /api/accounts/[id]/invite": admins(201, id(OTHER)),
  "DELETE /api/accounts/[id]/invite": admins(204, id(OTHER)),
  "DELETE /api/accounts/[id]/passkeys/[passkeyId]": admins(404, { params: { id: OTHER, passkeyId: "none" } }),
  "POST /api/accounts/[id]/password": admins(200, { ...id(OTHER), body: { password: "a-new-password-of-theirs" } }),
  "DELETE /api/accounts/[id]/provider": admins(204, id(OTHER)),
  "POST /api/accounts/[id]/sessions/end": admins(200, id(OTHER)),
  "DELETE /api/accounts/[id]/totp": admins(200, id(OTHER)),
  "POST /api/account-groups": admins(201, { body: { id: "crew" } }),
  "PATCH /api/account-groups/[id]": admins(200, { ...id("ops"), body: { id: "crew" } }),
  "DELETE /api/account-groups/[id]": admins(204, id("ops")),
  "PATCH /api/permissions": admins(200, { body: { everyone: { give: ["health"] } } }),
  "GET /api/permissions/preview": admins(200),
  "DELETE /api/permissions/preview": admins(200),
  "POST /api/permissions/preview": admins(200, { body: { everyone: { give: ["health"] } } }),
  "GET /api/sign-in": admins(200, { query: "?check=1" }),
  "PUT /api/sign-in": admins(200, { body: { forwardAuth: { enabled: false, userHeader: "Remote-User", groupsHeader: "", proxies: [], createAccounts: false, enforcesTwoFactor: false, logoutUrl: "" } } }),
  "GET /api/security": admins(200),
  "GET /api/security/credentials": admins(200),
  "POST /api/security/credentials": admins(200, { body: { action: "encrypt" } }),
  "GET /api/security/events": admins(200),
  "POST /api/security/old-copies": admins(404, { body: { file: "none.yaml" } }),
  "GET /api/hooks/token": admins(200, { query: "?service=sonarr" }, {}, [HOOK_TOKEN]),
  "GET /api/alerts/deliveries": admins(200),
  "POST /api/alerts/test": admins(200, { body: { channel: "chat" } }),
  "GET /api/apps": admins(200, undefined, { token: 200 }),
  "POST /api/apps": admins(201, { body: { name: "New", url: "https://example.com" } }),
  "PATCH /api/apps": admins(200, { body: { ids: [mark("ops", "app")] } }),
  "PUT /api/apps/[id]": admins(200, { ...id(mark("ops", "app")), body: { name: "Renamed" } }),
  "DELETE /api/apps/[id]": admins(200, id(mark("ops", "app"))),
  "PATCH /api/apps/bulk": admins(200, { body: { ids: [mark("ops", "app")], private: false } }),
  "DELETE /api/apps/bulk": admins(200, { body: { ids: [mark("ops", "app")] } }),
  "GET /api/apps/pushes": admins(200),
  "POST /api/apps/restore": admins(200, { body: { item: { id: "back", name: "Back", url: "https://example.com" }, index: 0 } }),
  "GET /api/bookmarks": admins(200, undefined, { token: 200 }),
  "POST /api/bookmarks": admins(201, { body: { groupName: "New", name: "New", url: "https://example.com" } }),
  "PATCH /api/bookmarks": admins(200, { body: { ids: [mark("ops", "link")] } }),
  "PUT /api/bookmarks/[id]": admins(200, { ...id(mark("ops", "link")), body: { name: "Renamed" } }),
  "DELETE /api/bookmarks/[id]": admins(200, id(mark("ops", "link"))),
  "PATCH /api/bookmarks/bulk": admins(200, { body: { ids: [mark("ops", "link")], private: false } }),
  "DELETE /api/bookmarks/bulk": admins(200, { body: { ids: [mark("ops", "link")] } }),
  "POST /api/bookmarks/restore": admins(200, { body: { item: { id: "back", name: "Back", url: "https://example.com" }, index: 0 } }),
  "GET /api/groups": admins(200),
  "PUT /api/groups": admins(200, { body: WHOSE.map((w) => ({ id: mark(w, "items"), name: mark(w, "items-name") })) }),
  "PUT /api/boards": admins(200, { body: { upsert: [], remove: [mark("ops", "board")] } }),
  "POST /api/boards": admins(201, { body: { name: "New" } }),
  "DELETE /api/boards/[id]": admins(200, id(mark("ops", "board"))),
  "PUT /api/boards/[id]/layout": admins(200, { ...id(mark("ops", "board")), body: { sections: [] } }),
  "PUT /api/widgets": admins(200, { body: { remove: [mark("ops", "notes")] } }),
  "POST /api/widgets": admins(201, { body: { type: "notes" } }),
  "GET /api/widgets/[id]": admins(200, id(mark("ops", "feed"))),
  "PUT /api/widgets/[id]": admins(200, { ...id(mark("ops", "notes")), body: { id: mark("ops", "notes"), type: "notes", title: "Renamed", content: "" } }),
  "DELETE /api/widgets/[id]": admins(204, id(mark("ops", "notes"))),
  "POST /api/widgets/restore": admins(404, { body: { undo: "none" } }),
  "POST /api/widgets/test": admins(200, { body: { widget: { id: "new", type: "api", url: "http://zz-secret-api.test/" } } }),
  "POST /api/calendar": admins(422, { body: { url: "http://zz-secret-calendar.test/a.ics" } }),
  "POST /api/calendar/test": admins(200, { body: { url: "http://zz-secret-calendar.test/a.ics" } }),
  "GET /api/feed/health": admins(200),
  "POST /api/feed/test": admins(200, { body: { url: "http://zz-secret-news.test/a.xml" } }),
  "GET /api/config": admins(200),
  // A dated copy (#1413): what going back to it changes, by name.
  "GET /api/config/copies": admins(200, async () => (await copy(), {})),
  "GET /api/config/copies/[name]": admins(200, async () => ({ params: { name: await copy() } })),
  "POST /api/config/copies/[name]": admins(409, async () => ({ params: { name: await copy() }, body: { seen: "something else" } })),
  "POST /api/config/import": admins(200, { body: { files: [{ name: "services.yaml", text: "- Lab:\n    - Router:\n        href: http://zz-secret-router.test" }] } }),
  "POST /api/config/import/preview": admins(200, { body: { files: [{ name: "services.yaml", text: "- Lab:\n    - Router:\n        href: http://zz-secret-router.test" }] } }),
  "POST /api/config/restore": admins(400, { body: { schemaVersion: 99 } }),
  "POST /api/config/restore/preview": admins(200, { body: { settings: {} } }),
  "GET /api/settings": admins(200),
  "PUT /api/settings": admins(200, { body: { title: "Renamed" } }),
  "POST /api/setup/icons": admins(200, { body: { names: ["Plex"] } }),
  "DELETE /api/upgrade-notice": admins(200),
  "GET /api/themes": admins(200),
  "PUT /api/themes": admins(200, { body: [] }),
  "GET /api/fonts": admins(200),
  "POST /api/fonts": admins(400),
  "PATCH /api/fonts/[id]": admins(404, { ...id("uploadnone"), body: { name: "New" } }),
  "DELETE /api/fonts/[id]": admins(404, id("uploadnone")),
  "GET /api/icons": admins(200),
  "POST /api/icons": admins(400),
  "DELETE /api/icons": admins(404, { query: "?name=none.png" }),
  "POST /api/wallpapers": admins(400),
  "GET /api/overview": admins(200),
  "PUT /api/integrations": admins(200, { body: { remove: ["sonarr"] } }),
  "GET /api/integrations/entities": admins(404, { query: "?integration=none" }),
  "GET /api/media/libraries": admins(200, { query: "?integration=plex" }),
  "GET /api/monitor": admins(200, undefined, { token: 200 }),
  "GET /api/monitor/[id]": admins(200, id("sonarr"), { token: 200 }),
  "GET /api/monitor/[id]/history": admins(200, id("sonarr"), { token: 200 }),
  "GET /api/monitor/[id]/figures": admins(404, id("none"), { token: undefined }),
  "GET /api/monitor/[id]/logs": admins(409, { ...id("none"), query: `?container=${container}` }),
  "POST /api/monitor/action": admins(200, { body: { integration: "portainer", service: "portainer", action: "start", endpoint: 1, container } }),
  "POST /api/monitor/button": admins(200, { body: { id: "lights" } }),
  "POST /api/monitor/wake": admins(200, { body: { app: mark("ops", "app") } }),
  "GET /api/monitor/portainer/containers": admins(200, { query: "?integration=portainer&endpoint=1" }),
  "GET /api/monitor/portainer/figures": admins(200, { query: "?integration=portainer&endpoint=1" }, { token: undefined }),
  "GET /api/monitor/portainer/logs": admins(200, { query: `?integration=portainer&endpoint=1&container=${container}` }),
  "GET /api/monitor/seerr/choices": admins(409, { query: "?integration=none&request=1" }),
  "GET /api/monitor/discovery": admins(200),
  "POST /api/monitor/discovery": admins(200, { body: { key: "docker:x", ignored: true } }),
  "GET /api/monitor/jellyfin/image": admins(409, { query: "?integration=none" }),
  "GET /api/monitor/plex/image": admins(400, { query: "?integration=plex&path=none" }),
  "GET /api/monitor/palette": admins(200),
  "GET /api/monitor/palette/request": admins(200, { query: "?q=dune" }),
  "POST /api/monitor/test": admins(200, { body: { service: "sonarr", url: "http://zz-secret-new.test", apiKey: "x" } }),
  "PUT /api/status/history/[id]/note": admins(404, { ...id(mark("ops", "app")), body: { start: 1, note: "What it was" } }),
};

// A card's own audience (#1235), where a route goes by a card: the ones on a
// board everyone can open, each for some of them.
const cardPicture = (whose: "everyone" | "members" | "admins") => () => ({ query: `?feed=${cardId(whose, "feed")}&p=${picture(cardPictureAddress(whose))}` });
const CARDS: [string, Case][] = [
  ["GET /api/feed/picture", anyone(200, cardPicture("everyone"), { token: 200 })],
  ["GET /api/feed/picture", anyone(200, cardPicture("members"), { visitor: 404, held: 404, token: 404 })],
  ["GET /api/feed/picture", anyone(404, cardPicture("admins"), { admin: 200 })],
];

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
const handlers = new Map<string, Handler>();

async function routeFiles(dir: string): Promise<string[]> {
  const found = await Promise.all(
    (await fs.readdir(dir, { withFileTypes: true })).map(async (e) => (e.isDirectory() ? routeFiles(path.join(dir, e.name)) : e.name === "route.ts" ? [path.join(dir, e.name)] : []))
  );
  return found.flat();
}

let site: Site;
beforeAll(async () => {
  site = await openSite();
  for (const file of await routeFiles(APP)) {
    const at = `/${path.relative(APP, path.dirname(file)).split(path.sep).join("/")}`;
    const route = (await import(/* @vite-ignore */ file)) as Record<string, Handler>;
    for (const method of METHODS) if (route[method]) handlers.set(`${method} ${at}`, route[method]);
  }

  const { readConfigInternal } = await import("@/lib/config");
  const config = await readConfigInternal();
  // The apps' checks as the poller leaves them: each down, for a reason that
  // names a host, after an outage with a note.
  const { publishChecks } = await import("@/lib/status-latest");
  const { checkSignature } = await import("@/lib/status-check");
  const { recordResults, setOutageNote, loadHistory } = await import("@/lib/status-history/store");
  await loadHistory();
  const now = Date.now();
  const read = (up: boolean) => config.apps.map((a) => ({ id: a.id, up, status: up ? 200 : null, ms: 40, ...(up ? {} : { reason: mark("secret", "reason") }) }));
  recordResults(read(false), now - 90 * 60_000);
  recordResults(read(true), now - 60 * 60_000);
  for (const w of WHOSE) setOutageNote(mark(w, "app"), now - 90 * 60_000, mark(w, "outage"));
  recordResults(read(false), now - 60_000);
  publishChecks(config.apps.map((a, i) => ({ result: read(false)[i], at: now - 60_000, signature: checkSignature(a) })), config.apps.map((a) => a.id));

  const { readMediaPage } = await import("@/lib/media");
  poster = (await readMediaPage(config.settings.media, config.integrations)).recent.cards[0].poster!.split("/").pop()!;
  const { pictureId } = await import("@/lib/feed-picture");
  picture = pictureId;
  const { createInvite } = await import("@/lib/invites");
  invite = async () => (await createInvite(OTHER, "invite", "admin")).token;
}, 60_000);
afterAll(() => site.close());

async function call(route: string, viewer: ViewerKind, { ask }: Case) {
  const [method, at] = route.split(" ");
  const { query = "", body, params = {}, headers } = (typeof ask === "function" ? await ask(viewer) : ask) ?? {};
  const signedIn = await site.as(viewer);
  const to = at.replace(/\[(\w+)\]/g, (_, name: string) => encodeURIComponent(params[name]));
  const res = await handlers.get(route)!(
    request(`${to}${query}`, { method, body, session: signedIn.session, headers: { ...headers, ...signedIn.headers, "x-forwarded-for": address(), origin: TEST_ORIGIN } }),
    { params: Promise.resolve(params) }
  );
  // Its headers go with it: an address to go to, a file's name.
  return { status: res.status, marks: marksIn(`${await res.text()}\n${[...res.headers].map(([k, v]) => `${k}: ${v}`).join("\n")}`) };
}
const inWords = (answers: Answers) => VIEWERS.map((v) => `${v} ${answers[v]}`);
// Attempts are counted by address, so each call has its own.
let asked = 0;
const address = () => `10.${(asked >> 16) & 255}.${(asked >> 8) & 255}.${asked++ & 255}`;

// Each asks its route as six people, which a busy machine takes a while over.
describe("who gets what, from every route (#1436)", { timeout: 30_000 }, () => {
  it("says so for each of them", () => {
    expect([...handlers.keys()].filter((r) => !ROUTES[r]), "A route without expectations: say in ROUTES what each viewer gets from it").toEqual([]);
    expect(Object.keys(ROUTES).filter((r) => !handlers.has(r))).toEqual([]);
  });

  it.each([...Object.entries(ROUTES), ...CARDS])("%s", async (route, expected) => {
    await site.reset();
    const answers: Answers = {};
    for (const viewer of VIEWERS.filter((v) => expected.answers[v])) {
      const before = await site.text();
      const { status, marks } = await call(route, viewer, expected);
      answers[viewer] = status;
      const refused = status >= 400;
      if (viewer === "admin" || viewer === "token") {
        expect(notTheirs(viewer, marks).filter((m) => !expected.shows?.includes(m)), `what ${viewer} got that nobody should`).toEqual([]);
        continue;
      }
      expect(marks, `what ${viewer} got from ${route}`).toEqual(refused ? [] : (expected.gets?.[viewer] ?? []));
      expect(notTheirs(viewer, marks), `what ${viewer} got that isn't theirs`).toEqual([]);
      if (status === 401) expect(await site.text(), `${viewer} was refused, and changed the config`).toBe(before);
    }
    expect(inWords(answers)).toEqual(inWords(expected.answers));
  });
});
