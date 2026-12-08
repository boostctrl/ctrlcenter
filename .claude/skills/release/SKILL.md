---
name: release
description: Cut and publish a release. Use when asked to release, ship, publish, or tag a new version. Wraps scripts/release.sh and the tag-driven pipeline — never tag or create GitHub releases by hand.
---

# Cut a release

`scripts/release.sh` does the mechanical work; this checklist is the judgment
around it.

A release goes out every week, and a patch whenever a fix matters
(CLAUDE.md, Releases). The weekly one is the developer's call, reported to
the maintainer afterwards; it isn't held for a feature that isn't ready, which
moves to the next week's milestone instead.

## Before

1. Everything intended for the release is committed and pushed to `develop`,
   and CI is green (`gh run list --branch develop --limit 1`). Wait for it:
   a green CI run on that commit is what lets the script skip its local gate.
2. `CHANGELOG.md` has a complete `## [Unreleased]` section: every user-visible
   change since the last release, written for end users, with issue refs.
   Cross-check against `git log v<last>..develop --oneline` — anything
   user-visible missing from the changelog gets added *before* releasing.
3. Pick the version from the Unreleased content (SemVer): breaking → major,
   any new feature → minor, fixes/tweaks only → patch. Planned milestones are
   named for their theme, not a number, so the number follows the content.
4. Run the **persona-audit** skill on the build being released (the week's
   nightly, or the release candidate when there is one): the personas whose
   path the week's changes cross. Fix what blocks people before releasing;
   file the rest. The Sunday daily run does this in the cloud: when its
   report shows it audited `develop` and only its fixes have landed since,
   check the issues it filed for anything that blocks a person, and don't
   audit again.
5. **Its features**: `node scripts/release-checks.mjs` lists each new or
   changed one, and `release.sh` refuses while any is marked ✋ (CLAUDE.md,
   Releases; #848).
   - *Not tried yet*: try it with the **try-out** skill.
   - *Landed in the last 24 hours*: it isn't in this release. Revert it on
     `develop`, reopen its issue in the next week's milestone, and land it
     again once the release is out. Or, if the release can wait, wait.
   - Never pass `--urgent` unless the maintainer said to for this release.
   - The unattended run on the maintainer's machine can't try or revert
     anything: it stops and reports.
6. A release candidate (`X.Y.Z-rc.N`) only for a risky release: a config
   migration, or a change large enough to want a few days in people's hands.

## Cut

```bash
scripts/release.sh X.Y.Z --dry-run   # review the plan and the notes it will ship
scripts/release.sh X.Y.Z             # the real thing
```

The script validates preconditions, runs the quality gate if it must,
finalizes the changelog, bumps `package.json` + `package-lock.json` together,
commits `Release X.Y.Z`, fast-forwards `main`, tags that exact commit, and
pushes.

The local gate takes about 7 minutes on a 20-core machine, smoke in four
shards most of it (#807), and longer with fewer cores, so the script skips
it when CI already passed on the `develop` commit being released (#689): the
release commit changes only the changelog and versions, and the Release
workflow runs the full gate again before publishing. The dry run's
**Quality gate** line says which will happen. Pass `--gate` to run it locally
anyway. When it does run, start the script in the background: on a smaller
machine it can outlast a 10-minute command limit.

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

Then rename the release's milestone to `X.Y.Z` (keeping the theme in its
description), close it, and close its tracker issue.

If the workflow fails **before** the image is published, fix on `develop` and
cut the next patch version — don't force-move or delete tags; a pushed tag may
already have been fetched.
