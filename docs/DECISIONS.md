# What was decided, and when

The maintainer's decisions as they were made, each with its reasons. **The
runs don't need to read this**: what a decision asks today is written where
it's used, in [DIRECTION.md](DIRECTION.md), [CLAUDE.md](../CLAUDE.md) or a
skill, and that's what holds when the two differ. Look here for why a rule
is the way it is.

A new decision goes in the place it changes first, and then here, under its
date, at the end.

## 2026-12-06

The maintainer settled what the first draft asked:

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

## 2026-12-07

The maintainer asked for real documentation, and gave it to the
developer to build and keep (#856).

## 2026-12-13

After the release timer cut a full 3.7.0 where a candidate
was wanted and eight outside pull requests arrived in one night, the
maintainer settled how the automation works from now on (the review of
that day, #1010 to #1018):

- **Releases**: the release run cuts exactly what the Release column of
  DIRECTION.md's weeks table says, and holds without a line. A candidate
  comes first when going back needs a manual step or the config migrates, or
  when the plan asks. Only the release run cuts the planned release; a
  session cuts one only when the maintainer asks it to there. 3.7.0's candidate went out that day,
  and its final was planned for the same evening, cut by hand.
- **Steering**: everything the runs should know lives in the repository.
  Scheduled prompts are short fixed pointers (docs/RUNS.md), and one-off
  steering goes in DIRECTION.md, never in a prompt or a run's memory notes.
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

## 2026-12-16

As 3.8.0's work began, the maintainer settled three more:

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

## 2026-12-18 and 19

The maintainer set out who sees what: three groups, each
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

## 2026-12-23

The maintainer agreed that a workflow may move `develop` by
itself (#1279): to a `gate/` branch's commit, once CI has passed on it,
fast-forward only, and only for a branch pushed from our own account. It
then starts CI on `develop`. Until then only a session's own push moved it,
and a session that ended first left its change stranded.

The same day the maintainer moved the pitch from "a home lab's front
door", which a better-known app has started using in nearly the same words,
to the control room that CtrlCenter's name suggests (DIRECTION.md, How
it's pitched).

The same day, why no scheduled task is started by GitHub's pull-request
trigger: it starts the run from the pull request's own commit, so an outside
contributor's setup hook, CLAUDE.md, skills and scripts would run with the
maintainer's access to GitHub. Its issue trigger can't tell the runs' own
issues from anyone else's, and no trigger sees a comment, so the schedules
cover what people outside write.

## 2026-12-27

- **The dev process**: a pool for findings (#1275), themes ranked ahead of the
  weeks (#1274), a run that plans each week ahead (#1278), and a security
  review every day (#1280). The themes in Next are in the maintainer's order.
- **A final holds while a security review hasn't read all of it** (#1280). It
  used to go out whether or not the pass finished, and December 19's stopped
  three minutes in.
- **The week of January 4** (#1424), with four things that were the
  maintainer's to decide: a folder of trusted certificates, and a switch to
  skip the check that's off by default (#1411); asking GitHub once a day for a
  newer version, on by default (#1414); secrets from variables and files
  anywhere in the config (#1412); and the last 10 copies of the config kept
  (#1413).
- **The deploy key** for `main` and release tags is set up after 3.10.0
  (#1405).
- **What's written on GitHub doesn't compare us with other dashboards**, so
  that nobody takes the work for a copy of theirs. That was never the goal.

## 2026-12-28

With 3.10.0 ahead of its week, the maintainer asked for a deeper plan, named
where the work should go (integration pages and depth, reading a story in
the app, the home board's cards, security and bugs, the runs' own tooling,
updates that lose nothing, and one feel across the app), and settled it
over a review of each:

- **Three weeks, not four, and smaller ones.** The weeks of December 21 and
  28 had usage to spare and planned 46 and 51 items; a week now plans about
  20, plus the pool's third. **A week that finishes early takes the pool's
  open bugs and stops** rather than pulling the next week's work, as the
  runs share a weekly limit with the maintainer's own sessions. 3.10.0 takes
  no more features from that day.
- **The weeks:** the household's board and reading in the app (January 4,
  first as what visitors see most), integrations in depth (January 11, a
  week of its own), and solid ground (January 18): one feel, safe updates,
  security and the runs' checks. December 27's plan for January 4 was
  spread over them by theme; its four answers (#1411 to #1414) stand.
- **Integration pages within what CtrlCenter won't be:** a page and a day's
  readings for every integration, and a week of readings at an hour each at
  most; still no metrics store, dashboards of graphs to build, or long-term
  storage.
- **Reading in the app:** a tap opens a story in the app when its text is
  there, and each person can choose the site instead. The feed's own full
  text follows the Reading page's permission. The server may fetch an
  article's page when the feed has none: opt-in per card, for members
  unless an admin widens it, only when someone opens the story, pictures
  through the server, under an honest `CtrlCenter` user agent. Fetched
  articles stay with members, so an install open to the internet doesn't
  republish other sites'.
- **Cards held since #822:** a shared to-do list, yes; an embed card, yes,
  set up by admins only with its address allowed by name in the
  content-security policy; release notes, not yet, as they'd reach the
  internet in a new way. Each card's own audience (#1235) is January 4's
  stretch, after a test of who gets what from every route.
- **Updates:** a save keeps the config keys its build doesn't know, so going
  back loses nothing at the next save.
- **The page-weight budget** guards today's size. Making pages lighter is a
  later decision (THEMES.md, Ideas).
- **Try-out follow-ups** are labelled `follow-up`, go into the next week
  planned on their part of the app or are closed with a reason, and the
  scorecard counts what's open: their issues were filed at 2, 4, 9 and 25 a
  week over the four weeks before.
- **THEMES.md's Next**, after these weeks: the next services, every NAS,
  then each card's own audience if January 4 doesn't reach it.

## Where the rules in CLAUDE.md came from

- 2026-12-06: who decides what, approving and merging outside pull requests
  after a thorough review, and the licences rule.
- 2026-12-07: nothing new in a release's last 24 hours, every feature tried
  first, and nothing noticed dropped, after 3.6.0's ambient view (#848);
  fixes that don't wait for the week (#853); no licence exceptions.
- 2026-12-13: the first claim's pull request (#1000), and how much one person
  holds (#1015).
- 2026-12-15: an approved outside pull request that conflicts is landed by a
  merge of ours.
- 2026-12-20: short changelog entries, after 3.8.0's notes ran to 700 lines.
  Rewritten that way, 3.7.1's 1,016 lines were 109.
- 2026-12-23: nobody waits on us past four hours (#1306).
- 2026-12-26: what the candidate shows is needed goes in the final, and the
  review run may start an outside pull request's first CI too.
- 2026-12-28: once the week's milestone is done the runs take the pool's
  bugs alone, and a try-out's follow-ups are labelled and planned with
  their part of the app.

## The weeks that are over

DIRECTION.md's weeks table holds last week, this one and the ones ahead. A
week's line moves here once the release after it is out.

| Week of | Release | What was in it |
| --- | --- | --- |
| Dec 7 | 3.6.0 (out December 6); candidate 3.7.0-rc.1, Sun Dec 13 (out); final 3.7.0, Sun Dec 13, by hand (out) | **Integrations as data, and everything the audits found.** First, the kiosk's ambient view redone (#847), which the maintainer asked for on December 7. The engine (#755) and its first batch (Pi-hole, Beszel, Immich, Lidarr, Readarr, Prowlarr, Transmission, Deluge, Uptime Kuma, Glances, Scrutiny, Speedtest Tracker) with Audiobookshelf. Every open persona-audit finding (#806, and the six on Backlog). Moving in: Flame (#756) and Homepage's Docker hosts (#750). The version in the app (#815), and the open bugs (#748, #749, #754). |
| Dec 14 | final 3.7.1, Tue Dec 15, by hand, from `develop` with `scripts/release.sh 3.7.1` (everything on it since 3.7.0 is a fix; the maintainer's call on December 15, a day ahead of the Wednesday first planned); final 3.8.0, Sun Dec 20 | **First, to Tuesday night: every bug that's ready** (milestone 3.7.1, 85 of them), the ones people see most first, each fix in a commit of its own so 3.7.1 can take it. Left out: good first issues and help wanted, ones someone has claimed or a pull request takes on, and ones needing a design decision (#1055, #1056). What isn't done by then goes back to this week's milestone. **Then, to Sunday: the long tail, and the home dashboard**, as much as the rest of the week holds; what isn't done moves to the next week. Home Assistant and Proxmox as full integrations (#651), and Unraid (#1133, added on December 16); another 15–20 services on the engine, from what home labs run most; a Prometheus `/metrics` reader (Traefik, Caddy, node-exporter); the home dashboard as the household meets it, signed out on a phone, and the pages it opens: a calendar page worth opening even with no events (#839), and pages for media (#840) and the feeds (#841). |

## 2026-12-29

- **Each card's own audience** (#1235): every card says who sees it, Everyone,
  Members or Admins, and stays on Everyone unless it's changed. It only ever
  narrows what permissions already allow, and what a card holds isn't sent to
  someone who can't see it. Groups of people come later. An older version
  would drop the setting, so that release's notes say what going back shows.
- **Members and the Sonarr and Radarr list** (#1487): those who may see the
  calendar's episodes get it, once an admin opens the card to members, as the
  same titles are on the episodes card. For 3.11.0.
- **The deploy key** (#1405): a session of the maintainer's does the settings
  steps too, on January 3 once 3.10.0 is out.

## 2026-12-30

3.10.0-rc.1 went out, and the maintainer found it much smaller than the
releases before it: 13 new features, and under half of 3.9.0's code, from
2.6 days' work. With 102 issues open and a third of them in no week, they
asked for far more in this release:

- **3.10.0 takes a second half** (#1402): all 23 of January 4's issues, 21 of
  the pool's, and the first 7 of integrations in depth. December 28's "no more
  features" and "takes the pool's open bugs and stops" are set aside for this
  week.
- **A second candidate**, on Saturday, January 2, after features lock: a
  Friday or a Saturday was the maintainer's to give, and Saturday leaves the
  most time to build.
- **What waits**: going straight to the sign-in provider (#1423), as it changes
  signing in, and importing from Homarr (#1417).
- **January 4 takes the two weeks after it**, the rest of integrations in depth
  and solid ground, so that 3.11.0 isn't a small one in its turn. January 11
  has no plan yet: the planning run drafts it.
