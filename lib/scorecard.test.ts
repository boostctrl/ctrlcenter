import { describe, expect, it } from "vitest";
import { audits, checklist, followUps, lines, movement, patches } from "../scripts/scorecard.mjs";

const issue = (number: number, over: Record<string, unknown> = {}) => ({ number, created_at: "2026-12-22T10:00:00Z", closed_at: null, state_reason: null, author_association: "OWNER", user: { type: "User" }, labels: [], body: "", ...over });

// The week's scorecard (#1276), from what GitHub answers.
describe("the scorecard", () => {
  const body = "**In order**\n\n1. - [x] #822 Review the home board\n5. - [ ] #823 About 36 fonts\n- [x] #1318 and #1323, together: headings\n- Partly done in #1372\n";

  it("reads a tracker's checklist, numbered or not, and nothing else", () => {
    expect(checklist(body)).toEqual([
      { done: true, text: "#822 Review the home board", issues: [822] },
      { done: false, text: "#823 About 36 fonts", issues: [823] },
      { done: true, text: "#1318 and #1323, together: headings", issues: [1318, 1323] },
    ]);
    expect(checklist(null)).toEqual([]);
  });

  it("counts the week's issues, planned and not, without pull requests or what was turned down", () => {
    const since = Date.parse("2026-12-20T15:47:43Z");
    const closed = { created_at: "2026-12-10T00:00:00Z", closed_at: "2026-12-23T00:00:00Z", state_reason: "completed" };
    const issues = [
      issue(1),
      issue(2, { author_association: "NONE" }),
      issue(3, { pull_request: {} }),
      issue(822, closed),
      issue(5, closed),
      issue(6, { ...closed, state_reason: "not_planned" }),
      issue(7, { ...closed, closed_at: "2026-12-19T00:00:00Z" }),
    ];
    expect(movement(issues, new Set([822]), since)).toEqual({ opened: 2, outside: 1, closed: 2, closedPlanned: 1 });
  });

  it("names the patches of the last minor release, candidates aside", () => {
    const r = (tag_name: string, published_at: string, prerelease = false) => ({ tag_name, published_at, prerelease });
    const old = [r("v3.7.1", "2026-12-16T02:00:00Z"), r("v3.7.0", "2026-12-14T02:00:00Z"), r("v3.6.0", "2026-12-07T00:00:00Z")];
    expect(patches(old)).toEqual({ version: "3.7.0", patches: ["3.7.1"] });
    expect(patches([r("v3.8.0-rc.1", "2026-12-19T00:00:00Z", true), ...old])).toEqual({ version: "3.7.0", patches: ["3.7.1"] });
    expect(patches([])).toBeNull();
  });

  it("puts an audit's findings together, and counts those that blocked someone", () => {
    const day = (d: string, n: number, text = "") => Array.from({ length: n }, (_, i) => issue(i, { created_at: `${d}T1${i % 10}:00:00Z`, body: i === 0 ? text : "" }));
    const found = [
      ...day("2026-12-22", 6, "Found by the persona audit; the phone member (slowed, nearly blocked)."),
      ...day("2026-12-20", 1, "a finding on its own"),
      ...day("2026-12-13", 5, "Found by the persona audit (the household; **blocked**)."),
    ];
    expect(audits(found)).toEqual([
      { day: "2026-12-22", findings: 6, blocked: 0 },
      { day: "2026-12-13", findings: 5, blocked: 1 },
    ]);
  });

  it("says each in a line, what's left of the plan by its issues", () => {
    const out = lines({ tracker: { number: 837 }, items: checklist(body), moved: { opened: 9, outside: 1, closed: 7, closedPlanned: 4 }, bugs: 3, last: { version: "3.8.0", patches: [] }, integrations: 50, audit: [], gone: [{ name: "Security pass", day: "2026-12-19" }] });
    expect(out[0]).toBe("- **Planned** (#837): 2 of 3 done. Not done: #823");
    expect(out[1]).toBe("- **Issues**: 9 opened (1 from outside), 7 closed (4 on the tracker, 3 not)");
    expect(out.at(-1)).toBe("- **Runs without a report**: Security pass, 2026-12-19");
  });

  it("counts what try-outs left that nobody has planned or closed", () => {
    const open = [
      { labels: [{ name: "follow-up" }], body: "- [ ] one\n- [x] done\n  - [ ] nested" },
      { labels: [{ name: "follow-up" }], body: "Prose, no list." },
      { labels: [{ name: "bug" }], body: "- [ ] not one" },
    ];
    expect(followUps(open)).toEqual({ issues: 2, items: 2 });
    const out = lines({ tracker: null, items: [], moved: { opened: 0, outside: 0, closed: 0, closedPlanned: 0 }, bugs: 0, follow: followUps(open), last: null, integrations: 50, audit: [], gone: [] });
    expect(out).toContain("- **Open follow-ups**: 2 issues, 2 items unticked");
  });
});
