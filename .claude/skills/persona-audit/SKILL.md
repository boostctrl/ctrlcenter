---
name: persona-audit
description: Use CtrlCenter the way a particular kind of person would and report where they got stuck. Use when asked for a persona audit, a user-side walkthrough, or to "try it as a new user / member / admin", and on each release candidate. Agents play seven personas against a real build, a second pass verifies every finding against the code and the issue history, and the output is filed issues and a tracker.
---

# Persona audit

Agents use the production build as specific people would, from what those
people know (the documentation and the in-app Help, not the source), and report
where they got stuck. The quality gate proves the code does what it says;
this finds where what it says isn't what a person needs. The first run, a
cold install on 2026-12-05, found #681 to #687.

The plan and its review live in #692.

- **Audits start after 3.5.0 ships** (decided 2026-12-05: that release is
  already large). Don't run one on a 3.5.0 release candidate.
- **Verified findings are filed directly.** The maintainer decided this on
  2026-12-06 in #692's review, after two full runs had shown what the audits
  find. The developer running the audit decides what to file, where it goes,
  and what a deliberate behaviour should become.

## The personas

Each card in `personas/` gives who they are, what they know, their goal,
what done looks like, a time budget, and what to watch.

| Card | Person | Instance | Device |
| --- | --- | --- | --- |
| `installer.md` | First-time installer | `fresh` | desktop, then phone |
| `phone-member.md` | A member on a phone | `populated` | phone |
| `migrator.md` | Moving from Homepage and Uptime Kuma | `fresh` | desktop |
| `keyboard.md` | Keyboard only | `populated` | laptop |
| `admin.md` | The household's admin | `populated` | desktop |
| `media-stack.md` | Heavy Plex, Jellyfin and *arr user | `populated` | desktop, then phone |
| `household.md` | The household, never signed in (#819) | `populated` | phone; and a wall tablet, `household-tablet` |

Before each weekly release, run the personas whose path the week's changes
cross, on the build being released, and say which you picked and why:
Friday's daily run does it (#1281). Run all seven on a release candidate, and at least once
every four weeks whatever the changes: in each of the first two runs, every
persona found things no other did.

The personas' goals are fixed, so an audit doesn't cover a new feature unless
a card happens to cross it: the try-out skill does that (#848).

## Steps

1. **Build** the code under audit: `npm run build`, and the documentation's
   generated pages: `(cd site && npm ci && npm run generate)`.

2. **Start the instances** each persona needs, in one command (#813), one
   directory per run in the scratchpad:

   ```bash
   RUN="$SCRATCH/persona-audit/$(date +%Y-%m-%d)"
   node .claude/skills/persona-audit/instances.mjs start "$RUN"
   ```

   It starts the nine a full run needs (two fresh for the installer, one
   fresh for the migrator, six populated) in the background, waits until
   each is healthy (a few seconds), and writes `$RUN/instances.json`: each
   one's address, accounts and process group, by persona run. The runs
   are named for the cards: `installer`,
   `installer-phone` (the installer's phone run), `migrator`,
   `phone-member`, `keyboard`, `admin`, `media-stack`, `household` and
   `household-tablet`. Name some to
   start only those (`… start "$RUN" admin media-stack`). Another start in
   the same `$RUN` adds to its manifest, and refuses a run that's still
   going: stop that one first (`… stop "$RUN" admin`). If one exits or
   isn't healthy in 3 minutes, or the command is interrupted, it stops all
   it started and shows the end of that run's log (`$RUN/<name>.log`).
   Each instance's own `instance.json` (address, accounts, fixture files,
   the site's time zone) is in `$RUN/<name>/`; `start.mjs fresh|populated
   <dir>` still starts one by hand. `fresh` is a new install, waiting at the
   setup. `populated` is a home lab in use (`populated.mjs`): the README
   screenshots' configuration, every kind of widget, every integration
   answering from the sample services (two Sonarrs among them), an app that
   is always down, and a member account.

   **One instance per persona run**, all started at once (they share the
   build safely): a persona changes what the next one would find (a key
   rotated, a theme saved, a setup finished). The installer's phone run
   needs a `fresh` of its own, since the desktop run finishes the setup.

3. **Run each persona as its own subagent**, in parallel, with the prompt
   below. Each needs `CHROMIUM_PATH` if Playwright's Chromium isn't
   installed (in cloud sessions, `/opt/pw-browsers/chromium`).

4. **Verify** every finding yourself, or with one subagent that has the
   source (see Verification). Only verified findings become drafts.

5. **Write the drafts and file them** (see Filing).

6. **Stop the instances**: `node .claude/skills/persona-audit/instances.mjs stop "$RUN"`
   (or name some). It stops each only once it has checked it's still the
   instance started there, and keeps in the manifest any it couldn't stop.

## The persona prompt

Give each subagent its card in full, and this:

> You are the person on this card, using CtrlCenter at `<base>` (details in
> `<instance.json>`). Stay in character: you know only what the card says,
> the README (`README.md`), the documentation (the Markdown pages in
> `site/src/content/docs/`), and what the app itself shows you, its Help pages
> included. **Don't read any other file in the repository.**
>
> Drive the app by writing short Playwright scripts, one step each, with
> `.claude/skills/persona-audit/browse.mjs` (its header shows how). Use
> `PERSONA_INSTANCE=<instance.json>` and your card's persona name and
> device. Find things the way a person does: by the words and roles on the
> screen (`getByRole`, `getByLabel`, `getByText`), never CSS selectors,
> test ids or URLs you weren't shown. If you can't reach something that
> way, that's a finding, not a reason to dig. After each step, `look`, and
> open the screenshot when the layout matters.
>
> Work toward each goal in order, within the budget. Give up on a step a
> person would give up on, and move on.
>
> Don't fix anything, don't file anything. Report, for each goal: done or
> abandoned, roughly how long it took and how many actions. Then each
> finding: what you tried, what happened, what you expected, the
> screenshot, and how bad it was for you: **blocked** (couldn't do it),
> **slowed** (got there the long way), **confused** (unsure it worked), or
> **cosmetic**. List anything about the harness itself separately. Return
> the report as your final answer; don't write it to a file.

Subagents can't write report files, so save each returned report to
`$RUN/<persona>/report.md` yourself before verifying.

## Verification

A persona sees symptoms and can be wrong. For each finding, with the source:

- **Reproduce it** in the same instance. A persona's own scripting mistake
  isn't a finding; a control that only a selector could reach is.
- **Find the cause**: the file and line, or the config default behind it.
- **Check it was meant**: search the changelog and the issue that built the
  feature. Behaviour an issue chose on purpose isn't a bug. Decide what it
  should become, weighing that issue's reasons, then file the decision as
  an enhancement or drop the finding with a reason. #681 was checked against
  #304 this way, and the rc.1 audit's questions became #803 to #805.
- **Search issues**, open and closed. A match open: add to the draft that
  it confirms that issue. A match closed: draft reopening it.
- **Merge** findings two personas hit, and keep both personas in the draft:
  which people it reaches is part of how much it matters.
- **Know the harness's own differences.** The instances run `server.js`
  directly, not the Docker image, so the Security checklist's proxy row
  reads "Can't tell … only when run from the Docker image" where a Docker
  install sees it red. The sample services answer with fixed data (a
  constant transfer speed, a fixed Seerr count): numbers that disagree
  only because of that aren't findings.

## Filing

Write `$RUN/drafts.md` first, as the run's record. It holds:

1. **The run**: date, the commit audited, the personas run, and a table of
   persona by goal (done or abandoned, time, actions).
2. **One draft per verified finding**, ready to file as written: title,
   label (`bug`, `enhancement`, …, as CLAUDE.md asks), a proposed
   milestone, a body (what happens, exactly what's expected, numbers
   included, the cause with
   `file:line`, which personas hit it and how badly), the
   duplicate search and its result, and the screenshot paths.
3. **Dropped**: what the personas reported that didn't survive
   verification, one line each with why. This is how the personas improve.

Order the drafts by how badly they hit people (blocked first), and group
them by theme (setup, phone, keyboard, …).

Then file every draft as CLAUDE.md asks, adding the `persona-audit` label
so later reviews can count what audits find.
- What blocks a person, and what's about a feature this release adds, go on
  its milestone, and what blocks a person is fixed before it ships.
- The rest goes in the pool, with its `reach:` label (CLAUDE.md, Issues):
  which personas hit it is most of the answer.
- A small, self-contained finding that suits a newcomer goes to Backlog
  with `later: good first issue`, never `good first issue` itself: triage
  turns it into one a day later, never on a release day, so it isn't
  taken before anyone has read it (#1015).
- A full run also gets one tracker issue in the style of #806: the themes,
  with each finding a line under its theme beside its issue, so a release
  can be planned around it.
- When a new issue takes over a line in an earlier tracker, tick that line.
- Never put a screenshot path (they are local to the run) or a link to a
  claude.ai artifact in an issue.

## What the first run taught (2026-12-05)

- Six personas, about 15 minutes each in parallel, gave about 80 raw
  findings. Verifying them is the long part: split it, as the first run
  did, into the bugs that might need a patch release (yourself, with a
  reproduction in the browser) and the rest (one subagent with the source,
  given every finding as an ID'd list).
- Common false findings: a tap target measured by its drawn size when an
  invisible ring makes it 44px; text "lost" because a script typed before
  the page had loaded; anything the sample services don't implement
  (actions, key rotation, outbound alerts).

## Housekeeping

- A finding about a persona card, the harness or `browse.mjs` (a step it
  can't express, a starting state that's missing) is fixed here, in this
  skill, not filed.
- When the app changes what a persona's goals rely on (a page renamed, a
  feature added), update the card in the same change.
