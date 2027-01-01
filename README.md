# CtrlCenter

Your home lab's control room: every app and service on one board, a status
page, and a home dashboard for the whole house, in one container.

**[Documentation](https://boostctrl.github.io/ctrlcenter/)** ·
[Install](https://boostctrl.github.io/ctrlcenter/start/install/) ·
[Integrations](https://boostctrl.github.io/ctrlcenter/integrations/) ·
[Troubleshooting](https://boostctrl.github.io/ctrlcenter/start/troubleshooting/) ·
[Release notes](https://github.com/boostctrl/ctrlcenter/releases)

![The home dashboard: a greeting, the weather, clock and status card, search, app groups with live status dots, a notes card, countdowns and world clocks](docs/screenshots/dashboard.png)

## What it does

- **Opens your apps.** Every service and bookmark on one page, with search,
  shortcuts and favorites, and it finds the apps your Docker, Portainer,
  TrueNAS or Nginx Proxy Manager already runs. Each can be for everyone, for
  everyone who signs in, for the people you pick, or for admins only.
- **Watches them.** Checks each app, keeps 90 days of history on a status
  page, and alerts you when an app goes down or a service reports a problem,
  by email, Telegram, Discord, ntfy and more.
- **Reads your services.** A page each, with live numbers and, for most,
  charts, for
  TrueNAS, Unraid, Proxmox VE, Home Assistant, UniFi, Docker, Portainer,
  Plex, Jellyfin, Tautulli, Seerr, AdGuard Home, Nginx Proxy Manager,
  Sonarr, Radarr, qBittorrent and Gluetun. A simpler one each, with the last
  day of its numbers, for
  <!-- lite-integrations -->**Pi-hole, Uptime Kuma, Speedtest Tracker,
  Glances, Beszel, Scrutiny, Immich, Audiobookshelf, Lidarr, Prowlarr,
  Transmission, Deluge, SABnzbd, NZBGet, Bazarr, Komga, Tdarr, Syncthing,
  Netdata, Technitium DNS, Changedetection.io, Traefik, Caddy, Node exporter,
  Nextcloud, Emby, Prometheus, Grafana, Healthchecks, Gatus, Kavita, autobrr,
  Mealie, Gotify, What's Up Docker, Paperless-ngx, FreshRSS, Navidrome and
  PeaNUT**<!-- /lite-integrations -->.
- **Does things, too.** Once you allow it, restart a container, pause a
  download, approve a request in Seerr or wake a machine, with a press or by
  typing it into the search. Only an admin with a second factor can.
- **Gives the household its own pages.** The weather by the hour and for the
  week; a calendar with your events, public holidays, countdowns and the moon;
  Media, with what's new on Plex and Jellyfin and what's coming from Sonarr
  and Radarr; and Reading, with every feed's stories in one list, to read there
  when a feed carries their text.
- **Holds the rest of your day.** Notes, a shared to-do list, news feeds,
  countdowns, a figure from any JSON API, or another page in a frame, each on
  the boards you choose.
- **Fits your household.** Accounts with two-factor and passkeys, several
  boards, a wall screen for the tablet in the kitchen, and your own sign-in
  provider if you have one. On a phone it installs like an app.
- **Looks how you like.** Drag cards where you want them, then pick a theme or
  build your own, with a light and a dark side.
- **Is a file or a form.** Set it up in the admin or in `config.yaml`,
  whichever you prefer, and switch whenever you like. It keeps the last ten
  versions, so you can go back to one.
- **Works with your other tools.** [API
  tokens](https://boostctrl.github.io/ctrlcenter/reference/api/) for scripts,
  Home Assistant or an AI assistant, webhooks in and out, and status badges and
  an outage feed to put elsewhere.

Moving from Homepage, Dashy, Homer, Heimdall, Flame or Uptime Kuma, or from
your browser's bookmarks? [Bring your setup with
you](https://boostctrl.github.io/ctrlcenter/start/moving-in/).

## Quick start

You need Docker and Docker Compose, on a 64-bit machine (Intel or AMD, or
ARM).

```bash
mkdir ctrlcenter && cd ctrlcenter
curl -fO https://raw.githubusercontent.com/boostctrl/ctrlcenter/main/docker-compose.yml
```

Make a file called `.env` beside it, with a password of your own. Keep the
single quotes, or Docker changes a password with a `$` in it:

```bash
ADMIN_PASSWORD='pick-a-long-password'
TRUSTED_PROXY_HOPS=0   # 1 if it's behind a reverse proxy
```

Then start it:

```bash
docker compose up -d
```

Open **http://localhost:3000/admin** (from another computer, your server's
address in place of `localhost`) and sign in as **admin**. A short setup takes
it from there. The password in `.env` is only a starting point: set your
own under **My account → Sign-in**, and the one in `.env` stops working. [The full
guide](https://boostctrl.github.io/ctrlcenter/start/install/) covers Portainer,
TrueNAS, Unraid, Synology and Proxmox VE, and where your data lives.

A new release comes out most Sundays. To update, run `docker compose pull`, then
`docker compose up -d`. [Before you
upgrade](https://boostctrl.github.io/ctrlcenter/start/upgrading/) has the image
tags, and how to go back.

## Screenshots

| | |
| --- | --- |
| **Integrations**: what your services report, and what needs you. ![The Integrations page: a status ring reading 12 of 12 online beside totals for streams, DNS, VPN, storage, containers, requests, library and downloads, then what needs attention](docs/screenshots/monitor.png) | **Status page**: uptime, response times and outages. ![The status page](docs/screenshots/status.png) |
| **An integration's page**: AdGuard Home's queries, and what it blocked. ![AdGuard Home's own page under Integrations](docs/screenshots/monitor-adguard.png) | **Weather**: now, by the hour and for the week. ![The weather page in light mode](docs/screenshots/weather.png) |
| **Calendar**: your events, public holidays, countdowns and the moon, with each day's weather. ![The calendar page: today's date and events beside the weather, sun and moon, then the month with the family's events, a holiday, a maintenance notice and the week's episodes](docs/screenshots/calendar.png) | **Media**: what's new on Plex and Jellyfin, and what's coming from Sonarr and Radarr. ![The Media page: Recently added, a grid of posters with when and where each was added, then This week on TV](docs/screenshots/media.png) |
| **Themes**: pick one for dark and one for light, press Edit to change its colors, design, scene and font, or start a new one from blank. ![A visitor's settings: the themes to pick from and change](docs/screenshots/theme-builder.png) | **Layout editor**: arrange every card on the page itself. ![The home page in edit mode](docs/screenshots/layout-editor.png) |
| **Admin: Overview**: what needs you, worst first. ![The admin Overview: tiles for apps, integrations, people and security, then a list of what needs attention with a link beside each](docs/screenshots/admin-overview.png) | **Admin: Apps**: every app, edited in place. ![The admin Apps page: Found on your servers above the apps by group, one row open into its editor with Details, Visibility, Monitoring and Wake-on-LAN tabs](docs/screenshots/admin-apps.png) |

## AI disclaimer

CtrlCenter is built with AI, from the code to the tests to these docs. Its
maintainer, who comes from running IT rather than writing software, sets the
priorities, keeps the AI agents on course and has the final say on what goes in.

Every release is tested and reviewed for security, also with AI's help, but it
hasn't had an outside audit. It comes as is, under the [MIT license](LICENSE),
and everything is in the open if you'd like to look before you run it.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) says how to run it from the source, how the
code fits together, and how a change gets in.

## Moved to the documentation

CtrlCenters from before 3.7 link to these.

### Upgrading to 3.0

[From 2.x to 3.0](https://boostctrl.github.io/ctrlcenter/start/upgrading/#from-2x-to-30)

### Status checks and split-horizon DNS

[Every app is down at once](https://boostctrl.github.io/ctrlcenter/start/troubleshooting/#every-app-is-down-at-once)

### Environment variables

[Environment variables](https://boostctrl.github.io/ctrlcenter/reference/environment/)

## License

[MIT](LICENSE) © boostctrl
