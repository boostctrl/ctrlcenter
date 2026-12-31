# Homes as each release left them

What the upgrade tests open with today's code. Everything in them is made up:
the people, their passwords, the addresses, and the keys and tokens, which
open nothing.

| Release | Files | Written by |
|---|---|---|
| 2.0, 2.5, 2.10, 2.13 | `config-2.x.yaml` | hand, from what each could hold, for the step to 3.0 (`lib/config-upgrade.test.ts`) |
| 3.0 on | `config-3.x.yaml` and `data-3.x/` | the release itself: its image, run and used by `scripts/release-home.mjs` |

- `config-3.x.yaml` is the config the release saved, with its sample home and
  everything its config could hold in it (#1446, `lib/config-releases.test.ts`).
- `data-3.x/` is the rest of its folder (#1461,
  `lib/data-files-releases.test.ts`). `about.json` in it is the maker's, not
  the release's: when it stopped, the sign-ins and tokens it handed out, the
  outages it showed, and what each browser kept with what it painted from it
  (#1460, `components/prefs/releases.test.ts`).
- `open.ts` opens one, on a copy.

`scripts/upgrade-check.mjs` starts the last release on its own (#1462).

## The next one

A release that changes `lib/schema/` needs its own, and
`scripts/release-checks.mjs` holds a final without it (#1446).

1. Add what's new to `scripts/release-shapes.mjs` (the config) and
   `scripts/release-browser.mjs` (what a browser keeps), under the release.
2. Make it from the release's candidate, or the week's nightly:

   ```bash
   node scripts/release-home.mjs 3.11 --image ghcr.io/boostctrl/ctrlcenter:nightly
   ```

   It takes six minutes, needs Docker and Playwright's Chromium, and keeps
   nothing if the release didn't take all it was given.
3. `npx vitest run releases` runs the tests on every home here.
4. See what the last release drops of it, for someone who goes back:

   ```bash
   node scripts/upgrade-check.mjs --back --to ghcr.io/boostctrl/ctrlcenter:nightly
   ```

   What it names goes in the site's Going back notes, and in
   `scripts/going-back.mjs` with the notes' words for it (#1467).

Don't edit one by hand, or make an old release's again to get a test to pass:
people's files are as that release wrote them.
