# Where CtrlCenter is going

_Agreed with the maintainer on 2026-12-06. Every milestone and feature
answers to this; change it here when the direction changes. It picks up from
[ROADMAP_3.0.md](ROADMAP_3.0.md), whose plan has shipped._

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

Speed is the advantage. CtrlCenter is younger than Homepage and Homarr, and
it catches up by shipping large releases every week, at the pace of the
last weeks: 210 issues closed between 3.3.0 (November 16) and 3.6.0-rc.1
(December 6), 199 of them in the last eight days. Work waits for the
week's release rather than going out in pieces; only a fix that matters
ships on its own.

The first gap a comparison finds is integrations: Homepage covers hundreds
of services and Homarr over 50, while CtrlCenter connects to 14. Closing it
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
- **Theming depth**, which no other dashboard comes close to.
- **Security for a household**: named accounts, two-factor and passkeys,
  sign-in through an OpenID provider or a proxy, safe defaults.
- **Accessibility, checked on every change**: WCAG AA in light and dark,
  keyboard, and a phone's width.
- **Plain words**: the app, the Help and the release notes are written for
  the person using it, not for a developer.

## What it won't be

- **A database app.** `config.yaml` stays the source of truth; status
  history in SQLite is the one exception (#278).
- **A container or server manager.** It shows state and offers a few safe
  actions; Portainer, Proxmox and the NAS's own UI do the administering.
- **A monitoring stack.** Checks and alerts sized for a home lab, not
  metrics, dashboards of graphs or long-term storage.
- **A cloud service.** No account with us and no telemetry. An install and
  its visitors reach only what its features need (the weather and its
  location lookup, the icon index, the services it's connected to, alert
  channels), each listed in SECURITY.md and allowed by name in the
  content-security policy.
- **Multi-tenant.** One household or site per install.

## The next weeks

Releases go out on Sundays. Each milestone is a full week's work, listed in
the order it's taken on: what isn't done by Sunday moves to the next week
rather than holding the release, and a week that runs ahead pulls work from
the next.

The Release column is the plan the release run follows (#1010): each
release as its kind (`candidate`, `final` or `hold`), its version and its
day, and `by hand` when the maintainer cuts it, written as the lines below
are (`final 3.8.0, Sun Dec 20`), since `scripts/release.sh` reads them. On
that day, at 10:23 in New York, the release run cuts exactly that; on a
Sunday with no line, or one by hand, it cuts nothing and says so. A final
whose notes say going back needs a manual step, or that migrates the
config, needs its candidate out first (CLAUDE.md, Releases). To change a week's release,
change its line here.

| Week of | Release | What's in it |
| --- | --- | --- |
| Dec 7 | 3.6.0 (out December 6); candidate 3.7.0-rc.1, Sun Dec 13 (out); final 3.7.0, Sun Dec 13, by hand (out) | **Integrations as data, and everything the audits found.** First, the kiosk's ambient view redone (#847), which the maintainer asked for on December 7. The engine (#755) and its first batch (Pi-hole, Beszel, Immich, Lidarr, Readarr, Prowlarr, Transmission, Deluge, Uptime Kuma, Glances, Scrutiny, Speedtest Tracker) with Audiobookshelf. Every open persona-audit finding (#806, and the six on Backlog). Moving in: Flame (#756) and Homepage's Docker hosts (#750). The version in the app (#815), and the open bugs (#748, #749, #754). |
| Dec 14 | final 3.7.1, Tue Dec 15, by hand, from `develop` with `scripts/release.sh 3.7.1` (everything on it since 3.7.0 is a fix; the maintainer's call on December 15, a day ahead of the Wednesday first planned); final 3.8.0, Sun Dec 20 | **First, to Tuesday night: every bug that's ready** (milestone 3.7.1, 85 of them), the ones people see most first, each fix in a commit of its own so 3.7.1 can take it. Left out: good first issues and help wanted, ones someone has claimed or a pull request takes on, and ones needing a design decision (#1055, #1056). What isn't done by then goes back to this week's milestone. **Then, to Sunday: the long tail, and the home dashboard**, as much as the rest of the week holds; what isn't done moves to the next week. Home Assistant and Proxmox as full integrations (#651), and Unraid (#1133, added on December 16); another 15–20 services on the engine, from what home labs run most; a Prometheus `/metrics` reader (Traefik, Caddy, node-exporter); the home dashboard as the household meets it, signed out on a phone, and the pages it opens: a calendar page worth opening even with no events (#839), and pages for media (#840) and the feeds (#841). |
| Dec 21 | candidate 3.9.0-rc.1, Sat Dec 26, by hand; final 3.9.0, Sun Dec 27 | **Theming and the board editor** (tracker #837). A candidate goes out first, about an hour after features lock on Saturday (the maintainer, December 24). First, what the maintainer added on December 20: a review of the home board and its cards, which haven't kept up with the rest of the app, with the editor's audit (#822); the reading page made worth opening, across the whole width (#1147); the calendar page polished (#1150); and the Media page's rows as cards a board can hold (#1202). Then more of every part of a theme, fonts first (about 36, and how type is set); two or three looks for an office, with calm palettes and still backgrounds; board templates; and the editor's next round, from an audit of it: the phone view arranged on its own, a card's own look, sections, duplicating and moving several cards. Last, what the maintainer found in the candidate on December 26, which goes into the final: one Customize on a board, saying whether a change is just for you or for everyone (#1389), and a new theme started from a blank one (#1390). |
| Dec 28 | candidate 3.10.0-rc.1, Wed Dec 30, by hand; final 3.10.0, Sun Jan 3 | **First, permission sets** (#1183, agreed December 19): Everyone, Members and Admins each with a set of its own, Admins' fixed, Everyone's and Members' put together from the safe permissions only, and custom groups given a set (never Admins'). The separate "who" settings move into the sets one at a time, each so nothing anyone sees changes on upgrade. The config migrates, so a candidate goes out first, cut by hand when the maintainer asks a session for it. **Then the cleanup** (the maintainer, December 20): every open bug, and the follow-ups that 3.7 to 3.9's try-outs and audits left, the ones people meet most first. |
| Jan 4 | final 3.11.0, Sun Jan 10 | **What else the others have** (moved from 3.10.0 on December 20): from a fresh comparison with Homepage, Homarr, Dashy and Glance, the gaps beyond integrations and the boards (#822 compares those in 3.9.0), the largest first; and the next batch of services. |

## How we'll know it's working

- Integrations: 14 today, 30 or more after 3.7.0, 50 or more after 3.8.0.
- Each persona audit finds fewer things, and none that block a person.
- Weekly releases rarely need a patch for something they broke.

## Decided

On 2026-12-06 the maintainer settled what the first draft asked:

- **The household**: a few people, mostly signed out. The home dashboard is
  what matters for them; the rest matters less.
- **Visibility**: stay quiet until the project is more mature.
- **Integrations**: the maintainer's own lab is largely covered; Prowlarr
  and Audiobookshelf aren't yet, with more after them. The audience is home
  lab users at large, so more integrations are always welcome.
- **Pace**: larger releases. Speed is how CtrlCenter catches up.

Later the same day the maintainer passed on three requests from people
using it: more theming, with more of every part and fonts above all; a
couple of looks for business users, as extra options that don't take
over; and a further round on the board editor. They became the week of
December 21, and the comparison moved a week later. Visual design work
is built on Fable when it's design-heavy (the `fable` label) and on Opus
otherwise; Fable hands over to Opus at about half the run's usage window
(2026-12-11). To use less of the maintainer's usage, the daily run works
on Tuesday, Thursday and Saturday nights, with Sunday's run getting the
release ready (2026-12-11). For 3.7.1's week it works every night, Monday
to Saturday, with Sunday's getting 3.8.0 ready (2026-12-14).
The calendar page, which is dull with no events, and other pages like it
went to the week of December 14, built as pages. Whether pages become
editable boards is decided once the editor's round is done (#842). And
nothing goes in that could raise a legal question: openly licensed fonts,
code and data only (CLAUDE.md, "Third-party licences").

On 2026-12-07 the maintainer asked for real documentation, and gave it to the
developer to build and keep (#856).

On 2026-12-13, after the release timer cut a full 3.7.0 where a candidate
was wanted and eight outside pull requests arrived in one night, the
maintainer settled how the automation works from now on (the review of
that day, #1010 to #1018):

- **Releases**: the release run cuts exactly what the Release column above
  says, and holds without a line. A candidate comes first when going back
  needs a manual step or the config migrates, or when the plan asks. Only
  the release run cuts the planned release; a session cuts one only when
  the maintainer asks it to there. 3.7.0's candidate went out that day,
  and its final was planned for the same evening, cut by hand.
- **Steering**: everything the runs should know lives in the repository.
  Scheduled prompts are short fixed pointers (docs/RUNS.md), and one-off
  steering goes here, never in a prompt or a run's memory notes.
- **Outside contributors**: a review run every three hours, up to two pull
  requests each, longest waiting first, so nobody waits on us past four
  hours (2026-12-23, #1306; it was once a day). Someone holds at most
  five issues at once, ten once two of their pull requests have shipped;
  findings become `good first issue` a day after they're filed, never on
  a release day. First-time contributors' CI stays held until it's read.
- **Branches**: a run may delete a branch it created once its work has
  landed; anything else still asks first.
- **Hearing about it**: a release cut, held or failed, and a Release or
  Docs run that fails, reach the maintainer as a push notification.

On 2026-12-16, as 3.8.0's work began, the maintainer settled three more:

- **The daily run works every night**, Sunday's getting the week's
  release ready. Its scheduled task's schedule says so, and changes only
  when this does (#1118).
- **The runs' smoke runs on CI**: a run pushes its change to a `gate/`
  branch, where four shards take about 6 minutes against 16 on a cloud
  machine, and `develop` takes the same commit once it's green (#1119).
- **An outside pull request that conflicts in the changelog** is brought
  up to date as before, by the contributions run or its author, with no
  new convention asked of anyone. `develop` moves faster than someone
  outside can follow, AI-assisted or not (#1117).

Later that day, after looking at the pipeline's blind spots, the
maintainer agreed:

- **A security pass every Saturday evening**, at 7:37 PM in New York,
  reviews the week's release before it goes out. Its findings come to the
  maintainer that evening, and a blocking one holds the release until
  they've read it. Security fixes stay the maintainer's call (CLAUDE.md,
  Who decides).
- **The runs post their reports on the week's tracker issue**, so the
  maintainer's review finds every one, not only each task's latest. They
  leave out anything about a vulnerability that isn't fixed.
- **New integrations are checked against the real service**, run in a
  container on the cloud machine where it has an image, and each says
  what it was checked against.
- **Protection**: `develop` and `main` can't be force-pushed or deleted,
  and a release tag can't be moved or deleted. After 3.8.0, release tags
  and `main` take pushes only from a deploy key on the maintainer's
  machine.
- **Unraid is a full integration in 3.8.0** (#1133), for the home labs
  that run it rather than TrueNAS. Synology and UGREEN's NAS wait, Unraid
  for now; a virtual Synology can't be run where it would be checked
  without breaching Synology's licence.

On 2026-12-18 the maintainer set out who sees what: three groups, each
with its own **permission set**. Everyone is a signed-out visitor, and
sees the least; Members is anyone signed in, with a little more, and only
what's very safe to share; Admins get everything. Ideally a set can be
given to custom groups too. 3.8.0's integration tiles follow it (#1165,
#1178). On 2026-12-19 the maintainer approved the design for the rest
(#1183): Admins' set is fixed; Everyone's and Members' can be changed, but
only from the safe permissions, so a host, an error message or a
credential never goes to anyone but an admin; a custom group can be given
any set but Admins'; the existing "who" settings become permissions one at
a time, migrated so nothing anyone sees changes; and it's built in the
week of December 28, with a candidate first.

On 2026-12-23 the maintainer agreed that a workflow may move `develop` by
itself (#1279): to a `gate/` branch's commit, once CI has passed on it,
fast-forward only, and only for a branch pushed from our own account. It
then starts CI on `develop`. Until then only a session's own push moved it,
and a session that ended first left its change stranded.

The same day the maintainer moved the pitch from "a home lab's front
door", which a better-known app has started using in nearly the same words,
to the control room that CtrlCenter's name suggests (How it's pitched,
above).
