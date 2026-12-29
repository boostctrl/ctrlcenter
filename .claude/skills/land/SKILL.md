---
name: land
description: Finishing checklist for committing a completed change and getting it onto develop. Use when a change is done and about to be committed — bundles the review, changelog, issue-hygiene, verification and landing steps that are easy to drop when a task ran long.
---

# Land a change

Run this top to bottom when a change is finished. Its whole purpose is to catch
the steps that get dropped at the end of a long, complex task.

1. **Branch.** You're on `develop`, never `main`. From Saturday at 10:23 in New
   York until Sunday's release is out, a new or changed feature waits on a
   branch, unless the week's candidate showed it's needed (CLAUDE.md,
   Releases).
2. **Review.** A larger change (a few hundred lines, or a new engine, file
   format, service client or anything near sign-in) has the code-review skill
   run over its whole diff, and what it finds fixed, before anything is
   pushed. What reaches `develop` is the reviewed change, never the draft with
   its fixes following in a later push.
3. **Visual check.** If the change touches anything rendered (components,
   styles, scenes, layout, help copy), run the **visual-verify** skill. An
   HTML-that-loads smoke test is not verification. **Nothing noticed is
   dropped**: list what looked off in the pictures as you look, and fix or
   file every line of it before you commit. "I'll judge that later" is how
   the ambient view's empty panels shipped (#848).
   A new or changed feature is then tried with the **try-out** skill, and what
   it finds is fixed.
4. **Quality gate, once**, on what you'll push, after the review's fixes and
   not before them as well: `npm run lint && npm run typecheck && npm test &&
   npm run build && npm run smoke`, identical to CI. An unattended run leaves
   the smoke to CI, through a `gate/` branch (step 8), where it runs in four
   shards side by side: about 6 minutes, against 16 on a cloud machine. A
   session may too. The smoke needs a Chromium for playwright-core
   (`npx playwright-core install chromium`, or set `CHROMIUM_PATH`).
5. **Changelog and documentation**, in the **same commit** as the change
   (CLAUDE.md, Changelog and Documentation): a user-visible change's entry
   under `## [Unreleased]`, 50 words at most, with its issues (`(#NN)`), and a
   new or changed feature's place in the Help (`app/help/`) or the site
   (`site/src/`). When there's nothing to say, a trailer says why:
   `Changelog: none (a refactor)`, `Docs: none (the page explains itself)`.
   After changing either, build the site
   (`cd site && npm ci && npm run build`), which checks every link.
6. **Deferred findings.** Anything you noticed but didn't fix (bugs, follow-up
   ideas, cleanups) becomes a GitHub issue *now*, before it evaporates with
   the conversation (CLAUDE.md, Issues).
7. **Commit.** Imperative subject line ("Add …", "Fix …"). `Closes #12, Closes
   #34`: one keyword for each issue, starting its line. Put every issue the
   commit closes in the milestone of the release it will ship in: the week's,
   named for its theme until it's cut, or a patch's, named for its version.
   Create the milestone if it's missing.
   A change written for one issue can fix another's: search the open issues
   for what yours does, and close that one too, unless someone outside holds
   it (`node scripts/claims.mjs N`), since a keyword would end their claim
   unannounced. Comment there the same day, saying which commit fixes it, so
   they hear before they've spent more time on it: the daily run confirms it
   against a build and closes it (its step 3, #1492), and writes to them as
   that step says.
   **Every commit pushed builds on its own**, as the nightly, a release and a
   later bisect can land on any of them. When a change spans several,
   `node scripts/check-commits.mjs` checks each in a worktree of its own (it
   looks at commits only, so commit first, and run a long series in the
   background). One that relies on a file a later
   one removes or adds is reordered or folded in, and they're pushed together.
8. **Push it to its own `gate/` branch**: an unattended run always. A session
   that has run the whole gate here, smoke included, may push `develop`
   directly instead, after the first step below.
   1. `node scripts/claims.mjs --pulls` names the open outside pull requests
      the push would make conflict: bring them up to date, or say which in the
      report for the contributions run.
   2. `git push origin HEAD:refs/heads/gate/$(git rev-parse --short HEAD)`.
      **That lands it**: once CI passes there, the Gate workflow
      fast-forwards `develop` to that commit and starts CI on it (#1279). To
      run CI on something that isn't to land, push another branch and start
      `ci.yml` on it.
   3. Go on to the next thing, on top of it, and look back when that's ready
      and before you finish: `git fetch origin && node scripts/branches.mjs`
      says of each `gate/` branch whether `develop` has it, and
      `node scripts/wait-ci.mjs <commit> --branch gate/<it>` how its CI went.
      The Branches workflow deletes the ones that landed.
   4. Red: fix it, and push the new last commit to a new `gate/` branch. Never
      force-push one.
   5. Green, and `develop` doesn't have it: `develop` had moved, so rebase
      onto it and push a new `gate/` branch; or it changes a file in
      `.github/workflows/`, which no workflow may land, so fast-forward
      `develop` to it yourself (`git push origin <commit>:develop`).

   Only our own commits go on a `gate/` branch, never an outside
   contributor's: CI there runs as our own push, which a pull request's
   doesn't. If the push is refused, CI hasn't started within a few minutes, or
   GitHub is down, run the smoke here, in the background with its output to a
   file, push to `develop` yourself, and say why in the report.
9. **Confirm.** A push isn't landed until CI is green on `develop` too, which
   the nightly and `release.sh` go by. With nothing left to do but wait,
   `node scripts/wait-ci.mjs <commit> --branch <the branch>` waits up to 9
   minutes and exits 3 while CI is still going: run it again. On a failure it names each
   failed job's step and the lines that say why. An unattended run waits in
   the foreground, not with a background task: each time one finishes it wakes
   the run, which reads its whole context again.
