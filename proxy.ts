import { NextRequest, NextResponse } from "next/server";
import { isHttps, sessionTokenFrom, verifySession } from "@/lib/auth";
import { sessionNeedsTwoFactor } from "@/lib/accounts";
import { readConfigInternal } from "@/lib/config";
import { noteUnreadable } from "@/lib/unreadable-config";
import { allowedBeforeTwoFactor, TWO_FACTOR_SETUP_PAGE } from "@/lib/two-factor-gate";
import { SIGNED_OUT_COOKIE, forwardIdentity, shouldSignInFromHeaders } from "@/lib/forward-auth";
import { bearerOf, tokenAllowed } from "@/lib/token-routes";
import { contentSecurityPolicy, filePolicy, saysItsOwn } from "@/lib/csp";

// Run on every routed request (HTML + API), excluding Next internals and the
// static files in public/, so the per-request CSP nonce is applied
// everywhere. Not every path with a dot in it: a page's dynamic segment can
// hold one (/admin/integrations/x.y), and such a page needs the CSP and the
// proxy's own x-pathname like any other (#618). Auth gating is scoped to the
// admin paths below.
//
// And not on a backup being restored (#1338), that one address exactly: Next
// copies the body of every request that comes through here, and cuts it off at
// 10 MB. Its route checks for an admin itself, before it looks at any of it
// (app/api/config/restore/route.ts).
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico$|icon\\.svg$|manifest\\.webmanifest$|backgrounds/|api/config/restore$).*)"],
};

const ADMIN_PREFIXES = [
  "/admin",
  "/api/apps",
  "/api/bookmarks",
  "/api/settings",
  "/api/themes",
  "/api/config",
  "/api/password",
  // Widget instances (#297), boards (#298), groups (#299) and integrations
  // (#300); the routes re-check too.
  "/api/widgets",
  "/api/boards",
  "/api/groups",
  "/api/integrations",
  // Managing the TOTP second factor (#198): enroll/activate/disable are
  // admin-only. The login step itself (/api/login) stays public.
  "/api/2fa",
  // Integration snapshots + test probes (#189): infrastructure internals,
  // never served anonymously. The routes re-check the session themselves too.
  "/api/monitor",
  // Sending a test alert or a sample event (#347) through the saved
  // channels is admin-only; the one route under it re-checks too.
  "/api/alerts",
  // The active sessions and the idle timeout (#365), and the security
  // checklist (#367).
  "/api/sessions",
  "/api/security",
  // The accounts list for the admin's pickers (#423).
  "/api/accounts",
  // The groups list (#505).
  "/api/account-groups",
  "/api/permissions",
  // Signing in through a provider: its settings (#504).
  "/api/sign-in",
  // Step-up confirmation (#366).
  "/api/reauth",
  // What needs the admin, for the Overview page and the sidebar (#591).
  "/api/overview",
  // What setup asks of the server (#685).
  "/api/setup",
];

function needsAuth(pathname: string): boolean {
  if (pathname === "/admin/login") return false;
  return ADMIN_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
}

export async function proxy(request: NextRequest) {
  const nonce = crypto.randomUUID();
  const csp = contentSecurityPolicy(nonce, process.env.NODE_ENV !== "production");
  // A file that isn't a page has a stricter one (#1339), which has to be said
  // here: this header takes the place of the route's.
  const sent = filePolicy(request.nextUrl.pathname) ?? csp;

  // Pass the nonce down to the app (and let Next nonce its own scripts via the
  // CSP request header), and set the CSP on every response we return.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);
  // The path, for the root layout: a board's own theme (#337) paints from
  // the first byte when the layout knows which board the request shows.
  requestHeaders.set("x-pathname", request.nextUrl.pathname);
  // HSTS (#369) is opt-in — HSTS=1 — and only on responses that arrived over
  // HTTPS: TLS normally terminates at the reverse proxy, which usually adds
  // the header itself; this is for the ones that don't. Never on plain HTTP,
  // where the header would be ignored at best.
  const hsts = process.env.HSTS === "1" && isHttps(request);
  // Whether search engines are asked not to list the site (#1421): said in
  // the page too (app/layout.tsx), but a redirect or a page that fails has
  // only its headers.
  let unlisted = false;
  const withCsp = (res: NextResponse, policy = true) => {
    if (policy) res.headers.set("content-security-policy", sent);
    if (unlisted) res.headers.set("x-robots-tag", "noindex, nofollow");
    if (hsts) res.headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
    return res;
  };
  const pass = () =>
    withCsp(NextResponse.next({ request: { headers: requestHeaders } }), !saysItsOwn(request.nextUrl.pathname));

  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");
  // A read of the config that fails below (a config.yaml it can't parse,
  // in practice) is answered here, and lets nothing through (#264): a page
  // that says what's wrong, or an API's JSON, never the route. Without it
  // the request failed as a bare "Internal Server Error" on every address.
  // A request the proxy passes without reading the config (a public API,
  // or a page's POST with no session) meets the route's own failure.
  try {
    const token = sessionTokenFrom(request.cookies);
    // An account an admin requires two-factor of, and that has none yet, is
    // held to its own page until it sets one up (#449): any other page sends
    // it there, and an admin API refuses it (the rest judge it as a visitor,
    // lib/api-auth.ts). Only a request that carries a session is looked at,
    // so a visitor's costs nothing more.
    const held = async (auth: Awaited<ReturnType<typeof readConfigInternal>>["auth"]) => {
      const live = await verifySession(token, auth);
      return { live, held: !!live && sessionNeedsTwoFactor(live.account, live.session) && !allowedBeforeTwoFactor(pathname) };
    };
    const toSetup = () => {
      if (isApi) {
        return withCsp(
          NextResponse.json({ error: "Set up two-factor authentication on your account page first" }, { status: 403 })
        );
      }
      return withCsp(NextResponse.redirect(new URL(TWO_FACTOR_SETUP_PAGE, request.url)));
    };

    // Signing in from the reverse proxy's headers (#504): a page load whose
    // headers name someone the browser isn't signed in as goes through
    // /api/auth/forward first. Only with forward-auth on and the request from
    // the proxy's own address (lib/forward-auth.ts).
    if ((request.method === "GET" || request.method === "HEAD") && !isApi) {
      const config = await readConfig();
      unlisted = config.settings.hideFromSearchEngines;
      const identity = forwardIdentity(request.headers, config.settings.signIn.forwardAuth);
      if (identity) {
        const live = token ? await verifySession(token, config.auth) : null;
        if (
          shouldSignInFromHeaders({
            method: request.method,
            pathname,
            headers: request.headers,
            identity,
            signedOut: request.cookies.has(SIGNED_OUT_COOKIE),
            sessionAccount: live?.account.id ?? null,
          })
        ) {
          const to = new URL("/api/auth/forward", request.url);
          to.searchParams.set("next", pathname + request.nextUrl.search);
          return withCsp(NextResponse.redirect(to));
        }
      }
    }

    if (!needsAuth(pathname)) {
      if (!token || isApi || allowedBeforeTwoFactor(pathname)) return pass();
      const { auth } = await readConfig();
      return (await held(auth)).held ? toSetup() : pass();
    }

    // Verify against the accounts' current password hashes so a password
    // change revokes that account's sessions (the proxy runs in the Node
    // runtime, so it can read config).
    const { auth } = await readConfig();
    const check = await held(auth);
    if (check.held) return toSetup();
    if (check.live) return pass();
    // A personal API token (#538) on a route tokens may use goes on to the
    // route, which checks the token itself.
    if (isApi && bearerOf(request.headers) && tokenAllowed(request.method, pathname)) return pass();

    if (isApi) {
      return withCsp(
        NextResponse.json({ error: "Unauthorized" }, { status: 401 })
      );
    }

    const loginUrl = new URL("/admin/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return withCsp(NextResponse.redirect(loginUrl));
  } catch (e) {
    // Anything else is no config problem, and isn't said to be one: it's
    // thrown on, and still nothing gets through.
    if (!(e instanceof UnreadableConfig)) throw e;
    await noteUnreadable(e.cause);
    return withCsp(unreadable(isApi, nonce));
  }
}

// A read of the config that failed (#264), told apart from anything else
// the proxy's work throws, which the page about config.yaml would misname.
class UnreadableConfig extends Error {}
async function readConfig() {
  try {
    return await readConfigInternal();
  } catch (e) {
    throw new UnreadableConfig("config.yaml couldn't be read", { cause: e });
  }
}

// What the proxy answers while the config can't be read (#264): 503, as the
// server is there but can't serve yet, and recovers as soon as the file is
// fixed. The page stands alone: the app's layout and styles need the config
// it can't read. Its style carries the request's nonce, under the same CSP.
function unreadable(isApi: boolean, nonce: string): NextResponse {
  const headers = { "cache-control": "no-store" };
  if (isApi) {
    return NextResponse.json({ error: "The configuration couldn't be read" }, { status: 503, headers });
  }
  return new NextResponse(unreadablePage(nonce), {
    status: 503,
    headers: { ...headers, "content-type": "text/html; charset=utf-8" },
  });
}

function unreadablePage(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>CtrlCenter couldn't load</title>
<style nonce="${nonce}">
:root { color-scheme: light dark; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 16px/1.5 system-ui, sans-serif; background: #f6f7f9; color: #1b1f27; }
main { max-width: 32rem; padding: 2rem 1.5rem; }
h1 { font-size: 1.25rem; margin: 0 0 0.75rem; }
p { margin: 0 0 0.75rem; color: #3d4452; }
code { font-size: 0.9em; }
@media (prefers-color-scheme: dark) {
  body { background: #11141a; color: #e8eaef; }
  p { color: #b9bfcb; }
}
</style>
</head>
<body>
<main>
<h1>CtrlCenter couldn't load</h1>
<p>Its configuration, <code>config.yaml</code>, couldn't be read. The server log says what's wrong in it, and where.</p>
<p>Once it's fixed, reload this page.</p>
</main>
</body>
</html>
`;
}
