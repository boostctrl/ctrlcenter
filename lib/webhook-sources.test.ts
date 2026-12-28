import { describe, it, expect, vi, afterEach } from "vitest";
import { configSchema } from "./schema";
import { findWebhookSource } from "./webhook-sources";

// Which integration a webhook token belongs to (#801).
const config = (integrations: unknown[], webhooks: object = {}) =>
  configSchema.parse({ settings: { webhooks: { enabled: true, ...webhooks } }, integrations });

afterEach(() => vi.unstubAllEnvs());

describe("findWebhookSource", () => {
  const two = config([
    { id: "sonarr", type: "sonarr", url: "http://admin:hunter2@sonarr.lan:8989", webhook: { enabled: true, token: "one" } },
    { id: "sonarr-2", type: "sonarr", url: "${SONARR2_URL}", webhook: { enabled: true, token: "two" } },
    { id: "named", type: "sonarr", name: "Sonarr 4K", webhook: { enabled: true, token: "four-k", url: "https://4k.example.com" } },
    { id: "radarr", type: "radarr", webhook: { enabled: true, token: "r" } },
  ]);

  it("finds the integration by its token alone, among those of the type posted to", () => {
    expect(findWebhookSource(two, "sonarr", "four-k")).toEqual({ id: "named", name: "Sonarr 4K", label: "Sonarr 4K", url: "https://4k.example.com" });
    expect(findWebhookSource(two, "sonarr", "r")).toBeNull();
    expect(findWebhookSource(two, "sonarr", "")).toBeNull();
    expect(findWebhookSource(config(two.integrations, { enabled: false }), "sonarr", "one")).toBeNull();
  });

  it("leads where the integration opens (#1409), unless its webhook names an address", () => {
    const at = (over: object, apps: unknown[] = []) =>
      findWebhookSource(
        configSchema.parse({
          settings: { webhooks: { enabled: true } },
          integrations: [{ id: "sonarr", type: "sonarr", url: "http://sonarr:8989", webhook: { enabled: true, token: "one" }, ...over }],
          apps,
        }),
        "sonarr",
        "one"
      )!.url;
    expect(at({}, [{ id: "a", name: "Sonarr", url: "https://sonarr.example.com" }])).toBe("https://sonarr.example.com");
    expect(at({ openUrl: "https://tv.example.com" })).toBe("https://tv.example.com");
    expect(at({ openUrl: "https://tv.example.com", webhook: { enabled: true, token: "one", url: "https://4k.example.com" } })).toBe("https://4k.example.com");
  });

  it("takes no token the key couldn't open, though its ciphertext is in the file (#889)", () => {
    const sealed = "enc:v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const lost = config([{ id: "sonarr", type: "sonarr", webhook: { enabled: true, token: sealed } }]);
    expect(findWebhookSource(lost, "sonarr", sealed)).toBeNull();
  });

  it("leaves an unnamed one's name to the event, with its numbered label standing in", () => {
    vi.stubEnv("SONARR2_URL", "http://sonarr2.lan");
    expect(findWebhookSource(two, "sonarr", "one")).toMatchObject({ id: "sonarr", name: undefined, label: undefined });
    expect(findWebhookSource(two, "sonarr", "two")).toMatchObject({ id: "sonarr-2", name: undefined, label: "Sonarr 2", url: "http://sonarr2.lan" });
  });

  it("links to the integration's address without the user and password in it", () => {
    expect(findWebhookSource(two, "sonarr", "one")?.url).toBe("http://sonarr.lan:8989");
  });

  it("answers for a type's webhook from before, as the type", () => {
    const legacy = config([], { seerr: { enabled: true, token: "s", url: "https://seerr.lan" } });
    expect(findWebhookSource(legacy, "seerr", "s")).toEqual({ url: "https://seerr.lan" });
    expect(findWebhookSource(config([], { seerr: { enabled: false, token: "s" } }), "seerr", "s")).toBeNull();
  });
});
