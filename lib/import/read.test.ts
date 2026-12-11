import { describe, it, expect } from "vitest";
import * as YAML from "js-yaml";
import { MAX_GROUPS } from "../schema/groups";
import { readImport, type Existing } from "./read";
import { MAX_IMPORT_BOOKMARKS } from "./types";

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
    expect(p.skipped).toContainEqual({ what: "1000 more bookmarks", why: `One import brings in ${MAX_IMPORT_BOOKMARKS} at most.` });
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
