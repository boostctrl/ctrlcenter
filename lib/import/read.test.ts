import { describe, it, expect } from "vitest";
import * as YAML from "js-yaml";
import { MAX_GROUPS } from "../schema/groups";
import { MAX_INTEGRATIONS } from "../schema/integrations";
import { readImport, type Existing } from "./read";
import { MAX_IMPORT_BOOKMARKS, MAX_IMPORT_CHANNELS, MAX_IMPORT_INTEGRATIONS } from "./types";

// What readImport does across the readers (#657): telling channels apart,
// keeping within the config's limits, and one file's trouble staying its own.
const nothing: Existing = { apps: [], bookmarks: [], integrations: [], channels: [] };
const kuma = (notifications: Record<string, unknown>[]) =>
  JSON.stringify({
    version: "1.23.16",
    monitorList: [],
    notificationList: notifications.map((config, i) => ({ id: i + 1, name: `N${i + 1}`, config: JSON.stringify(config) })),
  });
const smtp = (host: string, to: string) => ({ type: "smtp", smtpHost: host, smtpPort: 587, smtpFrom: "a@lan", smtpTo: to });
// A browser's bookmark file with `folders` folders of one bookmark each.
const html = (folders: number) =>
  `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>${Array.from(
    { length: folders },
    (_, i) => `<DT><H3>Folder ${i + 1}</H3><DL><p><DT><A HREF="https://site${i + 1}.lan/">Site ${i + 1}</A></DL><p>`
  ).join("")}</DL>`;

describe("readImport (#657)", () => {
  it("keeps email channels to different servers or people apart, and Pushover ones to different users", () => {
    const p = readImport(
      [
        {
          name: "kuma.json",
          text: kuma([
            smtp("smtp.a.lan", "me@lan"),
            smtp("smtp.b.lan", "me@lan"),
            smtp("smtp.a.lan", "you@lan"),
            smtp("SMTP.A.lan", " me@lan"),
            { type: "pushover", pushoverapptoken: "app", pushoveruserkey: "u1" },
            { type: "pushover", pushoverapptoken: "app", pushoveruserkey: "u2" },
          ]),
        },
      ],
      { icons: null },
      {
        ...nothing,
        channels: [{ type: "email", url: "", token: "", chatId: "", userKey: "", smtp: { host: "smtp.b.lan", to: "me@lan" } }],
      }
    );
    expect(p.channels.map((c) => [c.type, c.smtp?.host ?? c.userKey, c.exists ?? false])).toEqual([
      ["email", "smtp.a.lan", false],
      ["email", "smtp.b.lan", true],
      ["email", "smtp.a.lan", false],
      ["pushover", "u1", false],
      ["pushover", "u2", false],
    ]);
  });

  // #1418's try-out: a red mdi-printer-#ff0000 came in gray, without a word.
  it("says which icons come without the color Homepage gave them", () => {
    const icons = new Map(["mdi-printer", "mdi-nas", "github"].map((n) => [n, n]));
    const item = (name: string, icon: string) => ({ [name]: { href: `https://${name.toLowerCase()}.lan`, icon } });
    const read = (...items: object[]) => readImport([{ name: "services.yaml", text: YAML.dump([{ Home: items }]) }], { icons }, nothing);
    const some = read(item("Printer", "mdi-printer-#ff0000"), item("Code", "si-github-#FFF"), item("NAS", "mdi-nas"), item("Boiler", "mdi-nothing-#00ff00"));
    expect(some.apps.map((a) => a.icon)).toEqual(["mdi-printer", "github", "mdi-nas", ""]);
    expect(some.files[0].notes).toEqual(["An icon can't be given a color here, so 2 come without Homepage's: “Printer”, “Code”."]);
    expect(read(item("Printer", "mdi-printer-#ff0000")).files[0].notes).toEqual(["An icon can't be given a color here, so one comes without Homepage's: “Printer”."]);
    expect(read(item("NAS", "mdi-nas")).files[0].notes).toBeUndefined();
    // A bookmark's too.
    const marks = YAML.dump([{ Links: [{ Forge: [{ href: "https://forge.lan", icon: "mdi-nas-#a712a2" }] }] }]);
    expect(readImport([{ name: "bookmarks.yaml", text: marks }], { icons }, nothing).files[0].notes?.[0]).toContain("“Forge”");
  });

  it("says how many more integrations the config has room for", () => {
    const have = Array.from({ length: MAX_INTEGRATIONS - 2 }, (_, i) => ({ type: "sonarr", url: `http://s${i}` }));
    expect(readImport([{ name: "x.json", text: kuma([]) }], { icons: null }, { ...nothing, integrations: have }).integrationRoom).toBe(2);
  });

  it("lists no more than one import brings in, and says what's left", () => {
    const files = [0, 1, 2].map((f) => ({
      name: `b${f}.html`,
      text: `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>${Array.from({ length: 1000 }, (_, i) => `<DT><A HREF="https://x${f}-${i}.lan/">B</A>`).join("")}</DL>`,
    }));
    const p = readImport(files, { icons: null }, nothing);
    expect(p.bookmarks).toHaveLength(MAX_IMPORT_BOOKMARKS);
    // Each file fits on its own (#1073).
    expect(p.skipped).toContainEqual({
      what: "1000 more bookmarks",
      why: `One import brings in ${MAX_IMPORT_BOOKMARKS.toLocaleString("en-US")} at most, the first read: to bring in the rest, import the files one at a time.`,
    });
  });

  // #1073: "read them from a file of their own" can't be done with a backup.
  it("says how to bring in the rest as each file allows", () => {
    const pushover = (n: number) => Array.from({ length: n }, (_, i) => ({ type: "pushover", pushoverapptoken: "app", pushoveruserkey: `u${i}` }));
    const backup = readImport([{ name: "kuma.json", text: kuma(pushover(MAX_IMPORT_CHANNELS + 2)) }], { icons: null }, nothing);
    expect(backup.channels).toHaveLength(MAX_IMPORT_CHANNELS);
    expect(backup.skipped).toEqual([
      {
        what: "2 more alert channels",
        why: `One import brings in ${MAX_IMPORT_CHANNELS} at most, the first in the backup: to bring in the rest, add them by hand, or remove some from Uptime Kuma and import a new backup.`,
      },
    ]);
    // A file of text can be cut.
    const hosts = (n: number) => Array.from({ length: n }, (_, i) => `host${i}:\n  host: 10.0.0.${i}\n  port: 2375\n`).join("");
    const docker = readImport([{ name: "docker.yaml", text: hosts(MAX_IMPORT_INTEGRATIONS + 1) }], { icons: null }, nothing);
    expect(docker.skipped).toEqual([
      {
        what: "1 more integration",
        why: `One import brings in ${MAX_IMPORT_INTEGRATIONS} at most, the first in the file: to bring in the rest, copy them into a file of their own and import that next.`,
      },
    ]);
    // So can a browser's, which no browser exports in parts.
    const browser = readImport([{ name: "b.html", text: html(1001) }], { icons: null }, nothing);
    expect(browser.skipped).toEqual([
      { what: "1 more bookmark", why: "One import brings in 1,000 at most, the first in the file: to bring in the rest, copy them into a file of their own and import that next." },
    ]);
    // With another file, both.
    const both = readImport(
      [
        { name: "docker.yaml", text: hosts(MAX_IMPORT_INTEGRATIONS + 1) },
        { name: "services.yaml", text: "- Media:\n    - Sonarr:\n        href: http://sonarr.lan\n        widget:\n          type: sonarr\n          url: http://sonarr:8989\n" },
      ],
      { icons: null },
      nothing
    );
    expect(both.skipped).toEqual([
      {
        what: "2 more integrations",
        why: `One import brings in ${MAX_IMPORT_INTEGRATIONS} at most, the first read: to bring in the rest, import the files one at a time, and for those past the first ${MAX_IMPORT_INTEGRATIONS} in docker.yaml, copy them into a file of their own and import that next.`,
      },
    ]);
  });

  it("keeps the groups it adds within the config's, the rest under one, saying so", () => {
    const have = Array.from({ length: MAX_GROUPS - 3 }, (_, i) => `Have ${i}`);
    const p = readImport([{ name: "b.html", text: html(5) }], { icons: null }, { ...nothing, groups: have });
    expect(p.bookmarks.map((b) => b.group)).toEqual(["Folder 1", "Folder 2", "Imported", "Imported", "Imported"]);
    expect(p.bookmarks[2].note).toBe(`Its group, Folder 3, would be past the ${MAX_GROUPS} groups CtrlCenter keeps, so it comes in under Imported.`);
    expect(p.bookmarks[0].note).toBeUndefined();
    expect(new Set([...have, ...p.bookmarks.map((b) => b.group)]).size).toBe(MAX_GROUPS);
  });

  it("puts what won't fit in a group that's there when the groups are full", () => {
    const have = Array.from({ length: MAX_GROUPS }, (_, i) => `Have ${i}`);
    const p = readImport([{ name: "b.html", text: html(2) }], { icons: null }, { ...nothing, groups: have });
    expect(p.bookmarks.map((b) => b.group)).toEqual(["Have 0", "Have 0"]);
    // Folded into a group of the same name, any case, takes no room.
    const named = readImport([{ name: "b.html", text: html(1) }], { icons: null }, { ...nothing, groups: [...have.slice(1), "folder 1"] });
    expect(named.bookmarks[0]).toMatchObject({ group: "Folder 1" });
    expect(named.bookmarks[0].note).toBeUndefined();
  });

  it("reads a character reference past the last there is as written, and the other files still", () => {
    const odd = '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><A HREF="https://odd.lan/">Odd &#x110000; &#99999999;</A></DL>';
    const p = readImport(
      [
        { name: "odd.html", text: odd },
        { name: "b.html", text: html(1) },
      ],
      { icons: null },
      nothing
    );
    expect(p.files.map((f) => f.as)).toEqual(["Browser bookmarks", "Browser bookmarks"]);
    expect(p.bookmarks[0].name).toBe("Odd &#x110000; &#99999999;");
  });

  it("reads a Homepage file whose alias points back at its own list", () => {
    const text = "- Media: &media\n    - Plex:\n        href: https://plex.lan\n    - Again: *media\n";
    expect(Array.isArray((YAML.load(text) as { Media: unknown[] }[])[0].Media)).toBe(true);
    const p = readImport([{ name: "services.yaml", text }], { icons: null }, nothing);
    expect(p.files[0]).toEqual({ name: "services.yaml", as: "Homepage services" });
    expect(p.apps.map((a) => a.name)).toEqual(["Plex"]);
  });

  it("reads a file within a second whatever's in it", () => {
    const many = Array.from({ length: 3000 }, (_, i) => `    - Entry ${i}:\n        href: https://x.test/${i}\n`).join("");
    const again = Array.from({ length: 3000 }, (_, i) => `- Group ${i}: *all\n`).join("");
    const braces = "{{".repeat(60_000);
    const texts = {
      "services.yaml": `- All: &all\n${many}${again}`,
      "more.yaml": `- Media:\n    - Plex:\n        href: "${braces}"\n`,
      "one-name.yaml": `- All:\n${Array.from({ length: 4900 }, (_, i) => `    - Same:\n        href: https://x.test/${i}\n`).join("")}`,
      "broken.yaml": `a: 1\nb: !${"x".repeat(50_000)}${".".repeat(50_000)}y {}\n`,
    };
    for (const [name, text] of Object.entries(texts)) {
      const at = performance.now();
      const said = readImport([{ name, text }], { icons: null }, nothing).files[0];
      expect(performance.now() - at, name).toBeLessThan(1000);
      expect(JSON.stringify(said).length, name).toBeLessThan(600);
    }
  });
});

// #778: the groups a card each would be for, Homepage's layout.
describe("cardGroups", () => {
  it("lists the board apps' groups in order, once each, only when there are two or more", async () => {
    const { cardGroups } = await import("./types");
    const app = (group: string, onBoards?: boolean) => ({ group, onBoards });
    expect(cardGroups([app("Media"), app("Tools"), app("media"), app(""), app("Checks", false), app("Docs")])).toEqual(["Media", "Tools", "Docs"]);
    expect(cardGroups([app("Media"), app("Media")])).toEqual([]);
    expect(cardGroups([])).toEqual([]);
  });
});

describe("readImport: what's here already", () => {
  const services = YAML.dump([{ Media: [{ Plex: { href: "http://plex:32400", widget: { type: "plex", url: "http://plex:32400", key: "t" } } }] }]);

  it("takes an integration of a type under the same name for the one here, at another address", () => {
    const have: Existing = { ...nothing, integrations: [{ type: "plex", name: "Plex", url: "http://192.168.1.5:32400" }] };
    const p = readImport([{ name: "services.yaml", text: services }], { icons: null }, have);
    expect(p.integrations.map((n) => [n.type, n.exists ?? false])).toEqual([["plex", true]]);
    // Another name at another address is another server.
    const other = readImport([{ name: "services.yaml", text: services }], { icons: null }, { ...nothing, integrations: [{ type: "plex", name: "Plex upstairs", url: "http://192.168.1.6:32400" }] });
    expect(other.integrations.map((n) => n.exists ?? false)).toEqual([false]);
  });

  // #1359: it read "already here", with a daily job's check here due every
  // five minutes.
  it("says when a push check that's here expects its job at another interval", () => {
    const file = JSON.stringify({ version: "1.23.16", notificationList: [], monitorList: [{ id: 1, name: "Backups", type: "push", active: 1, interval: 86400 }] });
    const note = (over: Partial<Existing["apps"][number]>, statusInterval?: number) =>
      readImport([{ name: "kuma.json", text: file }], { icons: null }, { ...nothing, statusInterval, apps: [{ id: "backups", name: "Backups", url: "", checkType: "push", ...over }] }).apps[0].note;
    expect(note({ interval: 120 })).toBe("The file expects a call every day, and Backups here expects one every 2 hours: change that on its Monitoring section.");
    expect(note({}, 10)).toContain("expects one every 10 min:");
    expect(note({ interval: 1440 })).toBeUndefined();
    // Not checked here: it takes the whole check, which is what it says.
    expect(note({ interval: 120, monitor: false })).toBe("It's here as Backups, which isn't checked: this puts its Push (heartbeat) check (every day) on it.");
  });

  // Read by itself, Kuma's file said so; with Homepage's beside it, as the
  // guide has it, the two came in side by side without a word.
  it("says when a DNS check stays apart from the app at its address", () => {
    const kuma = JSON.stringify({
      version: "1.23.16",
      notificationList: [],
      monitorList: [{ id: 1, name: "DNS", type: "dns", hostname: "home.lan", dns_resolve_server: "192.0.2.2", dns_resolve_type: "A", active: 1 }],
    });
    const homepage = "- Infrastructure:\n    - AdGuard Home:\n        href: http://192.0.2.2\n";
    for (const files of [
      [{ name: "kuma.json", text: kuma }, { name: "services.yaml", text: homepage }],
      [{ name: "services.yaml", text: homepage }, { name: "kuma.json", text: kuma }],
    ]) {
      const apps = new Map(readImport(files, { icons: null }, nothing).apps.map((a) => [a.name, a]));
      expect(apps.get("DNS")).toMatchObject({ onBoards: false, note: expect.stringContaining("AdGuard Home is at its address, and this looks up home.lan there, so this comes in as a check of its own.") });
      expect(apps.get("AdGuard Home")?.note).toBeUndefined();
    }
  });

  // #1396: with Homepage's file in first, Kuma's checks were left behind:
  // "set it on that app's Monitoring section", of five in eight.
  it("puts a monitor's check on the app that's here, when it isn't checked", () => {
    const monitors = [
      { id: 1, name: "Plex", type: "http", url: "http://plex:32400", interval: 120, active: 1 },
      { id: 2, name: "Plex words", type: "keyword", url: "http://plex:32400", keyword: "ok", active: 1 },
      { id: 3, name: "Sonarr", type: "http", url: "http://sonarr:8989", active: 1 },
      { id: 4, name: "NAS", type: "ping", hostname: "nas.lan", active: 1 },
      { id: 5, name: "Paused", type: "http", url: "http://paused.lan", active: 0 },
    ];
    const file = JSON.stringify({ version: "1.23.16", notificationList: [], monitorList: monitors });
    const have: Existing["apps"] = [
      { id: "plex", name: "Plex", url: "http://plex:32400", checkType: "http", monitor: false },
      { id: "sonarr", name: "TV shows", url: "http://sonarr:8989", checkType: "http", monitor: true, interval: 5 },
      { id: "nas", name: "NAS", url: "http://nas.lan", checkType: "http", monitor: true },
      { id: "paused", name: "Paused", url: "http://paused.lan", checkType: "http", monitor: false },
    ];
    const by = (apps: Existing["apps"]) => new Map(readImport([{ name: "kuma.json", text: file }], { icons: null }, { ...nothing, apps }).apps.map((a) => [a.name, a]));
    const p = by(have);
    expect(p.get("Plex")).toMatchObject({ exists: true, onto: { id: "plex", name: "Plex" } });
    expect(p.get("Plex")!.onto!.instead).toBeUndefined();
    expect(p.get("Plex")!.note).toBe("It's here as Plex, which isn't checked: this puts its HTTP check (every 2 min) on it.");
    // An app takes one check: the second at its address is one of its own.
    expect(p.get("Plex words")).toMatchObject({ onBoards: false, note: expect.stringMatching(/^Plex here is at its address, and this comes in as a check of its own\. Uptime Kuma followed redirects/) });
    expect(p.get("Plex words")!.exists).toBeUndefined();
    // Checked that way already, whatever it's called, which it says (#1474).
    expect(p.get("Sonarr")).toMatchObject({ exists: true, note: "It's here as TV shows." });
    expect(p.get("Sonarr")!.onto).toBeUndefined();
    // Checked another way: it keeps that until this is ticked.
    expect(p.get("NAS")).toMatchObject({ exists: true, onto: { id: "nas", instead: true } });
    // Paused in Kuma, it has no check to give.
    expect(p.get("Paused")).toMatchObject({ exists: true, note: undefined });
    expect(p.get("Paused")!.onto).toBeUndefined();

    // Read again once they're in, all of them are here.
    const again = by([
      { ...have[0], monitor: true },
      { id: "words", name: "Plex words", url: "http://plex:32400", checkType: "keyword", monitor: true, onBoards: false },
      have[1],
      { ...have[2], checkType: "icmp" },
      have[3],
    ]);
    expect([...again.values()].map((a) => [a.exists, a.onto, a.note])).toEqual(monitors.map((m) => [true, undefined, m.name === "Sonarr" ? "It's here as TV shows." : undefined]));
  });

  // #1406: an app opened through a proxy and checked on the LAN, and a
  // monitor of that address.
  describe("an app checked at an address of its own", () => {
    const lan = "http://192.168.1.20:2283";
    const monitor = (over: object = {}) => ({
      name: "kuma.json",
      text: JSON.stringify({ version: "1.23.16", notificationList: [], monitorList: [{ id: 1, name: "Photos", type: "http", url: lan, interval: 60, active: 1, ...over }] }),
    });
    const services = { name: "services.yaml", text: `- Media:\n    - Photos:\n        href: https://photos.example.com\n        siteMonitor: ${lan}\n` };
    const photos = { id: "photos", name: "Photos", url: "https://photos.example.com", checkType: "http" as const, checkUrl: lan, monitor: true };
    const one = (files: { name: string; text: string }[], apps: Existing["apps"] = []) => {
      const p = readImport(files, { icons: null }, { ...nothing, apps });
      expect(p.apps).toHaveLength(1);
      return p.apps[0];
    };

    it("takes the monitor's check in the same import, at that address still", () => {
      for (const files of [[services, monitor({ type: "keyword", keyword: "ok" })], [monitor({ type: "keyword", keyword: "ok" }), services]]) {
        const a = one(files);
        expect(a).toMatchObject({ url: "https://photos.example.com", check: { checkType: "keyword", checkUrl: lan } });
        expect(a.note).toContain("in place of the HTTP check of 192.168.1.20:2283 the other file gave it.");
      }
    });

    it("is here already, checked so", () => {
      for (const file of [monitor(), services]) {
        expect(one([file], [photos])).toMatchObject({ exists: true, note: undefined });
        expect(one([file], [photos]).onto).toBeUndefined();
      }
    });

    it("takes the monitor's check, at that address still, when it isn't checked", () => {
      expect(one([monitor()], [{ ...photos, monitor: false }])).toMatchObject({ onto: { id: "photos" }, check: { checkType: "http", checkUrl: lan } });
    });

    it("is checked another way by a file that checks it elsewhere", () => {
      const a = one([services], [{ ...photos, checkUrl: "" }]);
      expect(a).toMatchObject({ onto: { id: "photos", instead: true }, check: { checkUrl: lan } });
      expect(a.note).toBe("It's here as Photos, checked another way (HTTP check): tick it to put this HTTP check of 192.168.1.20:2283 in its place.");
    });
  });

  it("says a file of only comments is empty, not that it isn't YAML", () => {
    const p = readImport([{ name: "docker.yaml", text: "---\n# For configuration options and examples, please see:\n" }, { name: "blank.yaml", text: "  \n" }], { icons: null }, nothing);
    expect(p.files.map((f) => f.error)).toEqual([
      "There's nothing in it to bring in: it's empty, or only comments.",
      "There's nothing in it to bring in: it's empty, or only comments.",
    ]);
  });
});

// #900, #874: a file that breaks says where, rather than "not JSON, YAML or
// a bookmark file".
describe("readImport: a file that can't be read as it stands", () => {
  const errorOf = (text: string) => readImport([{ name: "f", text }], { icons: null }, nothing).files[0].error;

  it("says a JSON file that ends too soon may have been cut off", () => {
    const full = kuma([]);
    expect(errorOf(full.slice(0, full.length - 5))).toBe("It's JSON, but it ends too soon: it may have been cut off.");
    expect(errorOf('{"monitorList": [{"name": "Pl')).toBe("It's JSON, but it ends too soon: it may have been cut off.");
  });

  it("says which line of a JSON file breaks, and how", () => {
    expect(errorOf('{\n  "monitorList": [\n    {"id": 1} {"id": 2}\n  ]\n}')).toBe(
      "It's JSON, but line 3 can't be read: expected ',' or ']' after array element."
    );
  });

  // Only a file its name or look says is JSON or YAML is called broken
  // JSON or YAML; anything else is neither.
  it("calls a file that's neither neither", () => {
    const errorOfFile = (name: string, text: string) => readImport([{ name, text }], { icons: null }, nothing).files[0].error;
    const neither = "It isn't JSON, YAML or a bookmark file.";
    expect(errorOfFile("manual.pdf", "%PDF-1.7\n%âã\n1 0 obj\n<< /Type /Catalog >>\nendobj\n")).toBe(neither);
    expect(errorOfFile("settings.ini", "[general]\ntitle=Home\n")).toBe(neither);
    expect(errorOfFile("Pasted text", "[general]\ntitle=Home\n")).toBe(neither);
    expect(errorOfFile("Pasted text", "%PDF-1.7\n%âã\n1 0 obj\n<< /Type /Catalog >>\nendobj\n")).toBe(neither);
    // Two objects one after the other: the line from the message, and no
    // position left in the sentence.
    expect(errorOfFile("two.json", '{"a":1}\n{"b":2}\n')).toBe("It's JSON, but line 2 can't be read: unexpected non-whitespace character.");
  });

  it("counts lines as the file does, a blank first line too", () => {
    expect(errorOf("\n\nkey: value\n  other: : x\n")).toMatch(/^It's YAML, but line 4 can't be read: /);
  });
});

// Mealie's try-out (#1116): Homepage fills its placeholders in before it
// reads the YAML, so one left unquoted works there, and was refused here:
// "line 1 can't be read: object-based map does not support complex keys".
describe("readImport: Homepage's placeholders unquoted", () => {
  const services = [
    "- Kitchen:",
    "    - Mealie:",
    "        href: http://mealie.lan:9925",
    "        widget:",
    "          type: mealie",
    "          url: http://mealie.lan:9925",
    "          key: {{HOMEPAGE_VAR_MEALIE_KEY}}   # its token",
    "    - Sonarr:",
    "        href: http://sonarr.lan:8989",
    "        widget:",
    "          type: sonarr",
    "          url: http://sonarr.lan:8989",
    "          key: {{ HOMEPAGE_FILE_SONARR_KEY }}",
  ].join("\n");

  it("reads them as Homepage does", () => {
    const p = readImport([{ name: "services.yaml", text: services }], { icons: null }, nothing);
    expect(p.files[0].error).toBeUndefined();
    expect(p.integrations.map((i) => [i.type, i.apiKey])).toEqual([
      ["mealie", "${HOMEPAGE_VAR_MEALIE_KEY}"],
      ["sonarr", ""],
    ]);
  });

  it("leaves quoted ones, and anything else, as they are", async () => {
    const { quotePlaceholders } = await import("./read");
    const same = ['key: "{{HOMEPAGE_VAR_A}}"', "key: '{{HOMEPAGE_VAR_A}}'", "url: http://{{HOMEPAGE_VAR_HOST}}:8080", "x: {{OTHER}}", "x: {a: 1}"];
    for (const line of same) expect(quotePlaceholders(line)).toBe(line);
    expect(quotePlaceholders("- {{HOMEPAGE_VAR_A}}\nkey: {{HOMEPAGE_VAR_B}}/api\r\n")).toBe('- "{{HOMEPAGE_VAR_A}}"\nkey: "{{HOMEPAGE_VAR_B}}/api"\r\n');
  });
});

// #874: an empty backup said nothing but "Nothing picked".
describe("readImport: a file with nothing in it to bring in", () => {
  it("says so under the file", () => {
    const p = readImport([{ name: "backup.json", text: kuma([]) }], { icons: null }, nothing);
    expect(p.files).toEqual([{ name: "backup.json", as: "Uptime Kuma backup", notes: ["There's nothing in it to bring in."] }]);
  });
});
