---
name: new-integration
description: Add or change an integration (a service CtrlCenter reads, full or lighter) and check it against the real service. Use when adding a service, changing what one reads, or when the weekly Services workflow says a service has moved something in a new version.
---

# Add an integration

A lighter integration is a definition in `lib/services/catalog/`, and a full
one a reader of its own described in `lib/services/ids.ts`. Its page on the
site is made from these ([site/README.md](../../../site/README.md)), and so is
a lighter one's page in CtrlCenter (`components/monitor/detail/LiteDetail.tsx`):
its figures, its health rules in words and a day of each reading. Give each
health rule a `well`, the sentence it reads when all's well, unless its `says`
is a count that reads right at 0; and say which ones it found, by `names` where
the card's own answer has them, or by `which` where only another request does,
which the page alone then makes. What a figure counts that's routine goes in
`noted`, and what it watches by name (a monitor, an endpoint), with how each is,
in `listed`.

**Every one is checked against its real service**, so a misreading of its
documentation can't hide in both its definition and its sample data. Its
page says what it was checked against, or that it hasn't been.

*Connect a service* finds it by its name and by the words of its group,
tagline and intro (`lib/services/find.ts`). Try what somebody would type who
doesn't know its name; a word they'd plainly use that finds nothing goes in
`ALSO` there.

## A service that runs in a container

1. Start Docker. In the cloud it's installed but not running:
   `nohup dockerd > /tmp/dockerd.log 2>&1 &`.
2. Give it a recipe in `scripts/real-service.mjs`: its image (from GitHub's
   registry where it has one, linuxserver's `ghcr.io/linuxserver/<name>`
   among them, as Docker Hub and `lscr.io` limit pulls), its port, and the
   first-run setup that gives the key or sign-in its definition asks for.
3. Build the definition against it
   (`node scripts/real-service.mjs <id> --keep` leaves it running), and make
   its sample data in `scripts/fake-services.mjs` answer as the real one did.
4. Record it: `node scripts/real-service.mjs <id> --record`. `npm test` reads
   the recording back (a full one's too, like Home Assistant's in
   `lib/services/checked/homeassistant.json`), and the Services workflow
   repeats the check every week against the latest image.

## One that can't

- **Unraid and Proxmox VE** are checked against their published API schemas,
  weekly in the same workflow, and by hand after any change to
  `lib/services/unraid-queries.ts` (`node scripts/check-unraid-schema.mjs`)
  or `lib/services/proxmox-paths.ts`
  (`node scripts/check-proxmox-schema.mjs`).
- **Synology and UGREEN's NAS** wait: a virtual Synology can't be run to
  check against without breaching Synology's licence.
- **Any other** goes in `UNCHECKED` in `scripts/real-service.mjs`, with why,
  and its page says it hasn't been checked. A recipe elsewhere is the better
  answer when there's one.

## When the weekly check fails

The service has moved something in a new version, or its image changed. Run
`node scripts/real-service.mjs <id>` to see what, then fix the definition or
file it.
