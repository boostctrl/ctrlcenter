import { describe, expect, it } from "vitest";
import { embedPolicy } from "./csp";
import { embedFollows, embedOrigin, embedProblem, embedSandbox, embedVersion, letsFrame, sameHost } from "./embed";
import { newInstance, widgetInstanceSchema, widgetInstancesUpdateSchema, widgetInstancesUpdateSchemaFor, type InstanceOf } from "./schema";

const embed = (over: Partial<InstanceOf<"embed">> = {}) => ({ ...newInstance("embed", "e"), ...over });

describe("the address a policy names", () => {
  it("is the page's own, port and all", () => {
    expect(embedOrigin("http://nas:3000/d/solar?kiosk#top")).toBe("http://nas:3000");
    expect(embedOrigin(" https://Grafana.Home.lan/ ")).toBe("https://grafana.home.lan");
    expect(embedOrigin("http://192.168.1.5:8096")).toBe("http://192.168.1.5:8096");
    expect(embedOrigin("http://my_nas")).toBe("http://my_nas");
  });

  // All of these are addresses to a URL parser.
  it("is never one a policy would read as more than that", () => {
    for (const url of ["http://*", "https://*.lan/", "http://*:8080", "http://a;script-src", "http://a,b", "http://a'b", "http://$h", "http://[::1]/", "http://user:pw@nas/"]) {
      expect(URL.canParse(url), url).toBe(true);
      expect(embedOrigin(url), url).toBeNull();
      expect(embedProblem(url), url).not.toBeNull();
    }
    for (const url of ["", "nas", "javascript:alert(1)", "data:text/html,x", "ftp://nas/", "//nas/"]) expect(embedOrigin(url), url).toBeNull();
  });

  it("is the one thing a frame's policy lets in, by name", () => {
    const rules = embedPolicy("https://grafana.home.lan", "n").split("; ");
    expect(rules).toContain("frame-src https://grafana.home.lan");
    expect(rules).toContain("default-src 'none'");
    expect(rules).toContain("frame-ancestors 'self'");
    expect(rules.join("; ")).not.toMatch(/\*|unsafe/);
  });
});

describe("a card's settings", () => {
  const saves = (w: unknown, stored: InstanceOf<"embed">[] = []) => widgetInstancesUpdateSchemaFor(stored).safeParse([w]);

  it("hold an address a frame can have, or none yet", () => {
    expect(saves(embed()).success).toBe(true);
    expect(saves(embed({ url: "https://grafana.home.lan/d/solar" })).success).toBe(true);
    for (const url of ["javascript:alert(1)", "http://*", "http://a;b", "http://[::1]/", "grafana"]) expect(saves(embed({ url })).success, url).toBe(false);
    expect(saves(embed({ url: "http://user:pw@nas/" })).error?.issues[0].message).toMatch(/name and password/);
    // One written by hand saves as it is, and shows nothing.
    const written = embed({ url: "http://*" });
    expect(saves({ ...written, title: "Named" }, [written]).success).toBe(true);
  });

  it("allow nothing until it's ticked, and nothing they don't know", () => {
    expect(widgetInstanceSchema.parse({ id: "e", type: "embed" })).toMatchObject({ url: "", allow: [] });
    expect(widgetInstanceSchema.parse({ id: "e", type: "embed", allow: ["scripts", "top-navigation", 3] })).toMatchObject({ allow: ["scripts"] });
    expect(widgetInstancesUpdateSchema.safeParse([{ id: "e", type: "embed" }]).success).toBe(true);
  });
});

describe("the frame's sandbox", () => {
  it("has what's ticked and nothing else", () => {
    expect(embedSandbox([], false)).toBe("");
    expect(embedSandbox(["scripts"], false)).toBe("allow-scripts");
    const all = embedSandbox(["scripts", "storage", "forms", "popups"], false).split(" ");
    expect(all).toEqual(["allow-scripts", "allow-same-origin", "allow-forms", "allow-popups", "allow-popups-to-escape-sandbox"]);
  });

  it("keeps storage from a page at this site's own address", () => {
    expect(embedSandbox(["scripts", "storage"], true)).toBe("allow-scripts");
  });
});

it("a frame's address changes with the page and what it's allowed, and with nothing else", () => {
  const w = embed({ url: "http://nas/", allow: ["scripts"] });
  expect(embedVersion(w)).toBe(embedVersion({ ...w, title: "Other" } as typeof w));
  expect(embedVersion(w)).not.toBe(embedVersion({ ...w, url: "http://nas/a" }));
  expect(embedVersion(w)).not.toBe(embedVersion({ ...w, allow: [] }));
});

it("follows a redirect at the same address, or up to https there", () => {
  const follows = (from: string, to: string) => embedFollows(new URL(from), new URL(to));
  expect(follows("http://nas:3000/", "http://nas:3000/login")).toBe(true);
  expect(follows("http://nas/", "https://nas/")).toBe(true);
  expect(follows("https://nas/", "http://nas/")).toBe(false);
  expect(follows("http://nas:3000/", "https://nas:3000/")).toBe(false);
  expect(follows("http://nas/", "http://nas:8080/")).toBe(false);
  expect(follows("https://app.lan/", "https://auth.lan/")).toBe(false);
});

describe("whether a page lets itself be framed", () => {
  const page = "https://app.home.lan";
  const by = "https://home.lan";
  const lets = (policy: string | null, frameOptions: string | null = null, at = page, who = by) => letsFrame({ policy, frameOptions }, at, who);

  it("does when it says nothing of it", () => {
    expect(lets(null)).toBe(true);
    expect(lets("default-src 'self'; frame-src 'none'")).toBe(true);
    expect(lets(null, "")).toBe(true);
  });

  it("goes by X-Frame-Options", () => {
    expect(lets(null, "DENY")).toBe(false);
    expect(lets(null, "sameorigin")).toBe(false);
    expect(lets(null, "SAMEORIGIN, SAMEORIGIN")).toBe(false);
    expect(lets(null, "SAMEORIGIN, ALLOWALL")).toBe(false);
    // As browsers do with ones they don't know, or no longer do.
    expect(lets(null, "ALLOW-FROM https://home.lan")).toBe(true);
    expect(lets(null, "ALLOWALL")).toBe(true);
    expect(lets(null, "SAMEORIGIN", by)).toBe(true);
  });

  it("goes by its policy before that, every one of them", () => {
    expect(lets("frame-ancestors https://home.lan", "DENY")).toBe(true);
    expect(lets("default-src 'self'; Frame-Ancestors 'none'")).toBe(false);
    expect(lets("frame-ancestors")).toBe(false);
    expect(lets("frame-ancestors 'self'")).toBe(false);
    expect(lets("frame-ancestors 'self'", null, by)).toBe(true);
    expect(lets("frame-ancestors *, frame-ancestors 'none'")).toBe(false);
    expect(lets("frame-ancestors *")).toBe(true);
  });

  it("reads who the policy names", () => {
    const named = (source: string, who = by, at = page) => lets(`frame-ancestors 'self' ${source}`, null, at, who);
    expect(named("home.lan")).toBe(true);
    expect(named("https:")).toBe(true);
    expect(named("http://home.lan")).toBe(true);
    expect(named("https://other.lan")).toBe(false);
    expect(named("*.home.lan")).toBe(false);
    expect(named("*.home.lan", "https://dash.home.lan")).toBe(true);
    expect(named("*.home.lan", "https://dashhome.lan")).toBe(false);
    expect(named("https://home.lan:8443")).toBe(false);
    expect(named("https://home.lan:*", "https://home.lan:8443")).toBe(true);
    expect(named("home.lan", "https://home.lan:8443")).toBe(false);
    // With no scheme said, the page's own.
    expect(named("home.lan", "http://home.lan")).toBe(false);
    expect(named("home.lan", "http://home.lan", "http://app.home.lan")).toBe(true);
    expect(named("192.168.1.5:3000", "http://192.168.1.5:3000", "http://192.168.1.5:8080")).toBe(true);
  });
});

describe("whether an address is this site's own", () => {
  it("goes by the host and its port, however the proxy writes them", () => {
    for (const as of ["https://dash.test", "http://dash.test", "http://dash.test:443", "https://DASH.test:443", "http://dash.test:80"]) expect(sameHost("https://dash.test", as), as).toBe(true);
    for (const as of ["https://wiki.dash.test", "https://dash.test:8443", "https://dash.test.evil.test"]) expect(sameHost("https://dash.test", as), as).toBe(false);
    expect(sameHost("http://192.168.1.5:3000", "http://192.168.1.5:8123")).toBe(false);
  });
});
