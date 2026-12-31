import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { useScratchConfig, request, adminSession, otherAdminSession, staleSession } from "@/lib/testing/routes";
import { FOUNDING_ACCOUNT_ID, SECRET_PLACEHOLDER, integrationSchema, type Integration, type MarkedIntegration } from "@/lib/schema";

// #1529: two admins with one integration's editor open, over the real route and
// config file.
let route: typeof import("./route");
let config: typeof import("@/lib/config");
let session: string;

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  config = await import("@/lib/config");
  session = await adminSession();
});

const KEY = "0123456789abcdef";
const START = integrationSchema.parse({ id: "tv", type: "sonarr", name: "Sonarr", url: "http://sonarr.lan:8989", apiKey: KEY });
beforeEach(() => config.replaceIntegrations([START]));

const stored = async (id = "tv") => (await config.readConfigInternal()).integrations.find((i) => i.id === id);
// The integration as an admin's page opens on it.
const opened = async (): Promise<MarkedIntegration> => config.integrationsForAdmin((await config.readConfigInternal()).integrations)[0];
const put = (body: unknown, as = session) => route.PUT(request("/api/integrations", { method: "PUT", body, session: as }));
const save = (was: MarkedIntegration, change: Partial<Integration>, as?: string) => put({ upsert: [{ ...was, ...change }], was: [was] }, as);
const answer = async (res: Response) => ({ status: res.status, body: (await res.json()) as { error?: string; changed?: string[]; now?: MarkedIntegration & MarkedIntegration[] } });

describe("PUT /api/integrations with what it was changed from", () => {
  it("keeps both of two sent at once that change different things", async () => {
    const was = await opened();
    const all = await Promise.all([
      save(was, { name: "Series" }),
      save(was, { url: "http://nas.lan:8989" }),
      save(was, { alertOn: ["health"] }),
      save(was, { enabled: false }),
    ]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(await stored()).toMatchObject({ name: "Series", url: "http://nas.lan:8989", alertOn: ["health"], enabled: false, apiKey: KEY });
  });

  it("takes one of two sent at once that change the same thing, and tells the other", async () => {
    const was = await opened();
    const names = ["Series", "Shows"];
    const both = await Promise.all(names.map((name) => save(was, { name, enabled: false }).then(answer)));
    const [first, second] = both[0].status === 200 ? both : both.toReversed();
    const [won, lost] = both[0].status === 200 ? names : names.toReversed();
    expect(first).toMatchObject({ status: 200, body: { now: [{ name: won, apiKey: SECRET_PLACEHOLDER }] } });
    expect(second).toMatchObject({ status: 409, body: { error: "This was changed elsewhere since you opened it here", changed: ["name"], now: { id: "tv", name: won } } });
    expect(await stored()).toMatchObject({ name: won });
    // All of the second waits, not only what both changed.
    const refused = await answer(await save(was, { name: lost, url: "http://nas.lan:8989" }));
    expect(refused.status).toBe(409);
    expect(await stored()).toMatchObject({ url: START.url });
    // Answered with "Keep mine", it's made from what was shown.
    expect((await save(refused.body.now!, { name: lost, url: "http://nas.lan:8989" })).status).toBe(200);
    expect(await stored()).toMatchObject({ name: lost, enabled: false, url: "http://nas.lan:8989", apiKey: KEY });
  });

  it("asks about a key typed here that was changed there, and says no more of either", async () => {
    const was = await opened();
    expect((await save(was, { apiKey: "their-new-key-1" })).status).toBe(200);
    // The same one typed twice too: an answer would say it's right.
    for (const typed of ["our-new-key-22", "their-new-key-1", KEY]) {
      const { status, body } = await answer(await save(was, { apiKey: typed, name: "Series" }));
      expect([status, body.changed]).toEqual([409, ["signIn"]]);
      expect(body.now).toMatchObject({ apiKey: SECRET_PLACEHOLDER, name: "Sonarr" });
      expect(JSON.stringify(body)).not.toMatch(/their-new|our-new|0123456789/);
    }
    expect(await stored()).toMatchObject({ apiKey: "their-new-key-1", name: "Sonarr" });
  });

  it("keeps a key changed there when this one only has its placeholder, and marks it as another", async () => {
    const was = await opened();
    await save(was, { apiKey: "their-new-key-1" });
    const { status, body } = await answer(await save(was, { name: "Series" }));
    expect(status).toBe(200);
    expect(await stored()).toMatchObject({ apiKey: "their-new-key-1", name: "Series" });
    expect(body.now![0].apiKey).toBe(SECRET_PLACEHOLDER);
    expect(body.now![0].marks!.apiKey).not.toBe(was.marks!.apiKey);
    // The same key, the same mark.
    expect((await opened()).marks).toEqual(body.now![0].marks);
  });

  it("goes by a user and its password as one", async () => {
    await config.replaceIntegrations([integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://qb.lan", username: "admin", password: "a-long-password" })]);
    const was = await opened();
    expect((await save(was, { username: "media" })).status).toBe(200);
    expect((await answer(await save(was, { password: "another-password" }))).body.changed).toEqual(["signIn"]);
  });

  it("takes a mark from before a restart, or none, as no change there", async () => {
    const was = await opened();
    await save(was, { apiKey: "their-new-key-1" });
    for (const marks of [{ apiKey: "before.AAAAAAAAAAAAAAAAAAAAAA" }, undefined, { apiKey: 7 } as never]) {
      expect((await save({ ...was, marks }, { apiKey: "our-new-key-22" })).status).toBe(200);
      expect(await stored()).toMatchObject({ apiKey: "our-new-key-22" });
    }
  });

  it("doesn't take a default for a change", async () => {
    const seerr = integrationSchema.parse({ id: "ask", type: "seerr", url: "http://seerr.lan", apiKey: KEY, alertOn: ["waiting"] });
    await config.replaceIntegrations([seerr]);
    const was = await opened();
    // Said in full there, and by leaving it out here.
    const { alertOver } = await import("@/lib/services/ids").then((m) => ({ alertOver: { waiting: m.alertOverCount(seerr, "waiting") } }));
    await config.replaceIntegrations([{ ...seerr, alertOver, offlineAllowed: 0, openUrl: "" }]);
    expect((await save(was, { alertOn: [] })).status).toBe(200);
    expect((await stored("ask"))?.alertOn ?? []).toEqual([]);
  });

  it("says one was disconnected, and leaves it so", async () => {
    const was = await opened();
    expect((await put({ remove: ["tv"] })).status).toBe(200);
    expect(await answer(await save(was, { name: "Series" }))).toEqual({ status: 404, body: { error: "Not found" } });
    expect(await stored()).toBeUndefined();
  });

  it("asks to confirm what this save changes, and not what was changed there", async () => {
    const was = await opened();
    await save(was, { url: "http://nas.lan:8989" });
    const stale = await adminSession();
    await staleSession(stale);
    expect((await save(was, { name: "Series" }, stale)).status).toBe(200);
    const { status, body } = await answer(await save(await opened(), { apiKey: "our-new-key-22" }, stale));
    expect([status, body]).toMatchObject([403, { reauthRequired: true }]);
    expect(await stored()).toMatchObject({ name: "Series", url: "http://nas.lan:8989", apiKey: KEY });
  });

  it("leaves actions another admin turned on meanwhile on, for one who couldn't", async () => {
    await config.activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
    await config.replaceIntegrations([integrationSchema.parse({ id: "pt", type: "portainer", url: "http://pt.lan", apiKey: KEY })]);
    const was = await opened();
    expect((await save(was, { allowActions: true })).status).toBe(200);
    const ada = await otherAdminSession("ada");
    expect((await save(was, { name: "Containers" }, ada)).status).toBe(200);
    expect(await stored("pt")).toMatchObject({ name: "Containers", allowActions: true });
    // Pointed elsewhere by them, it's off, as ever.
    expect((await save(await opened(), { url: "http://other.lan" }, ada)).status).toBe(200);
    expect(await stored("pt")).toMatchObject({ url: "http://other.lan", allowActions: false });
  });

  it("keeps an inbound webhook's address made anew there, and asks where both did", async () => {
    await config.replaceIntegrations([{ ...START, webhook: { enabled: true, token: "first-token-111", url: "" } }]);
    const was = await opened();
    const hook = (token: string) => ({ webhook: { enabled: true, token, url: "" } });
    expect((await save(was, hook("their-token-22"))).status).toBe(200);
    expect((await save(was, { name: "Series" })).status).toBe(200);
    const { body } = await answer(await save(was, hook("our-token-3333")));
    expect(body.changed).toEqual(["webhook"]);
    expect(JSON.stringify(body)).not.toMatch(/-token-/);
    expect(await stored()).toMatchObject({ name: "Series", ...hook("their-token-22") });
  });

  // #801: the page shows it as that integration's before it has said so.
  it("takes a type's webhook from before as the one its first integration has by now", async () => {
    await config.replaceIntegrations([{ ...START, webhook: { enabled: true, token: "moved-token-1", url: "" } }]);
    const { webhook: _, ...was } = await opened();
    void _;
    expect((await save(was, { webhook: { enabled: false, token: SECRET_PLACEHOLDER, url: "" } })).status).toBe(200);
    expect((await stored())?.webhook).toEqual({ enabled: false, token: "moved-token-1", url: "" });
  });

  it("replaces one whole without it, as it always did", async () => {
    const was = await opened();
    await save(was, { name: "Series", enabled: false });
    expect(await answer(await put({ upsert: [{ ...was, url: "http://nas.lan:8989" }] }))).toEqual({ status: 200, body: { ok: true } });
    expect(await stored()).toMatchObject({ name: "Sonarr", enabled: true, url: "http://nas.lan:8989", apiKey: KEY });
  });

  it("answers with one that's new as it's stored", async () => {
    const { status, body } = await answer(await put({ upsert: [{ ...START, id: "tv-2", name: "Anime" }], was: [] }));
    expect([status, body.now!.map((i: MarkedIntegration) => [i.id, i.name, i.apiKey])]).toEqual([200, [["tv-2", "Anime", SECRET_PLACEHOLDER]]]);
  });

  it("refuses one it can't compare with", async () => {
    expect((await put({ upsert: [await opened()], was: [{ name: "No id" }] })).status).toBe(400);
    expect((await put({ upsert: [await opened()], was: "x" })).status).toBe(400);
    // What isn't as an integration is changes nothing there.
    expect((await put({ upsert: [{ ...(await opened()), name: "Series" }], was: [{ id: "tv", type: "nope" }] })).status).toBe(200);
    expect(await stored()).toMatchObject({ name: "Series", apiKey: KEY });
  });
});
