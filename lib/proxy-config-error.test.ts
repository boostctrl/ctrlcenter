import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { adminSession, request, useScratchConfig } from "@/lib/testing/routes";
import { log } from "@/lib/log";

// A config.yaml the proxy can't read (#264): every request is answered by the
// proxy itself, 503, and none goes on to a route or a page, the admin's
// least of all. It was a bare "Internal Server Error" on every address.
// Something other than the config failing in the proxy, for the review's
// case: it isn't called a config problem.
const broken = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/forward-auth", async (real) => {
  const mod = await real<typeof import("@/lib/forward-auth")>();
  return {
    ...mod,
    forwardIdentity: (...args: Parameters<typeof mod.forwardIdentity>) => {
      if (broken.on) throw new Error("not the config");
      return mod.forwardIdentity(...args);
    },
  };
});

let proxy: typeof import("@/proxy").proxy;
let configPath: string;
let admin: string;

// A second `settings:` at the end, as the issue's way to see it.
const BROKEN = "settings:\n  title: Home\nsettings:\n  title: Again\n";

beforeAll(async () => {
  configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "correct horse battery");
  ({ proxy } = await import("@/proxy"));
  admin = await adminSession();
});

// NextResponse.next() marks a request that goes on to its route.
const passedThrough = (res: Response) => res.headers.get("x-middleware-next") !== null;

describe("a config the proxy can't read (#264)", () => {
  it("answers every page and admin API with a 503 of its own, and lets nothing through", async () => {
    await fs.writeFile(configPath, BROKEN, "utf8");
    const error = vi.spyOn(log, "error").mockImplementation(() => {});
    try {
      for (const [path, session] of [
        ["/admin", admin],
        ["/admin", undefined],
        ["/", undefined],
        ["/b/home", admin],
      ] as const) {
        const res = await proxy(request(path, { session }));
        expect(res.status, path).toBe(503);
        expect(passedThrough(res), path).toBe(false);
        expect(res.headers.get("location"), path).toBeNull();
        expect(res.headers.get("content-type"), path).toMatch(/^text\/html/);
        expect(res.headers.get("cache-control"), path).toBe("no-store");
        expect(res.headers.get("content-security-policy"), path).toContain("default-src 'self'");
        const html = await res.text();
        expect(html).toContain('<html lang="en">');
        expect(html).toContain("<title>CtrlCenter couldn't load</title>");
        expect(html).toContain("<h1>CtrlCenter couldn't load</h1>");
        expect(html).toMatch(/<style nonce="[0-9a-f-]{36}">/);
        // Nothing from the file, which can hold secrets.
        expect(html).not.toContain("Again");
      }

      for (const session of [admin, undefined]) {
        const res = await proxy(request("/api/apps", { session }));
        expect(res.status).toBe(503);
        expect(passedThrough(res)).toBe(false);
        expect(await res.json()).toEqual({ error: "The configuration couldn't be read" });
      }

      // Said once in the log, with the reason, not for every request.
      expect(error).toHaveBeenCalledTimes(1);
      expect(error.mock.calls[0][0]).toMatch(/couldn't read its configuration.*config\.yaml isn't valid YAML: duplicated mapping key, at line 3$/);
    } finally {
      error.mockRestore();
    }
  });

  // #1413: who needs them is reading the log. The page is the same for
  // everyone, as who's an admin is in the file it can't read.
  it("says where the earlier versions are, in the log alone", async () => {
    const copies = path.join(path.dirname(configPath), "config-copies");
    await fs.mkdir(copies);
    await fs.writeFile(path.join(copies, "2026-12-30T10-00-00-000Z.before-save.yaml"), "settings: {}\n");
    await fs.writeFile(configPath, `# Now in another place\n${BROKEN}`, "utf8");
    const error = vi.spyOn(log, "error").mockImplementation(() => {});
    try {
      const page = await (await proxy(request("/admin", { session: admin }))).text();
      expect(error.mock.calls[0][0]).toMatch(/at line 4\. Earlier versions of it are in config-copies\/, beside it\.$/);
      expect(page).not.toContain("config-copies");
    } finally {
      error.mockRestore();
      await fs.rm(copies, { recursive: true });
    }
  });

  it("throws on what isn't the config, never saying it is, and lets nothing through", async () => {
    await fs.writeFile(configPath, "settings:\n  title: Fine\n", "utf8");
    broken.on = true;
    try {
      await expect(proxy(request("/", {}))).rejects.toThrow("not the config");
    } finally {
      broken.on = false;
    }
  });

  it("goes back to serving as soon as the file is fixed", async () => {
    await fs.writeFile(configPath, "settings:\n  title: Fixed\n", "utf8");
    const page = await proxy(request("/", {}));
    expect(page.status).toBe(200);
    expect(passedThrough(page)).toBe(true);
    const api = await proxy(request("/api/apps", { session: admin }));
    expect(passedThrough(api)).toBe(true);
  });
});
