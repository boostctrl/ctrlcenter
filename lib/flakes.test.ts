import { describe, expect, it } from "vitest";
import { byChance, failedJobs, issueFor, plainName, report, whatFailed } from "../scripts/flakes.mjs";

// scripts/flakes.mjs: the daily run names each CI failure on code that also
// passed (#1464). The runs, jobs and log lines are December 2026's own.
describe("CI runs that failed by chance (#1464)", () => {
  const at = (iso: string) => Date.parse(iso);
  const tried = (run: number, tree: string, conclusion: string, when: string, over: Record<string, unknown> = {}) => ({ run, n: 1, tree, pull: false, conclusion, at: at(when), ...over });
  // A gate/ branch's that passed at its second try, the same files on develop
  // after it, and a pull request's whose files failed once on develop.
  const gate = tried(52946800881, "5289cef3", "failure", "2026-12-31T10:30:20Z");
  const again = { ...gate, n: 2, conclusion: "success", at: at("2026-12-31T10:35:43Z") };
  const develop = tried(52949184158, "5289cef3", "success", "2026-12-31T10:45:39Z");
  const pull = tried(51615058836, "4f1c02aa", "success", "2026-12-24T15:31:00Z", { pull: true });
  const landed = tried(51616766956, "4f1c02aa", "failure", "2026-12-24T15:45:14Z");

  it("are those that passed when tried again, or in another run of the same files", () => {
    expect(byChance([gate, again, develop], at("2026-12-31T06:00:00Z"))).toEqual([gate]);
    expect(byChance([gate, develop], at("2026-12-31T06:00:00Z"))).toEqual([gate]);
    // Passed before it failed.
    expect(byChance([landed, pull], at("2026-12-24T06:00:00Z"))).toEqual([landed]);
  });

  it("aren't those that never passed, whose fault is in the code", () => {
    const fixed = tried(3, "other", "success", "2026-12-31T11:00:00Z");
    expect(byChance([gate, fixed], 0)).toEqual([]);
    expect(byChance([{ ...gate, conclusion: null }, develop], 0)).toEqual([]);
  });

  // It's tested merged with develop, which its own files passing alone says
  // nothing of.
  it("are a pull request's only where that same run passed", () => {
    const failed = { ...gate, pull: true };
    expect(byChance([failed, develop], 0)).toEqual([]);
    expect(byChance([failed, again], 0)).toEqual([failed]);
  });

  it("are said on the day the second result came", () => {
    expect(byChance([gate, again], at("2026-12-31T10:32:00Z"))).toEqual([gate]);
    expect(byChance([gate, again], at("2026-12-31T10:40:00Z"))).toEqual([]);
    // Another run of the same files doesn't bring it up again.
    expect(byChance([gate, again, develop], at("2026-12-31T10:40:00Z"))).toEqual([]);
  });

  const job = (name: string, conclusion: string, step: string, started: string, completed: string) => ({ name, conclusion, started_at: started, completed_at: completed, steps: [{ name: "Run npm ci", conclusion: "success" }, { name: step, conclusion }] });
  const webkit = job("smoke-webkit", "failure", "Run scripts/install-browser.sh webkit", "2026-12-31T10:18:59Z", "2026-12-31T10:30:05Z");
  const verify = job("verify", "failure", "Run npm test", "2026-12-29T23:57:31Z", "2026-12-30T00:03:08Z");
  const smoke = job("smoke (4)", "failure", "Run npm run smoke -- --shard 4/4", "2026-12-22T08:09:05Z", "2026-12-22T08:14:36Z");
  const hung = job("smoke (3)", "cancelled", "Run npm run smoke -- --shard 3/4", "2026-12-24T07:39:48Z", "2026-12-24T07:58:34Z");

  it("count a job stopped after it hung, and none that made way for a newer push", () => {
    const early = { ...hung, completed_at: "2026-12-24T07:43:00Z" };
    expect(failedJobs([webkit, { ...verify, conclusion: "success" }, hung, early])).toEqual([webkit, hung]);
  });

  it("are named by their test", () => {
    const vitest = [
      "2026-12-30T00:03:03.1Z \x1b[31m⎯⎯⎯⎯⎯⎯⎯\x1b[39m Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯",
      "2026-12-30T00:03:03.1Z \x1b[41m FAIL \x1b[49m  node  lib/alerts.test.ts > trying failed deliveries again (#565) > what's kept, let go > says when the outage began",
      "2026-12-30T00:03:03.1Z AssertionError: expected '…' to contain 'from 23:55 to '",
    ].join("\n");
    expect(whatFailed(verify, vitest)).toEqual(["lib/alerts.test.ts: says when the outage began"]);
    expect(whatFailed(smoke, "2026-12-22T08:14:31.2Z 1 failure(s):\n2026-12-22T08:14:31.2Z FAIL  accounts: the welcome was offered again after it ended")).toEqual(["smoke, accounts: the welcome was offered again after it ended"]);
    // A timer that outlived its test's page.
    expect(whatFailed(verify, '##[error]ReferenceError: window is not defined\nThis error originated in "components/admin/ImportFrom.test.tsx" test file. It doesn\'t mean')).toEqual(["components/admin/ImportFrom.test.tsx: an error outside its tests"]);
  });

  // An outside pull request's test says what its author likes.
  it("have names that are words alone, and short", () => {
    const [name] = whatFailed(verify, ` FAIL  node  lib/a.test.ts > it's "done" $(id) \`id\` \\ !x @someone ${"y".repeat(5000)}`);
    expect(name).toMatch(/^lib\/a\.test\.ts: it’s done \(id\) id x someone y+$/);
    expect(name).toHaveLength(160);
    expect(issueFor(name, 0, [issue(7, name)])?.number).toBe(7);
    expect(issueFor(plainName("lib/a.test.ts: what's kept"), 0, [issue(8, "Now and then `what's kept` fails")])?.number).toBe(8);
  });

  it("are named by their step where no test failed, with or without a log", () => {
    expect(whatFailed(webkit, "They didn't install in time.")).toEqual(["scripts/install-browser.sh webkit, in smoke-webkit (the machine's setup)"]);
    expect(whatFailed(hung, "")).toEqual(["npm run smoke -- --shard 3/4, in smoke (3), hung"]);
    expect(whatFailed({ name: "a `job`", steps: [{ name: 'Run $(curl x|sh)"', conclusion: "failure" }] }, "")).toEqual(["(curl x sh), in a job"]);
  });

  const [test, file, install] = ["lib/alerts.test.ts: says when the outage began", "components/admin/ImportFrom.test.tsx: an error outside its tests", "scripts/install-browser.sh webkit, in smoke-webkit (the machine's setup)"];
  const issue = (number: number, title: string, over: Record<string, unknown> = {}) => ({ number, title, body: "", state: "open", closed_at: null, ...over });

  it("go by the open issue that names them, or one closed since", () => {
    const then = at("2026-12-31T10:35:43Z");
    const issues = [
      issue(1, "Near midnight, `says when the outage began` fails"),
      issue(2, "CI is red now and then", { body: "It was components/admin/ImportFrom.test.tsx." }),
      issue(3, "Fails now and then in CI: scripts/install-browser.sh webkit", { state: "closed", closed_at: "2026-12-31T12:00:00Z" }),
    ];
    expect([test, file, install].map((w) => issueFor(w, then, issues)?.number)).toEqual([1, 2, 3]);
    // Closed before it failed again: the fix didn't hold.
    expect(issueFor(install, at("2027-01-02T00:00:00Z"), issues)).toBeNull();
    expect(issueFor("smoke, accounts: the welcome", then, issues)).toBeNull();
  });

  it("are said once each, the most frequent first, with what to file", () => {
    const lines = report(
      [
        { what: test, at: 1, url: "u1" },
        { what: install, at: 2, url: "u2" },
        { what: install, at: 3, url: "u3" },
      ],
      [issue(1, "says when the outage began")]
    );
    expect(lines.map((l) => l.filed)).toEqual([false, true]);
    expect(lines[0].text).toBe(`${install}: failed by chance 2 times; file it, labelled ci: "Fails now and then in CI: ${install}". u2 u3`);
    expect(lines[1].text).toContain("failed by chance once; #1 has it. u1");
  });
});
