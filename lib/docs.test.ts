import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import * as YAML from "js-yaml";
import { DOCS, DOCS_PLACES } from "./docs-site";
import { configSchema } from "./schema";
import { settingsSchema } from "./schema/settings";
import { themeSchema } from "./schema/theme";
import { DENSITY_IDS, DESIGN_IDS, MOTION_IDS, SCENE_IDS, SEMANTIC_KEYS, TUNE_FIELDS, WALLPAPER_FIT_IDS } from "./theme";
import { FONT_IDS } from "./fonts";
import { WIDGET_DEFS } from "./widgets/defs";
import { search, type Page } from "../site/src/search";

// The documentation site (site/, #856) against the app it describes. Its
// guide and integration pages are made from the app when it's built, so they
// can't fall behind. These are the pages written by hand, which can.
const ROOT = path.resolve(import.meta.dirname, "..");
const DOCS_SRC = path.join(ROOT, "site", "src");
const DOCS_DIR = path.join(DOCS_SRC, "content", "docs");
// Made when the site is built, if it has been.
const GENERATED = ["guide", "integrations", "project"].map((d) => path.join(DOCS_DIR, d) + path.sep);

function files(dir: string, ext: RegExp): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : files(file, ext);
    return ext.test(e.name) ? [file] : [];
  });
}
const read = (...at: string[]) => fs.readFileSync(path.join(...at), "utf8");
const reference = (name: string) => read(DOCS_DIR, "reference", `${name}.md`);
// Its own code block or a word in one: `like this`.
const names = (text: string, name: string) => new RegExp(`(^|[^\\w.])${name}([^\\w]|$)`, "m").test(text);

const pages = files(DOCS_SRC, /\.mdx?$/).filter((f) => !GENERATED.some((g) => f.startsWith(g)));

// What of `written` isn't in `kept`: a key the app doesn't know, or a value
// it won't have.
function lost(written: unknown, kept: unknown, at = ""): string[] {
  if (Array.isArray(written)) {
    if (!Array.isArray(kept)) return [at];
    return written.flatMap((w, i) => lost(w, kept[i], `${at}[${i}]`));
  }
  if (typeof written === "object" && written !== null) {
    if (typeof kept !== "object" || kept === null) return [at];
    return Object.entries(written).flatMap(([k, w]) => lost(w, (kept as Record<string, unknown>)[k], at ? `${at}.${k}` : k));
  }
  return written === kept ? [] : [at];
}

describe("the documentation (#856)", () => {
  const examples = pages.flatMap((file) =>
    [...fs.readFileSync(file, "utf8").matchAll(/^([ \t]*)```yaml title="config\.yaml"\n([\s\S]*?)\n\1```/gm)].map((m, i) => ({
      name: `${path.relative(DOCS_SRC, file)} #${i + 1}`,
      yaml: m[2].split("\n").map((l) => l.slice(m[1].length)).join("\n"),
    }))
  );

  it("has config.yaml examples to check", () => {
    expect(examples.length).toBeGreaterThan(8);
  });

  it.each(examples)("gives a config.yaml example the app reads whole: $name", ({ yaml }) => {
    const written = YAML.load(yaml);
    expect(lost(written, configSchema.parse(written))).toEqual([]);
  });

  it("covers every environment variable the app reads", () => {
    // Set by the image, the app itself or a test: nobody running it sets one.
    const own = new Set(["CTRLCENTER_BUILD", "CTRLCENTER_PEER_HEADER", "CTRLCENTER_TEST_KEY", "NEXT_RUNTIME", "NODE_ENV"]);
    const source = ["app", "components", "lib"]
      .flatMap((d) => files(path.join(ROOT, d), /(?<!\.test)\.tsx?$/))
      .map((f) => fs.readFileSync(f, "utf8"))
      .concat(read(ROOT, "scripts", "server-entry.mjs"))
      .join("\n");
    const used = new Set([
      ...[...source.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]),
      ...[...source.matchAll(/["'`](CTRLCENTER_[A-Z0-9_]*[A-Z0-9])["'`]/g)].map((m) => m[1]),
    ]);
    expect(used.size).toBeGreaterThan(15);
    const page = reference("environment");
    expect([...used].filter((v) => !own.has(v) && !names(page, v)).sort()).toEqual([]);
  });

  it("covers every section of config.yaml, every setting and every widget", () => {
    // Kept by CtrlCenter, not set by hand.
    const own = new Set(["settingsButton", "setupComplete", "setupStep", "integrationOrder"]);
    const page = reference("config");
    const all = [...Object.keys(configSchema.shape), ...Object.keys(settingsSchema.shape), ...WIDGET_DEFS.map((d) => d.id)];
    expect(all.filter((k) => !own.has(k) && !names(page, k))).toEqual([]);
  });

  it("covers every part of a theme, and every choice of it", () => {
    const page = reference("config");
    // A name ending in Light is its twin for light mode, which the page says
    // once. A preset is the admin's own note of which tile was pressed.
    const keys = Object.keys(themeSchema.shape).filter((k) => !k.endsWith("Light") && k !== "preset");
    const all = [...keys, ...DESIGN_IDS, ...SCENE_IDS, ...FONT_IDS, ...DENSITY_IDS, ...MOTION_IDS, ...WALLPAPER_FIT_IDS, ...SEMANTIC_KEYS, ...TUNE_FIELDS.map((f) => f.key)];
    expect(all.filter((k) => !names(page, k))).toEqual([]);
  });

  it.each(Object.entries(DOCS_PLACES))("has the place the app links to: %s", (_, href) => {
    const [page, heading] = href.slice(DOCS.length).split("#");
    const text = read(DOCS_DIR, `${page.replace(/\/$/, "")}.md`);
    const headings = [...text.matchAll(/^#{2,4} (.+)$/gm)].map((m) => m[1].toLowerCase().replace(/[^\w\- ]/g, "").replaceAll(" ", "-"));
    if (heading) expect(headings).toContain(heading);
  });

  it("has no notes for an integration there isn't", async () => {
    const { SERVICE_META } = await import("./services/ids");
    const noted = files(path.join(DOCS_SRC, "notes", "integrations"), /\.md$/).map((f) => path.basename(f, ".md"));
    expect(noted.filter((id) => !(id in SERVICE_META))).toEqual([]);
  });
});

describe("the documentation's search (#856)", () => {
  const page = (path: string, title: string, text: string): Page => ({ path, title, description: "", parts: [{ title: "", anchor: "", text }] });
  const site = [
    page("start/single-sign-on/", "Single sign-on", "Sign in with Nextcloud or Authentik."),
    page("guide/your-account/", "Your account", "Turn on two-factor authentication, or add a passkey."),
    page("start/upgrading/", "Upgrading", "Pull the new image."),
    page("integrations/pihole/", "Pi-hole", "Blocked queries."),
    page("integrations/", "Integrations", "What a service reports."),
    page("guide/integrations/", "Integrations", "A reverse proxy in front of qBittorrent."),
    page("reference/environment/", "Environment variables", "TRUSTED_PROXIES names the proxies in front."),
  ];
  const first = (query: string) => search(site, query).hits[0]?.href;

  it.each([
    ["sso", "start/single-sign-on/"],
    ["2fa", "guide/your-account/"],
    ["how do I update it?", "start/upgrading/"],
    ["pihole", "integrations/pihole/"],
    ["pi-hole", "integrations/pihole/"],
    ["trusted proxies", "reference/environment/"],
    ['"two-factor"', "guide/your-account/"],
  ])("finds %s by what the pages call it", (query, href) => {
    expect(first(query)).toBe(href);
  });

  it("guesses at a misspelt word, and says so", () => {
    const { hits, instead } = search(site, "qbitorrent");
    expect(hits[0].href).toBe("guide/integrations/");
    expect(instead).toBe("qbittorrent");
    expect(search(site, "zzzzzzzz")).toEqual({ hits: [], more: false, instead: null });
  });

  it("says which section a page is in, and when there's more than it lists", () => {
    const { hits, more } = search(site, "integrations", 1);
    expect(hits[0].section).toBe("Integrations");
    expect(more).toBe(true);
  });
});
