#!/usr/bin/env bash
# Installs a browser on CI's machine: scripts/install-browser.sh chromium
#
# The system packages it needs come from Ubuntu's mirror on GitHub's own
# network, some 140 MB in half a minute. Some hours that crawls at 200 kB a
# second, or stops partway without failing: it held a pull request for half an
# hour (#1334), and failed four runs in the last three days of December 2026,
# as the second try went back to it. So the first has two minutes, and the next
# goes to Ubuntu's own mirror. What one had fetched whole is kept for the next.
set -euo pipefail

browser=${1:?which browser: chromium, webkit or firefox}
root=$(cd "$(dirname "$0")/.." && pwd)
# The mirrors apt goes by there, first to last.
mirrors=${APT_MIRRORS:-/etc/apt/apt-mirrors.txt}

try() {
  echo "Installing the packages $browser needs from $1, in $2 seconds at most."
  # As root itself, for the limit to stop what it starts.
  if sudo env "PATH=$PATH" timeout --kill-after=15 "$2" \
    node "$root/node_modules/playwright-core/cli.js" install-deps "$browser"; then
    exec node "$root/node_modules/playwright-core/cli.js" install "$browser"
  fi
  echo "They didn't install in time."
  # What a stopped try left half set up.
  sudo dpkg --configure -a || true
}

try "GitHub's mirror" "${FIRST_LIMIT:-120}"
if [ -f "$mirrors" ]; then
  sudo cp "$mirrors" "$mirrors.before"
  printf 'http://archive.ubuntu.com/ubuntu/\tpriority:1\nhttp://security.ubuntu.com/ubuntu/\tpriority:2\n' | sudo tee "$mirrors" > /dev/null
fi
try "Ubuntu's own" 300
[ ! -f "$mirrors.before" ] || sudo mv "$mirrors.before" "$mirrors"
try "GitHub's mirror again" 180
exit 1
