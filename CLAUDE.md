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

Scheduled runs start the developer with nobody at the keyboard:
[docs/RUNS.md](docs/RUNS.md) says which, when, with what prompt, and the
skill each follows. What a run should know is written in the repository
(here, in DIRECTION.md, or in its skill), never in a prompt or a run's
memory notes.

- They land on `develop` only, by way of a `gate/` branch, which a workflow
  lands once CI passes there: pushing one is the decision to land it (the
  land skill). A design build keeps its own `wip/` branch.
- Only the release run, on the maintainer's machine, cuts the planned
  release, exactly as DIRECTION.md's weeks table says.
- A run that reaches something under "Asks first" leaves it for the
  maintainer: its issue gets the `needs-maintainer` label and a comment with
  the question. The review skill gathers those, the runs' reports and the
  week's release when the maintainer opens a session to see what needs them.
- No scheduled task is started by GitHub's pull-request trigger. It would
  run an outside contributor's setup hook, CLAUDE.md, skills and scripts
  with the maintainer's access to GitHub.

## Outside contributors

They work at a person's pace, and the developer's runs much faster. So
they're pointed at work the runs aren't about to do, and their work is
kept from going stale while it waits. CONTRIBUTING.md tells them this, and
the triage and contributions skills carry it out.

- **Nobody waits on us past four hours** (#1306): for a first look, an
  answer to what they wrote or pushed last, word that their pull request
  conflicts, or its thorough review. Someone who answered us is waiting on
  us again, whether or not they pushed. `node scripts/claims.mjs --waiting`
  lists what waits, longest first.
- **Check before taking an issue**: `node scripts/claims.mjs <numbers>`,
  before it's assigned to `boostctrl`, moved into a milestone or handed to an
  agent. It says which are held: by an assignee, by an open outside pull
  request that closes it, which often has nobody assigned, or by another of
  ours that took it in the last day. A held one is left out, and an agent's
  brief lists only free ones; a search for them adds `-linked:pr` to
  `no:assignee`. One a contributor holds is theirs: don't fix
  it, even when it's in the week's milestone. If their change isn't in by
  the release, the issue moves to the next one.
- **Then take it**, a run or a session of the maintainer's alike:
  `node scripts/claims.mjs --take <numbers> --as "<who>"` assigns
  `boostctrl` and says there who has it, so the rest of us leave it for a
  day. Unassign it if you stop unfinished.
- **Their claims**: `/assign`, saying on the issue they're on it, or an open
  pull request that closes it. After 7 days with no pull request and no word
  from them, the Claims workflow asks whether they're still on it, and seven
  days later frees the issue with thanks. A pull request of theirs closed
  without merging frees what it held at once, unless another of theirs
  closes it too. They can claim it again.
- **One issue, the first claim's pull request.** When two take on the same
  issue, the one whose author claimed it first goes in, for as long as the
  claim lasts. The later one is closed with thanks and a pointer to the open
  `good first issue`s, and can be reopened if the first is set aside. If it
  has something the first lacks, such as a test, the first one's review
  suggests it there, saying whose it was.
- **How much one person holds**: at most five open issues at once, and ten
  once two of their pull requests have shipped in a release. An issue is held
  when it's assigned to them or one of their open pull requests closes it.
  Past the limit `/assign` refuses, and a pull request waits its turn under
  the `claim limit` label: it claims nothing and isn't reviewed until triage
  lifts the label.
- **What to offer them**, on Backlog issues only, which the runs don't take:
  - `good first issue`: small, self-contained work that needs little of the
    codebase (a help page, a test, a small fix), never a script, whose CI
    only the maintainer may start. A new one is filed with `later: good
    first issue`, which triage turns into it a day later, never on a release
    day.
  - `help wanted`: work we'd welcome a hand with that isn't planned soon,
    such as a service still to add as an integration definition.

  When the plan needs one, its label comes off as it moves into a milestone,
  unless someone has claimed it. An issue meant for someone else says exactly
  what's expected, numbers included.
- **Their pull request stays mergeable**, and that's ours to see to. Before a
  push to `develop` or a `gate/` branch, `node scripts/claims.mjs --pulls`
  names the outside pull requests it would make conflict: the push's report
  says which, and they're brought up to date, by the push's session or else
  the next contributions run.
- **A thorough review comes before a merge** (the contributions skill, step
  3). One that touches security, the workflows, the Dockerfile or the
  dependencies is reviewed without running what it changes at install, build
  or test time, then labelled `needs-maintainer` with the verdict.
- **Credit.** Their changelog entry ends "Thanks, @name.", which the
  developer adds after merging rather than asking them for it.

## Project skills

This repo's mistake-prone workflows are written down step by step in
`.claude/skills/`, each with a description of when to use it. Reach for them
instead of improvising: **land** before committing any change that isn't
trivial, **visual-verify** for anything people see, **new-widget**,
**new-scene** and **new-integration** for one of those, **try-out** for a new
feature, **persona-audit** for the app as people meet it, **planning** for a
week's work, and **release** to cut one.

## Branch model

- All work lands on `develop`. Small, focused commits with imperative subject
  lines ("Add …", "Fix …", "Cap …").
- `main` is the release branch. It only ever advances by fast-forward at
  release time, from `develop` or to a release of fixes alone, never by a
  direct commit. GitHub refuses a force-push to either, and to move a
  release's tag.
- `npm install` wires up the hooks in `.githooks/`: one refuses a commit on
  `main`, the other checks each message against the changelog, documentation
  and closing-keyword rules below (`scripts/commit-rules.mjs`), as CI does.

## Releases

- **A release every week**, on Sunday at 10:23 in New York, cut from
  `develop`: minor when it has a feature, patch when only fixes. A milestone
  is a week's work, named for its theme, and DIRECTION.md's weeks table says
  how it goes out. A release candidate comes first when going back needs a
  manual step or the config migrates, or when the plan asks for one;
  otherwise the week's nightly is its candidate.
- **Nothing new in a release's last 24 hours** (#848): one that lands within
  them isn't in it. For the week's, `develop` takes only fixes, tests and
  docs from Saturday at 10:23 until it's out, and a new or changed feature
  finished in between waits on a branch. Only the maintainer
  sets this aside, for one week's release at a time (`SUSPENDED` in
  `scripts/release-checks.mjs`).
- **What the candidate shows is needed goes in**: a fix or an addition it
  shows the final needs is exempt from the 24 hours, unless it's unrelated
  to the week's work. Its issue goes in the week's milestone, which is how
  `scripts/release-checks.mjs` tells, and it's tried before the final like
  any other feature.
- **Every new or changed feature is tried first** (the try-out skill), by an
  agent with only the release note and the running app. No result, no
  release. A release candidate is exempt from this and from the 24 hours:
  trying things is what it's for.
- **A security review has read all of a final**, or it holds (#1280): each
  day's run reviews what landed, and Saturday's pass the rest.
- **A fix that matters doesn't wait for the week** (#853):
  `node scripts/release-fixes.mjs` ships the last release plus every fix
  that's ready, by copying the commits whose changelog entries are all
  fixes. So a fix lands in a commit of its own, never with a feature.
- **A nightly build**, `ghcr.io/boostctrl/ctrlcenter:nightly`, is published
  each night from the day's first green `develop` (by UTC), when it has
  moved. It never moves `latest` or a version's tags.
- **The `v*` tag push _is_ the release.** `scripts/release.sh X.Y.Z` makes
  the release commit, tags it and pushes, and the Release workflow does the
  rest. Never tag, run `gh release create`, or build or push images by hand
  (the release skill).

## Changelog

[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format,
[SemVer](https://semver.org/spec/v2.0.0.html) versioning. The release notes
are a version's section word for word, so write for the people running it, not
for developers.

- Every user-visible change adds an entry under `## [Unreleased]` **in the
  same commit**, referencing the issues it addresses (`(#NN)`).
- **Short, so the notes can be read**: a bold line saying what changed for
  the people running it, and a sentence more if it needs one, 50 words at
  most and about 30 as a rule. How it works, each option and every screen it
  touches are the Help's and the site's to say.
- **A fix is a line**: what someone saw go wrong, now put right. Leave out
  what found it, how it was fixed, and what the screen said before, unless
  those words are how someone would recognise it.
- **Fixes to one thing share an entry**: an audit's or a try-out's findings,
  or several fixes to one page, are one entry naming them in a list ("**The
  kiosk keeps its layout**: favorites' dots stay on screen, panels start
  level, …"), still within its 50 words.
- **A fix to something new in the same release gets no entry**, nor does a
  try-out's change to it. If it changes what the feature's entry says, edit
  that entry.
- A commit that changes the app (`app/`, `components/`, `lib/`, `public/`,
  the Dockerfile, Next's config; tests aside) without an entry says why in a
  trailer: `Changelog: none (a refactor)`.
- **The week's notes open with their highlights**: a few sentences above
  Unreleased's first heading naming the three to five changes most people
  will notice. The Sunday daily run writes them.
- Under `## [Unreleased]`, a heading's entries sit together, with no blank
  line between them, and every line under it belongs to an entry.

## Documentation

Three kinds, each with one place it's written:

- **The Help** (`app/help/`): how to use and run CtrlCenter, from inside it.
  The site's Guide is made from it.
- **The site** (`site/`): the rest of what people need, from installing to the
  `config.yaml` reference, and a page per integration made from
  `lib/services/`. [site/README.md](site/README.md) says how it's written and
  where each page comes from.
- **The README**: what CtrlCenter is, pictures, and how to start it. Nothing
  else goes in: link to the site.

A commit with a new or changed feature updates what documents it, or says why
not in a trailer: `Docs: none (the page explains itself)`. `npm test` fails
when an environment variable, a setting or a kind of widget isn't in the
site's reference, or a `config.yaml` example wouldn't work.

The site is published from each final release's tag, so it describes the
release people run. A correction that shouldn't wait for one is published
from `develop` (`gh workflow run docs.yml --ref develop`).

## Issues

- Anything discovered but not fixed in the current change gets a GitHub issue
  before moving on: findings must not live only in a conversation.
- Before filing, search closed issues, and reopen a matching one instead of
  duplicating it. Label every issue on creation (`bug`, `enhancement`,
  `security`, …).
- **Where a finding goes** (#1275), from a try-out, an audit, a review or
  along the way. In the week's milestone only when it **blocks a person**
  (they couldn't do what they came to do), or is about **a feature this
  week's release adds**. Everything else goes in the **Pool** milestone, and
  filed there counts as filed. It gets a label for how many people meet it:
  - `reach: most`: anyone who opens the home dashboard, signs in or sets it up;
  - `reach: some`: people who use one feature, integration or kind of device;
  - `reach: few`: an unusual setup, or a rare moment.

  The runs take from the pool by themselves only once the week's milestone
  is done, and then its bugs alone (the daily-run skill). Each week's plan
  takes about a third of its work from the top of it, and more in a week
  planned as a cleanup (the planning skill). A small one that suits a
  newcomer goes to Backlog instead (Outside contributors).
- **What a try-out leaves** is labelled `follow-up` as it's filed. It goes
  into the next week planned on its part of the app, or is closed with the
  reason it won't be done, and the scorecard counts what's open (the
  maintainer, December 28).
- Closing keywords apply to one issue each and start their line: `Closes #12,
  Closes #34`, not `Closes #12, #34`. GitHub reads one anywhere, so "after
  #991 fixed #978" in a sentence closes #978.
- **Say what our people need, not what another dashboard has** (the
  maintainer, December 27): in an issue, a plan, a commit, a report or a
  release note. We aren't copying anyone's work, and it shouldn't read as if
  we were. Looking at what else people use is research, and stays out of
  what's written on GitHub. Name another project only when the work is about
  it: importing a setup from it, or connecting to it.
- Never link a claude.ai artifact or design canvas, or a path on someone's
  machine (a screenshot, a scratch file), from an issue, a pull request or
  a comment.

## Verification

- The quality gate, identical to CI:
  `npm run lint && npm run typecheck && npm test && npm run build && npm run smoke`.
  Typecheck is not optional: `next build` compiles without checking types,
  so nothing else in the gate catches TS errors.
- `npm run smoke` renders the build's key pages in Chromium in both color
  schemes, audits each with axe-core (WCAG 2.1 AA plus best practices),
  checks the user side at a phone's 390px for sideways scroll and 44px tap
  targets, and signs in through the real login form. It weighs what a
  signed-out phone downloads for three pages too, and fails on one a tenth
  over `scripts/page-weight.json`: a commit that means to grow one moves the
  baseline and says why (#1440). It runs in shards, one
  per four cores up to four (`SMOKE_SHARDS=1` for one). `npm run
  smoke:webkit` runs the sized cards' keyboard and clip-box checks in
  Safari's engine, and `npm run smoke:firefox`, which the nightly runs, opens
  every page in Firefox. They need `npx playwright-core install chromium` (or
  `webkit`, `firefox`) once, or `CHROMIUM_PATH` (`WEBKIT_PATH`,
  `FIREFOX_PATH`).
- For visual changes, also look at the pages you changed:
  `npm run look -- /admin/apps /status` serves the build with sample data and
  screenshots each page at a phone's and a desktop's width, light and dark,
  as the admin (or `--as member`, `--as visitor`) into `look/`. Open the
  pictures: HTML-only smoke tests pass even when the CSS is missing. The
  sample home shows every kind of widget; `lib/sample-home.test.ts` fails
  when one is missing.
- **Nothing noticed is dropped** (#848): anything that looks off in a
  picture, however small and whether or not the change caused it, is fixed
  or filed before the change is committed.
- An integration is checked against its real service, or its published API
  schema when that can't be run (the new-integration skill).

## Third-party licences

The maintainer's rule: nothing goes in that could raise a legal question,
everything that ships is disclosed, and its licence's terms are met. **There
are no licence exceptions in a release.**

- Bundle or depend only on what's openly licensed for redistribution:
  fonts under the SIL Open Font License 1.1 or Apache 2.0; code under MIT,
  ISC, BSD or Apache 2.0; images, icons and data under CC0, CC BY (with
  its attribution) or MIT. MIT-0, 0BSD and PSF-2.0 are accepted too, whose
  only condition is keeping the notice.
- A licence with further terms (LGPL, MPL, GPL) doesn't go in unless the
  maintainer agrees how its terms are met.
- Leave out anything with an unclear licence, terms of use in place of a
  licence, or a non-commercial, no-derivatives or "personal use" clause.
  Check the licence at its source (the package and the upstream project),
  not only a listing's label.
- `scripts/notices.mjs` runs after every build: it writes the third-party
  notices (each package and font with its licence's own text) and fails the
  build on anything it can't disclose, or whose licence asks more than the
  notice does.
- Nothing is named, styled or branded after a product it isn't (a palette
  "inspired by" an editor theme is described by its colours, not the
  editor's name).

## UI conventions

- Reuse the app's canonical button recipe instead of one-off styles.
- A page outside the admin is laid out by `SitePage`, and its title is a
  `PageHeader` (`components/kit/`), so they all start in the same place.
- Nothing to show is an `EmptyState`, with the button that does something about
  it, and what's on its way is `Loading` (`components/kit/states.tsx`), which
  keeps the room it will take. Not a line of grey words.
- Secondary text uses `text-ink-NN`, not `text-fg/NN`: it lifts the opacity in
  light mode so text keeps 4.5:1 contrast (#273). Keep `fg/NN` for borders,
  fills and decorative glyphs.
- No decorative "→" arrows on links or buttons.
- Never widen the header horizontally to fit new affordances.
