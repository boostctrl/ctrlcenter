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
    { id: 7, name: "Backups", type: "push", active: 1, interval: 86400 },
    { id: 8, name: "Database", type: "postgres", active: 1 },
    { id: 9, name: "Down is up", type: "http", url: "https://x.lan", upsideDown: true, active: 1 },
    { id: 11, name: "No redirects", type: "http", url: "https://nr.lan", accepted_statuscodes: ["200-299"], maxredirects: 0, active: 1 },
    { id: 12, name: "Healthy", type: "json-query", url: "https://h.lan/health", jsonPath: "healthy", expectedValue: "true", active: 1 },
    { id: 13, name: "Count", type: "json-query", url: "https://h.lan/count", jsonPath: "data.n", expectedValue: "5", active: 1 },
  ],
});

describe("Uptime Kuma's backup (#544)", () => {
  const p = readImport([{ name: "Uptime_Kuma_Backup.json", text: BACKUP }], { icons }, nothing);

  // #775's try-out: it was dropped without a word.
  it("says a monitor with no name wasn't brought in", () => {
    const text = JSON.stringify({ version: "1.23.16", notificationList: [], monitorList: [{ id: 1, name: " ", type: "push" }] });
    const got = readImport([{ name: "k.json", text }], { icons }, nothing);
    expect(got.apps).toEqual([]);
    expect(got.skipped).toEqual([{ what: "A push monitor with no name", why: "An app needs one: name it in Uptime Kuma and export again." }]);
  });

  it("is recognised", () => {
    // What its ping checks need is said once, not on each (#874).
    expect(p.files).toEqual([
      {
        name: "Uptime_Kuma_Backup.json",
        as: "Uptime Kuma backup",
        notes: [
          "Its ping check needs CtrlCenter's container to be allowed to ping, as Docker allows by default; where it isn't, set the net.ipv4.ping_group_range sysctl.",
          // And what its push check needs (#775).
          "Its push check gets a new address, for its job to call in place of Uptime Kuma's: it's shown here once it's added.",
        ],
      },
    ]);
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
    // Said, on an HTTP check too (#874).
    expect(by.get("Plex")?.note).toBe(
      "Uptime Kuma followed redirects to the page they lead to; CtrlCenter reads the address itself, so a redirect (300-399) counts as up too."
    );
    expect(by.get("No redirects")?.check.expectStatus).toBe("200-299");
    expect(by.get("Wiki")).toMatchObject({ group: "Uptime Kuma", check: { checkType: "keyword", keyword: "Welcome", interval: 5 } });
    expect(by.get("Wiki")?.note).toMatch(/followed redirects.*If it redirects.*it's down until its Address to check is the page it lands on\.$/);
    // An expected true or number is written bare, to match the JSON value
    // (#657).
    expect(by.get("Healthy")?.check.jsonQuery).toBe("$.healthy == true");
    expect(by.get("Count")?.check.jsonQuery).toBe("$.data.n == 5");
    expect(by.get("API")?.check).toMatchObject({ checkType: "json", jsonQuery: '$.status == "ok"' });
    expect(by.get("Odd API")).toMatchObject({ check: { monitor: false, checkType: "http" } });
    expect(by.get("Odd API")?.note).toMatch(/beyond CtrlCenter's.*paused/);
    expect(by.get("SSH")).toMatchObject({ url: "http://10.0.0.5", check: { checkType: "tcp", port: 22 } });
    expect(by.get("Router")).toMatchObject({ url: "http://192.168.1.1", check: { checkType: "icmp" } });
    expect(by.get("Router")!.note).toBeUndefined();
    // A push monitor comes in without an address, expected as often as Kuma
    // expected it (#775).
    expect(by.get("Backups")).toMatchObject({ url: "", check: { monitor: true, checkType: "push", interval: 1440 } });
    expect(by.get("Backups")!.note).toBeUndefined();
    expect(p.skipped.map((s) => s.what)).toEqual(["Database", "Down is up", "Matrix"]);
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

  it("is a check of its own beside an app here that checks another name, and here once it's in", () => {
    const have = (dnsName: string): Existing => ({ ...nothing, apps: [{ id: "pi-hole", name: "Pi-hole", url: "http://192.168.1.2", checkType: "dns", dnsName, monitor: true }] });
    const [other] = readImport([{ name: "kuma.json", text: kuma }], { icons }, have("")).apps;
    expect(other).toMatchObject({ onBoards: false, note: "Pi-hole here is at its address, and this comes in as a check of its own." });
    expect(other.exists).toBeUndefined();
    const [same] = readImport([{ name: "kuma.json", text: kuma }], { icons }, have("nas.lan")).apps;
    expect(same).toMatchObject({ exists: true, note: "It's here as Pi-hole." });
    // #1396: beside the server's own app too, which was first at the address.
    const both = { ...have("nas.lan"), apps: [{ id: "adguard", name: "AdGuard Home", url: "http://192.168.1.2", checkType: "http" as const }, ...have("nas.lan").apps] };
    const [again] = readImport([{ name: "kuma.json", text: kuma }], { icons }, both).apps;
    expect(again).toMatchObject({ exists: true, note: "It's here as Pi-hole." });
    expect(again.onto).toBeUndefined();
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
    expect(p.apps.map((a) => a.name)).toEqual(["Plex", "Proxmox", "Wiki", "Wiki words"]);
    // The TCP monitor on Proxmox's host and port is Proxmox's check (#777).
    expect(p.apps[1].check).toMatchObject({ monitor: true, checkType: "tcp", port: 8006 });
    expect(p.apps[1].note).toMatch(/TCP port check comes from Proxmox port/);
    // Kuma's Plex is asked straight at the machine, where the app opens
    // through a proxy: its check goes on it, with that address (#1406).
    expect(p.apps[0]).toMatchObject({ url: "https://plex.lan", check: { monitor: true, checkUrl: "http://192.168.1.5:32400", interval: 1, retries: 2 } });
    expect(p.apps[0].note).toMatch(/^Its HTTP check of 192\.168\.1\.5:32400 \(every 1 min\) comes from Plex\./);
    // Two monitors on one address stay two checks.
    expect(p.apps.slice(2).map((a) => a.check.checkType)).toEqual(["http", "keyword"]);
  });

  it("leaves two of one name on the network, or behind the proxy, as two (#1406)", () => {
    const board = (url: string) => `- Hosts:\n    - Portainer:\n        href: ${url}\n`;
    const mon = (...urls: string[]) => JSON.stringify({ version: "1.23.16", notificationList: [], monitorList: urls.map((url, id) => ({ id, name: "Portainer", type: "http", url, active: 1 })) });
    const read = (app: string, ...urls: string[]) => readImport([{ name: "kuma.json", text: mon(...urls) }, { name: "services.yaml", text: board(app) }], { icons }, nothing).apps;
    const apart = read("http://10.0.0.1:9000", "http://10.0.0.2:9000");
    expect(apart.map((a) => a.url)).toEqual(["http://10.0.0.2:9000", "http://10.0.0.1:9000"]);
    expect(apart[0].check.checkUrl).toBeUndefined();
    expect(read("https://a.example.com", "https://b.example.com")).toHaveLength(2);
    // One at its own address goes before one that shares its name.
    const both = read("https://a.example.com", "http://10.0.0.2:9000", "https://a.example.com");
    expect(both.map((a) => [a.url, a.check.checkUrl])).toEqual([["http://10.0.0.2:9000", undefined], ["https://a.example.com", undefined]]);
  });

  it("offers a second file's monitor to the app here that's named the same, behind a proxy (#1406)", () => {
    const here = (over: object): Existing => ({ ...nothing, apps: [{ id: "plex", name: "Plex", url: "https://plex.example.com", ...over }] });
    const plex = (over: object) => readImport([files[1]], { icons }, here(over)).apps.find((a) => a.name === "Plex")!;
    expect(plex({ monitor: false })).toMatchObject({ exists: true, onto: { id: "plex" }, check: { checkUrl: "http://192.168.1.5:32400" }, note: expect.stringMatching(/^It's here as Plex, which isn't checked: this puts its HTTP check of 192\.168\.1\.5:32400 \(every 1 min\) on it\./) });
    expect(plex({ monitor: true, checkType: "http" })).toMatchObject({ onto: { id: "plex", instead: true }, check: { checkUrl: "http://192.168.1.5:32400" } });
    // Checked there already.
    const again = plex({ monitor: true, checkType: "http", checkUrl: "http://192.168.1.5:32400" });
    expect(again).toMatchObject({ exists: true });
    expect(again.onto).toBeUndefined();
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

  it("matches the same way against apps already here, offering its check to one checked another way", () => {
    const have: Existing = { ...nothing, apps: [{ id: "proxmox", name: "Proxmox", url: "https://192.168.1.10:8006" }, { id: "media-server", name: "Media server", url: "http://192.168.1.5:32400" }] };
    const p = readImport([files[1]], { icons }, have);
    const port = p.apps.find((a) => a.name === "Proxmox port")!;
    expect(port).toMatchObject({ exists: true, onto: { id: "proxmox", name: "Proxmox", instead: true } });
    expect(port.note).toBe("It's here as Proxmox, checked another way (HTTP check): tick it to put this TCP port check in its place.");
    // One that only shares the name comes in whole when it's ticked.
    const elsewhere = readImport([files[1]], { icons }, { ...nothing, apps: [{ id: "proxmox-port", name: "Proxmox port", url: "https://10.9.9.9:8006" }] });
    expect(elsewhere.apps.find((a) => a.name === "Proxmox port")!.note).toBe("Proxmox port here is at 10.9.9.9:8006: tick it to add this one as well.");
    // Already checked that way: nothing to ask for.
    const again = readImport([files[1]], { icons }, { ...nothing, apps: [{ id: "wiki", name: "Wiki", url: "https://wiki.lan", checkType: "http", monitor: true }] });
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
      { id: 4, name: "Monthly", type: "push", interval: 2592000, active: 1 },
      { id: 5, name: "Unset", type: "push", active: 1 },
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
  // #775: one whose job runs less than weekly would be down in between.
  it("leaves a push monitor expected less than once a week unticked, and says nothing of one Kuma didn't set", () => {
    const by = new Map(p.apps.map((a) => [a.name, a]));
    expect(by.get("Monthly")).toMatchObject({
      held: true,
      check: { checkType: "push", interval: 10080 },
      note: "Uptime Kuma expected it every 30 days; CtrlCenter waits a week at most, so it would read as down between runs.",
    });
    expect(by.get("Unset")).toMatchObject({ url: "", check: { monitor: true, checkType: "push" } });
    expect(by.get("Unset")!.check.interval).toBeUndefined();
    expect(by.get("Unset")!.held).toBeUndefined();
    expect(p.files[0].notes).toEqual([expect.stringMatching(/^Its 2 push checks get new addresses/)]);
  });
});

// #775: a push monitor has no address, so it's told apart by its name.
describe("Uptime Kuma's push monitors", () => {
  const text = JSON.stringify({
    version: "1.23.16",
    notificationList: [],
    monitorList: [{ id: 1, name: "NAS", type: "push", url: "https://", interval: 90, timeout: 48, maxretries: 2, active: 1 }],
  });
  const read = (apps: Omit<Existing["apps"][number], "id">[], files: { name: string; text: string }[] = []) =>
    readImport([...files, { name: "kuma.json", text }], { icons }, { ...nothing, apps: apps.map((a, i) => ({ id: `a${i}`, ...a })) }).apps;

  it("bring no timeout or retries, and say what counts as down here", () => {
    const [nas] = read([]);
    expect(nas.check).toEqual({ monitor: true, checkType: "push", interval: 2 });
    expect(nas.note).toBe(
      "Uptime Kuma expected it every 90 seconds; CtrlCenter counts in minutes, so it's every 2 min. Uptime Kuma waited 2 more times before calling it down; CtrlCenter does after one missed run."
    );
  });

  it("say nothing of how often while paused, and keep it for when they aren't", () => {
    const [paused, on] = [0, 1].map(
      (active) =>
        readImport([{ name: "kuma.json", text: JSON.stringify({ version: "1.23.16", notificationList: [], monitorList: [{ id: 1, name: "Printer", type: "http", url: "http://printer.lan", interval: 20, active }] }) }], { icons }, nothing).apps[0]
    );
    expect(paused).toMatchObject({ note: "It was paused in Uptime Kuma, and isn't checked here either.", check: { monitor: false, interval: 1 } });
    expect(on.note).toMatch(/every 20 seconds.*every minute/);
  });

  it("come in weekly with a little slack in Kuma, and say nothing of an address while paused", () => {
    const weekly = (extra: object) =>
      readImport([{ name: "kuma.json", text: JSON.stringify({ version: "1.23.16", notificationList: [], monitorList: [{ id: 1, name: "Offsite", type: "push", interval: 608_400, active: 1, ...extra }] }) }], { icons }, nothing);
    const [app] = weekly({}).apps;
    expect(app).toMatchObject({ check: { interval: 10080 }, note: "Uptime Kuma waited a little over a week for it; CtrlCenter waits a week at most, and a minute more." });
    expect(app.held).toBeUndefined();
    expect(weekly({ active: 0 }).files[0].notes).toBeUndefined();
    // One a fortnight apart still says why it isn't ticked, beside an app of its name.
    const there: Existing = { ...nothing, apps: [{ id: "offsite", name: "Offsite", url: "https://nas.lan", checkType: "http", monitor: true }] };
    const file = JSON.stringify({ version: "1.23.16", notificationList: [], monitorList: [{ id: 1, name: "Offsite", type: "push", interval: 1_209_600, active: 1 }] });
    expect(readImport([{ name: "kuma.json", text: file }], { icons }, there).apps[0].note).toBe(
      "Offsite here is at nas.lan: tick it to add this one as well. Uptime Kuma expected it every 14 days; CtrlCenter waits a week at most, so it would read as down between runs."
    );
  });

  it("are here already as a push app of that name, with an address or without", () => {
    for (const url of ["", "https://nas.lan"]) {
      const [nas] = read([{ name: "nas", url, checkType: "push", monitor: true, interval: 2 }]);
      expect(nas).toMatchObject({ exists: true, note: undefined });
      expect(nas.elsewhere).toBeUndefined();
    }
  });

  it("stay a check of their own beside an app of that name", () => {
    expect(read([{ name: "NAS", url: "https://nas.lan", checkType: "http", monitor: true }])[0]).toMatchObject({
      exists: true,
      elsewhere: true,
      note: "NAS here is at nas.lan: tick it to add this one as well.",
    });
    const both = read([], [{ name: "services.yaml", text: "- Lab:\n    - NAS:\n        href: https://nas.lan\n" }]);
    expect(both.map((a) => [a.name, a.url, a.check.checkType])).toEqual([
      ["NAS", "https://nas.lan", "http"],
      ["NAS", "", "push"],
    ]);
    expect(both[1].note).toMatch(/NAS in the other file is an app to open, and this waits for a job to call, so this comes in as a check of its own\.$/);
  });
});

// #874: what the preview changed without saying.
describe("Uptime Kuma's monitors, said as they come in", () => {
  const read = (monitors: Record<string, unknown>[], files: { name: string; text: string }[] = []) =>
    readImport([...files, { name: "kuma.json", text: JSON.stringify({ version: "1.23.16", notificationList: [], monitorList: monitors }) }], { icons }, nothing);

  it("says when an interval under a minute, or between minutes, is rounded", () => {
    const [fast, odd, even] = read([
      { id: 1, name: "Fast", type: "http", url: "https://f.lan", interval: 20, active: 1 },
      { id: 2, name: "Odd", type: "http", url: "https://o.lan", interval: 150, active: 1 },
      { id: 3, name: "Even", type: "http", url: "https://e.lan", interval: 120, active: 1 },
    ]).apps;
    expect(fast.check.interval).toBe(1);
    expect(fast.note).toBe("Uptime Kuma checked it every 20 seconds; CtrlCenter counts in minutes, so it's every minute.");
    expect(odd.note).toBe("Uptime Kuma checked it every 2 min 30 s; CtrlCenter counts in minutes, so it's every 3 min.");
    expect(even.note).toBeUndefined();
  });

  it("says when a timeout or retries are more than a check takes", () => {
    const [long] = read([{ id: 1, name: "Long", type: "port", hostname: "10.0.0.1", port: 22, timeout: 120, maxretries: 9, active: 1 }]).apps;
    expect(long.check).toMatchObject({ timeout: 60, retries: 5 });
    expect(long.note).toBe("Uptime Kuma gave it 120 seconds to answer; CtrlCenter gives a check 60 at most. Uptime Kuma retried it 9 times; CtrlCenter retries 5 at most.");
  });

  it("checks a JSON query with no expected value for its field, not for an empty one", () => {
    const [watts] = read([{ id: 1, name: "Power", type: "json-query", url: "https://p.lan/api", jsonPath: "watts", expectedValue: "", active: 1 }]).apps;
    expect(watts.check).toMatchObject({ checkType: "json", jsonQuery: "$.watts" });
    expect(watts.note).toMatch(/expected no value, so it's up while the field is there/);
  });

  it("names CtrlCenter's own DNS probe once", () => {
    const [dns] = read([{ id: 1, name: "Resolver", type: "dns", hostname: "example.com", dns_resolve_type: "MX", dns_resolve_server: "1.1.1.1", active: 1 }]).apps;
    expect(dns.note).toBe("Uptime Kuma asked this server for example.com's MX record; CtrlCenter asks for its addresses instead, and shows whether the server answers.");
  });

  it("cuts a long name at a word, with an ellipsis", () => {
    const long = "The reverse proxy in front of every internal service we run at home, watched closely";
    const [app] = read([{ id: 1, name: long, type: "http", url: "https://rp.lan", active: 1 }]).apps;
    expect(app.name).toBe("The reverse proxy in front of every internal service we run at home, watched…");
    expect(app.name.length).toBeLessThanOrEqual(80);
  });

  it("says each of many ping checks' need once", () => {
    const pings = Array.from({ length: 3 }, (_, i) => ({ id: i + 1, name: `Host ${i}`, type: "ping", hostname: `10.0.0.${i + 1}`, active: 1 }));
    const p = read(pings);
    expect(p.files[0].notes).toEqual(["Its 3 ping checks need CtrlCenter's container to be allowed to ping, as Docker allows by default; where it isn't, set the net.ipv4.ping_group_range sysctl."]);
    expect(p.apps.every((a) => a.note === undefined)).toBe(true);
  });

  // #1536: Kuma tells of a first failure, and here it takes as many as Alerts
  // says, of what's checked and not of a push check.
  it("says how many failures in a row it takes here", () => {
    const notes = (monitorList: object[], confirmations?: number, alertsOff = false) =>
      readImport([{ name: "k.json", text: JSON.stringify({ version: "1.23.16", notificationList: [], monitorList }) }], { icons, confirmations, alertsOff }, nothing).files[0].notes;
    const web = (id: number, active = 1) => ({ id, name: `Web ${id}`, type: "http", url: `https://w${id}.lan`, active });
    const said = (n: number) => [`An alert goes out here once ${n} checks in a row fail, each past its own retries: that's Confirmations before down, on Alerts.`];
    expect(notes([web(1)], 2)).toEqual(said(2));
    expect(notes([web(1), web(2), web(3, 0)], 3)).toEqual(said(3));
    // Off, as they are to start with, none goes out.
    expect(notes([web(1)], 2, true)?.[0]).toMatch(/^With alerts on, one goes out here once 2 checks in a row fail,/);
    expect(notes([web(1)], 1)).toBeUndefined();
    expect(notes([web(1, 0)], 2)).toBeUndefined();
  });

  // The persona audit (#874): Kuma's check took the place of Homepage's
  // ping, and only where it came from was said.
  it("says when Kuma's check takes the place of another file's", () => {
    const services = "- Media:\n    - Jellyfin:\n        href: http://192.168.1.20:8096\n        ping: 192.168.1.21\n";
    const p = read([{ id: 1, name: "Jellyfin", type: "http", url: "http://192.168.1.20:8096", active: 1 }], [{ name: "services.yaml", text: services }]);
    expect(p.apps).toHaveLength(1);
    expect(p.apps[0].check.checkType).toBe("http");
    expect(p.apps[0].check.checkUrl).toBeUndefined();
    expect(p.apps[0].note).toMatch(/^Its HTTP check comes from Jellyfin, in place of the Ping \(ICMP\) check of 192\.168\.1\.21 the other file gave it\./);
    expect(p.apps[0].note).not.toMatch(/pinged/);
  });
});
