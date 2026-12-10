---
name: land
description: Finishing checklist for committing a completed change to develop. Use when a change is done and about to be committed — bundles the changelog, issue-hygiene, and verification steps that are easy to drop when a task ran long.
---

# Land a change

Run this top to bottom when a change is finished. Its whole purpose is to catch
the steps that get dropped at the end of a long, complex task.

1. **Branch.** You're on `develop`. Never commit to `main` — it only advances
   by fast-forward at release time. From Saturday at 10:23 in New York until
   Sunday's release is out, a new or changed feature waits on a branch
   (CLAUDE.md, Releases).
2. **Quality gate.** `npm run lint && npm run typecheck && npm test &&
   npm run build && npm run smoke` — identical to CI, so a local pass means a
   green push. Don't skip typecheck: `next build` compiles without checking
   types (#135). The smoke run needs a Chromium for playwright-core
   (`npx playwright-core install chromium`, or set `CHROMIUM_PATH`).
3. **Visual check.** If the change touches anything rendered (components,
   styles, scenes, layout, help copy), run the **visual-verify** skill. An
   HTML-that-loads smoke test is not verification. **Nothing noticed is
   dropped**: list what looked off in the pictures as you look, and fix or
   file every line of it before you commit. "I'll judge that later" is how
   the ambient view's empty panels shipped: they were seen, put off, and
   forgotten (#848).
   A new or changed feature is then tried with the **try-out** skill before
   it's pushed.
4. **Changelog.** Every user-visible change gets an entry under
   `## [Unreleased]` in `CHANGELOG.md`, written for end users, referencing its
   issues (`(#NN)`) — in the **same commit** as the change. A change to the
   app nobody running it will notice says so instead, in a trailer:
   `Changelog: none (a refactor)`. The commit-msg hook and CI check both
   this and the closing keywords below (#809).
   A new or changed feature updates what documents it, in the same commit:
   the Help (`app/help/`), which the site's Guide is made from, or the site's
   own pages (`site/src/`). If there's nothing to say there, a trailer says
   why: `Docs: none (the page explains itself)`. After changing either, build
   the site (`cd site && npm ci && npm run build`), which checks every link.
5. **Deferred findings.** Anything you noticed but didn't fix — bugs, follow-up
   ideas, cleanups — becomes a GitHub issue *now*, before it evaporates with
   the conversation. Search closed issues first and reopen a match instead of
   filing a duplicate; label every issue (`bug`, `enhancement`, `security`, …).
6. **Commit.** Imperative subject line ("Add …", "Fix …"). Closing keywords
   bind to one issue each: `Closes #12, Closes #34` — `Closes #12, #34` only
   closes the first. Put every issue the commit closes in the milestone of the
   release it will ship in. A planned release's milestone is a week's work,
   named for its theme ("Accounts and sign-in"), and gets its version number
   when it's cut; a patch's is named for its version. Create the milestone if
   it's missing.
7. **Push and confirm.** Push `develop`, then check CI on the commit you
   pushed:
   `gh api "repos/boostctrl/ctrlcenter/actions/runs?head_sha=$(git rev-parse HEAD)" --jq '.workflow_runs[] | "\(.name) \(.status) \(.conclusion)"'`
   (`gh run` is refused in cloud sessions; this works everywhere). Look
   again until it's done. A push isn't landed until CI is green.
