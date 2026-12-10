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
    expect(by.get("Router")!.note).toMatch(/NET_RAW/);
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

  it("checks the server Kuma asked, at its port, for the name Kuma asked for (#780)", () => {
    const [app] = read({ hostname: "home.lan", dns_resolve_server: "192.168.1.2", port: 53, dns_resolve_type: "A" }).apps;
    expect(app).toMatchObject({ url: "http://192.168.1.2", check: { checkType: "dns", dnsName: "home.lan" } });
    expect(app.check?.port).toBeUndefined();
    // Checked the same way, so there's nothing to say.
    expect(app.note).toBeUndefined();
    const [other] = read({ hostname: "home.lan", dns_resolve_server: "10.0.0.53", port: 5353 }).apps;
    expect(other).toMatchObject({ url: "http://10.0.0.53", check: { checkType: "dns", port: 5353 } });
  });

  it("says when Kuma asked for another kind of record, or for no name", () => {
    const [mx] = read({ hostname: "_sip._tcp.home.lan", dns_resolve_server: "192.168.1.2", dns_resolve_type: "SRV" }).apps;
    expect(mx.check?.dnsName).toBeUndefined();
    expect(mx.note).toMatch(/SRV record/);
    expect(read({ hostname: "my host.lan", dns_resolve_server: "192.168.1.2" }).apps[0].note).toMatch(/my host\.lan/);
    const [nameless] = read({ dns_resolve_server: "192.168.1.2" }).apps;
    expect(nameless.check?.dnsName).toBeUndefined();
    expect(nameless.note).toMatch(/example\.com/);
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

// #780: a DNS check for a name watches the name, not the server's tile.
describe("Uptime Kuma's named DNS monitors beside a server's app", () => {
  const monitor = { id: 1, name: "NAS name", type: "dns", hostname: "nas.lan", dns_resolve_server: "192.168.1.2", active: 1 };
  const kuma = JSON.stringify({ version: "1.23.16", notificationList: [], monitorList: [monitor] });

  it("stays a check of its own beside the server's tile", () => {
    const services = ["- Network:", "    - Pi-hole:", "        href: http://192.168.1.2", ""].join("\n");
    const p = readImport([{ name: "services.yaml", text: services }, { name: "kuma.json", text: kuma }], { icons }, nothing);
    expect(p.apps.map((a) => [a.name, a.check.checkType, a.check.dnsName])).toEqual([
      ["Pi-hole", "http", undefined],
      ["NAS name", "dns", "nas.lan"],
    ]);
  });

  it("says it isn't brought in when the app there checks another name", () => {
    const have = (dnsName: string) => ({ ...nothing, apps: [{ name: "Pi-hole", url: "http://192.168.1.2", checkType: "dns", dnsName, monitor: true }] });
    const [other] = readImport([{ name: "kuma.json", text: kuma }], { icons }, have("")).apps;
    expect(other).toMatchObject({ exists: true, note: expect.stringMatching(/isn't brought in/) });
    const [same] = readImport([{ name: "kuma.json", text: kuma }], { icons }, have("nas.lan")).apps;
    expect(same).toMatchObject({ exists: true, note: undefined });
  });
});

// #776, #777: an app in both a Homepage file and Kuma's backup.
describe("Uptime Kuma's backup read with a Homepage file", () => {
  const services = [
    "- Media:",
    "    - Plex:",
    "        href: https://plex.lan",
    "    - Proxmox:",
    "        href: https://192.168.1.10:8006",
    "",
  ].join("\n");
  const kuma = JSON.stringify({
    version: "1.23.16",
    notificationList: [],
    monitorList: [
      { id: 1, name: "Plex", type: "http", url: "http://192.168.1.5:32400", interval: 60, maxretries: 2, accepted_statuscodes: ["200-299", "401"], active: 1 },
      { id: 2, name: "Proxmox port", type: "port", hostname: "192.168.1.10", port: 8006, active: 1 },
      { id: 3, name: "Wiki", type: "http", url: "https://wiki.lan", active: 1 },
      { id: 4, name: "Wiki words", type: "keyword", url: "https://wiki.lan", keyword: "Welcome", active: 1 },
    ],
  });
  const files = [
    { name: "services.yaml", text: services },
    { name: "Uptime_Kuma_Backup.json", text: kuma },
  ];

  it("puts Kuma's check on the app at the same address, and says so", () => {
    const p = readImport(files, { icons }, nothing);
    expect(p.apps.map((a) => a.name)).toEqual(["Plex", "Proxmox", "Plex", "Wiki", "Wiki words"]);
    // The TCP monitor on Proxmox's host and port is Proxmox's check (#777).
    expect(p.apps[1].check).toMatchObject({ monitor: true, checkType: "tcp", port: 8006 });
    expect(p.apps[1].note).toMatch(/TCP port check comes from Proxmox port/);
    // Kuma's Plex checks another address: its check isn't moved onto it.
    expect(p.apps[0]).toMatchObject({ url: "https://plex.lan", check: { monitor: false } });
    expect(p.apps[2]).toMatchObject({ url: "http://192.168.1.5:32400", onBoards: false, check: { interval: 1, retries: 2 } });
    expect(p.apps[2].note).toMatch(/Plex in the other file is at another address/);
    // Two monitors on one address stay two checks.
    expect(p.apps.slice(3).map((a) => a.check.checkType)).toEqual(["http", "keyword"]);
  });

  it("gives an app one monitor's check, keeping a second as its own", () => {
    const wiki = "- Docs:\n    - Wiki:\n        href: https://wiki.lan\n";
    const p = readImport([{ name: "services.yaml", text: wiki }, files[1]], { icons }, nothing);
    const names = p.apps.map((a) => a.name);
    expect(names.filter((n) => n.startsWith("Wiki"))).toEqual(["Wiki", "Wiki words"]);
    const board = p.apps.find((a) => a.name === "Wiki")!;
    expect(board).toMatchObject({ check: { checkType: "http" } });
    expect(board.onBoards).not.toBe(false);
  });

  it("keeps two board apps of one name at two addresses", () => {
    const two = "- Hosts:\n    - Portainer:\n        href: http://10.0.0.1:9000\n- More:\n    - Portainer:\n        href: http://10.0.0.2:9000\n";
    const p = readImport([{ name: "services.yaml", text: two }], { icons }, nothing);
    expect(p.apps.map((a) => a.url)).toEqual(["http://10.0.0.1:9000", "http://10.0.0.2:9000"]);
  });

  it("matches the same way against apps already here, naming the check left out", () => {
    const have: Existing = { ...nothing, apps: [{ name: "Proxmox", url: "https://192.168.1.10:8006" }, { name: "Media server", url: "http://192.168.1.5:32400" }] };
    const p = readImport([files[1]], { icons }, have);
    const port = p.apps.find((a) => a.name === "Proxmox port")!;
    expect(port.exists).toBe(true);
    expect(port.note).toBe("It's here as Proxmox, so its TCP port check isn't brought in: set it on that app's Monitoring section.");
    // Already checked that way: nothing to ask for.
    const again = readImport([files[1]], { icons }, { ...nothing, apps: [{ name: "Wiki", url: "https://wiki.lan", checkType: "http", monitor: true }] });
    expect(again.apps.find((a) => a.name === "Wiki")).toMatchObject({ exists: true });
    expect(again.apps.find((a) => a.name === "Wiki")!.note).toBeUndefined();
    expect(p.apps.find((a) => a.name === "Plex")!.exists).toBe(true);
    expect(p.apps.find((a) => a.name === "Wiki")!.exists).toBeUndefined();
  });
});

// #779: what a Kuma monitor brings, said, and its certificate watch kept.
describe("Uptime Kuma's certificate expiry and long intervals", () => {
  const kuma = JSON.stringify({
    version: "1.23.16",
    notificationList: [],
    monitorList: [
      { id: 1, name: "Cloud certificate", type: "http", url: "https://cloud.lan", expiryNotification: true, active: 1 },
      { id: 2, name: "Plain", type: "http", url: "http://plain.lan", expiryNotification: true, active: 1 },
      { id: 3, name: "Slow", type: "http", url: "https://slow.lan", interval: 7200, active: 1 },
    ],
  });
  const p = readImport([{ name: "Uptime_Kuma_Backup.json", text: kuma }], { icons }, nothing);
  it("watches an https address's certificate when Kuma did", () => {
    expect(p.apps[0].check.certWarnDays).toBe(14);
    expect(p.apps[1].check.certWarnDays).toBeUndefined();
  });
  it("says when an interval is cut to an hour", () => {
    expect(p.apps[2].check.interval).toBe(60);
    expect(p.apps[2].note).toMatch(/every 120 minutes.*every 60/);
  });
});
