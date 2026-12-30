# Where CtrlCenter is going

_Agreed with the maintainer on 2026-12-06. Every milestone and feature
answers to this; change it here when the direction changes. What was decided
on the way, and why, is in [DECISIONS.md](DECISIONS.md)._

## What it is

One container that is a home lab's control room: the operator's console
for what runs in the lab (what's up, what's down, what needs them, what the
services themselves report), and the home dashboard the rest of the house
opens. One YAML file, or the admin, sets it all up.

## How it's pitched

The pitch leans on the name: a control room, the wall of screens from the
films where every console is lit, green while all is well, and someone calls
out what needs attention. It's the headline and the opening line of the
site, the README and the repository's description ("Your home lab's control
room"). Inside the app, the Help and the release notes stay in plain words
(What to protect): the household opening the home dashboard shouldn't need
the metaphor. Leave out "telemetry", which CtrlCenter has none of; "Mission
Control", the name of an Apple feature and a phrase other home lab tools
already use; and real agencies, films and their quotes.

## Who it's for

1. **The operator, first.** Someone who runs a home lab (Docker, a NAS, a
   media stack, a reverse proxy, the *arrs) and wants one place that says
   what needs them, without running a monitoring stack. Technical, but not
   necessarily a developer. Every service they run is a reason to add an
   integration.
2. **The household, through the home dashboard.** A few people who open it,
   mostly without signing in, to reach their apps and see whether something
   is broken. The home dashboard has to be excellent for them, on a phone
   above all. What a member sees once signed in matters less.
3. **Someone moving from another dashboard** (Homepage, Homarr, Dashy,
   Homer, Heimdall, Flame, Uptime Kuma), who should get their setup across
   in minutes.
4. **Now and then, a small office**: a couple of looks and a board
   template made for it, alongside the rest. It doesn't change who
   CtrlCenter is for.

## Speed

Speed is the advantage. CtrlCenter is young, and it grows by shipping large
releases every week. Work waits for the
week's release rather than going out in pieces; only a fix that matters
ships on its own.

What people miss first is an integration for a service they run. Adding them
through integration definitions (#755), one engine running a data file per
service, is the plan's centre.

## Quiet, for now

CtrlCenter runs without attention until it's more mature: no announcements,
listings or promotion. The [documentation
site](https://boostctrl.github.io/ctrlcenter/) is public, and search engines
may list it: whoever comes across CtrlCenter should meet that first, not an
old issue. Outside contributors are welcome (CONTRIBUTING.md)
but not sought.

## What to protect

- **A start page and a status page in one container**: history, outages
  with notes, announcements, alerts worth trusting.
- **Config as a file and as a UI**, both first-class: comments survive an
  admin save, and the file can live in git.
- **Depth where people live**: the *arrs, the media servers, the NAS get
  full integrations with pages and actions, not just a number.
- **Theming depth**: every part of the look can be changed in the app, down
  to a board or a card of its own.
- **Security for a household**: named accounts, two-factor and passkeys,
  sign-in through an OpenID provider or a proxy, safe defaults.
- **Who sees what, in three nested sets** (#1183): Everyone (a signed-out
  visitor), Members, then Admins, whose set is fixed. The first two, and a
  custom group's, hold only safe permissions: a host, an error message or a
  credential never goes to anyone but an admin. Moving a setting into
  a set changes nothing anyone sees.
- **Accessibility, checked on every change**: WCAG AA in light and dark,
  keyboard, and a phone's width.
- **Plain words**: the app, the Help and the release notes are written for
  the person using it, not for a developer.

## What it won't be

- **A database app.** `config.yaml` stays the source of truth; status
  history in SQLite is the one exception (#278).
- **A container or server manager.** It shows state and offers a few safe
  actions; Portainer, Proxmox and the NAS's own UI do the administering.
- **A monitoring stack.** Checks and alerts sized for a home lab, and each
  integration's own page of what it reports, not a metrics store or
  dashboards of graphs to build. No long-term storage: a week of readings
  at most (the maintainer, December 28).
- **A cloud service.** No account with us and no telemetry. An install and
  its visitors reach only what its features need (the weather and its
  location lookup, the icon index, the services it's connected to, alert
  channels, a story's own page once a feed card is set to fetch it), each
  listed in SECURITY.md and allowed by name in the
  content-security policy.
- **Multi-tenant.** One household or site per install.

## The next weeks

Releases go out on Sundays. Each milestone is a week's work of about 20
items, plus a third from the pool, listed in the order it's taken on: what
isn't done by Sunday moves to the next week rather than holding the
release. A week that finishes early takes the pool's open bugs and stops,
leaving the rest of the usage, rather than pulling work from the next (the
maintainer, December 28). Anything a run should know for one week only goes
in that week's line. What comes after these weeks is ranked in
[THEMES.md](THEMES.md).

The release run cuts exactly what the Release column has for the day, at
10:23 in New York, and nothing on a day without a line or with one marked
`by hand`. `scripts/release.sh` reads it, so each release is written as the
lines below are: its kind (`candidate`, `final` or `hold`), its version and
its day (`final 3.8.0, Sun Dec 20`), then `by hand` when the maintainer cuts
it. To change a week's release, change its line. The last
week's line stays until the next release is out (`scripts/reports.mjs` and the
scorecard read it), and then moves to DECISIONS.md.

| Week of | Release | What's in it |
| --- | --- | --- |
| Dec 21 | candidate 3.9.0-rc.1, Sat Dec 26, by hand (out); final 3.9.0, Sun Dec 27 (out) | **Theming and the board editor** (tracker #837). A candidate goes out first, about an hour after features lock on Saturday (the maintainer, December 24). First, what the maintainer added on December 20: a review of the home board and its cards, which haven't kept up with the rest of the app, with the editor's audit (#822); the reading page made worth opening, across the whole width (#1147); the calendar page polished (#1150); and the Media page's rows as cards a board can hold (#1202). Then more of every part of a theme, fonts first (about 36, and how type is set); two or three looks for an office, with calm palettes and still backgrounds; board templates; and the editor's next round, from an audit of it: the phone view arranged on its own, a card's own look, sections, duplicating and moving several cards. Last, what the maintainer found in the candidate on December 26, which goes into the final: one Customize on a board, saying whether a change is just for you or for everyone (#1389), and a new theme started from a blank one (#1390). |
| Dec 28 | candidate 3.10.0-rc.1, Wed Dec 30, by hand (out); candidate 3.10.0-rc.2, Sat Jan 2, by hand; final 3.10.0, Sun Jan 3 | **Permission sets and the cleanup.** First, permission sets (#1183, agreed December 19): Everyone, Members and Admins each with a set of its own, Admins' fixed, Everyone's and Members' put together from the safe permissions only, and custom groups given a set (never Admins'). The separate "who" settings move into the sets one at a time, each so nothing anyone sees changes on upgrade. The config migrates, so a candidate goes out first, cut by hand when the maintainer asks a session for it. **Then the cleanup** (the maintainer, December 20): every open bug, and the follow-ups that 3.7 to 3.9's try-outs and audits left, the ones people meet most first. The permission sets and the bugs were done before the week began, so five everyday settings came forward from the week of January 4 (#1406 to #1410): a check's own address, apps in the same tab, weeks that start on Monday, where a full integration opens, and three install guides. On December 28 the maintainer stopped it there, and on December 30, with the first candidate out and much smaller than the releases before it, opened it again: **a second half**, in tracker #1402's order. It's all of what January 4 had planned (the household's board, and reading a story in the app), then the pool, then the first of integrations in depth: their pages, their alerts and the next services. The tests of upgrading from each release since 3.0 came forward too, as this is the largest release so far. This week only, the runs go on through that list rather than stopping, and new features land through Friday. They lock on Saturday at 10:23 as ever, a second candidate goes out after that, and what isn't in by then moves to January 4. |
| Jan 4 | final 3.11.0, Sun Jan 10 | **Integrations in depth, and solid ground** (trackers #1469 and #1470, two weeks made one on December 30, once January 4's own plan had moved into 3.10.0). First what 3.10.0 leaves. Then the rest of integrations in depth: the NAS's own figures, each container's CPU and memory, streams' bandwidth and Seerr's approve, and private certificates. Then solid ground: one feel across the app, with a ratchet so it stays that way; config keys a build doesn't know, kept when it saves; a written threat model; secrets from variables and files, dated copies of the config, and a notice when a newer version is out; and a flake report. |

## How we'll know it's working

- Every integration has a page, a day's readings and an alert where its
  service can report trouble (December 28: 17 of 50 have a page).
- An update from any release since 3.0 loses nothing, checked on every
  push (December 28: only 2.x is checked).
- The home page a signed-out phone loads stays within its budget, which the
  smoke run checks (`scripts/page-weight.json`; December 30: 676 KB, 536 KB
  of it script).
- One-off styles only go down (December 28: 132 hand-styled buttons, 7
  page widths, 12 greys).
- Open try-out follow-ups fall each week (December 28: 25 issues, 124 items
  unticked, on the scorecard).
- Each persona audit finds fewer things, and none that block a person.
- Weekly releases rarely need a patch for something they broke.
