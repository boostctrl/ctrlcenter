---
title: Files and backups
description: What CtrlCenter keeps in its config folder, and two ways to back it up.
---

Everything CtrlCenter stores is in one folder: the one mounted at `/config`, which is `./config` in the example Compose file.

## Back it up

**Copy the whole folder.** This is the complete backup:

```bash
docker compose stop
sudo cp -a config config-backup
docker compose start
```

To restore it, stop CtrlCenter, put the folder back, and start it again.

**Or export from the admin.** **Admin → Backup → Export** downloads your settings, icons and wallpapers as one file. It leaves out your keys and passwords unless you tick **Include secrets**, and it doesn't hold uptime history. [More on exporting](/guide/backup/).

:::caution
`config.yaml` holds keys to your other services, and your accounts' two-factor secrets. They're encrypted, but `config.key` in the same folder opens them, so keep a copy of the folder as safe as a password.
:::

## What's in it

| File | What it holds |
| --- | --- |
| `config.yaml` | Your settings, apps, boards and accounts. [All of its settings](/reference/config/). |
| `config.yaml.bak` | Your settings from just before the last import. One from an older version can hold two-factor secrets that aren't encrypted. |
| `config.key` | The key that encrypts stored keys, passwords and two-factor secrets. Without it, you'd have to enter the keys and passwords again, and sign in with a recovery code. |
| `session-secret` | Signs people's sessions. Without it, everyone signs in again. |
| `status-history.db` | Uptime history |
| `uploads/` | Icons and wallpapers you uploaded |
| `icons/` | Saved copies of icons. They're fetched again if you delete it. |
| `prefs/` | Each account's own look, favorites and settings |
| `api-tokens.json`, `sessions.json`, `invites.json` | API tokens, who's signed in, and unused invite links |
| `security-events.jsonl` | The security log |
| `alert-state.json`, `webhook-digest.json` | Alerts still open, or waiting to be sent |
| `monitor-history.json` | The last day of readings, for the charts |

Only CtrlCenter's own user can read `config.yaml`, so use `sudo` to open it on the server.

## Keep it in git

`config.yaml` is an ordinary text file, and CtrlCenter keeps your comments when it saves. If you put it in git:

- Use [`${NAME}`](/reference/environment/#your-own-variables) for every key and password.
- Keep the repository private. The file still holds your accounts, with their passwords hashed.
- Leave out `config.key` and `session-secret`, but keep a copy of `config.key` somewhere safe. If you restore `config.yaml` without it, codes from your authenticator app won't work, and you'll need a recovery code.
- If an older commit of the file has a `secret:` under `totp:` that doesn't start with `enc:`, anyone who can see the repository can make that account's codes. Turn two-factor off and on again under **My account → Sign-in** to get a new secret.
