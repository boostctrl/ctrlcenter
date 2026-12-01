import { describe, it, expect, beforeAll, vi } from "vitest";
import { otherAdminSession, request, adminSession, useScratchConfig } from "@/lib/testing/routes";

// A server page's viewer (#618): an account held for two-factor setup (#449)
// counts as signed in only on the page that asks for it by name. A request
// header can't lift the hold: on a path the proxy doesn't run on, a client
// sends its own x-pathname, and the admin layout once rendered its whole
// payload for a held admin who sent `x-pathname: /account`.
const jar = { session: "", headers: new Headers() };
vi.mock("next/headers", () => ({
  cookies: async () => {
    const { SESSION_COOKIE_NAME } = await import("./auth");
    return { get: (name: string) => (name === SESSION_COOKIE_NAME && jar.session ? { value: jar.session } : undefined) };
  },
  headers: async () => jar.headers,
}));

let viewerFromCookies: typeof import("./api-auth").viewerFromCookies;
let PATCH: typeof import("@/app/api/accounts/[id]/route").PATCH;
let admin: string;

beforeAll(async () => {
  await useScratchConfig();
  ({ viewerFromCookies } = await import("./api-auth"));
  ({ PATCH } = await import("@/app/api/accounts/[id]/route"));
  admin = await adminSession();
});

describe("a held account on a server page (#618)", () => {
  it("is a visitor everywhere but the page that asks for it, whatever the headers say", async () => {
    jar.session = await otherAdminSession("held");
    const held = await PATCH(request("/api/accounts/held", { method: "PATCH", session: admin, body: { requireTwoFactor: true } }), {
      params: Promise.resolve({ id: "held" }),
    });
    expect(held.status).toBe(200);

    jar.headers = new Headers({ "x-pathname": "/account" });
    expect(await viewerFromCookies()).toBeNull();
    // Its own page sees it, with a member's powers (#619).
    const own = await viewerFromCookies(undefined, { held: true });
    expect(own?.account.id).toBe("held");
    expect(own?.isAdmin).toBe(false);
  });

  it("leaves an account that isn't held as it was", async () => {
    jar.session = await otherAdminSession("free");
    jar.headers = new Headers();
    expect((await viewerFromCookies())?.isAdmin).toBe(true);
  });
});

// The proxy runs on every page, a dotted dynamic segment included, and
// skips only the static files in public/ (#618). Next matches the pattern
// against the whole path.
describe("the proxy's matcher (#618)", () => {
  it("covers dotted page paths and leaves the static files alone", async () => {
    const { config } = await import("@/proxy");
    const matches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);
    for (const path of ["/admin/integrations/x.y", "/b/a.b", "/status/feed.xml", "/api/status/badge/plex.svg", "/admin", "/"]) {
      expect(matches(path), path).toBe(true);
    }
    for (const path of ["/favicon.ico", "/icon.svg", "/manifest.webmanifest", "/backgrounds/linen.png", "/_next/static/chunks/a.js", "/_next/image"]) {
      expect(matches(path), path).toBe(false);
    }
  });
});
