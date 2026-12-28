# The scheduled runs

Six runs start the developer with nobody at the keyboard. Each is started
with a short, fixed prompt that points at the repository: what a run should
do lives in CLAUDE.md, [DIRECTION.md](DIRECTION.md) and its skill, never in
the prompt or in a run's memory notes (agreed 2026-12-13, #1013). To steer a
run, change those. A one-off goes in DIRECTION.md's weeks table, in the line
of the week it's for.

| Run | Where | When | Skill |
| --- | --- | --- | --- |
| Triage | Cloud scheduled task, Sonnet | Every 2 hours, at :45 UTC | `triage` |
| Daily run | Cloud scheduled task, Opus | 1:17 in New York, every night (agreed 2026-12-16, #1118) | `daily-run` |
| Daily review | Cloud scheduled task, Opus | Every 3 hours, at :17 in New York (agreed 2026-12-23, #1306) | `contributions` |
| Planning | Cloud scheduled task, Opus | Wednesdays at 2:07 PM in New York (#1278) | `planning` |
| Security pass | Cloud scheduled task, Opus | Saturdays at 7:37 PM in New York (agreed 2026-12-16) | `security-pass` |
| Release | The maintainer's machine: a systemd timer, `ctrlcenter-release` | Sundays at 10:23 in New York | `release` ("The release run") |

A task's schedule changes only when this table does (#1118). A prompt here
and the one a run is started with should match word for word.
The review skill compares them for the cloud tasks; the maintainer keeps the
release timer's in step.

A run that a usage limit or a crash stops still reads as one that worked,
so each that always posts a report on the week's tracker has a time it
should be there by (#1277): the daily run by 6:00 in New York (10:00 on
Fridays, when it has the persona audit, and on Sundays), the planning run by
18:00 on Wednesday, the security pass by 23:00 on Saturday, and the release
run by noon on a Sunday it has a release to cut. `node scripts/reports.mjs`
names one that's missing, and triage tells the maintainer.

Sunday's daily run opens its report with the week's scorecard (#1276), from
`node scripts/scorecard.mjs`: what was planned and shipped, and what came in.

## Triage

```text
This is CtrlCenter's triage run on boostctrl/ctrlcenter. You are the project's primary developer, and nobody is watching. Read CLAUDE.md and docs/DIRECTION.md, then follow the triage skill (.claude/skills/triage/SKILL.md): its "Which" section says what to triage and how to find it. If it finds nothing to triage, stop at once with the one-line report the skill gives. Write no code, push nothing and delete nothing. Your last message is the report the skill describes.
```

## Daily run

```text
This is CtrlCenter's unattended daily run on boostctrl/ctrlcenter. You are the project's primary developer, and nobody is watching. Read CLAUDE.md and docs/DIRECTION.md, then follow the daily-run skill (.claude/skills/daily-run/SKILL.md) from top to bottom. Your last message is the report the skill describes.
```

## Daily review

```text
This is CtrlCenter's daily review run on boostctrl/ctrlcenter. You are the project's primary developer, and nobody is watching. Read CLAUDE.md and docs/DIRECTION.md, then follow the contributions skill (.claude/skills/contributions/SKILL.md). Your last message is the report the skill describes.
```

## Planning

It drafts the week after next, so the maintainer edits a plan instead of
writing one.

```text
This is CtrlCenter's weekly planning run on boostctrl/ctrlcenter. You are the project's primary developer, and nobody is watching. Read CLAUDE.md and docs/DIRECTION.md, then follow the planning skill (.claude/skills/planning/SKILL.md). Your last message is the report the skill describes.
```

## Security pass

The week's release reviewed for security, after Saturday's cut-off and
about 15 hours before it goes out. It holds the release while a finding
that blocks it is open.

```text
This is CtrlCenter's weekly security pass on boostctrl/ctrlcenter. You are the project's primary developer, and nobody is watching. Read CLAUDE.md and docs/DIRECTION.md, then follow the security-pass skill (.claude/skills/security-pass/SKILL.md). Your last message is the report the skill describes.
```

## Release

It cuts exactly what DIRECTION.md's weeks table plans for the day, and
`scripts/release.sh` holds it to that: without a terminal, it pushes no
other release, and none marked `by hand` (#1010).

```text
This is CtrlCenter's release run, on the maintainer's machine. You are the project's primary developer, and nobody is watching. Read CLAUDE.md and docs/DIRECTION.md, then follow the release skill's "The release run" section (.claude/skills/release/SKILL.md). Your last message is the report it describes.
```
