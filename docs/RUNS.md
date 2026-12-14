# The scheduled runs

Four runs start the developer with nobody at the keyboard. Each is started
with a short, fixed prompt that points at the repository: what a run should
do lives in CLAUDE.md, [DIRECTION.md](DIRECTION.md) and its skill, never in
the prompt or in a run's memory notes (agreed 2026-12-13, #1013). To steer a
run, change those. A one-off goes in DIRECTION.md: its Decided section, or
the weeks table for a release.

| Run | Where | When | Skill |
| --- | --- | --- | --- |
| Triage | Cloud scheduled task, Sonnet | Every 2 hours, at :45 UTC | `triage` |
| Daily run | Cloud scheduled task, Opus | 1:17 in New York, every night (for 3.7.1's week, from December 14; otherwise Sunday, Tuesday, Thursday and Saturday) | `daily-run` |
| Daily review | Cloud scheduled task, Opus | About 3:17 PM in New York, every day | `contributions` |
| Release | The maintainer's machine: a systemd timer, `ctrlcenter-release` | Sundays at 10:23 in New York | `release` ("The release run") |

A prompt here and the one a run is started with should match word for word.
The review skill compares them for the cloud tasks; the maintainer keeps the
release timer's in step.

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

## Release

It cuts exactly what DIRECTION.md's weeks table plans for the day, and
`scripts/release.sh` holds it to that: without a terminal, it pushes no
other release, and none marked `by hand` (#1010).

```text
This is CtrlCenter's release run, on the maintainer's machine. You are the project's primary developer, and nobody is watching. Read CLAUDE.md and docs/DIRECTION.md, then follow the release skill's "The release run" section (.claude/skills/release/SKILL.md). Your last message is the report it describes.
```
