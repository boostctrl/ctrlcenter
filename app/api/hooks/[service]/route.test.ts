import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, params } from "@/lib/testing/routes";
import { pendingHeld, pendingWebhookDigests, resetWebhookDigest } from "@/lib/webhook-digest";
import { log } from "@/lib/log";
import { resetAlertState } from "@/lib/alert-state";

// Inbound webhooks (#204, #289): a public route gated only by its token. One
// webhook channel is seeded so a relayed event has somewhere to go, and the
// burst window is on (#346) so an episode import is held while a Test is not.
let POST: typeof import("./route").POST;
let configPath: string;

// The scratch config, with the given alert channels (and webhook settings
// over the defaults: the window on, Sonarr and Radarr enabled).
const seed = (channels: unknown[], webhooks: Record<string, unknown> = {}) =>
  fs.writeFile(
    configPath,
    YAML.dump({
      settings: {
        alerts: { channels },
        webhooks: {
          enabled: true,
          digestSeconds: 60,
          sonarr: { enabled: true, token: "s3cret-token" },
          radarr: { enabled: true, token: "r4darr-token" },
          ...webhooks,
        },
      },
    }),
    "utf8"
  );
const CHANNELS = [{ id: "c1", type: "webhook", url: "https://hook.test" }];

beforeAll(async () => {
  configPath = await useScratchConfig();
  await seed(CHANNELS);
  ({ POST } = await import("./route"));
});

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  resetWebhookDigest();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const hook = (service: string, token: string, body: unknown = { eventType: "Test" }) =>
  POST(
    request(`/api/hooks/${service}?token=${token}`, {
      method: "POST",
      body,
      headers: { "sec-fetch-site": "cross-site", "x-forwarded-for": "203.0.113.9" },
    }),
    params({ service })
  );

describe("POST /api/hooks/[service]", () => {
  it("404s a service that doesn't exist", async () => {
    expect((await hook("plex", "x")).status).toBe(404);
  });

  it("gives one uniform 401 for a wrong token or a disabled service", async () => {
    expect((await hook("sonarr", "wrong")).status).toBe(401);
    expect((await hook("radarr", "s3cret-token")).status).toBe(401);
    expect((await hook("seerr", "s3cret-token")).status).toBe(401);
  });

  it("groups by the saved scope: everything from an app, or everything (#359)", async () => {
    const episode = {
      eventType: "Download",
      series: { id: 1, title: "The Bear" },
      episodes: [{ id: 101, seasonNumber: 4, episodeNumber: 1, title: "Ep 1" }],
      episodeFile: { quality: "WEBDL-1080p", size: 1024 ** 3 },
    };
    const grab = { eventType: "Grab", series: { id: 2, title: "Silo" }, episodes: [{ id: 201, seasonNumber: 3, episodeNumber: 1 }], release: {} };
    const movie = { eventType: "Grab", movie: { id: 9, title: "Dune", year: 2026 }, release: {} };
    await seed(CHANNELS, { digestScope: "app" });
    expect(await (await hook("sonarr", "s3cret-token", episode)).json()).toEqual({ ok: true, queued: true });
    expect(await (await hook("sonarr", "s3cret-token", grab)).json()).toEqual({ ok: true, queued: true });
    expect(await (await hook("radarr", "r4darr-token", movie)).json()).toEqual({ ok: true, queued: true });
    expect(pendingWebhookDigests()).toEqual([
      { key: "sonarr|", count: 2 },
      { key: "radarr|", count: 1 },
    ]);
    resetWebhookDigest();
    await seed(CHANNELS, { digestScope: "all" });
    await hook("sonarr", "s3cret-token", episode);
    await hook("radarr", "r4darr-token", movie);
    expect(pendingWebhookDigests()).toEqual([{ key: "*", count: 2 }]);
    expect(fetchMock).not.toHaveBeenCalled();
    await seed(CHANNELS);
  });

  it("accepts the right token from another origin (no session, no CSRF gate)", async () => {
    const res = await hook("sonarr", "s3cret-token");
    expect(res.status).toBeLessThan(300);
  });

  it("relays a sender's Test at once, never holding it (#346)", async () => {
    const res = await hook("sonarr", "s3cret-token");
    expect(await res.json()).toEqual({ ok: true, delivered: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://hook.test");
    expect(pendingWebhookDigests()).toEqual([]);
  });

  it("hands the parser the service's saved application URL (#352)", async () => {
    await seed(CHANNELS, { seerr: { enabled: true, token: "seerr-token", url: "https://seerr.lan" } });
    const res = await hook("seerr", "seerr-token", { notification_type: "TEST_NOTIFICATION" });
    expect(await res.json()).toEqual({ ok: true, delivered: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toMatchObject({ url: "https://seerr.lan" });
    await seed(CHANNELS);
  });

  it("holds an episode import for the burst digest instead of relaying it (#346)", async () => {
    const res = await hook("sonarr", "s3cret-token", {
      eventType: "Download",
      series: { id: 1, title: "The Bear" },
      episodes: [{ id: 101, seasonNumber: 4, episodeNumber: 1, title: "Ep 1" }],
      episodeFile: { quality: "WEBDL-1080p", size: 1024 ** 3 },
    });
    expect(await res.json()).toEqual({ ok: true, queued: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(pendingWebhookDigests()).toEqual([{ key: "sonarr||Download|1", count: 1 }]);
  });

  it("sends a held burst merged once its window passes, through the channels as saved then (#346)", async () => {
    vi.useFakeTimers();
    const episode = (n: number) => ({
      eventType: "Download",
      series: { id: 1, title: "The Bear" },
      episodes: [{ id: 100 + n, seasonNumber: 4, episodeNumber: n, title: `Ep ${n}` }],
      episodeFile: { quality: "WEBDL-1080p", size: 1024 ** 3 },
    });
    expect(await (await hook("sonarr", "s3cret-token", episode(1))).json()).toEqual({ ok: true, queued: true });
    expect(await (await hook("sonarr", "s3cret-token", episode(2))).json()).toEqual({ ok: true, queued: true });
    expect(pendingWebhookDigests()).toEqual([{ key: "sonarr||Download|1", count: 2 }]);
    await vi.advanceTimersByTimeAsync(60_000);
    // The delivery re-reads the config (real file I/O) before it posts.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe("https://hook.test");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.title).toBe("Sonarr imported 2 episodes of The Bear (S04E01-E02)");
    expect(pendingWebhookDigests()).toEqual([]);

    // The channel removed while the burst was pending: nothing goes out.
    const info = vi.spyOn(log, "info").mockImplementation(() => undefined);
    fetchMock.mockClear();
    expect(await (await hook("sonarr", "s3cret-token", episode(3))).json()).toEqual({ ok: true, queued: true });
    await seed([]);
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(() =>
      expect(info).toHaveBeenCalledWith("webhook digest dropped: no alert channel configured", { service: "sonarr" })
    );
    expect(fetchMock).not.toHaveBeenCalled();
    await seed(CHANNELS);
  });

  it("relays an event at once when the digest store is full (its 64 groups pending)", async () => {
    const episode = (sid: number) => ({
      eventType: "Download",
      series: { id: sid, title: `Series ${sid}` },
      episodes: [{ id: sid * 10, seasonNumber: 1, episodeNumber: 1 }],
      episodeFile: { quality: "WEBDL-1080p", size: 1 },
    });
    for (let sid = 1; sid <= 64; sid += 1) {
      expect(await (await hook("sonarr", "s3cret-token", episode(sid))).json()).toEqual({ ok: true, queued: true });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    const res = await hook("sonarr", "s3cret-token", episode(65));
    expect(await res.json()).toEqual({ ok: true, delivered: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://hook.test");
    expect(pendingWebhookDigests()).toHaveLength(64);
  });
});

// #928: "delivered" says whether a channel took it. A sender's Test that no
// channel could send fails, so its Test button says so; a real event is
// still accepted, since Sonarr and Radarr switch a notification off after
// errors.
describe("POST /api/hooks/[service] when the channels fail (#928)", () => {
  const imported = {
    eventType: "Download",
    series: { id: 1, title: "The Bear" },
    episodes: [{ id: 101, seasonNumber: 4, episodeNumber: 1, title: "Ep 1" }],
    episodeFile: { quality: "WEBDL-1080p", size: 1024 ** 3 },
  };
  afterEach(async () => {
    resetAlertState();
    await seed(CHANNELS);
  });

  it("fails a Test that every channel refused, saying where to look", async () => {
    await seed([{ id: "refuses", type: "webhook", url: "https://refuses.test" }]);
    fetchMock.mockResolvedValue(new Response(null, { status: 400 }));
    vi.spyOn(log, "warn").mockImplementation(() => undefined);
    const res = await hook("sonarr", "s3cret-token");
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      ok: false,
      delivered: false,
      queued: false,
      error: "No alert channel could send it. Admin → Alerts shows why.",
    });
  });

  it("fails a Test the channel is kept to try again, and says it's queued", async () => {
    await seed([{ id: "down", type: "webhook", url: "https://down.test" }]);
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    vi.spyOn(log, "warn").mockImplementation(() => undefined);
    const res = await hook("sonarr", "s3cret-token");
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ ok: false, delivered: false, queued: true });
  });

  it("accepts a real event no channel took, without calling it delivered", async () => {
    await seed([{ id: "refuses", type: "webhook", url: "https://refuses.test" }], { digestSeconds: 0 });
    fetchMock.mockResolvedValue(new Response(null, { status: 400 }));
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    const res = await hook("sonarr", "s3cret-token", imported);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, delivered: false });
    expect(warn).toHaveBeenCalledWith("webhook not delivered by any channel", { service: "sonarr", outcomes: "failed" });
  });

  it("calls it delivered when one channel of two took it", async () => {
    await seed([
      { id: "refuses", type: "webhook", url: "https://refuses.test" },
      { id: "takes", type: "webhook", url: "https://takes.test" },
    ]);
    fetchMock.mockImplementation(async (url: string) => new Response(null, { status: url === "https://takes.test" ? 204 : 400 }));
    vi.spyOn(log, "warn").mockImplementation(() => undefined);
    const res = await hook("sonarr", "s3cret-token");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, delivered: true });
  });

  it("sends a Test through quiet hours, as one from here is (#1398)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-10T23:30:00Z"));
    await seed([{ id: "phone", type: "webhook", url: "https://phone.test", quiet: { enabled: true, start: "23:00", end: "07:00" } }]);
    vi.spyOn(log, "warn").mockImplementation(() => undefined);
    vi.spyOn(log, "info").mockImplementation(() => undefined);
    const res = await hook("sonarr", "s3cret-token");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, delivered: true });
    expect(fetchMock).toHaveBeenCalled();
  });
});

// #541: a channel in its quiet hours holds a relayed event and gets it, with
// whatever else it held, when the window ends — through the saved config.
describe("POST /api/hooks/[service] during a channel's quiet hours (#541)", () => {
  const QUIET = { enabled: true, start: "23:00", end: "07:00" };
  const episode = (n: number) => ({
    eventType: "Download",
    series: { id: 1, title: "The Bear" },
    episodes: [{ id: 100 + n, seasonNumber: 4, episodeNumber: n, title: `Ep ${n}` }],
    episodeFile: { quality: "WEBDL-1080p", size: 1024 ** 3 },
  });
  const health = { eventType: "Health", level: "error", message: "Indexers unavailable due to failures", type: "IndexerStatusCheck" };

  it("holds the event on the quiet channel, sends it on the other, and sums the night up in the morning", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-10T23:30:00Z"));
    await seed(
      [
        { id: "phone", type: "webhook", url: "https://phone.test", quiet: QUIET },
        { id: "desk", type: "webhook", url: "https://desk.test" },
      ],
      { digestSeconds: 0 }
    );
    // Two episodes of a season, hours apart, and a health issue.
    expect(await (await hook("sonarr", "s3cret-token", episode(1))).json()).toEqual({ ok: true, delivered: true });
    await vi.advanceTimersByTimeAsync(2 * 3_600_000);
    await hook("sonarr", "s3cret-token", episode(2));
    await hook("sonarr", "s3cret-token", health);
    // The channel that isn't quiet got each as it came.
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["https://desk.test", "https://desk.test", "https://desk.test"]);
    expect(pendingHeld()).toEqual([{ channel: "phone", events: 3, due: Date.parse("2026-06-11T07:00:00Z") }]);

    fetchMock.mockClear();
    await vi.advanceTimersByTimeAsync(5.5 * 3_600_000);
    // The delivery re-reads the config (real file I/O) before it posts.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe("https://phone.test");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.title).toBe("2 updates during quiet hours");
    // The two episodes merged as a burst would have merged them.
    expect(body.message).toContain("Sonarr imported 2 episodes of The Bear (S04E01-E02)");
    expect(body.message).toContain("Indexers unavailable");
    expect(pendingHeld()).toEqual([]);
  });

  it("sends the morning's summary nowhere when its channel was removed in the night", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-10T23:30:00Z"));
    await seed([{ id: "phone", type: "webhook", url: "https://phone.test", quiet: QUIET }], { digestSeconds: 0 });
    await hook("sonarr", "s3cret-token", episode(1));
    expect(pendingHeld()).toHaveLength(1);
    await seed(CHANNELS);
    const info = vi.spyOn(log, "info").mockImplementation(() => undefined);
    await vi.advanceTimersByTimeAsync(8 * 3_600_000);
    await vi.waitFor(() =>
      expect(info).toHaveBeenCalledWith("quiet hours: summary dropped, its channel is gone or off", { channel: "phone" })
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/hooks/[service] with a webhook per integration (#801)", () => {
  // Two Sonarrs, each with its own token; the first's is the one the type
  // had before, moved to it when the config is read.
  const seedIntegrations = (integrations: unknown[], webhooks: Record<string, unknown> = {}) =>
    fs.writeFile(
      configPath,
      YAML.dump({
        settings: {
          alerts: { channels: CHANNELS },
          webhooks: { enabled: true, digestSeconds: 60, sonarr: { enabled: true, token: "s3cret-token" }, ...webhooks },
        },
        integrations,
      }),
      "utf8"
    );
  const SONARRS = [
    { id: "sonarr", type: "sonarr", url: "http://sonarr.lan:8989" },
    { id: "sonarr-4k", type: "sonarr", name: "Sonarr 4K", url: "https://sonarr4k.example.com", webhook: { enabled: true, token: "four-k-token" } },
    { id: "sonarr-off", type: "sonarr", webhook: { enabled: false, token: "off-token" } },
  ];
  const episode = {
    eventType: "Download",
    series: { id: 1, title: "The Bear" },
    episodes: [{ id: 101, seasonNumber: 4, episodeNumber: 1, title: "Ep 1" }],
    episodeFile: { quality: "WEBDL-1080p", size: 1024 ** 3 },
  };
  const relayed = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body as string) as { title: string; url?: string };

  afterAll(() => seed(CHANNELS));

  it("keeps the address already pasted working, now the first Sonarr's", async () => {
    await seedIntegrations(SONARRS);
    expect((await hook("sonarr", "s3cret-token")).status).toBe(200);
    // The type's own entry is gone: the token is the integration's alone.
    const { readConfigInternal } = await import("@/lib/config");
    const config = await readConfigInternal();
    expect(config.integrations[0].webhook).toMatchObject({ enabled: true, token: "s3cret-token" });
    expect(config.settings.webhooks.sonarr.token).toBe("");
  });

  it("names the integration that posted, and links to its address", async () => {
    await seedIntegrations(SONARRS);
    await hook("sonarr", "four-k-token");
    expect(relayed(0).title).toMatch(/^Sonarr 4K /);
    expect(relayed(0).url).toBe("https://sonarr4k.example.com");
    await hook("sonarr", "s3cret-token", { eventType: "Test", instanceName: "Sonarr" });
    expect(relayed(1).title).toMatch(/^Sonarr /);
    expect(relayed(1).url).toBe("http://sonarr.lan:8989");
  });

  it("keeps two Sonarrs' bursts apart, though both call themselves Sonarr", async () => {
    await seedIntegrations(SONARRS);
    await hook("sonarr", "s3cret-token", episode);
    await hook("sonarr", "four-k-token", episode);
    expect(pendingWebhookDigests()).toEqual([
      { key: "sonarr@sonarr||Download|1", count: 1 },
      { key: "sonarr-4k@sonarr||Download|1", count: 1 },
    ]);
  });

  it("gives the same 401 for a webhook turned off, a token of another type, and one regenerated", async () => {
    await seedIntegrations(SONARRS);
    expect((await hook("sonarr", "off-token")).status).toBe(401);
    expect((await hook("radarr", "four-k-token")).status).toBe(401);
    // Regenerating the first Sonarr's token closes the old address: it
    // isn't left open in the type's old entry.
    const { mutate } = await import("@/lib/config/store");
    await mutate((c) => {
      c.integrations[0] = { ...c.integrations[0], webhook: { enabled: true, token: "fresh-token", url: "" } };
    });
    expect((await hook("sonarr", "s3cret-token")).status).toBe(401);
    expect((await hook("sonarr", "fresh-token")).status).toBe(200);
    await seedIntegrations(SONARRS, { enabled: false });
    expect((await hook("sonarr", "four-k-token")).status).toBe(401);
  });

  it("closes the old address too when the token changes before anything has read the file", async () => {
    await seedIntegrations(SONARRS);
    const { mutate } = await import("@/lib/config/store");
    await mutate((c) => {
      c.integrations[0] = { ...c.integrations[0], webhook: { enabled: true, token: "fresh-token", url: "" } };
    });
    const file = YAML.load(await fs.readFile(configPath, "utf8")) as { settings: { webhooks: { sonarr?: { token?: string } } } };
    expect(file.settings.webhooks.sonarr?.token ?? "").toBe("");
    expect((await hook("sonarr", "s3cret-token")).status).toBe(401);
  });
});
