import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { openHome, RELEASES } from "../__fixtures__/open";

// What in config.yaml is fine a part at a time and doesn't match up as a
// whole (#1525): told, with where it is, and left as it's written.

const FILE = `schemaVersion: 3
apps:
  - id: plex
    name: Plex
    url: http://plex.lan
  - id: files
    name: Files
    url: http://files.lan
  - id: plex
    name: Plex upstairs
    url: http://plex2.lan
  - id: files
  - id: notes
    name: Notes
    url: http://notes.lan
widgets:
  - id: weather
    type: weather
  - id: clock
    type: clock
  - id: weather
    type: worldClocks
  - id: agenda
    type: calendar
  - id: fish
    type: aquarium
bookmarks:
  - id: news
    name: News
    url: http://news.lan
  - id: news
    name: More news
    url: http://more.lan
boards:
  - id: home
    name: Home
    layout:
      sections:
        - widget: clock
        # The kitchen's.
        - widget: wether
        - widget: fish
        - widget: old-notes
        - widget: agenda
      phone:
        - widget: wether
        - widget: clock
        - widget: gone
        - widget: agnda
  - id: home
    name: Another
    layout:
      sections:
        - widget: nowhere
`;

const LINES = [
  'app "plex" is at positions 1 and 3 of apps',
  'bookmark "news" is at positions 1 and 2 of bookmarks',
  'card "weather" is at positions 1 and 3 of widgets',
  // Both places, so it's mended in one go.
  'board "home" names a card "wether", at position 2 of layout.sections and position 1 of layout.phone: did you mean weather?',
  'board "home" names a card "old-notes", at position 4 of layout.sections',
  'board "home" names a card "gone", at position 3 of layout.phone',
  // The board has the card meant, and its phone's list doesn't.
  'board "home" names a card "agnda", at position 4 of layout.phone: did you mean agenda?',
];

let home: ReturnType<typeof openHome>;
const file = () => home.at("config.yaml");
beforeEach(() => {
  home = openHome(RELEASES.at(-1)!);
});
afterEach(() => {
  vi.restoreAllMocks();
  home.close();
});

describe("what doesn't match up in config.yaml", () => {
  it("is told once each, with where it is, in the log too", async () => {
    fs.writeFileSync(file(), FILE);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const config = await import("../config");
    // Not the app or the card that couldn't be read, nor a second board of
    // one id: those are said as that.
    expect((await config.mismatchedConfig()).map((m) => m.line)).toEqual(LINES);
    expect((await config.mismatchedConfig()).flatMap((m) => (m.of === "card" && m.like ? [m.line] : []))).toEqual([LINES[3], LINES[6]]);
    expect((await config.unreadConfigEntries()).map((e) => e.what)).toEqual(['app "files"', 'card "fish"', 'board "home"']);
    const said = warn.mock.calls.map((c) => c.join(" ")).filter((l) => l.includes("to look at"));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(`config.yaml has 7 things to look at, kept as written: ${LINES.join("; ")}`);
  });

  it("changes nothing: both apps and the rows are there after a save", async () => {
    fs.writeFileSync(file(), FILE);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const config = await import("../config");
    expect((await config.readConfigInternal()).apps.map((a) => a.name)).toEqual(["Plex", "Files", "Plex upstairs", "Notes"]);
    await config.updateSettings({ title: "Casa" });
    const after = fs.readFileSync(file(), "utf8");
    expect(after).toContain("title: Casa");
    for (const list of [FILE.slice(FILE.indexOf("apps:"), FILE.indexOf("widgets:")), FILE.slice(FILE.indexOf("widgets:"))]) expect(after).toContain(list.trim());
    expect((await config.mismatchedConfig()).map((m) => m.line)).toEqual(LINES);
  });

  it.each(["widgets: none\n", "", "apps: none\nboards: none\n", "widgets: []\nboards: []\n"])("says nothing of a file that's only %j", async (text) => {
    fs.writeFileSync(file(), `schemaVersion: 3\n${text}`);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const config = await import("../config");
    expect(await config.mismatchedConfig()).toEqual([]);
  });
});

describe("a home nobody edited by hand", () => {
  it.each(RELEASES)("has nothing to look at as %s left it", async (release) => {
    home.close();
    home = openHome(release);
    const config = await import("../config");
    expect(await config.mismatchedConfig()).toEqual([]);
  });
});
