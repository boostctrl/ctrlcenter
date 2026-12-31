import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession, staleSession } from "@/lib/testing/routes";
import { integrationSchema, SECRET_PLACEHOLDER } from "@/lib/schema";

// "Test connection" (#300): env references and the legacy variable only reach
// the saved URL of the integration being edited.
let route: typeof import("./route");
let session: string;

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  session = await adminSession();
  const { replaceIntegrations } = await import("@/lib/config");
  await replaceIntegrations([
    integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://saved.lan:8989", apiKey: "${S_KEY}" }),
    integrationSchema.parse({ id: "radarr", type: "radarr", url: "http://saved.lan:7878", apiKey: "stored-radarr-key" }),
  ]);
});

const probe = (body: Record<string, unknown>) =>
  route.POST(request("/api/monitor/test", { method: "POST", body: { service: "sonarr", ...body }, session }));

// The key the probe sent, read off the stubbed fetch.
function stubFetch() {
  const keys: (string | null)[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      keys.push(new Headers(init?.headers).get("X-Api-Key"));
      return Response.json({ version: "4.0" });
    })
  );
  return keys;
}

describe("POST /api/monitor/test", () => {
  it("expands references for the integration's own saved URL", async () => {
    vi.stubEnv("S_KEY", "from-env");
    const keys = stubFetch();
    await probe({ integration: "sonarr", url: "http://saved.lan:8989/", apiKey: "${S_KEY}" });
    expect(keys[0]).toBe("from-env");
  });

  it("expands nothing for a typed URL, or another integration's", async () => {
    vi.stubEnv("S_KEY", "from-env");
    vi.stubEnv("CTRLCENTER_SONARR_KEY", "legacy");
    let keys = stubFetch();
    await probe({ integration: "sonarr", url: "http://evil.example", apiKey: "${S_KEY}" });
    expect(keys[0]).toBe("");
    keys = stubFetch();
    await probe({ integration: "new-one", url: "http://saved.lan:8989", apiKey: "${S_KEY}" });
    expect(keys[0]).toBe("");
  });

  // A field that names a variable isn't blank, whatever the service says of
  // the empty key it's sent (#1506).
  describe("a key held in a variable", () => {
    beforeAll(async () => {
      const { replaceIntegrations, getSiteConfig } = await import("@/lib/config");
      const add = (o: Record<string, unknown>) => integrationSchema.parse(o);
      await replaceIntegrations([
        ...(await getSiteConfig()).integrations,
        add({ id: "paperless", type: "paperless", url: "http://paper.lan", apiKey: "${PAPERLESS_TOKEN}" }),
        add({ id: "nextcloud", type: "nextcloud", url: "http://cloud.lan", username: "${NC_USER}", password: "${NC_PASS}" }),
      ]);
    });
    const refuse = (status = 401) => vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status })));
    const said = async (body: Record<string, unknown>) => ((await (await probe(body)).json()) as { error?: string }).error;
    const paperless = { service: "paperless", integration: "paperless", url: "http://paper.lan", apiKey: SECRET_PLACEHOLDER };

    it("says which variable isn't set, by a key or a sign-in, from a lighter integration or a full one", async () => {
      vi.stubEnv("S_KEY", "");
      vi.stubEnv("CTRLCENTER_SONARR_KEY", "");
      refuse();
      expect(await said(paperless)).toBe("The variable PAPERLESS_TOKEN isn't set: give it to CtrlCenter's container, as its sign-in is read from it");
      expect(await said({ service: "nextcloud", integration: "nextcloud", url: "http://cloud.lan", username: "${NC_USER}", password: SECRET_PLACEHOLDER })).toBe(
        "The variables NC_USER and NC_PASS aren't set: give them to CtrlCenter's container, as its sign-in is read from them"
      );
      expect(await said({ integration: "sonarr", url: "http://saved.lan:8989", apiKey: "${S_KEY}" })).toMatch(/^The variable S_KEY isn't set/);
    });

    it("still calls one that's set and wrong refused, and one that isn't needed nothing", async () => {
      vi.stubEnv("PAPERLESS_TOKEN", "wrong");
      refuse();
      expect(await said(paperless)).toMatch(/^Sign-in refused/);
      vi.stubEnv("PAPERLESS_TOKEN", "");
      refuse(503);
      expect(await said(paperless)).toBe("HTTP 503");
      stubFetch();
      vi.stubEnv("S_KEY", "");
      expect(await said({ integration: "sonarr", url: "http://saved.lan:8989", apiKey: "${S_KEY}" })).toBeUndefined();
    });

    it("says to save an address first, where a variable isn't read, set or not", async () => {
      vi.stubEnv("PAPERLESS_TOKEN", "right");
      refuse();
      const words = "A variable is read only for a saved address: save this one, then test it again to check PAPERLESS_TOKEN";
      expect(await said({ service: "paperless", url: "http://new.lan", apiKey: "${PAPERLESS_TOKEN}" })).toBe(words);
      expect(await said({ service: "paperless", url: "http://new.lan", apiKey: "typed" })).toMatch(/^Sign-in refused/);
    });
  });

  // A stored key, the form's placeholder, sent to an address it isn't
  // saved for is a key re-pointed: a session alone can't have it sent
  // there without confirming who it is (#366), as a save can't.
  describe("a stored key sent somewhere new", () => {
    const radarr = (url: string, apiKey: string, as = session) =>
      route.POST(request("/api/monitor/test", { method: "POST", body: { service: "radarr", integration: "radarr", url, apiKey }, session: as }));

    it("asks a session that hasn't confirmed lately, and sends nothing", async () => {
      const stale = await adminSession();
      await staleSession(stale);
      const keys = stubFetch();
      const res = await radarr("http://elsewhere.example", SECRET_PLACEHOLDER, stale);
      expect(res.status).toBe(403);
      expect((await res.json()).reauthRequired).toBe(true);
      expect(keys).toEqual([]);
    });

    it("sends it once the session has confirmed", async () => {
      const seen: string[] = [];
      vi.stubGlobal("fetch", vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
        seen.push(`${String(u).split("/api")[0]} ${new Headers(init?.headers).get("X-Api-Key")}`);
        return Response.json({ version: "5.0" });
      }));
      expect((await radarr("http://elsewhere.example", SECRET_PLACEHOLDER)).status).toBe(200);
      expect(seen).toEqual(["http://elsewhere.example stored-radarr-key"]);
    });

    it("asks at its own address too, sent as another user or with the certificate unchecked", async () => {
      const stale = await adminSession();
      await staleSession(stale);
      const keys = stubFetch();
      const at = (extra: Record<string, unknown>) =>
        route.POST(request("/api/monitor/test", { method: "POST", body: { service: "radarr", integration: "radarr", url: "http://saved.lan:7878", apiKey: SECRET_PLACEHOLDER, ...extra }, session: stale }));
      expect((await at({ allowInsecureTls: true })).status).toBe(403);
      expect((await at({ username: "someone" })).status).toBe(403);
      expect(keys).toEqual([]);
    });

    it("doesn't ask for its own saved address, or for a key typed in the form", async () => {
      const stale = await adminSession();
      await staleSession(stale);
      stubFetch();
      expect((await radarr("http://saved.lan:7878/", SECRET_PLACEHOLDER, stale)).status).toBe(200);
      expect((await radarr("http://elsewhere.example", "typed-key", stale)).status).toBe(200);
    });
  });
});
