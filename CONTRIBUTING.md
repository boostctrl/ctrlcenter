# Contributing to CtrlCenter

Thanks for helping. This guide covers picking something to work on, running
CtrlCenter locally, and what a pull request needs before it can be merged.

## Picking something to work on

- **An existing issue:** comment `/assign` on an open issue nobody is assigned
  to, and it's yours. Comment `/unassign` if you can't get to it, so someone
  else can. Issues labelled
  [`good first issue`](https://github.com/boostctrl/ctrlcenter/labels/good%20first%20issue)
  or [`help wanted`](https://github.com/boostctrl/ctrlcenter/labels/help%20wanted)
  are good places to start.
- **Something new:** open an issue first (a bug report or a feature request)
  and say how you'd go about it, so we can agree on the approach before you
  spend time on it.
- **A security problem:** follow [SECURITY.md](SECURITY.md) instead.

## Running it locally

You need **Node.js 24** or newer.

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
- **Close the issue in the commit or pull request** with one keyword per
  issue: `Closes #12, Closes #34`. GitHub reads `Closes #12, #34` as closing
  only #12.

The git hook that `npm install` turns on checks the last two rules as you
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

Fill in the template's checklist. A maintainer will review it, and CI must
pass before it's merged. Contributions are released under the project's
[MIT license](LICENSE).

CtrlCenter is built mostly with AI coding tools (see the README's
[AI disclaimer](README.md#ai-disclaimer)). Contributions written by hand or
with AI help are both welcome; either way, you're responsible for the change
and for having run it.
