import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig } from "@/lib/testing/routes";
import type { PublicConfig } from "@/lib/api-auth";
import type { Viewing } from "@/lib/visibility";
import { asWho, seenBy } from "@/lib/testing/access";

// /media, as the route draws it (#840's review): on for everyone, with every
// integration chosen for it switched off, a visitor is told it isn't there,
// as the menu doesn't offer it; an admin is still told what it needs.
let configPath: string;
let MediaRoutePage: typeof import("./MediaPage").MediaRoutePage;

beforeAll(async () => {
  configPath = await useScratchConfig();
  ({ MediaRoutePage } = await import("./MediaPage"));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function write(plex: { enabled: boolean }, media: { enabled?: boolean; who?: "members" | "everyone" } = {}) {
  await fs.writeFile(
    configPath,
    YAML.dump({
      settings: { media: { enabled: true, who: "everyone", integrations: ["plex"], ...media } },
      integrations: [{ id: "plex", type: "plex", url: "http://plex.media.test:32400", apiKey: "k", ...plex }],
    }),
    "utf8"
  );
}
// Each as their permission set has them, with the page for `who` (#1183).
const as = (viewer: Viewing | null, who: "members" | "everyone") =>
  ({ viewer, isAdmin: viewer?.isAdmin ?? false, access: seenBy(viewer, who), signedInAccess: asWho("member", who) }) as unknown as PublicConfig;
const visitor = (who: "members" | "everyone" = "everyone") => as(null, who);
const admin = as({ account: { id: "root", groups: [] }, isAdmin: true }, "everyone");
const notFound = { digest: expect.stringMatching(/;404$/) };
const signIn = { digest: expect.stringMatching(/^NEXT_REDIRECT;\w+;\/login\?next=%2Fmedia;/) };
const member = as({ account: { id: "sam", groups: [] }, isAdmin: false }, "members");

// The maintainer's choice (#840): a household's shared link, opened signed
// out, asks them to sign in and comes back, while the page is for members
// and something feeds it, though that tells a stranger it's there.
// Anything else they may not open stays "not found".
describe("/media for a visitor who isn't signed in", () => {
  it("sends them to sign in, and back to it, while it's for members and something feeds it", async () => {
    await write({ enabled: true }, { who: "members" });
    await expect(MediaRoutePage({ pub: visitor("members"), bar: null })).rejects.toMatchObject(signIn);
  });
  it("is not found while nothing feeds it, or it's off", async () => {
    await write({ enabled: false }, { who: "members" });
    await expect(MediaRoutePage({ pub: visitor("members"), bar: null })).rejects.toMatchObject(notFound);
    await write({ enabled: true }, { who: "members", enabled: false });
    await expect(MediaRoutePage({ pub: visitor("members"), bar: null })).rejects.toMatchObject(notFound);
    await write({ enabled: false }, { who: "everyone" });
    await expect(MediaRoutePage({ pub: visitor(), bar: null })).rejects.toMatchObject(notFound);
  });
  it("is theirs while it's for everyone", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("fetch failed"))));
    await write({ enabled: true }, { who: "everyone" });
    const page = await MediaRoutePage({ pub: visitor(), bar: null });
    expect(page.props.rows.recent.fed).toBe(true);
  });
  it("never sends a signed-in member to sign in: one who may not open it gets not found", async () => {
    await write({ enabled: false }, { who: "members" });
    await expect(MediaRoutePage({ pub: member, bar: null })).rejects.toMatchObject(notFound);
    await write({ enabled: true }, { who: "members", enabled: false });
    await expect(MediaRoutePage({ pub: member, bar: null })).rejects.toMatchObject(notFound);
  });
});

describe("/media with nothing feeding it", () => {
  it("is not found for a visitor while the one chosen is switched off", async () => {
    await write({ enabled: false });
    await expect(MediaRoutePage({ pub: visitor(), bar: null })).rejects.toMatchObject(notFound);
  });
  it("is the visitor's once it's switched on", async () => {
    // Plex isn't there to answer: the page is drawn saying so.
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("fetch failed"))));
    await write({ enabled: true });
    const page = await MediaRoutePage({ pub: visitor(), bar: null });
    expect(page.props.rows.recent).toMatchObject({ fed: true, unread: true });
  });
  it("still answers an admin, saying the chosen one is switched off", async () => {
    await write({ enabled: false });
    const page = await MediaRoutePage({ pub: admin, bar: null });
    expect(page.props).toMatchObject({ isAdmin: true, chosen: true });
    expect(page.props.rows.recent.fed).toBe(false);
  });
});
