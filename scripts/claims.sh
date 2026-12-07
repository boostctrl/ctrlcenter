#!/usr/bin/env bash
# Claims that go quiet (CLAUDE.md, Outside contributors). An issue claimed
# with /assign (#811) gets a check-in after 7 days with no open pull request
# of the claimer's that refers to it and no comment from them on it, and is
# freed 7 days after the check-in if they still haven't answered. Anything
# they post starts the clock again. The maintainer's account, which the
# developer's runs use, is never timed.
#
# Run each day by .github/workflows/claims.yml. Locally:
#   GH_REPO=boostctrl/ctrlcenter DRY_RUN=1 scripts/claims.sh
# DRY_RUN=1 says what it would do and does nothing; NOW (seconds since the
# epoch) pretends it's another moment.
set -euo pipefail
: "${GH_REPO:?set GH_REPO to owner/repo}"
NOW=${NOW:-$(date -u +%s)}
OWNER=${OWNER:-boostctrl}
DAY=86400
MARK='<!-- claim-check-in -->'

ts() { date -u -d "$1" +%s; }
act() {
  if [ "${DRY_RUN:-}" = 1 ]; then echo "  (dry run: nothing done)"; else "$@" > /dev/null; fi
}

gh issue list --state open --limit 500 --json number,assignees \
  --jq ".[] | .number as \$n | .assignees[] | select(.login != \"$OWNER\") | \"\(\$n) \(.login)\"" |
while read -r issue who; do
  timeline=$(gh api --paginate "repos/$GH_REPO/issues/$issue/timeline?per_page=100" | jq -s 'add // []')
  q() { jq -r --arg who "$who" --arg mark "$MARK" "$1" <<< "$timeline"; }

  taken=$(q '[.[] | select(.event == "assigned" and .assignee.login == $who) | .created_at] | last // empty')
  if [ -z "$taken" ]; then echo "#$issue ($who): no assignment in its history; left alone"; continue; fi

  prs=$(q '[.[] | select(.event == "cross-referenced" and .source.issue.pull_request != null
          and .source.issue.user.login == $who and .source.issue.state == "open")] | length')
  if [ "$prs" -gt 0 ]; then echo "#$issue ($who): has an open pull request"; continue; fi

  # Their last sign of life: the claim itself, or their latest comment.
  active=$(ts "$taken")
  spoke=$(q '[.[] | select(.event == "commented" and (.user.login // .actor.login) == $who) | .created_at] | last // empty')
  if [ -n "$spoke" ] && [ "$(ts "$spoke")" -gt "$active" ]; then active=$(ts "$spoke"); fi
  checked=$(q '[.[] | select(.event == "commented" and ((.body // "") | contains($mark))) | .created_at] | last // empty')
  checked_at=0
  if [ -n "$checked" ]; then checked_at=$(ts "$checked"); fi
  quiet=$(( (NOW - active) / DAY ))

  if [ "$checked_at" -gt "$active" ]; then
    asked=$(( (NOW - checked_at) / DAY ))
    if [ "$asked" -ge 7 ]; then
      echo "#$issue ($who): freeing it, quiet for $quiet days and asked $asked days ago"
      act gh issue edit "$issue" --remove-assignee "$who"
      act gh issue comment "$issue" --body "@$who, this one has been quiet for two weeks, so it's free for someone else now. Thank you for taking it on! If you get back to it, comment \`/assign\` and it's yours again."
    else
      echo "#$issue ($who): asked $asked days ago; waiting for an answer"
    fi
  elif [ "$quiet" -ge 7 ]; then
    echo "#$issue ($who): checking in, quiet for $quiet days"
    act gh issue comment "$issue" --body "@$who, checking in: it's been a week without a pull request or a word here. Are you still on it? Any reply keeps it yours, and there's no rush. If we don't hear back within another week, it'll be freed for someone else, and you can always \`/assign\` it again.

$MARK"
  else
    echo "#$issue ($who): claimed, quiet for $quiet days"
  fi
done
