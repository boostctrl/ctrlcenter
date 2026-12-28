import { describe, it, expect } from "vitest";
import { closingRefs, holders, issueWait, pullWaits, takenBy, takingWords } from "../scripts/claims.mjs";

// #1078: an issue is held by an outside contributor assigned to it, or by
// an open pull request of theirs that closes it, which GitHub often can't
// assign them for.
describe("what outside contributors hold", () => {
  it("reads the issues a pull request closes, one per keyword, as GitHub does", () => {
    expect(closingRefs("fix: capitalize Mode buttons\n\nCloses #1061")).toEqual([1061]);
    expect(closingRefs("Fixes #12, Resolves: #34 and closes #12")).toEqual([12, 34]);
    expect(closingRefs("Mentions #5 and builds on #6")).toEqual([]);
    expect(closingRefs(null)).toEqual([]);
  });

  it("names who holds an issue, by assignment or by pull request, leaving our own out", () => {
    const pulls = [{ number: 998, author: "Beehtrix", head: "x", closes: [860] }];
    expect(holders({ number: 860, assignees: [] }, pulls)).toEqual([{ who: "Beehtrix", by: "#998" }]);
    expect(holders({ number: 751, assignees: ["Daronely"] }, pulls)).toEqual([{ who: "Daronely", by: "assigned" }]);
    expect(holders({ number: 881, assignees: ["boostctrl"] }, pulls)).toEqual([]);
  });
});

// #1124: the runs and the maintainer's sessions are all boostctrl, so whoever
// takes an issue says so on it, and the rest leave it for a day.
describe("which of ours took an issue", () => {
  const hour = 3_600_000;
  const now = Date.parse("2026-12-28T08:00:00Z");
  const c = (body: string, hours: number, login = "boostctrl") => ({ user: { login }, body, created_at: new Date(now - hours * hour).toISOString() });

  it("reads back what taking one says, and the last to say so", () => {
    const run = takingWords("the December 28 daily run");
    expect(takenBy([c(run, 2)], now)).toEqual({ who: "the December 28 daily run", at: now - 2 * hour, still: true });
    expect(takenBy([c(run, 2), c(takingWords("a session of the maintainer's"), 1)], now)?.who).toBe("a session of the maintainer's");
  });

  it("frees one a day later, as a run that was cut off never puts it down", () => {
    expect(takenBy([c(takingWords("the December 27 daily run"), 25)], now)?.still).toBe(false);
  });

  it("goes by our own words alone, at a comment's start", () => {
    expect(takenBy([c(takingWords("a session"), 1, "someone")], now)).toBeNull();
    expect(takenBy([c("Two ways to do it.\n\nTaking this in turns would help.", 1)], now)).toBeNull();
    expect(takenBy([], now)).toBeNull();
  });
});

// Nobody outside waits on us past four hours (#1306, 2026-12-23,
// after #1288's author waited six for an answer to theirs): what they said
// or pushed last is what counts, whatever its age, not whether a commit has
// had a look.
describe("what outside contributors wait on us for", () => {
  const head = "7b59b4376ce77b7eadcefce6c6c2b7910e04b9fb";
  const pull = { number: 1288, author: "kekubhai", head, opened: 100, pushed: 90, labels: [] as string[], conflicts: false };
  const said = (who: string, at: number, body = "", more = {}) => ({ who, ours: who === "boostctrl", at, body, ...more });
  const kinds = (p: typeof pull, s: ReturnType<typeof said>[]) => pullWaits(p, s).map((w) => `${w.kind} ${w.since}`);

  it("waits for a first look from when it was opened, and for a review of its commit", () => {
    expect(kinds(pull, [])).toEqual(["reply 90", "review 100"]);
  });

  it("waits for an answer once its author writes after us, though our look named that commit", () => {
    const look = said("boostctrl", 200, "A first look at 7b59b43: did you run it?");
    expect(kinds(pull, [look])).toEqual(["review 100"]);
    expect(kinds(pull, [look, said("kekubhai", 300, "Yes"), said("kekubhai", 400, "With pictures")])).toEqual(["reply 300", "review 100"]);
    expect(kinds(pull, [look, said("kekubhai", 300, "Thanks!", { seen: true })])).toEqual(["review 100"]);
  });

  it("counts anyone outside who writes there, and no report of ours as an answer", () => {
    const look = said("boostctrl", 200, "A first look at 7b59b43");
    expect(kinds(pull, [look, said("someone", 300, "This breaks my board")])).toEqual(["reply 300", "review 100"]);
    for (const report of ["**Tried** on `abc1234`: …", "## Daily run, December 23", "**Review run, December 23**", "## Planning run, December 30", takingWords("the December 23 daily run")]) {
      expect(kinds(pull, [look, said("kekubhai", 300, "Which one?"), said("boostctrl", 400, report)])).toEqual(["reply 300", "review 100"]);
      expect(issueWait([said("a", 1, "Which port?"), said("boostctrl", 2, report)])).toEqual({ who: "a", since: 1 });
    }
  });

  it("waits again after a push, and not for a review it has had", () => {
    const review = said("boostctrl", 200, "Changes, please", { commit: head, review: true });
    expect(kinds(pull, [review])).toEqual([]);
    expect(kinds({ ...pull, head: "aaaaaaa1111", pushed: 300 }, [review])).toEqual(["reply 300", "review 300"]);
  });

  it("is told once that it conflicts, and has no review due while it waits its turn", () => {
    const look = said("boostctrl", 200, "A first look at 7b59b43");
    expect(kinds({ ...pull, conflicts: true, labels: ["claim limit"] }, [look])).toEqual(["reply null"]);
    expect(kinds({ ...pull, conflicts: true, labels: ["claim limit"] }, [look, said("boostctrl", 250, "It conflicts with develop")])).toEqual([]);
  });

  it("reads an issue's last words, leaving out the Assign workflow's orders", () => {
    const c = (who: string, at: number, body: string, more = {}) => ({ who, at, body, ours: who === "boostctrl", ...more });
    expect(issueWait([c("a", 1, "Which port?"), c("boostctrl", 2, "8080"), c("a", 3, "And over https?")])).toEqual({ who: "a", since: 3 });
    expect(issueWait([c("a", 1, "/assign I'll test it on a phone too")])).toBeNull();
    expect(issueWait([c("a", 1, "/assign Should it cover Plex?")])).toEqual({ who: "a", since: 1 });
    expect(issueWait([c("a", 1, "Thanks", { seen: true })])).toBeNull();
    expect(issueWait([c("a", 1, "Which port?"), c("boostctrl", 2, "8080")])).toBeNull();
  });
});
