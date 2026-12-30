import { describe, it, expect } from "vitest";
import fs from "fs/promises";
import path from "path";
import { NextRequest } from "next/server";
import { isSameOriginRequest } from "./api-auth";

// Structural guard: admin authorization must not live only in proxy.ts. A
// proxy bypass (GHSA-6gpp-xcg3-4w24 affected Next ≤16.3.5) would otherwise hand
// an anonymous request the config export, settings, and every mutation. So
// every route handler re-checks the session itself, and every admin page calls
// requireAdminPage — this test fails the moment a new one forgets.

const ROOT = path.join(__dirname, "..");

async function collect(dir: string, file: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await collect(full, file)));
    else if (entry.name === file) found.push(path.relative(ROOT, full));
  }
  return found.sort();
}

// Route files whose handlers are deliberately reachable without a session.
// Each authenticates some other way or serves only public data.
const PUBLIC_ROUTES = [
  // Orchestrator liveness probe.
  "app/api/health/route.ts",
  // Auth itself: issuing and clearing the session.
  "app/api/login/route.ts",
  "app/api/logout/route.ts",
  // Signing in through a provider (#504): leaving for it, coming back, the
  // second factor that may follow (each checks its own signed flow), which
  // provider the sign-in prompts offer, and the reverse proxy's headers
  // (believed only from the proxy's own address).
  "app/api/auth/oidc/start/route.ts",
  "app/api/auth/oidc/callback/route.ts",
  "app/api/auth/code/route.ts",
  "app/api/auth/forward/route.ts",
  "app/api/auth/providers/route.ts",
  // Signing in with a passkey (#537): its options, and the answer.
  "app/api/auth/passkey/options/route.ts",
  "app/api/auth/passkey/route.ts",
  // Choosing a password from a one-time link (#579): no session, the link's
  // token is the proof. Same-origin only, throttled, single use.
  "app/api/invites/[token]/route.ts",
  // Inbound webhooks (#204): authenticated by a per-service URL token.
  "app/api/hooks/[service]/route.ts",
  // Push checks (#294): authenticated by a per-app URL token.
  "app/api/push/[token]/route.ts",
  // Icons render on the public dashboard; the /api/icons collection
  // (list/upload/delete) is not listed here and stays gated.
  "app/api/icons/[name]/route.ts",
  "app/api/icons/cdn/[slug]/route.ts",
  "app/api/icons/metadata/route.ts",
  // The public status page; each filters private apps per response.
  "app/api/status/route.ts",
  "app/api/status/history/route.ts",
  "app/api/status/history/[id]/route.ts",
  // A part of the history above, for a board's status card (#1227).
  "app/api/status/uptime/route.ts",
  // Status badges (#295): readPublicConfig decides visibility per caller.
  "app/api/status/badge/[id]/route.ts",
  // A feed story's picture on the reading page (#841): readPublicConfig
  // decides which feeds the caller can see, and the route answers only
  // for theirs.
  "app/api/feed/picture/route.ts",
  // The article of a story someone opened (#1437): readPublicConfig decides
  // which cards' stories they may read, and their permission set whether the
  // server fetches it for them.
  "app/api/feed/article/route.ts",
];

// One handler of a file that's otherwise an admin's: the rest of the file is
// still held to the check.
const PUBLIC_HANDLERS = [
  // The font a page is set in (#825); renaming and deleting it are gated.
  "app/api/fonts/[id]/route.ts GET",
];

// The session checks a handler may use: the plain one, the id-returning form
// of the same check (the session routes, #365), or the integration action
// guard (lib/services/guard.ts), which runs it first.
const GUARDS = ["isAdminRequest(", "adminSessionId(", "viewerOf(", "requireAction("];

describe("admin authorization doesn't rely on the proxy alone", () => {
  it("every non-public route handler checks the session itself", async () => {
    const routes = await collect(path.join(ROOT, "app", "api"), "route.ts");
    const unguarded: string[] = [];
    for (const route of routes) {
      if (PUBLIC_ROUTES.includes(route)) continue;
      const source = await fs.readFile(path.join(ROOT, route), "utf8");
      // Split on each exported handler so one guarded method can't vouch for
      // an unguarded sibling in the same file.
      const handlers = source.split(/^export async function /m).slice(1);
      for (const body of handlers) {
        const handler = `${route} ${body.slice(0, body.indexOf("("))}`;
        if (!PUBLIC_HANDLERS.includes(handler) && !GUARDS.some((g) => body.includes(g))) unguarded.push(handler);
      }
    }
    expect(
      unguarded,
      "Admin route handlers must call isAdminRequest (or requireAction) " +
        "themselves; add a route to PUBLIC_ROUTES only if it's meant to be " +
        "anonymous."
    ).toEqual([]);
  });

  it("the public allowlist only names routes that exist", async () => {
    const routes = await collect(path.join(ROOT, "app", "api"), "route.ts");
    expect([...PUBLIC_ROUTES, ...PUBLIC_HANDLERS.map((h) => h.split(" ")[0])].filter((r) => !routes.includes(r))).toEqual([]);
  });

  it("every admin page except login calls requireAdminPage", async () => {
    const pages = await collect(path.join(ROOT, "app", "admin"), "page.tsx");
    const unguarded: string[] = [];
    for (const page of pages) {
      if (page === path.join("app", "admin", "login", "page.tsx")) continue;
      const source = await fs.readFile(path.join(ROOT, page), "utf8");
      if (!source.includes("requireAdminPage(") && !source.includes("requireAdminViewer(")) unguarded.push(page);
    }
    expect(pages.length).toBeGreaterThan(1);
    expect(unguarded).toEqual([]);
  });
});

describe("isSameOriginRequest (CSRF)", () => {
  const req = (headers: Record<string, string>) =>
    new NextRequest("http://dash.home.lan/api/settings", {
      method: "PUT",
      headers,
    });

  it("trusts Sec-Fetch-Site when the browser sends it", () => {
    expect(isSameOriginRequest(req({ "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(isSameOriginRequest(req({ "sec-fetch-site": "none" }))).toBe(true);
    expect(isSameOriginRequest(req({ "sec-fetch-site": "same-site" }))).toBe(false);
    expect(isSameOriginRequest(req({ "sec-fetch-site": "cross-site" }))).toBe(false);
  });

  it("Sec-Fetch-Site wins over a matching Origin", () => {
    expect(
      isSameOriginRequest(
        req({
          "sec-fetch-site": "same-site",
          origin: "http://dash.home.lan",
          host: "dash.home.lan",
        })
      )
    ).toBe(false);
  });

  it("falls back to comparing Origin with Host", () => {
    expect(
      isSameOriginRequest(req({ origin: "http://dash.home.lan", host: "dash.home.lan" }))
    ).toBe(true);
    expect(
      isSameOriginRequest(req({ origin: "http://evil.home.lan", host: "dash.home.lan" }))
    ).toBe(false);
    // Port is part of the origin.
    expect(
      isSameOriginRequest(req({ origin: "http://dash.home.lan:8080", host: "dash.home.lan" }))
    ).toBe(false);
  });

  it("accepts the public host a reverse proxy forwards", () => {
    expect(
      isSameOriginRequest(
        req({
          origin: "https://dash.example.com",
          host: "ctrlcenter:3000",
          "x-forwarded-host": "dash.example.com",
        })
      )
    ).toBe(true);
  });

  it("rejects opaque or malformed origins", () => {
    expect(isSameOriginRequest(req({ origin: "null", host: "dash.home.lan" }))).toBe(false);
  });

  it("allows non-browser clients that send neither header", () => {
    expect(isSameOriginRequest(req({ host: "dash.home.lan" }))).toBe(true);
  });
});
