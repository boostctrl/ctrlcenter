#!/usr/bin/env bash
# Cut a release in one command.
#
#   scripts/release.sh X.Y.Z [--dry-run] [--no-push] [--gate] [--at <when>]
#
# From `develop`, this finalizes the CHANGELOG (Unreleased -> [X.Y.Z] - date,
# with refreshed compare links), bumps package.json + package-lock.json in
# lockstep, commits "Release X.Y.Z", fast-forwards `main`, tags vX.Y.Z on that
# exact commit, and pushes develop + main + the tag, all or none (--atomic).
# The tag push triggers the Release workflow (re-test, multi-arch image,
# GitHub release).
#
# A final takes in its candidates (#1010): their changelog sections fold back
# into its own, for someone coming from the last final release
# (scripts/changelog.mjs), and, when going back needs a step, the config
# migrates or the plan asks for one, a candidate must have gone out first.
#
# Without a terminal, as the release run on the maintainer's machine has it,
# it pushes only the release DIRECTION.md's weeks table plans for today
# (#1010): not a hold, and not one marked by hand. At a terminal, the push
# asks first.
#
# The quality gate runs locally only when it has to (#689): if CI already
# passed on the develop commit being released, that run stands in for it.
# The release commit changes only the changelog and the version, and the
# Release workflow runs the whole gate again before it publishes anything.
#
# Unless it's a release candidate, every new or changed feature in it must have
# been tried, and have landed over 24 hours before (#848, release-checks.mjs).
# The plan lists the issues closed since the last release that the changelog
# doesn't name (#810).
#
#   --dry-run   validate everything and print the plan; change nothing
#   --no-push   do everything locally but stop before pushing
#   --gate      run the local quality gate even when CI already passed
#   --at <when> with --dry-run: check the plan and the features as of a release
#               cut then
#
# For a fix that can't wait for that: scripts/release-fixes.mjs (#853).
set -euo pipefail

REPO_URL="https://github.com/boostctrl/ctrlcenter"

die() { echo "✋ $*" >&2; exit 1; }

version="" dry_run=0 no_push=0 force_gate=0 at="" want_at=0
for arg in "$@"; do
  if [ "$want_at" = 1 ]; then at="$arg" want_at=0; continue; fi
  case "$arg" in
    --at) want_at=1 ;;
    --dry-run) dry_run=1 ;;
    --no-push) no_push=1 ;;
    --gate) force_gate=1 ;;
    -h|--help) sed -n '2,39p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) die "Unknown flag: $arg" ;;
    *) [ -z "$version" ] || die "Unexpected argument: $arg"; version="$arg" ;;
  esac
done

[ -n "$version" ] || die "Usage: scripts/release.sh X.Y.Z [--dry-run] [--no-push] [--gate] [--at <when>]"
[ "$want_at" = 0 ] || die "--at needs a time, such as 2026-12-13T10:23-05:00."
# Only a plan can be checked ahead of time: a release goes out now.
[ -z "$at" ] || [ "$dry_run" = 1 ] || die "--at goes with --dry-run."
echo "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$' \
  || die "'$version' is not a semver version (expected X.Y.Z, no leading v)."
tag="v$version"

cd "$(git rev-parse --show-toplevel)"

# --- Preconditions ----------------------------------------------------------

branch=$(git symbolic-ref --short HEAD)
[ "$branch" = "develop" ] || die "Releases are cut from 'develop' (on '$branch')."

[ -z "$(git status --porcelain)" ] || die "Working tree is not clean."

git fetch origin --quiet
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/develop)" ] \
  || die "'develop' is not in sync with origin/develop — pull/push first."

! git rev-parse -q --verify "refs/tags/$tag" >/dev/null || die "Tag $tag already exists."

current=$(node -p "require('./package.json').version")
[ "$version" != "$current" ] || die "package.json is already at $version."

# main must be an ancestor of develop or the fast-forward will fail later.
git merge-base --is-ancestor main HEAD \
  || die "'main' has commits not on 'develop' — reconcile before releasing."

# --- A final takes in its candidates (#1010) ---------------------------------
# What's released is the changelog with their sections folded back into
# Unreleased, as 7afc417c and ba33544e did by hand: the plan shows it, and
# the release commits it.
changelog_next=$(mktemp "${TMPDIR:-/tmp}/changelog.XXXXXX")
trap 'rm -f "$changelog_next"' EXIT
candidates=""
if [[ $version == *-* ]]; then
  cat CHANGELOG.md > "$changelog_next"
else
  candidates=$(awk -v v="## [$version-" 'index($0, v) == 1 { sub(/^## \[/, ""); sub(/\].*/, ""); printf "%s ", $0 }' CHANGELOG.md)
  node scripts/changelog.mjs fold "$version" > "$changelog_next" \
    || die "Couldn't fold its candidates' sections into $version's: see above."
fi

unreleased=$(awk '/^## \[Unreleased\]/{flag=1;next} flag && /^## /{exit} flag{print}' "$changelog_next")
# A shell pattern, not `echo | grep -q`: under pipefail, grep -q exiting at its
# first match breaks the pipe under an echo still writing notes longer than the
# pipe buffer (16 KiB on macOS), and the check failed with notes to release (#415).
[[ $unreleased == *[![:space:]]* ]] \
  || die "CHANGELOG.md has no entries under [Unreleased] — nothing to release."

prev=$(sed -n 's#^\[Unreleased\]: .*/compare/v\(.*\)\.\.\.HEAD$#\1#p' "$changelog_next")
[ -n "$prev" ] || die "Couldn't parse the [Unreleased] compare link in CHANGELOG.md."

today=$(date +%Y-%m-%d)

# --- Has CI already passed on this commit? -----------------------------------
# develop is in sync with origin (checked above), so the push of HEAD started
# a CI run, or, when Dependabot's group merged itself, the run its workflow
# started by hand (#812). Asked of CI's own runs: the first twenty of every
# workflow on develop's tip can all be the Assign workflow's, which issue
# comments start there, and CI's run wasn't among them. The latest attempt decides; anything but a finished, green run
# (still running, failed, no gh, no network) means the gate runs here.
sha=$(git rev-parse HEAD)
ci_state="unknown (gh not installed)"
if command -v gh >/dev/null 2>&1; then
  ci_state=$(gh api "repos/${REPO_URL#https://github.com/}/actions/workflows/ci.yml/runs?head_sha=$sha&branch=develop&per_page=20" \
    --jq '[.workflow_runs[] | select(.path == ".github/workflows/ci.yml" and (.event == "push" or .event == "workflow_dispatch"))][0] | if . == null then "not found" else "\(.status) \(.conclusion // "") \(.html_url)" end' \
    2>/dev/null) || ci_state="unknown (couldn't ask GitHub)"
fi
run_gate=1
if [ "$force_gate" = 1 ]; then
  gate_plan="run locally (--gate)"
elif [[ $ci_state == "completed success "* ]]; then
  run_gate=0
  gate_plan="skipped: CI passed on ${sha:0:7} (${ci_state#completed success })"
else
  gate_plan="run locally: CI on ${sha:0:7} is ${ci_state:-not found}"
fi

# --- What the plan says (#1010) ----------------------------------------------
# Nobody at a terminal is the release run: it pushes only what DIRECTION.md
# plans for today, and refuses anything else before it changes anything. The
# dry run says so, and goes on.
planned=1
plan=$(node scripts/release-checks.mjs --plan "$version" ${at:+--at "$at"}) || planned=0
plan=${plan:-DIRECTION.md's plan couldn't be read.}
unplanned=""
if [ "$planned" = 0 ] && [ ! -t 0 ] && [ "$no_push" = 0 ]; then
  unplanned="Without a terminal it pushes only what DIRECTION.md plans for today (#1010). From a terminal, the push asks first; --no-push stops before it."
  [ "$dry_run" = 1 ] || die "$plan $unplanned"
fi

echo "Release plan:"
echo "  $current -> $version (tag $tag, previous release v$prev)"
echo "  CHANGELOG [Unreleased] -> [$version] - $today:"
[ -z "$candidates" ] || echo "  (with its candidates' sections folded into it: ${candidates% })"
echo "$unreleased" | sed 's/^/  | /'
echo "  Quality gate: $gate_plan"
echo "  Then: commit 'Release $version' on develop, ff main, tag, push (all or none)."
echo "  $plan"
[ -z "$unplanned" ] || echo "  ✋ So it won't push this. $unplanned"
# What the notes might have missed (#810): it says, and never stops a release.
node scripts/release-checks.mjs --closed | sed 's/^/  /' || true

# --- Its candidate, and have its features been tried and had a day? ---------
# A final whose candidate had to go out first (#1010), that a security review
# hasn't read whole (#1280), and its features (#848). A candidate is how they
# get tried.
if [[ $version != *-* ]]; then
  node scripts/release-checks.mjs "$version" ${at:+--at "$at"} \
    || die "Not ready to release: see what's marked ✋ above."
fi

if [ "$dry_run" = 1 ]; then
  echo "Dry run — no changes made."
  exit 0
fi

# --- Quality gate (same as CI) ----------------------------------------------
# The full gate from CLAUDE.md, unless CI already ran it on this commit (see
# above). The smoke run needs a Chromium for playwright-core:
# `npx playwright-core install chromium`, or CHROMIUM_PATH.

if [ "$run_gate" = 1 ]; then
  npm run lint
  npm run typecheck
  npm test
  npm run build
  npm run smoke
else
  echo "Quality gate: $gate_plan"
fi

# --- Finalize the changelog and bump versions -------------------------------

# POSIX awk into a temp file rather than `sed -i`, whose syntax differs between
# GNU and BSD (macOS) sed, as does a newline in a replacement (#415). Copied
# back with cat so CHANGELOG.md keeps its own mode.
# From the changelog with its candidates folded in (above).
changelog_tmp=$(mktemp "${TMPDIR:-/tmp}/changelog.XXXXXX")
awk -v version="$version" -v today="$today" -v tag="$tag" -v prev="$prev" -v url="$REPO_URL" '
  $0 == "## [Unreleased]" { print; print ""; print "## [" version "] - " today; next }
  /^\[Unreleased\]: / {
    print "[Unreleased]: " url "/compare/" tag "...HEAD"
    print "[" version "]: " url "/compare/v" prev "..." tag
    next
  }
  { print }
' "$changelog_next" > "$changelog_tmp"
cat "$changelog_tmp" > CHANGELOG.md
rm -f "$changelog_tmp"

# npm version bumps package.json and package-lock.json together, so the two
# can't drift the way they did in 1.3.0.
npm version --no-git-tag-version "$version" >/dev/null

git add CHANGELOG.md package.json package-lock.json
git commit -m "Release $version"

# --- Fast-forward main and tag the release commit ---------------------------

git checkout main
git merge --ff-only develop
git tag "$tag"
git checkout develop

# All or none: a tag without its branches, or main without its tag, would
# leave a release half out.
if [ "$no_push" = 1 ]; then
  echo "Done locally (--no-push). To publish:  git push --atomic origin develop main $tag"
  exit 0
fi

if [ -t 0 ]; then
  printf "Push develop, main and %s to origin (this publishes the release)? [y/N] " "$tag"
  read -r answer
  case "$answer" in y|Y|yes|YES) ;; *) \
    echo "Not pushed. To publish:  git push --atomic origin develop main $tag"; exit 0 ;; esac
fi

git push --atomic origin develop main "$tag"
echo "✅ $tag pushed — the Release workflow takes it from here:"
echo "   $REPO_URL/actions"
