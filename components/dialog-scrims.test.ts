import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

// A glass card straight on a dialog's dark scrim takes its colour from the
// scrim, which leaves light-mode text unreadable (#269, #680). Every dialog
// that dims the page puts an opaque base under its card.
const ROOT = path.join(__dirname, "..");
// Its place on the page is its own, or the one most share (components/backdrop.ts).
const SCRIM = /(?:fixed inset-0|\$\{BACKDROP\}) z-(?:50|\[55\]|\[70\])[^"`]*bg-black\//;

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return e.name.endsWith(".tsx") && !e.name.includes(".test.") ? [p] : [];
  });
}

describe("dialogs over a scrim", () => {
  it("put an opaque base under their glass card", () => {
    const dialogs = [...files(path.join(ROOT, "components")), ...files(path.join(ROOT, "app"))].filter((f) =>
      SCRIM.test(fs.readFileSync(f, "utf8"))
    );
    // The scan finds them: there are six, and the calendar's.
    expect(dialogs.length).toBeGreaterThanOrEqual(6);
    const bare = dialogs
      .filter((f) => !fs.readFileSync(f, "utf8").includes("rounded-[var(--surface-radius)] bg-background"))
      .map((f) => path.relative(ROOT, f));
    expect(bare).toEqual([]);
  });
});
