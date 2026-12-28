# Sundays: get the release ready

On a Sunday in America/New_York, start no new work. Instead:

1. **The week's scorecard**: run `node scripts/scorecard.mjs` before moving
   anything, so it counts what the week had, and keep what it prints for the
   top of the report. Under it goes the tracker's **Names chosen this week**,
   whole: it's the maintainer's last look at them before people write them in
   their files.
2. **What landed** is committed, pushed and green. First, Saturday's security
   pass (the security-pass skill): its issues, and what the maintainer said on
   them. Make each fix they approved before anything else (a fix lands in the
   freeze), and leave the rest to them. A `hold` it added to the weeks table
   stays until the maintainer deletes it.
3. **The changelog.** Compare `## [Unreleased]` in CHANGELOG.md with
   `git log v<last>..develop --oneline` and add what's missing. Fold into its
   feature's entry, or drop, any entry for a fix to something new this week.
   Then write the highlights above the first heading (CLAUDE.md, Changelog).
   When the week's candidate is out (a `## [X.Y.Z-rc.N]` section), that
   section holds the week up to its tag, highlights included: compare
   `## [Unreleased]` with `git log vX.Y.Z-rc.N..develop` only, and edit the
   candidate's highlights and entries where they are, writing none anew under
   Unreleased. `release.sh` folds them into the final and keeps every note it
   finds, so a second set of highlights would ship twice.
4. **The documentation.** Read the same list as someone who wants to use each
   thing: is it documented, and is what's there still true? Pages that show an
   old screen get new pictures (`npm run screenshots`).
5. **Friday's persona audit** ran: its report on the tracker says so. What it
   found that blocks a person is fixed before the release. Run it now only if
   Friday's didn't, with the one or two personas the week's changes cross
   most.
6. **The features**, as of when the release goes out:

   ```sh
   node scripts/release-checks.mjs --at "$(TZ=America/New_York date -d 10:23 -Iseconds)"
   ```

   Try whatever isn't tried (the try-out skill). Revert a feature that landed
   too late or doesn't hold up, reopen its issue in the next week's milestone,
   and say so in the report. The release run can do neither, and won't cut
   while one is marked ✋.
7. **The milestone**: move what's still open of its plan to the next one, and
   its findings to the pool (CLAUDE.md, Issues).
8. **The security review, after your last push** (#1280): the security-pass
   skill's "Each day", for what Saturday's pass didn't get to and what has
   landed since. The release holds while anything in it hasn't been read
   (`scripts/release.sh` checks), so if you can't finish it, say so at the top
   of the report and send the maintainer a push notification.
9. **The dry run**: `scripts/release.sh X.Y.Z --dry-run --at "<the same time>"`
   with the version the release skill would pick. Its plan goes in the report.
