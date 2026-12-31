import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession, staleSession } from "@/lib/testing/routes";
import { newInstance, SECRET_PLACEHOLDER } from "@/lib/schema";

// An API widget's "Test" (#302): header references only reach the widget's
// own saved URL, and the answer carries the raw response beside the view.
let route: typeof import("./route");
let session: string;

const saved = {
  ...newInstance("api", "api-1"),
  url: "http://saved.lan/stats",
  headers: [{ name: "Authorization", value: "Bearer ${API_TOKEN}" }],
  fields: [{ label: "Users", path: "$.users", unit: "" }],
};

// One whose header holds its secret itself, which the admin's form shows
// as a placeholder.
const stored = {
  ...newInstance("api", "api-2"),
  url: "http://saved.lan/other",
  headers: [{ name: "Authorization", value: "Bearer stored-secret" }],
  fields: [{ label: "Users", path: "$.users", unit: "" }],
};

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  session = await adminSession();
  const { replaceWidgets } = await import("@/lib/config");
  await replaceWidgets([saved, stored]);
});

const test = (widget: unknown, auth = true) =>
  route.POST(request("/api/widgets/test", { method: "POST", body: { widget }, session: auth ? session : undefined }));

// The Authorization header each request sent, read off the stubbed fetch.
function stubFetch(body: unknown = { users: 42 }) {
  const sent: (string | null)[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Headers(init?.headers).get("Authorization"));
      return Response.json(body);
    })
  );
  return sent;
}

describe("POST /api/widgets/test", () => {
  it("requires a session, and an API widget", async () => {
    expect((await test(saved, false)).status).toBe(401);
    expect((await test(newInstance("notes", "n"))).status).toBe(400);
  });

  it("answers with the raw response and the mapped view", async () => {
    vi.stubEnv("API_TOKEN", "t0k");
    const sent = stubFetch();
    const res = await test({ ...saved, url: "http://saved.lan/stats/" });
    const out = await res.json();
    expect(sent[0]).toBe("Bearer t0k");
    expect(out.ok).toBe(true);
    expect(out.raw).toContain('"users": 42');
    expect(out.view).toMatchObject({ display: "stat", value: "42" });
  });

  // #1518: whether or not the card can be shown.
  it("says which paths reach a list, and how many it has", async () => {
    stubFetch({ users: [1, 2], teams: [] });
    const list = { of: 0, path: "$.users", count: 2 };
    expect(await (await test(saved)).json()).toMatchObject({ ok: true, lists: [list] });
    const rows = { ...saved, display: "kv", fields: [saved.fields[0], { label: "", path: "$.teams.length()", unit: "" }] };
    expect(await (await test(rows)).json()).toMatchObject({ ok: false, lists: [list], error: expect.stringContaining("Leave out the brackets") });
    stubFetch();
    expect((await (await test(saved)).json()).lists).toEqual([]);
  });

  it("expands nothing for a typed URL, or another widget's", async () => {
    vi.stubEnv("API_TOKEN", "t0k");
    let sent = stubFetch();
    await test({ ...saved, url: "http://evil.example/" });
    expect(sent[0]).toBe("Bearer");
    sent = stubFetch();
    await test({ ...saved, id: "api-2" });
    expect(sent[0]).toBe("Bearer");
  });

  it("expands nothing when the typed request differs from the saved one beyond its URL (#378)", async () => {
    vi.stubEnv("API_TOKEN", "t0k");
    let sent = stubFetch();
    await test({ ...saved, headers: [...saved.headers, { name: "X-Extra", value: "${API_TOKEN}" }] });
    expect(sent[0]).toBe("Bearer");
    sent = stubFetch();
    await test({ ...saved, method: "POST", body: "${API_TOKEN}" });
    expect(sent[0]).toBe("Bearer");
  });

  it("reports a path that doesn't map, with the raw response", async () => {
    stubFetch({ other: 1 });
    const out = await (await test({ ...saved, fields: [{ label: "x", path: "a[", unit: "" }] })).json();
    expect(out.ok).toBe(false);
    expect(out.raw).toContain("other");
    expect(out.error).toBeTruthy();
  });

  // A stored header value sent to another address is a secret re-pointed:
  // a session alone can't have it sent there without confirming who it is
  // (#378), as a save can't.
  describe("a stored header sent somewhere new", () => {
    const asForm = (url: string) => ({ ...stored, url, headers: [{ name: "Authorization", value: SECRET_PLACEHOLDER }] });
    const as = (widget: unknown, who: string) => route.POST(request("/api/widgets/test", { method: "POST", body: { widget }, session: who }));

    it("asks a session that hasn't confirmed lately, and sends nothing", async () => {
      const stale = await adminSession();
      await staleSession(stale);
      const sent = stubFetch();
      const res = await as(asForm("http://elsewhere.example/x"), stale);
      expect(res.status).toBe(403);
      expect((await res.json()).reauthRequired).toBe(true);
      expect(sent).toEqual([]);
    });

    it("sends it once the session has confirmed, and to its own address without asking", async () => {
      let sent = stubFetch();
      expect((await as(asForm("http://elsewhere.example/x"), session)).status).toBe(200);
      expect(sent).toEqual(["Bearer stored-secret"]);
      const stale = await adminSession();
      await staleSession(stale);
      sent = stubFetch();
      expect((await as(asForm("http://saved.lan/other"), stale)).status).toBe(200);
      expect(sent).toEqual(["Bearer stored-secret"]);
    });

    it("asks at its own address too, in another request than the saved one", async () => {
      const stale = await adminSession();
      await staleSession(stale);
      const sent = stubFetch();
      const res = await as({ ...asForm("http://saved.lan/other"), method: "POST", body: "{}" }, stale);
      expect(res.status).toBe(403);
      expect(sent).toEqual([]);
    });

    it("doesn't ask for a header typed in the form", async () => {
      const stale = await adminSession();
      await staleSession(stale);
      const sent = stubFetch();
      expect((await as({ ...stored, url: "http://elsewhere.example/x", headers: [{ name: "Authorization", value: "Bearer typed" }] }, stale)).status).toBe(200);
      expect(sent).toEqual(["Bearer typed"]);
    });
  });
});
