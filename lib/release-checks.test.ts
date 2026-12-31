import { describe, it, expect } from "vitest";
import { features } from "../scripts/changelog.mjs";
import { addedSince, forCandidate, isResult, joined, late, missingFixture, suspension, untried, weeksMilestone } from "../scripts/release-checks.mjs";

// What a release asks of the features in it (#848): scripts/release-checks.mjs.
const CHANGELOG = `# Changelog

Each release groups changes under **Added** and the rest.

## [Unreleased]

### Added

- **Thirteen more services.** Pi-hole, Immich and
  others connect. (#755)
- The admin Overview says when alerts fail: a channel
  whose last alert failed. (#753, #754)

### Changed

- **The Quick start says more.** (#791)

### Fixed

- **Backups carry their date.** (#787)

## [3.7.0-rc.1] - 2026-12-11

### Added

- **Recovery codes can be copied.** (#790)

## [3.6.0] - 2026-12-06

### Added

- **An ambient view for a kiosk.** (#649)
`;

describe("a release's features (#848)", () => {
  it("are what's added and changed in Unreleased, not its fixes or what's out", () => {
    expect(features(CHANGELOG)).toEqual([
      { name: "Thirteen more services", issues: [755] },
      { name: "The admin Overview says when alerts fail", issues: [753, 754] },
      { name: "The Quick start says more", issues: [791] },
    ]);
  });

  it("take in a release candidate's, which are folded back into Unreleased", () => {
    expect(features(CHANGELOG, { candidates: true }).map((f) => f.issues[0])).toEqual([755, 753, 791, 790]);
  });

  it("are none when nothing waits", () => {
    expect(features("# Changelog\n\n## [Unreleased]\n\n## [3.6.0] - 2026-12-06\n\n### Added\n\n- **Old.** (#1)\n")).toEqual([]);
  });

  it("are late when they weren't there at the cutoff", () => {
    const then = features(CHANGELOG);
    const ambient = { name: "The ambient view, redone", issues: [847] };
    expect(late([...then, ambient], then)).toEqual([ambient]);
  });

  it("aren't late for being reworded, or folded in from a candidate", () => {
    const then = features(CHANGELOG, { candidates: true });
    expect(late([{ name: "Services, thirteen more", issues: [755] }, { name: "Copy your recovery codes", issues: [790] }], then)).toEqual([]);
  });

  it("are late when an entry that was there names an issue since (#1090)", () => {
    const then = features(CHANGELOG);
    const grown = { name: "The Quick start says more", issues: [791, 1090] };
    expect(late([grown], then)).toEqual([grown]);
    expect(addedSince(grown, then)).toEqual([1090]);
    // Reworded as well.
    expect(late([{ name: "A fuller Quick start", issues: [791, 1090] }], then)).toHaveLength(1);
  });

  it("aren't late for taking in an entry that was there", () => {
    const then = features(CHANGELOG);
    expect(late([{ name: "The admin Overview says more", issues: [753, 754, 791] }], then)).toEqual([]);
  });
});

describe("the 24-hour rule, set aside (#848)", () => {
  const suspended = new Map([["2026-12-13", "the maintainer, 2026-12-12"]]);

  it("is set aside for the week's release the maintainer named, by its day in New York", () => {
    expect(suspension(Date.parse("2026-12-13T10:23:00-05:00"), suspended)).toBe("the maintainer, 2026-12-12");
    // Late on the Sunday in New York is already Monday in UTC.
    expect(suspension(Date.parse("2026-12-14T03:00:00Z"), suspended)).toBe("the maintainer, 2026-12-12");
  });

  it("holds for every other release", () => {
    expect(suspension(Date.parse("2026-12-20T10:23:00-05:00"), suspended)).toBeUndefined();
    // Early on the Sunday in UTC is still Saturday in New York.
    expect(suspension(Date.parse("2026-12-13T03:00:00Z"), suspended)).toBeUndefined();
  });

  it("holds for next week's release as recorded", () => {
    expect(suspension(Date.parse("2026-12-20T10:23:00-05:00"))).toBeUndefined();
  });
});

describe("what the week's candidate showed was needed (the maintainer, 2026-12-26)", () => {
  const milestones: Record<number, string> = { 1389: "Theming and the board editor", 1390: "3.9.0", 1391: "Permission sets and the cleanup", 1392: "" };
  const asked = (issues: number[], more: { candidate?: boolean; unreleased?: boolean } = {}) =>
    forCandidate({ candidate: true, unreleased: true, issues, milestoneOf: (n: number) => milestones[n] ?? "", version: "3.9.0", themes: ["Theming and the board editor"], ...more });

  it("finds the week's milestone by the version, or by the week's theme before it's renamed", () => {
    expect(weeksMilestone("3.9.0", "3.9.0")).toBe(true);
    expect(weeksMilestone("3.7.1: the bug backlog", "3.7.1")).toBe(true);
    expect(weeksMilestone("Theming and the board editor", "3.9.0", ["Theming and the board editor"])).toBe(true);
    expect(weeksMilestone("3.9.1", "3.9.0")).toBe(false);
    expect(weeksMilestone("3.9.0-ish", "3.9.0")).toBe(false);
    expect(weeksMilestone("", "3.9.0", [""])).toBe(false);
  });

  it("lets in a feature added after the candidate, for it, in the week's milestone", () => {
    expect(asked([1389])).toBe(true);
    expect(asked([1389, 1390])).toBe(true);
  });

  it("holds back one unrelated to the week: another week's issue, or none", () => {
    expect(asked([1391])).toBe(false);
    expect(asked([1389, 1391])).toBe(false);
    expect(asked([1392])).toBe(false);
    expect(asked([])).toBe(false);
  });

  it("holds back one with no candidate out, or that the candidate already had", () => {
    expect(asked([1389], { candidate: false })).toBe(false);
    expect(asked([1389], { unreleased: false })).toBe(false);
  });
});

describe("a try-out's result (#848)", () => {
  const since = Date.parse("2026-12-06T19:35:00-05:00");
  const comment = { user: "boostctrl", at: "2026-12-08T08:00:00Z", body: "**Tried** on 02f1e88: it holds up." };

  it("is the maintainer's comment that opens with Tried, since the last release", () => {
    expect(isResult(comment, since)).toBe(true);
    expect(isResult({ ...comment, body: "Tried on 02f1e88." }, since)).toBe(true);
  });

  it("isn't anyone else's, an older one, or one that only mentions it", () => {
    expect(isResult({ ...comment, user: "someone" }, since)).toBe(false);
    expect(isResult({ ...comment, at: "2026-12-05T08:00:00Z" }, since)).toBe(false);
    expect(isResult({ ...comment, body: "I tried it and it broke." }, since)).toBe(false);
    expect(isResult({ ...comment, body: "Tries hard." }, since)).toBe(false);
  });
});

// #961: View as's entry named #786 and #948 and passed on #786's result,
// though #953 was added to it after that result, and hadn't been tried.
describe("an entry tried before an issue was added to it (#961)", () => {
  const since = Date.parse("2026-12-06T19:35:00-05:00");
  const t = (day: number) => Date.parse(`2026-12-${String(day).padStart(2, "0")}T12:00:00Z`);
  const entry = { name: "See what a member sees", issues: [786, 948, 953] };
  const history = [
    { sha: "a1", at: t(10), features: [{ name: "Thirteen more services", issues: [755] }] },
    { sha: "b2", at: t(11), features: [{ name: "See what a member sees", issues: [786, 948] }] },
    { sha: "c3", at: t(13), features: [{ name: "See what a member sees", issues: [786, 948, 953] }] },
  ];
  const added = joined(entry, history, since);
  const results = (r: Record<number, number[]>) => new Map(Object.entries(r).map(([n, at]) => [Number(n), at]));

  it("knows when each issue was added: the first ones with the entry, as of the last release", () => {
    expect(Object.fromEntries(added)).toEqual({ 786: { at: since, sha: "" }, 948: { at: since, sha: "" }, 953: { at: t(13), sha: "c3" } });
  });

  it("holds the entry until what was added is tried", () => {
    expect(untried(entry, results({ 786: [t(12)] }), added)).toEqual([953]);
  });

  it("passes it on a result for the added issue, or a later one for the entry", () => {
    expect(untried(entry, results({ 786: [t(12)], 953: [t(13)] }), added)).toEqual([]);
    expect(untried(entry, results({ 786: [t(12), t(14)] }), added)).toEqual([]);
    // A try-out left before the commit that added it, on its own issue.
    expect(untried(entry, results({ 786: [t(12)], 953: [t(12)] }), added)).toEqual([]);
  });

  it("asks nothing more of an entry that named its issues from the start", () => {
    const first = joined({ name: "Setup's apps step", issues: [788, 805] }, [{ sha: "d4", at: t(8), features: [{ name: "Setup's apps step", issues: [788, 805] }] }], since);
    expect(untried({ name: "Setup's apps step", issues: [788, 805] }, results({ 788: [t(7)] }), first)).toEqual([]);
  });

  it("follows an entry that was reworded, or that took in another", () => {
    const folded = joined({ name: "Signed-out visitors", issues: [785, 1008] }, [
      { sha: "e5", at: t(7), features: [{ name: "What signed-out visitors see", issues: [785] }] },
      { sha: "f6", at: t(12), features: [{ name: "What signed-out visitors see", issues: [785] }, { name: "The row is information", issues: [1008] }] },
      { sha: "a7", at: t(13), features: [{ name: "Signed-out visitors", issues: [785, 1008] }] },
    ], since);
    expect(folded.get(785)).toEqual({ at: since, sha: "" });
    expect(folded.get(1008)).toEqual({ at: t(13), sha: "a7" });
    // Reworded and given an issue in the same commit.
    const reworded = joined(entry, [
      { sha: "b2", at: t(11), features: [{ name: "View as", issues: [786, 948] }] },
      { sha: "c3", at: t(13), features: [{ name: "See what a member sees", issues: [786, 948, 953] }] },
    ], since);
    expect(reworded.get(953)).toEqual({ at: t(13), sha: "c3" });
    // Through a release that was undone, as 3.7.0's first was.
    const undone = joined(entry, [...history.slice(0, 2), { sha: "r9", at: t(12), features: [] }, ...history.slice(2)], since);
    expect(undone.get(953)).toEqual({ at: t(13), sha: "c3" });
  });

  it("doesn't take another entry that shares an issue for this one", () => {
    const pihole = { name: "Pi-hole", issues: [755, 900] };
    const engine = { name: "Integrations as data", issues: [755] };
    const history = [
      { sha: "a1", at: t(9), features: [{ ...engine, name: "The engine" }] },
      { sha: "b2", at: t(10), features: [engine] },
      { sha: "c3", at: t(11), features: [engine, pihole] },
    ];
    const added = joined(pihole, history, since, [engine, pihole]);
    expect(Object.fromEntries(added)).toEqual({ 755: { at: since, sha: "" }, 900: { at: since, sha: "" } });
    // Tried before it was pushed, on the engine's issue.
    expect(untried(pihole, results({ 755: [t(10)] }), added)).toEqual([]);
  });

  it("takes an issue added and not yet committed as untried until it has a result", () => {
    const now = { ...entry, issues: [...entry.issues, 999] };
    const added = joined(now, history, since);
    expect(untried(now, results({ 786: [t(14)], 953: [t(14)] }), added)).toEqual([999]);
    expect(joined({ name: "New", issues: [1] }, history, since).get(1)).toEqual({ at: since, sha: "" });
  });
});

describe("a config among the fixtures for each release that changes it (#1446)", () => {
  const schema = "lib/schema/services.ts";

  it("asks for it when what a config can hold has changed", () => {
    expect(missingFixture("3.11.0", [schema, "lib/schema/services.test.ts", "components/x.tsx"])).toEqual({ fixture: "lib/__fixtures__/config-3.11.yaml", shapes: [schema] });
  });

  it("asks a patch for its minor's, made again", () => {
    expect(missingFixture("3.11.2", [schema])?.fixture).toBe("lib/__fixtures__/config-3.11.yaml");
    expect(missingFixture("3.11.2", [schema, "lib/__fixtures__/config-3.11.yaml"])).toBeNull();
  });

  it("isn't satisfied by another release's", () => {
    expect(missingFixture("3.11.0", [schema, "lib/__fixtures__/config-3.1.yaml", "lib/__fixtures__/config-3.10.yaml"])).not.toBeNull();
  });

  it("asks for nothing when only the schema's tests have changed, or something else", () => {
    expect(missingFixture("3.11.0", ["lib/schema/services.test.ts", "lib/config/store.ts", "CHANGELOG.md"])).toBeNull();
  });
});
