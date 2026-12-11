import { describe, it, expect } from "vitest";
import { adoptLegacyWebhooks } from "./config-migrate-webhooks";
import { migrateConfig } from "./config-migrate";
import { configReadSchema } from "./schema";

// A webhook per integration (#801): the one set up for a type moves to the
// first integration of that type, so the address pasted into it keeps working.
const v3 = {
  schemaVersion: 3,
  settings: {
    webhooks: {
      enabled: true,
      digestSeconds: 30,
      sonarr: { enabled: true, token: "tok-sonarr", url: "https://sonarr.example.com" },
      radarr: { enabled: false, token: "tok-radarr" },
      seerr: { enabled: true, token: "tok-seerr" },
    },
  },
  integrations: [
    { id: "plex", type: "plex", url: "http://plex" },
    { id: "not an id!", type: "sonarr", url: "http://x" },
    { id: "sonarr-hd", type: "sonarr", name: "Sonarr HD", url: "http://s" },
    { id: "sonarr-4k", type: "sonarr", name: "Sonarr 4K", url: "http://s4" },
    { id: "radarr", type: "radarr", url: "http://r" },
  ],
};

type Out = { settings: { webhooks: Record<string, unknown> }; integrations: { id: string; webhook?: unknown }[] };

describe("adoptLegacyWebhooks (#801)", () => {
  it("moves each type's webhook, token and all, to the first integration of that type the read keeps", () => {
    const { value, changed } = adoptLegacyWebhooks(v3);
    expect(changed).toBe(true);
    const out = value as unknown as Out;
    // The row that won't parse is skipped over.
    expect(out.integrations.find((i) => i.id === "not an id!")?.webhook).toBeUndefined();
    expect(out.integrations.find((i) => i.id === "sonarr-hd")?.webhook).toEqual({
      enabled: true,
      token: "tok-sonarr",
      url: "https://sonarr.example.com",
    });
    expect(out.integrations.find((i) => i.id === "sonarr-4k")?.webhook).toBeUndefined();
    // Off stays off, with its token.
    expect(out.integrations.find((i) => i.id === "radarr")?.webhook).toEqual({ enabled: false, token: "tok-radarr" });
    // Never in two places; the rest of the settings stay.
    const webhooks = out.settings.webhooks as Record<string, unknown>;
    expect(webhooks.sonarr).toBeUndefined();
    expect(webhooks.radarr).toBeUndefined();
    expect(webhooks.digestSeconds).toBe(30);
    // Seerr has no integration yet: its webhook stays, and keeps working.
    expect(webhooks.seerr).toEqual({ enabled: true, token: "tok-seerr" });
  });

  it("moves a type's webhook once an integration of that type is added", () => {
    const once = adoptLegacyWebhooks(v3).value as typeof v3;
    const added = { ...once, integrations: [...once.integrations, { id: "seerr", type: "seerr", url: "http://o" }] };
    const out = adoptLegacyWebhooks(added).value as unknown as Out;
    expect(out.integrations.find((i) => i.id === "seerr")?.webhook).toEqual({ enabled: true, token: "tok-seerr" });
    expect((out.settings.webhooks as Record<string, unknown>).seerr).toBeUndefined();
  });

  it("never replaces an integration's own webhook", () => {
    const own = {
      ...v3,
      integrations: [{ id: "sonarr", type: "sonarr", url: "http://s", webhook: { enabled: true, token: "its-own" } }],
    };
    const { value } = adoptLegacyWebhooks(own);
    const out = value as typeof own;
    expect(out.integrations[0].webhook.token).toBe("its-own");
    expect((out.settings.webhooks as Record<string, unknown>).sonarr).toEqual(v3.settings.webhooks.sonarr);
  });

  it("is a no-op the second time, and on a config with nothing to move", () => {
    const once = adoptLegacyWebhooks(v3).value;
    expect(adoptLegacyWebhooks(once)).toEqual({ value: once, changed: false });
    expect(adoptLegacyWebhooks({ settings: { webhooks: { sonarr: { token: "" } } }, integrations: [{ id: "s", type: "sonarr" }] }).changed).toBe(false);
    expect(adoptLegacyWebhooks({ settings: {} }).changed).toBe(false);
    expect(adoptLegacyWebhooks("nope").changed).toBe(false);
  });

  it("runs in the chain, leaving the file at schema 3, and reads as the integration's webhook", () => {
    const { value, changed } = migrateConfig(v3);
    expect(changed).toBe(true);
    expect((value as { schemaVersion: number }).schemaVersion).toBe(3);
    const config = configReadSchema.parse(value);
    expect(config.integrations.find((i) => i.id === "sonarr-hd")?.webhook).toEqual({
      enabled: true,
      token: "tok-sonarr",
      url: "https://sonarr.example.com",
    });
    expect(config.settings.webhooks.sonarr).toEqual({ enabled: false, token: "", url: "" });
  });
});
