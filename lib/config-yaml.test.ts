import { describe, it, expect } from "vitest";
import { updateYamlText } from "./config-yaml";
import { parseConfigYaml } from "./config";

// Comment-preserving config writes (#279).
const update = (raw: string, value: unknown) => updateYamlText(raw, value, parseConfigYaml);

describe("updateYamlText", () => {
  it("keeps comments, order and quoting when a value changes", () => {
    const raw = [
      "# My homelab dashboard",
      "settings:",
      '  title: "Home" # shown in the tab',
      "  # how often to check apps",
      "  statusInterval: 5",
      "apps: []",
      "",
    ].join("\n");
    const out = update(raw, { settings: { title: "Lab", statusInterval: 5 }, apps: [] });
    expect(out).toBe(
      [
        "# My homelab dashboard",
        "settings:",
        '  title: "Lab" # shown in the tab',
        "  # how often to check apps",
        "  statusInterval: 5",
        "apps: []",
        "",
      ].join("\n")
    );
  });

  it("keeps each list item's comments with it through a reorder and a delete", () => {
    const raw = [
      "apps:",
      "  # the media server",
      "  - id: plex",
      "    name: Plex",
      "  # NAS — do not remove",
      "  - id: nas",
      "    name: NAS",
      "  - id: old",
      "    name: Old",
      "",
    ].join("\n");
    const out = update(raw, {
      apps: [
        { id: "nas", name: "NAS" },
        { id: "plex", name: "Plex" },
      ],
    })!;
    expect(out).not.toContain("Old");
    expect(out.indexOf("# NAS — do not remove")).toBeLessThan(out.indexOf("id: nas"));
    expect(out.indexOf("id: nas")).toBeLessThan(out.indexOf("# the media server"));
    expect(out.indexOf("# the media server")).toBeLessThan(out.indexOf("id: plex"));
  });

  it("adds new keys and items as block YAML, and drops removed keys", () => {
    const raw = "# top\nsettings:\n  title: Home\n  legacy: true\napps: []\n";
    const out = update(raw, {
      settings: { title: "Home", search: { enabled: true } },
      apps: [{ id: "a", name: "A" }],
    })!;
    expect(out).toContain("# top");
    expect(out).not.toContain("legacy");
    expect(out).toContain("  search:\n    enabled: true");
    expect(out).toContain("apps:\n  - id: a\n    name: A");
  });

  it("given the previous config, leaves untouched defaults implicit", () => {
    const raw = "# minimal\nsettings:\n  title: Home\n";
    const prev = {
      settings: { title: "Home", search: { engine: "ddg", bangs: [] }, statusInterval: 5 },
      apps: [],
    };
    const value = {
      settings: { title: "Home", search: { engine: "google", bangs: [] }, statusInterval: 5 },
      apps: [],
    };
    // Only the changed leaf is written; its unchanged siblings stay implicit.
    expect(updateYamlText(raw, value, () => value, prev)).toBe(
      "# minimal\nsettings:\n  title: Home\n  search:\n    engine: google\n"
    );
  });

  // #897: an app added in the admin was written with keyword: "",
  // jsonQuery: "" and pushToken: "", which its check doesn't use.
  it("writes a new record without its empty strings, when they read back as empty", () => {
    const raw = "# my apps\napps:\n  - id: a\n    name: A\n";
    const value = { apps: [{ id: "a", name: "A" }, { id: "b", name: "B", url: "http://b", keyword: "", jsonQuery: "", pushToken: "" }] };
    // As the app reads a file: a missing string is "".
    const read = (text: string) => {
      const c = parseConfigYaml(text) as { apps: Record<string, unknown>[] };
      return { apps: c.apps.map((a) => (a.id === "b" ? { keyword: "", jsonQuery: "", pushToken: "", ...a } : a)) };
    };
    const out = updateYamlText(raw, value, read)!;
    expect(out).toContain("  - id: b\n    name: B\n    url: http://b\n");
    expect(out).not.toMatch(/keyword|jsonQuery|pushToken/);
    expect(out).toContain("# my apps");
  });

  it("does the same when the list itself is new to the file", () => {
    const value = { settings: { title: "Home" }, apps: [{ id: "b", name: "B", keyword: "" }] };
    const read = (text: string) => {
      const c = parseConfigYaml(text) as { settings: unknown; apps: Record<string, unknown>[] };
      return { ...c, apps: c.apps.map((a) => ({ keyword: "", ...a })) };
    };
    const out = updateYamlText("# minimal\nsettings:\n  title: Home\n", value, read, { settings: { title: "Home" }, apps: [] })!;
    expect(out).toContain("apps:\n  - id: b\n    name: B\n");
    expect(out).not.toContain("keyword");
  });

  it("writes them after all when one wouldn't read back as empty", () => {
    const out = update("apps: []\n", { apps: [{ id: "b", name: "B", keyword: "" }] })!;
    expect(out).toContain('keyword: ""');
  });

  it("doesn't fold long strings", () => {
    const url = `https://example.com/${"x".repeat(200)}`;
    expect(update("url: a\n", { url })).toBe(`url: ${url}\n`);
  });

  it("declines files with anchors, aliases or merge keys", () => {
    const raw = "base: &b\n  a: 1\nother:\n  <<: *b\n  c: 2\n";
    expect(update(raw, { base: { a: 1 }, other: { a: 1, c: 3 } })).toBeNull();
  });

  it("declines a file that doesn't parse", () => {
    expect(update("a: [1, 2\n", { a: [1, 2] })).toBeNull();
  });

  it("declines when the result wouldn't read back as the intended config", () => {
    expect(updateYamlText("a: 1\n", { a: 2 }, () => ({ a: 1 }))).toBeNull();
  });

  it("writes into an empty or comment-only file", () => {
    expect(update("# nothing yet\n", { a: 1 })).toBe("# nothing yet\n\na: 1\n");
    expect(update("", { a: 1 })).toBe("a: 1\n");
  });
});

describe("keeping what the read couldn't take (#885)", () => {
  const raw = [
    "apps:",
    "  - { id: a, name: A }",
    "  # b has a typo",
    "  - { id: b, nmae: B }",
    "  - { id: c, name: C }",
    "n: 90 # too big",
    "",
  ].join("\n");
  // What the app read: b left out, n as its default.
  const prev = { apps: [{ id: "a", name: "A" }, { id: "c", name: "C" }], n: 5 };
  const read = (text: string) => {
    const v = parseConfigYaml(text) as { apps: { id: string; name?: string }[]; n: number };
    return { apps: v.apps.filter((a) => a.name !== undefined), n: v.n > 60 ? 5 : v.n };
  };

  it("keeps an unread row after the one it followed, and a value the edit didn't change", () => {
    const value = { apps: [{ id: "c", name: "C2" }], n: 5 };
    const out = updateYamlText(raw, value, read, prev, { keepUnread: true });
    expect(out).toBe(["apps:", "  # b has a typo", "  - { id: b, nmae: B }", "  - { id: c, name: C2 }", "n: 90 # too big", ""].join("\n"));
  });

  it("drops them without keepUnread, as before", () => {
    const out = updateYamlText(raw, { apps: [{ id: "c", name: "C" }], n: 5 }, read, prev);
    expect(out).not.toContain("nmae");
    expect(out).toContain("n: 5");
  });

  it("lets the edit replace an unread row by using its id", () => {
    const value = { apps: [...prev.apps, { id: "b", name: "B" }], n: 5 };
    const out = updateYamlText(raw, value, read, prev, { keepUnread: true });
    expect(out).not.toContain("nmae");
    expect((parseConfigYaml(out!) as { apps: unknown[] }).apps).toHaveLength(3);
  });
});

describe("keeping a key the read says nothing of (#1459)", () => {
  // Rows with nothing to tell them by, as a card's fields are.
  const raw = [
    "fields:",
    "  - { label: CPU, path: cpu, unit: '%', color: red }",
    "  - { label: Memory, path: mem, unit: GB, color: blue }",
    "  - { label: Disk, path: disk, unit: GB }",
    "places:",
    "  - { widget: a, span: 8 }",
    "  - { widget: b, span: 8, sticky: true }",
    "  - { widget: c, span: 8, space: { inner: 4 } }",
    "",
  ].join("\n");
  type Row = Record<string, unknown>;
  type File = { fields: Row[]; places: Row[] };
  const known = (rows: Row[], keys: string[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => keys.includes(k))));
  const read = (text: string) => {
    const v = parseConfigYaml(text) as File;
    return { fields: known(v.fields, ["label", "path", "unit"]), places: known(v.places, ["widget", "span"]) };
  };
  const prev = read(raw) as File;
  const keysAt = [["fields", 0, "color"], ["fields", 1, "color"], ["places", 1, "sticky"], ["places", 2, "space", "inner"]];
  const save = (value: File) => parseConfigYaml(updateYamlText(raw, value, read, prev, { keepUnread: true, keysAt })!) as File;
  const [cpu, mem, disk] = prev.fields;
  const [a, b, c] = prev.places;

  it("moves with its row, and goes with it", () => {
    const { fields, places } = save({ fields: [disk, mem], places: [c, a, b] });
    expect(fields).toEqual([disk, { ...mem, color: "blue" }]);
    expect(places).toEqual([{ ...c, space: { inner: 4 } }, a, { ...b, sticky: true }]);
  });

  it("stays with a row that's edited where it is, and not with another put in its place", () => {
    const { fields, places } = save({ fields: [{ ...cpu, label: "Load", path: "load" }, { label: "Swap", path: "swap", unit: "" }, disk], places: [a, { widget: "d", span: 8 }, c] });
    expect(fields).toEqual([{ ...cpu, label: "Load", path: "load", color: "red" }, { label: "Swap", path: "swap", unit: "" }, disk]);
    expect(places).toEqual([a, { widget: "d", span: 8 }, { ...c, space: { inner: 4 } }]);
  });

  it("follows its row past one added before it", () => {
    expect(save({ fields: [{ label: "New", path: "new", unit: "" }, { ...cpu, unit: "percent" }, mem, disk], places: [a, b, c] }).fields).toEqual([
      { label: "New", path: "new", unit: "" },
      { ...cpu, unit: "percent", color: "red" },
      { ...mem, color: "blue" },
      disk,
    ]);
  });

  it("isn't given to a new row for what it has in common with one that went", () => {
    expect(save({ fields: [mem, disk, { label: "Load", path: "load", unit: "%" }], places: [a, b, c] }).fields).toEqual([{ ...mem, color: "blue" }, disk, { label: "Load", path: "load", unit: "%" }]);
  });

  // A newer version could give these rows an id (#1459): to this one it's a
  // key like any other, and the rows still have none.
  it("can be an id, in a list whose rows have none here", () => {
    const text = "later: 1\n# mine\nfields:\n  - { id: x1, label: CPU, path: cpu }\n  - { id: x2, label: Memory, path: mem } # two\n  - { label: Disk, path: disk }\n";
    const known3 = (t: string) => ({ fields: known((parseConfigYaml(t) as File).fields, ["label", "path"]) });
    const [one, two, three] = known3(text).fields;
    const saved = (fields: Row[]) => {
      const out = updateYamlText(text, { fields }, known3, known3(text), { keepUnread: true, keysAt: [["later"], ["fields", 0, "id"], ["fields", 1, "id"]] })!;
      expect(out).toContain("# mine");
      return parseConfigYaml(out) as File & { later: number };
    };
    expect(saved([three, two, one])).toEqual({ later: 1, fields: [three, { id: "x2", ...two }, { id: "x1", ...one }] });
    expect(saved([two, { label: "New", path: "new" }])).toEqual({ later: 1, fields: [{ id: "x2", ...two }, { label: "New", path: "new" }] });
    expect(saved([{ ...one, label: "Load" }, two, three]).fields[0]).toEqual({ id: "x1", ...one, label: "Load" });
  });

  it("stays when its name isn't text, or has no value", () => {
    const text = "404: gone\n? later\nsettings: { title: Home, later }\n";
    const known = (t: string) => ({ settings: { title: (parseConfigYaml(t) as { settings: Row }).settings.title } });
    const out = updateYamlText(text, { settings: { title: "Lab" } }, known, known(text), { keepUnread: true, keysAt: [["404"], ["later"], ["settings", "later"]] })!;
    expect(parseConfigYaml(out)).toEqual({ "404": "gone", later: null, settings: { title: "Lab", later: null } });
  });
});

// A row copied by hand, with its id: both are read, and an edit used to land
// on the last of them.
describe("rows that share an id", () => {
  const raw = ["apps:", "  # the first", "  - { id: a, name: One, later: 1 }", "  - { id: b, name: Two }", "  # its copy", "  - { id: a, name: Other, later: 2 }", ""].join("\n");
  type Row = { id: string; name: string };
  const read = (text: string) => ({ apps: (parseConfigYaml(text) as { apps: Row[] }).apps.map(({ id, name }) => ({ id, name })) });
  const prev = read(raw);
  const [one, two, copy] = prev.apps;
  const save = (apps: Row[]) => updateYamlText(raw, { apps }, read, prev, { keepUnread: true, keysAt: [["apps", 0, "later"], ["apps", 2, "later"]] })!;
  const rows = (text: string) => (parseConfigYaml(text) as { apps: unknown[] }).apps;

  it("are each kept, with what's beside them, whichever is edited", () => {
    const text = save([one, { ...two, name: "Second" }, copy]);
    expect(text).toBe(raw.replace("name: Two", "name: Second"));
    expect(rows(save([{ ...one, name: "First" }, two, copy]))).toEqual([{ ...one, name: "First", later: 1 }, two, { ...copy, later: 2 }]);
    expect(rows(save([one, two, { ...copy, name: "Third" }]))).toEqual([{ ...one, later: 1 }, two, { ...copy, name: "Third", later: 2 }]);
  });

  it("move, and one of them goes, with what's its own", () => {
    expect(rows(save([copy, one, two]))).toEqual([{ ...copy, later: 2 }, { ...one, later: 1 }, two]);
    const text = save([two, copy]);
    expect(rows(text)).toEqual([two, { ...copy, later: 2 }]);
    expect(text).toContain("# its copy");
    expect(rows(save([one, two, copy, { id: "a", name: "New" }]))).toEqual([{ ...one, later: 1 }, two, { ...copy, later: 2 }, { id: "a", name: "New" }]);
  });
});

describe("a number nobody changed", () => {
  it("is written as it was, too long or too big as it may be", () => {
    const raw = "later: 123456789012345678\nhash: 12e5678\nhex: 0xFF\nsmall: 1.50\nn: 5\nrows:\n  - { id: a, n: 1.0, was: 9007199254740993 }\n";
    const read = (text: string) => ({ n: (parseConfigYaml(text) as { n: number }).n });
    const keysAt = [["later"], ["hash"], ["hex"], ["small"], ["rows"]];
    expect(updateYamlText(raw, { n: 6 }, read, read(raw), { keepUnread: true, keysAt })).toBe(raw.replace("n: 5", "n: 6"));
  });
});
