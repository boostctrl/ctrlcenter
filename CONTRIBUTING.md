# Contributing to CtrlCenter

Thanks for helping. This guide covers picking something to work on, running
CtrlCenter locally, and what a pull request needs before it can be merged.

## Picking something to work on

- **An existing issue:** comment `/assign` on an open issue that nobody is
  assigned to and no open pull request closes, and it's yours. (One assigned
  to `boostctrl` is already being worked on.) Comment `/unassign` if you
  can't get to it, so someone else can. If a week goes by with no pull
  request or word from you, we'll ask whether you're still on it; after two
  weeks it's freed for someone else, and you can always `/assign` it again.
  Claim an issue with `/assign` before you start on it: when two pull
  requests take on the same issue, the one whose author claimed it first
  goes in, and the other is closed with thanks. Opening a pull request that
  closes an issue claims it too, but GitHub can put your name on the issue
  only once you've commented there. Issues labelled
  [`good first issue`](https://github.com/boostctrl/ctrlcenter/labels/good%20first%20issue)
  or [`help wanted`](https://github.com/boostctrl/ctrlcenter/labels/help%20wanted)
  are good places to start, and
  [these](https://github.com/boostctrl/ctrlcenter/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22+no%3Aassignee+-linked%3Apr)
  are the good first issues nobody has claimed yet.
- **Something new:** open an issue first (a bug report or a feature request)
  and say how you'd go about it, so we can agree on the approach before you
  spend time on it.
- **A security problem:** follow [SECURITY.md](SECURITY.md) instead.

### Take your time

CtrlCenter moves fast: most of its development is done with AI coding
tools, and a release goes out every week. Don't let that rush you. An issue
you've claimed is yours, and nobody else works on it while you have it. If
it was planned for this week's release, it waits for the next one. Your
pull request won't be turned away for falling behind, either: we bring it up
to date with `develop`, and offer any small fix it needs, such as the
changelog line, as a suggestion you can accept.

## Running it locally

You need **Node.js 24.15** or newer.

```bash
git clone https://github.com/<you>/ctrlcenter.git
cd ctrlcenter
git checkout develop
npm install          # also turns on the repository's git hooks
echo 'ADMIN_PASSWORD=pick-a-long-password' > .env.local
npm run dev          # http://localhost:3000
```

In development the app reads and writes `config/config.yaml` (set
`CONFIG_PATH` to use another file). To see the integrations with data without
running the services, start `node scripts/fake-services.mjs`, which prints the
integrations to add. [README.md](README.md#development) has more, including how
the code fits together.

## Making the change

- **Branch from `develop`** and open your pull request against `develop`.
  `main` only moves when a release is cut.
- **Keep it focused**: one issue per pull request. Write commit subjects in the
  imperative: "Fix …", "Add …".
- **Add a changelog line.** A change people running CtrlCenter will notice gets
  a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md), written for
  them rather than for developers, with the issue number: `(#123)`. A change
  they won't notice (a refactor, a test) instead says so in the commit message,
  on a line of its own at the end: `Changelog: none (a refactor)`.
- **Update the documentation** when you add or change a feature: the in-app
  Help (`app/help/`), or the [documentation site](site/README.md). If there's
  nothing to say there, the commit message says so, like the changelog line:
  `Docs: none (the page explains itself)`.
- **Close the issue in the commit or pull request** with one keyword per
  issue: `Closes #12, Closes #34`. GitHub reads `Closes #12, #34` as closing
  only #12.

The git hook that `npm install` turns on checks the last three rules as you
commit, and CI checks them again on the pull request.

## Checking it

Run the checks CI runs:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npx playwright-core install chromium   # once
npm run smoke
```

`npm run smoke` serves the production build and renders the key pages in a
real browser, in light and dark, auditing each for accessibility. If you
can't run it, CI will. For a change people can see, add screenshots to the
pull request: light and dark, and at a phone's width if the page is one a
phone user would open.

The UI conventions (secondary text colours, buttons, no decorative arrows)
are in [CLAUDE.md](CLAUDE.md#ui-conventions), which is also the full guide to
how work flows here.

## Pull requests

Fill in the template's checklist, and tick **Allow edits by maintainers** so
we can keep it up to date. You'll get a first reply within a couple of
hours, and a thorough review, which runs your change, within about a day.
On your first pull request here, GitHub holds its CI until we start it,
which we do once we've read the change. Like most of
CtrlCenter's development, reviews are done with AI coding tools. Once CI
passes and the review is happy, it's merged. A change that touches security,
the workflows, the Dockerfile or the dependencies also waits for the
project's owner. It's squash-merged, you stay its author, and the release
notes thank you by name. Contributions are released under the project's
[MIT license](LICENSE).

CtrlCenter is built mostly with AI coding tools (see the README's
[AI disclaimer](README.md#ai-disclaimer)). Contributions written by hand or
with AI help are both welcome; either way, you're responsible for the change
and for having run it.
