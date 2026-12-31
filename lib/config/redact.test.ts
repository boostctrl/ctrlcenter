import { describe, it, expect } from "vitest";
import { configSchema, type Config } from "../schema";
import {
  integrationsForAdmin,
  restoreImportSecrets,
  restoreIntegrations,
  stripAuth,
  stripExportSecrets,
  stripSecrets,
} from "./redact";
import { SECRET_PLACEHOLDER } from "../schema";

// A backup without secrets (#366), restoring one over what the instance
// holds, and what the public config keeps.
const CAL_URL = "https://calendar.google.test/calendar/ical/me/private-tok-cal/basic.ics";
const calendarOf = (c: { widgets: Config["widgets"] }) => c.widgets.find((w) => w.id === "cal")!;

function config(over: Record<string, unknown> = {}): Config {
  return configSchema.parse({
    settings: {
      alerts: { channels: [{ id: "hook", type: "webhook", url: "https://hooks.example/abc" }] },
      webhooks: { enabled: true, sonarr: { enabled: true, token: "tok-sonarr" } },
    },
    integrations: [
      { id: "qb", type: "qbittorrent", url: "http://qb", username: "admin", password: "hunter2" },
      { id: "sonarr", type: "sonarr", url: "http://s", apiKey: "${SONARR_KEY}" },
    ],
    apps: [{ id: "nas", name: "NAS", url: "http://nas", pushToken: "tok-push" }],
    // A Google "secret address" is a credential in itself (#380).
    widgets: [{ id: "cal", type: "calendar", url: CAL_URL, username: "me", password: "cal-pw" }],
    ...over,
  });
}

describe("stripExportSecrets", () => {
  it("blanks credentials and tokens, keeps environment references and switches", () => {
    const out = stripExportSecrets(stripAuth(config()));
    expect(out.integrations.map((i) => [i.id, i.url, i.username, i.password, i.apiKey])).toEqual([
      ["qb", "http://qb", "admin", "", ""],
      ["sonarr", "http://s", "", "", "${SONARR_KEY}"],
    ]);
    expect(out.apps[0].pushToken).toBe("");
    expect(out.settings.alerts.channels[0].url).toBe("");
    expect(out.settings.webhooks.enabled).toBe(true);
    expect(out.settings.webhooks.sonarr.enabled).toBe(true);
    expect(out.settings.webhooks.sonarr.token).toBe("");
    expect(calendarOf(out)).toMatchObject({ url: "", username: "", password: "" });
    expect(JSON.stringify(out)).not.toMatch(/hunter2|tok-|cal-pw/);
  });
});

describe("stripSecrets", () => {
  it("keeps a calendar's address in the public config, for the server's own fetch (#380)", () => {
    // The board's fetch and the nav's calendar link read it here; a visitor's
    // page gets only the widget's public shape (lib/widgets/public.ts).
    expect(calendarOf(stripSecrets(stripAuth(config())))).toMatchObject({ url: CAL_URL, username: "", password: "" });
  });
});

describe("restoreImportSecrets", () => {
  it("fills blanks from the stored config by id, and keeps secrets a file carries", () => {
    const stored = config();
    const incoming = stripExportSecrets(stripAuth(config())) as unknown as Config;
    const moved: string[] = [];
    const out = restoreImportSecrets({ ...incoming, auth: stored.auth }, stored, moved);
    expect(moved).toEqual([]);
    expect(out.integrations[0]).toMatchObject({ url: "http://qb", password: "hunter2" });
    expect(out.integrations[1].apiKey).toBe("${SONARR_KEY}");
    expect(out.apps[0].pushToken).toBe("tok-push");
    expect(out.settings.alerts.channels[0].url).toBe("https://hooks.example/abc");
    expect(out.settings.webhooks.sonarr.token).toBe("tok-sonarr");
    expect(calendarOf(out)).toMatchObject({ url: CAL_URL, username: "me", password: "cal-pw" });

    // A file with its own secrets keeps them.
    const own = config({ integrations: [{ id: "qb", type: "qbittorrent", url: "http://qb", password: "new-pw" }] });
    expect(restoreImportSecrets(own, stored).integrations[0].password).toBe("new-pw");
    // An integration the instance doesn't have stays blank.
    const fresh = restoreImportSecrets(
      config({ integrations: [{ id: "other", type: "sonarr", url: "http://o", apiKey: "" }] }),
      stored
    );
    expect(fresh.integrations[0].apiKey).toBe("");
  });
});

describe("a password that would go somewhere else than it does now", () => {
  const smtp = { host: "mail.example", port: 465, user: "me", pass: "mail-pw", from: "a@example.com", to: "b@example.com" };
  const here = () =>
    config({
      settings: {
        alerts: { channels: [{ id: "hook", type: "webhook", url: "https://hooks.example/abc" }, { id: "go", type: "gotify", url: "https://gotify.example", token: "tok-go" }, { id: "mail", type: "email", smtp }] },
        webhooks: { enabled: true, sonarr: { enabled: true, token: "tok-sonarr" }, buttons: [{ id: "lights", name: "Lights", url: "https://ha.example/api/webhook/abc", body: "on" }] },
        signIn: { oidc: { enabled: true, label: "Authentik", issuer: "https://auth.example", clientId: "cc", clientSecret: "oidc-secret" } },
      },
      integrations: [{ id: "qb", type: "qbittorrent", url: "http://qb", username: "admin", password: "hunter2", webhook: { enabled: true, token: "tok-hook" } }],
      widgets: [
        { id: "cal", type: "calendar", url: CAL_URL, username: "me", password: "cal-pw" },
        { id: "api", type: "api", title: "Power", url: "http://meter.lan/now", headers: [{ name: "X-Key", value: "api-key" }] },
      ],
    });
  // A backup without secrets, with `change` made to it.
  const restored = (change: (c: Config) => void) => {
    const stored = here();
    const file = structuredClone(stripExportSecrets(stripAuth(stored))) as unknown as Config;
    change(file);
    const moved: string[] = [];
    return { out: restoreImportSecrets({ ...file, auth: stored.auth }, stored, moved), moved };
  };

  it("is filled in where nothing about the address changed", () => {
    const { out, moved } = restored(() => {});
    expect(moved).toEqual([]);
    expect({ settings: out.settings, integrations: out.integrations, widgets: out.widgets }).toEqual({ settings: here().settings, integrations: here().integrations, widgets: here().widgets });
  });

  it("is left blank, and its owner named", () => {
    const { out, moved } = restored((c) => {
      c.integrations[0].url = "http://qb-moved";
      c.settings.alerts.channels[1].url = "https://elsewhere.example";
      c.settings.alerts.channels[2].smtp!.host = "mail.elsewhere.example";
      c.settings.webhooks.buttons[0].url = "https://elsewhere.example/hook";
      c.settings.signIn.oidc.issuer = "https://auth.elsewhere.example";
      Object.assign(c.widgets.find((w) => w.id === "cal")!, { url: "https://elsewhere.example/me.ics" });
      Object.assign(c.widgets.find((w) => w.id === "api")!, { url: "http://elsewhere.lan/now" });
    });
    expect(JSON.stringify(out)).not.toMatch(/hunter2|tok-go|mail-pw|oidc-secret|cal-pw|api-key/);
    expect(moved).toEqual(["The sign-in provider", "Gotify", "Email (SMTP)", "Lights", "Calendar", "Power", "qBittorrent"]);
    // What stays where it was still has its own, and what a service sends here
    // is known by goes nowhere.
    expect(out.settings.alerts.channels[0].url).toBe("https://hooks.example/abc");
    expect(out.settings.webhooks.sonarr.token).toBe("tok-sonarr");
    expect(out.integrations[0].webhook?.token).toBe("tok-hook");
  });

  it("is left blank for another kind of service, another port and another header", () => {
    const { out } = restored((c) => {
      (c.integrations[0] as { type: string }).type = "sonarr";
      c.settings.alerts.channels[2].smtp!.port = 25;
      (c.widgets.find((w) => w.id === "api") as { headers: { name: string }[] }).headers[0].name = "X-Other";
    });
    expect(JSON.stringify(out)).not.toMatch(/hunter2|mail-pw|api-key/);
  });
});

describe("integrations in the admin's view (#382)", () => {
  it("replaces stored credentials with the placeholder and keeps references, then restores by id", () => {
    const stored = config().integrations;
    const view = integrationsForAdmin(stored);
    expect(view.map((i) => [i.id, i.url, i.username, i.password, i.apiKey])).toEqual([
      ["qb", "http://qb", "admin", SECRET_PLACEHOLDER, ""],
      ["sonarr", "http://s", "", "", "${SONARR_KEY}"],
    ]);
    const edited = [
      { ...view[0], url: "http://qb:8080" },
      { ...view[1], apiKey: "new-key" },
      { ...view[0], id: "qb2", password: SECRET_PLACEHOLDER },
    ];
    const restored = restoreIntegrations(edited, stored);
    expect(restored.map((i) => [i.id, i.url, i.password, i.apiKey])).toEqual([
      ["qb", "http://qb:8080", "hunter2", ""],
      ["sonarr", "http://s", "", "new-key"],
      // No stored row to take it from, so it has none.
      ["qb2", "http://qb", "", ""],
    ]);
    // Emptying the field clears the credential.
    expect(restoreIntegrations([{ ...view[0], password: "" }], stored)[0].password).toBe("");
  });
});

describe("an integration's own inbound webhook (#801)", () => {
  const hooked = () =>
    config({
      integrations: [
        { id: "sonarr", type: "sonarr", url: "http://s", apiKey: "k", webhook: { enabled: true, token: "tok-own", url: "https://s.example" } },
        { id: "sonarr-4k", type: "sonarr", url: "http://s4", webhook: { enabled: true, token: "${HOOK_TOKEN}" } },
      ],
    });

  it("is a credential like the API key: hidden in the admin's view, blank in a backup without secrets", () => {
    const view = integrationsForAdmin(hooked().integrations);
    expect(view.map((i) => i.webhook)).toEqual([
      { enabled: true, token: SECRET_PLACEHOLDER, url: "https://s.example" },
      { enabled: true, token: "${HOOK_TOKEN}", url: "" },
    ]);
    const out = stripExportSecrets(stripAuth(hooked()));
    expect(out.integrations.map((i) => i.webhook?.token)).toEqual(["", "${HOOK_TOKEN}"]);
    expect(out.integrations[0].webhook).toMatchObject({ enabled: true, url: "https://s.example" });
    expect(JSON.stringify(out)).not.toMatch(/tok-own/);
    expect(stripSecrets(stripAuth(hooked())).integrations).toEqual([]);
  });

  it("comes back from the placeholder, from a backup's blank, and stays when a save leaves it out", () => {
    const stored = hooked().integrations;
    const view = integrationsForAdmin(stored);
    expect(restoreIntegrations(view, stored)[0].webhook?.token).toBe("tok-own");
    // A regenerated one arrives whole.
    expect(restoreIntegrations([{ ...view[0], webhook: { ...view[0].webhook!, token: "new" } }], stored)[0].webhook?.token).toBe("new");
    // An editor's save from before it was turned on doesn't turn it off.
    const { webhook: _, ...bare } = view[0];
    void _;
    expect(restoreIntegrations([bare], stored)[0].webhook).toEqual(stored[0].webhook);
    // A backup from before each had its own webhook has none: the
    // instance's stays.
    const old = stripExportSecrets(stripAuth(config())) as unknown as Config;
    old.integrations = old.integrations.filter((i) => i.id === "sonarr");
    expect(restoreImportSecrets({ ...old, auth: hooked().auth }, hooked()).integrations[0].webhook).toEqual(stored[0].webhook);
    const backup = stripExportSecrets(stripAuth(hooked())) as unknown as Config;
    expect(restoreImportSecrets({ ...backup, auth: hooked().auth }, hooked()).integrations[0].webhook?.token).toBe("tok-own");
  });
});

// #1406: where an app is checked tells of the network behind the proxy.
describe("a check's own address", () => {
  const proxied = config({ apps: [{ id: "photos", name: "Photos", url: "https://photos.example.com", checkUrl: "http://192.168.1.20:2283" }] });

  it("is an admin's alone, and in every backup", () => {
    expect(JSON.stringify(stripSecrets(proxied))).not.toContain("192.168.1.20");
    expect(stripExportSecrets(stripAuth(proxied)).apps[0].checkUrl).toBe("http://192.168.1.20:2283");
  });
});

// #1231: which integration reads an app, and who gets its figures, is the
// admin's to know; the board is given only the finished figures.
describe("an app's integration and figures", () => {
  const app = { id: "movies", name: "Movies", url: "https://movies.example.com", integration: "radarr", figures: ["week", "response"], figuresFor: "members" as const };

  it("are kept from every page's config, and are in every backup", () => {
    const stored = config({ apps: [app], integrations: [{ id: "radarr", type: "radarr", url: "http://media.lan", apiKey: "k" }] });
    expect(stored.apps[0]).toMatchObject(app);
    const sent = stripSecrets(stored).apps[0];
    for (const key of ["integration", "figures", "figuresFor"]) expect(sent).not.toHaveProperty(key);
    expect(stripExportSecrets(stripAuth(stored)).apps[0]).toMatchObject({ integration: "radarr", figures: ["week", "response"], figuresFor: "members" });
  });
});

describe("a feed card's addresses", () => {
  const FEED = "https://git.example/user.atom?feed_token=tok-feed";
  const feeds = (urls: string[]) => config({ widgets: [{ id: "news", type: "feed", urls }] });
  const urls = (c: { widgets: Config["widgets"] }) => c.widgets.map((w) => (w.type === "feed" ? w.urls : null));
  const backupOf = (c: Config) => stripExportSecrets(stripAuth(c));
  const restored = (backup: Omit<Config, "auth">, here: Config) => urls(restoreImportSecrets({ ...backup, auth: here.auth }, here))[0];

  it("are blank in a backup without secrets, and the instance's stay on a restore", () => {
    const here = feeds([FEED, "https://blog.example/rss"]);
    const backup = backupOf(here);
    expect(urls(backup)).toEqual([["", ""]]);
    expect(restored(backup, here)).toEqual([FEED, "https://blog.example/rss"]);
    // Whatever the list here has gained, lost or moved since.
    for (const now of [["https://new.example/rss", FEED, "https://blog.example/rss"], ["https://blog.example/rss"], ["https://blog.example/rss", FEED]])
      expect(restored(backup, feeds(now))).toEqual(now);
    // On another install, there are none to keep.
    expect(restored(backup, config({ widgets: [] }))).toEqual(["", ""]);
  });

  it("are the file's own when it has them, or never had any", () => {
    const here = feeds([FEED]);
    expect(restored(feeds(["https://file.example/rss"]), here)).toEqual(["https://file.example/rss"]);
    expect(restored(backupOf(feeds([])), here)).toEqual([]);
  });

  it("stay in the public config, for the server's own fetch", () => {
    expect(urls(stripSecrets(stripAuth(feeds([FEED]))))).toEqual([[FEED]]);
  });
});
