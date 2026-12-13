# Development guide

CtrlCenter is a self-hosted homepage/dashboard (Next.js). This file is the
process contract for anyone — human or AI — working on the repo. Setup and
architecture live in [README.md](README.md#development); this file covers how
work flows from idea to release. The documentation people read is
[its own site](https://boostctrl.github.io/ctrlcenter/), built from
[site/](site/README.md).

## Who decides

The maintainer sets CtrlCenter's direction
([docs/DIRECTION.md](docs/DIRECTION.md): who it's for, the pace, what it
won't be, the next weeks) and passes on what can't be seen from the
repository: what people ask for elsewhere, what their own install shows.
The primary developer (Claude Code) does the rest, within these limits,
agreed on 2026-12-06:

- **Decides alone:** bugs, triage, labels and milestones, refactors, dev
  tooling, dependency updates, persona audits, patch releases for fixes, and
  the documentation, its public site included (agreed 2026-12-07, #856).
- **Decides and reports:** new features within the direction, the weekly
  release, declining a feature request, and approving and merging an
  outside contributor's pull request once CI passes and it has had a
  thorough review (see Outside contributors; agreed 2026-12-06).
- **Asks first:**
  - a breaking change, or a config migration that can't be undone;
  - anything touching security: sign-in, sessions, what's exposed and to whom;
  - the app reaching the internet in a new way (an update check, telemetry);
  - merging an outside contributor's pull request that touches security,
    the workflows, the Dockerfile or the dependencies;
  - public communication beyond triage (announcements, discussions);
  - deleting anything: branches, tags, releases, issues, people's data;
  - changing this section.

After each block of work, report to the maintainer: what shipped, what was
decided and why, and what's uncertain. A larger change gets a review by a
separate pass (the code-review skill) before it lands, not only by the one
that wrote it.

## Unattended runs

Scheduled tasks in the cloud start the developer with nobody at the
keyboard: the **daily-run** skill once a day (the week's milestone, and on
Sundays getting the release ready), and the **triage** skill every two
hours, for what people outside the project opened or wrote. They push to
`develop` only; the release is cut on the maintainer's machine. A run that reaches something under "Asks
first" leaves it for the maintainer: its issue gets the `needs-maintainer`
label and a comment with the question. When the maintainer opens a session
to see what needs them, the **review** skill gathers that queue, the runs'
reports and the week's release.

## Outside contributors

They work at a person's pace, and the developer's runs much faster. So
they're pointed at work the runs aren't about to do, and their work is
kept from going stale while it waits. CONTRIBUTING.md tells them this.

- **Taking an issue.** A run assigns `boostctrl` to an issue when it
  starts it, and unassigns it if it stops unfinished, so `/assign` says
  it's taken. An issue a contributor has claimed is theirs (see Issues).
  An outside pull request that closes an issue claims it too (#999): the
  Assign workflow assigns its author where GitHub allows it (only someone
  who opened the issue or has commented on it), `/assign` from anyone else
  says it's taken, and a search for what's free adds `-linked:pr` to
  `no:assignee`.
- **Claims expire.** After 7 days with no pull request of theirs and no
  word from them, the Claims workflow asks whether they're still on it.
  Seven days after that, it frees the issue with thanks, and they can
  claim it again.
- **One issue, the first claim's pull request** (agreed 2026-12-13,
  #1000). When two pull requests take on the same issue, the one whose
  author claimed it first goes in: with `/assign`, by saying on the issue
  they're on it, or with a pull request that closes it, for as long as the
  claim lasts. The later one is closed with thanks and a pointer to the
  open `good first issue`s, and can be reopened if the first is set aside.
  If it has something the first lacks, such as a test, the first one's
  review suggests it there, saying whose it was.
- **What to offer them.** `good first issue` marks small, self-contained
  work that needs little of the codebase (a script, a help page, a test).
  `help wanted` marks work we'd welcome a hand with that isn't planned
  soon, such as each service still to add as an integration definition
  once the engine exists (#755). Both go on Backlog issues only, which the
  runs don't take, so they're set aside for contributors. When the plan
  needs one, its label comes off as it moves into a milestone, unless
  someone has claimed it. A small finding nothing this week needs can go
  to Backlog as a `good first issue`.
- **Their pull request stays mergeable.** It's tested merged with the
  current `develop`, which is what lands; when they conflict, the developer
  brings it up to date on GitHub (they're asked to allow edits by
  maintainers), or asks them to if that's off. The developer also offers
  what CLAUDE.md asks for that they missed, such as a changelog entry or
  a closing keyword, as a suggested change rather than sending it back. It's squash-merged with a message that
  keeps the rules, and they stay its author.
- **Their first CI waits to be read.** GitHub holds a first-time
  contributor's CI until a maintainer starts it. Triage starts it once
  it has read the diff, unless the change touches what runs at install,
  build or test time (the workflows, scripts, dependencies, root config),
  which waits for the maintainer.
- **A thorough review** comes before approving one:
  - read every changed line;
  - run the code-review skill at `xhigh`;
  - run the change: the quality gate, and `npm run look` for anything
    people see;
  - check what it adds that could reach out or run code: a dependency, a
    network call, a script or install hook, a workflow, anything minified
    or obfuscated;
  - confirm it does what its issue asks, and nothing more.

  Then approve it on GitHub, saying what was checked, and merge it. If it
  touches security, the workflows, the Dockerfile or the dependencies,
  review it the same way, then label it `needs-maintainer` with the
  review's verdict (Who decides).
- **Credit.** Their changelog entry ends "Thanks, @name."
- **A pull request waiting on its author** (changes asked for, no reply)
  gets a friendly nudge after 14 days. After 30, the developer either
  finishes it in their name (their commits kept, and credited) or closes
  it with thanks. Finishing it merges it, so the merge rule applies.

## Project skills

Step-by-step recipes for this repo's mistake-prone workflows live in
`.claude/skills/`. Reach for them instead of improvising:

- **land** — finishing checklist before committing any non-trivial change
  (changelog, issue hygiene, quality gate, verification).
- **visual-verify** — render the standalone production build in Playwright
  Chromium; required for anything user-visible.
- **new-widget** — every touchpoint for adding a widget type to the dashboard
  grid, including the config-migration traps.
- **new-scene** — every touchpoint for adding a scene (backdrop) to the theme
  builder: the motion and colour contracts, the CSS stilling lists, the typed
  registries and the hard-coded counts.
- **release** — cut a release with `scripts/release.sh`, or one of fixes alone
  with `scripts/release-fixes.mjs`, and keep hands off the tag-driven pipeline.
- **try-out** — a separate agent uses a new feature from its release note,
  before it's pushed or released (#848).
- **persona-audit** — agents use the build as six kinds of user and report
  where they got stuck, verified and filed as issues (#692).
- **daily-run**, **triage**, **review** — the unattended runs and the
  maintainer's catch-up (see Unattended runs).

## Branch model

- All work lands on `develop`. Small, focused commits with imperative subject
  lines ("Add …", "Fix …", "Cap …").
- `main` is the release branch. It only ever advances by fast-forward at
  release time, from `develop` or to a release of fixes alone (see Releases)
  — never by direct commit (a pre-commit hook in
  `.githooks/` enforces this; `npm install` wires it up via the `prepare`
  script). The same folder's commit-msg hook checks the changelog and
  closing-keyword rules below (`scripts/commit-rules.mjs`).

## Releases

- **A release every week**, cut from `develop`: minor when it has a feature,
  patch when only fixes. Each planned milestone is a week's work, named for its
  theme. A release candidate comes first only for a risky release (a config
  migration, a large change); otherwise the week's nightly is its candidate.
- **Nothing new in the last 24 hours** (agreed 2026-12-07, #848). A new or
  changed feature that lands within 24 hours of a release isn't in it: the
  week's goes out on Sunday at 10:23 in New York, so from Saturday at 10:23
  until it's out `develop` takes only fixes, tests and docs. A feature
  finished in between waits on a branch. Only the maintainer sets this
  aside, for one week's release at a time (`SUSPENDED` in
  `scripts/release-checks.mjs`; 3.7.0's was).
- **Every new or changed feature is tried first** (the same day): the try-out
  skill, by an agent with only the release note and the running app. No
  result, no release.
- `scripts/release.sh` refuses a release that breaks either rule, release
  candidates aside.
- **A fix that matters doesn't wait for the week** (agreed 2026-12-07, #853):
  `node scripts/release-fixes.mjs` ships a patch of the last release plus
  every fix that's ready, and the features wait for Sunday. It copies onto
  the last release each commit whose changelog entries are all fixes, so a
  fix lands in a commit of its own, never with a feature. `develop` then takes
  the release in with a merge.
- **A nightly build**: each night that `develop` has moved and CI passed on
  it, the Nightly workflow publishes `ghcr.io/boostctrl/ctrlcenter:nightly`
  (and `:nightly-YYYYMMDD`) for trying changes before the week's release. It
  never moves `latest` or a version's tags.
- One command cuts a release: `scripts/release.sh X.Y.Z`. It finalizes the
  changelog, bumps `package.json` **and** `package-lock.json`, commits
  `Release X.Y.Z`, fast-forwards `main`, tags `vX.Y.Z` on that commit, and
  pushes. Run it with `--dry-run` first to see the plan. It skips its local
  quality gate when CI already passed on the `develop` commit being released
  (`--gate` runs it anyway); the tag's workflow re-runs the gate regardless.
- **The `v*` tag push _is_ the release.** CI re-runs the quality gate, builds
  the multi-arch image to GHCR, and publishes the GitHub release with notes
  extracted from the matching `CHANGELOG.md` section. Never run
  `gh release create` or build/push images by hand.
- The tag must point at the `Release X.Y.Z` commit itself. Do not land
  commits between the release commit and the tag — v1.2.2 shipped three
  commits its changelog never mentioned that way. The script makes this
  structurally impossible; don't tag by hand.

## Changelog

- [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format,
  [SemVer](https://semver.org/spec/v2.0.0.html) versioning.
- Every user-visible change adds an entry under `## [Unreleased]` **in the
  same commit** that makes the change, referencing the issues it addresses
  (`(#NN)`).
- Release notes are extracted verbatim from the version's section, so write
  entries for end users, not for developers.
- A commit that changes the app (`app/`, `components/`, `lib/`, `public/`,
  the Dockerfile, Next's config; tests aside) without touching
  `CHANGELOG.md` is refused by the commit-msg hook and by CI (#809). When
  the people running it won't notice (a refactor, a comment), say so in a
  trailer: `Changelog: none (a refactor)`.

## Documentation

Three kinds, each with one place it's written (agreed 2026-12-07, #856):

- **The Help** (`app/help/`): how to use and run CtrlCenter, from inside it.
  The site's Guide is made from it.
- **The site** (`site/`): the rest of what people need, from installing to the
  `config.yaml` reference, and a page per integration made from
  `lib/services/`. Anyone can find it, and it's often the first they see of
  CtrlCenter. [site/README.md](site/README.md) says how it's written and
  where each page comes from.
- **The README**: what CtrlCenter is, pictures, and how to start it. Nothing
  else goes in: link to the site.

A commit with a new or changed feature updates what documents it, or says why
not in a trailer: `Docs: none (the page explains itself)`. The commit-msg hook
and CI check, and `npm test` fails when an environment variable, a setting or
a kind of widget isn't in the site's reference, or a `config.yaml` example
wouldn't work.

The site is published when `main` moves, so it describes the release people
run. A correction that shouldn't wait for one is published from `develop`
(`gh workflow run docs.yml --ref develop`), and again after a release of fixes
alone, which publishes what `main` has.

## Issues

- Anything discovered but not fixed in the current change gets a GitHub issue
  before moving on — findings must not live only in a conversation.
- Label every issue on creation (`bug`, `enhancement`, `security`, …).
- Before filing, search closed issues; reopen a matching one instead of
  duplicating it.
- Closing keywords apply to one issue each: write `Closes #12, Closes #34`,
  not `Closes #12, #34` (the commit-msg hook and CI refuse the second).
- Never link a claude.ai artifact or design canvas, or a path on someone's
  machine (a screenshot, a scratch file), from an issue, a pull request or
  a comment.
- An issue an outside contributor has claimed (with `/assign`, by saying
  they're on it, or with a pull request that closes it) is theirs: don't
  fix it, even when it's in the week's milestone. If their change isn't in
  by the release, move the issue to the next milestone.

## Verification

- Quality gate (identical to CI):
  `npm run lint && npm run typecheck && npm test && npm run build && npm run smoke`.
  Typecheck is not optional — `next build` (Next 16) compiles without
  checking types, so nothing else in the gate catches TS errors (#135). It
  covers the test files too (#259).
- `npm run smoke` renders the standalone build's key pages in Chromium in both
  color schemes, audits each with axe-core (WCAG 2.1 AA plus best practices),
  checks the user side at a phone's 390px for sideways scroll and 44px tap
  targets (#646), and signs in
  through the real login form (needs `npx playwright-core install
  chromium` once, or `CHROMIUM_PATH` set to a Chromium binary). It runs in
  shards side by side, one per four cores up to four (`SMOKE_SHARDS=1` for
  one), and CI runs it as four jobs (#807).
  `npm run smoke:webkit` runs the sized-card keyboard contract (#355) and
  clip-box geometry (#354) in WebKit, Safari's engine, where they differ from
  Chromium (#430); CI runs it as its own job (needs `npx playwright-core
  install webkit` once, or `WEBKIT_PATH`).
- Claude Code lints each script it edits (`.claude/settings.json`), so an
  ESLint error comes back at the edit rather than at `npm run lint`.
- For visual changes, also look at the pages you changed:
  `npm run look -- /admin/apps /status` serves the build with sample data and
  screenshots each page at a phone's and a desktop's width, light and dark,
  as the admin (or `--as member`, `--as visitor`) into `look/` (#808). Open
  the pictures: HTML-only smoke tests pass even when the CSS is missing.
- **Nothing noticed is dropped** (agreed 2026-12-07, #848): anything that
  looks off in a picture, however small and whether or not the change caused
  it, is fixed or filed before the change is committed.
- The sample home those pictures come from shows every kind of widget;
  `lib/sample-home.test.ts` fails when one is missing.

## Third-party licences

The maintainer's rule (2026-12-06): nothing goes in that could raise a
legal question.

- Bundle or depend only on what's openly licensed for redistribution:
  fonts under the SIL Open Font License 1.1 or Apache 2.0; code under MIT,
  ISC, BSD or Apache 2.0; images, icons and data under CC0, CC BY (with
  its attribution) or MIT.
- And on 2026-12-07: **everything that ships is disclosed, and its
  licence's terms are met. There are no licence exceptions in a release.**
  `scripts/notices.mjs` runs after every build: it writes the third-party
  notices (each package and font with its licence's own text) and fails
  the build on anything it can't disclose, or whose licence asks more than
  the notice does. The licences it accepts are the list above plus MIT-0,
  0BSD and PSF-2.0, whose only condition is keeping the notice. A licence
  with further terms (LGPL, MPL, GPL) doesn't go in unless the maintainer
  agrees how its terms are met.
- Leave out anything with an unclear licence, terms of use in place of a
  licence, or a non-commercial, no-derivatives or "personal use" clause.
  Check the licence at its source (the package and the upstream project),
  not only a listing's label.
- Nothing is named, styled or branded after a product it isn't (a palette
  "inspired by" an editor theme is described by its colours, not the
  editor's name).

## UI conventions

- Reuse the app's canonical button recipe instead of one-off styles.
- Secondary text uses `text-ink-NN`, not `text-fg/NN`: it lifts the opacity in
  light mode so text keeps 4.5:1 contrast (#273). Keep `fg/NN` for borders,
  fills and decorative glyphs.
- No decorative "→" arrows on links or buttons.
- Never widen the header horizontally to fit new affordances.
