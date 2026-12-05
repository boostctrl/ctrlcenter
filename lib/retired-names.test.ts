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
    // The word before the name in either case: "Open You" was missed (#698).
    patterns: [/\b(?:[Uu]nder|[Ff]rom|[Ii]n|[Oo]n|[Oo]pen) You(?=[.,;:)"'<`]|\s*$)/m, /\bYou →/, /\bthe You page\b/i, /\byour account page\b/i],
  },
  {
    name: "Checks",
    now: "Monitors",
    issue: 678,
    patterns: [/→ Checks\b/, /\bOpen Checks\b/, /\bthe Checks page\b/i],
  },
];

// A link or redirect to the account page's old address (#698).
const OLD_ADDRESS = /(?:["'`>]|next=)\/you(?=[?#&"'`/<]|$)/;

const ROOT = path.resolve(import.meta.dirname, "..");
const SOURCES = ["app", "components", "lib"];

function* sourceFiles(dir: string, ext = /\.tsx?$/): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "__fixtures__") yield* sourceFiles(full, ext);
    } else if (ext.test(entry.name) && !/\.test\.[mc]?[jt]sx?$/.test(entry.name)) {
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

  // #698: the page moved from /you to /account; /you is an alias, and the
  // one place that names it is where the alias is defined.
  it("links to My account at /account, not /you", () => {
    const alias = path.join(ROOT, "lib", "account-page.ts");
    const found: string[] = [];
    // The smoke run and the screenshots open pages by address too.
    for (const file of [...files, ...sourceFiles(path.join(ROOT, "scripts"), /\.m?js$/)]) {
      if (file === alias) continue;
      const lines = withoutComments(fs.readFileSync(file, "utf8")).split("\n");
      lines.forEach((line, i) => {
        if (OLD_ADDRESS.test(line)) found.push(`${path.relative(ROOT, file)}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(found).toEqual([]);
  });

  it("catches the strings it was written for", () => {
    const hits = (text: string) => RETIRED.some((r) => r.patterns.some((p) => p.test(text)));
    expect(hits("You can do this later under You.")).toBe(true);
    expect(hits('where: "You → Sign-in"')).toBe(true);
    expect(hits("with the switches in Admin → Checks")).toBe(true);
    expect(hits('link: "Open Checks"')).toBe(true);
    expect(hits("<Link href={href}>Open You</Link>")).toBe(true);
    expect(hits("turn it on from your account page first")).toBe(true);
    expect(OLD_ADDRESS.test('href="/you?section=sign-in"')).toBe(true);
    expect(OLD_ADDRESS.test("redirect(`/you`)")).toBe(true);
    expect(OLD_ADDRESS.test('new URL("/you", origin)')).toBe(true);
    expect(OLD_ADDRESS.test('href="/login?next=/you"')).toBe(true);
    expect(OLD_ADDRESS.test("<Code>/you#theme=&lt;code&gt;</Code>")).toBe(true);
    expect(OLD_ADDRESS.test('"/youtube"')).toBe(false);
    // Ordinary sentences that happen to start with "You" are not page names.
    expect(hits("If it's turned on You can sign in")).toBe(false);
    expect(hits("You can't remove your own account")).toBe(false);
    expect(hits("Status checks are on")).toBe(false);
  });
});
