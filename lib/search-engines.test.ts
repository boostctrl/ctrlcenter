import { beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { adminSession, request, useScratchConfig } from "@/lib/testing/routes";

// Asking search engines not to list the site (#1421).
let proxy: typeof import("@/proxy").proxy;
let config: typeof import("@/lib/config");
let configPath: string;
let admin: string;

beforeAll(async () => {
  configPath = await useScratchConfig();
  await fs.rm(configPath, { force: true });
  vi.stubEnv("ADMIN_PASSWORD", "correct horse battery");
  config = await import("@/lib/config");
  ({ proxy } = await import("@/proxy"));
});

const robots = async (path: string, session?: string, method = "GET") => (await proxy(request(path, { session, method }))).headers.get("x-robots-tag");

describe("asking search engines not to list the site", () => {
  it("is on for a new install", async () => {
    expect((await config.readConfigInternal()).settings.hideFromSearchEngines).toBe(true);
    expect(YAML.load(await fs.readFile(configPath, "utf8"))).toMatchObject({ settings: { hideFromSearchEngines: true } });
    admin = await adminSession();
  });

  it("is said in the headers of every page, one that sends elsewhere included", async () => {
    for (const path of ["/", "/status", "/b/home", "/admin/login", "/no-such-page"]) expect(await robots(path), path).toBe("noindex, nofollow");
    expect(await robots("/", undefined, "HEAD")).toBe("noindex, nofollow");
    // Sent on to sign in.
    expect(await robots("/admin")).toBe("noindex, nofollow");
    expect(await robots("/admin", admin)).toBe("noindex, nofollow");
  });

  it("isn't for an install that was there before, or once it's off", async () => {
    await fs.writeFile(configPath, "schemaVersion: 3\nsettings:\n  title: Lab\n  setupComplete: true\n", "utf8");
    expect((await config.readConfigInternal()).settings.hideFromSearchEngines).toBe(false);
    expect(await robots("/")).toBeNull();
    await config.updateSettings({ hideFromSearchEngines: true } as Parameters<typeof config.updateSettings>[0]);
    expect(await robots("/")).toBe("noindex, nofollow");
    await config.updateSettings({ hideFromSearchEngines: false } as Parameters<typeof config.updateSettings>[0]);
    expect(await robots("/")).toBeNull();
  });
});
