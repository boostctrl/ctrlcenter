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
  If you close your pull request without it being merged, its issue is
  freed too.
  Claim an issue with `/assign` before you start on it: when two pull
  requests take on the same issue, the one whose author claimed it first
  goes in, and the other is closed with thanks. Opening a pull request that
  closes an issue claims it too, and your name goes on the issue within a
  couple of hours, but GitHub can put it there only once you've commented on it. Issues labelled
  [`good first issue`](https://github.com/boostctrl/ctrlcenter/labels/good%20first%20issue)
  or [`help wanted`](https://github.com/boostctrl/ctrlcenter/labels/help%20wanted)
  are good places to start, and
  [these](https://github.com/boostctrl/ctrlcenter/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22+no%3Aassignee+-linked%3Apr)
  are the good first issues nobody has claimed yet. The
  [Pool](https://github.com/boostctrl/ctrlcenter/milestone/71) holds what's
  waiting for a week's plan, and any of those is free to claim too.
- **How many at once:** you can hold up to five issues at a time, assigned
  to you or closed by your open pull requests, and up to ten once two of
  your pull requests have shipped in a release. Past that, `/assign` says
  so, and a new pull request waits its turn under the `claim limit` label
  until one of yours is merged or closed. It isn't lost, and it's reviewed
  once you're under the limit.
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

You need **Node.js 24.17** or newer.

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
integrations to add. [How the code fits together](#how-the-code-fits-together)
is below.

## Making the change

- **Branch from `develop`** and open your pull request against `develop`.
  `main` only moves when a release is cut.
- **Keep it focused**: one issue per pull request. Write commit subjects in the
  imperative: "Fix …", "Add …".
- **Add a changelog line.** A change people running CtrlCenter will notice gets
  a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md), written for
  them rather than for developers, with the issue number: `(#123)`. Keep it
  short: what changed, in 50 words at most (CI checks), such as
  `- **The clock keeps your time zone after a reload.** (#123)`. It goes
  with the other entries under its heading, with no blank line between. A
  change they won't notice (a refactor, a test) instead says so in the commit
  message, on a line of its own at the end: `Changelog: none (a refactor)`.
- **Update the documentation** when you add or change a feature: the in-app
  Help (`app/help/`), or the [documentation site](site/README.md). If there's
  nothing to say there, the commit message says so, like the changelog line:
  `Docs: none (the page explains itself)`.
- **Close the issue in the commit or pull request** with one keyword per
  issue, at the start of a line: `Closes #12, Closes #34`. GitHub reads
  `Closes #12, #34` as closing only #12, and a keyword in a sentence ("this
  fixes #12") closes its issue too, even when that isn't what it means.

The git hook that `npm install` turns on checks the last three rules as you
commit, and CI checks them again on the pull request as a whole, as it
would land: a commit that misses one along the way is fine if a later one,
or the pull request's description, makes up for it.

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

A new API route fails `npm test` until `app/api/who-gets-what.test.ts` says
what each viewer gets from it: a visitor, a member, someone in a custom group,
an account held for two-factor setup, a read-only token and an admin.

`npm run smoke` serves the production build and renders the key pages in a
real browser, in light and dark, auditing each for accessibility. It also
fails when the home, Status or Weather page has grown by more than a tenth
for a signed-out phone (`scripts/page-weight.json`). If you can't run it, CI
will. For a change people can see, add screenshots to the
pull request: light and dark, and at a phone's width if the page is one a
phone user would open.

`npm run smoke:webkit` repeats the sized-card keyboard checks in WebKit,
Safari's engine (`npx playwright-core install webkit` once); CI runs it too.
`npm run smoke:firefox` opens every page in Firefox, and tries the editors,
dragging and the keyboard there; the nightly runs it.

To see the pages you changed as people meet them, run `npm run look --
/admin/apps /status` after `npm run build`. It serves the build with sample
data and screenshots each page into `look/`, at a phone's and a desktop's
width, in light and dark, signed in as the admin (`--as member` or `--as
visitor` for the others). Open the pictures: a page can pass every check with
its CSS missing.

`npm run screenshots` (after `npm run build`) retakes the README's and the
documentation's pictures into `docs/screenshots/`, or only those named (`npm
run screenshots -- dashboard status`). It needs the internet: the sample apps
point at the projects' own sites, and the weather comes from Open-Meteo.

The UI conventions (secondary text colours, buttons, no decorative arrows)
are in [CLAUDE.md](CLAUDE.md#ui-conventions), which is also the full guide to
how work flows here.

## How the code fits together

- [`lib/config/`](lib/config/) reads and writes `config.yaml`, validated by
  [`lib/schema.ts`](lib/schema.ts) (zod).
- [`lib/auth.ts`](lib/auth.ts) and [`proxy.ts`](proxy.ts), Next.js 16's
  Proxy (what was middleware), gate the admin and the API with a
  signed-cookie session and set a per-request CSP nonce.
- [`lib/services/`](lib/services/) holds the integrations:
  [`ids.ts`](lib/services/ids.ts) describes each full one, beside its reader,
  and each lighter one is a definition in
  [`lib/services/catalog/`](lib/services/catalog/). Their pages on the site
  are made from these.
- [`lib/widgets/defs.ts`](lib/widgets/defs.ts) lists the kinds of card a board
  can hold; [`lib/admin-nav.ts`](lib/admin-nav.ts) lists the admin's pages,
  each a route under `app/admin/(portal)/`.
- [`instrumentation.ts`](instrumentation.ts) starts the uptime poller
  ([`lib/status-poller.ts`](lib/status-poller.ts), into
  [`lib/status-history/`](lib/status-history/)), which also sends the down and
  recovery [alerts](lib/alerts.ts).
- [`lib/calendar-fetch.ts`](lib/calendar-fetch.ts) reads the iCal and CalDAV
  feeds on the server, and [`lib/calendar.ts`](lib/calendar.ts) parses them,
  repeats included.
- `components/scenes/` are the backdrops, moving and still, and
  [`lib/theme-paint.ts`](lib/theme-paint.ts) is the one theme resolver: the
  root layout's no-flash script is its source, run in the browser.
- [`app/help/`](app/help/) is the Help, and the documentation site's Guide is
  made from it. The rest of the site is in [`site/`](site/README.md), which
  says where each page comes from.

## Pull requests

Start each pull request from `develop`, not from another of yours: a branch
stacked on another carries its commits too, and each pull request is
reviewed and merged by itself. Say in it that you ran the change, and for a
change people can see, add screenshots (light and dark, and at a phone's
width if phones open the page). The template's checklist helps if you see
it; opened from the command line, a pull request doesn't show it, and CI
checks those rules anyway. Tick **Allow edits by maintainers** so we can
keep it up to date. You'll get a first reply, and an answer
whenever you write, within a couple of hours, and a thorough review, which
runs your change, within about four, unless many arrive at once: those that
have waited longest get theirs first.
Until a pull request of yours has been merged here, GitHub holds the CI of
each push until we start it, which we do once we've read the change, usually
within two hours. Like most of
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
