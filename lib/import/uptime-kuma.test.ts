import { describe, it, expect } from "vitest";
import { iconIndexOf } from "../discovery";
import { readImport, type Existing } from "./read";

// Importing Uptime Kuma's backup (#544): monitors become checked apps,
// notifications alert channels.
const icons = iconIndexOf({ plex: {}, "home-assistant": {} });
const nothing: Existing = { apps: [], bookmarks: [], integrations: [], channels: [] };
const config = (c: Record<string, unknown>) => JSON.stringify(c);

const BACKUP = JSON.stringify({
  version: "1.23.16",
  notificationList: [
    { id: 1, name: "Phone", active: 1, config: config({ type: "telegram", telegramBotToken: "123:abc", telegramChatID: "-100" }) },
    { id: 2, name: "Team", active: 1, config: config({ type: "discord", discordWebhookUrl: "https://discord.com/api/webhooks/1/x" }) },
    { id: 3, name: "Topic", active: 1, config: config({ type: "ntfy", ntfyserverurl: "https://ntfy.lan/", ntfytopic: "alerts", ntfyaccesstoken: "tk_1" }) },
    { id: 4, name: "Mail", active: 1, config: config({ type: "smtp", smtpHost: "smtp.lan", smtpPort: 465, smtpSecure: true, smtpUsername: "u", smtpPassword: "p", smtpFrom: "a@lan", smtpTo: "b@lan" }) },
    { id: 5, name: "Matrix", active: 1, config: config({ type: "matrix" }) },
  ],
  monitorList: [
    { id: 10, name: "Media", type: "group" },
    { id: 1, name: "Plex", type: "http", url: "https://plex.lan", interval: 60, maxretries: 2, timeout: 48, accepted_statuscodes: ["200-299", "401"], parent: 10, active: 1 },
    { id: 2, name: "Wiki", type: "keyword", url: "https://wiki.lan", keyword: "Welcome", interval: 300, active: 1 },
    { id: 3, name: "API", type: "json-query", url: "https://api.lan/health", jsonPath: "status", expectedValue: "ok", active: 1 },
    { id: 4, name: "Odd API", type: "json-query", url: "https://api.lan/x", jsonPath: "$sum(items.n)", expectedValue: "3", active: 0 },
    { id: 5, name: "SSH", type: "port", hostname: "10.0.0.5", port: 22, active: 1 },
    { id: 6, name: "Router", type: "ping", hostname: "192.168.1.1", active: 1 },
    { id: 7, name: "Backups", type: "push", active: 1 },
    { id: 8, name: "Database", type: "postgres", active: 1 },
    { id: 9, name: "Down is up", type: "http", url: "https://x.lan", upsideDown: true, active: 1 },
    { id: 11, name: "No redirects", type: "http", url: "https://nr.lan", accepted_statuscodes: ["200-299"], maxredirects: 0, active: 1 },
    { id: 12, name: "Healthy", type: "json-query", url: "https://h.lan/health", jsonPath: "healthy", expectedValue: "true", active: 1 },
    { id: 13, name: "Count", type: "json-query", url: "https://h.lan/count", jsonPath: "data.n", expectedValue: "5", active: 1 },
  ],
});

describe("Uptime Kuma's backup (#544)", () => {
  const p = readImport([{ name: "Uptime_Kuma_Backup.json", text: BACKUP }], { icons }, nothing);

  it("is recognised", () => {
    expect(p.files).toEqual([{ name: "Uptime_Kuma_Backup.json", as: "Uptime Kuma backup" }]);
  });

  it("makes each monitor an app checked the same way, in its group", () => {
    const by = new Map(p.apps.map((a) => [a.name, a]));
    expect(by.get("Plex")).toMatchObject({
      url: "https://plex.lan",
      icon: "plex",
      group: "Media",
      // Kuma followed redirects to the page they land on; CtrlCenter's
      // check doesn't, so a redirect counts as up too (#657).
      check: { monitor: true, checkType: "http", expectStatus: "200-299, 401, 300-399", interval: 1, timeout: 48, retries: 2 },
    });
    expect(by.get("Plex")?.note).toBeUndefined();
    expect(by.get("No redirects")?.check.expectStatus).toBe("200-299");
    expect(by.get("Wiki")).toMatchObject({ group: "Uptime Kuma", check: { checkType: "keyword", keyword: "Welcome", interval: 5 } });
    expect(by.get("Wiki")?.note).toMatch(/followed redirects/);
    // An expected true or number is written bare, to match the JSON value
    // (#657).
    expect(by.get("Healthy")?.check.jsonQuery).toBe("$.healthy == true");
    expect(by.get("Count")?.check.jsonQuery).toBe("$.data.n == 5");
    expect(by.get("API")?.check).toMatchObject({ checkType: "json", jsonQuery: '$.status == "ok"' });
    expect(by.get("Odd API")).toMatchObject({ check: { monitor: false, checkType: "http" } });
    expect(by.get("Odd API")?.note).toMatch(/beyond CtrlCenter's.*paused/);
    expect(by.get("SSH")).toMatchObject({ url: "http://10.0.0.5", check: { checkType: "tcp", port: 22 } });
    expect(by.get("Router")).toMatchObject({ url: "http://192.168.1.1", check: { checkType: "icmp" } });
    expect(p.skipped.map((s) => s.what)).toEqual(["Backups", "Database", "Down is up", "Matrix"]);
    // Each a check, on no board (#662).
    expect(p.apps.every((a) => a.onBoards === false)).toBe(true);
  });

  it("makes its notifications alert channels, keeping where they send", () => {
    expect(p.channels).toEqual([
      { ref: "channel:0", name: "Phone", type: "telegram", token: "123:abc", chatId: "-100" },
      { ref: "channel:1", name: "Team", type: "webhook", format: "discord", url: "https://discord.com/api/webhooks/1/x" },
      {
        ref: "channel:2",
        name: "Topic",
        type: "webhook",
        format: "ntfy",
        url: `https://ntfy.lan/alerts?auth=${Buffer.from("Bearer tk_1").toString("base64url")}`,
      },
      {
        ref: "channel:3",
        name: "Mail",
        type: "email",
        smtp: { host: "smtp.lan", port: 465, secure: true, user: "u", pass: "p", from: "a@lan", to: "b@lan" },
      },
    ]);
  });
});

// #700: a Kuma DNS monitor asks a resolver (dns_resolve_server) for a name
// (hostname); CtrlCenter's DNS check asks the server at the app's address.
// So the address is the resolver's, and the note says what's asked of it.
describe("Uptime Kuma's DNS monitors (#700)", () => {
  const read = (m: Record<string, unknown>) =>
    readImport([{ name: "kuma.json", text: JSON.stringify({ version: "1.23.16", monitorList: [{ id: 1, name: "DNS", type: "dns", active: 1, ...m }] }) }], { icons }, nothing);

  it("checks the server Kuma asked, at its port, and notes the name it asked for", () => {
    const [app] = read({ hostname: "home.lan", dns_resolve_server: "192.168.1.2", port: 53 }).apps;
    expect(app).toMatchObject({ url: "http://192.168.1.2", check: { checkType: "dns" } });
    expect(app.check?.port).toBeUndefined();
    expect(app.note).toMatch(/home\.lan/);
    const [other] = read({ hostname: "home.lan", dns_resolve_server: "10.0.0.53", port: 5353 }).apps;
    expect(other).toMatchObject({ url: "http://10.0.0.53", check: { checkType: "dns", port: 5353 } });
  });

  it("takes the first of several servers, and an IPv6 one bracketed", () => {
    expect(read({ hostname: "home.lan", dns_resolve_server: "192.168.1.2, 1.1.1.1" }).apps[0].url).toBe("http://192.168.1.2");
    expect(read({ hostname: "home.lan", dns_resolve_server: "fd00::53" }).apps[0].url).toBe("http://[fd00::53]");
  });

  it("is skipped, with the reason, when it names no server to ask", () => {
    const p = read({ hostname: "home.lan" });
    expect(p.apps).toEqual([]);
    expect(p.skipped).toEqual([{ what: "DNS", why: expect.stringMatching(/no DNS server/) }]);
  });
});
