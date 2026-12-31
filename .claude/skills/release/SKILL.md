---
name: release
description: Cut and publish a release, or a patch of urgent fixes alone. Use when asked to release, ship, publish, or tag a new version. Wraps scripts/release.sh and the tag-driven pipeline — never tag or create GitHub releases by hand.
---

# Cut a release

`scripts/release.sh` does the mechanical work; this checklist is the judgment
around it.

A release goes out every week, and a patch whenever a fix matters
(CLAUDE.md, Releases). The weekly one follows the plan in
[DIRECTION.md](../../../docs/DIRECTION.md)'s weeks table, and is cut by the
release run on the maintainer's machine (The release run, below); it isn't
held for a feature that isn't ready, which moves to the next week's milestone
instead. **Only the release run cuts the planned release.** A session cuts a
release only when the maintainer asks it to there: a final cut by hand, or a
release of fixes alone (agreed 2026-12-13, #1010).

## Before

1. Everything intended for the release is committed and pushed to `develop`,
   and CI is green (`gh run list --branch develop --limit 1`). Wait for it:
   a green CI run on that commit is what lets the script skip its local gate.
2. `CHANGELOG.md` has a complete `## [Unreleased]` section: every user-visible
   change since the last release, written for end users, with issue refs.
   Cross-check against `git log v<last>..develop --oneline` — anything
   user-visible missing from the changelog gets added *before* releasing.
   The dry run lists the issues the commits since the last release close
   that the changelog doesn't name (#810;
   `node scripts/release-checks.mjs --closed`): one marked "no change to the
   app" (a script, a test, a workflow) usually needs no line.
3. Pick the version from the Unreleased content (SemVer): breaking → major,
   any new feature → minor, fixes/tweaks only → patch. Planned milestones are
   named for their theme, not a number, so the number follows the content.
4. Run the **persona-audit** skill on the build being released (the week's
   nightly, or the release candidate when there is one): the personas whose
   path the week's changes cross. Fix what blocks people before releasing;
   file the rest. Friday's daily run does this in the cloud (#1281): when
   its report shows it audited `develop` and only fixes have landed since,
   check the issues it filed for anything that blocks a person, and don't
   audit again.
5. **Its features**: `node scripts/release-checks.mjs` lists each new or
   changed one, and `release.sh` refuses while any is marked ✋ (CLAUDE.md,
   Releases; #848).
   - *Not tried yet*: try it with the **try-out** skill.
   - *#N was added to it after its last try-out*: what #N changed hasn't
     been tried (#961). Try the entry again, or #N's change alone, and
     leave the result on #N.
   - *Landed in the last 24 hours*: it isn't in this release, unless the
     week's candidate showed it's needed: then its issue goes in the week's
     milestone, and the check passes it (CLAUDE.md, Releases). Otherwise revert it on
     `develop`, reopen its issue in the next week's milestone, and land it
     again once the release is out. Or, if the release can wait, wait.
   - The unattended run on the maintainer's machine can't try or revert
     anything: it stops and reports.
   **And its security review**: a final holds while something in it hasn't
   been read by one (#1280). Saturday's pass or Sunday's run does it; in a
   session, do the security-pass skill's "Each day".
6. A release candidate (`X.Y.Z-rc.N`) comes first when going back needs a
   manual step (the notes say so above their first heading) or the release
   migrates the config (a new step in `lib/config-migrate.ts`), and whenever
   the plan asks for one (#1010). Otherwise the week's nightly is its
   candidate. `release-checks.mjs X.Y.Z` checks it for a final, and
   `release.sh` refuses one that needed a candidate and had none.
7. **After a candidate**, `release.sh` folds its changelog section back
   into the final's (#1010), as 7afc417c did for 3.6.0 and ba33544e for
   3.7.0: its note and its entries, oldest first under each heading, then
   the ones since, with the compare link from the last final release. The
   final's notes are its whole section, written for someone coming from that
   release, and the Release workflow takes the candidates' releases off the
   Releases page. Read the folded notes in the dry run: a fix for something
   only the candidate had reads better folded into its feature's entry, by
   hand on `develop` before the cut (its issue added to that entry then
   needs a try-out, #961).
8. **Its home for the upgrade tests**: a release that changes `lib/schema/`
   comes with a config and a folder it wrote itself, and `release-checks.mjs`
   holds a final without them (#1446). Make them from the candidate, or the
   week's nightly, in the days before: the unattended run can't.
   `lib/__fixtures__/README.md` says how, in six minutes. If the config or
   what a browser keeps changed after they were made, make them again.
9. **Its milestone**: rename the week's to `X.Y.Z`, keeping its theme in its
   description, and move what's still open of its plan to the next week's and
   its findings to the pool (CLAUDE.md, Issues). The
   Release workflow closes it once the release is out (#810).

## Cut

```bash
scripts/release.sh X.Y.Z --dry-run   # review the plan and the notes it will ship
scripts/release.sh X.Y.Z             # the real thing
```

The script validates preconditions, runs the quality gate if it must,
finalizes the changelog (a final's candidates folded in), bumps
`package.json` + `package-lock.json` together, commits `Release X.Y.Z`,
fast-forwards `main`, tags that exact commit, and pushes all three at once
(`--atomic`): if one is refused, none goes out. The tag is on the release
commit itself, with nothing landed in between: 1.2.2 shipped three commits its
changelog never mentioned that way.

**Without a terminal it pushes only what the plan has** (#1010): the
release DIRECTION.md's weeks table has the release run cut that day in New
York, not a `hold` and not one marked `by hand`. The dry run's plan says
what the table has (`--at` checks another day), with a ✋ when that means
it won't push. A session the
maintainer asks to cut a release by hand has no terminal either: cut it with
`--no-push`, and push what that prints (`git push --atomic origin develop
main vX.Y.Z`) once they've said so there. At a terminal, the push asks first.

The local gate takes about 7 minutes on a 20-core machine, smoke in four
shards most of it (#807), and longer with fewer cores, so the script skips
it when CI already passed on the `develop` commit being released (#689): the
release commit changes only the changelog and versions, and the Release
workflow runs the full gate again before publishing. The dry run's
**Quality gate** line says which will happen. Pass `--gate` to run it locally
anyway. When it does run, start the script in the background: on a smaller
machine it can outlast a 10-minute command limit.

## The release run

The weekly release is cut by the release run: a systemd timer on the
maintainer's machine starts it on Sundays at 10:23 in New York, with the
prompt in [docs/RUNS.md](../../../docs/RUNS.md). Nobody is watching it. It
does exactly what DIRECTION.md's weeks table says for today, and nothing
the table doesn't say:

1. **Today's line**: the Release column's entry for today's date in New
   York. With none, with `hold`, or with one marked `by hand` (the
   maintainer cuts that one), cut nothing: report that nothing was planned,
   or that it holds or waits for the maintainer, and stop. `release.sh`
   won't push anything else without a terminal (#1010), and the run never
   pushes a release itself.
2. **`candidate X.Y.Z-rc.N`**: the checklist above, then cut it.
3. **`final X.Y.Z`**: the checklist above, then cut it. `release.sh` folds
   a candidate's section back in (Before, step 7), and holds a final that
   needed a candidate and had none: going back needs a manual step, the
   config migrates, or the plan had one.
4. **Anything marked ✋**, a dry run that doesn't match the line, or a
   step that fails: hold, and report what stopped it. It can't try or
   revert anything.
5. **Watch the Release workflow** to the end (After, below), then report:
   what it cut, or why it held, and the workflow's result.
6. **Tell the maintainer** (#1012): a push notification (the
   PushNotification tool), one line on what it cut or why it held and what,
   if anything, needs them; and the same line as a comment on the week's
   milestone tracker issue. Whatever happened, held included: nothing goes
   out, or doesn't, without the maintainer hearing of it.

## A fix that can't wait

A patch of fixes alone (CLAUDE.md, Releases; #853): the last release plus
every fix on `develop`, without the features, which wait for Sunday. The
urgent fix lands on `develop` first, like any other. Then, with CI green on
it:

```bash
node scripts/release-fixes.mjs --dry-run   # what goes out, and what's left out and why
node scripts/release-fixes.mjs             # the real thing
```

It picks the version, runs the quality gate on exactly what's going out (start
it in the background), commits `Release X.Y.Z` on `main`, tags it, merges it
into `develop` and pushes. Steps 1 to 6 above are the weekly release's, and
there are no features to try.

- **The urgent fix must be under Going out.** If it's left out because it
  doesn't apply to the last release, redo it there: a branch from the last
  tag, one commit, its changelog entry worded as on `develop`, then
  `--with <that commit>`.
- **Read what's under Not copied**: a commit that corrects one of the fixes
  without a changelog entry of its own has to go with it (`--with <commit>`).
- The gate failing often means a fix leans on a commit that wasn't copied.
  Add that one (`--with <commit>`) if it isn't a feature, or leave the fix out
  (`--without <commit>`).
- Its milestone, if it has one ("3.7.1: the bug backlog"), closes with the
  release once nothing in it is still open: move what's left to the week's
  milestone before the cut (#810).
- It only runs on the maintainer's machine: the cloud runs can't push `main`.

## After — hands off

The `v*` tag push runs the Release workflow: re-test → multi-arch image to
`ghcr.io/boostctrl/ctrlcenter` → GitHub release with notes extracted from the
changelog. **Do not** run `gh release create`/`gh release edit` or push images
manually — the 0.9.9 release went red exactly because a release was created by
hand while the workflow raced it.

Watch it land, then confirm:

```bash
gh run list --workflow Release --limit 1
gh run watch <id> --exit-status
gh release view vX.Y.Z
```

Its last job closes the version's milestone (#810): the open one named
`X.Y.Z`, or `X.Y.Z: …` ("3.7.1: the bug backlog"). One with issues still
open stays open, with a warning in the run: move them to the next week's
milestone and close it by hand. A candidate's tag closes nothing, and a
release of fixes alone closes only its own: the week's stays open. Then close
the week's tracker issue.

If the workflow fails **before** the image is published, fix on `develop` and
cut the next patch version — don't force-move or delete tags; a pushed tag may
already have been fetched.
