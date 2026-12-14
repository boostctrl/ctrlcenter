import { describe, it, expect } from "vitest";
import * as YAML from "js-yaml";
import { MAX_GROUPS } from "../schema/groups";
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

  it("says how many more integrations the config has room for", () => {
    const have = Array.from({ length: 48 }, (_, i) => ({ type: "sonarr", url: `http://s${i}` }));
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

// #874: an empty backup said nothing but "Nothing picked".
describe("readImport: a file with nothing in it to bring in", () => {
  it("says so under the file", () => {
    const p = readImport([{ name: "backup.json", text: kuma([]) }], { icons: null }, nothing);
    expect(p.files).toEqual([{ name: "backup.json", as: "Uptime Kuma backup", notes: ["There's nothing in it to bring in."] }]);
  });
});
