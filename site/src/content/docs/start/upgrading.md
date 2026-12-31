---
title: Upgrade CtrlCenter
description: Upgrade CtrlCenter, pick an image tag, go back to an older version, and move from 2.x to 3.0.
---

```bash
docker compose pull
docker compose up -d
```

A new release comes out most Sundays. The [release notes](https://github.com/boostctrl/ctrlcenter/releases) say what changed. To see which version you run, look at the foot of **Admin → Overview**.

Back up the `config` folder first if you'd want to go back. [What's in it](/reference/files/). From 3.10, CtrlCenter also keeps `config.yaml` by itself the first time a new version starts, as the version before left it. That isn't the whole folder, or a copy anywhere else.

## Image tags

| Tag | What you get |
| --- | --- |
| `latest` | The newest release |
| `3.6` | The newest 3.6 release, fixes included |
| `3.6.0` | That release exactly |
| `nightly` | What's coming, built each night it changes. It can break: back up first, and don't run it where you depend on it. |

## Going back

1. Stop it: `docker compose down`.
2. Put back your copy of the `config` folder.
3. Set the older version's tag in `docker-compose.yml`, and start it again.

An older version may not open a newer version's `config.yaml`, which is why you need the copy. Anything you changed since is lost.

If you didn't make one, look in `config/config-copies/`. The newest file ending in `.before-upgrade.yaml` is your `config.yaml` from before the version you have now first started. To go back further than that one, take an earlier file, if it's still there. In step 2, put it in place of `config.yaml`, under the name it has in your folder:

```bash
sudo cp config/config-copies/2026-12-31T18-05-12-345Z.before-upgrade.yaml config/config.yaml
```

If the version you go back to is 3.10 or later, it leaves the settings it doesn't know in `config.yaml` when it saves, and **Admin → Overview** names them. They do nothing there, and work again once you're back on the newer version. For two weeks, the Overview and the log also say that a newer version ran before it, in case you didn't mean to go back. A version older than 3.10 does none of this, and takes those settings out.

From 3.7 to 3.6, some things don't carry back if you keep 3.7's `config.yaml`. 3.7 encrypts two-factor secrets, push checks' tokens and calendars' addresses, and it keeps the inbound webhooks with each Sonarr, Radarr and Seerr. Putting back the copy you made before upgrading brings all of these back as they were. Without one, turn two-factor off before going back. In 3.6, set the webhooks up again and enter each calendar's address again. Push checks get no reports in 3.6, and work again with their old addresses once you're back on 3.7.

From 3.9 to 3.8, a push check with no URL is left out, and **Admin → Overview** says so. Its entry stays in the file, so it's back once you are.

From 3.10 to 3.9, if you keep 3.10's `config.yaml`, everyone sees again what they did before you changed anything under **Permissions**: 3.9 doesn't have them, and takes them out of the file the next time it saves. If you took something away from visitors or members, change who gets those tiles, or turn the page off, before you go back. Who opens the Media page carries over, but not *Choose libraries*: the ones you left out, such as home videos, are on it again, so turn the page off first if they shouldn't be. An app loses the figures on its card and is checked at its URL again, not at its *Address to check*. An integration's list is its tile again, and its *Open* leads to the address CtrlCenter reads. Weeks start on Sunday, apps open in a new tab, and anyone who starts on *My board* starts on the first board they can open. The charts' last day starts again. If you ask search engines not to list your site, 3.9 stops asking.

Some smaller choices are gone too. In 3.9 a *System stats* card shows the CPU, memory and disks. Sizes and durations are bare numbers on an API card. The status page opens on the last day, if you had chosen the last seven. The alerts that are new in 3.10 stop.

3.9 doesn't know the *To-do list*, *Needs a look* and *Home Assistant sensors* cards, nor Gotify, What's Up Docker, Paperless-ngx, FreshRSS, Navidrome and PeaNUT. They're off your boards and pages, and **Admin → Overview** says it can't read them. They stay in the file, and what's on your lists stays beside it, for when you're back.

3.9 doesn't know who a card is for either, but for integrations' tiles and API cards: it shows a card you set to **Members** or **Admins only** to everyone who can open its board, and takes the setting out of the file the next time you change a card. An API card for members is only for admins there. Before you go back, take those cards off the boards other people can open, or put back the copy you made.

## From 2.x to 3.0

There's nothing to do by hand. The first time 3.0 starts, it converts your `config.yaml` and keeps the old one beside it as `config.v2.bak.yaml`. The log and a banner in the admin say what moved.

| In 2.x | In 3.0 |
| --- | --- |
| `settings.layout.sections` | The first board in `boards:`. Scale and spacing stay in `settings.layout`. |
| `settings.notes`, `.countdown`, `.worldClocks`, `.systemStats`, `.calendar`, `.feeds` | One entry each in `widgets:` |
| A bookmark's `category` | `groups:`, which apps and bookmarks name with `group:` |
| `settings.integrations.<service>` | `integrations:`, a list, so you can have two of a kind |
| `settings.alerts.webhookUrl`, `.type`, `.email` | The first entries in `settings.alerts.channels` |

Your comments are kept, apart from those on settings that moved. Your `CTRLCENTER_*` variables keep working.

To go back to 2.x, stop the container, restore the old file, and run the `2.13` image:

```bash
sudo cp config/config.v2.bak.yaml config/config.yaml
```

If the log or the banner named a dated copy (`config.v2.bak.YYYY-MM-DD.yaml`), restore that one instead.
