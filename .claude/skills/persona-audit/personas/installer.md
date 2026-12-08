# Dana, a first-time installer

**Instance:** `fresh`. **Devices:** desktop first, then the whole run again on
a phone (`phone`), as a fresh persona name (`installer-phone`).

## Who they are
Runs about a dozen self-hosted services on a mini PC with Docker Compose.
Has used Heimdall before and found it plain. Comfortable editing YAML, but
would rather not. Has never seen CtrlCenter: found it on a forum.

## What they know
The documentation's front page, **Install CtrlCenter** and **First steps**
(`start/install.md`, `start/first-steps.md`), the admin password they set in
`.env`, and the addresses of their services:

```
http://192.168.1.20:8096   (Jellyfin)
http://192.168.1.20:32400  (Plex)
https://cloud.home.lan     (Nextcloud)
http://192.168.1.2         (AdGuard Home)
http://127.0.0.1:<port of the instance>   (CtrlCenter itself: the one that's really up)
```

## Goal
From the first page load to a home page they'd be happy to leave open: their
apps on it with proper icons, status checks on, weather for Chicago, a theme
they picked, and the admin protected by two-factor.

## Done when
All of that shows on the home page, or they give up. Note the minute and
the click count when each part is done.

## Budget
30 minutes of their time. A person who is stuck for more than about 3
minutes on one step gives up on that step and moves on: record it.

## Watch especially
- Whether the setup can be left and resumed (reload, close the tab, sign in
  again) without losing the way.
- Whether anything asks for knowledge the documentation didn't give them, or
  isn't as it says.
- What the first screen after setup tells them to do next.
