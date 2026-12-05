import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Pages that were renamed, and the ways their old names turned up in text a
// person reads after the rename (#682). Each rename left a few strings
// behind that its own tests couldn't see, because nothing asserts the copy
// that merely mentions a page. A rename adds its old name here.
const RETIRED: { name: string; now: string; issue: number; patterns: RegExp[] }[] = [
  {
    name: "You",
    now: "My account",
    issue: 677,
    patterns: [/\b(?:under|from|in|on|open) You(?=[.,;:)"'<`]|\s*$)/m, /\bYou →/, /\bthe You page\b/i],
  },
  {
    name: "Checks",
    now: "Monitors",
    issue: 678,
    patterns: [/→ Checks\b/, /\bOpen Checks\b/, /\bthe Checks page\b/i],
  },
];

const ROOT = path.resolve(import.meta.dirname, "..");
const SOURCES = ["app", "components", "lib"];

function* sourceFiles(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "__fixtures__") yield* sourceFiles(full);
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      yield full;
    }
  }
}

// Code comments name pages by what they were when written, and nobody reads
// them in the app: only the rest is checked. A `//` after a colon or a quote
// is part of an address ("https://…"), not a comment.
const withoutComments = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

describe("retired page names", () => {
  const files = SOURCES.flatMap((d) => [...sourceFiles(path.join(ROOT, d))]);

  it("finds the source to check", () => {
    expect(files.length).toBeGreaterThan(100);
  });

  for (const retired of RETIRED) {
    it(`never calls ${retired.now} by its old name, ${retired.name} (#${retired.issue})`, () => {
      const found: string[] = [];
      for (const file of files) {
        const lines = withoutComments(fs.readFileSync(file, "utf8")).split("\n");
        lines.forEach((line, i) => {
          if (retired.patterns.some((p) => p.test(line)))
            found.push(`${path.relative(ROOT, file)}:${i + 1}: ${line.trim()}`);
        });
      }
      expect(found).toEqual([]);
    });
  }

  it("catches the strings it was written for", () => {
    const hits = (text: string) => RETIRED.some((r) => r.patterns.some((p) => p.test(text)));
    expect(hits("You can do this later under You.")).toBe(true);
    expect(hits('where: "You → Sign-in"')).toBe(true);
    expect(hits("with the switches in Admin → Checks")).toBe(true);
    expect(hits('link: "Open Checks"')).toBe(true);
    // Ordinary sentences that happen to start with "You" are not page names.
    expect(hits("If it's turned on You can sign in")).toBe(false);
    expect(hits("You can't remove your own account")).toBe(false);
    expect(hits("Status checks are on")).toBe(false);
  });
});
