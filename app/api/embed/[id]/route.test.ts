import * as YAML from "js-yaml";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { TEST_ORIGIN, adminSession, memberSession, request, useScratchConfig } from "@/lib/testing/routes";

// The page an embed card frames (#1439): for whoever can see the card, under
// a policy that names the one address the card has.
let route: typeof import("./route");
let proxy: typeof import("@/proxy").proxy;
let admin: string;
let sam: string;
let kim: string;

const embed = (id: string, url: string, allow: string[] = []) => ({ id, type: "embed", title: `The "${id}" <page>`, url, allow });
beforeAll(async () => {
  await useScratchConfig(
    YAML.dump({
      widgets: [
        embed("solar", "https://graphs.lan/d?a=1&b=\"2\"", ["scripts", "storage"]),
        embed("family", "http://wiki.lan:8080/"),
        embed("infra", "http://nas.lan/"),
        embed("tucked", "http://tucked.lan/"),
        embed("nowhere", "http://nowhere.lan/"),
        embed("blank", ""),
        embed("any", "http://*/"),
        embed("own", `${TEST_ORIGIN}/wiki`, ["scripts", "storage"]),
        { id: "note", type: "notes" },
      ],
      boards: [
        { id: "home", name: "Home", layout: { sections: ["solar", "blank", "any", "own", "note"].map((widget) => ({ widget })).concat([{ widget: "tucked", hidden: true } as { widget: string }]) } },
        { id: "kin", name: "Kin", visibility: "private", audience: { groups: ["kin"] }, layout: { sections: [{ widget: "family" }] } },
        { id: "lab", name: "Lab", visibility: "private", layout: { sections: [{ widget: "infra" }] } },
      ],
      auth: { groups: [{ id: "kin", name: "Kin" }] },
    })
  );
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  ({ proxy } = await import("@/proxy"));
  admin = await adminSession();
  sam = await memberSession("sam");
  kim = await memberSession("kim", ["kin"]);
});

const get = (id: string, session?: string) => route.GET(request(`/api/embed/${id}`, { session }), { params: Promise.resolve({ id }) });
// The frame's attributes, as a browser reads them.
const NAMED: Record<string, string> = { "&quot;": '"', "&lt;": "<", "&gt;": ">", "&#39;": "'", "&amp;": "&" };
async function frameOf(res: Response): Promise<Record<string, string>> {
  const [, tag] = /<body><iframe ([^<>]*)><\/iframe><\/body>/.exec(await res.text())!;
  return Object.fromEntries([...tag.matchAll(/([a-z]+)="([^"]*)"/g)].map(([, name, value]) => [name, value.replace(/&[a-z#0-9]+;/g, (e) => NAMED[e])]));
}

describe("GET /api/embed/[id]", () => {
  it("is the page's frame, with what the card allows, under a policy that names its address alone", async () => {
    const res = await get("solar");
    expect(res.status).toBe(200);
    const policy = res.headers.get("content-security-policy")!;
    expect(policy).toMatch(/^default-src 'none'; .*; frame-src https:\/\/graphs\.lan; /);
    expect(policy).toContain("frame-ancestors 'self'");
    for (const other of ["wiki.lan", "nas.lan", "tucked.lan", "nowhere.lan", "*"]) expect(policy).not.toContain(other);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const frame = await frameOf(res);
    expect(frame.src).toBe('https://graphs.lan/d?a=1&b="2"');
    expect(frame.title).toBe('The "solar" <page>');
    expect(frame.sandbox).toBe("allow-scripts allow-same-origin");
    expect(frame.referrerpolicy).toBe("no-referrer");
  });

  it("allows nothing that isn't ticked, and never storage at this site's own address", async () => {
    expect((await frameOf(await get("family", kim))).sandbox).toBe("");
    expect((await frameOf(await get("own"))).sandbox).toBe("allow-scripts");
  });

  it("is there for whoever can see the card, and the same nothing for anyone else", async () => {
    expect((await get("family", kim)).status).toBe(200);
    expect((await get("infra", admin)).status).toBe(200);
    const said = await Promise.all(
      [["family", undefined], ["family", sam], ["infra", undefined], ["infra", kim], ["tucked", admin], ["nowhere", admin], ["blank", admin], ["any", admin], ["note", admin], ["never-was", admin]].map(async ([id, who]) => {
        const res = await get(id!, who);
        return [res.status, res.headers.get("content-security-policy"), await res.text()].join(" ");
      })
    );
    expect(new Set(said)).toEqual(new Set(["404 default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none' Not found"]));
  });

  // The proxy's policy goes out in place of a route's.
  it("has the last word on its policy, and the board's names no page", async () => {
    const sent = async (at: string) => (await proxy(request(at))).headers.get("content-security-policy");
    expect(await sent("/api/embed/solar")).toBeNull();
    for (const at of ["/", "/api/embed", "/api/embed/solar/x", "/b/kin"]) {
      const policy = await sent(at);
      expect(policy, at).toMatch(/^default-src 'self'; /);
      expect(policy, at).not.toMatch(/frame-src|graphs\.lan|wiki\.lan/);
    }
  });
});
