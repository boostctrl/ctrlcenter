# What to do about a LOOK

For the lines of `node scripts/health.mjs` marked LOOK (daily-run skill, step
2), with `R=repos/boostctrl/ctrlcenter`.

- **CI on `develop`** failed: fixing it comes before anything else.
  `node scripts/wait-ci.mjs origin/develop --branch develop --max 1` gives
  each failed job's step and the lines that say why. When only steps that set
  up the runner failed (installing a browser, `npm ci`), it says so and gives
  the command to re-run the failed jobs: re-run them once, and look at the
  code only if they fail again.
- **By chance**: a CI run failed on code that passed too, on `develop`, a
  `gate/` branch or a pull request, and no issue names what failed
  (`node scripts/flakes.mjs`, #1464). `wait-ci.mjs <commit>` or the job's log
  says why. Mend it if that's quick. File it either way, under the title the
  line gives, with `ci`, `bug`, the log's lines and each run's link: a fix's
  commit closes it, and the next report then says it's mended. Never a skip, a
  retry or a longer wait that hides one: a test that's wrong now and then is
  wrong, and can hide a real fault.
- **The nightly** builds only the day's first green `develop`, so most of its
  runs pass having skipped their image; the line names the last that built. A
  failure gets a fix if it's quick, an issue otherwise. When only its
  `firefox` job failed (#1540), the image is out, and the job's log says which
  page or step: `npm run smoke:firefox` repeats it.
- **Pull requests open to** anyone but everyone stops outside contributors at
  the door: say so at the top of the report.
- **Dependabot.** Its minor-and-patch group merges itself. Single bumps,
  majors, the base image and the Actions group are the developer's: read the
  release notes of what changed, check CI on the pull request, and merge it
  when both are clean
  (`gh api -X PUT $R/pulls/N/merge -f merge_method=merge -f sha=<head sha>`),
  then start CI on `develop`
  (`gh api -X POST $R/actions/workflows/ci.yml/dispatches -f ref=develop`). A
  bump that needs code changes becomes an issue in the week's milestone. The
  fonts group needs one command where a font's file changed and CI says so:
  land its bump on `develop` yourself, with what `npm run fonts` draws again,
  and Dependabot closes its pull request (#1271).
- **A Release or Docs run** that failed or was cancelled, and that no
  notification has named yet (triage sends one within two hours): send the
  maintainer a push notification with the PushNotification tool, one line,
  and put it at the top of the report.
- **A scheduled workflow** that's overdue: GitHub sometimes drops a schedule.
  Start it by hand
  (`gh api -X POST $R/actions/workflows/claims.yml/dispatches -f ref=develop -f 'inputs[act]=true'`;
  Cleanup's input is `delete`, and Services has none), and say so in the
  report. Services failing means a service has changed: the new-integration
  skill.
- **A `wip/` or `gate/` branch** that should have gone: a cloud session can't
  delete a branch, so the Branches workflow does each time CI passes on
  `develop`. `node scripts/branches.mjs` says what it would take, and why.
  Start it if one it should have taken is still there
  (`gh api -X POST $R/actions/workflows/branches.yml/dispatches -f ref=develop -f 'inputs[delete]=true'`).
  It takes a `wip/` branch once its issue is closed as completed after its
  last commit and no open pull request uses it. What it keeps is work that
  hasn't landed: name each in the report.
