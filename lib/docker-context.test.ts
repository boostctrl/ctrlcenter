import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

// The image is built from what .dockerignore leaves (the Dockerfile's
// `COPY . .`), and `next build` type-checks every TypeScript file there. A
// file that's left in and imports one that's left out builds everywhere but
// in the image: lib/docs.test.ts and the site's search did, and no image was
// built for three days before a nightly said so (#893). CI doesn't build the
// image, so this is what catches it there.
const ROOT = path.resolve(import.meta.dirname, "..");

// A .dockerignore line as a test on a path from the root. Enough of Docker's
// rules for the lines this file has: a name is a path from the root, `**/`
// is any number of folders, `*` stops at a slash, and a folder takes
// everything in it.
function ignoreRule(line: string): (rel: string) => boolean {
  const pattern = line.replace(/^\/+|\/+$/g, "");
  const source = pattern
    .split(/(\*\*\/|\*)/)
    .map((part) => (part === "**/" ? "(?:.*/)?" : part === "*" ? "[^/]*" : part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")))
    .join("");
  const re = new RegExp(`^${source}(?:/|$)`);
  return (rel) => re.test(rel);
}

function ignoreRules(text: string): (rel: string) => boolean {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  // An exception (`!keep`) would need the order kept; say so rather than
  // read it wrong.
  if (lines.some((l) => l.startsWith("!"))) throw new Error("this test doesn't read .dockerignore exceptions (!)");
  const rules = lines.map(ignoreRule);
  return (rel) => rules.some((rule) => rule(rel));
}

const ignored = ignoreRules(fs.readFileSync(path.join(ROOT, ".dockerignore"), "utf8"));
const SOURCE = /\.(ts|tsx|mts)$/;

function sourcesInContext(dir = ""): string[] {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (ignored(rel) || entry.name.startsWith(".")) return [];
    if (entry.isDirectory()) return sourcesInContext(rel);
    return SOURCE.test(entry.name) ? [rel] : [];
  });
}

// The files a source file imports from the repository: `./x`, `../x` and
// `@/x`, as paths from the root. Packages aren't its concern.
function imports(rel: string): string[] {
  const text = fs.readFileSync(path.join(ROOT, rel), "utf8");
  const specifiers = [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g)].map((m) => m[1]);
  return specifiers.flatMap((spec) => {
    if (spec.startsWith("@/")) return [spec.slice(2)];
    if (spec.startsWith(".")) return [path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec))];
    return [];
  });
}

describe(".dockerignore", () => {
  it("reads its own lines the way Docker does", () => {
    const rule = ignoreRules("# a comment\nnode_modules\nconfig/\n**/*.test.ts\n");
    expect(rule("node_modules/next/index.js")).toBe(true);
    expect(rule("config/config.yaml")).toBe(true);
    expect(rule("lib/config/index.ts")).toBe(false);
    expect(rule("lib/schema.test.ts")).toBe(true);
    expect(rule("a.test.ts")).toBe(true);
    expect(rule("lib/schema.ts")).toBe(false);
    expect(rule("lib/schema.test.tsx")).toBe(false);
  });

  it("leaves the image's build every file its sources import", () => {
    const sources = sourcesInContext();
    // The walk found the app, not an empty folder.
    expect(sources).toContain("lib/docs-site.ts");
    expect(sources.some((rel) => rel.startsWith("site/"))).toBe(false);
    const missing = sources.flatMap((rel) =>
      imports(rel)
        // .next/ is what the build itself writes: next-env.d.ts, which a
        // build leaves behind, imports its types, and the image's build
        // writes them again.
        .filter((target) => !target.startsWith("..") && !target.startsWith(".next/") && ignored(target))
        .map((target) => `${rel} imports ${target}, which .dockerignore keeps out of the image`),
    );
    expect(missing).toEqual([]);
  });
});
