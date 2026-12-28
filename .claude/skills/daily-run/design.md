# An issue labelled `design`

How something looks: themes, fonts, scenes, layouts. It's built by a subagent
(the Agent tool, in the background, with `isolation: worktree`). Give it the
issue, CLAUDE.md, the skills that apply and DIRECTION.md's "What to protect",
and ask it to build the change, verify it with `npm run look` on the views it
touched, and run the gate.

- **Design-heavy work is built on Fable**: a new theme, scene, layout or font
  set, or a page's look reworked. Such an issue carries the `fable` label:
  add it when you take one that fits, and go by it when the maintainer has
  added or removed it. Use model `fable` and effort `xhigh`, one `fable`
  issue per run.
- **Everything else** (fixes and polish to a look that's already there) is
  built on model `opus`, effort `high`.
- **Fable hands over at about half the usage window** (the maintainer's
  call). A run can't read that meter, so time stands in for it: when the
  Fable subagent has run 45 minutes, or Fable's own limit stops it, stop it
  (TaskStop) and start a subagent on model `opus`, effort `high`, to finish
  the work from its worktree. Say so in the report.
- **Save as it goes.** The 5-hour window is shared by every model: when it's
  spent, the whole run stops. So the subagent commits each verified step in
  its worktree and pushes it to `wip/<issue>`, never `develop`. The next run
  starts a design issue from its `wip/` branch when one exists, and the
  report names any left behind. The Branches workflow deletes it once the
  issue is closed as completed.

Then review it yourself: the diff with the code-review skill, and the
pictures. Fix what's wrong, and land it.
