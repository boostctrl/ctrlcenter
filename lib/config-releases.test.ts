import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as YAML from "js-yaml";
import { RELEASES, openHome } from "./__fixtures__/open";

// A home as each 3.x release saved it (#1446), read and saved by today's
// code: every one of them is stamped `schemaVersion: 3`, so what changed
// between two of them is the schema's to keep reading. The fixtures are the
// releases' own (lib/__fixtures__/README.md), with everything each could
// hold in them, and what they hold is read from them.

type Raw = Record<string, unknown>;
const isRecord = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(isRecord) : []);

// What a later release has taken away, or moved, since a file was saved.
// 3.5 put search in the site bar, and 3.7 gave each integration its own
// webhook; 3.8 dropped Readarr, whose project has ended.
const DROPPED = [/^integrations\[readarr\]/, /^settings\.webhooks\.(sonarr|radarr|seerr)/];
const searchIds = (raw: Raw) => list(raw.widgets).filter((w) => w.type === "search").map((w) => String(w.id));

// Every value of `want` that `got` hasn't, by its path. A list's rows are
// matched by their ids, where they have them.
function missing(want: unknown, got: unknown, at = ""): string[] {
  if (Array.isArray(want)) {
    if (!Array.isArray(got)) return [at];
    return want.flatMap((w, n) => {
      const id = isRecord(w) ? (w.id ?? w.key ?? w.builtin ?? w.widget) : undefined;
      const row = id === undefined ? got[n] : got.find((g) => isRecord(g) && (g.id ?? g.key ?? g.builtin ?? g.widget) === id);
      return missing(w, row, `${at}[${id ?? n}]`);
    });
  }
  if (isRecord(want)) return Object.entries(want).flatMap(([k, w]) => missing(w, isRecord(got) ? got[k] : undefined, at ? `${at}.${k}` : k));
  // Encrypted in the file, and read as it was typed.
  if (typeof want === "string" && want.startsWith("enc:v1:")) return typeof got === "string" && got !== "" && !got.startsWith("enc:") ? [] : [`${at}, encrypted`];
  return Object.is(want, got) ? [] : [`${at}: ${JSON.stringify(want)} is ${JSON.stringify(got)}`];
}

describe.each(RELEASES)("a config saved by %s", (release) => {
  let home: ReturnType<typeof openHome>;
  let store: typeof import("./config");
  let config: Awaited<ReturnType<typeof store.readConfigInternal>>;
  let text: string;
  let saved: Raw;
  const onDisk = () => fs.readFileSync(home.at("config.yaml"), "utf8");
  const old = (path: string) => DROPPED.some((d) => d.test(path)) || searchIds(saved).some((id) => path.startsWith(`widgets[${id}]`) || path.includes(`.sections[${id}]`));

  beforeAll(async () => {
    home = openHome(release);
    text = onDisk();
    saved = YAML.load(text) as Raw;
    // As the server starts (#1458), before anything reads it.
    await (await import("./config/last-version")).noteVersion();
    store = await import("./config");
    config = await store.readConfigInternal();
  });
  afterAll(() => home.close());

  it("is read with nothing left out", async () => {
    expect((await store.unreadConfigEntries()).map((e) => e.what)).toEqual(list(saved.integrations).some((i) => i.type === "readarr") ? ['integration "readarr"'] : []);
  });

  it("keeps every row's id and every value in it", () => {
    expect(missing(saved, config).filter((path) => !old(path))).toEqual([]);
  });

  it("has what moved where it lives now", () => {
    const webhooks = isRecord(saved.settings) && isRecord(saved.settings.webhooks) ? saved.settings.webhooks : {};
    for (const type of ["sonarr", "radarr", "seerr"]) {
      const was = webhooks[type];
      if (!isRecord(was) || !was.token) continue;
      const now = config.integrations.find((i) => i.type === type)?.webhook;
      expect(now, type).toMatchObject({ enabled: was.enabled === true, url: was.url ?? "" });
      expect(now?.token, type).toBe(`made-up-${type}-hook-token-${{ sonarr: "000001", radarr: "000002", seerr: "0000003" }[type]}`);
    }
    expect(config.widgets.some((w) => (w.type as string) === "search")).toBe(false);
  });

  it("is rewritten only where a step of the migration ran, with the file as it was beside it", () => {
    const steps = searchIds(saved).length > 0 || list(saved.integrations).every((i) => !("webhook" in i));
    expect(onDisk() !== text).toBe(steps);
    expect(fs.existsSync(home.at("config.yaml.bak"))).toBe(steps);
    if (steps) expect(fs.readFileSync(home.at("config.yaml.bak"), "utf8")).toBe(text);
  });

  it("keeps the file as it was among the dated copies, once", () => {
    const copies = fs.readdirSync(home.at("config-copies"));
    expect(copies.map((name) => name.slice(25))).toEqual(["before-upgrade.yaml"]);
    expect(fs.readFileSync(home.at(`config-copies/${copies[0]}`), "utf8")).toBe(text);
    expect(JSON.parse(fs.readFileSync(home.at("last-version.json"), "utf8"))).toHaveProperty("version");
  });

  it("changes nothing else when it's saved, and nothing at all the second time", async () => {
    const before = onDisk().split("\n");
    await store.updateSettings({ title: "Renamed" });
    const after = onDisk().split("\n");
    // Line for line, comments and all: the title, and what its release kept
    // as it was typed, which is encrypted now.
    expect(after).toHaveLength(before.length);
    const changed = after.filter((line, n) => line !== before[n] && !(/: '?enc:v1:/.test(line) && !before[n].includes("enc:v1:")));
    expect(changed.map((line) => line.trim())).toEqual(["title: Renamed"]);
    const again = await store.readConfigInternal();
    expect(again).toEqual({ ...config, settings: { ...config.settings, title: "Renamed" } });
    const once = onDisk();
    await store.updateSettings({ title: "Renamed" });
    expect(onDisk()).toBe(once);
  });
});

// #1437: the builds of 3.10.0's last week could fetch a story's article, on a
// card set to and for those a set gave it to, and wrote both in the file.
it("reads a file from a build that fetched articles as if it never had, and restores its backup", async () => {
  const home = openHome("3.10");
  try {
    const store = await import("./config");
    const { importListError } = await import("./schema");
    const as = await store.readConfigInternal();
    const text = fs.readFileSync(home.at("config.yaml"), "utf8");
    const theirs = text
      .replace("    reading: noPictures\n", "$&    fullArticles: true\n")
      .replace("      - readingPage\n      - mediaPage\n", "      - readingPage\n      - fullArticles\n      - mediaPage\n")
      .replace("      kids:\n        - readingPage\n", "$&        - fullArticles\n");
    expect(theirs.match(/fullArticles/g)).toHaveLength(3);
    fs.writeFileSync(home.at("config.yaml"), theirs);
    expect(await store.readConfigInternal()).toEqual(as);
    expect(await store.unreadConfigEntries()).toEqual([]);
    await store.updateSettings({ title: "Renamed" });
    expect(await store.readConfigInternal()).toEqual({ ...as, settings: { ...as.settings, title: "Renamed" } });
    const backup = { ...as, auth: { ...as.auth, ...((YAML.load(theirs) as Raw).auth as Raw) }, widgets: as.widgets.map((w) => (w.id === "news" ? { ...w, fullArticles: true } : w)) };
    expect(importListError(backup)).toBeNull();
    expect((await store.replaceConfig(backup)).widgets).toEqual(as.widgets);
  } finally {
    home.close();
  }
});

it("has a fixture of each release the checks are about", () => {
  expect(RELEASES).toEqual(expect.arrayContaining(["3.0", "3.4", "3.6", "3.8", "3.9"]));
  for (const release of RELEASES) expect(fs.existsSync(path.join(__dirname, "__fixtures__", `config-${release}.yaml`)), release).toBe(true);
});
