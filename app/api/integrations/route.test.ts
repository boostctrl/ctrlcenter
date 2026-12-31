import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession, staleSession, otherAdminSession, latestAuditEntry } from "@/lib/testing/routes";
import { integrationSchema } from "@/lib/schema";
import { MAX_INTEGRATIONS } from "@/lib/schema/integrations";
import { FOUNDING_ACCOUNT_ID } from "@/lib/schema";

// Integrations (#300): the admin replaces the whole list.
let route: typeof import("./route");
let session: string;

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  session = await adminSession();
});

const put = (body: unknown, auth = true) =>
  route.PUT(request("/api/integrations", { method: "PUT", body, session: auth ? session : undefined }));
const sonarr = (id: string) => integrationSchema.parse({ id, type: "sonarr", url: "http://s", apiKey: "secret" });

describe("PUT /api/integrations", () => {
  it("requires a session", async () => {
    expect((await put([], false)).status).toBe(401);
  });

  it("rejects a repeated id, an unknown type or a bad id", async () => {
    expect((await put([sonarr("a"), sonarr("a")])).status).toBe(400);
    expect((await put([{ ...sonarr("a"), type: "not-a-service" }])).status).toBe(400);
    expect((await put([{ ...sonarr("a"), id: "a b" }])).status).toBe(400);
    // One past the limit says so in words (#1136).
    const over = await put(Array.from({ length: MAX_INTEGRATIONS + 1 }, (_, i) => sonarr(`s${i}`)));
    expect(over.status).toBe(400);
    expect(JSON.stringify(await over.json())).toContain(`CtrlCenter keeps ${MAX_INTEGRATIONS} integrations, and has them`);
  });

  it("saves two of a type and never echoes the credentials", async () => {
    const res = await put([sonarr("sonarr"), sonarr("sonarr-4k")]);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const { readConfigInternal } = await import("@/lib/config");
    expect((await readConfigInternal()).integrations.map((i) => i.id)).toEqual(["sonarr", "sonarr-4k"]);
  });

  it("takes a disconnected one's tiles off every board, and leaves the others' (#1138)", async () => {
    const { readConfigInternal } = await import("@/lib/config");
    const { mutate } = await import("@/lib/config/store");
    const { boardSchema, newInstance } = await import("@/lib/schema");
    await put([sonarr("one"), sonarr("two")]);
    const before = await readConfigInternal();
    await mutate((c) => {
      c.widgets.push({ ...newInstance("integration", "t1"), integration: "one" }, { ...newInstance("integration", "t2"), integration: "two" }, newInstance("integration", "none"));
      c.boards.push(boardSchema.parse({ id: "x", name: "X", layout: { sections: [{ widget: "t1" }, { widget: "t2" }, { widget: "none" }] } }));
    });
    expect((await put({ remove: ["one"] })).status).toBe(200);
    const now = await readConfigInternal();
    expect(now.widgets.slice(before.widgets.length).map((w) => w.id)).toEqual(["t2", "none"]);
    expect(now.boards.at(-1)!.layout.sections.map((r) => r.widget)).toEqual(["t2", "none"]);
    await mutate((c) => {
      c.widgets = before.widgets;
      c.boards = before.boards;
    });
  });

  it("credits a credential change to the admin who made it (#457)", async () => {
    const ada = await otherAdminSession("ada");
    const res = await route.PUT(
      request("/api/integrations", { method: "PUT", body: [sonarr("audit-check")], session: ada })
    );
    expect(res.status).toBe(200);
    expect(await latestAuditEntry()).toMatchObject({ kind: "integration.changed", account: "ada" });
  });

  // #768: "Integration address or credentials changed" didn't say which.
  it("names the integrations whose address or credentials changed", async () => {
    const [a, b] = [sonarr("named-a"), sonarr("named-b")];
    expect((await put([a, b])).status).toBe(200);
    expect((await put([a, { ...b, apiKey: "a-new-key" }])).status).toBe(200);
    // By the label the admin sees: the second Sonarr.
    expect(await latestAuditEntry()).toMatchObject({ kind: "integration.changed", detail: "Sonarr 2" });
  });

  // #916: renaming the first of two unnamed ones made the second take its
  // name. The second keeps its numbered name, from what's stored: an
  // address changed in another tab meanwhile stays, and asks nothing.
  it("keeps another's numbered name when a rename would shift it, from what's stored", async () => {
    const abs = (id: string, url: string) => integrationSchema.parse({ id, type: "audiobookshelf", url });
    expect((await put([abs("abs-a", "http://a"), abs("abs-b", "http://b")])).status).toBe(200);
    const { readConfigInternal } = await import("@/lib/config");
    // Another tab moves the second meanwhile.
    expect((await put({ upsert: [abs("abs-b", "http://b2")] })).status).toBe(200);
    // A session past its re-auth window: a rename alone mustn't ask.
    const stale = await adminSession();
    await staleSession(stale);
    const res = await route.PUT(
      request("/api/integrations", { method: "PUT", body: { upsert: [{ ...abs("abs-a", "http://a"), name: "Books" }] }, session: stale })
    );
    expect(res.status).toBe(200);
    expect((await readConfigInternal()).integrations.map((i) => [i.id, i.name, i.url])).toEqual([
      ["abs-a", "Books", "http://a"],
      ["abs-b", "Audiobookshelf 2", "http://b2"],
    ]);
  });

  it("stores the actions opt-in off while two-factor authentication is off (#367)", async () => {
    const qb = integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://q", username: "u", password: "p", allowActions: true });
    expect((await put([qb])).status).toBe(200);
    const { readConfigInternal, activateTotp } = await import("@/lib/config");
    expect((await readConfigInternal()).integrations[0].allowActions).toBe(false);
    // With the factor on, the opt-in is kept.
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
    expect((await put([qb])).status).toBe(200);
    expect((await readConfigInternal()).integrations[0].allowActions).toBe(true);
  });

  // #1089: each admin's own second factor, not the founding admin's (on since
  // the test above). One without can turn actions off but not on, and a save
  // of theirs keeps what another admin turned on.
  it("keeps what's on, and turns nothing on, for an admin with no second factor of their own", async () => {
    const qb = integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://q", username: "u", password: "p", allowActions: true });
    const pt = integrationSchema.parse({ id: "pt", type: "portainer", url: "http://p", apiKey: "k", allowActions: false });
    expect((await put([qb, pt])).status).toBe(200);
    const ada = await otherAdminSession("ada");
    const putAs = (body: unknown) => route.PUT(request("/api/integrations", { method: "PUT", body, session: ada }));
    const { readConfigInternal } = await import("@/lib/config");
    const stored = async () => (await readConfigInternal()).integrations.map((i) => [i.id, i.allowActions]);
    expect((await putAs([{ ...qb, name: "Downloads" }, { ...pt, allowActions: true }])).status).toBe(200);
    expect(await stored()).toEqual([
      ["qb", true],
      ["pt", false],
    ]);
    expect((await putAs([{ ...qb, allowActions: false }, pt])).status).toBe(200);
    expect(await stored()).toEqual([
      ["qb", false],
      ["pt", false],
    ]);
  });

  it("turns actions off on the session alone, but asks to confirm turning them on (#366)", async () => {
    // Settings clears the opt-in from its draft when the second factor goes
    // off (#384); that save must not prompt for the password.
    const { integrationsForAdmin, replaceIntegrations, readConfigInternal } = await import("@/lib/config");
    const { verifySessionId } = await import("@/lib/auth");
    const { markReauth } = await import("@/lib/sessions");
    const { REAUTH_WINDOW_MS } = await import("@/lib/reauth");
    const qb = integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://q", username: "u", password: "p", allowActions: true });
    await replaceIntegrations([qb]);
    const stale = await adminSession();
    const id = await verifySessionId(stale, (await readConfigInternal()).auth);
    if (!id) throw new Error("no session");
    await markReauth(id, Date.now() - REAUTH_WINDOW_MS - 1);
    const putStale = (body: unknown) => route.PUT(request("/api/integrations", { method: "PUT", body, session: stale }));
    const [shown] = integrationsForAdmin([qb]);
    expect((await putStale([{ ...shown, allowActions: false }])).status).toBe(200);
    expect((await readConfigInternal()).integrations[0].allowActions).toBe(false);
    expect((await putStale([shown])).status).toBe(403);
  });
});

// #1483: its link shows what the variable holds, so naming one is confirmed
// and recorded as a change of the address is. A plain address is only a link.
describe("PUT /api/integrations with an address to open", () => {
  it("asks to confirm one that names a variable, when it's new or changed", async () => {
    const { readConfigInternal } = await import("@/lib/config");
    const { SECRET_PLACEHOLDER } = await import("@/lib/schema");
    const opens = (openUrl?: string, over = {}) => ({ ...sonarr("opens"), apiKey: SECRET_PLACEHOLDER, ...over, ...(openUrl === undefined ? {} : { openUrl }) });
    const stored = async () => (await readConfigInternal()).integrations.find((i) => i.id === "opens")?.openUrl;
    expect((await put([opens(undefined, { apiKey: "secret" })])).status).toBe(200);
    const stale = await adminSession();
    await staleSession(stale);
    const putStale = (body: unknown) => route.PUT(request("/api/integrations", { method: "PUT", body, session: stale }));
    // A plain one, new, changed or taken away, asks nothing.
    for (const plain of ["https://sonarr.example.com", "https://tv.example.com/", undefined]) {
      expect((await putStale([opens(plain)])).status).toBe(200);
      expect(await stored()).toBe(plain);
    }
    for (const named of ["${SOME_KEY}", "https://sonarr.example.com/${SOME_KEY}"]) {
      expect((await putStale([opens(named)])).status).toBe(403);
      expect((await putStale({ upsert: [opens(named)] })).status).toBe(403);
      expect(await stored()).toBeUndefined();
    }
    // One that's new, with nothing else on it to ask about.
    const bare = integrationSchema.parse({ id: "bare", type: "sonarr", openUrl: "${SOME_KEY}" });
    expect((await putStale({ upsert: [bare] })).status).toBe(403);
    // Once confirmed, it's saved and in the log, and another change to the
    // same integration doesn't ask again.
    expect((await put([opens("${NAS_URL}")])).status).toBe(200);
    expect(await stored()).toBe("${NAS_URL}");
    expect(await latestAuditEntry()).toMatchObject({ kind: "integration.changed", detail: "Sonarr" });
    expect((await putStale([opens("${NAS_URL}", { name: "Series" })])).status).toBe(200);
    expect((await putStale([opens("${OTHER_URL}", { name: "Series" })])).status).toBe(403);
    expect((await putStale([opens("https://sonarr.example.com", { name: "Series" })])).status).toBe(200);
  });
});

describe("PUT /api/integrations with a Docker host's ports", () => {
  it("asks to confirm an address that names a variable, and saves a plain one", async () => {
    const docker = (portsHost?: string) =>
      integrationSchema.parse({ id: "docker", type: "docker", url: "tcp://socket-proxy:2375", ...(portsHost === undefined ? {} : { portsHost }) });
    expect((await put([docker()])).status).toBe(200);
    const stale = await adminSession();
    await staleSession(stale);
    const putStale = (body: unknown) => route.PUT(request("/api/integrations", { method: "PUT", body, session: stale }));
    expect((await putStale([docker("192.168.1.10")])).status).toBe(200);
    expect((await putStale([docker("${DOCKER_HOST_IP}")])).status).toBe(403);
    expect((await put([docker("${DOCKER_HOST_IP}")])).status).toBe(200);
    expect(await latestAuditEntry()).toMatchObject({ kind: "integration.changed" });
    expect((await putStale([docker("${DOCKER_HOST_IP}")])).status).toBe(200);
    expect((await putStale([docker("192.168.1.10")])).status).toBe(200);
  });
});

describe("PUT /api/integrations with the admin's placeholders (#382)", () => {
  it("keeps the stored key when the placeholder comes back, without asking to confirm", async () => {
    const { SECRET_PLACEHOLDER } = await import("@/lib/schema");
    const { readConfigInternal } = await import("@/lib/config");
    expect((await put([sonarr("keep")])).status).toBe(200);
    const stale = await adminSession();
    await staleSession(stale);
    const saved = await route.PUT(
      request("/api/integrations", { method: "PUT", body: [{ ...sonarr("keep"), apiKey: SECRET_PLACEHOLDER, enabled: false }], session: stale })
    );
    expect(saved.status).toBe(200);
    expect((await readConfigInternal()).integrations.find((i) => i.id === "keep")).toMatchObject({ apiKey: "secret", enabled: false });
  });

  it("saves no key for one that was disconnected meanwhile, not the placeholder", async () => {
    const { SECRET_PLACEHOLDER } = await import("@/lib/schema");
    const { readConfigInternal } = await import("@/lib/config");
    expect((await put([sonarr("keep")])).status).toBe(200);
    // A tab from before "gone" was disconnected still has it, with its key hidden.
    expect((await put([sonarr("keep"), { ...sonarr("gone"), apiKey: SECRET_PLACEHOLDER }])).status).toBe(200);
    expect((await readConfigInternal()).integrations.find((i) => i.id === "gone")).toMatchObject({ apiKey: "" });
  });

  it("asks to confirm any key that was typed, the same as the stored one too", async () => {
    expect((await put([sonarr("typed")])).status).toBe(200);
    const stale = await adminSession();
    await staleSession(stale);
    const putStale = (body: unknown) => route.PUT(request("/api/integrations", { method: "PUT", body, session: stale }));
    for (const apiKey of ["secret", "another"]) {
      expect((await putStale([{ ...sonarr("typed"), apiKey }])).status).toBe(403);
      expect((await putStale({ upsert: [{ ...sonarr("typed"), apiKey }] })).status).toBe(403);
      expect((await putStale({ upsert: [{ ...sonarr("typed"), apiKey }], was: [sonarr("typed")] })).status).toBe(403);
    }
    // The others in the list aren't sent, so theirs ask nothing.
    expect((await putStale({ order: ["typed"] })).status).toBe(200);
  });
});

describe("PUT /api/integrations with a patch (#396)", () => {
  it("applies an edit by id and keeps an integration added in another tab", async () => {
    expect((await put([sonarr("one")])).status).toBe(200);
    const { readConfigInternal } = await import("@/lib/config");
    // Another tab adds a second one.
    expect((await put([sonarr("one"), sonarr("two")])).status).toBe(200);
    // This tab, from before that: renames the first with a patch.
    const res = await put({ upsert: [{ ...sonarr("one"), name: "Main" }] });
    expect(res.status).toBe(200);
    // The second keeps the name it went by, which the rename would have
    // shifted to "Sonarr" (#916).
    expect((await readConfigInternal()).integrations.map((i) => [i.id, i.name])).toEqual([["one", "Main"], ["two", "Sonarr 2"]]);
    expect((await put({ remove: ["two"], order: ["one"] })).status).toBe(200);
    expect((await readConfigInternal()).integrations.map((i) => i.id)).toEqual(["one"]);
  });
});
