---
title: Move from another dashboard
description: Bring your apps, checks and alerts into CtrlCenter from Homepage, Dashy, Homer, Heimdall, Flame, Uptime Kuma or your browser.
---

CtrlCenter reads other dashboards' own files. Nothing you already have is replaced, and you choose what comes in.

1. Get the file, from the table below.
2. In CtrlCenter, open **Admin → Backup** and find **Bring in from another dashboard**. (During the first setup, press **Finish setup and open the importer** in the apps step.)
3. Choose the files, or paste one, and press **Read**.
4. Untick anything you don't want, and press **Add**.

**Coming from two at once**, such as Homepage and Uptime Kuma? Choose both files together. An app that's in both comes in once, with Uptime Kuma's check on it. One you open through a proxy, and Uptime Kuma checks at the machine, keeps both addresses. Read one after the other, Uptime Kuma's checks go on the apps you already have: ticked for one that isn't checked yet, and yours to tick for one checked another way.

| Coming from | The file | What comes in |
| --- | --- | --- |
| **Homepage** | `services.yaml`, `bookmarks.yaml`, `docker.yaml` | Apps and their groups, bookmarks, checks, and the integrations CtrlCenter has too, with their keys. With more than one group, it offers to lay the home page out as Homepage had it, an Applications card per group. `widgets.yaml` is read, but its information widgets have nothing to become: add CtrlCenter's own cards. |
| **Dashy** | `conf.yml` | Apps by section, with their checks |
| **Homer** | `config.yml` | Apps, the top links as bookmarks, and some integrations |
| **Heimdall** | `HeimdallExport.json`, from its settings | Apps, grouped by their first tag |
| **Flame** | `db.sqlite` from its `data` folder, or a zip of the whole folder | Apps in Flame's order, in a group called Apps, with a card for them on the home page if you like, and bookmarks grouped by category. The zip brings the icons you uploaded to Flame too. An icon CtrlCenter doesn't know by the app's name stays the one Flame had. |
| **Uptime Kuma** | The JSON from **Settings → Backup** | Checks, and the notifications CtrlCenter can send too |
| **A browser** | The HTML file its bookmarks export to | Bookmarks, by folder |

## After importing

- **Check who sees them.** Imported apps are only for people who sign in. To show them to everyone, press **Select** in **Admin → Apps**, tick them, and use **Who sees them**.
- **Groups the home page doesn't show.** If your home page has a card per group and none for every group, the apps in a new group aren't on it yet. The note after **Add** names those groups: give them an Applications card in **Admin → Boards & widgets**.
- **Flame's public items.** Flame showed most things to everyone; here they come in for members, like every import, unless you tick **Show them to everyone** in the preview.
- **Homepage's variables.** A key written `{{HOMEPAGE_VAR_NAME}}` comes in as `${HOMEPAGE_VAR_NAME}`. Give CtrlCenter's container the same variable, in the `environment:` list of its Compose file (in `.env` alone, it isn't passed on).
- **Uptime Kuma's checks** come in without a tile on the dashboard. Turn on **On boards** for any you want there.
- **Uptime Kuma's push monitors** get new addresses to call. The note after **Add** shows each one: copy it, and have the job call that in place of Uptime Kuma's. A job that reports a failure with `status=down` still can.

[Every detail of what comes in](/guide/backup/#bringing-in-another-dashboard).
