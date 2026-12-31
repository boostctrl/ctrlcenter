---
title: Files and backups
description: What CtrlCenter keeps in its config folder, and two ways to back it up.
---

Everything CtrlCenter stores is in one folder: the one mounted at `/config`, which is `./config` in the example Compose file.

## Back it up

**Copy the whole folder.** This is the complete backup, unless `CONFIG_KEY` or `SESSION_SECRET` is set in the container's environment: keep those with it, because without the same `CONFIG_KEY` the keys and passwords in `config.yaml` can't be read.

```bash
docker compose stop
sudo cp -a config config-backup
docker compose start
```

To restore it, stop CtrlCenter, put the folder back, and start it again.

**Or export from the admin.** **Admin → Backup → Export** downloads your settings, and the icons, wallpapers and fonts you uploaded, as one file. It leaves out your keys and passwords unless you tick **Include secrets**, and it doesn't hold uptime history. [More on exporting](/guide/backup/).

:::caution
`config.yaml` holds keys to your other services, your calendars' addresses, your push checks' tokens, and your accounts' two-factor secrets. They're encrypted, but `config.key` in the same folder opens them, so keep a copy of the folder as safe as a password.
:::

## What's in it

| File | What it holds |
| --- | --- |
| `config.yaml` | Your settings, apps, boards and accounts. [All of its settings](/reference/config/). |
| `config.yaml.bak` | Your settings from just before the last import, or before an older file was rewritten for this version, or before a save that had to leave out what CtrlCenter couldn't read in the file. One from an older version can hold two-factor secrets, push checks' tokens and calendars' addresses that aren't encrypted: **Admin → Security**'s checklist says so, and deletes it when you press **Delete**. |
| `config.yaml.bak.json` | Which of those `config.yaml.bak` was kept before, for the checklist to say. It goes when the checklist deletes the copy. |
| `config-copies/` | Your settings as they were before a save in the admin, an import, or another version of CtrlCenter started, with the date in each name. Ten are kept: the newest, and how each earlier day began. What's encrypted in `config.yaml` is encrypted in them too. A password you typed into the file yourself isn't, in the copy from before the save that encrypted it: **Admin → Security**'s checklist says so, and offers to delete it. |
| `config.v2.bak.yaml` | Your settings as they were before an upgrade from 2.x, kept in case you go back. It holds keys and passwords that aren't encrypted, your password's hash and two-factor secrets, so delete it once you're settled on 3.x: **Admin → Security**'s checklist offers to. |
| `config.key` | The key that encrypts stored keys, passwords, push tokens, calendar addresses and two-factor secrets. Without it, you'd have to enter the keys and passwords again, and sign in with a recovery code. |
| `session-secret` | Signs people's sessions. Without it, everyone signs in again. |
| `status-history.db` | Uptime history, and when each push check's job last called |
| `uploads/` | Icons, wallpapers and fonts you uploaded |
| `icons/` | Saved copies of icons. They're fetched again if you delete it. |
| `prefs/` | Each account's own look, favorites and settings |
| `todo/` | What's on each to-do list card. An export from **Admin → Backup** has it too. |
| `todo.bak/` | What was on them just before the last import that had any to replace |
| `api-tokens.json`, `sessions.json`, `invites.json` | API tokens, who's signed in, and unused invite links |
| `security-events.jsonl` | The security log |
| `alert-state.json`, `webhook-digest.json` | Alerts still open, or waiting to be sent |
| `monitor-history.json` | The last day of readings, for the charts |
| `notifications/` | Members' alert settings, with their email addresses |
| `discovery.json` | Services found on your servers, and the ones you've ignored |
| `upgrade-notice.json` | What the last upgrade changed, for the notice in the admin |
| `last-version.json` | Which version of CtrlCenter last started here, and when. If a newer one ran before it, that one too. |

Only CtrlCenter's own user can read `config.yaml`, so use `sudo` to open it on the server.

## Go back to an old copy

**In the admin**, open **Admin → Backup → Earlier versions**. It lists the last ten versions of your settings, from before a change, an import, or another version of CtrlCenter started. **See what changes** says what going back to one would do, and **Go back to this version** does it. Your accounts, passwords, permissions and API tokens stay as they are now. Who sees each board, app, bookmark and card goes back too: **More people would see** says what that would show anyone. How it was before you went back is kept as well. [More on earlier versions](/guide/backup/#earlier-versions).

**By hand**, if the admin won't open or you're going back to an older CtrlCenter, use one of the files in the config folder:

- One in `config-copies/`, the same ten versions. Its name has the date, in UTC, and what it was kept before: `2026-12-31T18-05-12-345Z.before-upgrade.yaml`.
- `config.yaml.bak`, from before the last import, before an upgrade rewrote the file in a newer format, or before a save that had to leave out what CtrlCenter couldn't read in it. **Admin → Security**'s checklist says which, when it lists the copy, unless an older version kept it.
- `config.v2.bak.yaml`, from before the upgrade from 2.x to 3.0. [From 2.x to 3.0](/start/upgrading/#from-2x-to-30) says how to go back to 2.x with it.

To go back to one, stop CtrlCenter, put it in place of `config.yaml`, and start it again. Anything changed since it was kept is lost, so keep the current file too. This way brings back the accounts, passwords and permissions of that day as well: someone you removed since can sign in again until you remove them. With `config.yaml.bak`, that's:

```bash
docker compose stop
sudo cp config/config.yaml config/config.yaml.current
sudo cp config/config.yaml.bak config/config.yaml
docker compose start
```

A copy kept before an upgrade is in the older version's format. That version reads it as it was; this one rewrites it again the next time it starts. To go back to the older version as well, see [Going back](/start/upgrading/#going-back).

An import can replace what's on your to-do lists too. The ones from before it are in `todo.bak/`, a file for each card, and go back the same way, while CtrlCenter is stopped:

```bash
sudo mv config/todo config/todo.current
sudo cp -a config/todo.bak config/todo
```

## Keep it in git

`config.yaml` is an ordinary text file, and CtrlCenter keeps your comments when it saves. If you put it in git:

- Use [`${NAME}`](/reference/environment/#your-own-variables) for integrations' keys and passwords, and wherever else that page says it works. Elsewhere, such as an alert channel's token or a calendar's password, `${NAME}` is sent as it's written, so leave those to the admin, where they're stored encrypted.
- Keep the repository private. The file still holds your accounts, with their passwords hashed.
- Leave out `config.key` and `session-secret`, but keep a copy of `config.key` somewhere safe. If you restore `config.yaml` without it, codes from your authenticator app won't work, and you'll need a recovery code.
- If an older commit of the file has a `secret:` under `totp:` that doesn't start with `enc:`, anyone who can see the repository can make that account's codes. Turn two-factor off and on again under **My account → Sign-in** to get a new secret.
