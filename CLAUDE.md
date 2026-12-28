# Development guide

CtrlCenter is a self-hosted homepage/dashboard (Next.js). This file is the
process contract for anyone — human or AI — working on the repo. Setup and
architecture live in [CONTRIBUTING.md](CONTRIBUTING.md); this file covers how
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
  - deleting anything: branches, tags, releases, issues, people's data
    (but a run may delete a branch it created once its work has landed,
    and the daily run a `wip/` branch whose issue is closed as completed;
    agreed 2026-12-13 and 2026-12-15);
  - changing this section.

After each block of work, report to the maintainer: what shipped, what was
decided and why, and what's uncertain. A larger change gets a review by a
separate pass (the code-review skill) before it lands, not only by the one
that wrote it.

## Unattended runs

Scheduled runs start the developer with nobody at the keyboard
([docs/RUNS.md](docs/RUNS.md) lists them with their prompts). In the cloud:
the **daily-run** skill on the nights its scheduled task runs (the week's
milestone, and on Sundays getting the release ready),
the **contributions** skill every three hours, for outside contributors' pull
requests (#1014, #1306), the **triage** skill every two hours, for what people
outside the project opened or wrote, and the **security-pass** skill on
Saturday evenings, for the week's release before it goes out. They land on `develop` only, by way
of a `gate/` branch whose CI runs the smoke in parallel shards (#1119;
agreed 2026-12-16) and which a workflow then fast-forwards `develop` to
(#1279; agreed 2026-12-23): pushing one is the decision to land it. A
design build keeps its own `wip/` branch. On the
maintainer's machine, the **release** skill's release run on Sundays at
10:23 in New York cuts exactly what DIRECTION.md's weeks table says (#1010).
Each prompt is a short pointer to the repository: what a run should know is
written here, in DIRECTION.md or in its skill, never in a prompt or a run's
memory notes (#1013). A run that reaches something under "Asks
first" leaves it for the maintainer: its issue gets the `needs-maintainer`
label and a comment with the question. When the maintainer opens a session
to see what needs them, the **review** skill gathers that queue, the runs'
reports and the week's release.

No scheduled task is started by GitHub's pull-request trigger (the
maintainer, 2026-12-23). That trigger starts the run from the pull
request's own commit, so an outside contributor's setup hook, CLAUDE.md,
skills and scripts would run with the maintainer's access to GitHub. Its
issue trigger can't tell the runs' own issues from anyone else's, and no
trigger sees a comment, so the schedules cover what people outside write.

## Outside contributors

They work at a person's pace, and the developer's runs much faster. So
they're pointed at work the runs aren't about to do, and their work is
kept from going stale while it waits. CONTRIBUTING.md tells them this.

- **Nobody waits on us past four hours** (the maintainer, 2026-12-23,
  #1306): for a first look, an answer to what they wrote or pushed last,
  word that their pull request conflicts, or its thorough review.
  `node scripts/claims.mjs --waiting` lists what waits, longest first;
  triage and the review run start from it. Someone who answered us is
  waiting on us again, whether or not they pushed.
- **Taking an issue.** Whoever of ours starts an issue, a run or a session
  of the maintainer's, takes it with
  `node scripts/claims.mjs --take <numbers> --as "<who>"`: that assigns
  `boostctrl`, so `/assign` says it's taken, and says there who has it, so
  the rest of us leave it for a day (#1124). It's unassigned if they stop
  unfinished. An issue a contributor has claimed is theirs (see Issues).
  An outside pull request that closes an issue claims it too (#999): the
  Assign workflow, when CI finishes and at each triage (#1068), assigns
  its author where GitHub allows it (only someone who opened the issue or
  has commented on it), `/assign` from anyone else says it's taken, and a
  search for what's free adds `-linked:pr` to `no:assignee`.
- **Check before taking one** (#1078). Before an issue is assigned to
  `boostctrl`, moved into a milestone or handed to an agent,
  `node scripts/claims.mjs <numbers>` says which are held: by an assignee,
  by an open outside pull request that closes it, which often has nobody
  assigned, or by another of ours that took it in the last day. A held one
  is left out, and the brief an agent gets lists only free ones.
- **Claims expire.** After 7 days with no pull request of theirs and no
  word from them, the Claims workflow asks whether they're still on it.
  Seven days after that, it frees the issue with thanks, and they can
  claim it again. A pull request of theirs closed without merging frees
  the issues it held at once, unless another of theirs closes them too
  (#1018).
- **One issue, the first claim's pull request** (agreed 2026-12-13,
  #1000). When two pull requests take on the same issue, the one whose
  author claimed it first goes in: with `/assign`, by saying on the issue
  they're on it, or with a pull request that closes it, for as long as the
  claim lasts. The later one is closed with thanks and a pointer to the
  open `good first issue`s, and can be reopened if the first is set aside.
  If it has something the first lacks, such as a test, the first one's
  review suggests it there, saying whose it was.
- **How much one person holds** (agreed 2026-12-13, #1015). Someone
  outside the project holds at most five open issues at once, and ten once
  two of their pull requests have shipped in a release. An issue is held
  when it's assigned to them or one of their open pull requests closes it.
  The Assign workflow refuses `/assign` past the limit. A pull request past
  it waits its turn under the `claim limit` label: it claims nothing and
  isn't reviewed until triage lifts the label, once they're under again.
- **What to offer them.** `good first issue` marks small, self-contained
  work that needs little of the codebase (a help page, a test, a small
  fix), never a script, whose CI only the maintainer may start (#1016).
  `help wanted` marks work we'd welcome a hand with that isn't planned
  soon, such as each service still to add as an integration definition
  once the engine exists (#755). Both go on Backlog issues only, which the
  runs don't take, so they're set aside for contributors. When the plan
  needs one, its label comes off as it moves into a milestone, unless
  someone has claimed it. A small finding nothing this week needs goes to
  Backlog with `later: good first issue`, which triage turns into
  `good first issue` a day after it's filed, never on a release day
  (#1015), so it isn't taken before anyone has read it. An issue meant for
  someone else says exactly what's expected, numbers included.
- **Their pull request stays mergeable.** It's tested merged with the
  current `develop`, which is what lands; when they conflict, the developer
  brings it up to date on GitHub (they're asked to allow edits by
  maintainers), or asks them to if that's off. Where GitHub can't, as the
  app can't push to a fork, the developer brings it up to date itself
  (agreed 2026-12-15): once it's approved, a merge of its head into
  `develop` that resolves the conflict, titled `Land #N from @name: …` with
  the pull request's closing keywords and trailers, is pushed when that
  merge passes the quality gate. GitHub records the pull request as merged,
  with their commits and name, and the commit rules judge its commits
  together, as the pull request. Before a push to `develop`,
  `node scripts/claims.mjs --pulls` names the outside pull requests it
  would make conflict (#1078): the push's report says which, and they're
  brought up to date, by the push's session or else the next contributions
  run. The developer also offers
  what CLAUDE.md asks for that they missed, such as a changelog entry or
  a closing keyword, as a suggested change rather than sending it back. It's squash-merged, or landed by a merge
  as above, with a message that keeps the rules, and they stay its author.
- **Their first CI waits to be read.** Until a pull request of theirs has
  been merged here, GitHub holds the CI of each push until a maintainer
  starts it (kept that way on 2026-12-13). Triage starts it, or the
  review run when it gets there first (agreed 2026-12-26), once it has
  read the diff, unless the change touches what runs at install,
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
  review it the same way, without running what it changes at install,
  build or test time, then label it `needs-maintainer` with the review's
  verdict (Who decides). The contributions skill does all of this every
  three hours, the longest waiting first.
- **Credit.** Their changelog entry ends "Thanks, @name.", which the
  developer adds after merging rather than asking them for it.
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
- **persona-audit** — agents use the build as seven kinds of user and report
  where they got stuck, verified and filed as issues (#692).
- **daily-run**, **contributions**, **triage**, **security-pass**,
  **review** — the unattended runs and the maintainer's catch-up (see
  Unattended runs).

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
  theme, and DIRECTION.md's weeks table says how it goes out: candidate, final
  or hold, and the day (#1010). A release candidate comes first when going
  back needs a manual step or the config migrates, or when the plan asks for
  one; otherwise the week's nightly is its candidate.
- **Nothing new in the last 24 hours** (agreed 2026-12-07, #848). A new or
  changed feature that lands within 24 hours of a release isn't in it: the
  week's goes out on Sunday at 10:23 in New York, so from Saturday at 10:23
  until it's out `develop` takes only fixes, tests and docs. A feature
  finished in between waits on a branch. Only the maintainer sets this
  aside, for one week's release at a time (`SUSPENDED` in
  `scripts/release-checks.mjs`; 3.7.0's was).
- **What the candidate shows is needed goes in** (the maintainer,
  2026-12-26). A candidate is there partly to find what the final still
  needs, so a fix or an addition it shows is needed is exempt from the 24
  hours, unless it's unrelated to the week's work. Its issue goes in the
  week's milestone, which is how `scripts/release-checks.mjs` tells, and
  it's tried before the final like any other feature.
- **Every new or changed feature is tried first** (the same day): the try-out
  skill, by an agent with only the release note and the running app. No
  result, no release.
- `scripts/release.sh` refuses a release that breaks either rule, release
  candidates aside, and a final that needed a candidate before it and had
  none (`scripts/release-checks.mjs`). Without a terminal, as the release
  run has it, it pushes only the release DIRECTION.md's weeks table plans
  for that day: not a hold, and not one cut by hand (#1010).
- **A fix that matters doesn't wait for the week** (agreed 2026-12-07, #853):
  `node scripts/release-fixes.mjs` ships a patch of the last release plus
  every fix that's ready, and the features wait for Sunday. It copies onto
  the last release each commit whose changelog entries are all fixes, so a
  fix lands in a commit of its own, never with a feature. `develop` then takes
  the release in with a merge.
- **A nightly build**: each night that `develop` has moved and CI passed on
  it, the Nightly workflow publishes `ghcr.io/boostctrl/ctrlcenter:nightly`
  (and `:nightly-YYYYMMDD`) for trying changes before the week's release. It
  builds the day's first green `develop` (by UTC), so a later commit that day
  waits for the next night's. It never moves `latest` or a version's tags.
- One command cuts a release: `scripts/release.sh X.Y.Z`. It finalizes the
  changelog, folding a final's candidates' sections back into its own,
  bumps `package.json` **and** `package-lock.json`, commits
  `Release X.Y.Z`, fast-forwards `main`, tags `vX.Y.Z` on that commit, and
  pushes all three or none (`--atomic`). Run it with `--dry-run` first to
  see the plan. It skips its local quality gate when CI already passed on
  the `develop` commit being released (`--gate` runs it anyway); the tag's
  workflow re-runs the gate regardless.
- **The `v*` tag push _is_ the release.** CI re-runs the quality gate, builds
  the multi-arch image to GHCR, publishes the GitHub release with notes
  extracted from the matching `CHANGELOG.md` section, and closes the
  version's milestone (#810). Never run `gh release create` or build/push
  images by hand.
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
- **Short, so the notes can be read** (the maintainer, 2026-12-20, after
  3.8.0's ran to 700 lines). An entry is a bold line saying what changed
  for the people running it, and a sentence more if it needs one: 50 words
  at most, about 30 as a rule. How it works, each option and every screen
  it touches are the Help's and the site's to say. The commit-msg hook and
  CI refuse a longer entry.
- **A fix is a line**: what someone saw go wrong, now put right. Leave out
  what found it, how it was fixed, and what the screen said before, unless
  those words are how someone would recognise it.
- **Fixes to one thing share an entry**: an audit's or a try-out's
  findings, or several fixes to one page, are one entry naming them in
  a list ("**The kiosk keeps its layout**: favorites' dots stay on screen,
  panels start level, …"), still within its 50 words. Rewritten this way,
  3.7.1's 1,016 lines and 197 entries were 109 lines and 100 entries.
- **A fix to something new in the same release gets no entry**, nor does a
  try-out's change to it: `Changelog: none (a fix to the unreleased Media
  page)`. If it changes what the feature's entry says, edit that entry,
  still within its 50 words.
- **The week's notes open with their highlights**: a few sentences above
  Unreleased's first heading naming the three to five changes most people
  will notice. The Sunday daily run writes them as it gets the release
  ready.
- A commit that changes the app (`app/`, `components/`, `lib/`, `public/`,
  the Dockerfile, Next's config; tests aside) without touching
  `CHANGELOG.md` is refused by the commit-msg hook and by CI (#809). When
  the people running it won't notice (a refactor, a comment), say so in a
  trailer: `Changelog: none (a refactor)`.
- Under `## [Unreleased]`, a heading's entries sit together, with no blank
  line between them, and every line under it belongs to an entry. The
  release scripts write it back from its entries, so the hook and CI name
  a line they wouldn't keep, and what to do (#1001).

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

The site is published once a release is out, from its tag (a release of fixes
alone's too, but not a candidate's), so it describes the release people run
(#1011). A correction that shouldn't wait for one is published from `develop`
(`gh workflow run docs.yml --ref develop`).

## Issues

- Anything discovered but not fixed in the current change gets a GitHub issue
  before moving on — findings must not live only in a conversation.
- Label every issue on creation (`bug`, `enhancement`, `security`, …).
- Before filing, search closed issues; reopen a matching one instead of
  duplicating it.
- Closing keywords apply to one issue each: write `Closes #12, Closes #34`,
  not `Closes #12, #34` (the commit-msg hook and CI refuse the second). And
  each starts its line: GitHub reads one anywhere, so "after #991 fixed
  #978" in a sentence closes #978, and the hook refuses it too (#1006).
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
- A lighter integration is checked against its real service, run from its
  own image: `node scripts/real-service.mjs <id> --record`, which `npm
  test` reads back and the Services workflow repeats weekly against the
  latest image. A service it can't run says why, and its page on the site
  says it hasn't been checked (agreed 2026-12-16). Unraid, which can't run
  in a container, is checked against its published API schema instead:
  `node scripts/check-unraid-schema.mjs`, after any change to
  `lib/services/unraid-queries.ts`, and weekly in the same workflow.
  Proxmox VE, which can't either, is checked against its published API
  schema the same way: `node scripts/check-proxmox-schema.mjs`, after any
  change to `lib/services/proxmox-paths.ts`. A full integration whose
  service runs in a container is checked against it the same way as a
  lighter one: Home Assistant's recipe in `scripts/real-service.mjs`
  onboards its image and records what it answers
  (`lib/services/checked/homeassistant.json`).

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
