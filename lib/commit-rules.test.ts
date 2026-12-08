import { describe, it, expect } from "vitest";
import { problems } from "../scripts/commit-rules.mjs";

const feature = [{ name: "Wall clocks", issues: [1] }];
const app = ["components/Clock.tsx", "CHANGELOG.md"];

describe("the commit rules", () => {
  it("ask for a changelog entry with a change to the app (#809)", () => {
    expect(problems("Add a clock", ["components/Clock.tsx"])).toHaveLength(1);
    expect(problems("Tidy a clock\n\nChangelog: none (a refactor)", ["components/Clock.tsx"])).toEqual([]);
    expect(problems("Test a clock", ["components/Clock.test.tsx"])).toEqual([]);
  });

  it("ask for documentation with a new or changed feature (#856)", () => {
    expect(problems("Add a clock", app, feature)).toEqual([expect.stringContaining('"Wall clocks"')]);
    expect(problems("Add a clock", [...app, "app/help/topics/admin-content.tsx"], feature)).toEqual([]);
    expect(problems("Add a clock", [...app, "site/src/content/docs/reference/config.md"], feature)).toEqual([]);
    expect(problems("Add a clock\n\nDocs: none (it explains itself)", app, feature)).toEqual([]);
    // A test of the Help isn't the Help.
    expect(problems("Add a clock", [...app, "app/help/help.test.tsx"], feature)).toHaveLength(1);
  });

  it("don't ask for it with a fix, or with no change to the app", () => {
    expect(problems("Fix a clock", app)).toEqual([]);
    expect(problems("Reword the changelog", ["CHANGELOG.md"], feature)).toEqual([]);
  });

  it("want a closing keyword for each issue", () => {
    expect(problems("Fix\n\nCloses #12, #34", [])).toHaveLength(1);
    expect(problems("Fix\n\nCloses #12, Closes #34", [])).toEqual([]);
  });
});
