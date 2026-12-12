# CtrlCenter

A home lab dashboard and status page in one container. Open your apps, see
what's up, and find out what needs you.

**[Documentation](https://boostctrl.github.io/ctrlcenter/)** ·
[Install](https://boostctrl.github.io/ctrlcenter/start/install/) ·
[Integrations](https://boostctrl.github.io/ctrlcenter/integrations/) ·
[Troubleshooting](https://boostctrl.github.io/ctrlcenter/start/troubleshooting/) ·
[Release notes](https://github.com/boostctrl/ctrlcenter/releases)

![The home dashboard: a greeting, the clock and status card, search, app groups with live status dots, a notes card, countdowns and world clocks](docs/screenshots/dashboard.png)

## What it does

- **Opens your apps.** Every service and bookmark on one page, with search,
  shortcuts and favorites. Each can be for everyone, for your household, or
  just for you.
- **Watches them.** Checks each app, keeps 90 days of history on a status
  page, and alerts you by email, Telegram, Discord, ntfy and more.
- **Reads your services.** A page each, with live numbers and charts, for
  TrueNAS, UniFi, Docker, Portainer, Plex, Jellyfin, Tautulli, Seerr, AdGuard
  Home, Nginx Proxy Manager, Sonarr, Radarr, qBittorrent and Gluetun. A card
  each for
  <!-- lite-integrations -->**Pi-hole, Uptime Kuma, Speedtest Tracker,
  Glances, Beszel, Scrutiny, Immich, Audiobookshelf, Lidarr, Readarr,
  Prowlarr, Transmission and Deluge**<!-- /lite-integrations -->.
- **Fits your household.** Accounts with two-factor and passkeys, several
  boards, a kiosk for the tablet on the wall, and your own sign-in provider if
  you have one.
- **Looks how you like.** Drag cards where you want them, then pick a theme or
  build your own, with a light and a dark side.
- **Is a file or a form.** Set it up in the admin or in `config.yaml`,
  whichever you prefer, and switch whenever you like.

Moving from Homepage, Dashy, Homer, Heimdall, Flame or Uptime Kuma? [Bring your
setup with you](https://boostctrl.github.io/ctrlcenter/start/moving-in/).

## Quick start

You need Docker and Docker Compose.

```bash
mkdir ctrlcenter && cd ctrlcenter
curl -fO https://raw.githubusercontent.com/boostctrl/ctrlcenter/main/docker-compose.yml
```

Make a file called `.env` beside it, with a password of your own:

```bash
ADMIN_PASSWORD='pick-a-long-password'
TRUSTED_PROXY_HOPS=0   # 1 if it's behind a reverse proxy
```

Then start it:

```bash
docker compose up -d
```

Open **http://localhost:3000/admin** and sign in as **admin**. A short setup
takes it from there. The password in `.env` is only a starting point: set your
own under **My account → Sign-in**, and the one in `.env` stops working. [The full
guide](https://boostctrl.github.io/ctrlcenter/start/install/) covers Portainer,
TrueNAS, reverse proxies and where your data lives.

## Screenshots

| | |
| --- | --- |
| **Integrations**: what your services report, and what needs you. ![The Integrations page: a status ring reading 12 of 12 online beside totals for streams, DNS, VPN, storage, containers, requests, library and downloads, then what needs attention](docs/screenshots/monitor.png) | **Status page**: uptime, response times and outages. ![The status page](docs/screenshots/status.png) |
| **An integration's page**: AdGuard Home's queries, and what it blocked. ![AdGuard Home's own page under Integrations](docs/screenshots/monitor-adguard.png) | **Weather**: now, by the hour and for the week. ![The weather page in light mode](docs/screenshots/weather.png) |
| **Theme builder**: colors, designs, scenes and fonts. ![A visitor's settings: the themes to pick from and change](docs/screenshots/theme-builder.png) | **Layout editor**: arrange every card on the page itself. ![The home page in edit mode](docs/screenshots/layout-editor.png) |
| **Admin: Overview**: what needs you, worst first. ![The admin Overview: tiles for apps, integrations, people and security, then a list of what needs attention with a link beside each](docs/screenshots/admin-overview.png) | **Admin: Apps**: every app, edited in place. ![The admin Apps page: apps by group, one row open into its editor with Details, Visibility and Monitoring tabs](docs/screenshots/admin-apps.png) |

## AI disclaimer

CtrlCenter is built primarily with AI coding tools. I have some scripting and
light coding experience, but I'm not a professional developer. I try to follow
reasonable security practices (see [SECURITY.md](SECURITY.md) for the policy and
deployment guidance) and changes are tested before release, but the project is
built this way — please weigh that when deciding whether to deploy it. **Run it
at your own risk**, and review the code yourself first.

## Development

Requires **Node.js 24.15+** (CI and the Docker image use Node 24).

```bash
npm install
npm run dev          # http://localhost:3000
```

The app reads/writes `config/config.yaml` relative to the project root in dev
(override with `CONFIG_PATH`). Put `ADMIN_PASSWORD` in `.env.local` to use the
admin UI locally.

```bash
npm run lint
npm run typecheck    # tsc --noEmit — next build compiles without checking types
npm test             # Vitest unit tests; npm run test:watch to watch
npm run build
```

Tests cover the config read/write + merge logic, schema validation, auth and
login throttling, and the pure helpers behind theming, weather, status, search
bangs, alerting, and the iCal/recurrence parser. After the build, `npm run
smoke` renders the key pages in Playwright Chromium and audits them with
axe-core, and `npm run smoke:webkit` repeats the sized-card keyboard checks in
Playwright WebKit (Safari's engine, `npx playwright-core install webkit`),
where a scrollable card is only reachable by Tab because the app makes it so;
CI runs both. The Chromium run splits into shards that run side by side, one
per four cores up to four (`SMOKE_SHARDS=1` runs it in one).

To see the Integrations page and every integration's own page with data,
without the services themselves, run `node scripts/fake-services.mjs`: it
serves invented sample data on port 4010 the way each service's API would, and
prints the integrations to add. The smoke run uses the same data for its
Integrations screenshots.

To see pages of the build as people meet them, `npm run look -- /admin/apps
/status` (after `npm run build`) serves it with the same sample data and
screenshots each page into `look/`, at a phone's and a desktop's width, in
light and dark, signed in as the admin (`--as member` or `--as visitor` for
the others).

`npm run screenshots` (after `npm run build`) retakes the screenshots above,
which the documentation shows too, into `docs/screenshots/`, or only those named (`npm run screenshots --
dashboard status`). It serves the build with the sample configuration in
`scripts/screenshots.yaml` and the sample services, and needs the internet:
the sample apps point at the projects' own sites, and the weather comes from
Open-Meteo.

The documentation is in [`site/`](site/), and partly made from the app:
[its README](site/README.md) says what comes from where.

Work lands on `develop`; `main` only advances by fast-forward when a release
is cut with `scripts/release.sh X.Y.Z`, whose `v*` tag push builds the image
and publishes the GitHub release. To contribute, start with
[CONTRIBUTING.md](CONTRIBUTING.md); the full workflow conventions — branching,
changelog, issue hygiene — live in [CLAUDE.md](CLAUDE.md).

### How it fits together

- [`lib/config/`](lib/config/) reads/writes `config.yaml`, validated by
  [`lib/schema.ts`](lib/schema.ts) (zod).
- [`lib/auth.ts`](lib/auth.ts) + [`proxy.ts`](proxy.ts) gate `/admin` with a
  signed-cookie session, enforced by the Next.js middleware (which also sets a
  per-request CSP nonce).
- `components/scenes/` are the animated backdrops; the theme builder lives in
  [`components/ThemeBuilder.tsx`](components/ThemeBuilder.tsx) and persists
  per-visitor prefs via [`components/PrefsProvider.tsx`](components/PrefsProvider.tsx).
  [`lib/theme-paint.ts`](lib/theme-paint.ts) is the one theme resolver: the
  no-flash inline script in the root layout is its source run in the browser,
  and the hydrated paint uses the same instance, so the two can't drift.
- [`instrumentation.ts`](instrumentation.ts) starts the background uptime poller
  ([`lib/status-poller.ts`](lib/status-poller.ts) → [`lib/status-history/`](lib/status-history/)),
  which also drives down/recovery [`alerts`](lib/alerts.ts).
- [`lib/calendar-fetch.ts`](lib/calendar-fetch.ts) fetches the iCal agenda
  feed (server-side, cached); [`lib/calendar.ts`](lib/calendar.ts) parses it
  (with recurrence expansion) and holds the client-safe display helpers;
  [`lib/search.ts`](lib/search.ts) resolves search bangs.
- [`lib/admin-nav.ts`](lib/admin-nav.ts) is the one list of the admin's pages:
  the sidebar, the page headings and the redirects from the addresses the
  old tabbed portal used are built from it. Each page is a route under
  `app/admin/(portal)/`, whose layout holds what the pages share
  (`components/admin/AdminContext.tsx`). The Overview's judgement of what
  needs attention is [`lib/admin-overview.ts`](lib/admin-overview.ts), and
  what an admin's search finds of the admin (the site bar's, or "Jump to a
  setting" with the site bar's field off) is [`lib/admin-search.ts`](lib/admin-search.ts).
- `app/api/` holds the admin CRUD/reorder routes plus `status`,
  `status/history` (the list, each service's detail with its outage log, and
  the admin's incident notes), and `health`.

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
