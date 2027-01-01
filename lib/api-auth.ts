import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isHttps, sessionTokenFrom, verifySession, type LiveSession } from "./auth";
import { findAccount, isAdminAccount, sessionNeedsTwoFactor } from "./accounts";
import { touchToken, verifyToken, type TokenScope } from "./api-tokens";
import { bearerOf, tokenAllowed } from "./token-routes";
import { clientIp, clientKey, rateLimit, refundRateLimit } from "./rate-limit";
import { eventMeta, recordSecurityEvent } from "./security-events";
import { notifySecurityEvent } from "./security-alerts";
import type { SessionRecord } from "./sessions";
import { tooMany } from "./too-many";
import { allowedBeforeTwoFactor } from "./two-factor-gate";
import { adminsOnly } from "./visibility";
import { announcementsFor } from "./status-announcements";
import { theirsOf } from "./theirs";
import { VISITOR_ID, readPlace } from "./what-they-see";
import { accessOf, signedInAccess, type Access } from "./permissions";
import { previewOf, withChange } from "./permissions-preview";
import type { MediaCardAudiences } from "./media-access";
import { emptiedFor } from "./board-rows";
import { boardApps } from "./schema/apps-bookmarks";
import { watchSessionAddress } from "./session-watch";
import { readConfigInternal, stripAuth, stripSecrets } from "./config";
import type { AuthConfig, Config } from "./schema";

// Who is asking (#423): the live session and its account, and whether that
// account may act as an admin. The one resolver behind every admin check
// below, so a request is judged the same way everywhere.
// A request made with a personal API token (#538) carries no session: it
// gets a stand-in record and says which token, with what scope.
export type Viewer = LiveSession & { isAdmin: boolean; token?: { id: string; scope: TokenScope } };

const authOf = async (auth?: AuthConfig) => auth ?? (await readConfigInternal()).auth;

// The viewer behind a route-handler request, or null when it carries no
// live session. Mirrors the proxy's verification (a token signed against its
// account's password hash, so a password change revokes that account's
// sessions). Writes (any non-GET/HEAD/OPTIONS method) must also pass the
// same-origin check below, so a valid cookie alone can't authorize a
// cross-site request. Callers that already hold the config pass `auth` so
// the check doesn't read and parse config.yaml a second time in the same
// request — the status APIs are polled by every open dashboard tab, so the
// double read adds up.
export async function viewerOf(request: NextRequest, auth?: AuthConfig): Promise<Viewer | null> {
  if (!isSafeMethod(request.method) && !isSameOriginRequest(request)) return null;
  // A personal API token (#538) speaks for itself: a request carrying one
  // is judged by it alone, never by a cookie that rides along.
  const bearer = bearerOf(request.headers);
  if (bearer !== null) return tokenViewer(request, bearer, await authOf(auth));
  const live = await verifySession(sessionTokenFrom(request.cookies), await authOf(auth));
  if (!live) return null;
  // An account that must set up two-factor first reaches only what its
  // account page calls (#449); anywhere else it's a visitor. Where it may
  // go, it acts with a member's powers, an admin's included (#619): its own
  // sessions, never everyone's, nor the site's idle timeout.
  const held = sessionNeedsTwoFactor(live.account, live.session);
  if (held && !allowedBeforeTwoFactor(request.nextUrl.pathname)) return null;
  // A session used from a new address announces itself once (#382).
  await watchSessionAddress(request, live.session);
  return { ...live, isAdmin: !held && isAdminAccount(live.account) };
}

// Wrong tokens from one address are cut off after this many in the window;
// a good token, past this many requests a minute.
const TOKEN_FAILURES = 30;
const TOKEN_FAILURE_WINDOW_MS = 10 * 60 * 1000;
const TOKEN_REQUESTS_PER_MINUTE = 600;
// The requests turned away for that alone, and for how many seconds: whether
// the token is good wasn't asked, or it is.
const slowed = new WeakMap<NextRequest, number>();
function within(request: NextRequest, key: string, limit: number, windowMs: number): boolean {
  const { allowed, retryAfterSeconds } = rateLimit(key, limit, windowMs);
  if (!allowed) slowed.set(request, retryAfterSeconds);
  return allowed;
}

// The viewer a personal API token (#538) stands for: its account, on the
// routes tokens may use (lib/token-routes.ts) with its scope, while the
// account is enabled. A first use from an address is recorded and
// announced, as a session's is (#382).
async function tokenViewer(request: NextRequest, token: string, auth: AuthConfig): Promise<Viewer | null> {
  const failKey = clientKey(request, "token");
  if (!within(request, failKey, TOKEN_FAILURES, TOKEN_FAILURE_WINDOW_MS)) return null;
  const record = await verifyToken(token);
  if (!record) return null;
  refundRateLimit(failKey);
  if (!tokenAllowed(request.method, request.nextUrl.pathname, record.scope)) return null;
  const account = findAccount(auth, record.account);
  if (!account?.enabled) return null;
  if (!within(request, `token-use:${record.id}`, TOKEN_REQUESTS_PER_MINUTE, 60 * 1000)) return null;
  const ip = clientIp(request);
  if (await touchToken(record.id, ip)) {
    notifySecurityEvent(await recordSecurityEvent("token.used", eventMeta(request, account.id), record.name));
  }
  const now = Date.now();
  const session: SessionRecord = {
    id: `token:${record.id}`,
    createdAt: record.createdAt,
    lastSeenAt: now,
    ip,
    userAgent: (request.headers.get("user-agent") ?? "").slice(0, 300),
    https: isHttps(request),
    forwarded: null,
    reauthAt: 0,
    account: account.id,
  };
  return { session, account, isAdmin: isAdminAccount(account), token: { id: record.id, scope: record.scope } };
}

// For an address a visitor may read too: an API token that isn't good any more
// gets no answer there, where a script went on with a visitor's as if it were
// its own. One that isn't ours may be the sign-in proxy's in front.
export function refusedToken(request: NextRequest, viewer: Viewer | null): NextResponse | null {
  if (viewer || !bearerOf(request.headers)?.startsWith("cct_")) return null;
  const wait = slowed.get(request);
  if (wait !== undefined) return tooMany(wait, { what: "requests with an API token" });
  return NextResponse.json({ error: "That API token isn't accepted: it may have expired or been revoked." }, { status: 401, headers: { "cache-control": "private, no-store" } });
}

// The same for server components (no NextRequest there — the cookie comes
// from next/headers). Presentation-only trust: the APIs a page's affordances
// call re-check the session themselves.
//
// The proxy sends an account that must set up two-factor to its page
// (#449). Any other page that renders for it all the same renders as a
// visitor's would: only the page it is held to asks for it, with `held`,
// and sees it with a member's powers. Never by a request header, which a
// client can send itself where the proxy doesn't run (#618).
export async function viewerFromCookies(auth?: AuthConfig, opts: { held?: boolean } = {}): Promise<Viewer | null> {
  const live = await verifySession(sessionTokenFrom(await cookies()), await authOf(auth));
  if (!live) return null;
  if (sessionNeedsTwoFactor(live.account, live.session)) return opts.held ? { ...live, isAdmin: false } : null;
  return { ...live, isAdmin: isAdminAccount(live.account) };
}

// Route-level admin check for endpoints the proxy's path-prefix allowlist can't
// gate. The icons API is the case: individual icons (GET /api/icons/[name]) must
// be public because they render on the unauthenticated dashboard, while listing,
// uploading, and deleting (the /api/icons collection) must be admin-only — so a
// single prefix in the proxy can't express it.
export async function isAdminRequest(request: NextRequest, auth?: AuthConfig): Promise<boolean> {
  return (await viewerOf(request, auth))?.isAdmin === true;
}

// The same check, answering with the session's id (null when not an admin
// request) for the routes that act on the current session: logout, the
// active-sessions list, "sign out everywhere else" (#365).
export async function adminSessionId(request: NextRequest, auth?: AuthConfig): Promise<string | null> {
  const viewer = await viewerOf(request, auth);
  return viewer?.isAdmin ? viewer.session.id : null;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function isSafeMethod(method: string): boolean {
  return SAFE_METHODS.has(method.toUpperCase());
}

// CSRF defense for cookie-authenticated writes. The session cookie is
// SameSite=Lax, which still rides along on requests from *same-site* origins —
// another service on a sibling subdomain of the same homelab domain, say — so
// a state-changing request must also prove it came from this origin:
//
//   - Sec-Fetch-Site (every current browser sends it, and pages can't forge
//     it) must be "same-origin", or "none" for a user-initiated navigation.
//   - Without it, an Origin header must name this host. Behind a reverse proxy
//     the public host arrives as X-Forwarded-Host, so that's accepted too.
//   - With neither header the request didn't come from a browser page (curl,
//     scripts, health checks), so there's no cross-site page to defend against.
//
// Built into isAdminRequest so every admin mutation gets it, and called
// directly by the session-issuing routes (login/logout).
export function isSameOriginRequest(request: NextRequest): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  const origin = request.headers.get("origin");
  if (!origin) return true;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false; // "null" (sandboxed/opaque origin) or garbage
  }
  const hosts = [
    request.headers.get("host"),
    ...(request.headers.get("x-forwarded-host") ?? "").split(","),
  ].map((h) => h?.trim().toLowerCase());
  return hosts.includes(originHost.toLowerCase());
}

// Whether a server component's viewer is an admin. Lets a page decide
// whether to offer admin affordances like the home-page layout editor. Same
// optional `auth` fast path as isAdminRequest.
export async function isAdminSession(auth?: AuthConfig): Promise<boolean> {
  return (await viewerFromCookies(auth))?.isAdmin === true;
}

// Page-level gate for everything under /admin (except the login page itself).
// The proxy already redirects signed-out visitors, but a page that renders
// secrets (the admin portal hands the full settings to its client tree) must
// not depend on the proxy alone: a proxy bypass would otherwise serve them.
// Redirects exactly like the proxy does, so the login page sends the admin
// back here afterwards.
export async function requireAdminPage(next: string, auth?: AuthConfig): Promise<void> {
  await requireAdminViewer(next, auth);
}

// The same gate, handing back who passed it: the admin's layout shows the
// signed-in account in its sidebar (#584).
export async function requireAdminViewer(next: string, auth?: AuthConfig): Promise<Viewer> {
  const viewer = await viewerFromCookies(auth);
  if (viewer?.isAdmin) return viewer;
  // A member (#423) has no business here and no need to sign in again:
  // back to their dashboard.
  redirect(viewer ? "/" : `/admin/login?next=${encodeURIComponent(next)}`);
}

// The one config accessor for anything a signed-out visitor might see (#147,
// #157). Private apps and bookmarks are filtered out for guests; the admin
// credential (stripAuth) and the settings-embedded secrets — calendar
// credentials, alert webhook/SMTP (stripSecrets) — are stripped too. So a new
// public page or endpoint built on this can't leak any of them by forgetting a
// filter: the object returned is safe to serialize to a client component —
// all but the widget instances, whose content is what the server fetches with
// (a calendar's address, feed URLs, disk paths, an API widget's request): a
// page hands those over only as each widget's public shape
// (lib/widgets/public.ts, #380). Route handlers pass their NextRequest (the
// isAdminRequest path); server components omit it (the isAdminSession path).
// Surfaces that genuinely need the full list or the real secrets — the poller,
// alerts, the calendar fetch (getCalendarAuth), admin routes — use
// readConfigInternal, and a test pins which files under app/ may do so.
// Whether this request comes from the signed-in admin, for server pages that
// read the full config themselves (the calendar page needs its credentials).
export async function viewerIsAdmin(): Promise<boolean> {
  return isAdminSession((await readConfigInternal()).auth);
}

// Whether anyone is signed in on this browser, an account held for its
// second factor too, for a page read as a visitor's whoever is (a kiosk,
// #548): a wall left by a corner is remembered only where nobody is
// (#819).
export async function anyoneSignedIn(): Promise<boolean> {
  return (await viewerFromCookies((await readConfigInternal()).auth, { held: true })) !== null;
}

// `visitor` reads it as a signed-out visitor would, whoever is signed in:
// for a kiosk (#548), which shows a board as a visitor sees it.
// `emptyBoards` keeps the ones with nothing on them (#1193): a wall tablet
// whose board is being rebuilt has to stay on it, to show it once it's back.
export async function readPublicConfig(request?: NextRequest, opts: { held?: boolean; visitor?: boolean; emptyBoards?: boolean } = {}): Promise<{
  config: Omit<Config, "auth"> & { mediaCards: MediaCardAudiences };
  isAdmin: boolean;
  // Who is looking (#423): null for a signed-out visitor. Private apps and
  // bookmarks are kept for an admin and for the member they name.
  viewer: Viewer | null;
  // What their permission set lets them see (#1183): of a tile, and which
  // pages. `signedInAccess` is what signing in
  // could, and `visitorAccess` what a wall screen gets, whoever's looking.
  access: Access;
  signedInAccess: Access;
  visitorAccess: Access;
  // How many apps (those on boards) and bookmarks were left out for this
  // viewer (#758): an empty board says "sign in", not "nothing here".
  hidden: number;
  // The cards those would have been on that have nothing left for this
  // viewer (#1330), for a board of nothing else to say so. One of admins'
  // alone isn't named: it's as empty to everyone else as it looks.
  emptied: string[];
  // Read as permissions that aren't saved yet would have it (#1404), for View
  // as to say so.
  unsaved?: boolean;
}> {
  const config = await readConfigInternal();
  const viewer = opts.visitor ? null : request ? await viewerOf(request, config.auth) : await viewerFromCookies(config.auth, opts);
  // Held for its second factor (#449), an account is shown what a visitor is.
  const held = viewer !== null && sessionNeedsTwoFactor(viewer.account, viewer.session);
  return publicConfigFor(config, viewer, accessOf(config, held ? null : viewer), opts.emptyBoards);
}

export type PublicConfig = Awaited<ReturnType<typeof readPublicConfig>>;

// View as (#786): the public config as a member would read it, for the
// signed-in admin to look at their board read-only. Null for anyone but
// an admin, and for an account that isn't there or is an admin itself (an
// admin sees everything already). The viewer it hands back stands in for
// the member with no session of theirs: nothing reads it but the page's
// visibility rules, and nothing of theirs (their preferences, their
// notifications) is read for it. For VISITOR_ID (#1206), what someone who
// isn't signed in is sent, with no viewer, as they have none.
// `place` can ask for it with the permissions this admin hasn't saved yet
// (#1404), which are held under their session (lib/permissions-preview.ts) and
// read here and nowhere else. Null once there are none, rather than what's
// stored passing for them.
export async function readConfigAs(place: string): Promise<PublicConfig | null> {
  const stored = await readConfigInternal();
  const admin = await viewerFromCookies(stored.auth);
  if (!admin?.isAdmin) return null;
  const { account: accountId, unsaved } = readPlace(place);
  const change = unsaved ? previewOf(admin.session.id) : null;
  if (unsaved && !change) return null;
  const config = change ? withChange(stored, change) : stored;
  // Nobody signed in (#1206): what a visitor is sent.
  if (accountId === VISITOR_ID) return { ...publicConfigFor(config, null, accessOf(config, null)), unsaved };
  const account = findAccount(config.auth, accountId);
  if (!account || account.role === "admin") return null;
  const session: SessionRecord = {
    id: `view-as:${account.id}`,
    createdAt: 0,
    lastSeenAt: 0,
    ip: null,
    userAgent: "",
    https: false,
    forwarded: null,
    reauthAt: 0,
    account: account.id,
  };
  const viewer: Viewer = { session, account, isAdmin: false };
  return { ...publicConfigFor(config, viewer, accessOf(config, viewer)), unsaved };
}

function publicConfigFor(config: Config, viewer: Viewer | null, access: Access, emptyBoards = false) {
  const isAdmin = viewer?.isAdmin === true;
  const safe = stripSecrets(stripAuth(config));
  // What they get, and nothing said of the rest (lib/theirs.ts); what feeds the
  // Media page is in no public config, so that's asked of the whole one.
  const { apps, bookmarks, widgets, boards, media, mediaCards } = theirsOf({ ...safe, integrations: config.integrations }, viewer, access, emptyBoards);
  // A guest gets only the groups their apps and bookmarks belong to (#299),
  // so a group holding only private items doesn't give its name away.
  const used = new Set([...apps, ...bookmarks].map((i) => i.group));
  return {
    config: {
      ...safe,
      settings: { ...safe.settings, media, statusAnnouncements: isAdmin ? safe.settings.statusAnnouncements : announcementsFor(safe.settings.statusAnnouncements, apps) },
      mediaCards,
      boards,
      widgets,
      apps,
      bookmarks,
      groups: isAdmin ? safe.groups : safe.groups.filter((g) => used.has(g.id)),
    },
    isAdmin,
    viewer,
    access,
    signedInAccess: signedInAccess(config),
    visitorAccess: accessOf(config, null),
    hidden: boardApps(safe.apps).length - boardApps(apps).length + safe.bookmarks.length - bookmarks.length,
    emptied: isAdmin
      ? []
      : emptiedFor(widgets, { apps: safe.apps.filter((a) => !adminsOnly(a)), bookmarks: safe.bookmarks.filter((b) => !adminsOnly(b)) }, { apps, bookmarks }),
  };
}
