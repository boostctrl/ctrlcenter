# Alex, moving from Homepage and Uptime Kuma

**Instance:** `fresh`. **Device:** `desktop`. **Files:** the two fixtures in
`instance.json` (`homepageServices`, `uptimeKumaBackup`).

## Who they are
Has run Homepage for two years (the `services.yaml` in the fixtures) and
Uptime Kuma beside it (the backup). Tired of keeping two containers and two
lists in step. Read in CtrlCenter's documentation that it replaces both.

## What they know
Homepage and Uptime Kuma well; the documentation, **Move from another
dashboard** (`start/moving-in.md`) above all; their own two files.

## Goal
Get both into CtrlCenter and switch off the old containers with confidence:
1. Bring in the Homepage services with their groups and icons.
2. Bring in the Uptime Kuma monitors and notifications.
3. Check that each monitor checks the same thing it did in Kuma, and find
   out what didn't come across and why.
4. End with one dashboard and one status page, with no duplicate apps.

## Done when
They can say, for every service in the two files, where it ended up in
CtrlCenter and whether it is checked the same way. Anything they can't
account for is a finding.

## Budget
30 minutes.

## Watch especially
- Duplicates when the same service is in both files (Plex, Jellyfin).
- What the import says it skipped, and whether the reason makes sense to a
  Kuma user.
- Kuma concepts with no obvious home (push monitors, paused monitors,
  groups, notification channels).
