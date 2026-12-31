import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";

// The icon picker's list (#1370), which the server gets from the CDN.
let route: typeof import("./route");
let admin: string;
let sam: string;
const answers: Record<string, unknown> = {
  "homarr-labs/dashboard-icons@main/tree.json": { svg: ["plex.svg"], png: ["plex.png", "ghost.png"] },
  "selfhst/icons@main/index.json": [{ Reference: "apprise", SVG: "Yes", Light: "Yes", Dark: "Yes" }, { Reference: "zigbee2mqtt", SVG: "No" }],
};
const cdn = vi.fn<(url: string) => Promise<Response>>(async (url) => {
  const file = url.replace("https://cdn.jsdelivr.net/gh/", "");
  return answers[file] ? Response.json(answers[file]) : new Response("no", { status: 404 });
});

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  admin = await adminSession();
  sam = await memberSession("sam");
});
beforeEach(() => vi.stubGlobal("fetch", cdn));

const call = (session?: string) => route.GET(request("/api/icons/names", { session }));

describe("/api/icons/names", () => {
  it("is the admin's alone, and the CDN isn't asked for anyone else", async () => {
    expect((await call(sam)).status).toBe(401);
    expect((await call()).status).toBe(401);
    expect(cdn).not.toHaveBeenCalled();
  });

  it("says it has none when the list can't be had", async () => {
    vi.stubGlobal("fetch", async () => new Response("no", { status: 404 }));
    expect((await call(admin)).status).toBe(502);
  });

  // #1418: a set of its own that can't be had is left out.
  it("names each set's icons, drawings and those that are only a PNG, but not the files that are for a card", async () => {
    const index = answers["selfhst/icons@main/index.json"];
    delete answers["selfhst/icons@main/index.json"];
    const read = async () => ((await (await call(admin)).json()) as { sets: { id: string; names: string[]; also?: Record<string, string> }[] }).sets;
    const without = await read();
    expect(without.map((s) => s.id)).toEqual(["dashboard-icons", "mdi"]);
    expect(without[0].names).toEqual(["ghost", "plex"]);
    expect(without[1].names).toContain("printer");
    // With the other words Material's go by, for the search.
    expect(without.map((s) => s.also?.["washing-machine"]?.split(" ").includes("washer"))).toEqual([undefined, true]);
    answers["selfhst/icons@main/index.json"] = index;
    expect((await read())[1]).toEqual({ id: "selfhst", names: ["apprise", "zigbee2mqtt"] });
  });
});
