---
name: security-pass
description: The week's security review, started by its own cloud scheduled task on Saturday evenings in New York, after the release cut-off and before Sunday's release, and the daily run's smaller one of what landed since the last. Reviews what the week's release would ship for security, tells the maintainer what it found, and holds the release while a finding that blocks it is open. Use when the prompt asks for the security pass, and at the end of each daily run.
---

# The security pass

Every week's release is reviewed for security before it goes out (agreed
with the maintainer on 2026-12-16). The pass runs on Saturday at 7:37 PM in
New York:
- after the 10:23 cut-off, so what's on `develop` is what ships, fixes
  aside;
- about 15 hours before Sunday's 10:23 release, so the maintainer can
  decide on what it finds and a fix can land.

Each daily run reviews what landed that day (Each day, below; #1280), so
the pass reads in full only what came after the last of them, and then looks
once across the whole release for what spans several days.

**`security-reviewed`** is the branch that says how far the reviews have got:
it points at the last commit on `develop` that has had one, and only ever
moves forward. Move it when a review is finished, whatever it found, and
never past what was read:
`git push origin <commit>:refs/heads/security-reviewed`.
**A final holds while something in it is past that branch** (the maintainer,
2026-12-27), docs and tests aside: `scripts/release.sh` refuses it, so a
pass that didn't finish holds the release unless Sunday's run finishes it.

Nobody is watching, and the run remembers nothing of the last one.
CLAUDE.md is the contract, and anything touching security is the
maintainer's to decide (Who decides, Asks first). So this run finds,
checks and reports. It fixes nothing itself.

## Limits

- The daily-run skill's Limits hold here too: read them.
- **No fixes.** A security change asks first. The fix is made by the
  maintainer's session, or by the Sunday run once the maintainer has
  approved it on its issue.
- **What goes on GitHub.** The repository is public.
  - **A finding in code a release already has** is a vulnerability in
    people's installs. It never goes on GitHub: no issue, comment, commit
    message or tracker report mentions it (SECURITY.md). It goes in the
    push notification and this run's last message only.
  - **A finding only on `develop`**, in no release yet (the nightly
    aside), is filed as an issue, as #1089 was. It gets `security` and
    `needs-maintainer` and goes in the week's milestone. Say plainly what
    it is and where, without a recipe for using it.
- It pushes two things at most: the hold in DIRECTION.md (step 4), and
  `security-reviewed`.

## 1. Set up

As the daily-run skill's step 1: the session's start set up Node, the
whole history and `npm ci`. Then make what no review has read one pending
diff, so the review skills see exactly that:

```sh
R=repos/boostctrl/ctrlcenter
last=$(gh api "$R/releases/latest" --jq .tag_name)        # the last final release
git fetch origin develop "+refs/heads/security-reviewed:refs/remotes/origin/security-reviewed" "refs/tags/$last:refs/tags/$last"
head=$(git rev-parse origin/develop)                      # what this pass reads up to
git log --oneline origin/security-reviewed.."$head"       # what no review has read
git checkout -B security-pass "$head"
git reset --soft origin/security-reviewed                 # that, staged
git diff --cached --stat
```

If `security-reviewed` is behind `$last`, or isn't there, start from `$last`.
If the Security line of a daily report on the tracker names a later commit (its
push was refused), start from that.

The branch is a reading copy: nothing on it is committed or pushed.

## 2. Review

1. The **security-review** skill on that pending diff.
2. The **code-review** skill at `xhigh` on it, asked to look for security
   alone.
3. Then **once across the whole release**, for what no day's review could see
   whole: `git diff --stat "$last" "$head"`, and in it each new route,
   permission, setting, address the app reaches and dependency, read
   together. Go through each surface below for what changed in it this week,
   whether or not the skills named it:
   - **Signing in**: passwords, two-factor, passkeys, OpenID providers,
     a proxy's headers, rate limits, "Confirm it's you".
   - **Sessions and tokens**: cookie flags, what ends a session, API
     tokens and their scopes, cross-site requests on what changes state.
   - **Who sees what**: what a signed-out visitor or a member gets from
     pages and API answers, including status pages, badges, the ambient
     view and an app's address. Admin routes are behind `proxy.ts`, and
     each handler checks again (#248).
   - **Integrations**: credentials stay on the server and never reach the
     browser. Requests to an address someone typed (redirects elsewhere,
     internal addresses) go only where they should. TLS settings hold.
   - **config.yaml and backups**: secrets stay encrypted (#886); what an
     export and an import carry.
   - **Reaching the internet**: anything new the app or a visitor's
     browser contacts, and the content-security policy (DIRECTION.md,
     What it won't be).
   - **The container**: the Dockerfile, the entrypoint, its user and what
     it writes.
   - **Dependencies** added or bumped this week, and what they run at
     install.
4. **Check each finding before it counts.** Read its code path end to
   end, and drop one the code doesn't bear out. Then note:
   - what it is, where (file and line), and who could do what with it;
   - how sure you are;
   - whether a release already has it: the code is the same at `$last`
     (`git show "$last":<file>`).

## 3. Sort

- **Blocking**, at least one of:
  - someone could sign in as someone else, or act as an admin without
    being one;
  - someone could read what they shouldn't: a secret, another member's
    data, or a private app's address as a visitor;
  - someone could reach a host they shouldn't through the app;
  - the release would ship a secret.
- **Not blocking**: hardening, defence in depth, or needs unlikely
  conditions. These go in the pool (CLAUDE.md, Issues).

## 4. Report, and hold if it must

1. **File** each finding that's only on `develop` (Limits).
2. **Hold the release** while a blocking finding that's only on
   `develop` is open: shipping it would put it in people's installs.
   - A blocking finding in code a release already has doesn't hold the
     week's release. Holding wouldn't take it out of the installs that
     have it, and a hold with no issue behind it would tell anyone
     watching that there's one. It goes to the maintainer at once
     (step 3), for a release of fixes alone when they've decided.
   - Leave the reading copy first, as its HEAD isn't `develop` but what the
     reviews had reached:
     `git reset -q --hard && git checkout -B hold origin/develop`.
   - In DIRECTION.md's weeks table, append an entry to this week's
     Release cell, after a semicolon:
     `hold X.Y.Z, Sun <Mon D>, until the maintainer has read the security pass`.
   - Keep the `final` entry: the hold wins over it, and `release.sh`
     won't push the release while it's there (`planned()` in
     `scripts/release-checks.mjs`). The maintainer lifts it by deleting
     the entry.
   - Commit it as `Hold X.Y.Z until the maintainer has read the security
     pass`, saying nothing more, and land it through a `gate/` branch
     (the land skill, step 8). Then see it on
     `develop` (`node scripts/wait-ci.mjs --branch gate/<it>`, then
     `git fetch origin && git log -1 origin/develop`): a hold that hasn't
     landed holds nothing.
3. **Tell the maintainer**: a push notification with the PushNotification
   tool, one line. Name what it found and whether it holds the release,
   for example "Security pass: 2 findings, 1 blocking; 3.8.0 is held".
4. **The tracker**: a comment on the week's tracker issue headed
   `Security pass, <date in New York>`. It gives the issues filed, and
   whether they hold the release. It says nothing of findings in
   released code, not even how many.
5. **The last message**, private to the maintainer, gives everything:
   each finding as step 2 noted it, blocking or not, filed or not, and
   for each what you'd do about it.

6. **Move `security-reviewed`** to `$head`. A pass cut off before this leaves
   it where it was, and the release holds until Sunday's run or the
   maintainer's session has read the rest.

## Each day

The daily run's part, after its last push. It reviews what landed on
`develop` since the last review, the run's own changes and anyone else's,
under the Limits above:

```sh
git fetch origin develop "+refs/heads/security-reviewed:refs/remotes/origin/security-reviewed"
git log --oneline origin/security-reviewed..origin/develop
git diff --stat origin/security-reviewed origin/develop
```

- **Nothing in the app, the workflows, the scripts or the dependencies**
  (docs, tests, a skill's text): read the list, and move the branch. The
  hooks, the settings and any script under `.claude/` or `site/` are scripts.
- **A small change**: read its diff yourself, against each surface step 2
  lists that it touches.
- **A few hundred lines, or anything near signing in, sessions, who sees
  what, an integration's requests, `config.yaml` or the workflows**: the
  security-review skill on it as one pending diff (Set up, above, in a
  worktree), and then the surfaces it touches.

Check each finding as step 2.4 says, sort it as step 3 does, and file or keep
it private by the Limits. Tell the maintainer of a blocking one, and of any in
released code, with a push notification (step 4.3). The run's report says only
how far the review got and which issues it filed. Then move
`security-reviewed` to the commit you read up to. If there's no usage left for
it, leave the branch where it is: the next review takes the rest.

## On Sunday

The Sunday run (daily-run skill, step 5) reads the pass's issues before
anything else. It makes the fixes the maintainer approved on them, each
through the gate. A hold stays until the maintainer deletes it; no run
lifts one.
