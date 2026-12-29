import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

// Tailwind reads class names out of the source as text, and doesn't see one
// that runs straight into an expression: `max-md:invisible${more}` makes no
// style. A phone had My account's save line twice for it (#1393), with the
// class there on the element and nothing to say it did nothing.
const files = ["app", "components"].flatMap((dir) =>
  fs
    .readdirSync(path.join(__dirname, "..", dir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
    .map((f) => path.join(dir, f))
);
// A variant and its utility ("md:hidden", "@[40rem]:block") against a brace.
const AGAINST = /(?<![\w-])(?:[a-z@][\w@/.-]*(?:\[[^\]\s]*\])?|\[[^\]\s]*\]):[a-z-][\w./[\]-]*\$\{/g;

describe("class names", () => {
  it("don't run into an expression, where Tailwind can't read them", () => {
    expect("sticky max-md:invisible${x}".match(AGAINST)).toEqual(["max-md:invisible${"]);
    expect("sticky max-md:invisible ${x}".match(AGAINST)).toBeNull();
    const found = files.flatMap((f) => (fs.readFileSync(path.join(__dirname, "..", f), "utf8").match(AGAINST) ?? []).map((m) => `${f}: ${m}`));
    expect(found).toEqual([]);
  });
});
